import { DatabaseSync } from 'node:sqlite';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

const path = process.env.REQUEST_DB || resolve('data/nokto.sqlite');
if (!existsSync(path)) {
  console.error('Base Mon intervenant introuvable.');
  process.exit(1);
}
const [command = 'reports', jobId] = process.argv.slice(2);
if (!['reports', 'hide', 'restore', 'reviews', 'hide-review', 'restore-review'].includes(command)) {
  console.error('Commandes disponibles : reports, hide ID, restore ID, reviews, hide-review ID, restore-review ID.');
  process.exit(1);
}
const db = new DatabaseSync(path, { readOnly:['reports','reviews'].includes(command) });
try {
  if (command === 'reports') {
    const rows = db.prepare('SELECT r.id,r.job_id,r.reason,r.created_at,j.title,j.status FROM reports r JOIN jobs j ON j.id=r.job_id ORDER BY r.created_at DESC LIMIT 200').all();
    console.log(JSON.stringify(rows, null, 2));
  } else if (command === 'reviews') {
    console.log(JSON.stringify(db.prepare('SELECT job_id,rating,comment,hidden,created_at FROM reviews ORDER BY created_at DESC LIMIT 200').all(), null, 2));
  } else if (command.endsWith('-review')) {
    if (!jobId || !/^[a-f0-9-]{36}$/.test(jobId)) throw new Error('Identifiant invalide.');
    const result = db.prepare('UPDATE reviews SET hidden=? WHERE job_id=?').run(command === 'hide-review' ? 1 : 0, jobId);
    console.log(result.changes ? 'Avis mis à jour.' : 'Avis introuvable.');
  } else {
    if (!jobId || !/^[a-f0-9-]{36}$/.test(jobId)) throw new Error('Identifiant de demande invalide.');
    const from = command === 'hide' ? 'open' : 'hidden';
    const to = command === 'hide' ? 'hidden' : 'open';
    const result = db.prepare('UPDATE jobs SET status=? WHERE id=? AND status=?').run(to, jobId, from);
    console.log(result.changes ? 'Statut mis à jour.' : 'Demande introuvable ou statut incompatible.');
  }
} finally { db.close(); }
