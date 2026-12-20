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
  const pages = {
    legal:[['Éditeur', data.editor], ['Publication', data.director], ['Contact', data.contact], ['Hébergement', data.host]],
    privacy:[['Responsable du traitement', data.editor], ['Contact pour vos droits', data.privacyContact], ['Finalités et bases légales', data.purposes], ['Destinataires', data.recipients], ['Conservation', data.retention], ['Vos droits', data.rights], ['Transferts hors Espace économique européen', data.transfers], ['Réclamation', data.authority]],
    platform:[['Rôle de Mon intervenant', data.platformRole], ['Classement des résultats', data.ranking], ['Modération', data.moderation], ['Réclamations', data.complaints], ['Conditions d’utilisation', data.terms], ['Conditions applicables aux professionnels', data.professionalTerms]]
  };
  const entries = pages[container.dataset.page] || [];
  entries.forEach(([title, value]) => paragraph(title, value));
}).catch(() => {
  container.textContent = 'Les informations sont temporairement indisponibles.';
});
