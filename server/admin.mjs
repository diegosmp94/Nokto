import { DatabaseSync } from 'node:sqlite';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

const path = process.env.REQUEST_DB || resolve('data/nokto.sqlite');
if (!existsSync(path)) { console.error('Base Mon intervenant introuvable.'); process.exit(1); }
const [command = 'pending', value] = process.argv.slice(2);
const allowed = ['pending','approve','revoke','tickets','close','purge-expired'];
if (!allowed.includes(command)) { console.error('Commandes : pending, approve ID, revoke ID, tickets, close ID, purge-expired.'); process.exit(1); }
const db = new DatabaseSync(path, { readOnly:['pending','tickets'].includes(command) });
try {
  if (command === 'pending') {
    console.log(JSON.stringify(db.prepare("SELECT id,name,business_name,business_address,siret,professional_status FROM members WHERE kind='professionnel' AND verified_at IS NOT NULL AND professional_status='pending'").all(), null, 2));
  } else if (command === 'tickets') {
    console.log(JSON.stringify(db.prepare("SELECT * FROM support_tickets WHERE status='open' ORDER BY created_at LIMIT 200").all(), null, 2));
  } else if (command === 'purge-expired') {
    const sessions = db.prepare('DELETE FROM sessions WHERE expires<=?').run(Date.now()).changes;
    const tokens = db.prepare('DELETE FROM account_tokens WHERE expires<=?').run(Date.now()).changes;
    console.log(JSON.stringify({ expiredSessions:sessions, expiredTokens:tokens }));
  } else {
    if (!value || !/^[a-f0-9-]{36}$/.test(value)) throw new Error('Identifiant invalide.');
    let result;
    if (command === 'close') result = db.prepare("UPDATE support_tickets SET status='closed' WHERE id=? AND status='open'").run(value);
    else result = db.prepare("UPDATE members SET professional_status=? WHERE id=? AND kind='professionnel' AND verified_at IS NOT NULL")
      .run(command === 'approve' ? 'approved' : 'pending', value);
    console.log(result.changes ? 'Statut mis à jour.' : 'Élément introuvable.');
  }
} finally { db.close(); }
