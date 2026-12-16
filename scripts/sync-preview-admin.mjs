import { readFile, writeFile } from 'node:fs/promises';
const source = await readFile(new URL('../public/admin.html', import.meta.url), 'utf8');
const preview = source.replace('data-mode="live"', 'data-mode="demo"')
  .replace('  <script src="/telemetry.js" defer></script>\n','')
  .replaceAll('./assets/', '../public/assets/')
  .replace('href="./studio-console.css"', 'href="../public/studio-console.css"')
  .replace('href="./mobile.css"', 'href="../public/mobile.css"')
  .replace('src="./mobile-ui.js"', 'src="../public/mobile-ui.js"')
  .replaceAll('href="./"', 'href="./index.html"')
  .replace('<script src="./admin.js" defer></script>',
    '<script src="./admin-demo.js" defer></script>\n  <script src="../public/admin.js" defer></script>');
await writeFile(new URL('../preview/admin.html', import.meta.url), preview);
const workspace = await readFile(new URL('../public/espace.html', import.meta.url), 'utf8');
const workspacePreview = workspace.replace('data-mode="live"', 'data-mode="demo"')
  .replace('  <script src="/telemetry.js" defer></script>\n','')
  .replaceAll('href="/"','href="./index.html"')
  .replaceAll('href="/assets/','href="../public/assets/')
  .replaceAll('src="/assets/','src="../public/assets/')
  .replace('href="/studio-member.css"','href="../public/studio-member.css"')
  .replace('href="/pricing.css"','href="../public/pricing.css"')
  .replace('href="/mobile.css"','href="../public/mobile.css"')
  .replace('src="/mobile-ui.js"','src="../public/mobile-ui.js"')
  .replace('<script src="/workspace.js" defer></script>',
    '<script src="./workspace-demo.js" defer></script>\n  <script src="../public/workspace.js" defer></script>');
await writeFile(new URL('../preview/espace.html', import.meta.url), workspacePreview);
const pricing = await readFile(new URL('../public/prix.html', import.meta.url), 'utf8');
await writeFile(new URL('../preview/prix.html', import.meta.url), pricing.replace('data-mode="live"','data-mode="demo"')
  .replace('href="./"','href="./index.html"').replaceAll('./assets/','../public/assets/')
  .replaceAll('href="./','href="../public/').replace('href="../public/index.html"','href="./index.html"')
  .replace('href="../public/espace.html#provider/home"','href="./espace.html#provider/home"')
  .replace('src="./prix.js"','src="../public/prix.js"')
  .replace('src="./mobile-ui.js"','src="../public/mobile-ui.js"'));
