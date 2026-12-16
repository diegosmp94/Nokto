import { randomUUID } from 'node:crypto';

const fail=(status,message)=>Object.assign(new Error(message),{status});
const minute=60000, day=86400000;
function instant(value) {
  if (typeof value!=='string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(value)) throw fail(400,'Date UTC invalide.');
  const n=Date.parse(value);
  if (!Number.isFinite(n)) throw fail(400,'Date invalide.');
  return n;
}
export function createCalendar({db,notify}) {
  const one=(sql,...args)=>db.prepare(sql).get(...args);
  const all=(sql,...args)=>db.prepare(sql).all(...args);
  const run=(sql,...args)=>db.prepare(sql).run(...args);
  db.exec(`
    CREATE TABLE IF NOT EXISTS availability (
      id TEXT PRIMARY KEY, provider_id TEXT NOT NULL REFERENCES members(id),
      starts INTEGER NOT NULL, ends INTEGER NOT NULL, active INTEGER NOT NULL DEFAULT 1, CHECK(ends>starts)
    );
    CREATE INDEX IF NOT EXISTS availability_provider ON availability(provider_id,starts);
    CREATE TABLE IF NOT EXISTS bookings (
      id TEXT PRIMARY KEY, job_id TEXT NOT NULL REFERENCES jobs(id), slot_id TEXT NOT NULL REFERENCES availability(id),
      provider_id TEXT NOT NULL REFERENCES members(id), client_id TEXT NOT NULL REFERENCES members(id),
      starts INTEGER NOT NULL, ends INTEGER NOT NULL, status TEXT NOT NULL, created_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS bookings_active_job ON bookings(job_id) WHERE status='booked';
    CREATE INDEX IF NOT EXISTS bookings_provider ON bookings(provider_id,starts,ends);
  `);
  if (!all('PRAGMA table_info(availability)').some(c=>c.name==='active')) db.exec('ALTER TABLE availability ADD COLUMN active INTEGER NOT NULL DEFAULT 1');
  const iso=n=>new Date(n).toISOString();
  const booking=row=>row?{id:row.id,jobId:row.job_id,slotId:row.slot_id,startsAt:iso(row.starts),endsAt:iso(row.ends),
    status:row.status,...(row.title?{title:row.title}:{})}:null;
  const slot=row=>({id:row.id,startsAt:iso(row.starts),endsAt:iso(row.ends)});
  function own(memberId) {
    return {slots:all('SELECT * FROM availability WHERE provider_id=? AND active=1 AND ends>? ORDER BY starts LIMIT 100',memberId,Date.now()).map(slot),
      bookings:all(`SELECT b.*,j.title FROM bookings b JOIN jobs j ON j.id=b.job_id
        WHERE b.provider_id=? OR b.client_id=? ORDER BY b.starts DESC LIMIT 100`,memberId,memberId).map(booking)};
  }
  function add(member,input) {
    if (!JSON.parse(member.trades).length) throw fail(403,'Ajoutez un métier à votre profil.');
    const starts=instant(input.startsAt), ends=instant(input.endsAt), now=Date.now();
    if (starts<=now || ends>now+90*day || ends-starts<15*minute || ends-starts>12*60*minute)
      throw fail(400,'Choisissez une plage future de 15 minutes à 12 heures, dans les 90 jours.');
    if (one('SELECT id FROM availability WHERE provider_id=? AND active=1 AND starts<? AND ends>?',member.id,ends,starts))
      throw fail(409,'Cette plage chevauche une disponibilité existante.');
    if (one('SELECT count(*) AS n FROM availability WHERE provider_id=? AND active=1 AND ends>?',member.id,now).n>=100)
      throw fail(409,'La limite de 100 disponibilités futures est atteinte.');
    const id=randomUUID();run('INSERT INTO availability (id,provider_id,starts,ends) VALUES (?,?,?,?)',id,member.id,starts,ends);
    return {id};
  }
  function remove(memberId,id) {
    const row=one('SELECT * FROM availability WHERE id=? AND provider_id=?',id,memberId);
    if (!row) throw fail(404,'Disponibilité introuvable.');
    if (one("SELECT id FROM bookings WHERE slot_id=? AND status='booked' AND ends>?",id,Date.now()))
      throw fail(409,'Cette disponibilité comporte une réservation.');
    run('UPDATE availability SET active=0 WHERE id=?',id);
    return {ok:true};
  }
  function participant(memberId,jobId) {
    const j=one(`SELECT j.*,o.member_id AS provider_id,p.status AS payment_status FROM jobs j
      LEFT JOIN offers o ON o.id=j.selected_offer LEFT JOIN payment_orders p ON p.job_id=j.id WHERE j.id=?`,jobId);
    if (!j || (j.owner_id!==memberId && j.provider_id!==memberId) || !j.provider_id) throw fail(404,'Prestation introuvable.');
    return j;
  }
  function view(memberId,jobId,duration=60) {
    const j=participant(memberId,jobId);
    if (!Number.isSafeInteger(duration) || duration<15 || duration>720 || duration%15) throw fail(400,'Durée invalide.');
    const current=one("SELECT * FROM bookings WHERE job_id=? AND status IN ('booked','completed') ORDER BY created_at DESC LIMIT 1",jobId);
    if (j.owner_id!==memberId || j.status!=='assigned' || !['paid','partially_refunded'].includes(j.payment_status) || current)
      return {booking:booking(current),options:[],canBook:false,canCancel:Boolean(current && current.status==='booked' && j.status==='assigned' && current.starts>Date.now())};
    const now=Date.now(), windows=all('SELECT * FROM availability WHERE provider_id=? AND active=1 AND ends>? ORDER BY starts LIMIT 100',j.provider_id,now);
    const busy=all("SELECT starts,ends FROM bookings WHERE status='booked' AND ends>? AND (provider_id IN (?,?) OR client_id IN (?,?))",now,j.provider_id,j.owner_id,j.provider_id,j.owner_id);
    const options=[];
    for (const w of windows) {
      for(let t=w.starts;t+duration*minute<=w.ends && options.length<500;t+=30*minute) {
        const end=t+duration*minute;
        if(t>now && !busy.some(b=>b.starts<end && b.ends>t)) options.push({slotId:w.id,startsAt:iso(t),endsAt:iso(end)});
      }
    }
    return {booking:null,options,canBook:true,canCancel:false};
  }
  function book(memberId,jobId,input) {
    const j=participant(memberId,jobId);
    if (j.owner_id!==memberId || j.status!=='assigned' || !['paid','partially_refunded'].includes(j.payment_status))
      throw fail(403,'Réservation disponible au demandeur après confirmation du paiement.');
    const starts=instant(input.startsAt), duration=input.durationMinutes;
    if (!Number.isSafeInteger(duration) || duration<15 || duration>720 || duration%15) throw fail(400,'Durée invalide.');
    const ends=starts+duration*minute;
    db.exec('BEGIN IMMEDIATE');
    try {
      const w=one('SELECT * FROM availability WHERE id=? AND provider_id=? AND active=1',String(input.slotId || ''),j.provider_id);
      if (!w || starts<=Date.now() || starts<w.starts || ends>w.ends || (starts-w.starts)%(30*minute)!==0)
        throw fail(409,'Ce créneau n’est plus disponible.');
      if (one("SELECT id FROM bookings WHERE job_id=? AND status='booked'",jobId) ||
          one("SELECT id FROM bookings WHERE status='booked' AND starts<? AND ends>? AND (provider_id IN (?,?) OR client_id IN (?,?))",ends,starts,j.provider_id,j.owner_id,j.provider_id,j.owner_id))
        throw fail(409,'Ce créneau est déjà réservé.');
      const id=randomUUID();
      run('INSERT INTO bookings VALUES (?,?,?,?,?,?,?,?,?)',id,jobId,w.id,j.provider_id,j.owner_id,starts,ends,'booked',new Date().toISOString());
      notify(j.provider_id,'Un créneau a été réservé pour : '+j.title);
      notify(j.owner_id,'Votre créneau est confirmé pour : '+j.title);
      db.exec('COMMIT');return {id};
    } catch(e) {db.exec('ROLLBACK');throw e;}
  }
  function cancel(memberId,jobId) {
    const j=participant(memberId,jobId);
    const b=one("SELECT * FROM bookings WHERE job_id=? AND status='booked'",jobId);
    if (!b || j.status!=='assigned' || b.starts<=Date.now()) throw fail(409,'Ce créneau ne peut plus être annulé.');
    run("UPDATE bookings SET status='cancelled' WHERE id=? AND status='booked'",b.id);
    notify(memberId===j.owner_id?j.provider_id:j.owner_id,'Le créneau a été annulé pour : '+j.title);
    return {ok:true};
  }
  function cancelJob(jobId) {run("UPDATE bookings SET status='cancelled' WHERE job_id=? AND status='booked'",jobId);}
  function completeJob(jobId) {run("UPDATE bookings SET status='completed' WHERE job_id=? AND status='booked'",jobId);}
  return {own,add,remove,view,book,cancel,cancelJob,completeJob};
}
