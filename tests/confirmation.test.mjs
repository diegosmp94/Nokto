import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const script = readFileSync(new URL('../public/compte.js', import.meta.url), 'utf8').replace(/^import .*;/, '');
for (const [hash, expected] of [['#access_token=example&type=signup', /Connectez-vous/], ['#error=access_denied', /invalide/], ['', /Connectez-vous/]]) {
  test('Confirmation sans code ' + hash, () => {
    const panel = {};
    let cleaned;
    runInNewContext(script, {
      URLSearchParams, location: { search: '?mode=verify', hash, pathname: '/compte.html' },
      document: { querySelector: () => panel },
      history: { replaceState: (_, title, path) => { cleaned = path; } }
    });
    assert.equal(cleaned, '/compte.html');
    assert.match(panel.textContent, expected);
  });
}

test('Le lien direct de récupération vérifie le compte avant de présenter le formulaire', async () => {
  const panel = { replaceChildren(form) { this.form = form; } };
  const user = { id: 'test', email: 'test@example.org' };
  const auth = {
    getUser: async token => { assert.equal(token, 'example'); return { data: { user } }; },
    setSession: async () => ({ data: { session: { user } } })
  };
  await runInNewContext(script, {
    URLSearchParams, location: { search: '?mode=recovery', hash: '#type=recovery&access_token=example&refresh_token=sample', pathname: '/compte.html' },
    document: { querySelector: () => panel, createElement: tag => ({ tag, append() {}, addEventListener() {} }) },
    history: { replaceState() {} }, recoveryAuth: () => auth
  });
  assert.equal(panel.form?.tag, 'form');
});
