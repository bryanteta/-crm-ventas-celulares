#!/usr/bin/env node
// package.json is the only source of the app version. This script copies it to
// every place that shows or packages it. tests/version.test.cjs fails when any
// of them differs, so a release cannot ship with mixed versions.
//
//   npm run version:sync           write package.json's version everywhere
//   node scripts/sync-version.cjs --check   only report differences (exit 1)
//
// The Android versionCode is not derived: it must grow with every APK and is
// still raised by hand in android/app/build.gradle.
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const version = require(path.join(root, 'package.json')).version;

// Each target: file, pattern whose first group is the version, and how to write it.
const TARGETS = [
  {
    file: 'android/app/build.gradle',
    pattern: /versionName '([^']+)'/,
    replace: (v) => `versionName '${v}'`,
  },
  {
    file: 'index.html',
    pattern: /Lunivo Suite · Versión ([0-9A-Za-z.-]+)</,
    replace: (v) => `Lunivo Suite · Versión ${v}<`,
  },
  {
    file: 'README.md',
    pattern: /Versión \*\*([0-9A-Za-z.-]+)\*\*/,
    replace: (v) => `Versión **${v}**`,
  },
  {
    file: 'android/README.md',
    pattern: /^# Lunivo para Android · ([0-9A-Za-z.-]+)$/m,
    replace: (v) => `# Lunivo para Android · ${v}`,
  },
  {
    file: 'docs/README.md',
    pattern: /\(`([0-9A-Za-z.-]+)`\)/,
    replace: (v) => `(\`${v}\`)`,
  },
];

function read() {
  return TARGETS.map((target) => {
    const text = fs.readFileSync(path.join(root, target.file), 'utf8');
    const match = text.match(target.pattern);
    if (!match) throw new Error(`No se encontró la versión en ${target.file}`);
    return { ...target, text, found: match[1] };
  });
}

function main() {
  const check = process.argv.includes('--check');
  const states = read();
  const stale = states.filter((s) => s.found !== version);
  if (check) {
    for (const s of stale) console.error(`${s.file}: ${s.found} (package.json: ${version})`);
    process.exit(stale.length ? 1 : 0);
  }
  for (const s of stale) {
    fs.writeFileSync(path.join(root, s.file), s.text.replace(s.pattern, s.replace(version)));
    console.log(`${s.file}: ${s.found} → ${version}`);
  }
  if (!stale.length) console.log(`Todo en ${version}.`);
}

if (require.main === module) main();
module.exports = { TARGETS, read, version };
