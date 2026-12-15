import { DatabaseSync } from 'node:sqlite';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';

const [command, email] = process.argv.slice(2);
const path = process.env.REQUEST_DB || resolve('data/nokto.sqlite');
if (!['grant','revoke'].includes(command) || !email || !existsSync(path)) {
  console.error('Utilisation : npm run admin-access -- grant|revoke adresse@example.org (base initialisée requise).');
  process.exit(1);
}
const db = new DatabaseSync(path);
try {
  const member = db.prepare('SELECT id FROM members WHERE email=? AND verified_at IS NOT NULL AND suspended_at IS NULL')
    .get(email.trim().toLowerCase());
  if (!member) throw new Error('Compte vérifié et actif introuvable.');
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = command === 'grant'
      ? db.prepare('INSERT OR IGNORE INTO admin_members VALUES (?,?)').run(member.id, new Date().toISOString())
      : db.prepare('DELETE FROM admin_members WHERE member_id=?').run(member.id);
    db.prepare('DELETE FROM admin_sessions WHERE member_id=?').run(member.id);
    if (result.changes) db.prepare('INSERT INTO admin_audit VALUES (?,NULL,?,?,?,?)')
      .run(randomUUID(), command + '-admin', member.id, 'Commande sur le serveur', new Date().toISOString());
    db.exec('COMMIT');
    console.log(result.changes ? 'Accès mis à jour.' : 'Aucune modification nécessaire.');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
} catch (e) { console.error(e.message); process.exitCode = 1; }
finally { db.close(); }
