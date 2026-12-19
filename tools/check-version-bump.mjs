#!/usr/bin/env node
// Fails when a change touches anything that needs a rebuild or reinstall but the
// package.json version did not go up. Usage: node tools/check-version-bump.mjs [base-ref]
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const REBUILD = [
  /^src\//,
  /^public\//,
  /^index\.html$/,
  /^vite\.config\.ts$/,
  /^package-lock\.json$/,
];

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
const parse = (v) => v.split(/[.+-]/, 3).map(Number);
const newer = (a, b) => {
  const [x, y] = [parse(a), parse(b)];
  const i = x.findIndex((n, k) => n !== y[k]);
  return i >= 0 && x[i] > y[i];
};
const fail = (msg) => {
  console.error(`::error::${msg}`);
  process.exit(1);
};

const base = git('merge-base', process.argv[2] ?? 'origin/main', 'HEAD');
const head = JSON.parse(readFileSync('package.json', 'utf8'));
const lock = JSON.parse(readFileSync('package-lock.json', 'utf8'));
const was = JSON.parse(git('show', `${base}:package.json`)).version;

if (lock.version !== head.version || lock.packages?.['']?.version !== head.version)
  fail(
    `package-lock.json says ${lock.version}, package.json says ${head.version}. Run npm install.`,
  );

const touched = git('diff', '--name-only', base, 'HEAD')
  .split('\n')
  .filter((f) => REBUILD.some((re) => re.test(f)));

if (touched.length === 0) console.log('No rebuild-relevant changes; no version bump needed.');
else if (newer(head.version, was)) console.log(`Version bumped ${was} -> ${head.version}.`);
else
  fail(
    `These files need a rebuild or reinstall, but the version is still ${head.version} (base ${was}): ` +
      `${touched.join(', ')}. Bump it with npm version patch --no-git-tag-version (minor for a new milestone), ` +
      `or label the PR no-version-bump if behavior is unchanged.`,
  );
