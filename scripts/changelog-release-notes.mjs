#!/usr/bin/env node
/**
 * Extract Keep-a-Changelog section for a version tag into GitHub Release notes.
 *
 * Usage: node scripts/changelog-release-notes.mjs v1.1.0
 * Writes Markdown to stdout.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const tag = process.argv[2];
if (!tag || !/^v\d+\.\d+\.\d+/.test(tag)) {
  console.error('Usage: node scripts/changelog-release-notes.mjs vX.Y.Z');
  process.exit(1);
}

const version = tag.replace(/^v/, '');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const changelogPath = path.join(root, 'CHANGELOG.md');
const changelog = fs.readFileSync(changelogPath, 'utf8');

const headingRe = new RegExp(
  `^## \\[${version.replace(/\./g, '\\.')}\\][^\\n]*\\n`,
  'm',
);
const start = changelog.search(headingRe);
if (start < 0) {
  console.error(`No CHANGELOG section found for ${version}`);
  process.exit(1);
}

const afterHeading = changelog.slice(start).replace(headingRe, '');
const nextHeading = afterHeading.search(/^## \[/m);
const body = (nextHeading >= 0 ? afterHeading.slice(0, nextHeading) : afterHeading)
  .trimEnd()
  .trim();

const repo = process.env.GITHUB_REPOSITORY || 'ItalianJoker/Nocturna';
const changelogUrl = `https://github.com/${repo}/blob/${tag}/CHANGELOG.md`;

const lines = [
  `## Nocturna ${tag}`,
  '',
  `**IT / EN —** Changes for this release (from [CHANGELOG.md](${changelogUrl})).`,
  '',
  body,
  '',
  '### Downloads',
  '',
  'Portable Host builds are attached to this GitHub Release (Linux AppImage, Windows portable/zip, macOS zip). All builds are unsigned. Checksums are in `SHA256SUMS.txt`.',
  '',
  'See the README for Docker, Gatekeeper (macOS), and LAN advertise notes.',
  '',
];

process.stdout.write(`${lines.join('\n')}\n`);
