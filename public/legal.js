'use strict';
import { api } from './api-client.js';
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
api('/legal').then((data) => {
  container.replaceChildren();
  if (!data.configured) {
    paragraph('Informations de l’éditeur', 'Les informations légales de l’entreprise ne sont pas encore publiées. Pour toute question, contactez le service d’assistance.');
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

