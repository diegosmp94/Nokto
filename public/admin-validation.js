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
  approve.addEventListener('click', () => decide(item.id, 'approved', '', approve, reject));
  reject.addEventListener('click', () => decide(item.id, 'rejected', reason.value.trim(), approve, reject));
  actions.append(reasonLabel, approve, reject);
  card.append(title, details, actions);
  return card;
}

async function loadQueue() {
  showStatus('Chargement des dossiers…');
  try {
    const result = await api('/admin/providers/pending');
    list.replaceChildren();
    if (!result.items.length) {
      const empty = document.createElement('p'); empty.className = 'pending-empty';
      empty.textContent = 'Aucun dossier professionnel en attente.'; list.append(empty);
    } else list.append(...result.items.map(makeCard));
    showStatus(`${result.items.length} dossier${result.items.length > 1 ? 's' : ''} en attente.`);
  } catch (error) {
    if (/administrateur|autorisé/i.test(error.message)) showGate('denied', error.message);
    else showStatus(error.message || 'Impossible de charger les dossiers.', 'error');
  }
}

async function decide(id, decision, reason, approve, reject) {
  if (decision === 'rejected' && reason.length < 10) {
    showStatus('Le motif de refus doit contenir au moins 10 caractères.', 'error');
    return;
  }
  if (decision === 'approved' && !window.confirm('Confirmer la validation de ce professionnel ?')) return;
  approve.disabled = true; reject.disabled = true;
  try {
    await api(`/admin/providers/${id}/decision`, 'POST', { decision, reason });
    showStatus(decision === 'approved' ? 'Le professionnel a été validé.' : 'Le dossier a été refusé.');
    await loadQueue();
  } catch (error) {
    showStatus(error.message || 'La décision n’a pas pu être enregistrée.', 'error');
    approve.disabled = false; reject.disabled = false;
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

document.querySelector('#admin-refresh').addEventListener('click', loadQueue);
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
    identity.textContent = 'Compte administrateur vérifié';
    await loadQueue();
  } catch (error) {
    if (/administrateur|autorisé/i.test(error.message)) showGate('denied', error.message);
    else showGate('login', error.message || 'Connectez-vous pour continuer.');
  }
}

initialize();
