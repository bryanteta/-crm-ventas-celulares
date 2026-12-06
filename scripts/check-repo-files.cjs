#!/usr/bin/env node
// Fails when the committed tree holds a file larger than 5 MB or a console key
// file (prod.keys, title.keys). CI runs it first, so an accidental `git add -A`
// of a downloads or backup folder turns the build red instead of going unnoticed.
//
//   npm run check:files                 check HEAD
//   node scripts/check-repo-files.cjs <tree-ish>
'use strict';
const { execFileSync } = require('node:child_process');
const path = require('node:path');

const MAX_BYTES = 5 * 1024 * 1024;
const FORBIDDEN = new Set(['prod.keys', 'title.keys']);

function entries(treeish) {
  const out = execFileSync('git', ['ls-tree', '-r', '-l', '-z', treeish], {
    cwd: path.resolve(__dirname, '..'),
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
  });
  return out
    .split('\0')
    .filter(Boolean)
    .map((line) => {
      const [meta, file] = line.split('\t');
      const [, type, , size] = meta.trim().split(/\s+/);
      return { file, type, size: Number(size) };
    })
    .filter((entry) => entry.type === 'blob');
}

function check(treeish = 'HEAD') {
  const problems = [];
  for (const { file, size } of entries(treeish)) {
    if (FORBIDDEN.has(path.posix.basename(file).toLowerCase())) problems.push(`${file}: archivo de claves`);
    if (size > MAX_BYTES) problems.push(`${file}: ${(size / 1024 / 1024).toFixed(1)} MB (máximo 5 MB)`);
  }
  return problems;
}

if (require.main === module) {
  const treeish = process.argv[2] || 'HEAD';
  const problems = check(treeish);
  if (problems.length) {
    console.error(
      `Archivos que no deben versionarse (${treeish}):\n` + problems.map((p) => '  ' + p).join('\n')
    );
    process.exit(1);
  }
  console.log(`Sin archivos de más de 5 MB ni claves en ${treeish}.`);
}
module.exports = { check, MAX_BYTES };
