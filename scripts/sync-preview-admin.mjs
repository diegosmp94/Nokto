import { readFile, writeFile } from 'node:fs/promises';
const source = await readFile(new URL('../public/admin.html', import.meta.url), 'utf8');
const preview = source.replace('data-mode="live"', 'data-mode="demo"')
  .replaceAll('./assets/', '../public/assets/')
  .replace('href="./admin.css"', 'href="../public/admin.css"')
  .replaceAll('href="./"', 'href="./index.html"')
  .replace('<script src="./admin.js" defer></script>',
    '<script src="./admin-demo.js" defer></script>\n  <script src="../public/admin.js" defer></script>');
await writeFile(new URL('../preview/admin.html', import.meta.url), preview);
