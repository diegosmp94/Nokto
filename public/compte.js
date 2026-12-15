'use strict';
const params = new URLSearchParams(location.hash.slice(1));
const purpose = params.has('verify') ? 'verify' : params.has('reset') ? 'reset' : '';
const token = purpose ? params.get(purpose) : '';
history.replaceState(null, '', location.pathname);
const container = document.querySelector('#account-action');
const status = document.querySelector('#account-status');
if (!purpose || !/^[a-f0-9]{64}$/.test(token || '')) {
  container.textContent = 'Ce lien est invalide. Demandez un nouveau lien depuis votre compte.';
} else {
  const form = document.createElement('form');
  form.className = 'stack';
  const heading = document.createElement('h2');
  heading.textContent = purpose === 'verify' ? 'Confirmer mon adresse e-mail' : 'Choisir un nouveau mot de passe';
  form.append(heading);
  let password, confirmation;
if (purpose === 'reset' || purpose === 'verify') {
    for (const labelText of purpose === 'reset' ? ['Nouveau mot de passe', 'Confirmer le mot de passe'] : ['Mot de passe choisi à l’inscription']) {
      const label = document.createElement('label');
      label.textContent = labelText;
      const input = document.createElement('input');
      input.type = 'password'; input.required = true; input.minLength = 12; input.maxLength = 128; input.autocomplete = purpose === 'reset' ? 'new-password' : 'current-password';
      label.append(input); form.append(label);
      if (!password) password = input; else confirmation = input;
    }
  }
  const button = document.createElement('button');
  button.className = 'button'; button.type = 'submit';
  button.textContent = purpose === 'verify' ? 'Confirmer mon adresse' : 'Enregistrer le mot de passe';
  form.append(button); container.append(form);
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (confirmation && password.value !== confirmation.value) { status.textContent = 'Les mots de passe ne correspondent pas.'; return; }
    button.disabled = true; status.textContent = '';
    try {
      const response = await fetch('/api/' + purpose, {
        method:'POST', headers:{ 'Content-Type':'application/json' },
        body:JSON.stringify({ token, password:password?.value })
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      container.replaceChildren();
      status.textContent = purpose === 'verify' ? 'Votre adresse e-mail est vérifiée.' : 'Votre mot de passe a été modifié. Reconnectez-vous.';
    } catch (error) { status.textContent = error.message || 'Une erreur est survenue.'; button.disabled = false; }
  });
}
