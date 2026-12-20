'use strict';
const $ = s => document.querySelector(s);
const demo = document.documentElement.dataset.mode === 'demo';
const sections = {
  overview:{ label:'Vue générale', group:'Pilotage', icon:'overview', description:'Activité, demandes et points à traiter.' },
  performance:{ label:'Performance', group:'Pilotage', icon:'history', description:'Santé technique et résultats de la place de marché.' },
  market:{ label:'Activité et finances', group:'Pilotage', icon:'card', description:'Volumes, conversion, réservations et suivi des envois.' },
  disputes:{ label:'Litiges', group:'Gestion', icon:'flag', description:'Examinez les litiges et les remboursements.' },
  pricing:{ label:'Analyse des prix', group:'Pilotage', icon:'card', description:'Répartition des prix observés par métier sur 90 jours.' },
  providers:{ label:'Prestataires', group:'Pilotage', icon:'shield', description:'Vérifiez les profils professionnels avant leur publication.', filters:['pending','approved','rejected'] },
  members:{ label:'Membres', group:'Pilotage', icon:'users', description:'Consultez les comptes et gérez les accès.' },
  jobs:{ label:'Demandes', group:'Activité', icon:'briefcase', description:'Suivez et modérez les demandes publiques.', filters:['open','assigned','completed','cancelled','hidden'] },
  reports:{ label:'Signalements', group:'Activité', icon:'flag', description:'Examinez les signalements transmis par les membres.' },
  catalog:{ label:'Métiers', group:'Gestion', icon:'briefcase', description:'Gérez les métiers proposés dans l’annuaire.' },
  conversions:{ label:'Conversions', group:'Pilotage', icon:'history', description:'Suivez les étapes observées de la place de marché.' },
  review_queue:{ label:'Avis signalés', group:'Activité', icon:'flag', description:'Examinez les avis signalés par les prestataires.' },
  reviews:{ label:'Avis', group:'Activité', icon:'star', description:'Consultez et modérez les avis publiés.' },
  tickets:{ label:'Assistance', group:'Gestion', icon:'chat', description:'Traitez les demandes d’aide et de confidentialité.', filters:['open','closed'] },
  payments:{ label:'Paiements', group:'Gestion', icon:'card', description:'Consultez les montants et les commissions enregistrés.' },
  audit:{ label:'Journal d’activité', group:'Gestion', icon:'history', description:'Retrouvez les décisions prises dans la console.' }
};
const icons = {
  overview:'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  shield:'M12 2l8 3v6c0 5-4 9-8 11-4-2-8-6-8-11V5z M8 12l3 3 5-6',
  users:'M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2 M10 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8 M20 21v-2a4 4 0 0 0-3-4 M16 3a4 4 0 0 1 0 8',
  briefcase:'M3 7h18v14H3z M8 7V3h8v4 M3 13h18 M10 13v3h4v-3',
  flag:'M5 22V3 M5 4c5-4 9 4 15 0v11c-6 4-10-4-15 0',
  star:'M12 2l3 6 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1z',
  chat:'M3 4h18v13H9l-5 4v-4H3z M7 9h10 M7 12h7',
  card:'M2 5h20v15H2z M2 10h20 M6 16h4',
  history:'M3 12a9 9 0 1 0 3-7 M3 3v6h6 M12 7v5l4 2'
};
const statusLabels = { pending:'En attente', approved:'Validé', rejected:'Refusé', open:'Ouverte', assigned:'Attribuée',
  completed:'Terminée', cancelled:'Annulée', hidden:'Masquée', closed:'Clôturée', paid:'Payé', review:'À vérifier', active:'Actif',
  particulier:'Particulier', professionnel:'Professionnel' };
const descriptions = {
  'approve-provider':'Valider le prestataire', 'reject-provider':'Refuser le prestataire',
  'suspend-member':'Suspendre le compte', 'restore-member':'Réactiver le compte',
  'hide-job':'Masquer la demande', 'restore-job':'Restaurer la demande',
  'hide-review':'Masquer l’avis', 'restore-review':'Restaurer l’avis',
  'close-review-report':'Clôturer le signalement', 'close-ticket':'Clôturer le ticket', 'resolve-report':'Résoudre le signalement',
  'catalog-add':'Ajouter un métier', 'catalog-enable':'Activer le métier', 'catalog-disable':'Désactiver le métier',
  'retry-notification':'Relancer l’envoi', 'reject-dispute':'Refuser le remboursement', 'refund-dispute':'Autoriser le remboursement'
};
function el(tag, text = '', cls = '') {
  const n = document.createElement(tag); if (text !== '') n.textContent = String(text); if (cls) n.className = cls; return n;
}
function icon(name) {
  const ns = 'http://www.w3.org/2000/svg', svg = document.createElementNS(ns,'svg'), path = document.createElementNS(ns,'path');
  svg.setAttribute('viewBox','0 0 24 24'); svg.setAttribute('aria-hidden','true');
  path.setAttribute('d',icons[name] || icons.overview); svg.append(path); return svg;
}
function button(label, fn, cls = 'outline') {
  const b = el('button',label,cls); b.type = 'button'; b.addEventListener('click',fn); return b;
}
function pill(value) {
  const good = ['approved','paid','completed','closed','active'].includes(value), bad = ['rejected','hidden','suspended','review'].includes(value);
  return el('span',statusLabels[value] || (value === 'suspended' ? 'Suspendu' : value) || '—','pill ' + (good ? 'good' : bad ? 'bad' : 'warn'));
}
const date = value => value ? new Intl.DateTimeFormat('fr-FR',{ dateStyle:'medium', timeStyle:'short' }).format(new Date(value)) : '—';
const money = cents => new Intl.NumberFormat('fr-FR',{ style:'currency',currency:'EUR' }).format(Number(cents || 0)/100);
async function api(path, method = 'GET', body) {
  if (demo && window.MON_INTERVENANT_ADMIN_DEMO) return window.MON_INTERVENANT_ADMIN_DEMO(path,method,body);
  const r = await fetch('/api/admin/' + path,{ method, credentials:'same-origin',
    headers:body === undefined ? {} : { 'Content-Type':'application/json' }, body:body === undefined ? undefined : JSON.stringify(body) });
  const result = await r.json(); if (!r.ok) throw new Error(result.error || 'Erreur de la console.'); return result;
}
async function accountApi(path, body) {
  const r = await fetch('/api/' + path,{ method:'POST', credentials:'same-origin', headers:{ 'Content-Type':'application/json' }, body:JSON.stringify(body) });
  const result = await r.json(); if (!r.ok) throw new Error(result.error || 'Connexion impossible.'); return result;
}
let section = 'overview', gateMode = 'login', pendingAction = null, offset = 0, search = '', filter = '', request = 0, toastTimer;
let performanceMinutes = 15, marketDays = 30;
function toast(message) {
  const t = $('#toast'); t.textContent = message; t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; },3500);
}
function gate(mode) {
  gateMode = mode; $('#workspace').hidden = true; $('#gate').hidden = false;
  $('#email-label').hidden = mode !== 'login'; $('#email').required = mode === 'login';
  $('#password-label').hidden = mode === 'denied' || mode === 'demo';
  $('#password').required = !['denied','demo'].includes(mode);
  $('#gate-title').textContent = mode === 'unlock' ? 'Déverrouiller la console' : mode === 'denied' ? 'Accès réservé' : mode === 'demo' ? 'Console de démonstration' : 'Administration';
  $('#gate-description').textContent = mode === 'unlock' ? 'Confirmez votre mot de passe pour une session de 30 minutes.' :
    mode === 'denied' ? 'Ce compte ne dispose pas des droits administrateur.' :
    mode === 'demo' ? 'Explorez la console avec des données fictives.' : 'Connectez-vous avec un compte administrateur autorisé.';
  $('#gate-submit').textContent = mode === 'denied' ? 'Changer de compte' : mode === 'demo' ? 'Ouvrir la démonstration' : mode === 'unlock' ? 'Déverrouiller' : 'Se connecter';
  $('#password').value = ''; $('#gate-error').textContent = '';
}
async function session() {
  const s = await api('session');
  if (s.elevated) { $('#gate').hidden = true; $('#workspace').hidden = false; renderNav(); navigate(); }
  else gate(demo ? 'demo' : !s.authenticated ? 'login' : s.eligible ? 'unlock' : 'denied');
}
$('#gate-form').addEventListener('submit',async e => {
  e.preventDefault(); const b = $('#gate-submit'); b.disabled = true; $('#gate-error').textContent = '';
  try {
    if (gateMode === 'denied') await accountApi('logout',{});
    else if (gateMode === 'demo') await api('elevate','POST',{});
    else if (gateMode === 'login') await accountApi('login',{ email:$('#email').value, password:$('#password').value });
    else await api('elevate','POST',{ password:$('#password').value });
    await session();
  } catch (e) { $('#gate-error').textContent = e.message; }
  finally { b.disabled = false; $('#password').value = ''; }
});
function renderNav() {
  let group = '';
  const nav = $('#admin-nav'); nav.replaceChildren();
  for (const [key,item] of Object.entries(sections)) {
    if (group !== item.group) { group = item.group; nav.append(el('p',group,'nav-label')); }
    const b = button('',() => { location.hash = key; if (section === key) navigate(); closeNav(); },'nav-item' + (key === section ? ' active' : ''));
    b.append(icon(item.icon),el('span',item.label)); if (key === section) b.setAttribute('aria-current','page'); nav.append(b);
  }
}
function closeNav() { $('#sidebar').classList.remove('open'); $('#nav-toggle').setAttribute('aria-expanded','false'); }
$('#nav-toggle').addEventListener('click',() => {
  const open = $('#sidebar').classList.toggle('open'); $('#nav-toggle').setAttribute('aria-expanded',String(open));
});
document.addEventListener('click',e => { if (!e.target.closest('#sidebar,#nav-toggle')) closeNav(); });
function navigate() {
  const key = location.hash.slice(1);
  section = Object.hasOwn(sections,key) ? key : 'overview'; offset = 0; search = ''; filter = '';
  $('#crumb').textContent = sections[section].label; $('#page-title').textContent = sections[section].label;
  $('#section-label').textContent = sections[section].group; $('#page-description').textContent = sections[section].description;
  renderNav(); load();
}
window.addEventListener('hashchange',() => { if (!$('#workspace').hidden) navigate(); });
function chart(series) {
  const ns = 'http://www.w3.org/2000/svg', svg = document.createElementNS(ns,'svg');
  svg.setAttribute('viewBox','0 0 560 205'); svg.setAttribute('class','chart'); svg.setAttribute('role','img');
  svg.setAttribute('aria-label','Nombre de demandes sur les 14 derniers jours');
  const shape = (tag,attrs,text) => { const n = document.createElementNS(ns,tag); for (const [k,v] of Object.entries(attrs)) n.setAttribute(k,String(v)); if (text != null) n.textContent = text; svg.append(n); return n; };
  const max = Math.max(4,...series.map(x => x.count)), base = 175;
  for (let i=0;i<=4;i++) { const y=base-i*37; shape('line',{ x1:32,y1:y,x2:552,y2:y,class:'gridline' }); shape('text',{ x:2,y:y+4 },String(Math.round(max*i/4))); }
  series.forEach((v,i) => {
    const height = v.count/max*148, x=38+i*36.5;
    const bar=shape('rect',{ x,y:base-height,width:23,height:Math.max(height,1),rx:5,class:'bar' });
    const title=document.createElementNS(ns,'title'); title.textContent=v.day + ' · ' + v.count + ' demande(s)'; bar.append(title);
    if (i%3===0 || i===13) shape('text',{ x:x+11,y:198,'text-anchor':'middle' },v.day.slice(8));
  });
  return svg;
}
function stat(label,value,key,iconName) {
  const b = button('',() => { location.hash = key; },'stat');
  const top = el('div','','stat-top'), ic = el('span','','stat-icon'); ic.append(icon(iconName));
  top.append(ic,el('span','↗','stat-arrow')); b.append(top,el('strong',value,'stat-value'),el('span',label,'stat-label')); return b;
}
function renderOverview(d) {
  const root = $('#page-content'), stats = el('div','','stats');
  stats.append(stat('Membres vérifiés',d.members,'members','users'),stat('Demandes ouvertes',d.openJobs,'jobs','briefcase'),
    stat('Prestataires à valider',d.pendingProviders,'providers','shield'),stat('Tickets ouverts',d.openTickets,'tickets','chat'));
  const panels = el('div','','panels'), activity = el('section','','panel'), head = el('div','','panel-header'), title = el('div');
  title.append(el('h2','Activité des demandes'),el('p','14 derniers jours · UTC')); head.append(title);
  activity.append(head,chart(d.series));
  const finance = el('section','','panel'); finance.append(el('h2','Paiements confirmés'));
  for (const [label,value] of [['Volume des prestations',money(d.volume)],['Commissions de Mon intervenant',money(d.fees)]]) {
    const line=el('div','','finance-line'); line.append(el('span',label),el('strong',value)); finance.append(line);
  }
  finance.append(button('Voir les paiements',() => { location.hash='payments'; })); panels.append(activity,finance);
  const recent = el('section','','list-panel'); recent.append(el('h2','Demandes récentes'));
  if (!d.recent.length) recent.append(el('p','Aucune demande publique pour le moment.','empty'));
  else recent.append(table(['Demande','Métier','Ville','Statut'],d.recent.map(j => [j.title,j.category,j.city,pill(j.status)])));
  const link=button('Toutes les demandes',() => { location.hash='jobs'; },'outline more'); recent.append(link);
  const performanceLink=button('Ouvrir les indicateurs de performance',() => { location.hash='performance'; },'outline more');
  root.replaceChildren(stats,panels,performanceLink,recent);
}
function renderPerformance(data) {
  const t=data.technical, b=data.business, root=$('#page-content');
  const toolbar=el('div','','performance-toolbar'), label=el('label','Fenêtre de mesure'), select=el('select');
  for (const n of [15,60]) { const o=el('option',n + ' minutes'); o.value=String(n); select.append(o); }
  select.value=String(performanceMinutes);
  select.addEventListener('change',() => { performanceMinutes=Number(select.value); load(); });
  label.append(select); toolbar.append(label,el('p','Actualisation automatique toutes les 30 secondes.'));
  const health=el('section','','panel health-panel');
  health.append(el('h2','État des capteurs'));
  if (t.alerts.length) for (const a of t.alerts) health.append(el('p',a.label,'sensor-warning'));
  else health.append(el('p',t.requests ? 'Aucun seuil d’alerte atteint sur les mesures disponibles.' : 'En attente de trafic API.','sensor-ok'));
  const ms=v => v === null ? '—' : v + ' ms';
  const rate=t.requests ? (100*t.errors/t.requests).toFixed(1) + ' %' : '—';
  const metrics=el('div','','sensor-grid');
  for (const [name,value,detail] of [
    ['Requêtes API',t.requests,'Sur la fenêtre sélectionnée'],
    ['Latence p95',ms(t.p95),'Médiane · ' + ms(t.p50)],
    ['Erreurs serveur',rate,t.errors + ' réponses 5xx'],
    ['Mémoire vive',t.runtime.rssMB + ' Mo','Tas JavaScript · ' + t.runtime.heapPercent + ' %'],
    ['Boucle événementielle',ms(t.runtime.loopP95),'p95 depuis le démarrage'],
    ['Utilisation de la boucle',t.runtime.loopUtilization === null ? '—' : t.runtime.loopUtilization + ' %','Depuis le démarrage']
  ]) {
    const card=el('div','','sensor-card'); card.append(el('span',name),el('strong',value),el('small',detail)); metrics.append(card);
  }
  const activity=el('section','','panel'), svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  activity.append(el('h2','Latence API par minute'),el('p','p95 en millisecondes · échantillons bornés'));
  svg.setAttribute('viewBox','0 0 560 160'); svg.setAttribute('class','chart'); svg.setAttribute('role','img');
  svg.setAttribute('aria-label','Latence p95 des requêtes API par minute');
  const ns='http://www.w3.org/2000/svg', max=Math.max(1,...t.series.map(x => x.p95 || 0));
  const shape=(tag,attrs,text) => { const n=document.createElementNS(ns,tag); for (const [k,v] of Object.entries(attrs)) n.setAttribute(k,String(v)); if (text != null) n.textContent=text; svg.append(n); return n; };
  for (let i=0;i<4;i++) { const y=125-i*36; shape('line',{x1:38,y1:y,x2:552,y2:y,class:'gridline'}); shape('text',{x:0,y:y+4},String(Math.round(max*i/3))); }
  const step=510/t.series.length;
  t.series.forEach((v,i) => {
    if (v.p95 !== null) {
      const h=v.p95/max*108, bar=shape('rect',{x:40+i*step,y:125-h,width:Math.max(3,step-3),height:Math.max(1,h),rx:2,class:'bar'});
      const title=document.createElementNS(ns,'title'); title.textContent=v.time.slice(11,16) + ' UTC · ' + ms(v.p95); bar.append(title);
    }
    if (i===0 || i===t.series.length-1 || i % Math.ceil(t.series.length/4)===0) shape('text',{x:40+i*step,y:150,'text-anchor':i===t.series.length-1?'end':'start'},v.time.slice(11,16));
  });
  activity.append(svg);
  const business=el('section','','panel'), cards=el('div','','business-grid');
  business.append(el('h2','Place de marché · 30 jours'),el('p','Demandes publiques créées sur la période.'));
  const percent=(n,d) => d ? Math.round(n*100/d) + ' %' : '—';
  for (const [name,value,detail] of [
    ['Demandes avec devis',percent(b.answered,b.total),b.answered + ' sur ' + b.total],
    ['Demandes attribuées',percent(b.assigned,b.total),b.assigned + ' attribuées ou terminées'],
    ['Premier devis',b.firstResponseMinutes === null ? '—' : b.firstResponseMinutes + ' min','Délai moyen'],
    ['Prestations terminées',b.completed,'Sur la période'],
    ['Note moyenne',b.averageRating === null ? '—' : b.averageRating + '/5',b.reviewCount + ' avis visibles'],
    ['Commission de Mon intervenant',money(b.fees),money(b.volume) + ' de volume payé']
  ]) {
    const card=el('div','','sensor-card'); card.append(el('span',name),el('strong',value),el('small',detail)); cards.append(card);
  }
  business.append(cards);
  const routes=el('section','','list-panel'); routes.append(el('h2','Mesures par service'));
  routes.append(t.byRoute.length ? table(['Service','Requêtes','p95','Erreurs 5xx'],
    t.byRoute.map(r => [r.route,r.requests,ms(r.p95),r.errors])) : el('p','Aucune requête mesurée.','empty'));
  const browser=el('section','','list-panel');
  browser.append(el('h2','Expérience navigateur'),el('p','75e percentile des visites mesurées sur la fenêtre sélectionnée.'));
  const browserRows=(t.browser || []).map(r=>[r.page,r.visits,
    ms(r.load.p75),ms(r.lcp.p75),r.cls.p75 === null ? '—' : r.cls.p75.toFixed(3),
    ms(r.interaction.p75)]);
  browser.append(browserRows.length ? table(['Page','Visites','Chargement','LCP','Décalage visuel','Interaction max.'],browserRows) :
    el('p','Aucune mesure navigateur reçue sur cette période.','empty'));
  browser.append(el('p','LCP mesure l’affichage du contenu principal. L’interaction maximale observée fournit une indication de réactivité.','fine'));
  root.replaceChildren(toolbar,health,metrics,activity,browser,business,routes);
}
function renderMarket(d) {
  const root=$('#page-content'), toolbar=el('div','','performance-toolbar'), label=el('label','Période'), select=el('select');
  for(const n of [7,30,90]){const o=el('option',n+' jours');o.value=String(n);select.append(o);}
  select.value=String(marketDays);select.addEventListener('change',()=>{marketDays=Number(select.value);load();});
  label.append(select);toolbar.append(label);
  const metrics=el('div','','business-grid'), percent=(n,total)=>total?Math.round(n*100/total)+' %':'—';
  for(const [name,value,detail] of [
    ['Demandes',d.jobs.total,d.jobs.completed+' terminées'],
    ['Attribution',percent(d.jobs.assigned,d.jobs.total),d.jobs.assigned+' attribuées ou terminées'],
    ['Demandes avec devis',percent(d.quotes.covered,d.jobs.total),d.quotes.total+' devis envoyés'],
    ['Volume payé',money(d.finance.gross),d.finance.payments+' paiements datés'],
    ['Remboursements',money(d.finance.refunds),'Sur les paiements de la période'],
    ['Commission après remboursements',money(d.finance.fees-d.finance.feeRefunds),'Avant frais Stripe']
  ]){const c=el('div','','sensor-card');c.append(el('span',name),el('strong',value),el('small',detail));metrics.append(c);}
  const ops=el('section','','panel');ops.append(el('h2','À surveiller'));
  for(const [label,value] of [['Litiges à traiter',d.operations.disputes],['Réservations à venir',d.operations.upcomingBookings],
    ['Paiements à vérifier',d.operations.paymentsToReview],['Paiements anciens sans dossier de facturation',d.operations.legacyBilling],
    ['E-mails en attente',d.delivery.pending || 0],['E-mails en échec',d.delivery.failed || 0]]) {
    const line=el('div','','finance-line');line.append(el('span',label),el('strong',value));ops.append(line);
  }
  ops.append(button('Voir les litiges',()=>{location.hash='disputes';}));
  const category=el('section','','list-panel');category.append(el('h2','Activité par métier'));
  category.append(d.categories.length?table(['Métier','Demandes','Attribuées','Terminées'],
    d.categories.map(c=>[c.category,c.jobs,c.assigned,c.completed])):el('p','Aucune activité sur la période.','empty'));
  const mail=el('section','','list-panel');mail.append(el('h2','Envois en échec'));
  if(!d.failures.length)mail.append(el('p','Aucun envoi en échec.','empty'));
  else mail.append(table(['Date','Tentatives','Action'],d.failures.map(f=>[date(f.created_at),f.attempts,
    button('Relancer',()=>confirmAction('retry-notification',f))])));
  root.replaceChildren(toolbar,metrics,ops,category,mail);
}
function renderDisputes(data) {
  const root=$('#page-content'), panel=el('section','','list-panel');panel.append(el('h2','Dossiers de litige'));
  if(!data.items.length)panel.append(el('p','Aucun litige pour le moment.','empty'));
  else {
    const names={open:'À examiner',rejected:'Refusé',refunding:'À rapprocher',refund_pending:'En cours',
      refunded:'Remboursé',refund_failed:'Échec à vérifier'};
    panel.append(table(['Prestation','Motif','Montant','Statut','Action'],data.items.map(d=>{
      const actions=el('div');
      if(d.status==='open')actions.append(button('Décider',()=>disputeDecision(d)));
      if(['refunding','refund_pending'].includes(d.status))actions.append(button('Actualiser',()=>disputeDecision(d)));
      return [itemTitle(d.title,date(d.created_at)),d.reason,money(d.amount),names[d.status] || d.status,actions];
    })));
  }
  if(offset>0)panel.append(button('Page précédente',()=>{offset=Math.max(0,offset-50);load();},'outline more'));
  if(data.next!==null && data.next!==undefined)panel.append(button('Page suivante',()=>{offset=data.next;load();},'outline more'));
  root.replaceChildren(panel);
}
function disputeDecision(d) {
  pendingAction=null;
  $('#action-title').textContent='Décision · '+d.title;
  $('#action-description').textContent=d.reason+' · Paiement '+money(d.amount);
  const form=$('#action-form'), existing=$('#dispute-fields');if(existing)existing.remove();
  const fields=el('div');fields.id='dispute-fields';
  const label=el('label','Décision'),select=el('select');
  const choices=d.status==='open'?[['reject','Refuser le remboursement'],['refund','Rembourser via Stripe']]:[['refresh','Actualiser auprès de Stripe']];
  for(const [v,t] of choices){const o=el('option',t);o.value=v;select.append(o);}label.append(select);
  const amountLabel=el('label','Montant à rembourser (€)'),amount=el('input');amount.type='number';amount.min='0.01';amount.max=(d.amount/100).toFixed(2);
  amount.step='0.01';amount.value=(d.amount/100).toFixed(2);amountLabel.append(amount);
  const confirmLabel=el('label','Je confirme cette décision et ses conséquences.'),check=el('input');check.type='checkbox';check.required=true;
  confirmLabel.prepend(check);fields.append(label,amountLabel,confirmLabel);
  const update=()=>{amountLabel.hidden=select.value!=='refund';amount.required=select.value==='refund';};
  select.addEventListener('change',update);update();form.prepend(fields);
  $('#reason').value='';$('#action-error').textContent='';
  pendingAction={disputeId:d.id,select,amount,fields};$('#action-dialog').showModal();
}
function renderConversions(data) {
  const toolbar=el('div','','performance-toolbar'), label=el('label','Période'), select=el('select');
  for(const n of [7,30,90]){const o=el('option',n+' jours');o.value=String(n);select.append(o);}
  select.value=String(marketDays);select.addEventListener('change',()=>{marketDays=Number(select.value);load();});
  label.append(select);toolbar.append(label);
  const panel=el('section','','panel');panel.append(el('h2','Étapes observées'),
    el('p','Les recherches et vues sont des événements anonymes. Une personne peut en produire plusieurs.'));
  for(const [name,n] of [['Recherches',data.counts.search || 0],['Profils consultés',data.counts.profile_view || 0],
    ['Ajouts aux favoris',data.counts.favorite_add || 0],['Demandes créées',data.jobs.created],
    ['Demandes attribuées',data.jobs.assigned],['Demandes terminées',data.jobs.completed]]) {
    const row=el('div','','finance-line');row.append(el('span',name),el('strong',n));panel.append(row);
  }
  const rate=n=>data.jobs.created?Math.round(n*100/data.jobs.created)+' %':'—';
  panel.append(el('p','Demandes attribuées · '+rate(data.jobs.assigned)+' / terminées · '+rate(data.jobs.completed),'fine'));
  panel.append(el('p','Les statuts des demandes concernent celles créées pendant la période.','fine'));
  $('#page-content').replaceChildren(toolbar,panel);
}
function renderCatalog(items) {
  const panel=el('section','','list-panel'), form=el('form','','list-toolbar'), input=el('input');
  input.required=true;input.minLength=2;input.maxLength=80;input.placeholder='Nom du métier';input.setAttribute('aria-label','Nom du métier');
  const submit=el('button','Ajouter','primary');submit.type='submit';form.append(input,submit);
  form.addEventListener('submit',e=>{e.preventDefault();catalogAction('add',input.value.trim());});
  panel.append(el('h2','Catalogue des métiers'),form);
  panel.append(table(['Métier','Statut','Action'],items.map(i=>[i.name,i.active?'Actif':'Inactif',
    button(i.active?'Désactiver':'Activer',()=>catalogAction(i.active?'disable':'enable',i.name))])));
  $('#page-content').replaceChildren(panel);
}
function catalogAction(operation,name) {
  $('#action-title').textContent=descriptions['catalog-'+operation];
  $('#action-description').textContent=name+' · Modification enregistrée dans le journal.';
  pendingAction={catalog:{operation,name}};
  $('#reason').value='';$('#action-error').textContent='';$('#action-dialog').showModal();
}
function renderPricing(data) {
  const root=$('#page-content'), intro=el('section','','panel');
  intro.append(el('h2','Prix observés · 90 jours'),el('p','Les catégories apparaissent à partir de cinq prestataires distincts. Les montants sont des totaux en euros.'));
  root.replaceChildren(intro);
  for (const [label,rows] of [['Premières formules proposées',data.quotes],['Prestations payées',data.paid]]) {
    const panel=el('section','','list-panel'); panel.append(el('h2',label));
    panel.append(rows.length ? table(['Métier','Observations','25e percentile','Médiane','75e percentile'],
      rows.map(r=>[r.category,r.n,money(r.p25),money(r.p50),money(r.p75)])) :
      el('p','Données insuffisantes pour afficher une catégorie.','empty'));
    root.append(panel);
  }
  root.append(el('p','Les écarts dépendent du périmètre des interventions. Ces statistiques servent au suivi et ne modifient aucun tarif.','fine'));
}
function table(headers, rows) {
  const wrap=el('div','','table-wrap'), t=el('table'), thead=el('thead'), tr=el('tr');
  for (const h of headers) { const th=el('th',h); th.scope='col'; tr.append(th); }
  thead.append(tr); const body=el('tbody');
  for (const row of rows) {
    const r=el('tr'); for (const value of row) { const cell=el('td'); cell.append(value instanceof Node ? value : document.createTextNode(String(value ?? '—'))); r.append(cell); } body.append(r);
  }
  t.append(thead,body); wrap.append(t); return wrap;
}
function itemTitle(title,sub) { const n=el('div'); n.append(el('strong',title),el('small',sub || '')); return n; }
function rowActions(kind,item) {
  const list=[];
  if (kind === 'providers' && !item.suspended_at) {
    if (item.professional_status !== 'approved') list.push('approve-provider');
    if (item.professional_status !== 'rejected') list.push('reject-provider');
  }
  if (kind === 'members') list.push(item.suspended_at ? 'restore-member' : 'suspend-member');
  if (kind === 'jobs' && ['open','hidden'].includes(item.status)) list.push(item.status === 'hidden' ? 'restore-job' : 'hide-job');
  if (kind === 'reviews' || kind === 'review_queue') list.push(item.hidden ? 'restore-review' : 'hide-review');
  if (kind === 'review_queue') list.push('close-review-report');
  if (kind === 'tickets' && item.status === 'open') list.push('close-ticket');
  if (kind === 'reports' && !item.resolved_at) list.push('resolve-report');
  return list;
}
function rowsFor(kind,items) {
  const headings = {
    providers:['Prestataire','Métier','Statut'], members:['Membre','Type','Statut'], jobs:['Demande','Ville','Statut'],
    reports:['Demande','Motif','Statut'], review_queue:['Prestataire','Avis','Statut'], reviews:['Prestataire','Avis','Statut'], tickets:['Contact','Motif','Statut'],
    payments:['Prestation','Montant','Commission','Statut'], audit:['Action','Auteur','Motif','Date']
  };
  if (kind !== 'audit') headings[kind].push('Actions');
  const rows = items.map(i => {
    let row;
    if (kind === 'providers') row=[itemTitle(i.business_name || i.name,i.city + ' · SIRET ' + i.siret),JSON.parse(i.trades || '[]').join(', '),pill(i.professional_status)];
    if (kind === 'members') row=[itemTitle(i.name,i.email),pill(i.kind),pill(i.suspended_at ? 'suspended' : 'active')];
    if (kind === 'jobs') row=[itemTitle(i.title,i.category),i.city,pill(i.status)];
    if (kind === 'reports') row=[itemTitle(i.title,date(i.created_at)),i.reason,pill(i.resolved_at ? 'closed' : 'pending')];
    if (kind === 'reviews' || kind === 'review_queue') row=[itemTitle(i.provider,date(i.created_at)),'★ ' + i.rating + '/5 · ' + (i.comment || 'Sans commentaire'),pill(i.hidden ? 'hidden' : 'approved')];
    if (kind === 'tickets') row=[itemTitle(i.email,i.category),i.body,pill(i.status)];
    if (kind === 'payments') row=[i.title,money(i.amount),money(i.fee),pill(i.status)];
    if (kind === 'audit') row=[descriptions[i.action] || i.action,i.actor || 'Serveur',i.reason,date(i.created_at)];
    if (kind !== 'audit') {
      const actions=el('div');
      if (kind === 'providers') actions.append(button('Détails',() => showDetails(i)));
      for (const action of rowActions(kind,i)) actions.append(button(descriptions[action],() => confirmAction(action,i)));
      if (!actions.childNodes.length) actions.append(el('small','—'));
      row.push(actions);
    }
    return row;
  });
  return { headers:headings[kind], rows };
}
function showDetails(item) {
  const values = [ ['Nom',item.name], ['Raison sociale',item.business_name], ['Adresse professionnelle',item.business_address],
    ['Ville',item.city], ['SIRET',item.siret], ['Métiers',JSON.parse(item.trades || '[]').join(', ')],
    ['Statut',statusLabels[item.professional_status] || item.professional_status], ['Compte',item.suspended_at ? 'Suspendu' : 'Actif'],
    ['Compte vérifié le',date(item.verified_at)] ];
  $('#details-title').textContent='Profil du prestataire';
  $('#details-content').replaceChildren(...values.flatMap(([label,value]) => [el('dt',label),el('dd',value || '—')]));
  $('#details-dialog').showModal();
}
$('#details-close').addEventListener('click',() => $('#details-dialog').close());
function confirmAction(action,item) {
  const fields=$('#dispute-fields');if(fields)fields.remove();
  pendingAction={ action,targetId:item.id };
  $('#action-title').textContent=descriptions[action];
  $('#action-description').textContent='Cette décision sera enregistrée dans le journal d’activité.';
  $('#reason').value=''; $('#action-error').textContent=''; $('#action-dialog').showModal();
}
$('#dialog-close').addEventListener('click',() => $('#action-dialog').close());
$('#action-cancel').addEventListener('click',() => $('#action-dialog').close());
$('#action-form').addEventListener('submit',async e => {
  e.preventDefault(); if (!pendingAction) return;
  const submit=e.submitter; if (submit) submit.disabled=true;
  try {
    if(pendingAction.catalog) {
      await api('catalog','POST',{...pendingAction.catalog,reason:$('#reason').value});
    } else if(pendingAction.disputeId) {
      const {disputeId,select,amount}=pendingAction;
      await api('disputes/'+disputeId+'/decision','POST',{decision:select.value,amount:Math.round(Number(amount.value)*100),reason:$('#reason').value});
    } else if(pendingAction.action==='retry-notification') {
      await api('notifications/'+pendingAction.targetId+'/retry','POST',{reason:$('#reason').value});
    } else await api('actions','POST',{ ...pendingAction, reason:$('#reason').value });
    $('#action-dialog').close(); pendingAction=null; toast(demo ? 'Action simulée.' : 'Décision enregistrée.'); await load();
  } catch (e) { $('#action-error').textContent=e.message; }
  finally { if (submit) submit.disabled=false; }
});
function renderList(data) {
  const panel=el('section','','list-panel'), toolbar=el('form','','list-toolbar'), input=el('input');
  input.type='search'; input.placeholder='Rechercher…'; input.value=search; input.setAttribute('aria-label','Rechercher dans la liste');
  toolbar.append(input);
  let select;
  if (sections[section].filters) {
    select=el('select'); select.setAttribute('aria-label','Filtrer par statut');
    const all=el('option','Tous les statuts'); all.value=''; select.append(all);
    for (const v of sections[section].filters) { const o=el('option',statusLabels[v] || v); o.value=v; select.append(o); }
    select.value=filter; select.addEventListener('change',() => { filter=select.value; search=input.value; offset=0; load(); }); toolbar.append(select);
  }
  const submit=el('button','Rechercher','primary'); submit.type='submit'; toolbar.append(submit);
  toolbar.addEventListener('submit',e => { e.preventDefault(); search=input.value.trim(); offset=0; load(); });
  panel.append(toolbar);
  if (!data.items.length) panel.append(el('p','Aucun résultat pour cette sélection.','empty'));
  else { const { headers,rows }=rowsFor(section,data.items); panel.append(table(headers,rows)); }
  if (offset > 0) panel.append(button('Page précédente',() => { offset=Math.max(0,offset-50); load(); },'outline more'));
  if (data.next !== null) panel.append(button('Page suivante',() => { offset=data.next; load(); },'outline more'));
  $('#page-content').replaceChildren(panel);
}
async function load() {
  const token=++request; $('#page-content').replaceChildren(el('p','Chargement…','empty'));
  try {
    const data=await api(section === 'overview' ? 'overview' : section === 'pricing' ? 'pricing' : section === 'performance' ? 'performance?minutes=' + performanceMinutes :
      section === 'catalog' ? 'catalog' : section === 'conversions' ? 'conversions?days='+marketDays : section === 'market' ? 'market?days='+marketDays : section === 'disputes' ? 'disputes?offset='+offset :
      'list?' + new URLSearchParams({ section,q:search,status:filter,offset:String(offset) }));
    if (token !== request) return;
    if (section === 'overview') renderOverview(data); else if (section === 'performance') renderPerformance(data);
    else if(section==='catalog')renderCatalog(data); else if(section==='conversions')renderConversions(data);
    else if(section==='market')renderMarket(data); else if(section==='disputes')renderDisputes(data);
    else if (section === 'pricing') renderPricing(data); else renderList(data);
  } catch (e) {
    if (token !== request) return;
    $('#page-content').replaceChildren(el('p',e.message,'error'),button('Réessayer',load));
    try { const s=await api('session'); if (!s.elevated) await session(); } catch { /* connexion indisponible */ }
  }
}
$('#refresh').addEventListener('click',load);
$('#lock').addEventListener('click',async () => {
  try { await api('lock','POST',{}); await session(); } catch (e) { toast(e.message); }
});
if (demo) $('#demo-notice').hidden=false;
setInterval(() => {
  if (section === 'performance' && !document.hidden && !$('#workspace').hidden &&
    !$('#page-content').contains(document.activeElement)) load();
},30000);
session().catch(e => { gate(demo ? 'demo' : 'login'); $('#gate-error').textContent=e.message; });
