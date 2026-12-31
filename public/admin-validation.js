import { api } from './api-client.js';

const gate = document.querySelector('#admin-gate');
const gateTitle = document.querySelector('#admin-gate-title');
const gateCopy = document.querySelector('#admin-gate-copy');
const gateStatus = document.querySelector('#admin-gate-status');
const gateForm = document.querySelector('#admin-login-form');
const switchButton = document.querySelector('#admin-switch');
const passwordField = document.querySelector('#admin-password-label');
const workspace = document.querySelector('#admin-workspace');
const identity = document.querySelector('#admin-identity');
const status = document.querySelector('#admin-status');
const list = document.querySelector('#pending-professionals');
const loginButton = document.querySelector('#admin-login');

function showGate(mode, message = '') {
  generation++; list.replaceChildren();
  workspace.hidden = true;
  gate.hidden = false;
  gateStatus.className = mode === 'denied' ? 'error' : '';
  gateStatus.textContent = message;
  passwordField.hidden = mode === 'denied';
  gateForm.querySelector('input[name="email"]').required = mode !== 'denied';
  gateForm.querySelector('input[name="password"]').required = mode !== 'denied';
  loginButton.hidden = mode === 'denied';
  switchButton.hidden = mode !== 'denied';
  gateTitle.textContent = mode === 'denied' ? 'Accès non autorisé' : 'Connexion administrateur';
  gateCopy.textContent = mode === 'denied'
    ? 'Cette adresse est connectée, mais aucun droit administrateur ne lui est attribué.'
    : 'Connectez-vous avec un compte vérifié auquel un administrateur a accordé l’accès.';
}

function showStatus(message, type = '') {
  status.className = type;
  status.textContent = message;
}

function field(label, value) {
  const term = document.createElement('dt'); term.textContent = label;
  const detail = document.createElement('dd'); detail.textContent = value || '—';
  return [term, detail];
}

function makeCard(item) {
  const card = document.createElement('article'); card.className = 'pending-professional';
  const title = document.createElement('h2'); title.textContent = item.business_name || item.name || 'Entreprise sans nom';
  const details = document.createElement('dl');
  const values = [
    ['Représentant', item.name], ['E-mail de connexion', item.email], ['Ville d’activité', item.city],
    ['SIRET', item.siret], ['Adresse professionnelle', item.business_address],
    ['Métiers', Array.isArray(item.trades) ? item.trades.join(', ') : ''],
    ['Dossier reçu', new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium' }).format(new Date(item.created_at))],
  ];
  for (const [label, value] of values) details.append(...field(label, value));

  const actions = document.createElement('div'); actions.className = 'pending-actions';
  const reasonLabel = document.createElement('label'); reasonLabel.textContent = 'Motif, obligatoire en cas de refus';
  const reason = document.createElement('textarea'); reason.maxLength = 500; reason.placeholder = 'Expliquez les éléments à corriger.';
  reasonLabel.append(reason);
  const approve = document.createElement('button'); approve.type = 'button'; approve.className = 'button'; approve.textContent = 'Approuver';
  const reject = document.createElement('button'); reject.type = 'button'; reject.className = 'button secondary'; reject.textContent = 'Refuser';
  if (!item.trades?.length) {
    approve.disabled = true; approve.dataset.blocked = 'yes';
    card.append(node('p','Ce dossier doit comporter au moins un métier avant validation.'));
  }
  approve.addEventListener('click', () => decide(item.id, 'approved', '', approve, reject));
  reject.addEventListener('click', () => decide(item.id, 'rejected', reason.value.trim(), approve, reject));
  actions.append(reasonLabel, approve, reject);
  card.append(title, details, actions);
  return card;
}

const sections = { stats:'Vue générale', pending:'Dossiers pro', members:'Membres', jobs:'Demandes', reports:'Signalements', reviews:'Avis', tickets:'Assistance', audit:'Journal' };
const actions = { suspend:'Suspendre', resume:'Réactiver', 'hide-job':'Masquer la demande', 'show-job':'Restaurer la demande', resolve:'Résoudre', 'reopen-report':'Rouvrir le signalement', 'close-ticket':'Clôturer', 'reopen-ticket':'Rouvrir le ticket', 'hide-review':'Masquer l’avis', 'show-review':'Restaurer l’avis', 'approve-provider':'Approuver', 'reject-provider':'Refuser' };
const labels = { open:'En cours', closed:'Traité', hidden:'Masquée', cancelled:'Annulée', suspended:'Suspendus', unverified:'E-mail non confirmé', professionnel:'Professionnel', particulier:'Particulier', approved:'Approuvé', rejected:'Refusé', pending:'En attente', aide:'Assistance', signalement:'Signalement', donnees:'Données personnelles' };
const filters = {members:['particulier','professionnel','suspended','unverified'],jobs:['open','hidden','cancelled'],reports:['open','closed'],tickets:['open','closed']};
const tabs = document.querySelector('#console-tabs');
const controls = document.querySelector('#console-tools');
const pager = document.querySelector('#console-pages');
const dialog = document.querySelector('#console-dialog');
const date = value => new Date(value).toLocaleString('fr-FR',{dateStyle:'short',timeStyle:'short'});
let section = 'stats', offset = 0, filter = '', term = '', generation = 0, period = 7;

function node(tag, value = '', css = '') {
  const item = document.createElement(tag);
  item.textContent = value;
  item.className = css;
  return item;
}
function button(label, fn, css = 'button secondary small') {
  const b = node('button',label,css);
  b.type = 'button';
  b.addEventListener('click',fn);
  return b;
}
function openSection(key, search = '') {
  section = key;
  term = search;
  filter = ['tickets','reports'].includes(key) ? 'open' : '';
  offset = 0;
  for (const tab of tabs.children) tab.setAttribute('aria-pressed',String(tab.dataset.key === key));
  controls.replaceChildren();
  if (!['stats','pending'].includes(key)) {
    const input = node('input');
    input.type = 'search';
    input.value = term;
    input.maxLength = 100;
    input.placeholder = ({members:'Nom, ville, entreprise ou e-mail', jobs:'Titre, métier ou ville', reports:'Motif ou référence', tickets:'E-mail, référence ou texte', reviews:'Commentaire ou référence', audit:'Action, motif ou identifiant'})[key];
    input.setAttribute('aria-label',input.placeholder);
    const select = node('select');
    select.setAttribute('aria-label','Filtrer les résultats');
    select.add(new Option('Tous',''));
    for (const option of filters[key] || []) select.add(new Option(labels[option],option));
    select.value = filter;
    select.hidden = !filters[key];
    const searchButton = node('button','Rechercher','button small');
    searchButton.type = 'submit';
    controls.onsubmit = e => {
      e.preventDefault();
      term = input.value.trim(); filter = select.value; offset = 0;
      loadQueue();
    };
    select.onchange = () => controls.requestSubmit();
    controls.append(input,select,searchButton,button('Effacer',()=>openSection(key)));
  }
  loadQueue();
}
for (const [key,label] of Object.entries(sections)) {
  const tab = button(label,()=>openSection(key),'console-tab');
  tab.dataset.key = key;
  tabs.append(tab);
}

function overview(data) {
  const grid = node('div','','console-metrics');
  for (const [key,title,dest] of [
    ['pending','Dossiers à examiner','pending'],['reports','Signalements ouverts','reports'],
    ['tickets','Tickets ouverts','tickets'],['jobs','Demandes ouvertes','jobs'],
    ['members','Comptes','members'],['verified','E-mails confirmés'],['approved','Pros actifs'],['suspended','Comptes suspendus']
  ]) {
    const box = dest ? button('',()=>openSection(dest),'metric') : node('div','','metric');
    box.append(node('span',title),node('strong',data[key]));
    grid.append(box);
  }
  const panel = node('section','','pending-professional');
  const top = node('div','','console-actions');
  top.append(node('h2','Activité'));
  const select = node('select');
  select.setAttribute('aria-label','Période');
  for (const n of [7,30]) select.add(new Option(n+' derniers jours',String(n)));
  select.value = String(period);
  top.append(select);
  const graph = node('div');
  function draw() {
    graph.replaceChildren();
    const days = data.days.slice(-period);
    for (const [key,title] of Object.entries({views:'Vues de l’accueil',searches:'Recherches',profiles:'Profils consultés',members:'Inscriptions',jobs:'Demandes créées',offers:'Devis envoyés'})) {
      const row = node('div','','console-series');
      const values = days.map(d=>Number(d[key]));
      const peak = Math.max(1,...values);
      row.append(node('span',title),node('strong',values.reduce((a,b)=>a+b,0)));
      const bars = node('div','','console-bars');
      days.forEach((day,i)=>{
        const bar = node('span');
        bar.title = day.day+' · '+values[i];
        bar.style.height = Math.max(2,32*values[i]/peak)+'px';
        if (!values[i]) bar.style.opacity = '.15';
        bars.append(bar);
      });
      row.append(bars); graph.append(row);
    }
  }
  select.onchange = () => { period = Number(select.value); draw(); };
  draw();
  panel.append(top,graph,node('p','Jours UTC, aujourd’hui inclus. Les vues sont comptées depuis la V3.2 et peuvent inclure plusieurs visites de la même personne.','fine'));
  list.append(grid,panel);
}

function ask(id, action, title) {
  const form = dialog.querySelector('form');
  const reason = form.querySelector('textarea');
  const submit = form.querySelector('[type=submit]');
  const notice = form.querySelector('[role=status]');
  notice.textContent = ''; reason.value = ''; submit.disabled = false;
  form.querySelector('h2').textContent = actions[action];
  form.querySelector('p').textContent = title;
  form.querySelector('small').textContent = action.endsWith('-job') ? 'Le motif sera transmis à l’auteur et consigné au journal.' : 'Le motif sera consigné dans le journal interne.';
  dialog.oncancel = e => { if (submit.disabled) e.preventDefault(); };
  const cancel = form.querySelector('[type=button]');
  cancel.disabled = false;
  form.onsubmit = async e => {
    e.preventDefault();
    if (submit.disabled) return;
    if (reason.value.trim().length < 10) { notice.textContent = 'Précisez le motif en 10 caractères minimum.'; return; }
    submit.disabled = cancel.disabled = true;
    try {
      await api('/admin/console/action','POST',{id,action,reason:reason.value.trim()});
      dialog.close();
      await loadQueue('Action enregistrée.');
    } catch (error) { notice.textContent = error.message; }
    finally { submit.disabled = cancel.disabled = false; }
  };
  dialog.showModal();
}
dialog.querySelector('[type=button]').onclick = () => dialog.close();

function record(x) {
  const card = node('article','','pending-professional');
  const heading = node('h2');
  const info = node('dl');
  const buttons = node('div','','console-actions');
  const detail = (name,value) => info.append(...field(name,value));
  const command = (action,id=x.id) => buttons.append(button(actions[action],()=>ask(id,action,heading.textContent+' · '+id)));
  const state = labels[x.status] || x.status;
  if (section === 'members') {
    heading.textContent = x.business_name || x.name || x.email;
    detail('Contact',x.email); detail('Ville',x.city);
    detail('Compte',[labels[x.kind],x.admin?'Administrateur':'',x.suspended_at?'Suspendu':x.verified_at?'Confirmé':'Non confirmé'].filter(Boolean).join(' · '));
    if (x.kind==='professionnel') detail('Dossier',labels[x.professional_status]);
    if (!x.admin) command(x.suspended_at?'resume':'suspend');
  } else if (section === 'jobs') {
    heading.textContent = x.title;
    detail('État',state+' · '+(x.recipient_id?'Privée':'Publique'));
    detail('Auteur',x.actor); detail('Intervention',x.category+' · '+x.city); detail('Description',x.description);
    if (['open','hidden'].includes(x.status)) command(x.status==='open'?'hide-job':'show-job');
  } else if (section === 'reports') {
    heading.textContent = x.jobs?.title || 'Demande signalée';
    detail('Motif',x.reason); detail('Description',x.jobs?.description);
    detail('Signalement',x.resolved_at?'Résolu le '+date(x.resolved_at):'Ouvert');
    detail('Demande',labels[x.jobs?.status] || x.jobs?.status);
    if (['open','hidden'].includes(x.jobs?.status)) command(x.jobs.status==='open'?'hide-job':'show-job',x.job_id);
    command(x.resolved_at?'reopen-report':'resolve');
  } else if (section === 'reviews') {
    heading.textContent = x.rating+' / 5 · '+(x.hidden?'Avis masqué':'Avis publié');
    detail('Commentaire',x.comment);
    command(x.hidden?'show-review':'hide-review',x.public_id);
  } else if (section === 'tickets') {
    heading.textContent = (labels[x.category] || x.category)+' · '+state;
    detail('Contact',x.email); detail('Message',x.body); detail('Référence fournie',x.reference);
    const reply = node('a','Répondre par e-mail','button secondary small');
    reply.href = 'mailto:'+encodeURIComponent(x.email).replace('%40','@')+'?subject='+encodeURIComponent('Mon intervenant – demande '+x.id);
    buttons.append(reply);
    if (x.category==='signalement' && /^[a-f0-9-]{36}$/i.test(x.reference)) buttons.append(button('Voir l’avis',()=>openSection('reviews',x.reference)));
    command(x.status==='open'?'close-ticket':'reopen-ticket');
  } else {
    heading.textContent = actions[x.action] || x.action;
    detail('Administrateur',x.actor || x.admin_id); detail('Cible',x.target_id); detail('Motif',x.reason);
  }
  detail('Date',date(x.created_at)); detail('Identifiant',x.id || x.public_id);
  card.append(heading,info,buttons);
  return card;
}

async function loadQueue(success = '') {
  const current = ++generation;
  list.replaceChildren(); pager.replaceChildren();
  showStatus('Chargement…');
  try {
    const path = section === 'pending' ? '/admin/providers/pending?offset='+offset : '/admin/console/'+section+'?'+new URLSearchParams({offset,filter,q:term});
    const result = await api(path);
    if (current !== generation) return;
    if (section === 'stats') {
      overview(result);
      showStatus(success || 'Situation actuelle');
      return;
    }
    const total = result.total ?? result.items.length;
    if (!result.items.length && offset) { offset = Math.max(0,offset-20); return loadQueue(success); }
    list.append(...result.items.map(section==='pending'?makeCard:record));
    if (!total) list.append(node('p',section==='pending'?'Aucun dossier professionnel en attente.':'Aucun résultat pour cette sélection.','pending-empty'));
    showStatus([success,total+' résultat'+(total===1?'':'s')].filter(Boolean).join(' '));
    if (offset) pager.append(button('Précédent',()=>{offset-=20;loadQueue();}));
    if (offset+result.items.length<total) pager.append(button('Suivant',()=>{offset+=20;loadQueue();}));
  } catch (error) {
    if (current !== generation) return;
    if ([401,403].includes(error.status)) showGate(error.status===401?'login':'denied',error.message);
    else showStatus(error.message,'error');
  }
}

async function decide(id, decision, reason, approve, reject) {
  if (decision === 'rejected' && reason.length < 10) {
    showStatus('Le motif de refus doit contenir au moins 10 caractères.', 'error');
    return;
  }
  if (decision === 'rejected' && !window.confirm('Refuser ce dossier et transmettre le motif au professionnel ?')) return;
  if (decision === 'approved' && !window.confirm('Confirmer la validation de ce professionnel ?')) return;
  approve.disabled = true; reject.disabled = true;
  try {
    await api(`/admin/providers/${id}/decision`, 'POST', { decision, reason });
    await loadQueue(decision === 'approved' ? 'Le professionnel a été validé.' : 'Le dossier a été refusé.');
  } catch (error) {
    showStatus(error.message || 'La décision n’a pas pu être enregistrée.', 'error');
    reject.disabled = false; approve.disabled = approve.dataset.blocked === 'yes';
  }
}

gateForm.addEventListener('submit', async event => {
  event.preventDefault();
  if (!gateForm.reportValidity()) return;
  loginButton.disabled = true; gateStatus.className = ''; gateStatus.textContent = '';
  const data = new FormData(gateForm);
  try {
    await api('/login', 'POST', { email: data.get('email'), password: data.get('password') });
    await initialize();
  } catch (error) {
    gateStatus.className = 'error'; gateStatus.textContent = error.message || 'Connexion impossible.';
  } finally { loginButton.disabled = false; gateForm.querySelector('input[name="password"]').value = ''; }
});

document.querySelector('#admin-refresh').addEventListener('click', () => loadQueue());
switchButton.addEventListener('click', async () => {
  await api('/logout', 'POST');
  showGate('login');
});
document.querySelector('#admin-logout').addEventListener('click', async () => {
  await api('/logout', 'POST');
  showGate('login');
});

async function initialize() {
  try {
    const access = await api('/admin/session');
    if (!access.authenticated) { showGate('login'); return; }
    if (!access.admin) { showGate('denied'); return; }
    gate.hidden = true; workspace.hidden = false;
    identity.textContent = 'Administration · Accès vérifié';
    openSection('stats');
  } catch (error) {
    if (/administrateur|autorisé/i.test(error.message)) showGate('denied', error.message);
    else showGate('login', error.message || 'Connectez-vous pour continuer.');
  }
}

initialize();
