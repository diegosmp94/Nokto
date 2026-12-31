import { api } from './api-client.js';

const form = document.querySelector('#signup-form');
if (!form) throw new Error('Formulaire d’inscription introuvable.');
const status = document.querySelector('#signup-status');
const submit = document.querySelector('#signup-submit');
const tradeOptions = document.querySelector('#trade-options');
const kind = form.dataset.signupKind === 'professionnel' ? 'professionnel' : 'particulier';

function showStatus(message, type = '') {
  status.className = type;
  status.textContent = message;
}

async function loadTrades() {
  if (kind !== 'professionnel') return;
  try {
    const categories = await api('/categories');
    const fragment = document.createDocumentFragment();
    for (const category of categories) {
      const label = document.createElement('label');
      label.className = 'trade-option';
      const input = document.createElement('input');
      input.type = 'checkbox'; input.name = 'trades'; input.value = category;
      input.addEventListener('change', () => {
        if (tradeOptions.querySelectorAll('input:checked').length > 8) {
          input.checked = false;
          showStatus('Sélectionnez huit métiers au maximum.', 'error');
        } else if (status.className === 'error') showStatus('');
      });
      label.append(input, document.createTextNode(category));
      fragment.append(label);
    }
    tradeOptions.replaceChildren(fragment);
  } catch {
    tradeOptions.textContent = 'Les métiers ne sont pas disponibles pour le moment. Rechargez la page pour réessayer.';
    submit.disabled = true;
  }
}

function showCreatedAccount(email) {
  const panel = document.createElement('section');
  panel.className = 'signup-success';
  const heading = document.createElement('h2');
  heading.textContent = 'Vérifiez votre boîte e-mail';
  const message = document.createElement('p');
  message.textContent = kind === 'professionnel'
    ? `Si cette adresse est nouvelle, un lien de confirmation sera envoyé à ${email}. Après confirmation, votre dossier restera en attente de vérification par un administrateur. Vous ne pourrez proposer vos services qu’après approbation.`
    : `Si cette adresse est nouvelle, un lien de confirmation sera envoyé à ${email}. Ouvrez-le pour activer votre compte particulier.`;
  const resend = document.createElement('button');
  resend.type = 'button'; resend.className = 'button secondary small'; resend.textContent = 'Renvoyer le lien';
  resend.addEventListener('click', async () => {
    resend.disabled = true;
    try {
      await api('/resend-verification', 'POST', { email });
      showStatus('Si le compte n’est pas encore vérifié, un nouveau lien lui sera envoyé.', 'success');
    } catch (error) {
      showStatus(error.message || 'Le lien n’a pas pu être envoyé.', 'error');
    } finally { resend.disabled = false; }
  });
  const signin = document.createElement('a');
  signin.href = '/?action=signin';
  signin.textContent = 'Déjà inscrit ? Se connecter';
  panel.append(heading, message, resend, signin, status);
  form.replaceChildren(panel);
}

form.addEventListener('submit', async event => {
  event.preventDefault();
  showStatus('');
  if (!form.reportValidity()) return;

  const data = Object.fromEntries(new FormData(form));
  const trades = kind === 'professionnel'
    ? [...tradeOptions.querySelectorAll('input:checked')].map(input => input.value)
    : [];
  if (kind === 'professionnel' && trades.length === 0) {
    showStatus('Choisissez au moins un métier proposé.', 'error');
    return;
  }
  if (trades.length > 8) {
    showStatus('Sélectionnez huit métiers au maximum.', 'error');
    return;
  }

  submit.disabled = true;
  try {
    const result = await api('/register', 'POST', kind === 'professionnel' ? {
      kind,
      name: data.name.trim(),
      city: data.city.trim(),
      businessName: data.businessName.trim(),
      businessAddress: data.businessAddress.trim(),
      siret: data.siret.replace(/\s/g, ''),
      trades,
      email: data.email.trim(),
      password: data.password,
    } : {
      kind,
      email: data.email.trim(),
      password: data.password,
    });
    if (result.member?.verified) { location.assign('/espace.html'); return; }
    showCreatedAccount(data.email.trim());
  } catch (error) {
    showStatus(error.message || 'La création du compte a échoué. Réessayez.', 'error');
    submit.disabled = false;
  }
});

loadTrades();
