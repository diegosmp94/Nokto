import { randomUUID } from 'node:crypto';

export function createNotificationDelivery({db,sendMail,origin='',enabled=true,intervalMs=15000}) {
  const one=(sql,...args)=>db.prepare(sql).get(...args);
  const all=(sql,...args)=>db.prepare(sql).all(...args);
  const run=(sql,...args)=>db.prepare(sql).run(...args);
  db.exec(`
    CREATE TABLE IF NOT EXISTS notification_outbox (
      id TEXT PRIMARY KEY, notification_id TEXT NOT NULL UNIQUE REFERENCES notifications(id),
      member_id TEXT NOT NULL REFERENCES members(id), attempts INTEGER NOT NULL DEFAULT 0,
      next_at INTEGER NOT NULL, lease_until INTEGER NOT NULL DEFAULT 0, delivered_at TEXT, failed INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS notification_outbox_due ON notification_outbox(failed,delivered_at,next_at);
  `);
  function enqueue(notificationId,memberId) {
    run('INSERT OR IGNORE INTO notification_outbox (id,notification_id,member_id,next_at) VALUES (?,?,?,?)',
      randomUUID(),notificationId,memberId,Date.now());
  }
  let busy=false;
  async function flush() {
    if (busy) return;
    busy=true;
    try {
      for (const row of all(`SELECT o.*,n.body,m.email,m.verified_at,m.suspended_at FROM notification_outbox o
        JOIN notifications n ON n.id=o.notification_id JOIN members m ON m.id=o.member_id
        WHERE o.delivered_at IS NULL AND o.failed=0 AND o.next_at<=? AND o.lease_until<=? ORDER BY o.next_at LIMIT 20`,Date.now(),Date.now())) {
        const claim=run('UPDATE notification_outbox SET lease_until=?,attempts=attempts+1 WHERE id=? AND lease_until<=? AND delivered_at IS NULL AND failed=0',
          Date.now()+60000,row.id,Date.now());
        if (!claim.changes) continue;
        if (!row.verified_at || row.suspended_at) {
          run('UPDATE notification_outbox SET failed=1,lease_until=0 WHERE id=?',row.id); continue;
        }
        try {
          await sendMail({to:row.email,subject:'Notification · Mon intervenant',body:row.body+
            (origin?'\n\nRetrouvez votre espace sécurisé : '+origin+'/espace.html':'')+
            '\n\nCe message concerne votre activité sur Mon intervenant.',idempotencyKey:'nokto-notification-'+row.id});
          run('UPDATE notification_outbox SET delivered_at=?,lease_until=0 WHERE id=?',new Date().toISOString(),row.id);
        } catch {
          const attempts=row.attempts+1, delay=Math.min(3600000,15000*2**Math.min(attempts,8));
          run('UPDATE notification_outbox SET next_at=?,lease_until=0,failed=? WHERE id=?',Date.now()+delay,attempts>=8?1:0,row.id);
        }
      }
    } finally {busy=false;}
  }
  const timer=enabled?setInterval(()=>void flush().catch(()=>{}),intervalMs):null;
  timer?.unref();
  function stats() {
    return one(`SELECT sum(CASE WHEN delivered_at IS NOT NULL THEN 1 ELSE 0 END) AS delivered,
      sum(CASE WHEN delivered_at IS NULL AND failed=0 THEN 1 ELSE 0 END) AS pending,
      sum(CASE WHEN failed=1 THEN 1 ELSE 0 END) AS failed FROM notification_outbox`);
  }
  function retry(id) {
    return run('UPDATE notification_outbox SET failed=0,attempts=0,next_at=?,lease_until=0 WHERE id=? AND failed=1 AND delivered_at IS NULL',Date.now(),id).changes;
  }
  function failures() {
    return all(`SELECT o.id,o.attempts,n.created_at FROM notification_outbox o JOIN notifications n ON n.id=o.notification_id
      WHERE o.failed=1 ORDER BY n.created_at DESC LIMIT 100`);
  }
  return {enqueue,flush,stats,retry,failures,close:()=>timer && clearInterval(timer)};
}
