import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

function sessionPage(pathname) {
  const script = readFileSync(new URL('../public/session-sync.js', import.meta.url), 'utf8').replace(/^import .*;/, '');
  const actions = [];
  let change;
  const location = { pathname, href:pathname, replace: url => actions.push(url) };
  runInNewContext(script, {
    location, Event, setTimeout: fn => fn(),
    window: { addEventListener() {}, dispatchEvent: event => actions.push(event.type) },
    supabase: { auth: { onAuthStateChange: fn => { change = fn; } } },
    api: async () => ({member:{id:'a',verified:true}})
  });
  return { actions, change };
}

test('Une session renouvelée conserve la page, une déconnexion quitte la session', () => {
  const { change, actions } = sessionPage('/espace.html');
  change('INITIAL_SESSION', { user:{id:'a'} });
  change('TOKEN_REFRESHED', { user:{id:'a'} });
  assert.deepEqual(actions, []);
  change('SIGNED_OUT', null);
  assert.deepEqual(actions, ['/espace.html']);
});
test('Une inscription déjà confirmée renvoie à l’espace membre', async () => {
  const { change, actions } = sessionPage('/inscription.html');
  change('INITIAL_SESSION',{user:{id:'a'}});
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(actions, ['/espace.html']);
});
test('Une connexion depuis un autre onglet actualise l’accueil', () => {
  const { change, actions } = sessionPage('/');
  change('INITIAL_SESSION',null);
  change('SIGNED_IN',{user:{id:'a'}});
  assert.deepEqual(actions,['member-session-ready']);
});

test('Les erreurs de quota et de réseau se distinguent des identifiants invalides', () => {
  const script = readFileSync(new URL('../public/api-client.js', import.meta.url), 'utf8');
  const failure = runInNewContext(script.slice(script.indexOf('function authFailure'), script.indexOf('async function authenticatedMember')) + 'authFailure');
  assert.match(failure({status:429}, 'Identifiants incorrects').message, /Trop de demandes/);
  assert.match(failure({status:503}, 'Identifiants incorrects').message, /indisponible/);
  assert.match(failure({status:400}, 'Identifiants incorrects').message, /incorrects/);
});

test('Les deux modèles de compte conservent le lien unique de Supabase', () => {
  for (const name of ['confirmation','recovery']) {
    const html = readFileSync(new URL('../supabase/templates/' + name + '.html', import.meta.url), 'utf8');
    assert.match(html, /lang="fr"/);
    assert.match(html, /href="{{ .ConfirmationURL }}"/);
  }
});
