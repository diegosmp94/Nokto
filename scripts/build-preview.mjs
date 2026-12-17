import { mkdir, rm, copyFile, cp, readFile, writeFile } from 'node:fs/promises';
const dist = new URL('../dist/', import.meta.url);
await rm(dist, { recursive:true, force:true });
await mkdir(dist, { recursive:true });
const html = await readFile(new URL('../preview/index.html', import.meta.url), 'utf8');
await writeFile(new URL('index.html', dist), html.replaceAll('../public/', ''));
const admin = await readFile(new URL('../preview/admin.html', import.meta.url), 'utf8');
await writeFile(new URL('admin.html', dist), admin.replaceAll('../public/', ''));
const workspace = await readFile(new URL('../preview/espace.html', import.meta.url), 'utf8');
await writeFile(new URL('espace.html', dist), workspace.replaceAll('../public/', ''));
const pricing = await readFile(new URL('../preview/prix.html', import.meta.url), 'utf8');
await writeFile(new URL('prix.html', dist), pricing.replaceAll('../public/', ''));
const previewJs=await readFile(new URL('../preview/preview.js',import.meta.url),'utf8');
await writeFile(new URL('preview.js',dist),previewJs.replaceAll('../public/','./'));
for (const file of ['preview-ui.css','admin-demo.js','workspace-demo.js']) {
  await copyFile(new URL('../preview/' + file, import.meta.url), new URL(file, dist));
}
for (const file of ['mobile.css','mobile-ui.js','experience.css','trade-rail.js','base-layout.css','market-design.css','category-icons.js','studio-console.css','admin.js','studio-member.css','workspace.js','operations-ui.js',
  'discovery-core.js','discovery-map.js','pricing.css','prix.js','quote-core.js','quote-ui.js','quote-examples.js']) {
  await copyFile(new URL('../public/' + file, import.meta.url), new URL(file, dist));
}
await cp(new URL('../public/assets/', import.meta.url), new URL('assets/', dist), { recursive:true });
console.log('Aperçu statique créé dans dist/.');
