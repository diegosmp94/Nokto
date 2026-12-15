'use strict';

const $ = (selector) => document.querySelector(selector);
const modal = $('#modal');
const content = $('#modal-content');
const status = $('#modal-status');
let me = null;
let categories = [];
let afterLogin = null;
let providerOffset = 0;
let providerRequest = 0;
let providerFilters = { category:'', city:'' };
const icons = {
  'Plomberie': 'M4 13h8v-3a4 4 0 0 1 4-4h3v4h-3v7H4z M17 18c-2 3-2 4 0 5 2-1 2-2 0-5z',
  'Électricité': 'M13 2 5 14h6l-1 8 9-13h-6z',
  'Menuiserie': 'M3 19 18 4l3 3L6 22z M7 15l3 3 M11 11l3 3 M15 7l3 3',
  'Peinture': 'M3 4h13v6H3z M16 6h4v7h-8v3 M10 16h4v6h-4z',
  'Maçonnerie': 'M3 5h18v15H3z M3 10h18 M3 15h18 M9 5v5 M15 10v5 M9 15v5',
  'Rénovation': 'M3 11 12 3l9 8 M6 10v11h12V10 M10 21v-7h4v7',
  'Ménage': 'M5 10h8l2 11H3z M7 10V7h5V4h5v3h-5 M18 3l1 3 3 1-3 1-1 3-1-3-3-1 3-1z',
  'Jardinage': 'M12 22V11 M12 14C3 14 2 7 3 4c7 0 10 4 9 10z M12 11c0-7 5-9 10-9 0 6-3 10-10 10',
  'Déménagement': 'M2 7h12v11H2z M14 11h5l3 4v3h-8z M5 18a2 2 0 1 0 4 0 2 2 0 1 0-4 0 M16 18a2 2 0 1 0 4 0 2 2 0 1 0-4 0',
  'Informatique': 'M3 4h18v13H3z M8 21h8 M12 17v4',
  'Climatisation et chauffage': 'M12 2v20 M3 7l18 10 M3 17 21 7 M9 4l3 3 3-3 M9 20l3-3 3 3',
  'Carrelage': 'M3 3h8v8H3z M13 3h8v8h-8z M3 13h8v8H3z M13 13h8v8h-8z',
  'Montage de meubles': 'M3 8h18v4H3z M6 12v9 M18 12v9 M5 8V4h14v4',
  'Services à la personne': 'M12 21 3 12c-4-7 4-11 9-5 5-6 13-2 9 5z',
  'Autres services': 'M4 12h1 M11 12h2 M19 12h1'
};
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
function message(error) { status.textContent = error.message || 'Une erreur est survenue.'; }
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
  if (!modal.open) modal.showModal();
}
function field(label, name, options = {}) {
  const { tag = 'input', ...attrs } = options;
  return el('label', { class:'field' }, el('span', {}, label), el(tag, { name, ...attrs }));
}
function selectField(label, name, values, placeholder = '') {
  const select = el('select', { name, required:true });
  if (placeholder) select.append(el('option', { value:'' }, placeholder));
  for (const v of values) select.append(el('option', { value:v }, v));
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
  return { ...data, trades: new FormData(form).getAll('trades') };
}
function updateAccount() {
  $('#account-button').textContent = me ? 'Mon espace' : 'Se connecter';
  $('#dashboard').hidden = !me;
}
function needLogin(action) {
  if (me) { action(); return; }
  afterLogin = action;
  auth(false);
}
function auth(register) {
  const fields = register ? [
    field('Nom affiché', 'name', { required:true, minlength:2, maxlength:60, autocomplete:'nickname' }),
    field('Ville', 'city', { required:true, minlength:2, maxlength:80, autocomplete:'address-level2' })
  ] : [];
  fields.push(field('Adresse e-mail', 'email', { type:'email', required:true, autocomplete:'email', maxlength:254 }));
  fields.push(field('Mot de passe', 'password', { type:'password', required:true, minlength:12, maxlength:128, autocomplete:register ? 'new-password' : 'current-password' }));
  if (register) fields.push(tradeField());
  const form = formWith(fields, register ? 'Créer mon compte' : 'Se connecter', async (data, node) => {
    const result = await api(register ? '/register' : '/login', 'POST', register ? profileData(data, node) : data);
    me = result.member; updateAccount();
    const next = afterLogin; afterLogin = null;
    modal.close();
    if (next) next(); else await dashboard();
  });
  openModal(register ? 'Créer un compte' : 'Se connecter', form,
    el('p', { class:'switch' }, register ? 'Déjà membre ? ' : 'Nouveau sur NOKTO ? ',
      btn(register ? 'Se connecter' : 'Créer un compte', () => auth(!register), true)),
    el('p', { class:'fine' }, 'Votre adresse e-mail reste privée. Consultez la ', el('a', { href:'/confidentialite.html' }, 'politique de confidentialité'), '.'));
}
function postJob(category = '', provider = null) {
  const select = selectField('Métier', 'category', categories, 'Choisissez un métier');
  if (category) select.querySelector('select').value = category;
  const form = formWith([
    select, field('Ville de l’intervention', 'city', { required:true, maxlength:80, value:me.city }),
    field('Titre de la demande', 'title', { required:true, minlength:5, maxlength:100, placeholder:'Ex. remplacer un robinet' }),
    field('Description', 'description', { tag:'textarea', required:true, minlength:20, maxlength:2000, rows:5, placeholder:'Décrivez le besoin et les délais souhaités.' }),
    el('p', { class:'fine' }, provider ? 'Demande privée destinée à ' + provider.name + '.' : 'Le titre, la ville et la description seront publics. N’ajoutez pas d’adresse précise ni de coordonnées.')
  ], 'Publier la demande', async (data) => {
    await api('/jobs', 'POST', { ...data, recipientId:provider?.id });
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
    el('p', {}, p.trades.join(' · ')),
    el('p', { class:'fine' }, p.reviews ? '★ ' + Number(p.rating).toFixed(1) + '/5 · ' + p.reviews + ' avis' : 'Aucun avis pour le moment'),
    btn('Voir le profil', () => showProvider(p.id)));
}
async function showProvider(providerId) {
  openModal('Profil du prestataire', el('p', {}, 'Chargement…'));
  try {
    const p = await api('/providers/' + encodeURIComponent(providerId));
    const nodes = [
      el('div', { class:'provider-avatar' }, p.name.slice(0, 1).toUpperCase()),
      el('p', { class:'location' }, '⌖ ' + p.city),
      el('p', {}, p.trades.join(' · ')),
      el('p', { class:'fine' }, p.reviews ? '★ ' + Number(p.rating).toFixed(1) + '/5 · ' + p.reviews + ' avis' : 'Aucun avis pour le moment')
    ];
    if (me?.id !== p.id) nodes.push(btn('Envoyer une demande privée', () => needLogin(() => postJob(p.trades[0], p))));
    else nodes.push(btn('Modifier mon profil', editProfile, true));
    nodes.push(el('p', { class:'fine' }, el('a', { href:'/?prestataire=' + encodeURIComponent(p.id) + '#prestataires' }, 'Lien du profil')));
    openModal(p.name, ...nodes);
  } catch (error) { message(error); }
}
function setProviderSearch(category, city, push = true) {
  const validCategory = categories.includes(category) ? category : '';
  providerFilters = { category:validCategory, city:city || '' };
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
  if (!append) { providerOffset = 0; list.replaceChildren(); }
  info.textContent = 'Recherche des prestataires…';
  more.disabled = true;
  try {
    const params = new URLSearchParams({ offset:String(providerOffset) });
    const { category, city } = providerFilters;
    if (category) params.set('category', category);
    if (city) params.set('city', city);
    const result = await api('/providers?' + params);
    if (request !== providerRequest) return;
    list.append(...result.items.map(providerCard));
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
    if (job.status === 'open' && !job.own) {
      nodes.push(btn('Proposer mes services', () => needLogin(() => offerForm(job))));
      if (me) nodes.push(btn('Signaler cette demande', () => reportForm(job), true));
    } else if (job.own) nodes.push(btn('Voir mon espace', () => { modal.close(); dashboard(); }, true));
    openModal('Détail de la demande', ...nodes);
  } catch (error) { message(error); }
}
function offerForm(job) {
  openModal('Répondre à la demande', el('p', {}, job.title), formWith([
    field('Prix proposé en euros', 'price', { type:'number', min:0, max:10000000, step:1, required:true }),
    field('Votre proposition', 'message', { tag:'textarea', required:true, minlength:10, maxlength:1500, rows:4 })
  ], 'Envoyer ma proposition', async (data) => {
    await api('/jobs/' + job.id + '/offers', 'POST', data);
    modal.close(); await dashboard();
  }));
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
  if (job.status === 'open') actions.append(btn('Annuler', () => {
    if (confirm('Annuler cette demande ?')) perform('/jobs/' + job.id + '/cancel');
  }, true));
  if (job.status === 'assigned') actions.append(btn('Marquer terminée', () => {
    if (confirm('Confirmer que la prestation est terminée ?')) perform('/jobs/' + job.id + '/complete');
  }));
  if (job.status === 'completed') actions.append(btn('Évaluer', () => reviewForm(job), true));
  return el('article', { class:'job-card' }, el('span', { class:'tag' }, labels[job.status]),
    el('h3', {}, job.title), el('p', {}, job.category + ' · ' + job.city), actions);
}
function offerCard(o) {
  const actions = el('div', { class:'actions' }, btn('Échanger', () => thread(o.id), true));
  if (o.mine && o.status === 'open') actions.append(btn('Choisir cette proposition', () => {
    if (confirm('Attribuer la demande à ce prestataire ?')) perform('/jobs/' + o.job_id + '/select', { offerId:o.id });
  }));
  return el('article', { class:'job-card' },
    el('span', { class:'tag' }, labels[o.status] + (o.selected_offer === o.id ? ' · Proposition choisie' : '')),
    el('h3', {}, o.title), el('p', {}, (o.mine ? 'Prestataire : ' + o.provider_name : 'Demandeur : ' + o.author_name)),
    el('strong', { class:'price' }, o.price.toLocaleString('fr-FR') + ' €'), el('p', { class:'preserve' }, o.message), actions);
}
async function dashboard(scroll = true) {
  if (!me) return;
  try {
    const data = await api('/dashboard');
    $('#dashboard-status').textContent = '';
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
    field('Ville', 'city', { required:true, minlength:2, maxlength:80, value:me.city }), tradeField(me.trades)
  ], 'Enregistrer', async (data, node) => {
    const result = await api('/profile', 'PATCH', profileData(data, node));
    me = result.member; modal.close(); await loadProviders();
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
    } }, el('span', { class:'category-icon' }, icon(cat)), el('span', {}, cat), el('span', { class:'category-arrow', 'aria-hidden':'true' }, '↗')));
  }
}
$('#close-modal').addEventListener('click', () => { afterLogin = null; modal.close(); });
modal.addEventListener('cancel', () => { afterLogin = null; });
$('#account-button').addEventListener('click', () => me ? dashboard() : auth(false));
for (const id of ['#post-button', '#hero-post']) $(id).addEventListener('click', () => needLogin(() => postJob()));
$('#filters').addEventListener('submit', (event) => { event.preventDefault(); loadJobs(); });
$('#hero-search').addEventListener('submit', (event) => {
  event.preventDefault(); setProviderSearch($('#hero-category').value, $('#hero-city').value.trim());
});
$('#provider-search').addEventListener('submit', (event) => {
  event.preventDefault(); setProviderSearch($('#provider-category').value, $('#provider-city').value.trim());
});
$('#clear-provider-search').addEventListener('click', () => setProviderSearch('', ''));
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
    const [cats, current] = await Promise.all([api('/categories'), api('/me')]);
    categories = cats; me = current.member; renderCategories(); updateAccount(); restoreProviderSearch(); await loadJobs();
  } catch (error) { $('#list-status').textContent = error.message; }
})();
