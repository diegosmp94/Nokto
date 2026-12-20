import { matchesSearch } from '../public/discovery-core.js';
import { renderCityMap } from '../public/discovery-map.js';
'use strict';
const favorites=new Set();let favoritesOnly=false,mapOpen=false;
const categories = ['Plomberie','Électricité','Menuiserie','Peinture','Maçonnerie','Rénovation','Ménage','Jardinage','Déménagement','Informatique','Climatisation et chauffage','Carrelage','Montage de meubles','Installation de cuisine','Services à la personne','Autres services'];
const providers = [
  { name:'Atelier Démo Cuisine', city:'Créteil', trade:'Installation de cuisine', rating:'4,9', reviews:24, kind:'Professionnel' },
  { name:'Plomberie Démo Paris', city:'Paris', trade:'Plomberie', rating:'4,8', reviews:18, kind:'Professionnel' },
  { name:'Menuiserie Démo', city:'Vitry-sur-Seine', trade:'Menuiserie', rating:'4,7', reviews:12, kind:'Professionnel' },
  { name:'Profil Démo Jardin', city:'Créteil', trade:'Jardinage', rating:'4,6', reviews:8, kind:'Particulier occasionnel' }
];
const $ = selector => document.querySelector(selector);
function node(tag, text, cls) {
  const el = document.createElement(tag);
  if (text) el.textContent = text;
  if (cls) el.className = cls;
  return el;
}
function button(label, fn) {
  const el = node('button', label, 'button secondary small');
  el.type = 'button'; el.addEventListener('click', fn); return el;
}
function dialog(title, ...children) {
  $('#dialog-title').textContent = title;
  $('#dialog-content').replaceChildren(...children);
  if (!$('#dialog').open) $('#dialog').showModal();
}
function normalize(s) { return s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim(); }
function render(trade = '', city = '') {
  const query=$('#discovery-query').value, rating=Number($('#discovery-rating').value), sort=$('#discovery-sort').value;
  const found = providers.filter(p => (!trade || p.trade === trade) && (!city || normalize(p.city).includes(normalize(city))) &&
    matchesSearch(p.name+' '+p.city+' '+p.trade,query) && Number(p.rating.replace(',','.'))>=rating && (!favoritesOnly || favorites.has(p.name)));
  if(sort==='rating')found.sort((a,b)=>Number(b.rating.replace(',','.'))-Number(a.rating.replace(',','.')));
  if(sort==='reviews')found.sort((a,b)=>b.reviews-a.reviews);
  if(mapOpen)renderCityMap($('#demo-map-panel'),found);
  $('#results').textContent = found.length ? found.length + ' profil(s) fictif(s) trouvé(s).' : 'Aucun profil de démonstration pour cette recherche.';
  $('#providers').replaceChildren(...found.map(p => {
    const card = node('article','','job-card');
    card.append(node('span',p.name[0],'provider-avatar'),node('span',p.kind,'tag'),node('h3',p.name),
      node('p','⌖ ' + p.city),node('p',p.trade),node('strong','★ ' + p.rating + '/5 · ' + p.reviews + ' avis fictifs'),
      button('Voir le profil',() => dialog(p.name,node('p',p.kind + ' · ' + p.city),node('p',p.trade),
        node('p','★ ' + p.rating + '/5 · ' + p.reviews + ' avis fictifs'),
        node('p','« Intervention réalisée comme prévu. » · Avis fictif','demo-note'),
        button(favorites.has(p.name)?'Retirer des favoris':'Ajouter aux favoris',()=>{
          if(favorites.has(p.name))favorites.delete(p.name);else favorites.add(p.name);
          $('#dialog').close();render($('#trade').value,$('#city').value.trim());
        }),
        button('Simuler une demande',() => requestDemo(p)))));
    return card;
  }));
}
function search(trade, city) {
  $('#trade').value = trade; $('#city').value = city; render(trade, city);
  $('#prestataires').scrollIntoView({ behavior:'smooth' });
}
function requestDemo(p) {
  dialog('Demande de démonstration',node('p','Prestataire : ' + p.name),
    node('p','Dans la version complète, vous pouvez envoyer une demande et recevoir un devis. Aucune donnée n’est envoyée ici.','demo-note'),
    button('Compris',() => $('#dialog').close()));
}
for (const cat of categories) {
  const opt = node('option',cat); opt.value = cat; $('#trade').append(opt);
  const card = node('button','','category-card'); card.type = 'button';
  const icon = node('span','','category-icon');
  const svg = document.createElementNS('http://www.w3.org/2000/svg','svg');
  svg.setAttribute('viewBox','0 0 24 24'); svg.setAttribute('aria-hidden','true');
  const path = document.createElementNS('http://www.w3.org/2000/svg','path');
  path.setAttribute('d',window.MON_INTERVENANT_ICONS[cat] || 'M4 12h16'); svg.append(path); icon.append(svg);
  const copy = node('span','','category-copy');
  copy.append(node('strong',cat),node('span',window.MON_INTERVENANT_CATEGORY_DETAILS[cat] || ''));
  card.append(icon,copy,node('span','↗','category-arrow'));
  card.addEventListener('click',() => search(cat,'')); $('#categories').append(card);
}
$('#search').addEventListener('submit',e => { e.preventDefault(); search($('#trade').value,$('#city').value.trim()); });
$('#reset').addEventListener('click',() => {
  favoritesOnly=false;$('#demo-favorites').setAttribute('aria-pressed','false');
  $('#discovery-query').value='';$('#discovery-rating').value='0';$('#discovery-sort').value='relevance';search('','');
});
$('#discovery-search').addEventListener('submit',e=>{e.preventDefault();render($('#trade').value,$('#city').value.trim());});
$('#demo-map').addEventListener('click',()=>{
  mapOpen=!mapOpen;$('#demo-map-panel').hidden=!mapOpen;$('#demo-map').setAttribute('aria-expanded',String(mapOpen));
  $('#demo-map').textContent=mapOpen?'Masquer la carte':'Afficher la carte';render($('#trade').value,$('#city').value.trim());
});
$('#demo-favorites').addEventListener('click',()=>{
  favoritesOnly=!favoritesOnly;$('#demo-favorites').setAttribute('aria-pressed',String(favoritesOnly));render($('#trade').value,$('#city').value.trim());
});
$('#close').addEventListener('click',() => $('#dialog').close());
$('#menu').addEventListener('click',() => {
  const open = $('#menu').getAttribute('aria-expanded') !== 'true';
  $('#menu').setAttribute('aria-expanded',String(open)); $('#nav').classList.toggle('open',open);
});
$('#nav').addEventListener('click',e => {
  if (e.target.closest('a,button')) { $('#menu').setAttribute('aria-expanded','false'); $('#nav').classList.remove('open'); }
});
const demoJobs = [{title:'Installer une cuisine',category:'Installation de cuisine',city:'Créteil'}];
const demoOffers = [{title:'Pose du plan de travail',provider:'Atelier Démo Cuisine',price:320}];
function memberDemo(tab = 'requests') {
  const tabs=node('div','','member-tabs'), content=node('div','','demo-member-content');
  for (const [key,label] of [['requests','Mes demandes'],['incoming','Demandes reçues'],['offers','Devis et échanges']]) {
    const b=button(label,() => memberDemo(key)); b.setAttribute('aria-selected',String(key === tab)); tabs.append(b);
  }
  if (tab === 'requests') {
    for (const job of demoJobs) {
      const card=node('article','','job-card'); card.append(node('h3',job.title),node('p',job.category + ' · ' + job.city),node('span','Ouverte','tag')); content.append(card);
    }
    content.append(button('Ajouter une demande',publish));
  } else if (tab === 'incoming') {
    content.append(node('p','Aucune demande privée reçue dans cette démonstration.','demo-note'),
      button('Voir les demandes',() => { $('#dialog').close(); $('#demandes').scrollIntoView(); }));
  } else {
    for (const offer of demoOffers) {
      const card=node('article','','job-card'); card.append(node('h3',offer.title),node('p',offer.provider),node('strong',offer.price + ' €'),
        button('Simuler un échange',() => dialog('Échange de démonstration',node('p','Message fictif · Bonjour, je suis disponible pour cette intervention.'),button('Retour aux devis',() => memberDemo('offers')))));
      content.append(card);
    }
  }
  dialog('Espace membre · démo',node('p','Données fictives, conservées uniquement pendant cette visite.','demo-note'),tabs,content,
    button('Fermer',() => $('#dialog').close()));
}
function publish() {
  const form=node('form','','demo-form'), title=node('input'), trade=node('select'), city=node('input');
  title.required=true; title.maxLength=100; title.placeholder='Ex. Réparer un robinet';
  city.required=true; city.maxLength=80; city.placeholder='Ex. Créteil';
  for (const cat of categories) { const opt=node('option',cat); opt.value=cat; trade.append(opt); }
  for (const [label,control] of [['Titre',title],['Métier',trade],['Ville',city]]) {
    const l=node('label',label); l.append(control); form.append(l);
  }
  const submit=node('button','Ajouter à la démo','button'); submit.type='submit'; form.append(submit);
  form.addEventListener('submit',e => {
    e.preventDefault(); demoJobs.unshift({title:title.value.trim(),category:trade.value,city:city.value.trim()}); memberDemo();
  });
  dialog('Publier une demande · démo professionnelle',node('p','Simulation avec un compte professionnel autorisé. Cette demande reste dans la démonstration.','demo-note'),form);
}
$('#publish').addEventListener('click',publish); $('#hero-publish').addEventListener('click',publish);
$('#sample-job').addEventListener('click',() => dialog('Installer une cuisine à Créteil',node('p','Projet fictif · Installation de cuisine'),node('p','Le client souhaite remplacer les meubles et installer un nouveau plan de travail.'),button('Voir les prestataires',() => { $('#dialog').close(); search('Installation de cuisine','Créteil'); })));
render();
