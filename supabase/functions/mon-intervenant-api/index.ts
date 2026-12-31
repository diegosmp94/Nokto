import { createClient } from "npm:@supabase/supabase-js@2.121.0";

const projectUrl = Deno.env.get("SUPABASE_URL");
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
if (!projectUrl || !serviceKey) throw new Error("Supabase server environment is incomplete");

const db = createClient(projectUrl, serviceKey, {
  auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
});
function apiPath(pathname) {
  const marker = pathname.lastIndexOf("/api/");
  if (marker >= 0) return pathname.slice(marker).replace(/\/+$/, "");
  return pathname.replace(/\/+$/, "") || "/";
}
const ALLOWED_ORIGINS = new Set([
  "https://monintervenant.fr",
  "https://www.monintervenant.fr",
  "https://diegosmp94.github.io",
  "http://localhost:3000",
  "http://localhost:5173",
]);
const MAX_CENTS = 99_999_999;
const legalConfigured = false;
const limits = new Map();

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const fail = (status, message) => { throw new HttpError(status, message); };
const now = () => new Date().toISOString();
const text = (value, max) => typeof value === "string" ? value.trim().slice(0, max) : "";
const searchText = (value) => String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("fr").trim();
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function jsonResponse(status, payload, origin) {
  const headers = new Headers({
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
  });
  if (origin && ALLOWED_ORIGINS.has(origin)) {
    headers.set("Access-Control-Allow-Origin", origin);
    headers.set("Vary", "Origin");
    headers.set("Access-Control-Allow-Methods", "GET, POST, PATCH, DELETE, OPTIONS");
    headers.set("Access-Control-Allow-Headers", "authorization, apikey, content-type, x-client-info");
    headers.set("Access-Control-Max-Age", "600");
  }
  return new Response(JSON.stringify(payload), { status, headers });
}
function dataOrThrow(result, context = "Database request failed") {
  if (result.error) {
    console.error(context, result.error.code || "database_error");
    fail(500, "Une erreur est survenue. Réessayez plus tard.");
  }
  return result.data;
}
async function bodyJson(req, limit = 65_536) {
  const raw = await req.arrayBuffer();
  if (raw.byteLength > limit) fail(413, "Demande trop volumineuse.");
  try {
    const value = JSON.parse(new TextDecoder().decode(raw));
    if (!value || Array.isArray(value) || typeof value !== "object") throw new Error();
    return value;
  } catch {
    fail(400, "Format JSON invalide.");
  }
}
function parseArray(value) {
  if (Array.isArray(value)) return value;
  if (typeof value !== "string") return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === "string") : [];
  } catch { return []; }
}
function makeMember(row, email = "") {
  return {
    id: row.id,
    ...(email ? { email } : {}),
    name: row.name, presentation:row.presentation,
    city: row.city,
    trades: parseArray(row.trades),
    verified: Boolean(row.verified_at),
    kind: row.kind,
    businessName: row.business_name,
    businessAddress: row.business_address,
    siret: row.siret,
    professionalStatus: row.professional_status,
    termsAccepted: !legalConfigured || Boolean(row.terms_at),
    isAdmin: false,
  };
}
async function currentMember(req, required = true, verified = true) {
  const header = req.headers.get("authorization") || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!token) {
    if (required) fail(401, "Connectez-vous pour continuer.");
    return null;
  }
  const auth = await db.auth.getUser(token);
  if (auth.error || !auth.data.user) {
    if (required) fail(401, "Session invalide. Reconnectez-vous.");
    return null;
  }
  const user = auth.data.user;
  let row = dataOrThrow(await db.from("members").select("*").eq("id", user.id).maybeSingle());
  if (!row) fail(401, "Profil introuvable. Reconnectez-vous.");
  if (user.email_confirmed_at && !row.verified_at) {
    row = dataOrThrow(await db.from("members").update({ verified_at: user.email_confirmed_at })
      .eq("id", user.id).select("*").single());
  }
  if (row.suspended_at) fail(403, "Ce compte est suspendu. Contactez l’assistance.");
  if (verified && !row.verified_at) fail(403, "Vérifiez votre adresse e-mail pour continuer.");
  if (verified && legalConfigured && !row.terms_at) fail(403, "Acceptez les conditions en vigueur pour continuer.");
  return { user, row };
}
async function currentAdmin(req) {
  const auth = await currentMember(req, true, true);
  const access = dataOrThrow(await db.from("admin_members").select("member_id")
    .eq("member_id", auth.row.id).maybeSingle());
  if (!access) fail(403, "Cette page est réservée aux administrateurs autorisés.");
  return auth;
}
function isEligibleProvider(row) {
  const trades = parseArray(row.trades);
  return Boolean(row.verified_at && !row.suspended_at && trades.length &&
    (row.kind === "professionnel" ? row.professional_status === "approved" : row.kind === "particulier"));
}
function safeProvider(row, stats = {}) {
  return {
    id: row.id, name: row.name, presentation:row.presentation, city: row.city, trades: parseArray(row.trades),
    kind: row.kind, business_name: row.business_name, professional_status: row.professional_status,
    reviews: stats.reviews || 0, rating: stats.rating ?? null,
  };
}
function normalQuoteInteger(value, min, max, label) {
  if (!Number.isSafeInteger(value) || value < min || value > max) fail(400, "Valeur invalide : " + label + ".");
  return value;
}
function calculateQuote(option, extras = []) {
  if (!Array.isArray(extras) || extras.length > 8 || new Set(extras).size !== extras.length) fail(400, "Options invalides.");
  const allowed = new Set(option.lines.filter((line) => line.optional).map((line) => line.id));
  if (extras.some((id) => !allowed.has(id))) fail(400, "Option introuvable.");
  const lines = option.lines.filter((line) => !line.optional || extras.includes(line.id)).map((line) => ({
    ...line, total: Math.round(line.quantityMilli * line.unitCents / 1000),
  }));
  const subtotal = lines.reduce((sum, line) => sum + line.total, 0);
  if (!Number.isSafeInteger(subtotal) || subtotal > MAX_CENTS) fail(400, "Le sous-total dépasse 999 999,99 €.");
  const discount = Math.round(subtotal * option.discountBps / 10_000);
  const tax = Math.round((subtotal - discount) * option.taxBps / 10_000);
  const total = subtotal - discount + tax;
  if (!Number.isSafeInteger(total) || total < 50 || total > MAX_CENTS) fail(400, "Le total doit être compris entre 0,50 € et 999 999,99 €.");
  return { lines, subtotal, discount, tax, total, fee: Math.round(total * 0.2) };
}
function normalizeQuote(input) {
  if (!Array.isArray(input) || !input.length || input.length > 5) fail(400, "Indiquez de 1 à 5 formules.");
  return input.map((option) => {
    if (!option || typeof option !== "object") fail(400, "Formule invalide.");
    const label = text(option.label, 80), note = text(option.note, 500);
    if (label.length < 2) fail(400, "Nommez chaque formule.");
    const days = normalQuoteInteger(option.days, 1, 365, "délai en jours");
    const discountBps = normalQuoteInteger(option.discountBps ?? 0, 0, 10_000, "remise");
    const taxBps = normalQuoteInteger(option.taxBps ?? 0, 0, 10_000, "TVA");
    if (!Array.isArray(option.lines) || !option.lines.length || option.lines.length > 20) fail(400, "Indiquez de 1 à 20 lignes par formule.");
    const lines = option.lines.map((line) => {
      if (!line || typeof line !== "object") fail(400, "Ligne invalide.");
      const description = text(line.label, 100);
      if (description.length < 2) fail(400, "Nommez chaque ligne.");
      if ((line.billingUnit ?? "prestation") !== "prestation") fail(400, "Seule la tarification à la prestation est autorisée.");
      const quantityMilli = normalQuoteInteger(line.quantityMilli, 1000, 1_000_000, "quantité");
      if (quantityMilli % 1000 !== 0) fail(400, "Indiquez un nombre entier de prestations.");
      return {
        id: crypto.randomUUID(), label: description, billingUnit: "prestation",
        quantityMilli, unitCents: normalQuoteInteger(line.unitCents, 0, MAX_CENTS, "prix unitaire"),
        optional: line.optional === true,
      };
    });
    if (lines.filter((line) => line.optional).length > 8 || !lines.some((line) => !line.optional)) fail(400, "Prévoyez une ligne incluse et au plus 8 options.");
    const normalized = { id: crypto.randomUUID(), label, note, days, discountBps, taxBps, lines };
    calculateQuote(normalized);
    calculateQuote(normalized, lines.filter((line) => line.optional).map((line) => line.id));
    return normalized;
  });
}
function offerFormulas(offer) {
  if (offer.quote_data) {
    try { return JSON.parse(offer.quote_data); } catch { fail(500, "Devis indisponible."); }
  }
  return [{ id: "legacy", label: "Devis forfaitaire", note: "", days: null, discountBps: 0, taxBps: 0,
    lines: [{ id: "base", label: "Prestation", billingUnit: "prestation", quantityMilli: 1000,
      unitCents: offer.price_cents ?? offer.price * 100, optional: false }] }];
}
async function notify(memberId, message) {
  if (memberId) await db.from("notifications").insert({ member_id: memberId, body: text(message, 500) });
}
function rateLimit(req, bucket, max = 60) {
  const windowMs = 600_000;
  const ip = req.headers.get("cf-connecting-ip") || req.headers.get("x-forwarded-for")?.split(",")[0] || "unknown";
  const key = bucket + ":" + ip, stamp = Date.now(), prior = limits.get(key);
  if (!prior || stamp - prior.start > windowMs) limits.set(key, { start: stamp, count: 1 });
  else if (++prior.count > max) fail(429, "Trop de tentatives. Réessayez plus tard.");
}
async function categoryList() {
  const rows = dataOrThrow(await db.from("trade_catalog").select("name").eq("active", 1).order("name"));
  return rows.map((row) => row.name);
}
function profileFields(input, categories) {
  const name = text(input.name, 60), city = text(input.city, 80);
  const kind = input.kind === "professionnel" ? "professionnel" : "particulier";
  const businessName = text(input.businessName, 120), businessAddress = text(input.businessAddress, 200);
  const siret = text(input.siret, 30).replace(/\s/g, "");
  if (kind === "professionnel" && (!businessName || !businessAddress || !/^[0-9]{14}$/.test(siret))) {
    fail(400, "Indiquez la raison sociale, l’adresse professionnelle et le SIRET à 14 chiffres.");
  }
  const trades = Array.isArray(input.trades) ? [...new Set(input.trades.filter((value) => categories.includes(value)))] : [];
  if (kind === "professionnel" && !trades.length) fail(400, "Sélectionnez au moins un métier.");
  if (trades.length > 8) fail(400, "Sélectionnez huit métiers au maximum.");
  if (name.length < 2 || city.length < 2) fail(400, "Indiquez un nom et une ville.");
  return { name, city, trades, kind, businessName: kind === "professionnel" ? businessName : "",
    businessAddress: kind === "professionnel" ? businessAddress : "", siret: kind === "professionnel" ? siret : "" };
}
async function getProviderRows() {
  const providers = [];
  for (let offset=0;;offset+=500) {
    const rows = dataOrThrow(await db.from("members")
      .select("id,name,city,trades,kind,business_name,professional_status,verified_at,suspended_at,presentation")
      .not("verified_at","is",null).is("suspended_at",null).neq("trades","[]").order("id").range(offset,offset+499));
    providers.push(...rows.filter(isEligibleProvider));
    if (rows.length<500) return providers;
  }
}
async function reviewStats(providerIds) {
  const rows=[];
  for (let i=0;i<providerIds.length;i+=75) {
    for(let offset=0;;offset+=500) {
      const batch=dataOrThrow(await db.from("reviews").select("provider_id,rating").eq("hidden",0)
        .in("provider_id",providerIds.slice(i,i+75)).order("job_id").range(offset,offset+499));
      rows.push(...batch);
      if(batch.length<500)break;
    }
  }
  const stats = new Map();
  for (const row of rows) {
    const current = stats.get(row.provider_id) || { reviews: 0, sum: 0 };
    current.reviews += 1; current.sum += Number(row.rating); stats.set(row.provider_id, current);
  }
  for (const current of stats.values()) current.rating = current.reviews ? current.sum / current.reviews : null;
  return stats;
}
async function jobById(id) {
  if (!uuidPattern.test(id)) return null;
  return dataOrThrow(await db.from("jobs").select("*").eq("id", id).maybeSingle());
}
async function ownerNameRows(ids) {
  const unique = [...new Set(ids.filter(Boolean))];
  if (!unique.length) return new Map();
  const rows = [];
  for (let i=0;i<unique.length;i+=75) {
    rows.push(...dataOrThrow(await db.from("members").select("id,name").in("id", unique.slice(i,i+75))));
  }
  return new Map(rows.map((row) => [row.id, row.name || "Membre"]));
}
function publicJob(job, name, ownId = "") {
  const own = Boolean(ownId && job.owner_id === ownId), showBudget = own || Boolean(job.share_budget);
  return {
    id: job.id, category: job.category, city: job.city, title: job.title, description: job.description,
    status: job.status, created_at: job.created_at, name: name || "", own, private: Boolean(job.recipient_id),
    budget_min_cents: showBudget ? job.budget_min_cents : null, budget_max_cents: showBudget ? job.budget_max_cents : null,
    share_budget: Boolean(job.share_budget), urgency: job.urgency, materials: job.materials,
  };
}
async function createJob(input, auth) {
  if (auth.row.kind === "professionnel" && auth.row.professional_status !== "approved") fail(403, "Votre dossier professionnel doit être validé avant publication.");
  const categories = await categoryList();
  const category = text(input.category, 80), city = text(input.city, 80), title = text(input.title, 100), description = text(input.description, 2000);
  if (!categories.includes(category) || city.length < 2 || title.length < 5 || description.length < 20) fail(400, "Complétez la catégorie, la ville, le titre et la description.");
  const min = input.budgetMinCents ?? null, max = input.budgetMaxCents ?? null;
  for (const value of [min, max]) if (value !== null && (!Number.isSafeInteger(value) || value < 50 || value > MAX_CENTS)) fail(400, "Budget invalide.");
  if ((min !== null && max === null) || (min !== null && min > max)) fail(400, "La limite haute du budget doit couvrir la limite basse.");
  const urgency = input.urgency ?? "flexible", materials = input.materials ?? "a_preciser";
  if (!["urgent", "semaine", "flexible"].includes(urgency) || !["prestataire", "client", "a_preciser"].includes(materials)) fail(400, "Préférences invalides.");
  const recipientId = text(input.recipientId, 50) || null;
  if (recipientId) {
    if (!uuidPattern.test(recipientId) || recipientId === auth.row.id) fail(400, "Prestataire indisponible.");
    if (!(await getProviderRows()).some((row) => row.id === recipientId && parseArray(row.trades).includes(category))) fail(400, "Prestataire indisponible.");
  }
  const row = dataOrThrow(await db.from("jobs").insert({
    owner_id: auth.row.id, recipient_id: recipientId, category, city, title, description, status: "open",
    budget_min_cents: min, budget_max_cents: max, share_budget: input.shareBudget === true && max !== null ? 1 : 0,
    urgency, materials,
  }).select("id").single());
  if (recipientId) await notify(recipientId, "Une demande privée vous a été adressée : " + title);
  return { id: row.id };
}
async function offerAccess(offerId, auth) {
  if (!uuidPattern.test(offerId)) return null;
  const offer = dataOrThrow(await db.from("offers").select("*").eq("id", offerId).maybeSingle());
  if (!offer) return null;
  const job = await jobById(offer.job_id);
  if (!job || (offer.member_id !== auth.row.id && job.owner_id !== auth.row.id)) return null;
  return { offer, job };
}
function pageOffset(url) {
  const offset = Number(url.searchParams.get("offset") || 0);
  if (!Number.isSafeInteger(offset) || offset<0 || offset>1000000) fail(400,"Page invalide.");
  return offset;
}
async function listPublicJobs(category = "", city = "", offset = 0) {
  let query = db.from("jobs").select("id,owner_id,category,city,title,description,status,created_at,budget_min_cents,budget_max_cents,share_budget,urgency,materials,recipient_id")
    .eq("status", "open").is("recipient_id", null).order("created_at", { ascending: false }).order("id");
  if (category) query = query.eq("category", category);
  const needle = searchText(city), filtered = [];
  let skip = offset;
  for (let start=0; filtered.length<50; start+=200) {
    const batch = dataOrThrow(await query.range(start,start+199));
    for (const job of batch) {
      if (needle && !searchText(job.city).includes(needle)) continue;
      if (skip>0) { skip--; continue; }
      filtered.push(job);
      if (filtered.length===50) break;
    }
    if (batch.length<200) break;
  }
  const names = await ownerNameRows(filtered.map((job) => job.owner_id));
  return filtered.slice(0, 50).map((job) => ({
    id: job.id, category: job.category, city: job.city, title: job.title, description: job.description,
    created_at: job.created_at, urgency: job.urgency, materials: job.materials,
    budget_min_cents: job.share_budget ? job.budget_min_cents : null,
    budget_max_cents: job.share_budget ? job.budget_max_cents : null, name: names.get(job.owner_id) || "",
  }));
}
async function providerList(url, req) {
  const category = text(url.searchParams.get("category"), 80), city = searchText(text(url.searchParams.get("city"), 80));
  const q = searchText(text(url.searchParams.get("q"), 100)), sort = url.searchParams.get("sort") || "relevance";
  const minRating = Number(url.searchParams.get("rating") || 0);
  if (category && !(await categoryList()).includes(category)) fail(400, "Métier inconnu.");
  if (!["relevance", "rating", "reviews", "name"].includes(sort) || ![0, 3, 4, 4.5].includes(minRating)) fail(400, "Filtres invalides.");
  const favoritesOnly = url.searchParams.get("favorites") === "1";
  let favoriteSet = new Set();
  if (favoritesOnly) {
    const auth = await currentMember(req, true, true);
    const rows = dataOrThrow(await db.from("provider_favorites").select("provider_id").eq("member_id", auth.row.id));
    favoriteSet = new Set(rows.map((row) => row.provider_id));
  }
  const inputOffset = Number(url.searchParams.get("offset") || 0);
  const offset = Number.isSafeInteger(inputOffset) ? Math.max(0, Math.min(inputOffset, 1_000_000)) : 0;
  const providers = await getProviderRows(), stats = await reviewStats(providers.map((row) => row.id));
  let found = providers.filter((row) => {
    const trades = parseArray(row.trades), haystack = searchText([row.name, row.city, trades.join(" ")].join(" "));
    const stat = stats.get(row.id) || { reviews: 0, rating: null };
    return (!category || trades.includes(category)) && (!city || searchText(row.city).includes(city)) &&
      (!q || haystack.includes(q)) && (!favoritesOnly || favoriteSet.has(row.id)) &&
      (!minRating || (stat.rating !== null && stat.rating >= minRating));
  });
  const statFor = (row) => stats.get(row.id) || { reviews: 0, rating: null };
  if (sort === "rating") found.sort((a, b) => (statFor(b).rating || 0) - (statFor(a).rating || 0) || a.name.localeCompare(b.name, "fr"));
  else if (sort === "reviews") found.sort((a, b) => statFor(b).reviews - statFor(a).reviews || a.name.localeCompare(b.name, "fr"));
  else if (sort === "name") found.sort((a, b) => a.name.localeCompare(b.name, "fr"));
  else found.sort((a, b) => (searchText(b.city) === city ? 1 : 0) - (searchText(a.city) === city ? 1 : 0) ||
    statFor(b).reviews - statFor(a).reviews || a.name.localeCompare(b.name, "fr"));
  return { items: found.slice(offset, offset + 24).map((row) => safeProvider(row, statFor(row))), total: found.length, offset, limit: 24 };
}
async function providerDetail(providerId) {
  if (!uuidPattern.test(providerId)) fail(404, "Profil introuvable.");
  const providers = await getProviderRows(), provider = providers.find((row) => row.id === providerId);
  if (!provider) fail(404, "Profil introuvable.");
  const reviews = dataOrThrow(await db.from("reviews").select("public_id,rating,comment,created_at,reviewer_id")
    .eq("provider_id", provider.id).eq("hidden", 0).order("created_at", { ascending: false }).limit(50));
  const stats = await reviewStats([provider.id]), names = await ownerNameRows(reviews.map((row) => row.reviewer_id));
  return { ...safeProvider(provider, stats.get(provider.id) || {}), reviewItems: reviews.map((row) => ({
    public_id: row.public_id, rating: row.rating, comment: row.comment, created_at: row.created_at,
    name: names.get(row.reviewer_id) || "Membre",
  })) };
}
async function dashboard(auth) {
  const memberId = auth.row.id;
  const jobs = dataOrThrow(await db.from("jobs").select("*").eq("owner_id", memberId).order("created_at", { ascending: false }).limit(200));
  const incoming = dataOrThrow(await db.from("jobs").select("id,category,city,title,description,status,created_at,recipient_id")
    .eq("recipient_id", memberId).order("created_at", { ascending: false }).limit(100));
  const sentOffers = dataOrThrow(await db.from("offers").select("*").eq("member_id", memberId).order("created_at", { ascending: false }).limit(200));
  const receivedOffers = jobs.length ? dataOrThrow(await db.from("offers").select("*").in("job_id", jobs.map((job) => job.id)).order("created_at", { ascending: false }).limit(500)) : [];
  const allOffers = [...new Map([...receivedOffers, ...sentOffers].map((row) => [row.id, row])).values()];
  const offerJobIds = [...new Set(allOffers.map((row) => row.job_id))];
  const offerJobs = offerJobIds.length ? dataOrThrow(await db.from("jobs").select("*").in("id", offerJobIds)) : [];
  const jobMap = new Map([...jobs, ...offerJobs].map((row) => [row.id, row]));
  const names = await ownerNameRows(allOffers.map((offer) => offer.member_id).concat([...jobMap.values()].map((job) => job.owner_id)));
  const reviews = jobs.length ? dataOrThrow(await db.from("reviews").select("job_id").eq("reviewer_id", memberId).in("job_id", jobs.map((job) => job.id))) : [];
  const reviewed = new Set(reviews.map((row) => row.job_id));
  return {
    jobs: jobs.map((job) => ({ id: job.id, category: job.category, city: job.city, title: job.title, description: job.description,
      status: job.status, selected_offer: job.selected_offer, created_at: job.created_at, payment_status: null, reviewed: reviewed.has(job.id) ? job.id : null })),
    incoming,
    offers: allOffers.map((offer) => {
      const job = jobMap.get(offer.job_id);
      return {
        id: offer.id, job_id: offer.job_id, price: offer.price, price_cents: offer.price_cents,
        message: offer.message, created_at: offer.created_at, has_quote: Boolean(offer.quote_data),
        title: job?.title || "", status: job?.status || "open", selected_offer: job?.selected_offer || null,
        selected_option_id: job?.selected_option_id, selected_extras: job?.selected_extras || "[]",
        selected_price_cents: job?.selected_price_cents, owner_id: job?.owner_id, payment_status: null,
        author_name: names.get(job?.owner_id) || "", provider_name: names.get(offer.member_id) || "", mine: job?.owner_id === memberId,
      };
    }),
  };
}
async function workspace(auth) {
  const row = auth.row, trades = parseArray(row.trades);
  const canOffer = Boolean(row.verified_at && !row.suspended_at && (row.kind === "particulier" || row.professional_status === "approved"));
  const canPublish = Boolean(row.verified_at && (row.kind === "particulier" || row.professional_status === "approved"));
  let opportunities = [];
  if (canOffer && trades.length) {
    const jobs = dataOrThrow(await db.from("jobs").select("id,category,city,title,description,created_at,urgency,materials,budget_min_cents,budget_max_cents,share_budget,owner_id")
      .eq("status", "open").is("recipient_id", null).neq("owner_id", row.id).in("category", trades).order("created_at", { ascending: false }).limit(100));
    const offers = jobs.length ? dataOrThrow(await db.from("offers").select("job_id").eq("member_id", row.id).in("job_id", jobs.map((job) => job.id))) : [];
    const offered = new Set(offers.map((offer) => offer.job_id));
    opportunities = jobs.filter((job) => !offered.has(job.id)).slice(0, 50).map((job) => ({
      ...job, budget_min_cents: job.share_budget ? job.budget_min_cents : null, budget_max_cents: job.share_budget ? job.budget_max_cents : null,
    }));
  }
  const sentOffers = dataOrThrow(await db.from("offers").select("id,job_id").eq("member_id", row.id).limit(500));
  const sentJobIds = [...new Set(sentOffers.map((offer) => offer.job_id))];
  let accepted = 0, completed = 0;
  if (sentJobIds.length) {
    const jobRows = dataOrThrow(await db.from("jobs").select("id,status,selected_offer").in("id", sentJobIds));
    accepted = jobRows.filter((job) => sentOffers.some((offer) => offer.id === job.selected_offer)).length;
    completed = jobRows.filter((job) => job.status === "completed" && sentOffers.some((offer) => offer.id === job.selected_offer)).length;
  }
  const ratings = dataOrThrow(await db.from("reviews").select("rating").eq("provider_id", row.id).eq("hidden", 0).limit(1000));
  return { canOffer, canPublish, opportunities, providerStats: {
    sent: sentOffers.length, accepted, completed, reviewCount: ratings.length,
    rating: ratings.length ? ratings.reduce((sum, item) => sum + Number(item.rating), 0) / ratings.length : null,
  } };
}
async function jobAction(req, path, auth) {
  const match = path.match(/^\/api\/jobs\/([0-9a-f-]+)\/(select|complete|cancel|review|report)$/i);
  if (!match) return null;
  const job = await jobById(match[1]);
  if (!job) fail(404, "Demande introuvable.");
  const input = await bodyJson(req);
  if (match[2] === "report") {
    if (job.recipient_id && job.owner_id !== auth.row.id && job.recipient_id !== auth.row.id) fail(404, "Demande introuvable.");
    const reason = text(input.reason, 500);
    if (reason.length < 10) fail(400, "Précisez le motif du signalement.");
    const previous = dataOrThrow(await db.from("reports").select("id").eq("job_id", job.id).eq("member_id", auth.row.id).maybeSingle());
    if (previous) fail(409, "Signalement déjà enregistré.");
    dataOrThrow(await db.from("reports").insert({ job_id: job.id, member_id: auth.row.id, reason }).select("id").single());
    return { ok: true };
  }
  if (job.owner_id !== auth.row.id) fail(403, "Action réservée à l’auteur.");
  if (match[2] === "select") {
    if (job.status !== "open" || !uuidPattern.test(input.offerId)) fail(409, "Cette demande n’est plus disponible.");
    const offer = dataOrThrow(await db.from("offers").select("*").eq("job_id", job.id).eq("id", input.offerId).maybeSingle());
    if (!offer) fail(404, "Devis introuvable.");
    const option = offerFormulas(offer).find(o => o.id === input.optionId);
    if (!option) fail(400, "Formule introuvable.");
    const extras = input.extras ?? [];
    const { total } = calculateQuote(option, extras);
    if (total !== input.total) fail(409, "Le montant a changé. Rechargez le devis.");
    const result = await db.from("jobs").update({
      status:"assigned", selected_offer:offer.id, selected_option_id:option.id,
      selected_extras:JSON.stringify(extras), selected_price_cents:total,
    }).eq("id",job.id).eq("owner_id",auth.row.id).eq("status","open").select("id").maybeSingle();
    if (result.error?.code === "P0001") fail(409, "Ce prestataire n’est plus disponible.");
    if (!dataOrThrow(result)) fail(409, "Cette demande a déjà été traitée.");
    return { ok:true, total };
  }
  if (match[2] === "complete") {
    const saved = dataOrThrow(await db.from("jobs").update({status:"completed"})
      .eq("id",job.id).eq("owner_id",auth.row.id).eq("status","assigned").select("id").maybeSingle());
    if (!saved) fail(409, "Seule une prestation en cours peut être terminée.");
    return { ok:true };
  }
  if (match[2] === "cancel") {
    if (job.status !== "open") fail(409, "Seule une demande sans devis accepté peut être annulée ici.");
    const saved = dataOrThrow(await db.from("jobs").update({ status:"cancelled" }).eq("id",job.id).eq("status","open").select("id").maybeSingle());
    if (!saved) fail(409, "La demande a déjà été traitée.");
    return { ok: true };
  }
  if (match[2] === "review") {
    const rating = Number(input.rating), comment = text(input.comment, 500);
    if (job.status !== "completed" || !job.selected_offer || !Number.isInteger(rating) || rating < 1 || rating > 5) fail(400, "Évaluation indisponible.");
    const offer = dataOrThrow(await db.from("offers").select("member_id").eq("id", job.selected_offer).maybeSingle());
    if (!offer) fail(400, "Évaluation indisponible.");
    const saved = await db.from("reviews").insert({ job_id: job.id, reviewer_id: auth.row.id, provider_id: offer.member_id, rating, comment });
    if (saved.error?.code === "23505") fail(409, "Vous avez déjà évalué cette prestation.");
    dataOrThrow(saved);
    await notify(offer.member_id, "Nouvel avis sur votre prestation · " + job.title);
    return { ok: true };
  }
  fail(400, "Action inconnue.");
}
const consoleSections = new Map([
  ["members", ["members", "id,email,name,city,kind,business_name,verified_at,suspended_at,professional_status,created_at", ["name","email","city","business_name"]]],
  ["jobs", ["jobs", "id,title,category,city,description,status,created_at,owner_id,recipient_id", ["title","city","category"]]],
  ["tickets", ["support_tickets", "id,email,category,reference,body,status,created_at", ["email","reference","body"]]],
  ["reports", ["reports", "id,job_id,reason,created_at,resolved_at,jobs(title,status,description)", ["reason"]]],
  ["reviews", ["reviews", "public_id,comment,rating,hidden,created_at", ["comment"]]],
  ["audit", ["admin_audit", "id,action,admin_id,target_id,reason,created_at", ["action","target_id","reason"]]],
]);

async function adminList(section, url) {
  if (section === "stats") return dataOrThrow(await db.rpc("mi_admin_stats"));
  const config = consoleSections.get(section);
  if (!config) fail(404, "Rubrique inconnue.");
  const [table, columns, fields] = config;
  const offset = Number(url.searchParams.get("offset") || 0);
  if (!Number.isSafeInteger(offset) || offset < 0 || offset > 1000000) fail(400, "Page invalide.");
  const filter = url.searchParams.get("filter");
  const term = text(url.searchParams.get("q"), 100);
  let query = db.from(table).select(columns, { count: "exact" });
  if (term) {
    if (uuidPattern.test(term)) {
      if (section === "audit") query = query.or("target_id.eq."+term+",admin_id.eq."+term);
      else if (section === "reports") query = query.or("id.eq."+term+",job_id.eq."+term);
      else query = query.eq(section === "reviews" ? "public_id" : "id", term);
    } else {
      const safe = term.replace(/[^\p{L}\p{N}@.+’' -]/gu, " ").trim();
      if (!safe) fail(400, "Recherche invalide.");
      query = query.or(fields.map(field => field+'.ilike."%'+safe+'%"').join(","));
    }
  }
  if (section === "members") {
    if (filter === "suspended") query = query.not("suspended_at","is",null);
    if (filter === "unverified") query = query.is("verified_at",null);
    if (["professionnel","particulier"].includes(filter)) query = query.eq("kind",filter);
  }
  if (section === "reports" && ["open","closed"].includes(filter)) {
    query = filter === "open" ? query.is("resolved_at",null) : query.not("resolved_at","is",null);
  }
  if (["tickets","jobs"].includes(section) && ["open","closed","hidden","cancelled"].includes(filter)) query = query.eq("status",filter);
  const result = await query.order("created_at",{ascending:false}).order(section === "reviews" ? "public_id" : "id").range(offset,offset+19);
  const items = dataOrThrow(result);
  if (items.length && section === "members") {
    const admins = dataOrThrow(await db.from("admin_members").select("member_id").in("member_id",items.map(x=>x.id)));
    for (const item of items) item.admin = admins.some(a=>a.member_id===item.id);
  }
  if (items.length && ["audit","jobs"].includes(section)) {
    const key = section === "audit" ? "admin_id" : "owner_id";
    const actors = dataOrThrow(await db.from("members").select("id,email").in("id",items.map(x=>x[key])));
    for (const item of items) item.actor = actors.find(a=>a.id===item[key])?.email;
  }
  return { items, total: result.count };
}

async function moderate(auth, id, action, reason) {
  if (!uuidPattern.test(id) || reason.length < 10) fail(400, "Indiquez un motif de dix caractères au minimum.");
  const changed = dataOrThrow(await db.rpc("mi_admin_action", {
    p_actor: auth.row.id, p_target: id, p_action: action, p_reason: reason,
  }));
  if (!changed) fail(409, "Action indisponible ou déjà traitée. Actualisez la liste et vérifiez le dossier.");
  return { ok: true };
}

Deno.serve(async (req) => {
  const origin = req.headers.get("origin") || "";
  if (origin && !ALLOWED_ORIGINS.has(origin)) return jsonResponse(403, { error: "Origine refusée." }, "");
  if (req.method === "OPTIONS") {
    if (!origin || !ALLOWED_ORIGINS.has(origin)) return new Response(null, { status: 403 });
    return new Response(null, { status: 204, headers: jsonResponse(200, {}, origin).headers });
  }
  const url = new URL(req.url);
  const path = apiPath(url.pathname);
  try {
    if (path === "/api/legal" && req.method === "GET") return jsonResponse(200, { configured: legalConfigured }, origin);
    if (path === "/api/settings" && req.method === "GET") return jsonResponse(200, { allowIndividuals: true, requireApproval: true, paymentsEnabled: false, commissionPercent: 20 }, origin);
    if (path === "/api/categories" && req.method === "GET") return jsonResponse(200, await categoryList(), origin);
    if (path === "/api/me" && req.method === "GET") {
      const auth = await currentMember(req, false, false);
      return jsonResponse(200, { member: auth ? makeMember(auth.row, auth.user.email || "") : null }, origin);
    }
    if (path === "/api/providers" && req.method === "GET") return jsonResponse(200, await providerList(url, req), origin);
    const providerMatch = path.match(/^\/api\/providers\/([0-9a-f-]+)$/i);
    if (providerMatch && req.method === "GET") return jsonResponse(200, await providerDetail(providerMatch[1]), origin);
    if (path === "/api/jobs" && req.method === "GET") {
      return jsonResponse(200, await listPublicJobs(text(url.searchParams.get("category"), 80), text(url.searchParams.get("city"), 80),pageOffset(url)), origin);
    }
    if (path === "/api/jobs" && req.method === "POST") {
      rateLimit(req, "jobs", 20);
      const auth = await currentMember(req, true, true);
      return jsonResponse(201, await createJob(await bodyJson(req), auth), origin);
    }
    const jobQuoteList = path.match(/^\/api\/jobs\/([0-9a-f-]+)\/quotes$/i);
    if (jobQuoteList && req.method === "GET") {
      const auth = await currentMember(req, true, true), job = await jobById(jobQuoteList[1]);
      if (!job || job.owner_id !== auth.row.id) fail(404, "Demande introuvable.");
      const offers = dataOrThrow(await db.from("offers").select("*").eq("job_id", job.id).order("created_at"));
      const names = await ownerNameRows(offers.map((offer) => offer.member_id));
      const stats = await reviewStats(offers.map((offer) => offer.member_id));
      return jsonResponse(200, {
        job: { id: job.id, title: job.title, status: job.status, budgetMin: job.budget_min_cents, budgetMax: job.budget_max_cents },
        offers: offers.map((offer) => ({
          id: offer.id, name: names.get(offer.member_id) || "", message: offer.message, created_at: offer.created_at,
          reviewCount: stats.get(offer.member_id)?.reviews || 0, rating: stats.get(offer.member_id)?.rating ?? null, formulas: offerFormulas(offer),
        })),
      }, origin);
    }
    const jobMatch = path.match(/^\/api\/jobs\/([0-9a-f-]+)$/i);
    if (jobMatch && req.method === "GET") {
      const auth = await currentMember(req, false, false), job = await jobById(jobMatch[1]);
      if (!job) fail(404, "Demande introuvable.");
      let permitted = job.status === "open" && !job.recipient_id;
      if (auth && (job.owner_id === auth.row.id || job.recipient_id === auth.row.id)) permitted = true;
      if (auth && !permitted) {
        const offer = dataOrThrow(await db.from("offers").select("id").eq("job_id", job.id).eq("member_id", auth.row.id).maybeSingle());
        permitted = Boolean(offer);
      }
      if (!permitted) fail(404, "Demande introuvable.");
      const names = await ownerNameRows([job.owner_id]);
      const previous = auth && job.owner_id !== auth.row.id ? dataOrThrow(await db.from("offers").select("id")
        .eq("job_id",job.id).eq("member_id",auth.row.id).maybeSingle()) : null;
      return jsonResponse(200, {...publicJob(job, names.get(job.owner_id), auth?.row.id), offerId:previous?.id}, origin);
    }
    const offerMatch = path.match(/^\/api\/jobs\/([0-9a-f-]+)\/offers$/i);
    if (offerMatch && req.method === "POST") {
      rateLimit(req, "offers", 30);
      const auth = await currentMember(req, true, true), job = await jobById(offerMatch[1]);
      if (!job || job.status !== "open" || (job.recipient_id && job.recipient_id !== auth.row.id)) fail(404, "Demande indisponible.");
      if (job.owner_id === auth.row.id) fail(400, "Vous ne pouvez pas répondre à votre demande.");
      if (auth.row.kind === "professionnel" && auth.row.professional_status !== "approved") fail(403, "Votre profil professionnel doit être validé avant de répondre.");
      if (!parseArray(auth.row.trades).includes(job.category)) fail(403, "Renseignez ce métier dans votre profil avant de répondre.");
      const input = await bodyJson(req), formulas = normalizeQuote(input.formulas), message = text(input.message, 1500);
      if (message.length < 10) fail(400, "Indiquez un message de présentation.");
      const total = calculateQuote(formulas[0]).total;
      const inserted = await db.from("offers").insert({
        job_id: job.id, member_id: auth.row.id, price: Math.round(total / 100),
        price_cents: total, message, quote_data: JSON.stringify(formulas),
      }).select("id").single();
      if (inserted.error?.code === "P0001") fail(409, "La demande n’est plus ouverte.");
      if (inserted.error?.code === "23505") fail(409, "Vous avez déjà répondu.");
      const row = dataOrThrow(inserted);
      await notify(job.owner_id, "Nouvelle proposition pour : " + job.title);
      return jsonResponse(201, { id: row.id }, origin);
    }
    if (path === "/api/workspace" && req.method === "GET") {
      const auth = await currentMember(req, true, true);
      return jsonResponse(200, await workspace(auth), origin);
    }
    if (path === "/api/dashboard" && req.method === "GET") {
      const auth = await currentMember(req, true, true);
      return jsonResponse(200, await dashboard(auth), origin);
    }
    const quoteMatch = path.match(/^\/api\/offers\/([0-9a-f-]+)\/quote$/i);
    if (quoteMatch && req.method === "GET") {
      const auth = await currentMember(req, true, true), access = await offerAccess(quoteMatch[1], auth);
      if (!access) fail(404, "Devis introuvable.");
      return jsonResponse(200, { title: access.job.title, message: access.offer.message, formulas: offerFormulas(access.offer), selected: access.job.selected_offer === access.offer.id ?
        { optionId:access.job.selected_option_id, extras:parseArray(access.job.selected_extras) } : null }, origin);
    }
    const thread = path.match(/^\/api\/offers\/([0-9a-f-]+)\/messages$/i);
    if (thread && ["GET", "POST"].includes(req.method)) {
      rateLimit(req, "messages", 60);
      const auth = await currentMember(req, true, true), access = await offerAccess(thread[1], auth);
      if (!access) fail(404, "Échange introuvable.");
      if (req.method === "GET") {
        const offset = pageOffset(url);
        const batch = dataOrThrow(await db.from("messages").select("id,body,created_at,sender_id")
          .eq("offer_id", access.offer.id).order("created_at", { ascending: false }).order("id").range(offset,offset+50));
        const messages = batch.slice(0,50).reverse();
        const names = await ownerNameRows(messages.map((row) => row.sender_id));
        return jsonResponse(200, { title: access.job.title, next:batch.length>50?offset+50:null, messages: messages.map((row) => ({
          id: row.id, body: row.body, created_at: row.created_at, mine: row.sender_id === auth.row.id, name: names.get(row.sender_id) || "Membre",
        })) }, origin);
      }
      const input = await bodyJson(req), body = text(input.body, 2000);
      if (!body) fail(400, "Message vide.");
      dataOrThrow(await db.from("messages").insert({ offer_id: access.offer.id, sender_id: auth.row.id, body }));
      const recipient = access.offer.member_id === auth.row.id ? access.job.owner_id : access.offer.member_id;
      await notify(recipient, "Nouveau message pour : " + access.job.title);
      return jsonResponse(201, { ok: true }, origin);
    }
    if (path === "/api/favorites" && req.method === "GET") {
      const auth = await currentMember(req, true, true);
      const rows = dataOrThrow(await db.from("provider_favorites").select("provider_id").eq("member_id", auth.row.id).order("created_at", { ascending: false }));
      return jsonResponse(200, rows.map((row) => row.provider_id), origin);
    }
    const favorite = path.match(/^\/api\/favorites\/([0-9a-f-]+)$/i);
    if (favorite && ["POST", "DELETE"].includes(req.method)) {
      const auth = await currentMember(req, true, true);
      if (!uuidPattern.test(favorite[1]) || favorite[1] === auth.row.id) fail(404, "Profil indisponible.");
      if (!(await getProviderRows()).some((row) => row.id === favorite[1])) fail(404, "Profil indisponible.");
      if (req.method === "POST") dataOrThrow(await db.from("provider_favorites").upsert(
        { member_id: auth.row.id, provider_id: favorite[1] }, { onConflict: "member_id,provider_id", ignoreDuplicates: true }));
      else dataOrThrow(await db.from("provider_favorites").delete().eq("member_id", auth.row.id).eq("provider_id", favorite[1]));
      return jsonResponse(200, { ok: true }, origin);
    }
    const reviewReport = path.match(/^\/api\/reviews\/([0-9a-f-]+)\/report$/i);
    if (reviewReport && req.method === "POST") {
      const auth = await currentMember(req, true, true), input = await bodyJson(req), reason = text(input.reason, 1000);
      if (reason.length < 20) fail(400, "Précisez le motif de votre signalement.");
      const review = dataOrThrow(await db.from("reviews").select("job_id").eq("public_id", reviewReport[1]).eq("provider_id", auth.row.id).maybeSingle());
      if (!review) fail(404, "Avis introuvable.");
      const existing = dataOrThrow(await db.from("support_tickets").select("id").eq("reference", reviewReport[1]).eq("category", "signalement").eq("status", "open").maybeSingle());
      if (existing) fail(409, "Cet avis fait déjà l’objet d’un signalement.");
      dataOrThrow(await db.from("support_tickets").insert({ email: auth.user.email || "", category: "signalement", reference: reviewReport[1], body: reason }));
      return jsonResponse(201, { ok: true }, origin);
    }
    const jobActionMatch = path.match(/^\/api\/jobs\/([0-9a-f-]+)\/(select|complete|cancel|review|report)$/i);
    if (jobActionMatch && req.method === "POST") {
      const auth = await currentMember(req, true, true);
      return jsonResponse(200, await jobAction(req, path, auth), origin);
    }
    if (path === "/api/profile" && req.method === "PATCH") {
      const auth = await currentMember(req, true, true), input = await bodyJson(req), categories = await categoryList();
      const row = auth.row;
      const p = profileFields({ ...input, kind: row.kind }, categories);
      const changed = row.name !== p.name || row.city !== p.city || row.kind !== p.kind ||
        row.siret !== p.siret || row.business_name !== p.businessName ||
        row.business_address !== p.businessAddress || JSON.stringify(parseArray(row.trades)) !== JSON.stringify(p.trades);
      const update = {
        name: p.name, presentation:text(input.presentation ?? row.presentation,800), city: p.city, trades: JSON.stringify(p.trades), kind: p.kind,
        business_name: p.businessName, business_address: p.businessAddress, siret: p.siret,
        ...(row.kind === "professionnel" && changed ? { professional_status: "pending" } : {}),
      };
      const saved = dataOrThrow(await db.from("members").update(update).eq("id", row.id).select("*").single());
      return jsonResponse(200, { member: makeMember(saved, auth.user.email || "") }, origin);
    }
    if (path === "/api/notifications" && req.method === "GET") {
      const auth = await currentMember(req, true, true);
      const offset = pageOffset(url);
      const items = dataOrThrow(await db.from("notifications").select("id,body,created_at,read_at")
        .eq("member_id", auth.row.id).order("created_at", { ascending:false }).order("id").range(offset,offset+50));
      const count = await db.from("notifications").select("id",{count:"exact",head:true}).eq("member_id",auth.row.id).is("read_at",null);
      dataOrThrow(count);
      return jsonResponse(200, { items:items.slice(0,50), unread:count.count, next:items.length>50?offset+50:null }, origin);
    }
    if (path === "/api/notifications/read" && req.method === "POST") {
      const auth = await currentMember(req,true,true), {ids} = await bodyJson(req);
      if (Array.isArray(ids) && ids.length && ids.length<=50 && ids.every(id=>uuidPattern.test(id))) {
        dataOrThrow(await db.from("notifications").update({read_at:now()}).eq("member_id",auth.row.id).in("id",ids).is("read_at",null));
      }
      return jsonResponse(200,{ok:true},origin);
    }
    if (path === "/api/support" && req.method === "POST") {
      rateLimit(req, "support", 10);
      const input = await bodyJson(req), email = text(input.email, 254).toLowerCase(), category = text(input.category, 30);
      const reference = text(input.reference, 120), body = text(input.body, 3000);
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !["aide", "signalement", "donnees"].includes(category) || body.length < 20) fail(400, "Indiquez une adresse e-mail, un motif et une description détaillée.");
      const ticket = dataOrThrow(await db.from("support_tickets").insert({ email, category, reference, body }).select("id").single());
      return jsonResponse(201, { id: ticket.id }, origin);
    }
    if (path === "/api/discovery/event" && req.method === "POST") {
      const input = await bodyJson(req), event = input.event;
      if (!["search", "profile_view", "favorite_add", "home_view"].includes(event)) fail(400, "Événement invalide.");
      dataOrThrow(await db.rpc("mi_event", { p_event: event }));
      return jsonResponse(200, { ok: true }, origin);
    }
    if (path === "/api/payment-account" && req.method === "GET") return jsonResponse(200, { enabled: false, ready: false }, origin);
    if (path === "/api/payment-account" && req.method === "POST") fail(503, "Les paiements ne sont pas encore raccordés.");
    if (/^\/api\/jobs\/[0-9a-f-]+\/checkout$/i.test(path) && req.method === "POST") fail(503, "Les paiements ne sont pas encore raccordés.");
    if (path === "/api/admin/session" && req.method === "GET") {
      const auth = await currentMember(req, false, true);
      if (!auth) return jsonResponse(200, { authenticated: false, admin: false }, origin);
      const access = dataOrThrow(await db.from("admin_members").select("member_id")
        .eq("member_id", auth.row.id).maybeSingle());
      return jsonResponse(200, { authenticated: true, admin: Boolean(access) }, origin);
    }
    if (path === "/api/admin/providers/pending" && req.method === "GET") {
      await currentAdmin(req);
      const offset = Number(url.searchParams.get("offset") || 0);
      if (!Number.isSafeInteger(offset) || offset < 0 || offset > 1000000) fail(400, "Page invalide.");
      const result = await db.from("members")
        .select("id,email,name,city,trades,created_at,verified_at,business_name,business_address,siret,professional_status", { count:"exact" })
        .eq("kind", "professionnel").eq("professional_status", "pending")
        .not("verified_at", "is", null).is("suspended_at", null)
        .order("created_at", { ascending: true }).order("id").range(offset,offset+19);
      const items = dataOrThrow(result);
      return jsonResponse(200, { total: result.count, items: items.map((item) => ({
        id: item.id, email: item.email, name: item.name, city: item.city,
        trades: parseArray(item.trades), created_at: item.created_at,
        business_name: item.business_name, business_address: item.business_address,
        siret: item.siret, professional_status: item.professional_status,
      })) }, origin);
    }
    if (path.startsWith("/api/admin/console/")) {
      const auth = await currentAdmin(req);
      const section = path.slice("/api/admin/console/".length);
      if (req.method === "GET") return jsonResponse(200, await adminList(section, url), origin);
      if (req.method === "POST" && section === "action") {
        const input = await bodyJson(req);
        const result = await moderate(auth, text(input.id, 50), text(input.action, 32), text(input.reason, 500));
        return jsonResponse(200, result, origin);
      }
    }
    const adminDecision = path.match(/^\/api\/admin\/providers\/([0-9a-f-]+)\/decision$/i);
    if (adminDecision && req.method === "POST") {
      const auth = await currentAdmin(req), id = adminDecision[1];
      if (!uuidPattern.test(id)) fail(404, "Dossier professionnel introuvable.");
      const input = await bodyJson(req), decision = input.decision;
      const reason = text(input.reason, 500);
      if (!["approved", "rejected"].includes(decision)) fail(400, "Décision invalide.");
      if (decision === "rejected" && reason.length < 10) fail(400, "Indiquez un motif de refus d’au moins 10 caractères.");
      await moderate(auth, id, decision === "approved" ? "approve-provider" : "reject-provider",
        decision === "approved" ? "Dossier professionnel approuvé." : reason);
      return jsonResponse(200, { ok: true, status: decision }, origin);
    }
    if (/^\/api\/admin\//.test(path)) fail(404, "Ressource d’administration introuvable.");
    if (path === "/api/telemetry" && req.method === "POST") return jsonResponse(200, { ok: true }, origin);
    if (path === "/api/operations" && req.method === "GET") {
      await currentMember(req, true, true);
      return jsonResponse(200, { items: [] }, origin);
    }
    if (path === "/api/history" && req.method === "GET") {
      const auth = await currentMember(req, true, true);
      const offset = pageOffset(url), kind = url.searchParams.get("kind") || "";
      if (!["","demande","devis"].includes(kind)) fail(400,"Filtre inconnu.");
      const items = dataOrThrow(await db.rpc("mi_history",{p_member:auth.row.id,p_kind:kind,p_offset:offset}));
      return jsonResponse(200,{items:items.slice(0,50),next:items.length>50?offset+50:null},origin);
    }
    if (path === "/api/calendar" && req.method === "GET") {
      const auth = await currentMember(req, true, true);
      const items = dataOrThrow(await db.from("availability").select("id,provider_id,starts,ends,active")
        .eq("provider_id", auth.row.id).eq("active", 1).order("starts").limit(200));
      return jsonResponse(200, { items }, origin);
    }
    if (path === "/api/calendar" && req.method === "POST") {
      const auth = await currentMember(req, true, true), input = await bodyJson(req);
      if (auth.row.kind === "professionnel" && auth.row.professional_status !== "approved") fail(403, "Votre profil professionnel doit être validé avant d’ajouter des créneaux.");
      const starts = Number(input.starts), ends = Number(input.ends), timestamp = Date.now();
      if (!Number.isSafeInteger(starts) || !Number.isSafeInteger(ends) || starts < timestamp || ends <= starts || ends > timestamp + 90 * 86_400_000) fail(400, "Créneau invalide.");
      const slot = dataOrThrow(await db.from("availability").insert({ provider_id: auth.row.id, starts, ends, active: 1 }).select("id").single());
      return jsonResponse(201, { id: slot.id }, origin);
    }
    const slotRemove = path.match(/^\/api\/calendar\/([0-9a-f-]+)\/remove$/i);
    if (slotRemove && req.method === "POST") {
      const auth = await currentMember(req, true, true);
      dataOrThrow(await db.from("availability").update({ active: 0 }).eq("id", slotRemove[1]).eq("provider_id", auth.row.id));
      return jsonResponse(200, { ok: true }, origin);
    }
    if (/^\/api\/jobs\/[0-9a-f-]+\/booking(?:\/cancel)?$/i.test(path) || /^\/api\/jobs\/[0-9a-f-]+\/dispute$/i.test(path)) {
      await currentMember(req, true, true);
      fail(503, "Cette fonction sera activée avec le paiement sécurisé.");
    }
    if (path === "/api/billing/profile" || path === "/api/billing/documents" || path.startsWith("/api/billing/documents/")) {
      await currentMember(req, true, true);
      fail(503, "La facturation sera activée après le raccordement des paiements.");
    }
    fail(404, "Ressource introuvable.");
  } catch (error) {
    const status = Number(error?.status) || 500;
    if (status >= 500 && !(error instanceof HttpError)) console.error("API failure", error?.name || "unknown");
    const message = status >= 500 && !(error instanceof HttpError) ? "Une erreur est survenue. Réessayez plus tard." : error.message;
    return jsonResponse(status, { error: message }, origin);
  }
});

