#!/usr/bin/env node
// Runs every interface and integration suite in tests/ (the *.cjs files that are
// not node:test unit files or shared helpers), one after another, and prints a
// summary. It serves the app on http://127.0.0.1:8000 when nothing is listening
// there and points the suites at Playwright's Chromium.
//
// Some suites need more than a browser. Each one lists what it needs; when that
// is missing the suite is reported as skipped with the reason. With
// LUNIVO_UI_STRICT=1 (used in CI) a missing Firestore emulator or Java engine is
// a failure instead, so CI cannot silently run fewer suites.
//
//   npm run test:ui-all                 all suites
//   npm run test:ui-all -- suite-ui     only the named suites
//
// Environment:
//   LUNIVO_UI_STRICT=1        fail instead of skipping emulator/Java suites
//   LUNIVO_UI_TIMEOUT_MS      per-suite timeout (default 600000)
//   LUNIVO_JSON_JAR           JAR with org.json for the Java business engine
//                             (defaults to the Firestore emulator JAR in
//                             ~/.cache/firebase/emulators)
'use strict';
const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const testsDir = path.join(root, 'tests');

// Shared modules required by the suites, not suites themselves.
const HELPERS = new Set([
  'artifacts',
  'business-engine-worker',
  'catalog',
  'device-card',
  'profile-fixture',
  'settings-category',
  'ui-actions',
]);

// What each suite needs besides Chromium and the local server.
const NEEDS = {
  'cloud-ui': ['emulator'],
  'firebase-compat': ['emulator'],
  'mixed-payment-cloud': ['emulator', 'java'],
  'shared-business-ui': ['emulator', 'java'],
  // Web assets of the 1.1.1 and 1.2.1 APKs, which are not published anywhere (issue #13).
  // The release gate runs upgrade-apk-ui with the published APKs instead.
  'upgrade-ui': ['android-fixtures'],
  // Web assets of published APKs, extracted by scripts/extract-upgrade-apks.cjs (release gate).
  'upgrade-apk-ui': ['upgrade-apks'],
  // Private supplier data produced by scripts/fetch-provider-snapshot.py, blocked by the
  // Split migration (issue #12).
  'feeds-live-snapshot': ['provider-snapshot'],
};

const REQUIREMENTS = {
  emulator: {
    strict: true,
    reason: 'emulador de Firestore no activo en 127.0.0.1:8787 (usa npm run test:ui-all:emulator)',
  },
  java: { strict: true, reason: 'falta Java (javac) o el JAR de org.json/emulador (LUNIVO_JSON_JAR)' },
  'android-fixtures': {
    strict: false,
    reason:
      'faltan los assets de los APK 1.1.1 y 1.2.1 (/workspace/android-tools/upgrade-fixtures); issue #13, sustituida por upgrade-apk-ui en release-gate.yml',
  },
  'upgrade-apks': {
    strict: false,
    reason:
      'faltan los assets de APK publicados (node scripts/extract-upgrade-apks.cjs); se ejecuta en release-gate.yml',
  },
  'provider-snapshot': {
    strict: false,
    reason:
      'falta android/provider-bootstrap.json (datos privados de proveedores); bloqueada por la migración de Split, issue #12',
  },
};

function listSuites() {
  return fs
    .readdirSync(testsDir)
    .filter((name) => name.endsWith('.cjs') && !name.endsWith('.test.cjs'))
    .map((name) => name.slice(0, -4))
    .filter((name) => !HELPERS.has(name))
    .sort();
}

function portOpen(port) {
  return new Promise((resolve) => {
    const socket = net.connect({ host: '127.0.0.1', port });
    socket.setTimeout(1000);
    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.once('timeout', () => {
      socket.destroy();
      resolve(false);
    });
    socket.once('error', () => resolve(false));
  });
}

function findJar() {
  if (process.env.LUNIVO_JSON_JAR)
    return fs.existsSync(process.env.LUNIVO_JSON_JAR) ? process.env.LUNIVO_JSON_JAR : null;
  const fixed = '/workspace/firebase-emulator/platform/cloud-firestore-emulator/cloud-firestore-emulator.jar';
  if (fs.existsSync(fixed)) return fixed;
  const cache = path.join(os.homedir(), '.cache', 'firebase', 'emulators');
  if (!fs.existsSync(cache)) return null;
  const jars = fs
    .readdirSync(cache)
    .filter((name) => /^cloud-firestore-emulator-v[\d.]+\.jar$/.test(name))
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  return jars.length ? path.join(cache, jars[jars.length - 1]) : null;
}

function javaAvailable() {
  const javac = process.env.JAVA_HOME ? path.join(process.env.JAVA_HOME, 'bin', 'javac') : 'javac';
  const result = spawnSync(javac, ['-version'], { encoding: 'utf8' });
  return !result.error && result.status === 0;
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml',
};

// Minimal static server equivalent to `python3 -m http.server 8000`.
function serve(port) {
  const server = http.createServer((request, response) => {
    let pathname;
    try {
      pathname = decodeURIComponent(new URL(request.url, 'http://127.0.0.1').pathname);
    } catch {
      response.writeHead(400).end();
      return;
    }
    let file = path.join(root, pathname);
    if (!file.startsWith(root)) {
      response.writeHead(403).end();
      return;
    }
    try {
      if (fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
      const body = fs.readFileSync(file);
      response.writeHead(200, {
        'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
        'Content-Length': body.length,
        'Cache-Control': 'no-store',
      });
      response.end(request.method === 'HEAD' ? undefined : body);
    } catch {
      response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Not found');
    }
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => resolve(server));
  });
}

function run(name, env, timeout) {
  return new Promise((resolve) => {
    const started = Date.now();
    const child = spawn(process.execPath, [path.join(testsDir, name + '.cjs')], {
      cwd: root,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let output = '';
    const keep = (chunk) => {
      output += chunk;
      if (output.length > 200000) output = output.slice(-100000);
    };
    child.stdout.on('data', keep);
    child.stderr.on('data', keep);
    const timer = setTimeout(() => {
      output += `\n[test-ui-all] Tiempo agotado tras ${timeout} ms\n`;
      child.kill('SIGKILL');
    }, timeout);
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      resolve({ name, ok: code === 0, code, signal, output, seconds: (Date.now() - started) / 1000 });
    });
  });
}

(async () => {
  const strict = process.env.LUNIVO_UI_STRICT === '1';
  const timeout = Number(process.env.LUNIVO_UI_TIMEOUT_MS) || 600000;
  const all = listSuites();
  const wanted = process.argv.slice(2).map((name) => name.replace(/\.cjs$/, ''));
  const unknown = wanted.filter((name) => !all.includes(name));
  if (unknown.length) {
    console.error('Suites desconocidas: ' + unknown.join(', '));
    process.exit(2);
  }
  const suites = wanted.length ? wanted : all;

  const env = { ...process.env };
  if (!env.CHROMIUM_PATH) {
    try {
      const executable = require('playwright').chromium.executablePath();
      if (fs.existsSync(executable)) env.CHROMIUM_PATH = executable;
    } catch {}
  }
  const jar = findJar();
  if (jar) env.LUNIVO_JSON_JAR = jar;
  // The Java business engine answers over stdout; force UTF-8 so accents survive
  // on machines whose default locale is not UTF-8.
  if (!/stdout\.encoding/.test(env.JDK_JAVA_OPTIONS || '')) {
    env.JDK_JAVA_OPTIONS =
      `${env.JDK_JAVA_OPTIONS || ''} -Dfile.encoding=UTF-8 -Dstdout.encoding=UTF-8`.trim();
  }
  const have = {
    emulator: await portOpen(8787),
    java: Boolean(jar) && javaAvailable(),
    'android-fixtures': fs.existsSync('/workspace/android-tools/upgrade-fixtures'),
    'provider-snapshot': fs.existsSync(path.join(root, 'android', 'provider-bootstrap.json')),
    'upgrade-apks': fs.existsSync(
      env.LUNIVO_UPGRADE_APK_DIR || path.join(os.tmpdir(), 'lunivo-upgrade-apks')
    ),
  };

  let server = null;
  if (!(await portOpen(8000))) server = await serve(8000);
  console.log(
    `[test-ui-all] ${suites.length} suites · servidor ${server ? 'propio' : 'existente'} en 127.0.0.1:8000 · ` +
      `Chromium ${env.CHROMIUM_PATH || 'por defecto de cada suite'} · emulador ${have.emulator ? 'sí' : 'no'} · ` +
      `Java ${have.java ? 'sí' : 'no'}${strict ? ' · modo estricto' : ''}`
  );

  const results = [];
  for (const name of suites) {
    const missing = (NEEDS[name] || []).filter((need) => !have[need]);
    if (missing.length) {
      const fatal = strict && missing.some((need) => REQUIREMENTS[need].strict);
      const reason = missing.map((need) => REQUIREMENTS[need].reason).join('; ');
      results.push({ name, ok: !fatal, skipped: !fatal, reason, seconds: 0 });
      console.log(`${fatal ? '✖' : '–'} ${name} (${fatal ? 'falta requisito' : 'omitida'}: ${reason})`);
      continue;
    }
    const result = await run(name, env, timeout);
    results.push(result);
    console.log(`${result.ok ? '✔' : '✖'} ${name} (${result.seconds.toFixed(1)} s)`);
    if (!result.ok) console.log(result.output.trimEnd().split('\n').slice(-40).join('\n') + '\n');
  }
  if (server) server.close();

  const failed = results.filter((r) => !r.ok);
  const skipped = results.filter((r) => r.skipped);
  const passed = results.length - failed.length - skipped.length;
  console.log(`\n[test-ui-all] ${passed} pasaron · ${failed.length} fallaron · ${skipped.length} omitidas`);
  for (const r of skipped) console.log(`  omitida: ${r.name} — ${r.reason}`);
  for (const r of failed) console.log(`  falló: ${r.name}${r.reason ? ' — ' + r.reason : ''}`);
  process.exit(failed.length ? 1 : 0);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
