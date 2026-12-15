'use strict';
const container = document.querySelector('#legal-content');
function paragraph(title, value) {
  const section = document.createElement('section');
  const heading = document.createElement('h2');
  const body = document.createElement('p');
  heading.textContent = title;
  body.textContent = value;
  section.append(heading, body);
  container.append(section);
}
fetch('/api/legal').then((response) => {
  if (!response.ok) throw new Error('Unavailable');
  return response.json();
}).then((data) => {
  container.replaceChildren();
  if (!data.configured) {
    paragraph('Informations à compléter', 'Cette version de démonstration ne contient pas encore les informations légales validées par l’entreprise.');
    return;
  }
  const entries = container.dataset.page === 'legal'
    ? [['Éditeur', data.editor], ['Publication', data.director], ['Contact', data.contact], ['Hébergement', data.host]]
    : [['Responsable du traitement', data.editor], ['Contact pour vos droits', data.privacyContact], ['Finalités et bases légales', data.purposes], ['Destinataires', data.recipients], ['Conservation', data.retention], ['Vos droits', data.rights], ['Réclamation', data.authority]];
  entries.forEach(([title, value]) => paragraph(title, value));
}).catch(() => {
  container.textContent = 'Les informations sont temporairement indisponibles.';
});
