'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { builtinModules } = require('node:module');
const asar = require('@electron/asar');

const ROOT_DIR = path.resolve(__dirname, '..');
const RESOURCES_DIR = path.join(ROOT_DIR, 'dist', 'win-unpacked', 'resources');
const ASAR_PATH = path.join(RESOURCES_DIR, 'app.asar');
const UNPACKED_DIR = path.join(RESOURCES_DIR, 'app.asar.unpacked');

const NODE_BUILTINS = new Set([
  ...builtinModules,
  ...builtinModules.map((m) => (m.startsWith('node:') ? m : `node:${m}`)),
  'electron'
]);

function normalizeAsarPath(p) {
  return p.split('\\').join('/');
}

function getPackageName(specifier) {
  if (specifier.startsWith('@')) {
    const parts = specifier.split('/');
    return parts.length >= 2 ? `${parts[0]}/${parts[1]}` : specifier;
  }
  return specifier.split('/')[0];
}

function walkFiles(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(full, out);
    } else {
      out.push(full);
    }
  }
  return out;
}

function main() {
  if (!fs.existsSync(ASAR_PATH)) {
    console.error(`[verify:asar] GAGAL: Tidak menemukan ${ASAR_PATH}`);
    process.exit(1);
  }

  const rawFiles = asar.listPackage(ASAR_PATH);
  const rawByNormalized = new Map();
  for (const rf of rawFiles) {
    rawByNormalized.set(normalizeAsarPath(rf), rf);
  }
  const normalizedSet = new Set(rawByNormalized.keys());

  const errors = [];

  // 1. Pastikan entrypoint utama hasil build tersedia
  for (const requiredFile of [
    '/out/main/index.js',
    '/out/preload/index.js',
    '/out/renderer/index.html'
  ]) {
    if (!normalizedSet.has(requiredFile)) {
      errors.push(`File entrypoint hilang dari app.asar: ${requiredFile}`);
    }
  }

  // 2. Pastikan semua require() eksternal di out/main/index.js tersedia di app.asar/node_modules
  const externalRequires = new Set();
  if (rawByNormalized.has('/out/main/index.js')) {
    const mainRaw = rawByNormalized.get('/out/main/index.js').replace(/^[\\/]/, '');
    const mainCode = asar.extractFile(ASAR_PATH, mainRaw).toString('utf8');
    const reqRegex = /require\((['"`])([^'"`]+)\1\)/g;
    let match;
    while ((match = reqRegex.exec(mainCode)) !== null) {
      const target = match[2];
      if (target.startsWith('.') || target.startsWith('/')) continue;
      if (NODE_BUILTINS.has(target)) continue;
      const pkgName = getPackageName(target);
      externalRequires.add(pkgName);
      const pkgJsonAsarPath = `/node_modules/${pkgName}/package.json`;
      if (!normalizedSet.has(pkgJsonAsarPath)) {
        errors.push(`Modul yang di-require oleh out/main/index.js tidak ditemukan di app.asar: ${pkgName}`);
      }
    }
  }

  // 3. Audit setiap package.json di app.asar/node_modules agar tidak ada transitive dependency yang hilang
  const pkgJsonPaths = [...normalizedSet].filter(
    (p) => p.startsWith('/node_modules/') && p.endsWith('/package.json')
  );

  for (const pkgPath of pkgJsonPaths) {
    const rawKey = rawByNormalized.get(pkgPath).replace(/^[\\/]/, '');
    let pkg;
    try {
      pkg = JSON.parse(asar.extractFile(ASAR_PATH, rawKey).toString('utf8'));
    } catch {
      continue;
    }

    const pkgDir = pkgPath.slice(0, -'/package.json'.length);
    const deps = Object.keys(pkg.dependencies || {});
    for (const dep of deps) {
      // Cek resolusi Node.js dari direktori paket naik ke ancestor node_modules
      let cur = pkgDir;
      let found = false;
      while (cur.startsWith('/node_modules')) {
        if (normalizedSet.has(`${cur}/node_modules/${dep}/package.json`)) {
          found = true;
          break;
        }
        const idx = cur.lastIndexOf('/node_modules/');
        if (idx === 0) {
          if (normalizedSet.has(`/node_modules/${dep}/package.json`)) {
            found = true;
          }
          break;
        }
        if (idx < 0) break;
        cur = cur.slice(0, idx);
      }
      if (!found && normalizedSet.has(`/node_modules/${dep}/package.json`)) {
        found = true;
      }
      if (!found) {
        errors.push(`Transitive dependency hilang di app.asar: "${dep}" (dibutuhkan oleh ${pkgDir})`);
      }
    }
  }

  // 4. Pastikan modul native @node-rs/argon2 (*.node) ter-unpack di app.asar.unpacked
  const unpackedFiles = walkFiles(UNPACKED_DIR).map((f) =>
    path.relative(UNPACKED_DIR, f).split('\\').join('/')
  );
  const argonNodeBinaries = unpackedFiles.filter(
    (f) => f.includes('argon2') && f.endsWith('.node')
  );
  if (argonNodeBinaries.length === 0) {
    errors.push('Binary native @node-rs/argon2 (*.node) tidak ditemukan di app.asar.unpacked!');
  }

  const sizeMb = (fs.statSync(ASAR_PATH).size / (1024 * 1024)).toFixed(2);
  console.log(`[verify:asar] app.asar: ${sizeMb} MB (${rawFiles.length} entri)`);
  console.log(`[verify:asar] External require di main: ${[...externalRequires].sort().join(', ') || '(none)'}`);
  console.log(`[verify:asar] Paket diaudit di app.asar/node_modules: ${pkgJsonPaths.length}`);
  console.log(`[verify:asar] Binary native unpacked: ${argonNodeBinaries.join(', ') || '(none)'}`);

  if (errors.length > 0) {
    console.error('\n[verify:asar] GAGAL — Ditemukan masalah packaging:');
    for (const err of errors) {
      console.error(`  - ${err}`);
    }
    process.exit(1);
  }

  console.log('[verify:asar] OK — Semua dependensi dan binary native terverifikasi bersih.');
}

main();
