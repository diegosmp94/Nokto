import { createServer } from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { chmodSync } from 'node:fs';
import { resolve, extname, sep } from 'node:path';
import { randomBytes, randomUUID, scrypt as scryptCallback, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';
import { DatabaseSync } from 'node:sqlite';
import { createMailer } from './mail.mjs';
import { createPayments } from './payments.mjs';
import { relevanceScore } from '../public/discovery-core.js';
import { createDiscovery } from './discovery.mjs';
import { createAdminApi } from './admin-api.mjs';
import { createPerformance } from './performance.mjs';
import { createBilling } from './billing.mjs';
import { createCalendar } from './calendar.mjs';
import { createNotificationDelivery } from './notifications.mjs';
import { createDisputes } from './disputes.mjs';
import { normalizeQuote, calculateQuote, MAX_CENTS } from '../public/quote-core.js';
import { offerFormulas, selectQuote } from './quote-service.mjs';

const scrypt = promisify(scryptCallback);
export const categories = [
  'Plomberie', 'Électricité', 'Menuiserie', 'Peinture', 'Maçonnerie', 'Rénovation',
  'Ménage', 'Jardinage', 'Déménagement', 'Informatique', 'Climatisation et chauffage',
  'Carrelage', 'Montage de meubles', 'Installation de cuisine', 'Services à la personne', 'Autres services'
];
const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.webp': 'image/webp' };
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
function jobPreferences(input) {
  const min=input.budgetMinCents ?? null, max=input.budgetMaxCents ?? null;
  for (const n of [min,max]) if (n !== null && (!Number.isSafeInteger(n) || n<50 || n>MAX_CENTS)) throw fail(400,'Budget invalide.');
  if ((min !== null && max === null) || (min !== null && min>max)) throw fail(400,'La limite haute du budget doit couvrir la limite basse.');
  const urgency=input.urgency ?? 'flexible', materials=input.materials ?? 'a_preciser';
  if (!['urgent','semaine','flexible'].includes(urgency) || !['prestataire','client','a_preciser'].includes(materials)) throw fail(400,'Préférences invalides.');
  return {min,max,share:input.shareBudget === true && max !== null ? 1 : 0,urgency,materials};
}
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
async function readJson(req,limit=16384) {
  if (!req.headers['content-type']?.startsWith('application/json')) throw fail(415, 'Format JSON requis.');
  if (Number(req.headers['content-length'] || 0) > limit) throw fail(413, 'Demande trop volumineuse.');
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw fail(413, 'Demande trop volumineuse.');
    chunks.push(chunk);
  }
  try {
    const value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!value || Array.isArray(value) || typeof value !== 'object') throw new Error();
    return value;
  } catch { throw fail(400, 'Format invalide.'); }
}
function profileFields(input, categorySet) {
  const name = text(input.name, 60), city = text(input.city, 80);
  const kind = input.kind === 'professionnel' ? 'professionnel' : 'particulier';
  const businessName = text(input.businessName, 120), businessAddress = text(input.businessAddress, 200);
  const siret = text(input.siret, 30).replace(/\s/g, '');
  if (kind === 'professionnel' && (!businessName || !businessAddress || !/^\d{14}$/.test(siret))) {
    throw fail(400, 'Indiquez la raison sociale, l’adresse professionnelle et le SIRET à 14 chiffres.');
  }
  const trades = Array.isArray(input.trades) ? [...new Set(input.trades.filter(x => categorySet.has(x)))] : [];
  if (trades.length > 8) throw fail(400, 'Sélectionnez huit métiers au maximum.');
  if (name.length < 2 || city.length < 2) throw fail(400, 'Indiquez un nom et une ville.');
  return { name, city, trades, kind, businessName:kind === 'professionnel' ? businessName : '', businessAddress:kind === 'professionnel' ? businessAddress : '', siret:kind === 'professionnel' ? siret : '' };
}
export async function createApp({ publicDir = resolve('public'), dbPath = resolve('data/nokto.sqlite'), business = null, origin = '', production = false, mailer, platformBilling = null, allowIndividuals = true, requireApproval = production, paymentOptions = {}, notificationWorker = true } = {}) {
  if (production && (!business || !/^https:\/\/[^/]+$/.test(origin))) throw new Error('Production requires business configuration and HTTPS public origin.');
  if (dbPath !== ':memory:') await mkdir(resolve(dbPath, '..'), { recursive: true, mode: 0o700 });
  if (production && !mailer) throw new Error('Production requires a configured mailer.');
  if (production && !platformBilling) throw new Error('Production requires validated platform billing configuration.');
  const sendMail = mailer || createMailer();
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
  if (!db.prepare('PRAGMA table_info(reviews)').all().some(column => column.name === 'hidden')) {
    db.exec('ALTER TABLE reviews ADD COLUMN hidden INTEGER NOT NULL DEFAULT 0');
  }
  if (!db.prepare('PRAGMA table_info(offers)').all().some(column => column.name === 'price_cents')) {
    db.exec('ALTER TABLE offers ADD COLUMN price_cents INTEGER');
    db.exec('UPDATE offers SET price_cents=price*100');
  }
  for (const [table,columns] of Object.entries({
    offers:{quote_data:'TEXT'},
    jobs:{budget_min_cents:'INTEGER',budget_max_cents:'INTEGER',share_budget:'INTEGER NOT NULL DEFAULT 0',
      urgency:"TEXT NOT NULL DEFAULT 'flexible'",materials:"TEXT NOT NULL DEFAULT 'a_preciser'",
      selected_option_id:'TEXT',selected_extras:'TEXT',selected_price_cents:'INTEGER'}
  })) {
    const existing=new Set(db.prepare('PRAGMA table_info(' + table + ')').all().map(c=>c.name));
    for (const [name,definition] of Object.entries(columns)) if (!existing.has(name)) db.exec('ALTER TABLE ' + table + ' ADD COLUMN ' + name + ' ' + definition);
  }
  if (!db.prepare('PRAGMA table_info(reviews)').all().some(column => column.name === 'public_id')) {
    db.exec('ALTER TABLE reviews ADD COLUMN public_id TEXT');
    for (const row of db.prepare('SELECT job_id FROM reviews').all()) {
      db.prepare('UPDATE reviews SET public_id=? WHERE job_id=?').run(id(), row.job_id);
    }
  }
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS reviews_public_id ON reviews(public_id)');
  const memberColumns = new Set(db.prepare('PRAGMA table_info(members)').all().map(c => c.name));
  for (const [name, definition] of Object.entries({
    verified_at:'TEXT', kind:"TEXT NOT NULL DEFAULT 'particulier'", business_name:"TEXT NOT NULL DEFAULT ''",
    business_address:"TEXT NOT NULL DEFAULT ''", siret:"TEXT NOT NULL DEFAULT ''",
    professional_status:"TEXT NOT NULL DEFAULT 'pending'", terms_hash:"TEXT NOT NULL DEFAULT ''", terms_at:'TEXT'
  })) if (!memberColumns.has(name)) db.exec('ALTER TABLE members ADD COLUMN ' + name + ' ' + definition);
  db.exec(`CREATE TABLE IF NOT EXISTS account_tokens (
    token_hash TEXT PRIMARY KEY, member_id TEXT NOT NULL REFERENCES members(id),
    purpose TEXT NOT NULL, expires INTEGER NOT NULL, UNIQUE(member_id, purpose)
  )`);
  db.exec(`CREATE TABLE IF NOT EXISTS notifications (
    id TEXT PRIMARY KEY, member_id TEXT NOT NULL REFERENCES members(id), body TEXT NOT NULL,
    created_at TEXT NOT NULL, read_at TEXT
  ); CREATE INDEX IF NOT EXISTS notifications_member ON notifications(member_id,created_at)`);
  db.exec(`CREATE TABLE IF NOT EXISTS support_tickets (
    id TEXT PRIMARY KEY, email TEXT NOT NULL, category TEXT NOT NULL, reference TEXT NOT NULL,
    body TEXT NOT NULL, status TEXT NOT NULL, created_at TEXT NOT NULL
  )`);
  const query = (sql, ...args) => db.prepare(sql).all(...args);
  const one = (sql, ...args) => db.prepare(sql).get(...args);
  const run = (sql, ...args) => db.prepare(sql).run(...args);
  const root = resolve(publicDir);
  const termsHash = business ? digest([business.terms, business.professionalTerms, business.platformRole].join('\\n')) : '';
  const eligible = "(m.suspended_at IS NULL AND (m.kind='professionnel' AND (?=0 OR m.professional_status='approved') OR m.kind='particulier' AND ?=1))";
  const discovery=createDiscovery({db,initialCategories:categories});
  db.function('discovery_score',{deterministic:true},relevanceScore);
  db.function('matches_discovery',{deterministic:true},(value,q)=>Number(discovery.matches(value,q)));
  const activeCategories=()=>discovery.categories();
  const categorySet=new Set(activeCategories());
  const delivery=createNotificationDelivery({db,sendMail,origin,enabled:notificationWorker});
  function notify(memberId, body) {
    const notificationId=id();
    run('INSERT INTO notifications VALUES (?,?,?,?,NULL)', notificationId, memberId, body, now());
    delivery.enqueue(notificationId,memberId);
  }
  const billing=createBilling({db,platformBilling});
  let disputes;
  const payments = createPayments({ db, origin:origin || 'http://127.0.0.1:3000', notify,
    onPayment:jobId=>billing.onPayment(jobId),onRefundEvent:refund=>disputes.applyRefund(refund),...paymentOptions });
  const calendar=createCalendar({db,notify});
  disputes=createDisputes({db,notify,payments,billing});
  const performance = createPerformance();
  const admin = createAdminApi({ db, member, requireMember, readJson, checkPassword, production, notify, throttle,
    performance,billing,calendar,disputes,delivery,discovery,categorySet });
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
    return one('SELECT m.* FROM sessions s JOIN members m ON m.id=s.member_id WHERE s.token_hash=? AND s.expires>? AND m.suspended_at IS NULL', digest(token), Date.now()) || null;
  }
  function requireMember(req) {
    const m = member(req);
    if (!m) throw fail(401, 'Connectez-vous pour continuer.');
    if (!m.verified_at) throw fail(403, 'Vérifiez votre adresse e-mail pour continuer.');
    if (business && m.terms_hash !== termsHash) throw fail(403, 'Acceptez les conditions en vigueur pour continuer.');
    return m;
  }
  function session(res, memberId) {
    const token = randomBytes(32).toString('hex');
    run('DELETE FROM sessions WHERE expires<=?', Date.now());
    run('INSERT INTO sessions VALUES (?,?,?)', digest(token), memberId, Date.now() + 7 * 86400000);
    res.setHeader('Set-Cookie', 'nokto_session=' + token + '; HttpOnly; SameSite=Lax; Path=/; Max-Age=604800' + (production ? '; Secure' : ''));
  }
  function publicMember(m) { return { id:m.id, name:m.name, city:m.city, trades:JSON.parse(m.trades),
    verified:Boolean(m.verified_at), kind:m.kind, businessName:m.business_name, businessAddress:m.business_address,
    siret:m.siret, professionalStatus:m.professional_status, termsAccepted:!business || m.terms_hash === termsHash, isAdmin:admin.isAdmin(m.id) }; }
  async function issueToken(m, purpose, reqOrigin) {
    const lifetime = purpose === 'verify' ? 86400000 : 3600000;
    const previous = one('SELECT expires FROM account_tokens WHERE member_id=? AND purpose=?', m.id, purpose);
    if (previous && previous.expires > Date.now() + lifetime - 60000) return false;
    const token = randomBytes(32).toString('hex');
    const base = origin || reqOrigin;
    run('INSERT OR REPLACE INTO account_tokens (token_hash,member_id,purpose,expires) VALUES (?,?,?,?)',
      digest(token), m.id, purpose, Date.now() + lifetime);
    const link = base + '/compte.html#' + purpose + '=' + token;
    try {
      await sendMail({ to:m.email, subject:purpose === 'verify' ? 'Vérifiez votre adresse e-mail · Mon intervenant' : 'Réinitialisez votre mot de passe · Mon intervenant',
        body:(purpose === 'verify' ? 'Confirmez votre adresse e-mail' : 'Choisissez un nouveau mot de passe') + ' en ouvrant ce lien :\n' + link + '\nSi vous n’êtes pas à l’origine de cette demande, ignorez ce message.' });
      return true;
    } catch { return false; }
  }
  function offerAccess(offerId, m) {
    const o = one('SELECT o.*, j.owner_id, j.status, j.selected_offer, j.selected_option_id,j.selected_extras,j.selected_price_cents,j.title FROM offers o JOIN jobs j ON j.id=o.job_id WHERE o.id=?', offerId);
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
      performance.observe(req, res, path);
      if (req.method === 'GET' && path === '/healthz') return send(200, { ok:true });
      if (req.method === 'POST' && path === '/api/payments/webhook') return send(200, await payments.webhook(req));
      if (path.startsWith('/api/')) {
        if (['POST','PATCH','DELETE'].includes(req.method)) {
          if (req.headers.origin !== (origin || 'http://' + req.headers.host)) throw fail(403, 'Origine refusée.');
          throttle(req, 'mutation', 120);
          if (['/api/login','/api/register','/api/forgot','/api/verify','/api/reset','/api/resend-verification'].includes(path)) throttle(req, 'auth', 20);
        }
        if (path.startsWith('/api/admin/')) return send(200, await admin.handle(req, res, url));
        if (req.method === 'POST' && path === '/api/telemetry') {
          throttle(req,'telemetry',120);
          if (!performance.recordBrowser(await readJson(req))) throw fail(400,'Mesure invalide.');
          return send(200,{ok:true});
        }
        if (req.method === 'GET' && path === '/api/legal') return send(200, { configured: Boolean(business), ...(business || {}) });
        if (req.method === 'GET' && path === '/api/categories') return send(200, activeCategories());
        if (req.method === 'GET' && path === '/api/settings') return send(200, { allowIndividuals, requireApproval, paymentsEnabled:payments.enabled, commissionPercent:20 });
        if (req.method === 'POST' && path === '/api/support') {
          throttle(req, 'support', 10);
          const input = await readJson(req), email = text(input.email, 254).toLowerCase();
          const category = text(input.category, 30), reference = text(input.reference, 120), body = text(input.body, 3000);
          if (!validEmail(email) || !['aide','signalement','donnees'].includes(category) || body.length < 20) {
            throw fail(400, 'Indiquez une adresse e-mail, un motif et une description détaillée.');
          }
          const ticket = id();
          run('INSERT INTO support_tickets VALUES (?,?,?,?,?,?,?)', ticket, email, category, reference, body, 'open', now());
          return send(201, { id:ticket });
        }
        if (req.method === 'POST' && path === '/api/discovery/event') {
          throttle(req,'discovery',120);
          const input=await readJson(req);
          if (!['search','profile_view'].includes(input.event)) throw fail(400,'Événement invalide.');
          discovery.count(input.event); return send(200,{ok:true});
        }
        const favoriteMatch=path.match(/^\/api\/favorites\/([a-f0-9-]+)$/);
        if (favoriteMatch && ['POST','DELETE'].includes(req.method)) {
          const m=requireMember(req);
          const p=one("SELECT m.id FROM members m WHERE m.id=? AND m.id!=? AND m.verified_at IS NOT NULL AND m.trades!='[]' AND "+eligible,
            favoriteMatch[1],m.id,Number(requireApproval),Number(allowIndividuals));
          if (!p) throw fail(404,'Profil indisponible.');
          if(req.method==='POST') {
            if(run('INSERT OR IGNORE INTO provider_favorites VALUES (?,?,?)',m.id,p.id,now()).changes) discovery.count('favorite_add');
          } else run('DELETE FROM provider_favorites WHERE member_id=? AND provider_id=?',m.id,p.id);
          return send(200,{ok:true});
        }
        if (req.method==='GET' && path==='/api/favorites') {
          const m=requireMember(req);
          return send(200,query('SELECT provider_id FROM provider_favorites WHERE member_id=? ORDER BY created_at DESC',m.id).map(x=>x.provider_id));
        }
        if (req.method === 'GET' && path === '/api/providers') {
          const category = text(url.searchParams.get('category'), 80);
          const city = searchText(text(url.searchParams.get('city'), 80));
          const q=text(url.searchParams.get('q'),100), sort=url.searchParams.get('sort') || 'relevance';
          const minRating=Number(url.searchParams.get('rating') || 0);
          if (category && !categorySet.has(category)) throw fail(400, 'Métier inconnu.');
          if (!['relevance','rating','reviews','name'].includes(sort) || ![0,3,4,4.5].includes(minRating)) throw fail(400,'Filtres invalides.');
          const favorites=url.searchParams.get('favorites')==='1' ? requireMember(req).id : '';
          const rawOffset = Number(url.searchParams.get('offset') || 0);
          const offset = Number.isSafeInteger(rawOffset) ? Math.max(0, Math.min(rawOffset, 1000000)) : 0;
          const limit = 24;
          const where = `m.verified_at IS NOT NULL AND m.trades!='[]' AND ` + eligible + ` AND (?='' OR EXISTS (SELECT 1 FROM json_each(m.trades) WHERE value=?))
            AND (?='' OR instr(search_text(m.city),?)>0)
            AND (?='' OR matches_discovery(m.name || ' ' || m.city || ' ' || (SELECT group_concat(value,' ') FROM json_each(m.trades)),?))
            AND (?='' OR EXISTS(SELECT 1 FROM provider_favorites f WHERE f.member_id=? AND f.provider_id=m.id))
            AND (?=0 OR (SELECT avg(rating) FROM reviews WHERE provider_id=m.id AND hidden=0)>=?)`;
          const args = [Number(requireApproval), Number(allowIndividuals), category, category, city, city,q,q,favorites,favorites,minRating,minRating];
          const total = one('SELECT COUNT(*) AS count FROM members m WHERE ' + where, ...args).count;
          const orders={relevance:"discovery_score(m.name || ' ' || m.city || ' ' || m.trades,?) DESC, CASE WHEN search_text(m.city)=? THEN 0 ELSE 1 END, reviews DESC, m.name, m.id",
            rating:'rating DESC,reviews DESC,m.name,m.id',reviews:'reviews DESC,rating DESC,m.name,m.id',name:'m.name,m.id'};
          const providers = query(`SELECT m.id,m.name,m.city,m.trades,m.kind,m.business_name,m.business_address,m.siret,m.professional_status,COUNT(r.job_id) AS reviews,AVG(r.rating) AS rating
            FROM members m LEFT JOIN reviews r ON r.provider_id=m.id AND r.hidden=0 WHERE ` + where +
            ' GROUP BY m.id ORDER BY '+orders[sort]+' LIMIT ? OFFSET ?',
            ...args, ...(sort==='relevance'?[q,city]:[]), limit, offset);
          return send(200, { items:providers.map(p => ({ ...p, trades:JSON.parse(p.trades) })), total, offset, limit });
        }
        const providerMatch = path.match(/^\/api\/providers\/([a-f0-9-]+)$/);
        if (req.method === 'GET' && providerMatch) {
          const p = one(`SELECT m.id,m.name,m.city,m.trades,m.kind,m.business_name,m.business_address,m.siret,m.professional_status,COUNT(r.job_id) AS reviews,AVG(r.rating) AS rating
            FROM members m LEFT JOIN reviews r ON r.provider_id=m.id AND r.hidden=0
            WHERE m.id=? AND m.verified_at IS NOT NULL AND m.trades!='[]' AND ` + eligible + ' GROUP BY m.id',
            providerMatch[1], Number(requireApproval), Number(allowIndividuals));
          if (!p) throw fail(404, 'Profil introuvable.');
          const reviews = query(`SELECT r.public_id,r.rating,r.comment,r.created_at,m.name FROM reviews r
            JOIN members m ON m.id=r.reviewer_id WHERE r.provider_id=? AND r.hidden=0
            ORDER BY r.created_at DESC LIMIT 50`, p.id);
          return send(200, { ...p, trades:JSON.parse(p.trades), reviewItems:reviews });
        }
        const reviewReport = path.match(/^\/api\/reviews\/([a-f0-9-]+)\/report$/);
        if (req.method === 'POST' && reviewReport) {
          const m = requireMember(req), input = await readJson(req);
          const review = one('SELECT job_id FROM reviews WHERE public_id=? AND provider_id=?', reviewReport[1], m.id);
          if (!review) throw fail(404, 'Avis introuvable.');
          const reason = text(input.reason, 1000);
          if (reason.length < 20) throw fail(400, 'Précisez le motif de votre signalement.');
          const previous = one("SELECT id FROM support_tickets WHERE reference=? AND category='signalement' AND status='open'", reviewReport[1]);
          if (previous) throw fail(409, 'Cet avis fait déjà l’objet d’un signalement.');
          run('INSERT INTO support_tickets VALUES (?,?,?,?,?,?,?)', id(), m.email, 'signalement', reviewReport[1], reason, 'open', now());
          return send(201, { ok:true });
        }
        if (req.method === 'GET' && path === '/api/me') {
          const m = member(req);
          return send(200, { member: m ? { ...publicMember(m), email: m.email } : null });
        }
        if (path === '/api/billing/profile' && (req.method==='GET' || req.method==='POST')) {
          const m=requireMember(req);
          if (req.method==='GET') return send(200,{profile:billing.profile(m.id)});
          return send(200,{profile:billing.saveProfile(m,await readJson(req))});
        }
        if (req.method==='GET' && path==='/api/billing/documents') {
          const m=requireMember(req); return send(200,{items:billing.list(m.id)});
        }
        const documentMatch=path.match(/^\/api\/billing\/documents\/([a-f0-9-]+)$/);
        if (req.method==='GET' && documentMatch) {
          const m=requireMember(req), doc=billing.document(m.id,documentMatch[1]), pdf=doc.pdf;
          res.writeHead(200,{...securityHeaders,'Content-Type':'application/pdf','Cache-Control':'no-store',
            'Content-Disposition':'attachment; filename="'+doc.number.replace(/[^A-Z0-9-]/g,'')+'.pdf"','Content-Length':pdf.length});
          return res.end(pdf);
        }
        if (path==='/api/calendar' && (req.method==='GET' || req.method==='POST')) {
          const m=requireMember(req);
          if (req.method==='GET') return send(200,calendar.own(m.id));
          if ((!allowIndividuals && m.kind!=='professionnel') ||
            (requireApproval && m.kind==='professionnel' && m.professional_status!=='approved'))
            throw fail(403,'Profil prestataire autorisé requis.');
          return send(201,calendar.add(m,await readJson(req)));
        }
        const removeSlot=path.match(/^\/api\/calendar\/([a-f0-9-]+)\/remove$/);
        if (req.method==='POST' && removeSlot) {
          const m=requireMember(req); await readJson(req); return send(200,calendar.remove(m.id,removeSlot[1]));
        }
        const bookingMatch=path.match(/^\/api\/jobs\/([a-f0-9-]+)\/booking(?:\/(cancel))?$/);
        if (bookingMatch) {
          const m=requireMember(req);
          if (req.method==='GET' && !bookingMatch[2]) return send(200,calendar.view(m.id,bookingMatch[1],Number(url.searchParams.get('duration') || 60)));
          if (req.method==='POST') {
            const input=await readJson(req);
            return send(200,bookingMatch[2]?calendar.cancel(m.id,bookingMatch[1]):calendar.book(m.id,bookingMatch[1],input));
          }
        }
        const disputeMatch=path.match(/^\/api\/jobs\/([a-f0-9-]+)\/dispute$/);
        if (disputeMatch && (req.method==='GET' || req.method==='POST')) {
          const m=requireMember(req);
          if (req.method==='GET') return send(200,{dispute:disputes.view(m.id,disputeMatch[1])});
          return send(201,disputes.open(m.id,disputeMatch[1],await readJson(req)));
        }
        if (req.method==='GET' && path==='/api/history') {
          const m=requireMember(req), kind=url.searchParams.get('kind') || '';
          if(!['','demande','devis','document'].includes(kind)) throw fail(400,'Filtre invalide.');
          const raw=Number(url.searchParams.get('offset') || 0);
          const offset=Number.isSafeInteger(raw)?Math.max(0,Math.min(raw,1000000)):0;
          const rows=query(`WITH entries AS (
            SELECT 'demande' AS kind,j.id,j.title,j.status,j.created_at FROM jobs j WHERE j.owner_id=? OR j.recipient_id=?
            UNION ALL
            SELECT 'devis',o.id,j.title,j.status,o.created_at FROM offers o JOIN jobs j ON j.id=o.job_id WHERE o.member_id=? OR j.owner_id=?
            UNION ALL
            SELECT 'document',d.id,j.title,d.kind,d.created_at FROM billing_documents d JOIN jobs j ON j.id=d.job_id WHERE d.issuer_id=? OR d.client_id=?
            UNION ALL
            SELECT 'document',d.id,j.title,d.kind,d.created_at FROM platform_billing_documents d JOIN jobs j ON j.id=d.job_id WHERE d.recipient_id=?
          ) SELECT * FROM entries WHERE (?='' OR kind=?) ORDER BY created_at DESC,kind,id LIMIT 51 OFFSET ?`,
            m.id,m.id,m.id,m.id,m.id,m.id,m.id,kind,kind,offset);
          return send(200,{items:rows.slice(0,50),next:rows.length>50?offset+50:null});
        }
        if (req.method==='GET' && path==='/api/operations') {
          const m=requireMember(req);
          return send(200,{items:query(`SELECT j.id,j.title,j.status,p.status AS payment_status,
            d.id AS dispute_id,d.status AS dispute_status FROM payment_orders p JOIN jobs j ON j.id=p.job_id
            LEFT JOIN service_disputes d ON d.job_id=j.id WHERE p.owner_id=? OR p.provider_id=?
            ORDER BY j.created_at DESC LIMIT 100`,m.id,m.id)});
        }
        if (req.method === 'GET' && path === '/api/notifications') {
          const m = requireMember(req);
          const items = query('SELECT id,body,created_at,read_at FROM notifications WHERE member_id=? ORDER BY created_at DESC, rowid DESC LIMIT 50', m.id);
          return send(200, { items, unread:one('SELECT COUNT(*) AS count FROM notifications WHERE member_id=? AND read_at IS NULL', m.id).count });
        }
        if (req.method === 'POST' && path === '/api/notifications/read') {
          const m = requireMember(req);
          run('UPDATE notifications SET read_at=? WHERE member_id=? AND read_at IS NULL', now(), m.id);
          return send(200, { ok:true });
        }
        if (req.method === 'POST' && path === '/api/register') {
          const input = await readJson(req);
          const p = profileFields(input,categorySet), email = text(input.email, 254).toLowerCase(), password = input.password;
          if (business && input.termsAccepted !== true) throw fail(400, 'Acceptez les conditions d’utilisation.');
          if (!allowIndividuals && p.kind === 'particulier' && p.trades.length) throw fail(400, 'Les prestations sont réservées aux professionnels.');
          if (!validEmail(email) || typeof password !== 'string' || password.length < 12 || password.length > 128) throw fail(400, 'Adresse e-mail ou mot de passe invalide. Minimum 12 caractères.');
          if (one('SELECT id FROM members WHERE email=?', email)) throw fail(409, 'Impossible de créer ce compte avec cette adresse.');
          const hashed = await passwordHash(password), memberId = id();
          try { run('INSERT INTO members (id,email,password,name,city,trades,created_at,kind,business_name,business_address,siret) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
            memberId, email, hashed, p.name, p.city, JSON.stringify(p.trades), now(), p.kind, p.businessName, p.businessAddress, p.siret); }
          catch { throw fail(409, 'Impossible de créer ce compte avec cette adresse.'); }
          session(res, memberId);
          if (business) run('UPDATE members SET terms_hash=?,terms_at=? WHERE id=?', termsHash, now(), memberId);
          const mailSent = await issueToken({ id:memberId, email }, 'verify', req.headers.origin);
          return send(201, { member:{ id:memberId, email, ...p, verified:false, professionalStatus:'pending', termsAccepted:true }, mailSent });
        }
        if (req.method === 'POST' && path === '/api/login') {
          const input = await readJson(req), email = text(input.email, 254).toLowerCase();
          if (typeof input.password !== 'string' || input.password.length > 128) throw fail(401, 'Identifiants incorrects.');
          const m = one('SELECT * FROM members WHERE email=?', email);
          const hash = m?.password || ('00000000000000000000000000000000:' + '0'.repeat(128));
          if (!await checkPassword(input.password, hash) || !m) throw fail(401, 'Identifiants incorrects.');
          if (m.suspended_at) throw fail(403, 'Ce compte est suspendu. Contactez l’assistance.');
          session(res, m.id);
          return send(200, { member: { ...publicMember(m), email: m.email } });
        }
        if (req.method === 'POST' && path === '/api/resend-verification') {
          const m = member(req);
          if (!m) throw fail(401, 'Connectez-vous pour continuer.');
          if (m.verified_at) return send(200, { ok:true });
          if (!await issueToken(m, 'verify', req.headers.origin)) throw fail(503, 'Envoi de l’e-mail indisponible. Réessayez plus tard.');
          return send(200, { ok:true });
        }
        if (req.method === 'POST' && path === '/api/accept-terms') {
          const m = member(req);
          if (!m?.verified_at) throw fail(401, 'Vérifiez votre compte.');
          const input = await readJson(req);
          if (!business || input.accepted !== true) throw fail(400, 'Acceptation requise.');
          run('UPDATE members SET terms_hash=?,terms_at=? WHERE id=?', termsHash, now(), m.id);
          return send(200, { ok:true });
        }
        if (req.method === 'POST' && path === '/api/forgot') {
          const input = await readJson(req), email = text(input.email, 254).toLowerCase();
          const m = one('SELECT id,email FROM members WHERE email=?', email);
          if (m) void issueToken(m, 'reset', req.headers.origin).catch(() => {});
          return send(200, { ok:true });
        }
        if (req.method === 'POST' && ['/api/verify','/api/reset'].includes(path)) {
          const input = await readJson(req), token = text(input.token, 64);
          const purpose = path === '/api/verify' ? 'verify' : 'reset';
          if (!/^[a-f0-9]{64}$/.test(token)) throw fail(400, 'Lien invalide ou expiré.');
          const record = one('SELECT * FROM account_tokens WHERE token_hash=? AND purpose=? AND expires>?', digest(token), purpose, Date.now());
          if (!record) throw fail(400, 'Lien invalide ou expiré.');
          let hashed;
          if (purpose === 'verify') {
            const account = one('SELECT password FROM members WHERE id=?', record.member_id);
            if (typeof input.password !== 'string' || input.password.length > 128 || !await checkPassword(input.password, account.password)) {
              throw fail(400, 'Le mot de passe du compte est incorrect.');
            }
          }
          if (purpose === 'reset') {
            if (typeof input.password !== 'string' || input.password.length < 12 || input.password.length > 128) throw fail(400, 'Mot de passe de 12 à 128 caractères requis.');
            hashed = await passwordHash(input.password);
          }
          db.exec('BEGIN IMMEDIATE');
          try {
            const consumed = run('DELETE FROM account_tokens WHERE token_hash=? AND purpose=? AND expires>?', digest(token), purpose, Date.now());
            if (!consumed.changes) throw fail(400, 'Lien invalide ou expiré.');
            if (purpose === 'verify') run('UPDATE members SET verified_at=? WHERE id=?', now(), record.member_id);
            else {
              run('UPDATE members SET password=? WHERE id=?', hashed, record.member_id);
              run('DELETE FROM sessions WHERE member_id=?', record.member_id);
              admin.revoke(record.member_id);
              run('DELETE FROM account_tokens WHERE member_id=?', record.member_id);
            }
            db.exec('COMMIT');
          } catch (error) { db.exec('ROLLBACK'); throw error; }
          return send(200, { ok:true });
        }
        if (req.method === 'POST' && path === '/api/logout') {
          const current = member(req);
          if (current) admin.revoke(current.id);
          const cookie = (req.headers.cookie || '').split(';').map(x => x.trim()).find(x => x.startsWith('nokto_session='));
          if (cookie) run('DELETE FROM sessions WHERE token_hash=?', digest(cookie.slice('nokto_session='.length)));
          res.setHeader('Set-Cookie', 'nokto_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0' + (production ? '; Secure' : ''));
          return send(200, { ok: true });
        }
        if (req.method === 'PATCH' && path === '/api/profile') {
          const m = requireMember(req), p = profileFields(await readJson(req),categorySet);
          if (!allowIndividuals && p.kind === 'particulier' && p.trades.length) throw fail(400, 'Les prestations sont réservées aux professionnels.');
          const changed = m.siret !== p.siret || m.business_name !== p.businessName || m.business_address !== p.businessAddress || m.kind !== p.kind;
          run('UPDATE members SET name=?,city=?,trades=?,kind=?,business_name=?,business_address=?,siret=?,professional_status=? WHERE id=?',
            p.name, p.city, JSON.stringify(p.trades), p.kind, p.businessName, p.businessAddress, p.siret, changed ? 'pending' : m.professional_status, m.id);
          if (changed) billing.invalidate(m.id);
          return send(200, { member:{ ...publicMember(m), id:m.id, email:m.email, ...p, professionalStatus:changed ? 'pending' : m.professional_status } });
        }
        if (req.method === 'GET' && path === '/api/payment-account') {
          const m = requireMember(req);
          return send(200, await payments.accountStatus(m.id));
        }
        if (req.method === 'POST' && path === '/api/payment-account') {
          const m = requireMember(req);
          await readJson(req);
          if (requireApproval && m.kind === 'professionnel' && m.professional_status !== 'approved') throw fail(403, 'Votre profil professionnel doit être validé par Mon intervenant.');
          if (!allowIndividuals && m.kind !== 'professionnel') throw fail(403, 'Profil professionnel requis.');
          return send(200, await payments.onboarding(m, origin || 'http://' + req.headers.host));
        }
        const checkoutMatch = path.match(/^\/api\/jobs\/([a-f0-9-]+)\/checkout$/);
        if (req.method === 'POST' && checkoutMatch) {
          const m = requireMember(req);
          await readJson(req);
          const job = one('SELECT * FROM jobs WHERE id=?', checkoutMatch[1]);
          if (!job) throw fail(404, 'Demande introuvable.');
          return send(200, await payments.checkout(m, job));
        }
        if (req.method === 'GET' && path === '/api/jobs') {
          const category = text(url.searchParams.get('category'), 80), city = text(url.searchParams.get('city'), 80);
          const rows = query("SELECT j.id,j.category,j.city,j.title,j.description,j.created_at,j.urgency,j.materials,CASE WHEN j.share_budget=1 THEN j.budget_min_cents END AS budget_min_cents,CASE WHEN j.share_budget=1 THEN j.budget_max_cents END AS budget_max_cents,m.name FROM jobs j JOIN members m ON m.id=j.owner_id WHERE j.status='open' AND j.recipient_id IS NULL AND (?='' OR j.category=?) ORDER BY j.created_at DESC LIMIT 200", category, category);
          const filtered = city ? rows.filter(j => j.city.toLocaleLowerCase('fr').includes(city.toLocaleLowerCase('fr'))) : rows;
          return send(200, filtered.slice(0, 50));
        }
        if (req.method === 'POST' && path === '/api/jobs') {
          const m = requireMember(req);
          if (m.kind !== 'professionnel' || (requireApproval && m.professional_status !== 'approved')) {
            throw fail(403, 'La publication des demandes est réservée aux professionnels autorisés.');
          }
          const input = await readJson(req);
          const category = text(input.category, 80), city = text(input.city, 80), title = text(input.title, 100), description = text(input.description, 2000);
          if (!categorySet.has(category) || city.length < 2 || title.length < 5 || description.length < 20) throw fail(400, 'Complétez la catégorie, la ville, le titre et la description.');
          const prefs=jobPreferences(input);
          const jobId = id();
          const recipient = text(input.recipientId, 50) || null;
          if (recipient && (recipient === m.id || !one("SELECT m.id FROM members m WHERE m.id=? AND m.verified_at IS NOT NULL AND m.trades!='[]' AND " + eligible, recipient, Number(requireApproval), Number(allowIndividuals)))) throw fail(400, 'Prestataire indisponible.');
          run('INSERT INTO jobs (id,owner_id,category,city,title,description,status,selected_offer,created_at,recipient_id) VALUES (?,?,?,?,?,?,?,?,?,?)', jobId, m.id, category, city, title, description, 'open', null, now(), recipient);
          run('UPDATE jobs SET budget_min_cents=?,budget_max_cents=?,share_budget=?,urgency=?,materials=? WHERE id=?',
            prefs.min,prefs.max,prefs.share,prefs.urgency,prefs.materials,jobId);
          if (recipient) notify(recipient, 'Une demande privée vous a été adressée : ' + title);
          return send(201, { id: jobId });
        }
        const quoteList = path.match(/^\/api\/jobs\/([a-f0-9-]+)\/quotes$/);
        if (req.method === 'GET' && quoteList) {
          const m=requireMember(req), job=one('SELECT id,title,status,owner_id,budget_min_cents,budget_max_cents FROM jobs WHERE id=?',quoteList[1]);
          if (!job || job.owner_id!==m.id) throw fail(404,'Demande introuvable.');
          const offers=query(`SELECT o.id,o.price_cents,o.quote_data,o.message,o.created_at,p.name,
            (SELECT count(*) FROM reviews r WHERE r.provider_id=p.id AND r.hidden=0) AS reviews,
            (SELECT avg(rating) FROM reviews r WHERE r.provider_id=p.id AND r.hidden=0) AS rating
            FROM offers o JOIN members p ON p.id=o.member_id WHERE o.job_id=? ORDER BY o.created_at`,job.id);
          return send(200,{job:{id:job.id,title:job.title,status:job.status,budgetMin:job.budget_min_cents,budgetMax:job.budget_max_cents},
            offers:offers.map(o=>({id:o.id,name:o.name,message:o.message,created_at:o.created_at,reviewCount:o.reviews,rating:o.rating,formulas:offerFormulas(o)}))});
        }
        const jobMatch = path.match(/^\/api\/jobs\/([a-f0-9-]+)$/);
        if (req.method === 'GET' && jobMatch) {
          const m = member(req);
          const j = one('SELECT j.*,m.name FROM jobs j JOIN members m ON m.id=j.owner_id WHERE j.id=?', jobMatch[1]);
          if (!j || (j.recipient_id && j.owner_id !== m?.id && j.recipient_id !== m?.id) ||
            (j.status !== 'open' && j.owner_id !== m?.id && j.recipient_id !== m?.id && !one('SELECT id FROM offers WHERE job_id=? AND member_id=?', j.id, m?.id || ''))) throw fail(404, 'Demande introuvable.');
          const showBudget=j.owner_id === m?.id || Boolean(j.share_budget);
          return send(200, { id:j.id, category:j.category, city:j.city, title:j.title, description:j.description, status:j.status, created_at:j.created_at, name:j.name, own:j.owner_id === m?.id, private:Boolean(j.recipient_id),
            budget_min_cents:showBudget?j.budget_min_cents:null,budget_max_cents:showBudget?j.budget_max_cents:null,
            share_budget:Boolean(j.share_budget),urgency:j.urgency,materials:j.materials });
        }
        const offerMatch = path.match(/^\/api\/jobs\/([a-f0-9-]+)\/offers$/);
        if (req.method === 'POST' && offerMatch) {
          const m = requireMember(req), input = await readJson(req,65536);
          const job = one('SELECT * FROM jobs WHERE id=?', offerMatch[1]);
          if (!job || job.status !== 'open') throw fail(404, 'Demande indisponible.');
          if (job.recipient_id && job.recipient_id !== m.id) throw fail(404, 'Demande indisponible.');
          if (job.owner_id === m.id) throw fail(400, 'Vous ne pouvez pas répondre à votre demande.');
          if ((!allowIndividuals && m.kind !== 'professionnel') || (requireApproval && m.kind === 'professionnel' && m.professional_status !== 'approved') ||
            !JSON.parse(m.trades).includes(job.category)) throw fail(403, 'Renseignez un métier autorisé dans votre profil avant de répondre.');
          let quote=null;
          if (input.formulas !== undefined) {
            try { quote=normalizeQuote(input.formulas,id); } catch (e) { throw fail(400,e.message); }
          }
          const priceCents = quote ? calculateQuote(quote[0]).total : input.priceCents === undefined ? Number(input.price) * 100 : Number(input.priceCents);
          const message = text(input.message, 1500);
          if (!Number.isSafeInteger(priceCents) || priceCents < 50 || priceCents > 99999999 || message.length < 10) throw fail(400, 'Indiquez un prix entre 0,50 € et 999 999,99 € et un message de présentation.');
          if (one('SELECT id FROM offers WHERE job_id=? AND member_id=?', job.id, m.id)) throw fail(409, 'Vous avez déjà répondu.');
          const base=priceCents;
          const offerId = id();
          run('INSERT INTO offers (id,job_id,member_id,price,message,created_at,price_cents,quote_data) VALUES (?,?,?,?,?,?,?,?)', offerId, job.id, m.id, base / 100, message, now(), base,quote?JSON.stringify(quote):null);
          notify(job.owner_id, 'Nouvelle proposition pour : ' + job.title);
          return send(201, { id: offerId });
        }
        if (req.method === 'GET' && path === '/api/workspace') {
          const m = requireMember(req);
          const trades = JSON.parse(m.trades);
          const canOffer = (allowIndividuals || m.kind === 'professionnel') &&
            (!requireApproval || m.kind !== 'professionnel' || m.professional_status === 'approved');
          const opportunities = canOffer && trades.length ? query(`SELECT j.id,j.category,j.city,j.title,j.description,j.created_at,j.urgency,j.materials,
            CASE WHEN j.share_budget=1 THEN j.budget_min_cents END AS budget_min_cents,CASE WHEN j.share_budget=1 THEN j.budget_max_cents END AS budget_max_cents
            FROM jobs j WHERE j.status='open' AND j.recipient_id IS NULL AND j.owner_id!=?
            AND j.category IN (SELECT value FROM json_each(?))
            AND NOT EXISTS (SELECT 1 FROM offers o WHERE o.job_id=j.id AND o.member_id=?)
            ORDER BY CASE WHEN search_text(j.city)=search_text(?) THEN 0 ELSE 1 END,j.created_at DESC LIMIT 50`,
            m.id,m.trades,m.id,m.city) : [];
          const offers = one(`SELECT count(*) AS sent,
            coalesce(sum(CASE WHEN j.selected_offer=o.id THEN 1 ELSE 0 END),0) AS accepted,
            coalesce(sum(CASE WHEN j.selected_offer=o.id AND j.status='completed' THEN 1 ELSE 0 END),0) AS completed
            FROM offers o JOIN jobs j ON j.id=o.job_id WHERE o.member_id=?`,m.id);
          const rating = one('SELECT count(*) AS count,avg(rating) AS average FROM reviews WHERE provider_id=? AND hidden=0',m.id);
          return send(200,{canOffer,canPublish:m.kind === 'professionnel' && (!requireApproval || m.professional_status === 'approved'),opportunities,providerStats:{...offers,reviewCount:rating.count,rating:rating.average}});
        }
        if (req.method === 'GET' && path === '/api/dashboard') {
          const m = requireMember(req);
          const jobs = query('SELECT j.id,j.category,j.city,j.title,j.description,j.status,j.selected_offer,j.created_at,p.status AS payment_status,r.job_id AS reviewed FROM jobs j LEFT JOIN payment_orders p ON p.job_id=j.id LEFT JOIN reviews r ON r.job_id=j.id WHERE j.owner_id=? ORDER BY j.created_at DESC', m.id);
          const incoming = query('SELECT id,category,city,title,description,status,created_at FROM jobs WHERE recipient_id=? ORDER BY created_at DESC', m.id);
          const offers = query(`SELECT o.id,o.job_id,o.price,o.price_cents,o.message,o.created_at,(o.quote_data IS NOT NULL) AS has_quote,
            j.title,j.status,j.selected_offer,j.selected_option_id,j.selected_price_cents,j.owner_id,pay.status AS payment_status,
            a.name AS author_name,p.name AS provider_name FROM offers o JOIN jobs j ON j.id=o.job_id
            JOIN members a ON a.id=j.owner_id JOIN members p ON p.id=o.member_id
            LEFT JOIN payment_orders pay ON pay.job_id=j.id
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
            run('INSERT INTO reports (id,job_id,member_id,reason,created_at) VALUES (?,?,?,?,?)', id(), j.id, m.id, reason, now());
            return send(201, { ok:true });
          }
          if (j.owner_id !== m.id) throw fail(403, 'Action réservée à l’auteur.');
          if (action[2] === 'select') {
            if (!payments.enabled) throw fail(503, 'Le paiement doit être configuré avant de sélectionner un devis.');
            const offer = one('SELECT id,member_id,price_cents,quote_data FROM offers WHERE id=? AND job_id=?', text(input.offerId, 50), j.id);
            if (j.status !== 'open' || !offer) throw fail(400, 'Proposition indisponible.');
            let selection;
            try { selection=selectQuote(offer,input.optionId,input.extras ?? []); } catch (e) { throw fail(400,e.message); }
            const provider = one('SELECT m.* FROM members m WHERE m.id=? AND m.verified_at IS NOT NULL AND ' + eligible,
              offer.member_id, Number(requireApproval), Number(allowIndividuals));
            if (!provider || !JSON.parse(provider.trades).includes(j.category)) throw fail(409, 'Ce prestataire n’est plus disponible pour ce métier.');
            if (!one('SELECT member_id FROM payment_accounts WHERE member_id=?', offer.member_id)) throw fail(409, 'Le prestataire doit activer son compte de paiement avant la sélection.');
            if (!(await payments.accountStatus(offer.member_id)).ready) throw fail(409, 'Le prestataire doit terminer la configuration de son compte de paiement.');
            const freshProvider=one('SELECT m.* FROM members m WHERE m.id=? AND m.verified_at IS NOT NULL AND '+eligible,
              offer.member_id,Number(requireApproval),Number(allowIndividuals));
            const freshClient=one('SELECT * FROM members WHERE id=? AND suspended_at IS NULL',m.id);
            if (!freshProvider || !freshClient || !JSON.parse(freshProvider.trades).includes(j.category))
              throw fail(409,'Les profils ont changé. Vérifiez le devis.');
            const option=offerFormulas(offer).find(o=>o.id===selection.optionId);
            const snapshot=billing.prepare(j,freshProvider,freshClient,selection,option);
            db.exec('BEGIN IMMEDIATE');
            try {
              const assigned = run("UPDATE jobs SET status='assigned',selected_offer=?,selected_option_id=?,selected_extras=?,selected_price_cents=? WHERE id=? AND status='open'",
                offer.id,selection.optionId,JSON.stringify(selection.extras),selection.total,j.id);
              if (!assigned.changes) throw fail(409, 'Cette demande a déjà été attribuée.');
              billing.saveSnapshot(j.id,snapshot);
              notify(offer.member_id, 'Votre proposition a été choisie : ' + j.title);
              db.exec('COMMIT');
            } catch (e) { db.exec('ROLLBACK'); throw e; }
          } else if (action[2] === 'complete') {
            if (j.status !== 'assigned') throw fail(400, 'Demande non attribuée.');
            if (!['paid','partially_refunded'].includes(one('SELECT status FROM payment_orders WHERE job_id=?', j.id)?.status)) throw fail(409, 'Le paiement doit être confirmé avant de terminer la prestation.');
            db.exec('BEGIN IMMEDIATE');
            try {
              run("UPDATE jobs SET status='completed' WHERE id=? AND status='assigned'", j.id);
              billing.onComplete(j.id);
              calendar.completeJob(j.id);
              const provider=one('SELECT member_id FROM offers WHERE id=?',j.selected_offer);
              if (provider) notify(provider.member_id,'La prestation est terminée : '+j.title);
              db.exec('COMMIT');
            } catch(e) { db.exec('ROLLBACK'); throw e; }
          } else if (action[2] === 'cancel') {
            if (!['open','assigned'].includes(j.status)) throw fail(400, 'Cette demande ne peut plus être annulée.');
            if (j.status === 'assigned') {
              const lock = run("UPDATE jobs SET status='cancelling' WHERE id=? AND status='assigned'", j.id);
              if (!lock.changes) throw fail(409, 'Cette demande a changé de statut.');
              try { await payments.cancel(j); }
              catch (error) { run("UPDATE jobs SET status='assigned' WHERE id=? AND status='cancelling'", j.id); throw error; }
            }
            run("UPDATE jobs SET status='cancelled' WHERE id=?", j.id);
            calendar.cancelJob(j.id);
          } else if (action[2] === 'review') {
            const rating = Number(input.rating), comment = text(input.comment, 500);
            const o = one('SELECT member_id FROM offers WHERE id=?', j.selected_offer || '');
            if (j.status !== 'completed' || !o || !Number.isInteger(rating) || rating < 1 || rating > 5) throw fail(400, 'Évaluation indisponible.');
            if (one('SELECT job_id FROM reviews WHERE job_id=?', j.id)) throw fail(409, 'Évaluation déjà enregistrée.');
            run('INSERT INTO reviews (job_id,reviewer_id,provider_id,rating,comment,created_at,public_id) VALUES (?,?,?,?,?,?,?)', j.id, m.id, o.member_id, rating, comment, now(), id());
          }
          return send(200, { ok:true });
        }
        const quoteDetail = path.match(/^\/api\/offers\/([a-f0-9-]+)\/quote$/);
        if (req.method === 'GET' && quoteDetail) {
          const m=requireMember(req), offer=offerAccess(quoteDetail[1],m);
          const selected=offer.selected_offer===offer.id ? selectQuote(offer,offer.selected_option_id || 'legacy',JSON.parse(offer.selected_extras || '[]')) : null;
          return send(200,{title:offer.title,message:offer.message,formulas:offerFormulas(offer),selected});
        }
        const thread = path.match(/^\/api\/offers\/([a-f0-9-]+)\/messages$/);
        if (thread && (req.method === 'GET' || req.method === 'POST')) {
          const m = requireMember(req), o = offerAccess(thread[1], m);
          if (req.method === 'GET') return send(200, { title:o.title, messages:query('SELECT x.id,x.body,x.created_at,x.sender_id,m.name FROM messages x JOIN members m ON m.id=x.sender_id WHERE x.offer_id=? ORDER BY x.created_at,x.rowid', o.id).map(x => ({ ...x, mine:x.sender_id === m.id, sender_id:undefined })) });
          const input = await readJson(req), body = text(input.body, 2000);
          if (!body) throw fail(400, 'Message vide.');
          run('INSERT INTO messages VALUES (?,?,?,?,?)', id(), o.id, m.id, body, now());
          notify(m.id === o.owner_id ? o.member_id : o.owner_id, 'Nouveau message pour : ' + o.title);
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
  server.on('close', () => { delivery.close(); performance.close(); db.close(); });
  return server;
}
