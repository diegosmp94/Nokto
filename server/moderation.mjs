import { DatabaseSync } from 'node:sqlite';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

const path = process.env.REQUEST_DB || resolve('data/nokto.sqlite');
if (!existsSync(path)) {
  console.error('Base NOKTO introuvable.');
  process.exit(1);
}
const [command = 'reports', jobId] = process.argv.slice(2);
if (!['reports', 'hide', 'restore'].includes(command)) {
  console.error('Commandes disponibles : reports, hide <id>, restore <id>.');
  process.exit(1);
}
const db = new DatabaseSync(path, { readOnly:command === 'reports' });
try {
  if (command === 'reports') {
    const rows = db.prepare('SELECT r.id,r.job_id,r.reason,r.created_at,j.title,j.status FROM reports r JOIN jobs j ON j.id=r.job_id ORDER BY r.created_at DESC LIMIT 200').all();
    console.log(JSON.stringify(rows, null, 2));
  } else {
    if (!jobId || !/^[a-f0-9-]{36}$/.test(jobId)) throw new Error('Identifiant de demande invalide.');
    const from = command === 'hide' ? 'open' : 'hidden';
    const to = command === 'hide' ? 'hidden' : 'open';
    const result = db.prepare('UPDATE jobs SET status=? WHERE id=? AND status=?').run(to, jobId, from);
    console.log(result.changes ? 'Statut mis à jour.' : 'Demande introuvable ou statut incompatible.');
  }
} finally { db.close(); }
