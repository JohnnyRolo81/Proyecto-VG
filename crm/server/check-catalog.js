// Verifica la regla del proyecto: todo elemento de la interfaz está registrado en catalog.js,
// se usa en el cliente (<Show id="ui.…">) y tiene sus textos en español e inglés.
// Uso: npm run check   (falla con código 1)   ·   node check-catalog.js --warn   (solo avisa)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CATALOG } from './catalog.js';

const warnOnly = process.argv.includes('--warn');
const clientSrc = fileURLToPath(new URL('../client/src', import.meta.url));
if (!fs.existsSync(clientSrc)) { console.log('check-catalog: no hay carpeta client/src, nada que revisar.'); process.exit(0); }

const files = fs.readdirSync(clientSrc).filter((f) => /\.jsx?$/.test(f));
const read = (f) => fs.readFileSync(path.join(clientSrc, f), 'utf8');
const i18n = fs.existsSync(path.join(clientSrc, 'i18n.jsx')) ? read('i18n.jsx') : '';

const uiKeys = CATALOG.filter((p) => p.kind === 'ui').map((p) => p.key);
const used = new Set();
for (const f of files.filter((x) => x !== 'i18n.jsx')) {
  // Se ignoran los comentarios (los ejemplos de la documentación no cuentan como uso real).
  const code = read(f).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  for (const m of code.matchAll(/(['"`])(ui\.[A-Za-z0-9_.]+)\1/g)) used.add(m[2]);
}
const count = (needle) => i18n.split(needle).length - 1;

const problems = [];
for (const k of used) if (!uiKeys.includes(k)) problems.push(`Elemento "${k}" usado en el cliente pero NO registrado en server/catalog.js`);
for (const k of uiKeys) if (!used.has(k)) problems.push(`Elemento "${k}" registrado en el catálogo pero no se usa en el cliente (¿falta <Show id="${k}">?)`);
for (const p of CATALOG) {
  if (count(`'perm.${p.key}'`) < 2) problems.push(`Faltan los textos 'perm.${p.key}' en i18n.jsx (es y en)`);
}
for (const g of new Set(CATALOG.map((p) => p.group))) {
  if (count(`'grp.${g}'`) < 2) problems.push(`Faltan los textos 'grp.${g}' en i18n.jsx (es y en)`);
}

if (problems.length) {
  console.error(`\n⚠ Regla de control de acceso incumplida (${problems.length}):`);
  problems.forEach((p) => console.error(`  - ${p}`));
  console.error('Ver instrucciones en server/catalog.js\n');
  process.exit(warnOnly ? 0 : 1);
}
console.log(`✓ Catálogo de acceso OK: ${CATALOG.length} elementos (${uiKeys.length} de interfaz), todos registrados, usados y traducidos.`);
