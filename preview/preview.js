'use strict';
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
  const found = providers.filter(p => (!trade || p.trade === trade) && (!city || normalize(p.city).includes(normalize(city))));
  $('#results').textContent = found.length ? found.length + ' profil(s) fictif(s) trouvé(s).' : 'Aucun profil de démonstration pour cette recherche.';
  $('#providers').replaceChildren(...found.map(p => {
    const card = node('article','','job-card');
    card.append(node('span',p.name[0],'provider-avatar'),node('span',p.kind,'tag'),node('h3',p.name),
      node('p','⌖ ' + p.city),node('p',p.trade),node('strong','★ ' + p.rating + '/5 · ' + p.reviews + ' avis fictifs'),
      button('Voir le profil',() => dialog(p.name,node('p',p.kind + ' · ' + p.city),node('p',p.trade),
        node('p','★ ' + p.rating + '/5 · ' + p.reviews + ' avis fictifs'),
        node('p','« Intervention réalisée comme prévu. » · Avis fictif','demo-note'),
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
  path.setAttribute('d',window.NOKTO_ICONS[cat] || 'M4 12h16'); svg.append(path); icon.append(svg);
  const copy = node('span','','category-copy');
  copy.append(node('strong',cat),node('span',window.NOKTO_CATEGORY_DETAILS[cat] || ''));
  card.append(icon,copy,node('span','↗','category-arrow'));
  card.addEventListener('click',() => search(cat,'')); $('#categories').append(card);
}
$('#search').addEventListener('submit',e => { e.preventDefault(); search($('#trade').value,$('#city').value.trim()); });
$('#reset').addEventListener('click',() => search('',''));
$('#close').addEventListener('click',() => $('#dialog').close());
$('#menu').addEventListener('click',() => {
  const open = $('#menu').getAttribute('aria-expanded') !== 'true';
  $('#menu').setAttribute('aria-expanded',String(open)); $('#nav').classList.toggle('open',open);
});
$('#nav').addEventListener('click',e => {
  if (e.target.closest('a,button')) { $('#menu').setAttribute('aria-expanded','false'); $('#nav').classList.remove('open'); }
});
const publish = () => dialog('Publier une demande',node('p','Sur le site complet, connectez-vous pour décrire votre besoin, choisir une ville et recevoir des devis.','demo-note'),button('Voir les prestataires',() => { $('#dialog').close(); search('',''); }));
$('#publish').addEventListener('click',publish); $('#hero-publish').addEventListener('click',publish);
$('#demo-account').addEventListener('click',() => dialog('Espace membre',node('p','Cet aperçu présente les parcours. La connexion et les comptes nécessitent le serveur NOKTO.','demo-note'),button('Fermer',() => $('#dialog').close())));
$('#sample-job').addEventListener('click',() => dialog('Installer une cuisine à Créteil',node('p','Projet fictif · Installation de cuisine'),node('p','Le client souhaite remplacer les meubles et installer un nouveau plan de travail.'),button('Voir les prestataires',() => { $('#dialog').close(); search('Installation de cuisine','Créteil'); })));
render();
