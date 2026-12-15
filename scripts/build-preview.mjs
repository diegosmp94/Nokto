import { mkdir, rm, copyFile, cp } from 'node:fs/promises';
const dist = new URL('../dist/', import.meta.url);
await rm(dist, { recursive:true, force:true });
await mkdir(dist, { recursive:true });
for (const file of ['index.html','preview.css','preview.js']) {
  await copyFile(new URL('../preview/' + file, import.meta.url), new URL(file, dist));
}
for (const file of ['styles.css','design.css','category-icons.js']) {
  await copyFile(new URL('../public/' + file, import.meta.url), new URL(file, dist));
}
await cp(new URL('../public/assets/', import.meta.url), new URL('assets/', dist), { recursive:true });
console.log('Aperçu statique créé dans dist/.');
