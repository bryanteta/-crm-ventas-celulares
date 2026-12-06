#!/usr/bin/env node
// Extracts the web assets (assets/www) of published APKs from the lunivo-updates
// branch so tests/upgrade-apk-ui.cjs can open them and then update to the current
// assets. Each APK is checked against the sha256 of its lunivo-update.json, the
// same check AppUpdater makes on the phone.
//
//   git fetch origin lunivo-updates
//   node scripts/extract-upgrade-apks.cjs                 1.7.0 and 1.7.33
//   node scripts/extract-upgrade-apks.cjs 1.7.20 1.7.33   other versions
//   node scripts/extract-upgrade-apks.cjs --download      same files from raw.githubusercontent.com,
//                                                        the URL AppUpdater uses (no branch fetch)
//
// Environment:
//   LUNIVO_UPDATES_REF       git ref of the release branch (default origin/lunivo-updates)
//   LUNIVO_UPDATES_URL       base URL for --download (default the lunivo-updates branch on GitHub)
//   LUNIVO_UPGRADE_APK_DIR   output folder (default <tmp>/lunivo-upgrade-apks)
'use strict';
const { execFileSync } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');

// 1.7.0 is the oldest APK on the release branch; 1.7.33 is the last one published
// before 1.7.34. Together they cover the longest and the most common update.
const DEFAULT_VERSIONS = ['1.7.0', '1.7.33'];
const repo = path.resolve(__dirname, '..');
const ref = process.env.LUNIVO_UPDATES_REF || 'origin/lunivo-updates';
const out = process.env.LUNIVO_UPGRADE_APK_DIR || path.join(os.tmpdir(), 'lunivo-upgrade-apks');

const base =
  process.env.LUNIVO_UPDATES_URL ||
  'https://raw.githubusercontent.com/bryanteta/-crm-ventas-celulares/lunivo-updates';
const args = process.argv.slice(2);
const download = args.includes('--download');

async function blob(file) {
  if (!download)
    return execFileSync('git', ['show', `${ref}:${file}`], { cwd: repo, maxBuffer: 64 * 1024 * 1024 });
  const response = await fetch(`${base}/${file}`);
  if (!response.ok) throw Error(`${file}: HTTP ${response.status}`);
  return Buffer.from(await response.arrayBuffer());
}

// Minimal ZIP reader (stored and deflate entries) so extraction works the same on
// Linux and Windows without an unzip binary. APKs are ordinary ZIP files.
function unzip(buffer, prefix) {
  let end = buffer.length - 22;
  while (end >= 0 && buffer.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0) throw Error('APK sin directorio central');
  const count = buffer.readUInt16LE(end + 10);
  let at = buffer.readUInt32LE(end + 16);
  const files = [];
  for (let i = 0; i < count; i++) {
    if (buffer.readUInt32LE(at) !== 0x02014b50) throw Error('Directorio central inválido');
    const method = buffer.readUInt16LE(at + 10),
      compressed = buffer.readUInt32LE(at + 20),
      size = buffer.readUInt32LE(at + 24),
      nameLength = buffer.readUInt16LE(at + 28),
      extraLength = buffer.readUInt16LE(at + 30),
      commentLength = buffer.readUInt16LE(at + 32),
      local = buffer.readUInt32LE(at + 42),
      name = buffer.toString('utf8', at + 46, at + 46 + nameLength);
    at += 46 + nameLength + extraLength + commentLength;
    if (!name.startsWith(prefix) || name.endsWith('/')) continue;
    const start = local + 30 + buffer.readUInt16LE(local + 26) + buffer.readUInt16LE(local + 28),
      raw = buffer.subarray(start, start + compressed);
    const data = method === 0 ? raw : method === 8 ? zlib.inflateRawSync(raw) : null;
    if (!data) throw Error(`${name}: compresión ${method} no admitida`);
    if (data.length !== size) throw Error(`${name}: tamaño ${data.length} distinto de ${size}`);
    files.push([name, data]);
  }
  return files;
}

async function extract(version) {
  const manifest = JSON.parse((await blob(`v${version}/lunivo-update.json`)).toString('utf8'));
  if (manifest.versionName !== version)
    throw Error(`v${version}: lunivo-update.json dice ${manifest.versionName}`);
  const apk = await blob(`v${version}/lunivo-${version}-release.apk`);
  const sha = crypto.createHash('sha256').update(apk).digest('hex');
  if (sha !== manifest.sha256) throw Error(`v${version}: sha256 ${sha} no coincide con ${manifest.sha256}`);
  const target = path.join(out, version);
  fs.rmSync(target, { recursive: true, force: true });
  for (const [name, data] of unzip(apk, 'assets/www/')) {
    const file = path.resolve(target, name.slice('assets/www/'.length));
    if (!file.startsWith(target + path.sep)) throw Error(`v${version}: ruta fuera de destino ${name}`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, data);
  }
  if (!fs.existsSync(path.join(target, 'index.html')))
    throw Error(`v${version}: el APK no trae assets/www/index.html`);
  console.log(
    `${version}: ${fs.readdirSync(target).length} entradas en ${target} (sha256 ${sha.slice(0, 12)}…)`
  );
}

const versions = args.filter((arg) => arg !== '--download');
(async () => {
  for (const version of versions.length ? versions : DEFAULT_VERSIONS) await extract(version);
})().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
