import { api } from './api-client.js';

const form = document.querySelector('#signup-form');
const status = document.querySelector('#signup-status');
const submit = document.querySelector('#signup-submit');
const company = document.querySelector('#company-fields');
const tradeOptions = document.querySelector('#trade-options');
const tradesFieldset = document.querySelector('#trades');
const optionalLabel = document.querySelector('#trades-optional');
const kindInputs = [...form.querySelectorAll('input[name="kind"]')];

function showStatus(message, type = '') {
  status.className = type;
  status.textContent = message;
}

function selectedKind() {
  return kindInputs.find(input => input.checked)?.value || 'particulier';
}

function refreshKind() {
  const professional = selectedKind() === 'professionnel';
  company.hidden = !professional;
  for (const input of company.querySelectorAll('input')) {
    input.required = professional;
    input.disabled = !professional;
  }
  optionalLabel.textContent = professional ? '(obligatoire)' : '(facultatif)';
}

kindInputs.forEach(input => input.addEventListener('change', refreshKind));
refreshKind();

async function loadTrades() {
  try {
    const categories = await api('/categories');
    const fragment = document.createDocumentFragment();
    for (const category of categories) {
      const label = document.createElement('label');
      label.className = 'trade-option';
      const input = document.createElement('input');
      input.type = 'checkbox'; input.name = 'trades'; input.value = category;
      input.addEventListener('change', () => {
        const selected = tradeOptions.querySelectorAll('input:checked');
        if (selected.length > 8) { input.checked = false; showStatus('Sélectionnez huit métiers au maximum.', 'error'); }
        else if (status.className === 'error') showStatus('');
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

function showCreatedAccount(email, kind) {
  const panel = document.createElement('section');
  panel.className = 'signup-success';
  const heading = document.createElement('h2');
  heading.textContent = 'Compte créé';
  const message = document.createElement('p');
  message.textContent = `Un lien de vérification a été demandé pour ${email}. Ouvrez-le pour activer votre compte.${kind === 'professionnel' ? ' Le profil professionnel sera publié après vérification des informations.' : ''}`;
  const resend = document.createElement('button');
  resend.type = 'button'; resend.className = 'button secondary small'; resend.textContent = 'Renvoyer le lien';
  resend.addEventListener('click', async () => {
    resend.disabled = true;
    try { await api('/resend-verification', 'POST', { email }); showStatus('Si le compte n’est pas encore vérifié, un nouveau lien lui sera envoyé.', 'success'); }
    catch (error) { showStatus(error.message || 'Le lien n’a pas pu être envoyé.', 'error'); }
    finally { resend.disabled = false; }
  });
  panel.append(heading, message, resend, status);
  form.replaceChildren(panel);
}

form.addEventListener('submit', async event => {
  event.preventDefault();
  showStatus('');
  if (!form.reportValidity()) return;
  const data = Object.fromEntries(new FormData(form));
  if (data.password !== data.passwordConfirm) { showStatus('Les mots de passe ne correspondent pas.', 'error'); return; }
  const trades = [...tradeOptions.querySelectorAll('input:checked')].map(input => input.value);
  if (selectedKind() === 'professionnel' && trades.length === 0) { showStatus('Choisissez au moins un métier proposé.', 'error'); return; }
  if (trades.length > 8) { showStatus('Sélectionnez huit métiers au maximum.', 'error'); return; }

  submit.disabled = true;
  try {
    const result = await api('/register', 'POST', {
      name: data.name.trim(), city: data.city.trim(), email: data.email.trim(), password: data.password,
      kind: selectedKind(), businessName: data.businessName?.trim() || '',
      businessAddress: data.businessAddress?.trim() || '', siret: data.siret?.replace(/\s/g, '') || '', trades
    });
    if (result.member?.verified) { location.assign('/espace.html'); return; }
    showCreatedAccount(data.email.trim(), selectedKind());
  } catch (error) {
    showStatus(error.message || 'La création du compte a échoué. Réessayez.', 'error');
    submit.disabled = false;
  }
});

loadTrades();
