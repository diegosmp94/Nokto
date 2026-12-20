import { randomBytes, randomUUID, createHash } from 'node:crypto';
import { marketInsights } from './insights.mjs';

const hash = value => createHash('sha256').update(value).digest('hex');
const now = () => new Date().toISOString();
const fail = (status, message) => Object.assign(new Error(message), { status });
const validId = value => typeof value === 'string' && /^[a-f0-9-]{36}$/.test(value);
export function createAdminApi({ db, member, requireMember, readJson, checkPassword, production, notify, throttle, performance,billing,calendar,disputes,delivery,discovery,categorySet }) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS admin_members (
      member_id TEXT PRIMARY KEY REFERENCES members(id), granted_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS admin_sessions (
      token_hash TEXT PRIMARY KEY, member_id TEXT NOT NULL REFERENCES members(id), expires INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS admin_audit (
      id TEXT PRIMARY KEY, admin_id TEXT REFERENCES members(id), action TEXT NOT NULL,
      target_id TEXT NOT NULL, reason TEXT NOT NULL, created_at TEXT NOT NULL
    );
  `);
  if (!db.prepare('PRAGMA table_info(reports)').all().some(c => c.name === 'resolved_at')) {
    db.exec('ALTER TABLE reports ADD COLUMN resolved_at TEXT');
  }
  if (!db.prepare('PRAGMA table_info(members)').all().some(c => c.name === 'suspended_at')) {
    db.exec('ALTER TABLE members ADD COLUMN suspended_at TEXT');
  }
  const one = (sql, ...args) => db.prepare(sql).get(...args);
  const all = (sql, ...args) => db.prepare(sql).all(...args);
  const run = (sql, ...args) => db.prepare(sql).run(...args);
  const isAdmin = id => Boolean(one('SELECT member_id FROM admin_members WHERE member_id=?', id));
  function cookie(req) {
    return (req.headers.cookie || '').split(';').map(x => x.trim())
      .find(x => /^nokto_admin=[a-f0-9]{64}$/.test(x))?.slice(12) || '';
  }
  function elevated(req, m) {
    const token = cookie(req);
    return Boolean(m && isAdmin(m.id) && token &&
      one('SELECT token_hash FROM admin_sessions WHERE token_hash=? AND member_id=? AND expires>?', hash(token), m.id, Date.now()));
  }
  function requireAdmin(req) {
    const m = requireMember(req);
    if (!isAdmin(m.id) || !elevated(req, m)) throw fail(403, 'Accès administrateur requis.');
    return m;
  }
  function clear(res) {
    res.setHeader('Set-Cookie', 'nokto_admin=; HttpOnly; SameSite=Strict; Path=/api/admin; Max-Age=0' + (production ? '; Secure' : ''));
  }
  function revoke(id) { run('DELETE FROM admin_sessions WHERE member_id=?', id); }
  const sections = {
    providers: { sql:"SELECT id,name,city,business_name,business_address,siret,professional_status,verified_at,trades,suspended_at FROM members WHERE kind='professionnel' AND verified_at IS NOT NULL", search:"name || ' ' || city || ' ' || business_name || ' ' || siret", order:'verified_at DESC', status:'professional_status' },
    members: { sql:'SELECT id,name,email,city,kind,verified_at,suspended_at,created_at FROM members WHERE 1=1', search:"name || ' ' || email || ' ' || city", order:'created_at DESC', status:null },
    jobs: { sql:'SELECT id,title,category,city,status,created_at FROM jobs WHERE recipient_id IS NULL', search:"title || ' ' || category || ' ' || city", order:'created_at DESC', status:'status' },
    reports: { sql:'SELECT r.id,r.job_id,r.reason,r.created_at,r.resolved_at,j.title FROM reports r JOIN jobs j ON j.id=r.job_id WHERE 1=1', search:"r.reason || ' ' || j.title", order:'r.created_at DESC', status:null },
    review_queue: { sql:"SELECT r.public_id AS id,r.rating,r.comment,r.hidden,r.created_at,m.name AS provider FROM reviews r JOIN members m ON m.id=r.provider_id WHERE EXISTS (SELECT 1 FROM support_tickets t WHERE t.reference=r.public_id AND t.category='signalement' AND t.status='open')", search:"r.comment || ' ' || m.name", order:'r.created_at DESC', status:null },
    reviews: { sql:'SELECT r.public_id AS id,r.rating,r.comment,r.hidden,r.created_at,m.name AS provider FROM reviews r JOIN members m ON m.id=r.provider_id WHERE 1=1', search:"r.comment || ' ' || m.name", order:'r.created_at DESC', status:null },
    tickets: { sql:'SELECT id,email,category,reference,body,status,created_at FROM support_tickets WHERE 1=1', search:"email || ' ' || body || ' ' || reference", order:'created_at DESC', status:'status' },
    payments: { sql:'SELECT p.id,p.job_id,p.amount,p.fee,p.status,j.title FROM payment_orders p JOIN jobs j ON j.id=p.job_id WHERE 1=1', search:"j.title || ' ' || p.status", order:'p.rowid DESC', status:'p.status' },
    audit: { sql:'SELECT a.id,a.action,a.target_id,a.reason,a.created_at,m.name AS actor FROM admin_audit a LEFT JOIN members m ON m.id=a.admin_id WHERE 1=1', search:"a.action || ' ' || a.reason || ' ' || coalesce(m.name,'')", order:'a.created_at DESC', status:null }
  };
  function overview() {
    const count = (sql) => one(sql).n;
    const days = all("SELECT substr(created_at,1,10) AS day,COUNT(*) AS n FROM jobs WHERE created_at>=? GROUP BY day ORDER BY day",
      new Date(Date.now() - 13 * 86400000).toISOString().slice(0,10));
    const series = Array.from({ length:14 }, (_,i) => {
      const day = new Date(Date.now() - (13-i) * 86400000).toISOString().slice(0,10);
      return { day, count:days.find(d => d.day === day)?.n || 0 };
    });
    const money = one(`SELECT coalesce(sum(p.amount-coalesce(d.refund_amount,0)),0) AS volume,
      coalesce(sum(p.fee-round(p.fee*1.0*coalesce(d.refund_amount,0)/p.amount)),0) AS fees
      FROM payment_orders p LEFT JOIN service_disputes d ON d.order_id=p.id AND d.status='refunded'
      WHERE p.status IN ('paid','partially_refunded')`);
    return {
      members:count('SELECT count(*) AS n FROM members WHERE verified_at IS NOT NULL AND suspended_at IS NULL'),
      openJobs:count("SELECT count(*) AS n FROM jobs WHERE status='open'"),
      pendingProviders:count("SELECT count(*) AS n FROM members WHERE kind='professionnel' AND verified_at IS NOT NULL AND professional_status='pending' AND suspended_at IS NULL"),
      openTickets:count("SELECT count(*) AS n FROM support_tickets WHERE status='open'"),
      reports:count('SELECT count(*) AS n FROM reports WHERE resolved_at IS NULL'),
      volume:money.volume, fees:money.fees, series,
      recent:all('SELECT id,title,category,city,status,created_at FROM jobs WHERE recipient_id IS NULL ORDER BY created_at DESC LIMIT 5')
    };
  }
  function businessPerformance() {
    const since = new Date(Date.now() - 30 * 86400000).toISOString();
    const jobs = one(`SELECT count(*) AS total,
      sum(CASE WHEN status IN ('assigned','completed') THEN 1 ELSE 0 END) AS assigned,
      sum(CASE WHEN status='completed' THEN 1 ELSE 0 END) AS completed
      FROM jobs WHERE created_at>=? AND recipient_id IS NULL`, since);
    const response = one(`SELECT count(*) AS answered,avg((julianday(first_offer)-julianday(created_at))*1440) AS minutes
      FROM (SELECT j.created_at, min(o.created_at) AS first_offer FROM jobs j JOIN offers o ON o.job_id=j.id
      WHERE j.created_at>=? AND j.recipient_id IS NULL GROUP BY j.id)`, since);
    const ratings = one(`SELECT count(*) AS count,avg(r.rating) AS average FROM reviews r JOIN jobs j ON j.id=r.job_id
      WHERE j.created_at>=? AND j.recipient_id IS NULL AND r.hidden=0`, since);
    const paid = one(`SELECT count(*) AS count,coalesce(sum(p.amount),0) AS volume,coalesce(sum(p.fee),0) AS fees
      FROM payment_orders p JOIN jobs j ON j.id=p.job_id WHERE j.created_at>=? AND j.recipient_id IS NULL AND p.status IN ('paid','partially_refunded')`, since);
    return {days:30,total:jobs.total,assigned:jobs.assigned || 0,completed:jobs.completed || 0,
      answered:response.answered,firstResponseMinutes:response.minutes === null ? null : Math.max(0,Math.round(response.minutes)),
      reviewCount:ratings.count,averageRating:ratings.average === null ? null : Math.round(ratings.average*10)/10,
      paid:paid.count,volume:paid.volume,fees:paid.fees};
  }
  function pricingPerformance() {
    const since=new Date(Date.now()-90*86400000).toISOString();
    function distribution(source) {
      return all(`WITH source AS (${source}), counts AS (
        SELECT category,count(*) AS n,count(DISTINCT provider) AS providers FROM source GROUP BY category
      ), ranked AS (
        SELECT category,value,row_number() OVER (PARTITION BY category ORDER BY value) AS pos,
          count(*) OVER (PARTITION BY category) AS n FROM source
      ) SELECT r.category,c.n,c.providers,
        max(CASE WHEN r.pos=CAST((r.n-1)*0.25 AS INTEGER)+1 THEN r.value END) AS p25,
        max(CASE WHEN r.pos=CAST((r.n-1)*0.50 AS INTEGER)+1 THEN r.value END) AS p50,
        max(CASE WHEN r.pos=CAST((r.n-1)*0.75 AS INTEGER)+1 THEN r.value END) AS p75
        FROM ranked r JOIN counts c ON c.category=r.category WHERE c.providers>=5
        GROUP BY r.category ORDER BY r.category`,since);
    }
    return {days:90,
      quotes:distribution(`SELECT j.category,o.price_cents AS value,o.member_id AS provider
        FROM offers o JOIN jobs j ON j.id=o.job_id WHERE j.recipient_id IS NULL AND o.created_at>=?`),
      paid:distribution(`SELECT j.category,p.amount AS value,p.provider_id AS provider FROM payment_orders p
        JOIN jobs j ON j.id=p.job_id WHERE j.recipient_id IS NULL AND p.status='paid' AND j.created_at>=?`)};
  }
  function change(actor, input) {
    const { action, targetId } = input;
    const reason = typeof input.reason === 'string' ? input.reason.trim().slice(0,500) : '';
    if (!validId(targetId) || reason.length < 5) throw fail(400, 'Indiquez un élément et un motif d’au moins 5 caractères.');
    const actions = {
      'approve-provider': () => run("UPDATE members SET professional_status='approved' WHERE id=? AND kind='professionnel' AND verified_at IS NOT NULL AND suspended_at IS NULL AND professional_status!='approved'", targetId),
      'reject-provider': () => run("UPDATE members SET professional_status='rejected' WHERE id=? AND kind='professionnel' AND verified_at IS NOT NULL AND suspended_at IS NULL", targetId),
      'hide-job': () => run("UPDATE jobs SET status='hidden' WHERE id=? AND status='open' AND recipient_id IS NULL", targetId),
      'restore-job': () => run("UPDATE jobs SET status='open' WHERE id=? AND status='hidden' AND recipient_id IS NULL", targetId),
      'hide-review': () => run('UPDATE reviews SET hidden=1 WHERE public_id=? AND hidden=0', targetId),
      'restore-review': () => run('UPDATE reviews SET hidden=0 WHERE public_id=? AND hidden=1', targetId),
      'close-review-report': () => run("UPDATE support_tickets SET status='closed' WHERE reference=? AND category='signalement' AND status='open'",targetId),
      'close-ticket': () => run("UPDATE support_tickets SET status='closed' WHERE id=? AND status='open'", targetId),
      'resolve-report': () => run('UPDATE reports SET resolved_at=? WHERE id=? AND resolved_at IS NULL', now(), targetId),
      'suspend-member': () => {
        if (targetId === actor.id || isAdmin(targetId)) throw fail(403, 'Un administrateur ne peut pas être suspendu ici.');
        const result = run('UPDATE members SET suspended_at=? WHERE id=? AND suspended_at IS NULL', now(), targetId);
        if (result.changes) { run('DELETE FROM sessions WHERE member_id=?', targetId); revoke(targetId); }
        return result;
      },
      'restore-member': () => run('UPDATE members SET suspended_at=NULL WHERE id=? AND suspended_at IS NOT NULL', targetId)
    };
    if (!Object.hasOwn(actions, action)) throw fail(400, 'Action inconnue.');
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = actions[action]();
      if (!result.changes) throw fail(409, 'Élément introuvable ou déjà traité.');
      if (['approve-provider','reject-provider'].includes(action)) notify(targetId, action === 'approve-provider' ?
        'Votre profil professionnel a été validé par Mon intervenant.' : 'Votre profil professionnel a été refusé. Contactez l’assistance pour en connaître le motif.');
      run('INSERT INTO admin_audit VALUES (?,?,?,?,?,?)', randomUUID(), actor.id, action, targetId, reason, now());
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
    return { ok:true };
  }
  async function handle(req, res, url) {
    const path = url.pathname;
    if (req.method === 'GET' && path === '/api/admin/session') {
      const m = member(req);
      return { authenticated:Boolean(m?.verified_at), eligible:Boolean(m?.verified_at && isAdmin(m.id)), elevated:elevated(req, m) };
    }
    if (req.method === 'POST' && path === '/api/admin/elevate') {
      throttle(req, 'admin-auth', 8);
      const m = requireMember(req);
      if (!isAdmin(m.id)) throw fail(403, 'Accès administrateur requis.');
      const input = await readJson(req);
      if (typeof input.password !== 'string' || input.password.length > 128 || !await checkPassword(input.password, m.password)) {
        throw fail(401, 'Mot de passe incorrect.');
      }
      const token = randomBytes(32).toString('hex');
      run('DELETE FROM admin_sessions WHERE expires<=?', Date.now());
      run('INSERT INTO admin_sessions VALUES (?,?,?)', hash(token), m.id, Date.now() + 30 * 60000);
      res.setHeader('Set-Cookie', 'nokto_admin=' + token + '; HttpOnly; SameSite=Strict; Path=/api/admin; Max-Age=1800' + (production ? '; Secure' : ''));
      return { ok:true };
    }
    const actor = requireAdmin(req);
    if (req.method === 'POST' && path === '/api/admin/lock') {
      await readJson(req); revoke(actor.id); clear(res); return { ok:true };
    }
    if (req.method === 'GET' && path === '/api/admin/overview') return overview();
    if (req.method === 'GET' && path === '/api/admin/performance') {
      return { technical:performance.summarize(Number(url.searchParams.get('minutes'))), business:businessPerformance() };
    }
    if (req.method === 'GET' && path === '/api/admin/market') return marketInsights({db,billing,delivery},Number(url.searchParams.get('days')));
    if (req.method === 'GET' && path === '/api/admin/disputes') return disputes.list(Number(url.searchParams.get('offset')));
    const disputeDecision=path.match(/^\/api\/admin\/disputes\/([a-f0-9-]+)\/decision$/);
    if (req.method==='POST' && disputeDecision) return disputes.decide(actor.id,disputeDecision[1],await readJson(req));
    const retryMail=path.match(/^\/api\/admin\/notifications\/([a-f0-9-]+)\/retry$/);
    if (req.method==='POST' && retryMail) {
      const input=await readJson(req),reason=typeof input.reason==='string'?input.reason.trim().slice(0,500):'';
      if(reason.length<5) throw fail(400,'Motif requis.');
      db.exec('BEGIN IMMEDIATE');
      try {
        if(!delivery.retry(retryMail[1])) throw fail(409,'Envoi introuvable ou déjà traité.');
        run('INSERT INTO admin_audit VALUES (?,?,?,?,?,?)',randomUUID(),actor.id,'retry-notification',retryMail[1],reason,now());
        db.exec('COMMIT');
      } catch(e){db.exec('ROLLBACK');throw e;}
      return {ok:true};
    }
    if (req.method==='GET' && path==='/api/admin/catalog') return discovery.catalog();
    if (req.method==='GET' && path==='/api/admin/conversions') return discovery.conversions(Number(url.searchParams.get('days')));
    if (req.method==='POST' && path==='/api/admin/catalog') {
      const input=await readJson(req), reason=typeof input.reason==='string'?input.reason.trim().slice(0,500):'';
      if(reason.length<5) throw fail(400,'Motif requis.');
      db.exec('BEGIN IMMEDIATE');
      try {
        discovery.catalogChange(input);
        run('INSERT INTO admin_audit VALUES (?,?,?,?,?,?)',randomUUID(),actor.id,'catalog-'+input.operation,input.name.trim(),reason,now());
        db.exec('COMMIT');
      } catch(e) { db.exec('ROLLBACK');throw e; }
      categorySet.clear(); for(const name of discovery.categories()) categorySet.add(name);
      return {ok:true};
    }
    if (req.method === 'GET' && path === '/api/admin/pricing') return pricingPerformance();
    if (req.method === 'GET' && path === '/api/admin/list') {
      const section = url.searchParams.get('section');
      if (!Object.hasOwn(sections, section)) throw fail(400, 'Section inconnue.');
      const spec = sections[section], q = (url.searchParams.get('q') || '').trim().slice(0, 100);
      const status = (url.searchParams.get('status') || '').slice(0, 30);
      const raw = Number(url.searchParams.get('offset') || 0);
      const offset = Number.isSafeInteger(raw) ? Math.min(1000000, Math.max(0, raw)) : 0;
      const where = " AND (?='' OR instr(search_text(" + spec.search + "),search_text(?))>0)" +
        (status && spec.status ? ' AND ' + spec.status + '=?' : '');
      const args = [q, q, ...(status && spec.status ? [status] : [])];
      const rows = all(spec.sql + where + ' ORDER BY ' + spec.order + ' LIMIT 51 OFFSET ?', ...args, offset);
      return { items:rows.slice(0,50), next:rows.length > 50 ? offset + 50 : null };
    }
    if (req.method === 'POST' && path === '/api/admin/actions') return change(actor, await readJson(req));
    throw fail(404, 'Ressource introuvable.');
  }
  return { handle, isAdmin, revoke };
}
