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
