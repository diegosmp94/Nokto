import { randomUUID } from 'node:crypto';
import { normalize, matchesSearch } from '../public/discovery-core.js';

const fail=(status,message)=>Object.assign(new Error(message),{status});
const events=new Set(['search','profile_view','favorite_add']);
export function createDiscovery({db,initialCategories}) {
  const one=(s,...a)=>db.prepare(s).get(...a), all=(s,...a)=>db.prepare(s).all(...a), run=(s,...a)=>db.prepare(s).run(...a);
  db.exec(`
    CREATE TABLE IF NOT EXISTS trade_catalog (
      name TEXT PRIMARY KEY, normalized TEXT NOT NULL UNIQUE, active INTEGER NOT NULL DEFAULT 1
    );
    CREATE TABLE IF NOT EXISTS discovery_seed (id INTEGER PRIMARY KEY);
    CREATE TABLE IF NOT EXISTS provider_favorites (
      member_id TEXT NOT NULL REFERENCES members(id), provider_id TEXT NOT NULL REFERENCES members(id),
      created_at TEXT NOT NULL, PRIMARY KEY(member_id,provider_id), CHECK(member_id!=provider_id)
    );
    CREATE TABLE IF NOT EXISTS discovery_counts (
      day TEXT NOT NULL, event TEXT NOT NULL, count INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(day,event)
    );
  `);
  if(!one('SELECT id FROM discovery_seed WHERE id=1')) {
    db.exec('BEGIN IMMEDIATE');
    try {
      for(const name of initialCategories) run('INSERT OR IGNORE INTO trade_catalog(name,normalized) VALUES (?,?)',name,normalize(name));
      run('INSERT INTO discovery_seed VALUES (1)'); db.exec('COMMIT');
    } catch(e) { db.exec('ROLLBACK');throw e; }
  }
  const categories=()=>all('SELECT name FROM trade_catalog WHERE active=1 ORDER BY rowid').map(x=>x.name);
  function catalogChange(input) {
    const name=typeof input.name==='string'?input.name.trim():'';
    if(name.length<2 || name.length>80 || !/^[\p{L}\p{N}][\p{L}\p{N} '\u2019-]*$/u.test(name)) throw fail(400,'Nom de métier invalide.');
    if(input.operation==='add') {
      if(one('SELECT name FROM trade_catalog WHERE normalized=?',normalize(name))) throw fail(409,'Ce métier existe déjà.');
      run('INSERT INTO trade_catalog(name,normalized) VALUES (?,?)',name,normalize(name));
    } else if(['enable','disable'].includes(input.operation)) {
      if(!run('UPDATE trade_catalog SET active=? WHERE name=? AND active!=?',Number(input.operation==='enable'),name,Number(input.operation==='enable')).changes)
        throw fail(409,'Métier introuvable ou déjà dans cet état.');
    } else throw fail(400,'Action inconnue.');
  }
  function count(event) {
    if(!events.has(event)) throw fail(400,'Événement inconnu.');
    run(`INSERT INTO discovery_counts(day,event,count) VALUES (date('now'),?,1)
      ON CONFLICT(day,event) DO UPDATE SET count=count+1`,event);
  }
  function conversions(days) {
    days=[7,30,90].includes(days)?days:30;
    const since=new Date(Date.now()-(days-1)*86400000).toISOString().slice(0,10);
    const counts=Object.fromEntries(all('SELECT event,sum(count) AS n FROM discovery_counts WHERE day>=? GROUP BY event',since).map(r=>[r.event,r.n]));
    const jobs=one(`SELECT count(*) AS created,
      coalesce(sum(CASE WHEN status IN ('assigned','completed') THEN 1 ELSE 0 END),0) AS assigned,
      coalesce(sum(CASE WHEN status='completed' THEN 1 ELSE 0 END),0) AS completed
      FROM jobs WHERE substr(created_at,1,10)>=?`,since);
    return {days,counts,jobs};
  }
  return {categories,catalogChange,catalog:()=>all('SELECT name,active FROM trade_catalog ORDER BY rowid'),count,conversions,
    matches:matchesSearch};
}
