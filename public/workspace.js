'use strict';
import { api as remoteApi } from './api-client.js';
const $=s => document.querySelector(s);
const titles={
  client:{home:'Vue générale',requests:'Mes demandes',offers:'Devis et échanges',history:'Historique',profile:'Mon profil'},
  provider:{home:'Vue générale',opportunities:'Opportunités',incoming:'Demandes reçues',offers:'Mes propositions',history:'Historique',profile:'Mon profil'}
};
const paths={
  home:'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  requests:'M4 5h16v16H4z M8 2v6 M16 2v6 M4 10h16',
  offers:'M3 4h18v13H9l-5 4v-4H3z M7 9h10 M7 12h7',
  opportunities:'M3 7h18v14H3z M8 7V3h8v4 M3 13h18',
  incoming:'M3 4h18v16H3z M3 13h5l2 3h4l2-3h5',
  profile:'M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2 M10 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8',
  calendar:'M4 5h16v16H4z M8 2v6 M16 2v6 M4 10h16 M8 14h3 M14 14h3',
  history:'M3 12a9 9 0 1 0 3-7 M3 3v6h6 M12 7v5l4 2',
  billing:'M5 3h14v18l-3-2-4 2-4-2-3 2z M8 8h8 M8 12h8 M8 16h5',
  disputes:'M12 3l9 16H3z M12 9v4 M12 16v1'
};
const statuses={open:'Ouverte',assigned:'Attribuée',completed:'Terminée',cancelled:'Annulée',hidden:'Masquée'};
let role='client', page='home', member=null, dashboard=null, workspace=null, notifications=0, loaded=false;
function el(tag,text='',cls='') {
  const n=document.createElement(tag); if (text !== '') n.textContent=String(text); if (cls) n.className=cls; return n;
}
function icon(key) {
  const ns='http://www.w3.org/2000/svg', svg=document.createElementNS(ns,'svg'), path=document.createElementNS(ns,'path');
  svg.setAttribute('viewBox','0 0 24 24'); svg.setAttribute('aria-hidden','true'); path.setAttribute('d',paths[key] || paths.home); svg.append(path); return svg;
}
function action(label,fn,primary=false) {
  const b=el('button',label,primary?'ws-primary':'ws-outline'); b.type='button'; b.addEventListener('click',fn); return b;
}
function link(label,actionName,params={},primary=false) {
  if(actionName==='pricing') {
    const a=el('a',label,primary?'ws-primary':'ws-outline'); a.href='./prix.html'; return a;
  }
  const a=el('a',label,primary?'ws-primary':'ws-outline');
  a.href='/?' + new URLSearchParams({action:actionName,space:role,...params}); return a;
}
async function api(path,method='GET',body) {
  return remoteApi(path,method,body);
}
const money=n => new Intl.NumberFormat('fr-FR',{style:'currency',currency:'EUR'}).format((n || 0)/100);
const date=d => d ? new Intl.DateTimeFormat('fr-FR',{dateStyle:'medium'}).format(new Date(d)) : '—';
function go(nextRole,nextPage) { location.hash=nextRole + '/' + nextPage; closeMenu(); }
function readHash() {
  const [r,p]=location.hash.slice(1).split('/');
  if (Object.hasOwn(titles,r)) { role=r; page=Object.hasOwn(titles[r],p)?p:'home'; }
  else { role=member?.trades?.length ? 'provider' : 'client'; page='home'; }
}
function closeMenu() { $('#ws-sidebar').classList.remove('open'); $('#ws-menu').setAttribute('aria-expanded','false'); }
$('#ws-menu').addEventListener('click',() => {
  const open=$('#ws-sidebar').classList.toggle('open'); $('#ws-menu').setAttribute('aria-expanded',String(open));
});
document.addEventListener('click',e => { if (!e.target.closest('#ws-sidebar,#ws-menu')) closeMenu(); });
for (const b of document.querySelectorAll('[data-role]')) b.addEventListener('click',() => go(b.dataset.role,'home'));
function stat(label,value,detail) {
  const n=el('div','','ws-stat'); n.append(el('span',label),el('strong',value),el('small',detail)); return n;
}
function sectionHead(title,linkNode) {
  const head=el('div','','ws-section-head'); head.append(el('h2',title)); if (linkNode) head.append(linkNode); return head;
}
function empty(text) { return el('p',text,'ws-empty'); }
function grid(items,make,emptyText) {
  if (!items.length) return empty(emptyText);
  const g=el('div','','ws-grid'); g.append(...items.map(make)); return g;
}
function card(title,tag,detail,buttons=[]) {
  const c=el('article','','ws-card'); c.append(el('span',tag,'ws-tag'),el('h3',title),el('p',detail || ''));
  if (buttons.length) { const a=el('div','','ws-actions'); a.append(...buttons); c.append(a); } return c;
}
function jobCard(j) {
  return card(j.title,statuses[j.status] || j.category,j.category + ' · ' + j.city + ' · ' + date(j.created_at),
    [link('Suivre la demande','activity',{tab:'jobs'}),...(j.status==='open'?[link('Comparer les devis','compare',{id:j.id})]:[]),
      ...(j.status==='assigned' ? [action('Marquer terminée',async()=>{
        if (!confirm('Confirmer la réalisation de la prestation ?')) return;
        try { await api('/jobs/'+j.id+'/complete','POST',{}); await refresh(); render(); }
        catch(e){dialog('Prestation',el('p',e.message));}
      },true)] : []),
      ...(j.status==='completed' && !j.reviewed ? [action('Évaluer la prestation',()=>reviewJob(j),true)] : [])]);
}
function reviewJob(job) {
  const form=el('form'), rating=el('select'), comment=el('textarea'), error=el('p','','ws-muted');
  for (let n=5;n>=1;n--) { const o=el('option',n+' / 5'); o.value=String(n); rating.append(o); }
  comment.maxLength=500; comment.rows=4;
  for (const [label,control] of [['Note',rating],['Commentaire facultatif',comment]]) {
    const l=el('label',label); l.append(control); form.append(l);
  }
  const submit=el('button','Enregistrer mon avis','ws-primary'); submit.type='submit'; form.append(submit,error);
  form.addEventListener('submit',async e=>{
    e.preventDefault(); submit.disabled=true;
    try {
      await api('/jobs/'+job.id+'/review','POST',{rating:Number(rating.value),comment:comment.value});
      $('#ws-dialog').close(); await refresh(); render();
    } catch (e) { error.textContent=e.message; }
    finally { submit.disabled=false; }
  });
  dialog('Évaluer la prestation',el('p',job.title,'ws-muted'),form);
}
function incomingCard(j) {
  return card(j.title,'Demande privée',j.category + ' · ' + j.city,[link('Consulter','job',{id:j.id},true)]);
}
function opportunityCard(j) {
  return card(j.title,j.category,j.city + ' · ' + date(j.created_at) +
    (j.budget_max_cents ? ' · Budget partagé jusqu’à '+money(j.budget_max_cents) : '') +
    (j.urgency==='urgent'?' · Urgent':'') + ' · ' + j.description.slice(0,125),
    [link('Voir la demande','job',{id:j.id},true)]);
}
function opportunityPanel() {
  const panel=el('section','','ws-panel'), controls=el('div','','ws-actions'), results=el('div');
  const trade=el('select'), sort=el('select'), cap=el('input');
  trade.setAttribute('aria-label','Métier'); sort.setAttribute('aria-label','Tri des opportunités');
  cap.setAttribute('aria-label','Budget partagé maximum en euros'); cap.placeholder='Budget partagé max. (€)'; cap.inputMode='decimal';
  for(const name of ['',...new Set(workspace.opportunities.map(j=>j.category))]) {
    const o=el('option',name || 'Tous les métiers');o.value=name;trade.append(o);
  }
  for(const [value,name] of [['local','Ma ville en priorité'],['recent','Plus récentes'],['budget','Budget partagé décroissant']]) {
    const o=el('option',name);o.value=value;sort.append(o);
  }
  function update() {
    const max=cap.value.trim()?Number(cap.value.replace(',','.'))*100:null;
    if(max!==null && (!Number.isFinite(max) || max<0)) { results.replaceChildren(empty('Budget invalide.'));return; }
    const items=workspace.opportunities.filter(j=>(!trade.value || j.category===trade.value) &&
      (max===null || (j.budget_max_cents!==null && j.budget_max_cents<=max)));
    if(sort.value==='budget') items.sort((a,b)=>(b.budget_max_cents ?? -1)-(a.budget_max_cents ?? -1));
    if(sort.value==='recent') items.sort((a,b)=>b.created_at.localeCompare(a.created_at));
    results.replaceChildren(grid(items,opportunityCard,'Aucune opportunité pour ces filtres.'));
  }
  controls.append(trade,sort,cap); controls.addEventListener('input',update);controls.addEventListener('change',update);
  panel.append(el('p','Sélection parmi les 50 opportunités récentes. Le filtre budget conserve les demandes dont le budget est partagé.','ws-muted'),controls,results);
  update();return panel;
}
function offerCard(o) {
  const who=o.mine ? 'Prestataire : ' + o.provider_name : 'Demandeur : ' + o.author_name;
  const selected=o.selected_offer===o.id;
  const price=selected ? (o.selected_price_cents ?? o.price_cents) : o.price_cents;
  return card(o.title,o.selected_offer && !selected ? 'Non retenue' : selected && o.status==='assigned' ? 'Devis accepté' : statuses[o.status] || 'Proposition',who + ' · ' + (o.has_quote && !selected ? 'Première formule · ' : '') + money(price),[
    link('Détail du devis','quote',{id:o.id}),link('Échanger','offer',{id:o.id}),...(o.mine && o.status==='open' ? [link('Comparer et choisir','compare',{id:o.job_id},true)] : [])]);
}
function render() {
  if (!loaded) return;
  for (const b of document.querySelectorAll('[data-role]')) b.setAttribute('aria-pressed',String(b.dataset.role===role));
  const nav=$('#ws-nav'); nav.replaceChildren();
  for (const [key,label] of Object.entries(titles[role])) {
    const b=el('button','','ws-nav-button'); b.type='button'; b.append(icon(key),el('span',label));
    if (key===page) b.setAttribute('aria-current','page');
    b.addEventListener('click',() => go(role,key)); nav.append(b);
  }
  $('#ws-name').textContent=member.name || 'Mon compte'; $('#ws-city').textContent=member.city;
  $('#ws-avatar').textContent=(member.name || 'M').slice(0,1).toUpperCase();
  $('#ws-crumb').textContent=(role==='client'?'Demandes':'Prestataire') + ' / ' + titles[role][page];
  const root=$('#ws-page'); root.replaceChildren();
  const heading=el('div','','ws-heading'), text=el('div');
  text.append(el('p',role==='client'?'Espace demandes':'Espace prestataire','ws-kicker'),
    el('h1',page==='home' ? member.name ? 'Bonjour ' + member.name : 'Bienvenue' : titles[role][page]));
  heading.append(text); if(role==='client')heading.append(link('Mes favoris','favorites')); root.append(heading);
  const offers=dashboard.offers.filter(o => role==='client' ? o.mine : !o.mine);
  if (page==='home') {
    const hero=el('section','','ws-hero'), intro=el('div');
    intro.append(el('h2',role==='client'?'Vos projets en un regard':'Votre activité de prestataire'),
      el('p',role==='client'?'Suivez vos demandes et comparez les propositions.':'Retrouvez les demandes adaptées à vos métiers et vos devis.'));
    hero.append(intro,role==='client'?(workspace.canPublish ? link('Publier une demande','publish',{},true) :
      action('Voir mon historique',() => go(role,'requests'),true)):action('Voir les opportunités',() => go(role,'opportunities'),true));
    root.append(hero);
    if(role==='provider') { const tools=el('div','','ws-actions'); tools.append(link('Simulateur de prix','pricing')); root.append(tools); }
    const stats=el('div','','ws-stats');
    if (role==='client') stats.append(stat('Demandes ouvertes',dashboard.jobs.filter(j=>j.status==='open').length,'En attente de propositions'),
      stat('Devis reçus',offers.length,'Tous les projets'),stat('Attribuées',dashboard.jobs.filter(j=>j.status==='assigned').length,'En cours'),
      stat('Terminées',dashboard.jobs.filter(j=>j.status==='completed').length,'Historique'));
    else stats.append(stat('Opportunités',workspace.opportunities.length,'Sélection récente · 50 max.'),
      stat('Devis envoyés',workspace.providerStats.sent,'Tous les devis'),
      stat('Prestations terminées',workspace.providerStats.completed,'Devis sélectionnés'),
      stat('Note moyenne',workspace.providerStats.rating === null?'—':Number(workspace.providerStats.rating).toFixed(1)+'/5',workspace.providerStats.reviewCount + ' avis visibles'));
    root.append(stats);
    if (role==='provider') providerNotice(root);
    root.append(sectionHead(role==='client'?'Demandes récentes':'Opportunités récentes',action('Tout voir',() => go(role,role==='client'?'requests':'opportunities'))),
      role==='client' ? grid(dashboard.jobs.slice(0,4),jobCard,'Aucune demande publiée pour le moment.') :
      grid(workspace.opportunities.slice(0,4),opportunityCard,'Aucune opportunité adaptée pour le moment.'));
    root.append(sectionHead('Derniers devis',action('Tout voir',() => go(role,'offers'))),
      grid(offers.slice(0,4),offerCard,'Aucun devis pour le moment.'));
  } else if (page==='requests') {
    root.append(sectionHead('Historique des demandes',workspace.canPublish ? link('Publier une demande','publish',{},true) : null),
      grid(dashboard.jobs,jobCard,'Vous n’avez pas encore publié de demande.'));
  } else if (page==='opportunities') {
    providerNotice(root);
    root.append(sectionHead('Demandes publiques adaptées'),opportunityPanel());
  } else if (page==='incoming') {
    root.append(sectionHead('Demandes privées'),grid(dashboard.incoming,incomingCard,'Aucune demande privée reçue.'));
  } else if (page==='offers') {
    root.append(sectionHead(role==='client'?'Propositions reçues':'Propositions envoyées'),
      grid(offers,offerCard,'Aucun devis pour le moment.'));
  } else if (page==='history') {
    import('./operations-ui.js').then(({renderOperations})=>renderOperations({page,role,root,api,member,dialog,refresh}))
      .catch(e=>root.append(el('p',e.message,'ws-error')));
  } else if (page==='profile') {
    const panel=el('section','','ws-panel');
    panel.append(el('h2',member.name || 'Mon compte'),el('p',[member.city,member.kind].filter(Boolean).join(' · '),'ws-muted'),
      el('p','Métiers : ' + (member.trades.join(', ') || 'Aucun métier renseigné'),'ws-muted'));
    if(member.presentation)panel.append(el('p',member.presentation));
    const actions=el('div','','ws-actions'); actions.append(link('Modifier mon profil','profile',{},true),
      link('Notifications' + (notifications === null ? ' (indisponibles)' : notifications?' ('+notifications+')':''),'notifications'),
      link('Déconnexion','logout'));
    panel.append(actions); root.append(panel);
  }
  if (page!=='profile') {
    const foot=el('div','','ws-section-head'); foot.append(link('Notifications' + (notifications === null ? ' (indisponibles)' : notifications?' ('+notifications+')':''),'notifications')); root.append(foot);
  }
}
function providerNotice(root) {
  if (!workspace.canOffer || !member.trades.length) {
    const note=el('div','','ws-notice');
    note.append(el('p',!member.trades.length?'Ajoutez vos métiers pour recevoir des opportunités.':
      member.professionalStatus === 'pending'?'Votre profil professionnel attend une validation.':'Votre profil ne permet pas encore de proposer un devis.'),
      link('Modifier mon profil','profile')); root.append(note);
  }
}
function dialog(title,...nodes) {
  $('#ws-dialog-title').textContent=title; $('#ws-dialog-body').replaceChildren(...nodes);
  if (!$('#ws-dialog').open) $('#ws-dialog').showModal();
}
$('#ws-close').addEventListener('click',() => $('#ws-dialog').close());
async function refresh() {
  const m=await api('/me');
  member=m.member;
  if (!member?.verified || member.termsAccepted===false) throw Object.assign(new Error('Connexion requise.'), {status:401});
  api('/admin/session').then(access => { $('#ws-admin').hidden = !access.admin; }).catch(() => { $('#ws-admin').hidden = true; });
  const [d,w,n]=await Promise.all([api('/dashboard'),api('/workspace'),api('/notifications').catch(() => ({unread:null}))]);
  dashboard=d; workspace=w; notifications=n.unread ?? null;
}
(async () => {
  try {
    await refresh(); loaded=true; readHash(); render(); $('#ws-status').hidden=true; $('#ws-page').hidden=false;
  } catch (e) {
    $('#ws-status').replaceChildren(document.createTextNode(e.message + ' '));
    if (e.status !== 401) {
      $('#ws-status').append(action('Réessayer', () => location.reload(), true));
      return;
    }
    const a=el('a','Se connecter sur Mon intervenant','ws-primary'), space=location.hash.startsWith('#provider/')?'provider':'client';
    a.href='/?action=signin&space=' + space; $('#ws-status').append(a);
  }
})();
window.addEventListener('hashchange',() => { if (loaded) { readHash(); render(); } });

