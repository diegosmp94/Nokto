import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir, access } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

test('les pages publiques et les aperçus utilisent la nouvelle identité', async () => {
  for (const directory of ['public', 'preview']) {
    const pages = (await readdir(directory)).filter(name => name.endsWith('.html'));
    for (const page of pages) {
      const file = resolve(directory, page);
      const html = await readFile(file, 'utf8');
      assert.doesNotMatch(html, /NOKTO|nokto-mark\.svg/, file);
      assert.match(html, /Mon intervenant/, file);
      for (const match of html.matchAll(/(?:src|href)="([^"]*mon-intervenant-mark\.svg)"/g)) {
        const path = match[1].startsWith('/')
          ? resolve('public', '.' + match[1])
          : resolve(dirname(file), match[1]);
        await access(path);
      }
    }
  }
  const mark = await readFile('public/assets/mon-intervenant-mark.svg', 'utf8');
  assert.match(mark, /<title>Mon intervenant<\/title>/);
});
