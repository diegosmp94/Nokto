import { api, supabase } from './api-client.js';

const signup = location.pathname.startsWith('/inscription');
const privatePage = ['/espace.html', '/admin-professionnels.html'].includes(location.pathname);
const home = ['/', '/index.html'].includes(location.pathname);
let lastUser;

function update(event, session) {
  const id = session?.user?.id ?? null;
  const previous = lastUser;
  lastUser = id;
  if (signup && id) {
    // Check the application profile before redirecting an existing member.
    api('/me').then(({ member }) => {
      if (lastUser === id && member?.verified) location.replace('/espace.html');
    }).catch(() => {});
    return;
  }
  if (previous === undefined || previous === id) return;
  if (privatePage || (home && previous)) location.replace(home ? '/' : location.href);
  else if (home && id && event === 'SIGNED_IN') {
    // Local sign-in already has its own continuation (e.g. opening a job).
    window.dispatchEvent(new Event('member-session-ready'));
  }
}

supabase.auth.onAuthStateChange((event, session) => {
  // Leave the auth callback before making another Supabase request.
  setTimeout(() => update(event, session), 0);
});

window.addEventListener('pageshow', event => {
  if (event.persisted) location.reload();
});
