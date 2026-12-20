'use strict';
import { renderCityMap } from './discovery-map.js';
import { parseDecimal } from './quote-core.js';
import { createQuoteBuilder, renderComparison, renderQuoteDetail, euro } from './quote-ui.js';

const $ = (selector) => document.querySelector(selector);
const modal = $('#modal');
const content = $('#modal-content');
const status = $('#modal-status');
let me = null;
let categories = [];
let legalConfigured = false;
let settings = {};
let afterLogin = null;
let providerOffset = 0;
let providerRequest = 0;
let providerFilters = { category:'', city:'', q:'', rating:'0', sort:'relevance', favorites:false };
let providerItems=[], favoriteIds=new Set(), mapOpen=false;
function discoveryEvent(event) {
  if(navigator.doNotTrack==='1' || navigator.globalPrivacyControl===true)return;
  fetch('/api/discovery/event',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({event}),credentials:'omit',keepalive:true}).catch(()=>{});
}
async function refreshFavorites() {
  favoriteIds=new Set();
  if(me?.verified)try {favoriteIds=new Set(await api('/favorites'));}catch{}
}
function favoriteButton(id) {
  const b=btn(favoriteIds.has(id)?'Retirer des favoris':'Ajouter aux favoris',()=>needLogin(async()=>{
    try {
      if(!favoriteIds.size)await refreshFavorites();
      const saved=favoriteIds.has(id);
      await api('/favorites/'+id,saved?'DELETE':'POST',saved?undefined:{});
      if(saved)favoriteIds.delete(id);else favoriteIds.add(id);
      b.textContent=saved?'Ajouter aux favoris':'Retirer des favoris';
      if(providerFilters.favorites && saved)loadProviders();
    } catch(e){message(e);}
  }),true);
  return b;
}
const icons = window.MON_INTERVENANT_ICONS;

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (key.startsWith('on')) node.addEventListener(key.slice(2).toLowerCase(), value);
    else if (key === 'class') node.className = value;
    else if (key === 'text') node.textContent = value;
    else if (value !== false && value != null) node.setAttribute(key, value === true ? '' : String(value));
  }
  for (const child of children.flat()) if (child != null) node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  return node;
}
function icon(name) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', icons[name] || icons['Autres services']);
  svg.append(path);
  return svg;
}
function btn(label, action, secondary = false) {
  return el('button', { type:'button', class:secondary ? 'button secondary small' : 'button small', onClick:action }, label);
}
function message(error) { status.className = 'error'; status.textContent = error.message || 'Une erreur est survenue.'; }
async function api(path, method = 'GET', body) {
  const response = await fetch('/api' + path, {
    method, headers: body === undefined ? {} : { 'Content-Type':'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'Une erreur est survenue.');
  return result;
}
function openModal(title, ...nodes) {
  $('#modal-title').textContent = title;
  content.replaceChildren(...nodes);
  status.textContent = '';
  status.className = '';
  if (!modal.open) modal.showModal();
}
function field(label, name, options = {}) {
  const { tag = 'input', ...attrs } = options;
  return el('label', { class:'field' }, el('span', {}, label), el(tag, { name, ...attrs }));
}
function selectField(label, name, values, placeholder = '') {
  const select = el('select', { name, required:true });
  if (placeholder) select.append(el('option', { value:'' }, placeholder));
  const labels={flexible:'Flexible',semaine:'Cette semaine',urgent:'Urgent',a_preciser:'À préciser',prestataire:'Fournies par le prestataire',client:'Fournies par le client'};
  for (const v of values) select.append(el('option', { value:v }, labels[v] || v));
  return el('label', { class:'field' }, el('span', {}, label), select);
}
function formWith(fields, label, action) {
  const form = el('form', { class:'stack' }, ...fields, el('button', { class:'button', type:'submit' }, label));
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!form.reportValidity()) return;
    const button = form.querySelector('button[type=submit]');
    button.disabled = true; status.textContent = '';
    try { await action(Object.fromEntries(new FormData(form)), form); }
    catch (error) { message(error); }
    finally { button.disabled = false; }
  });
  return form;
}
function tradeField(selected = []) {
  const group = el('fieldset', { class:'trade-field' }, el('legend', {}, 'Mes métiers (facultatif)'),
    el('p', { class:'fine' }, 'En sélectionnant un métier, votre nom affiché, votre ville et vos métiers apparaissent dans l’annuaire.'));
  for (const cat of categories) {
    const input = el('input', { type:'checkbox', name:'trades', value:cat });
    input.checked = selected.includes(cat);
    group.append(el('label', {}, input, cat));
  }
  return group;
}
function profileData(data, form) {
  return { ...data, termsAccepted:data.termsAccepted === 'on', trades: new FormData(form).getAll('trades') };
}
function identityFields(member = {}) {
  const kind = el('select', { name:'kind' },
    el('option', { value:'particulier' }, 'Particulier'),
    el('option', { value:'professionnel' }, 'Professionnel'));
  kind.value = member.kind || 'particulier';
  const company = el('div', { class:'stack' },
    field('Raison sociale publique', 'businessName', { maxlength:120, value:member.businessName || '' }),
    field('Adresse professionnelle publique', 'businessAddress', { maxlength:200, value:member.businessAddress || '' }),
    field('SIRET public', 'siret', { maxlength:30, inputmode:'numeric', value:member.siret || '' }),
    el('p', { class:'fine' }, 'Ces informations professionnelles seront visibles dans votre profil.'));
  function update() {
    const active = kind.value === 'professionnel';
    company.hidden = !active;
    company.querySelectorAll('input').forEach(input => { input.required = active; input.disabled = !active; });
  }
  kind.addEventListener('change', update); update();
  return [el('label', { class:'field' }, el('span', {}, 'Statut'), kind), company];
}
function canPublish() {
  return Boolean(me?.verified && me.kind === 'professionnel' && (!settings.requireApproval || me.professionalStatus === 'approved'));
}
function updateAccount() {
  for (const id of ['#post-button','#hero-post']) $(id).hidden = Boolean(me && !canPublish());
  const note=$('#publishing-note');
  if (note) note.hidden = !me || canPublish();
  $('#account-button').textContent = me ? 'Mon espace' : 'Se connecter';
  $('#admin-link').hidden = !me?.isAdmin || !me?.verified;
  $('#dashboard').hidden = !me?.verified || me.termsAccepted === false;
  $('#verification-banner').hidden = !me || (me.verified && me.termsAccepted !== false);
  const terms = Boolean(me?.verified && me.termsAccepted === false);
  $('#verification-message').textContent = terms ? 'Les conditions d’utilisation doivent être acceptées.' : 'Votre adresse e-mail doit être vérifiée pour utiliser votre espace.';
  $('#verify-button').textContent = terms ? 'Lire les conditions' : 'Vérifier mon adresse';
}
function needLogin(action) {
  if (me?.verified && me.termsAccepted === false) { termsPrompt(action); return; }
  if (me?.verified) { action(); return; }
  if (me) { verificationPrompt(); return; }
  afterLogin = action;
  auth(false);
}
function termsPrompt(next = () => dashboard()) {
  openModal('Conditions d’utilisation', formWith([
    el('p', {}, el('a', { href:'/plateforme.html', target:'_blank', rel:'noopener' }, 'Lire les conditions de Mon intervenant')),
    el('label', { class:'check-field' }, el('input', { type:'checkbox', required:true }), 'J’accepte les conditions en vigueur.')
  ], 'Accepter', async () => {
    await api('/accept-terms', 'POST', { accepted:true });
    me.termsAccepted = true; updateAccount(); modal.close(); await next();
  }));
}
function verificationPrompt() {
  openModal('Vérifier mon adresse e-mail',
    el('p', {}, 'Ouvrez le lien envoyé à votre adresse pour activer votre compte.'),
    btn('Renvoyer le lien', async () => {
      try { await api('/resend-verification', 'POST', {}); status.textContent = 'Un nouveau lien a été envoyé.'; status.className = 'success'; }
      catch (error) { message(error); }
    }));
}
function forgotPassword() {
  openModal('Mot de passe oublié', formWith([
    field('Adresse e-mail', 'email', { type:'email', required:true, maxlength:254, autocomplete:'email' })
  ], 'Demander un lien', async (data) => {
    await api('/forgot', 'POST', data);
    openModal('Demande enregistrée', el('p', {}, 'Si cette adresse est associée à un compte, un lien de réinitialisation lui sera envoyé.'));
  }));
}
function auth(register) {
  const fields = register ? [
    field('Nom affiché', 'name', { required:true, minlength:2, maxlength:60, autocomplete:'nickname' }),
    field('Ville', 'city', { required:true, minlength:2, maxlength:80, autocomplete:'address-level2' })
  ] : [];
  fields.push(field('Adresse e-mail', 'email', { type:'email', required:true, autocomplete:'email', maxlength:254 }));
  fields.push(field('Mot de passe', 'password', { type:'password', required:true, minlength:12, maxlength:128, autocomplete:register ? 'new-password' : 'current-password' }));
  if (register) {
    fields.push(...identityFields(), tradeField());
    if (legalConfigured) fields.push(el('label', { class:'check-field' },
      el('input', { type:'checkbox', name:'termsAccepted', required:true }),
      'J’accepte les ', el('a', { href:'/plateforme.html', target:'_blank', rel:'noopener' }, 'conditions de Mon intervenant'), '.'));
  }
  const form = formWith(fields, register ? 'Créer mon compte' : 'Se connecter', async (data, node) => {
    const result = await api(register ? '/register' : '/login', 'POST', register ? profileData(data, node) : data);
    me = result.member; updateAccount();
    const next = afterLogin; afterLogin = null;
    modal.close();
    if (!me.verified) { verificationPrompt(); return; }
    if (me.termsAccepted === false) { termsPrompt(next || (() => dashboard())); return; }
    if (next) next(); else location.assign('/espace.html');
  });
  openModal(register ? 'Créer un compte' : 'Se connecter', form,
    el('p', { class:'switch' }, register ? 'Déjà membre ? ' : 'Nouveau sur Mon intervenant ? ',
      btn(register ? 'Se connecter' : 'Créer un compte', () => auth(!register), true)),
    ...(!register ? [btn('Mot de passe oublié', forgotPassword, true)] : []),
    el('p', { class:'fine' }, 'Votre adresse e-mail reste privée. Consultez la ', el('a', { href:'/confidentialite.html' }, 'politique de confidentialité'), '.'));
}
function postJob(category = '', provider = null) {
  if (!canPublish()) {
    openModal('Publication réservée aux professionnels',
      el('p', {}, 'Seuls les comptes professionnels autorisés peuvent publier une demande.'),
      btn('Consulter mon espace', () => location.assign('/espace.html'), true));
    return;
  }
  const select = selectField('Métier', 'category', categories, 'Choisissez un métier');
  if (category) select.querySelector('select').value = category;
  const form = formWith([
    select, field('Ville de l’intervention', 'city', { required:true, maxlength:80, value:me.city }),
    field('Titre de la demande', 'title', { required:true, minlength:5, maxlength:100, placeholder:'Ex. remplacer un robinet' }),
    field('Description', 'description', { tag:'textarea', required:true, minlength:20, maxlength:2000, rows:5, placeholder:'Décrivez le besoin et les délais souhaités.' }),
    field('Budget minimum facultatif (€)', 'budgetMin', { inputmode:'decimal', placeholder:'Ex. 100' }),
    field('Budget maximum facultatif (€)', 'budgetMax', { inputmode:'decimal', placeholder:'Ex. 250' }),
    el('label',{class:'check-field'},el('input',{type:'checkbox',name:'shareBudget'}),'Partager mon budget avec les prestataires'),
    selectField('Délai souhaité','urgency',['flexible','semaine','urgent']),
    selectField('Fournitures','materials',['a_preciser','prestataire','client']),
    el('p', { class:'fine' }, provider ? 'Demande privée destinée à ' + provider.name + '.' : 'Le titre, la ville et la description seront publics. N’ajoutez pas d’adresse précise ni de coordonnées.')
  ], 'Publier la demande', async (data) => {
    const min=data.budgetMin?.trim()?parseDecimal(data.budgetMin):null, max=data.budgetMax?.trim()?parseDecimal(data.budgetMax):null;
    if ((data.budgetMin?.trim() && min===null) || (data.budgetMax?.trim() && max===null)) throw new Error('Budget invalide.');
    await api('/jobs', 'POST', { ...data,budgetMinCents:min,budgetMaxCents:max,shareBudget:data.shareBudget==='on',recipientId:provider?.id });
    modal.close(); await Promise.all([loadJobs(), dashboard()]);
  });
  openModal(provider ? 'Contacter ' + provider.name : 'Publier une demande', form);
}
function date(value) {
  return new Intl.DateTimeFormat('fr-FR', { dateStyle:'medium' }).format(new Date(value));
}
function jobCard(job) {
  return el('article', { class:'job-card' },
    el('div', { class:'card-top' }, el('span', { class:'tag' }, job.category), el('span', { class:'muted' }, date(job.created_at))),
    el('h3', {}, job.title), el('p', { class:'location' }, '⌖ ' + job.city),
    el('p', { class:'excerpt' }, job.description),
    btn('Voir la demande ↗', () => showJob(job.id), true));
}
function providerCard(p) {
  return el('article', { class:'job-card' },
    el('div', { class:'provider-avatar' }, p.name.slice(0, 1).toUpperCase()),
    el('h3', {}, p.name), el('p', { class:'location' }, '⌖ ' + p.city),
    el('p', { class:'fine' }, p.kind === 'professionnel' ? 'Professionnel' : 'Particulier occasionnel'),
    el('p', {}, p.trades.join(' · ')),
    el('p', { class:'fine' }, p.reviews ? '★ ' + Number(p.rating).toFixed(1) + '/5 · ' + p.reviews + ' avis' : 'Aucun avis pour le moment'),
    btn('Voir le profil', () => showProvider(p.id)));
}
async function showProvider(providerId) {
  openModal('Profil du prestataire', el('p', {}, 'Chargement…'));
  try {
    const p = await api('/providers/' + encodeURIComponent(providerId));
    discoveryEvent('profile_view');
    await refreshFavorites();
    const nodes = [
      el('div', { class:'provider-avatar' }, p.name.slice(0, 1).toUpperCase()),
      el('p', { class:'location' }, '⌖ ' + p.city),
      el('p', { class:'fine' }, p.kind === 'professionnel' ? 'Professionnel' : 'Particulier occasionnel'),
      el('p', {}, p.trades.join(' · ')),
      el('p', { class:'fine' }, p.reviews ? '★ ' + Number(p.rating).toFixed(1) + '/5 · ' + p.reviews + ' avis' : 'Aucun avis pour le moment')
    ];
    if(me?.id!==p.id)nodes.push(favoriteButton(p.id));
    if (p.kind === 'professionnel') {
      nodes.push(el('p', {}, p.business_name + ' · SIRET ' + p.siret),
        el('p', {}, p.business_address),
        el('p', { class:'fine' }, p.professional_status === 'approved' ? 'Informations professionnelles vérifiées par Mon intervenant' : 'Professionnel déclaré, vérification en attente'));
    }
    if (p.reviewItems.length) {
      nodes.push(el('h3', {}, 'Avis récents'));
      for (const review of p.reviewItems) nodes.push(el('article', { class:'message' },
        el('strong', {}, '★ ' + review.rating + '/5 · ' + review.name),
        el('p', { class:'fine' }, date(review.created_at)),
        ...(review.comment ? [el('p', { class:'preserve' }, review.comment)] : []),
        ...(me?.id === p.id ? [btn('Signaler un doute sur cet avis', () => reportReview(review.public_id), true)] : [])));
    }
    if (me?.id === p.id) nodes.push(btn('Modifier mon profil', editProfile, true));
    else if (!me || canPublish()) nodes.push(btn('Envoyer une demande professionnelle', () => needLogin(() => postJob(p.trades[0], p))));
    nodes.push(el('p', { class:'fine' }, el('a', { href:'/?prestataire=' + encodeURIComponent(p.id) + '#prestataires' }, 'Lien du profil')));
    openModal(p.name, ...nodes);
  } catch (error) { message(error); }
}
function reportReview(publicId) {
  openModal('Signaler un avis', formWith([
    field('Motif du doute sur l’authenticité', 'reason', { tag:'textarea', required:true, minlength:20, maxlength:1000, rows:4 })
  ], 'Envoyer le signalement', async (data) => {
    await api('/reviews/' + publicId + '/report', 'POST', data);
    openModal('Signalement envoyé', el('p', {}, 'Mon intervenant examinera votre signalement.'));
  }));
}
function setProviderSearch(category, city, push = true) {
  const validCategory = categories.includes(category) ? category : '';
  providerFilters = { category:validCategory, city:city || '',
    q:$('#provider-query').value.trim(),rating:$('#provider-rating').value,sort:$('#provider-sort').value,favorites:false };
  $('#show-favorites').setAttribute('aria-pressed','false');
  if(push)discoveryEvent('search');
  for (const id of ['#hero-category', '#provider-category']) $(id).value = validCategory;
  for (const id of ['#hero-city', '#provider-city']) $(id).value = city || '';
  if (push) {
    const url = new URL(location.href);
    for (const key of ['metier', 'ville', 'prestataire']) url.searchParams.delete(key);
    if (validCategory) url.searchParams.set('metier', validCategory);
    if (city) url.searchParams.set('ville', city);
    url.hash = 'prestataires';
    history.pushState(null, '', url);
    $('#prestataires').scrollIntoView({ behavior:'smooth' });
  }
  loadProviders();
}
async function loadProviders(append = false) {
  const info = $('#provider-status');
  const list = $('#provider-list'), more = $('#more-providers');
  const request = ++providerRequest;
  if (!append) { providerOffset = 0; providerItems=[]; list.replaceChildren(); }
  info.textContent = 'Recherche des prestataires…';
  more.disabled = true;
  try {
    const params = new URLSearchParams({ offset:String(providerOffset) });
    const { category, city } = providerFilters;
    if (category) params.set('category', category);
    if (city) params.set('city', city);
    for(const key of ['q','rating','sort'])if(providerFilters[key])params.set(key,providerFilters[key]);
    if(providerFilters.favorites)params.set('favorites','1');
    const result = await api('/providers?' + params);
    if (request !== providerRequest) return;
    providerItems.push(...result.items);
    list.append(...result.items.map(providerCard));
    if(mapOpen)renderCityMap($('#provider-map'),providerItems);
    providerOffset += result.items.length;
    info.textContent = result.total
      ? result.total + (result.total === 1 ? ' profil trouvé.' : ' profils trouvés.')
      : 'Aucun prestataire ne correspond à cette recherche. Essayez une autre ville ou un autre métier.';
    more.hidden = providerOffset >= result.total;
  } catch (error) {
    if (request === providerRequest) { info.textContent = error.message; more.hidden = true; }
  } finally { if (request === providerRequest) more.disabled = false; }
}
async function loadJobs() {
  const list = $('#job-list'), info = $('#list-status');
  info.textContent = 'Chargement des demandes…';
  try {
    const params = new URLSearchParams();
    if ($('#filter-category').value) params.set('category', $('#filter-category').value);
    if ($('#filter-city').value.trim()) params.set('city', $('#filter-city').value.trim());
    const jobs = await api('/jobs?' + params);
    list.replaceChildren(...jobs.map(jobCard));
    info.textContent = jobs.length ? '' : 'Aucune demande ouverte pour le moment. Vous pouvez publier la première.';
  } catch (error) { info.textContent = error.message; }
}
async function showJob(jobId) {
  openModal('Demande', el('p', {}, 'Chargement…'));
  try {
    const job = await api('/jobs/' + jobId);
    const nodes = [
      el('span', { class:'tag' }, job.category),
      el('h3', {}, job.title), el('p', { class:'location' }, job.city + ' · ' + date(job.created_at)),
      el('p', { class:'preserve' }, job.description), el('p', { class:'fine' }, 'Publié par ' + job.name)
    ];
    if (job.budget_max_cents) nodes.push(el('p',{class:'fine'},'Budget indiqué · '+(job.budget_min_cents ? euro(job.budget_min_cents)+' à ' : 'jusqu’à ')+euro(job.budget_max_cents)));
    nodes.push(el('p',{class:'fine'},'Délai · '+({urgent:'Urgent',semaine:'Cette semaine',flexible:'Flexible'}[job.urgency] || 'Flexible')+
      ' · Fournitures · '+({prestataire:'Prestataire',client:'Client',a_preciser:'À préciser'}[job.materials] || 'À préciser')));
    if (job.status === 'open' && !job.own) {
      nodes.push(btn('Proposer mes services', () => needLogin(() => offerForm(job))));
      if (me) nodes.push(btn('Signaler cette demande', () => reportForm(job), true));
    } else if (job.own) nodes.push(btn('Voir mon espace', () => { modal.close(); dashboard(); }, true));
    openModal('Détail de la demande', ...nodes);
  } catch (error) { message(error); }
}
function offerForm(job) {
  const builder=createQuoteBuilder();
  const simulator=el('details',{},el('summary',{},'Calculer mes coûts avant de chiffrer'),createPriceSimulator(builder.applyEstimate));
  openModal('Répondre à la demande', el('p', {}, job.title), formWith([
    simulator,builder.element,
    field('Votre proposition', 'message', { tag:'textarea', required:true, minlength:10, maxlength:1500, rows:4 }),
    el('p', { class:'fine' }, 'Mon intervenant prélève 10 % du prix du devis. Les frais de paiement sont pris sur cette commission.')
  ], 'Envoyer ma proposition', async (data) => {
    await api('/jobs/' + job.id + '/offers', 'POST', { message:data.message, formulas:builder.read() });
    modal.close(); await dashboard();
  }));
}
function euros(cents) {
  return new Intl.NumberFormat('fr-FR', { style:'currency', currency:'EUR' }).format(cents / 100);
}
function reportForm(job) {
  openModal('Signaler une demande', formWith([
    field('Motif du signalement', 'reason', { tag:'textarea', required:true, minlength:10, maxlength:500, rows:3 })
  ], 'Enregistrer le signalement', async (data) => {
    await api('/jobs/' + job.id + '/report', 'POST', data); modal.close();
  }));
}
async function perform(path, body = {}) {
  try {
    await api(path, 'POST', body);
    await Promise.all([dashboard(false), loadJobs()]);
  } catch (error) { $('#dashboard-status').textContent = error.message; }
}
const labels = { open:'Ouverte', assigned:'Attribuée', completed:'Terminée', cancelled:'Annulée', hidden:'Masquée' };
function reviewForm(job) {
  openModal('Évaluer la prestation', formWith([
    selectField('Note sur 5', 'rating', ['5','4','3','2','1']),
    field('Commentaire (facultatif)', 'comment', { tag:'textarea', maxlength:500, rows:3 })
  ], 'Enregistrer mon avis', async (data) => {
    await api('/jobs/' + job.id + '/review', 'POST', data); modal.close(); await dashboard(false);
  }));
}
function myJobCard(job) {
  const actions = el('div', { class:'actions' });
  if (job.status === 'open') actions.append(btn('Comparer les devis',()=>compareQuotes(job.id)));
  if (job.status === 'open') actions.append(btn('Annuler', () => {
    if (confirm('Annuler cette demande ?')) perform('/jobs/' + job.id + '/cancel');
  }, true));
  if (job.status === 'assigned' && !['paid','partially_refunded','refunded','review'].includes(job.payment_status)) actions.append(btn('Annuler le devis', () => {
    if (confirm('Annuler ce devis avant paiement ?')) perform('/jobs/' + job.id + '/cancel');
  }, true));
  if (job.status === 'assigned' && ['paid','partially_refunded'].includes(job.payment_status)) actions.append(btn('Marquer terminée', () => {
    if (confirm('Confirmer que la prestation est terminée ?')) perform('/jobs/' + job.id + '/complete');
  }));
  if (job.status === 'completed' && !job.reviewed) actions.append(btn('Évaluer', () => reviewForm(job), true));
  return el('article', { class:'job-card' }, el('span', { class:'tag' }, labels[job.status]),
    el('h3', {}, job.title), el('p', {}, job.category + ' · ' + job.city), actions);
}
async function checkout(jobId) {
  try {
    $('#dashboard-status').textContent = 'Ouverture du paiement sécurisé…';
    const result = await api('/jobs/' + jobId + '/checkout', 'POST', {});
    location.assign(result.url);
  } catch (error) { $('#dashboard-status').textContent = error.message; }
}
function offerCard(o) {
  const actions = el('div', { class:'actions' }, btn('Détail du devis',()=>showQuote(o.id),true),btn('Échanger', () => thread(o.id), true));
  if (o.mine && o.status === 'open') actions.append(btn('Comparer les formules',()=>compareQuotes(o.job_id)));
  if (o.mine && o.selected_offer === o.id && o.status === 'assigned' && !['paid','partially_refunded','refunded','review'].includes(o.payment_status)) {
    actions.append(btn('Payer le devis', () => checkout(o.job_id)));
  }
  return el('article', { class:'job-card' },
    el('span', { class:'tag' }, labels[o.status] + (o.selected_offer === o.id ? ' · Proposition choisie' : '')),
    el('h3', {}, o.title), el('p', {}, (o.mine ? 'Prestataire : ' + o.provider_name : 'Demandeur : ' + o.author_name)),
    ...(o.selected_offer === o.id ? [el('p', { class:'fine' }, o.payment_status === 'paid' ? 'Paiement confirmé' : o.payment_status === 'partially_refunded' ? 'Remboursement partiel' : o.payment_status === 'refunded' ? 'Remboursé' : o.payment_status === 'review' ? 'Paiement en cours de vérification' : 'Paiement à confirmer')] : []),
    el('strong', { class:'price' }, euros(o.selected_offer===o.id ? (o.selected_price_cents ?? o.price_cents) : o.price_cents)), el('p', { class:'preserve' }, o.message), actions);
}
async function showQuote(offerId) {
  openModal('Détail du devis',el('p',{},'Chargement…'));
  try {
    const data=await api('/offers/'+offerId+'/quote');
    openModal('Devis · '+data.title,renderQuoteDetail(data));
  } catch(e) { message(e); }
}
async function compareQuotes(jobId) {
  openModal('Comparer les devis',el('p',{},'Chargement…'));
  try {
    const data=await api('/jobs/'+jobId+'/quotes');
    const comparison=renderComparison(data,async selection=>{
      if (!settings.paymentsEnabled) { status.textContent='Le paiement doit être configuré avant de choisir un devis.'; return; }
      if (!confirm('Choisir cette formule à '+euro(selection.total)+' et procéder au paiement ?')) return;
      try {
        await api('/jobs/'+jobId+'/select','POST',{offerId:selection.offerId,optionId:selection.optionId,extras:selection.extras});
        modal.close(); await dashboard(false); await loadJobs(); await checkout(jobId);
      } catch(e) { message(e); }
    });
    openModal('Comparer · '+data.job.title,comparison);
  } catch(e) { message(e); }
}
async function dashboard(scroll = true) {
  if (!me) return;
  if (!me.verified) { verificationPrompt(); return; }
  if (me.termsAccepted === false) { termsPrompt(); return; }
  try {
    const data = await api('/dashboard');
    $('#dashboard-status').textContent = '';
    $('#count-jobs').textContent = data.jobs.length;
    $('#count-incoming').textContent = data.incoming.length;
    $('#count-offers').textContent = data.offers.length;
    $('#my-jobs').replaceChildren(...(data.jobs.length ? data.jobs.map(myJobCard) : [el('p', {}, 'Vous n’avez pas encore publié de demande.')]));
    $('#incoming-jobs').replaceChildren(...(data.incoming.length ? data.incoming.map(j =>
      el('article', { class:'job-card' }, el('span', { class:'tag' }, labels[j.status]), el('h3', {}, j.title),
        el('p', {}, j.category + ' · ' + j.city), btn('Voir la demande', () => showJob(j.id), true)))
      : [el('p', {}, 'Aucune demande privée reçue.')]));
    $('#my-offers').replaceChildren(...(data.offers.length ? data.offers.map(offerCard) : [el('p', {}, 'Aucune proposition pour le moment.')]));
    $('#dashboard').hidden = false;
    if (scroll) $('#dashboard').scrollIntoView({ behavior:'smooth' });
  } catch (error) { $('#dashboard-status').textContent = error.message; }
}
function selectMemberTab(key, focus = false) {
  for (const tab of document.querySelectorAll('.member-tabs [role="tab"]')) {
    const active = tab.dataset.panel === key;
    tab.setAttribute('aria-selected', String(active)); tab.tabIndex = active ? 0 : -1;
    $('#panel-' + tab.dataset.panel).hidden = !active;
    if (active && focus) tab.focus();
  }
}
for (const tab of document.querySelectorAll('.member-tabs [role="tab"]')) {
  tab.addEventListener('click', () => selectMemberTab(tab.dataset.panel));
  tab.addEventListener('keydown', event => {
    if (!['ArrowLeft','ArrowRight','Home','End'].includes(event.key)) return;
    event.preventDefault();
    const tabs = [...document.querySelectorAll('.member-tabs [role="tab"]')], index = tabs.indexOf(tab);
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 :
      (index + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
    selectMemberTab(tabs[next].dataset.panel, true);
  });
}
async function thread(offerId) {
  try {
    const data = await api('/offers/' + offerId + '/messages');
    const messages = el('div', { class:'messages' });
    for (const m of data.messages) messages.append(el('div', { class:m.mine ? 'message mine' : 'message' },
      el('strong', {}, m.mine ? 'Vous' : m.name), el('p', { class:'preserve' }, m.body)));
    if (!data.messages.length) messages.append(el('p', {}, 'Aucun message pour le moment.'));
    const form = formWith([field('Votre message', 'body', { tag:'textarea', required:true, maxlength:2000, rows:3 })],
      'Envoyer', async (input) => { await api('/offers/' + offerId + '/messages', 'POST', input); await thread(offerId); });
    openModal('Échange · ' + data.title, messages, form);
  } catch (error) { message(error); }
}
function editProfile() {
  const form = formWith([
    field('Nom affiché', 'name', { required:true, minlength:2, maxlength:60, value:me.name }),
    field('Ville', 'city', { required:true, minlength:2, maxlength:80, value:me.city }), ...identityFields(me), tradeField(me.trades)
  ], 'Enregistrer', async (data, node) => {
    const result = await api('/profile', 'PATCH', profileData(data, node));
    me = { ...me, ...result.member }; modal.close(); await loadProviders();
  });
  openModal('Modifier mon profil', form);
}
function renderCategories() {
  const grid = $('#category-grid'), select = $('#filter-category');
  for (const cat of categories) {
    select.append(el('option', { value:cat }, cat));
    $('#hero-category').append(el('option', { value:cat }, cat));
    $('#provider-category').append(el('option', { value:cat }, cat));
    grid.append(el('button', { class:'category-card', type:'button', onClick:() => {
      setProviderSearch(cat, '');
    } }, el('span', { class:'category-icon' }, icon(cat)),
      el('span', { class:'category-copy' }, el('strong', {}, cat), el('span', {}, window.MON_INTERVENANT_CATEGORY_DETAILS[cat] || '')),
      el('span', { class:'category-arrow', 'aria-hidden':'true' }, '↗')));
  }
}
$('#close-modal').addEventListener('click', () => { afterLogin = null; modal.close(); });
modal.addEventListener('cancel', () => { afterLogin = null; });
$('#account-button').addEventListener('click', () => {
  if (me?.verified && me.termsAccepted !== false) location.assign('/espace.html');
  else if (me) dashboard(); else auth(false);
});
$('#verify-button').addEventListener('click', () => me?.verified ? termsPrompt() : verificationPrompt());
$('#payment-account-button').addEventListener('click', async () => {
  try {
    const state = await api('/payment-account');
    openModal('Compte de paiement',
      el('p', {}, !state.enabled ? 'Les paiements ne sont pas encore configurés.' : state.ready ? 'Votre compte de paiement est prêt.' : 'Complétez votre inscription auprès de Stripe pour recevoir les paiements.'),
      ...(state.enabled ? [btn(state.ready ? 'Mettre à jour mon inscription' : 'Configurer mon compte', async () => {
        try { const result = await api('/payment-account', 'POST', {}); location.assign(result.url); }
        catch (error) { message(error); }
      })] : []));
  } catch (error) { $('#dashboard-status').textContent = error.message; }
});
$('#notifications-button').addEventListener('click', async () => {
  try {
    const data = await api('/notifications');
    openModal('Notifications', ...(data.items.length ? data.items.map(item => el('p', {}, item.body)) : [el('p', {}, 'Aucune notification.')]));
    await api('/notifications/read', 'POST', {});
    $('#notifications-button').textContent = 'Notifications';
  } catch (error) { message(error); }
});
async function updateNotifications() {
  if (!me?.verified || me.termsAccepted === false) return;
  try {
    const data = await api('/notifications');
    $('#notifications-button').textContent = data.unread ? 'Notifications (' + data.unread + ')' : 'Notifications';
  } catch { /* La prochaine actualisation réessaiera. */ }
}
for (const id of ['#post-button', '#hero-post']) $(id).addEventListener('click', () => needLogin(() => postJob()));
$('#filters').addEventListener('submit', (event) => { event.preventDefault(); loadJobs(); });
$('#hero-search').addEventListener('submit', (event) => {
  event.preventDefault(); setProviderSearch($('#hero-category').value, $('#hero-city').value.trim());
});
$('#provider-search').addEventListener('submit', (event) => {
  event.preventDefault(); setProviderSearch($('#provider-category').value, $('#provider-city').value.trim());
});
$('#clear-provider-search').addEventListener('click', () => {
  $('#provider-query').value='';$('#provider-rating').value='0';$('#provider-sort').value='relevance';setProviderSearch('', '');
});
$('#show-map').addEventListener('click',()=>{
  mapOpen=!mapOpen;$('#provider-map').hidden=!mapOpen;
  $('#show-map').setAttribute('aria-expanded',String(mapOpen));
  $('#show-map').textContent=mapOpen?'Masquer la carte':'Afficher la carte';
  if(mapOpen)renderCityMap($('#provider-map'),providerItems);
});
$('#show-favorites').addEventListener('click',()=>needLogin(async()=>{
  providerFilters={category:'',city:'',q:'',rating:'0',sort:'relevance',favorites:true};
  for(const id of ['#provider-category','#provider-city','#provider-query'])$(id).value='';
  $('#provider-rating').value='0';$('#provider-sort').value='relevance';
  $('#show-favorites').setAttribute('aria-pressed','true');await loadProviders();
}));
$('#more-providers').addEventListener('click', () => loadProviders(true));
function restoreProviderSearch() {
  const params = new URLSearchParams(location.search);
  setProviderSearch(params.get('metier') || '', (params.get('ville') || '').slice(0, 80), false);
  const id = params.get('prestataire');
  if (id && /^[a-f0-9-]{36}$/.test(id)) showProvider(id);
}
window.addEventListener('popstate', restoreProviderSearch);
$('#profile-button').addEventListener('click', editProfile);
$('#logout').addEventListener('click', async () => {
  try { await api('/logout', 'POST', {}); me = null; updateAccount(); window.scrollTo({ top:0, behavior:'smooth' }); }
  catch (error) { $('#dashboard-status').textContent = error.message; }
});
$('#menu-toggle').addEventListener('click', () => {
  const open = $('#menu-toggle').getAttribute('aria-expanded') !== 'true';
  $('#menu-toggle').setAttribute('aria-expanded', String(open)); $('#navigation').classList.toggle('open', open);
});
$('#navigation').addEventListener('click', (event) => {
  if (event.target.closest('a,button')) {
    $('#menu-toggle').setAttribute('aria-expanded', 'false'); $('#navigation').classList.remove('open');
  }
});
(async () => {
  try {
    const [cats, current, legal, options] = await Promise.all([api('/categories'), api('/me'), api('/legal'), api('/settings')]);
    categories = cats; me = current.member; legalConfigured = legal.configured; settings = options;
    renderCategories(); updateAccount(); restoreProviderSearch(); await Promise.all([loadJobs(), updateNotifications()]);
    if (new URLSearchParams(location.search).has('paiement') && me?.verified) await dashboard();
    const params=new URLSearchParams(location.search), intent=params.get('action'), id=params.get('id');
    const space=params.get('space');
    if (intent !== 'signin' && ['client','provider'].includes(space)) {
      $('#workspace-return').hidden=false;
      $('#workspace-return-link').href='/espace.html#' + space + '/home';
    }
    const validId=typeof id === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(id);
    if (intent === 'signin') {
      const destination='/espace.html' + (['client','provider'].includes(space) ? '#' + space + '/home' : '');
      if (me?.verified && me.termsAccepted !== false) location.replace(destination);
      else if (me) dashboard();
      else { afterLogin=() => location.assign(destination); auth(false); }
    }
    else if (intent === 'publish') needLogin(() => postJob());
    else if (intent === 'job' && validId) needLogin(() => showJob(id));
    else if (intent === 'offer' && validId) needLogin(() => thread(id));
    else if (intent === 'quote' && validId) needLogin(() => showQuote(id));
    else if (intent === 'compare' && validId) needLogin(() => compareQuotes(id));
    else if (intent === 'profile') needLogin(editProfile);
    else if (intent === 'notifications') needLogin(() => $('#notifications-button').click());
    else if (intent === 'payment') needLogin(() => $('#payment-account-button').click());
    else if (intent === 'logout') needLogin(() => { if (confirm('Se déconnecter de votre compte ?')) $('#logout').click(); });
    else if (intent === 'activity') needLogin(async () => {
      await dashboard(); const tab=params.get('tab'); if (['jobs','incoming','offers'].includes(tab)) selectMemberTab(tab);
    });
  } catch (error) { $('#list-status').textContent = error.message; }
})();
setInterval(() => { if (!document.hidden) updateNotifications(); }, 60000);
