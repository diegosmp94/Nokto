import { createServer } from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { chmodSync } from 'node:fs';
import { resolve, extname, sep } from 'node:path';
import { randomBytes, randomUUID, scrypt as scryptCallback, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';
import { DatabaseSync } from 'node:sqlite';

const scrypt = promisify(scryptCallback);
export const categories = [
  'Plomberie', 'Électricité', 'Menuiserie', 'Peinture', 'Maçonnerie', 'Rénovation',
  'Ménage', 'Jardinage', 'Déménagement', 'Informatique', 'Climatisation et chauffage',
  'Carrelage', 'Montage de meubles', 'Services à la personne', 'Autres services'
];
const categorySet = new Set(categories);
const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml' };
const securityHeaders = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'"
};
const text = (value, max) => typeof value === 'string' ? value.trim().slice(0, max) : '';
const searchText = (value) => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('fr').trim();
const digest = (value) => createHash('sha256').update(value).digest('hex');
const now = () => new Date().toISOString();
const id = () => randomUUID();
const fail = (status, message) => Object.assign(new Error(message), { status });
const validEmail = (value) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
async function passwordHash(password, salt = randomBytes(16).toString('hex')) {
  const key = await scrypt(password, salt, 64);
  return salt + ':' + key.toString('hex');
}
async function checkPassword(password, stored) {
  const [salt, hex] = stored.split(':');
  const actual = Buffer.from(await passwordHash(password, salt));
  const expected = Buffer.from(stored);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}
async function readJson(req) {
  if (!req.headers['content-type']?.startsWith('application/json')) throw fail(415, 'Format JSON requis.');
  if (Number(req.headers['content-length'] || 0) > 16384) throw fail(413, 'Demande trop volumineuse.');
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 16384) throw fail(413, 'Demande trop volumineuse.');
    chunks.push(chunk);
  }
  try {
    const value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!value || Array.isArray(value) || typeof value !== 'object') throw new Error();
    return value;
  } catch { throw fail(400, 'Format invalide.'); }
}
function profileFields(input) {
  const name = text(input.name, 60), city = text(input.city, 80);
  const trades = Array.isArray(input.trades) ? [...new Set(input.trades.filter(x => categorySet.has(x)))] : [];
  if (trades.length > 8) throw fail(400, 'Sélectionnez huit métiers au maximum.');
  if (name.length < 2 || city.length < 2) throw fail(400, 'Indiquez un nom et une ville.');
  return { name, city, trades };
}
export async function createApp({ publicDir = resolve('public'), dbPath = resolve('data/nokto.sqlite'), business = null, origin = '', production = false } = {}) {
  if (production && (!business || !/^https:\/\/[^/]+$/.test(origin))) throw new Error('Production requires business configuration and HTTPS public origin.');
  if (dbPath !== ':memory:') await mkdir(resolve(dbPath, '..'), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(dbPath);
  db.function('search_text', { deterministic:true }, searchText);
  if (dbPath !== ':memory:') chmodSync(dbPath, 0o600);
  db.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS members (
      id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, password TEXT NOT NULL,
      name TEXT NOT NULL, city TEXT NOT NULL, trades TEXT NOT NULL, created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY, member_id TEXT NOT NULL REFERENCES members(id), expires INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS jobs (
      id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES members(id), category TEXT NOT NULL,
      city TEXT NOT NULL, title TEXT NOT NULL, description TEXT NOT NULL, status TEXT NOT NULL,
      selected_offer TEXT, created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS offers (
      id TEXT PRIMARY KEY, job_id TEXT NOT NULL REFERENCES jobs(id), member_id TEXT NOT NULL REFERENCES members(id),
      price INTEGER NOT NULL, message TEXT NOT NULL, created_at TEXT NOT NULL, UNIQUE(job_id, member_id)
    );
    CREATE TABLE IF NOT EXISTS messages (
      id TEXT PRIMARY KEY, offer_id TEXT NOT NULL REFERENCES offers(id), sender_id TEXT NOT NULL REFERENCES members(id),
      body TEXT NOT NULL, created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS reviews (
      job_id TEXT PRIMARY KEY REFERENCES jobs(id), reviewer_id TEXT NOT NULL REFERENCES members(id),
      provider_id TEXT NOT NULL REFERENCES members(id), rating INTEGER NOT NULL, comment TEXT NOT NULL, created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS reports (
      id TEXT PRIMARY KEY, job_id TEXT NOT NULL REFERENCES jobs(id), member_id TEXT NOT NULL REFERENCES members(id),
      reason TEXT NOT NULL, created_at TEXT NOT NULL, UNIQUE(job_id, member_id)
    );
    CREATE INDEX IF NOT EXISTS jobs_status ON jobs(status, created_at);
    CREATE INDEX IF NOT EXISTS offers_job ON offers(job_id);
  `);
  if (!db.prepare('PRAGMA table_info(jobs)').all().some(column => column.name === 'recipient_id')) {
    db.exec('ALTER TABLE jobs ADD COLUMN recipient_id TEXT REFERENCES members(id)');
  }
  const query = (sql, ...args) => db.prepare(sql).all(...args);
  const one = (sql, ...args) => db.prepare(sql).get(...args);
  const run = (sql, ...args) => db.prepare(sql).run(...args);
  const root = resolve(publicDir);
  const limits = new Map();
  function throttle(req, key, max) {
    const t = Date.now(), bucketKey = (req.socket.remoteAddress || 'unknown') + ':' + key;
    for (const [k,v] of limits) if (t - v.start > 600000) limits.delete(k);
    const bucket = limits.get(bucketKey) || { start: t, count: 0 };
    if (++bucket.count > max) throw fail(429, 'Trop de tentatives. Réessayez plus tard.');
    limits.set(bucketKey, bucket);
  }
  function member(req) {
    const cookie = (req.headers.cookie || '').split(';').map(x => x.trim()).find(x => x.startsWith('nokto_session='));
    if (!cookie) return null;
    const token = cookie.slice('nokto_session='.length);
    if (!/^[a-f0-9]{64}$/.test(token)) return null;
    return one('SELECT m.id,m.name,m.city,m.trades,m.email FROM sessions s JOIN members m ON m.id=s.member_id WHERE s.token_hash=? AND s.expires>?', digest(token), Date.now()) || null;
  }
  function requireMember(req) {
    const m = member(req);
    if (!m) throw fail(401, 'Connectez-vous pour continuer.');
    return m;
  }
  function session(res, memberId) {
    const token = randomBytes(32).toString('hex');
    run('DELETE FROM sessions WHERE expires<=?', Date.now());
    run('INSERT INTO sessions VALUES (?,?,?)', digest(token), memberId, Date.now() + 7 * 86400000);
    res.setHeader('Set-Cookie', 'nokto_session=' + token + '; HttpOnly; SameSite=Lax; Path=/; Max-Age=604800' + (production ? '; Secure' : ''));
  }
  function publicMember(m) { return { id: m.id, name: m.name, city: m.city, trades: JSON.parse(m.trades) }; }
  function offerAccess(offerId, m) {
    const o = one('SELECT o.*, j.owner_id, j.status, j.selected_offer, j.title FROM offers o JOIN jobs j ON j.id=o.job_id WHERE o.id=?', offerId);
    if (!o || (o.member_id !== m.id && o.owner_id !== m.id)) throw fail(404, 'Échange introuvable.');
    return o;
  }
  const server = createServer(async (req, res) => {
    const send = (status, body) => {
      res.writeHead(status, { ...securityHeaders, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(body));
    };
    try {
      const url = new URL(req.url, 'http://localhost');
      const path = url.pathname;
      if (path.startsWith('/api/')) {
        if (req.method === 'POST' || req.method === 'PATCH') {
          if (req.headers.origin !== (origin || 'http://' + req.headers.host)) throw fail(403, 'Origine refusée.');
          throttle(req, 'mutation', 120);
          if (path === '/api/login' || path === '/api/register') throttle(req, 'auth', 20);
        }
        if (req.method === 'GET' && path === '/api/legal') return send(200, { configured: Boolean(business), ...(business || {}) });
        if (req.method === 'GET' && path === '/api/categories') return send(200, categories);
        if (req.method === 'GET' && path === '/api/providers') {
          const category = text(url.searchParams.get('category'), 80);
          const city = searchText(text(url.searchParams.get('city'), 80));
          if (category && !categorySet.has(category)) throw fail(400, 'Métier inconnu.');
          const rawOffset = Number(url.searchParams.get('offset') || 0);
          const offset = Number.isSafeInteger(rawOffset) ? Math.max(0, Math.min(rawOffset, 1000000)) : 0;
          const limit = 24;
          const where = `m.trades!='[]' AND (?='' OR EXISTS (SELECT 1 FROM json_each(m.trades) WHERE value=?))
            AND (?='' OR instr(search_text(m.city),?)>0)`;
          const args = [category, category, city, city];
          const total = one('SELECT COUNT(*) AS count FROM members m WHERE ' + where, ...args).count;
          const providers = query(`SELECT m.id,m.name,m.city,m.trades,COUNT(r.job_id) AS reviews,AVG(r.rating) AS rating
            FROM members m LEFT JOIN reviews r ON r.provider_id=m.id WHERE ` + where +
            ' GROUP BY m.id ORDER BY CASE WHEN search_text(m.city)=? THEN 0 ELSE 1 END, reviews DESC, m.name, m.id LIMIT ? OFFSET ?',
            ...args, city, limit, offset);
          return send(200, { items:providers.map(p => ({ ...p, trades:JSON.parse(p.trades) })), total, offset, limit });
        }
        const providerMatch = path.match(/^\/api\/providers\/([a-f0-9-]+)$/);
        if (req.method === 'GET' && providerMatch) {
          const p = one(`SELECT m.id,m.name,m.city,m.trades,COUNT(r.job_id) AS reviews,AVG(r.rating) AS rating
            FROM members m LEFT JOIN reviews r ON r.provider_id=m.id
            WHERE m.id=? AND m.trades!='[]' GROUP BY m.id`, providerMatch[1]);
          if (!p) throw fail(404, 'Profil introuvable.');
          return send(200, { ...p, trades:JSON.parse(p.trades) });
        }
        if (req.method === 'GET' && path === '/api/me') {
          const m = member(req);
          return send(200, { member: m ? { ...publicMember(m), email: m.email } : null });
        }
        if (req.method === 'POST' && path === '/api/register') {
          const input = await readJson(req);
          const p = profileFields(input), email = text(input.email, 254).toLowerCase(), password = input.password;
          if (!validEmail(email) || typeof password !== 'string' || password.length < 12 || password.length > 128) throw fail(400, 'Adresse e-mail ou mot de passe invalide. Minimum 12 caractères.');
          if (one('SELECT id FROM members WHERE email=?', email)) throw fail(409, 'Impossible de créer ce compte avec cette adresse.');
          const hashed = await passwordHash(password), memberId = id();
          try { run('INSERT INTO members VALUES (?,?,?,?,?,?,?)', memberId, email, hashed, p.name, p.city, JSON.stringify(p.trades), now()); }
          catch { throw fail(409, 'Impossible de créer ce compte avec cette adresse.'); }
          session(res, memberId);
          return send(201, { member: { id: memberId, email, ...p } });
        }
        if (req.method === 'POST' && path === '/api/login') {
          const input = await readJson(req), email = text(input.email, 254).toLowerCase();
          if (typeof input.password !== 'string' || input.password.length > 128) throw fail(401, 'Identifiants incorrects.');
          const m = one('SELECT * FROM members WHERE email=?', email);
          const hash = m?.password || ('00000000000000000000000000000000:' + '0'.repeat(128));
          if (!await checkPassword(input.password, hash) || !m) throw fail(401, 'Identifiants incorrects.');
          session(res, m.id);
          return send(200, { member: { ...publicMember(m), email: m.email } });
        }
        if (req.method === 'POST' && path === '/api/logout') {
          const cookie = (req.headers.cookie || '').split(';').map(x => x.trim()).find(x => x.startsWith('nokto_session='));
          if (cookie) run('DELETE FROM sessions WHERE token_hash=?', digest(cookie.slice('nokto_session='.length)));
          res.setHeader('Set-Cookie', 'nokto_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0' + (production ? '; Secure' : ''));
          return send(200, { ok: true });
        }
        if (req.method === 'PATCH' && path === '/api/profile') {
          const m = requireMember(req), p = profileFields(await readJson(req));
          run('UPDATE members SET name=?,city=?,trades=? WHERE id=?', p.name, p.city, JSON.stringify(p.trades), m.id);
          return send(200, { member: { id: m.id, email: m.email, ...p } });
        }
        if (req.method === 'GET' && path === '/api/jobs') {
          const category = text(url.searchParams.get('category'), 80), city = text(url.searchParams.get('city'), 80);
          const rows = query("SELECT j.id,j.category,j.city,j.title,j.description,j.created_at,m.name FROM jobs j JOIN members m ON m.id=j.owner_id WHERE j.status='open' AND j.recipient_id IS NULL AND (?='' OR j.category=?) ORDER BY j.created_at DESC LIMIT 200", category, category);
          const filtered = city ? rows.filter(j => j.city.toLocaleLowerCase('fr').includes(city.toLocaleLowerCase('fr'))) : rows;
          return send(200, filtered.slice(0, 50));
        }
        if (req.method === 'POST' && path === '/api/jobs') {
          const m = requireMember(req), input = await readJson(req);
          const category = text(input.category, 80), city = text(input.city, 80), title = text(input.title, 100), description = text(input.description, 2000);
          if (!categorySet.has(category) || city.length < 2 || title.length < 5 || description.length < 20) throw fail(400, 'Complétez la catégorie, la ville, le titre et la description.');
          const jobId = id();
          const recipient = text(input.recipientId, 50) || null;
          if (recipient && (recipient === m.id || !one("SELECT id FROM members WHERE id=? AND trades!='[]'", recipient))) throw fail(400, 'Prestataire indisponible.');
          run('INSERT INTO jobs (id,owner_id,category,city,title,description,status,selected_offer,created_at,recipient_id) VALUES (?,?,?,?,?,?,?,?,?,?)', jobId, m.id, category, city, title, description, 'open', null, now(), recipient);
          return send(201, { id: jobId });
        }
        const jobMatch = path.match(/^\/api\/jobs\/([a-f0-9-]+)$/);
        if (req.method === 'GET' && jobMatch) {
          const m = member(req);
          const j = one('SELECT j.*,m.name FROM jobs j JOIN members m ON m.id=j.owner_id WHERE j.id=?', jobMatch[1]);
          if (!j || (j.recipient_id && j.owner_id !== m?.id && j.recipient_id !== m?.id) ||
            (j.status !== 'open' && j.owner_id !== m?.id && j.recipient_id !== m?.id && !one('SELECT id FROM offers WHERE job_id=? AND member_id=?', j.id, m?.id || ''))) throw fail(404, 'Demande introuvable.');
          return send(200, { id:j.id, category:j.category, city:j.city, title:j.title, description:j.description, status:j.status, created_at:j.created_at, name:j.name, own:j.owner_id === m?.id, private:Boolean(j.recipient_id) });
        }
        const offerMatch = path.match(/^\/api\/jobs\/([a-f0-9-]+)\/offers$/);
        if (req.method === 'POST' && offerMatch) {
          const m = requireMember(req), input = await readJson(req);
          const job = one('SELECT * FROM jobs WHERE id=?', offerMatch[1]);
          if (!job || job.status !== 'open') throw fail(404, 'Demande indisponible.');
          if (job.recipient_id && job.recipient_id !== m.id) throw fail(404, 'Demande indisponible.');
          if (job.owner_id === m.id) throw fail(400, 'Vous ne pouvez pas répondre à votre demande.');
          const price = Number(input.price), message = text(input.message, 1500);
          if (!Number.isInteger(price) || price < 0 || price > 10000000 || message.length < 10) throw fail(400, 'Indiquez un prix et un message de présentation.');
          if (one('SELECT id FROM offers WHERE job_id=? AND member_id=?', job.id, m.id)) throw fail(409, 'Vous avez déjà répondu.');
          const offerId = id();
          run('INSERT INTO offers VALUES (?,?,?,?,?,?)', offerId, job.id, m.id, price, message, now());
          return send(201, { id: offerId });
        }
        if (req.method === 'GET' && path === '/api/dashboard') {
          const m = requireMember(req);
          const jobs = query('SELECT id,category,city,title,description,status,selected_offer,created_at FROM jobs WHERE owner_id=? ORDER BY created_at DESC', m.id);
          const incoming = query('SELECT id,category,city,title,description,status,created_at FROM jobs WHERE recipient_id=? ORDER BY created_at DESC', m.id);
          const offers = query(`SELECT o.id,o.job_id,o.price,o.message,o.created_at,j.title,j.status,j.selected_offer,j.owner_id,
            a.name AS author_name,p.name AS provider_name FROM offers o JOIN jobs j ON j.id=o.job_id
            JOIN members a ON a.id=j.owner_id JOIN members p ON p.id=o.member_id
            WHERE j.owner_id=? OR o.member_id=? ORDER BY o.created_at DESC`, m.id, m.id);
          return send(200, { jobs, incoming, offers: offers.map(o => ({ ...o, mine: o.owner_id === m.id, owner_id: undefined })) });
        }
        const action = path.match(/^\/api\/jobs\/([a-f0-9-]+)\/(select|complete|cancel|review|report)$/);
        if (req.method === 'POST' && action) {
          const m = requireMember(req), input = await readJson(req);
          const j = one('SELECT * FROM jobs WHERE id=?', action[1]);
          if (!j) throw fail(404, 'Demande introuvable.');
          if (action[2] === 'report') {
            if (j.recipient_id && j.owner_id !== m.id && j.recipient_id !== m.id) throw fail(404, 'Demande introuvable.');
            const reason = text(input.reason, 500);
            if (reason.length < 10) throw fail(400, 'Précisez le motif du signalement.');
            if (one('SELECT id FROM reports WHERE job_id=? AND member_id=?', j.id, m.id)) throw fail(409, 'Signalement déjà enregistré.');
            run('INSERT INTO reports VALUES (?,?,?,?,?)', id(), j.id, m.id, reason, now());
            return send(201, { ok:true });
          }
          if (j.owner_id !== m.id) throw fail(403, 'Action réservée à l’auteur.');
          if (action[2] === 'select') {
            const offer = one('SELECT id FROM offers WHERE id=? AND job_id=?', text(input.offerId, 50), j.id);
            if (j.status !== 'open' || !offer) throw fail(400, 'Proposition indisponible.');
            run("UPDATE jobs SET status='assigned',selected_offer=? WHERE id=?", offer.id, j.id);
          } else if (action[2] === 'complete') {
            if (j.status !== 'assigned') throw fail(400, 'Demande non attribuée.');
            run("UPDATE jobs SET status='completed' WHERE id=?", j.id);
          } else if (action[2] === 'cancel') {
            if (j.status !== 'open') throw fail(400, 'Seule une demande ouverte peut être annulée.');
            run("UPDATE jobs SET status='cancelled' WHERE id=?", j.id);
          } else if (action[2] === 'review') {
            const rating = Number(input.rating), comment = text(input.comment, 500);
            const o = one('SELECT member_id FROM offers WHERE id=?', j.selected_offer || '');
            if (j.status !== 'completed' || !o || !Number.isInteger(rating) || rating < 1 || rating > 5) throw fail(400, 'Évaluation indisponible.');
            if (one('SELECT job_id FROM reviews WHERE job_id=?', j.id)) throw fail(409, 'Évaluation déjà enregistrée.');
            run('INSERT INTO reviews VALUES (?,?,?,?,?,?)', j.id, m.id, o.member_id, rating, comment, now());
          }
          return send(200, { ok:true });
        }
        const thread = path.match(/^\/api\/offers\/([a-f0-9-]+)\/messages$/);
        if (thread && (req.method === 'GET' || req.method === 'POST')) {
          const m = requireMember(req), o = offerAccess(thread[1], m);
          if (req.method === 'GET') return send(200, { title:o.title, messages:query('SELECT x.id,x.body,x.created_at,x.sender_id,m.name FROM messages x JOIN members m ON m.id=x.sender_id WHERE x.offer_id=? ORDER BY x.created_at,x.rowid', o.id).map(x => ({ ...x, mine:x.sender_id === m.id, sender_id:undefined })) });
          const input = await readJson(req), body = text(input.body, 2000);
          if (!body) throw fail(400, 'Message vide.');
          run('INSERT INTO messages VALUES (?,?,?,?,?)', id(), o.id, m.id, body, now());
          return send(201, { ok:true });
        }
        throw fail(404, 'Ressource introuvable.');
      }
      if (!['GET','HEAD'].includes(req.method)) throw fail(405, 'Méthode non autorisée.');
      let pathname;
      try { pathname = decodeURIComponent(path); } catch { throw fail(400, 'Adresse invalide.'); }
      const file = resolve(root, '.' + (pathname === '/' ? '/index.html' : pathname));
      if (!file.startsWith(root + sep) || !types[extname(file)]) throw fail(404, 'Page introuvable.');
      let bytes;
      try { bytes = await readFile(file); } catch { throw fail(404, 'Page introuvable.'); }
      res.writeHead(200, { ...securityHeaders, 'Content-Type':types[extname(file)] });
      res.end(req.method === 'HEAD' ? undefined : bytes);
    } catch (error) {
      if (!res.headersSent) send(error.status || 500, { error:error.status ? error.message : 'Une erreur est survenue.' });
      else res.end();
    }
  });
  server.on('close', () => db.close());
  return server;
}
