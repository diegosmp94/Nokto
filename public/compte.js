import { supabase, recoveryAuth, api } from './api-client.js';

const params = new URLSearchParams(location.search);
const purpose = params.get('mode');
const code = params.get('code');
const fragment = new URLSearchParams(location.hash.slice(1));
const failed = params.has('error') || fragment.has('error') || params.has('error_code') || fragment.has('error_code');
history.replaceState(null, '', location.pathname + (['forgot','resend'].includes(purpose) ? '?mode=' + purpose : ''));
const container = document.querySelector('#account-action');
const status = document.querySelector('#account-status');

function showPasswordForm(email, auth = supabase.auth) {
  const form = document.createElement('form');
  form.className = 'stack';
  const heading = document.createElement('h2');
  heading.textContent = 'Choisir un nouveau mot de passe';
  form.append(heading);
  if (email) {
    const account = document.createElement('p');
    account.textContent = 'Compte concerné : ' + email;
    form.append(account);
  }
  const password = document.createElement('input');
  password.type = 'password'; password.required = true; password.minLength = 12; password.maxLength = 128; password.autocomplete = 'new-password';
  const confirmation = document.createElement('input');
  confirmation.type = 'password'; confirmation.required = true; confirmation.minLength = 12; confirmation.maxLength = 128; confirmation.autocomplete = 'new-password';
  for (const [labelText, input] of [['Nouveau mot de passe (12 caractères minimum)', password], ['Confirmer le mot de passe', confirmation]]) {
    const label = document.createElement('label'); label.textContent = labelText; label.append(input); form.append(label);
  }
  const button = document.createElement('button'); button.className = 'button'; button.type = 'submit'; button.textContent = 'Enregistrer le mot de passe';
  form.append(button); container.replaceChildren(form);
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (password.value !== confirmation.value) { status.textContent = 'Les mots de passe ne correspondent pas.'; return; }
    button.disabled = true; status.textContent = '';
    try {
      const { error } = await auth.updateUser({ password: password.value });
      if (error) {
        if (error.status === 401 || error.code === 'session_not_found') {
          requestNewLink('Cette session a expiré.');
        } else {
          status.textContent = error.code === 'same_password' ? 'Choisissez un mot de passe différent du précédent.'
            : error.code === 'weak_password' ? 'Choisissez un mot de passe plus robuste.'
            : 'Modification impossible. Vérifiez votre connexion et réessayez.';
        }
        return;
      }
    } catch {
      status.textContent = 'Connexion interrompue. Réessayez.';
      return;
    } finally { button.disabled = false; }
    container.replaceChildren(); status.textContent = 'Votre mot de passe a été modifié. Vous pouvez vous connecter.';
  });
}

function requestNewLink(message, resend = false) {
  const form = document.createElement('form');
  form.className = 'stack';
  const label = document.createElement('label');
  label.textContent = 'Adresse e-mail';
  const email = document.createElement('input');
  email.type = 'email';
  email.autocomplete = 'email';
  email.required = true;
  label.append(email);
  const submit = document.createElement('button');
  submit.className = 'button';
  submit.textContent = 'Demander un nouveau lien';
  form.append(label, submit);
  container.replaceChildren(message, form);
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (submit.disabled) return;
    submit.disabled = true;
    status.textContent = 'Envoi en cours…';
    try {
      await api(resend ? '/resend-verification' : '/forgot', 'POST', { email: email.value.trim() });
      container.textContent = resend ? 'Si cette adresse attend une confirmation, vous recevrez un nouveau lien.' : 'Si un compte existe à cette adresse, vous recevrez un e-mail. Ouvrez uniquement le dernier lien reçu.';
      status.textContent = '';
    } catch (error) {
      status.textContent = error.message;
      submit.disabled = false;
    }
  });
}

async function initialize() {
  if (purpose === 'resend') {
    requestNewLink('Recevez un nouveau lien de confirmation pour votre inscription.', true);
    return;
  }
  if (purpose === 'forgot') {
    requestNewLink('Recevez un lien pour choisir un nouveau mot de passe.');
    return;
  }
  if (!['verify', 'recovery'].includes(purpose)) {
    container.textContent = 'Ce lien est invalide. Demandez un nouveau lien depuis votre compte.';
    return;
  }
  if (purpose === 'verify' && (failed || !code)) {
    const next = document.querySelector('#account-next');
    if (failed && next?.parentElement) {
      const resend = document.createElement('a');
      resend.href = '/compte.html?mode=resend';
      resend.textContent = 'Renvoyer le lien de confirmation';
      next.after(document.createElement('br'), resend);
    }
    container.textContent = failed
      ? 'Ce lien est invalide ou a déjà été utilisé. Essayez de vous connecter avant de demander un nouveau lien.'
      : 'Connectez-vous avec votre adresse e-mail et votre mot de passe pour accéder à votre espace.';
    return;
  }
  // Direct recovery emails carry a session in the fragment instead of a PKCE code.
  if (!failed && !code && purpose === 'recovery' && fragment.get('type') === 'recovery') {
    const access_token = fragment.get('access_token');
    const refresh_token = fragment.get('refresh_token');
    if (access_token && refresh_token) {
      const auth = recoveryAuth();
      const { data, error } = await auth.getUser(access_token);
      if (!error && data?.user?.email) {
        const result = await auth.setSession({ access_token, refresh_token });
        if (!result.error && result.data?.session?.user?.id === data.user.id) {
          showPasswordForm(data.user.email, auth);
          return;
        }
      }
    }
  }
  if (failed || !code) {
    requestNewLink(failed ? 'Ce lien est invalide, expiré ou déjà utilisé.' : 'Cette page ne contient pas de lien de réinitialisation valide.');
    return;
  }
  const { data, error } = await supabase.auth.exchangeCodeForSession(code);
  if (error || !data?.session) {
    if (purpose === 'recovery') requestNewLink('Ce lien ne fonctionne pas dans ce navigateur.');
    else container.textContent = 'Connexion automatique impossible. Essayez de vous connecter avec votre adresse e-mail et votre mot de passe. Si nécessaire, demandez un nouveau lien.';
    return;
  }
  const session = data.session;
  if (purpose === 'verify') {
    const next = document.querySelector('#account-next');
    next.href = '/espace.html';
    next.textContent = 'Accéder à mon espace';
    const kind = session.user?.user_metadata?.kind === 'professionnel' ? 'professionnel' : 'particulier';
    container.textContent = kind === 'professionnel'
      ? 'Votre adresse e-mail est vérifiée. Votre dossier professionnel attend maintenant la validation d’un administrateur. Vous pourrez proposer vos services après approbation.'
      : 'Votre adresse e-mail est vérifiée. Votre compte particulier est activé ; vous pouvez vous connecter.';
    return;
  }
  showPasswordForm(session.user.email);
}

initialize().catch(() => {
  container.textContent = 'Le lien n’a pas pu être traité. Demandez un nouveau lien depuis votre compte.';
});

