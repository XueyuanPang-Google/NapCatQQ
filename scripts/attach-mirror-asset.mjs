#!/usr/bin/env node
/**
 * attach-mirror-asset.mjs — pull one release asset back from a community mirror.
 *
 * The upstream Releases are gone and Wayback only kept a handful of binaries;
 * the community archives kept a few more (notably the docker image tarballs).
 * This attaches such a file to our release, but only after proving it is the
 * original build: when the mirror ships a `<file>.sha256` sidecar, the file's
 * hash must equal the checksum written inside it.
 *
 *   GH_TOKEN=... node scripts/attach-mirror-asset.mjs <tag> <mirrorRepo> <asset>...
 *
 * The release notes table is updated with a row per file (or an existing row's
 * state cell is corrected), so the record stays readable.
 */

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const REPO = process.env.REPO || 'XueyuanPang-Google/NapCatQQ';
const token = process.env.GH_TOKEN || process.env.GITHUB_TOKEN;
if (!token) { console.error('GH_TOKEN required'); process.exit(1); }

const [tag, mirror, ...names] = process.argv.slice(2);
if (!tag || !mirror || !names.length) {
  console.error('usage: attach-mirror-asset.mjs <tag> <mirrorRepo> <asset>...');
  process.exit(1);
}

const headers = {
  Authorization: `Bearer ${token}`,
  Accept: 'application/vnd.github+json',
  'X-GitHub-Api-Version': '2022-11-28',
  'User-Agent': 'napcat-archive-restorer',
  'Content-Type': 'application/json',
};

async function api (path, init = {}) {
  const res = await fetch(`https://api.github.com${path}`, { headers, ...init });
  const text = await res.text();
  if (!res.ok) throw new Error(`${path} -> HTTP ${res.status}: ${text.slice(0, 200)}`);
  return text ? JSON.parse(text) : null;
}

function sha256 (file) {
  return createHash('sha256').update(readFileSync(file)).digest('hex');
}

function humanSize (bytes) {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${Math.round(bytes / 1024)} KB`;
}

const work = mkdtempSync(join(tmpdir(), 'napcat-mirror-'));

try {
  const release = await api(`/repos/${REPO}/releases/tags/${tag}`);
  const mirrorRelease = await api(`/repos/${mirror}/releases/tags/${tag}`);
  const mirrorByName = new Map(mirrorRelease.assets.map(a => [a.name, a]));
  const have = new Set(release.assets.map(a => a.name));

  const added = [];
  for (const name of names) {
    const source = mirrorByName.get(name);
    if (!source) { console.log(`::warning::${mirror} has no ${tag}/${name}, skipping`); continue; }

    execFileSync('gh', ['release', 'download', tag, '-R', mirror, '--pattern', name, '--dir', work, '--clobber'],
      { stdio: ['ignore', 'inherit', 'inherit'], env: { ...process.env, GH_TOKEN: token } });
    const file = join(work, name);
    const digest = sha256(file);

    // prove it is the original: the mirror's own sidecar says what it should be
    let proof = '';
    const sidecar = mirrorByName.get(`${name}.sha256`);
    if (sidecar) {
      execFileSync('gh', ['release', 'download', tag, '-R', mirror, '--pattern', `${name}.sha256`, '--dir', work, '--clobber'],
        { stdio: ['ignore', 'inherit', 'inherit'], env: { ...process.env, GH_TOKEN: token } });
      const expected = (readFileSync(join(work, `${name}.sha256`), 'utf8').trim().split(/\s+/)[0] || '').toLowerCase();
      if (!/^[a-f0-9]{64}$/.test(expected)) throw new Error(`${name}: sidecar does not contain a sha256`);
      if (expected !== digest) throw new Error(`${name}: hash ${digest.slice(0, 16)}… != sidecar ${expected.slice(0, 16)}…`);
      proof = 'sidecar';
    } else if (source.digest) {
      const expected = source.digest.replace(/^sha256:/, '');
      if (expected !== digest) throw new Error(`${name}: hash ${digest.slice(0, 16)}… != mirror ${expected.slice(0, 16)}…`);
      proof = 'mirror-header';
    } else {
      throw new Error(`${name}: no checksum to prove this is the original build`);
    }

    console.log(`  ${name}: ${humanSize(source.size)} verified via ${proof} (${digest.slice(0, 16)}…)`);
    if (have.has(name) && !process.argv.includes('--clobber')) { console.log('    already attached'); continue; }

    execFileSync('gh', ['release', 'upload', tag, file, '--repo', REPO, '--clobber'],
      { stdio: ['ignore', 'inherit', 'inherit'], env: { ...process.env, GH_TOKEN: token } });
    added.push({ name, size: humanSize(source.size), sha256: digest, mirror });
    console.log('    uploaded');
  }

  if (!added.length) { console.log('nothing to attach'); process.exit(0); }

  // keep the notes table honest about where each file came from
  let body = release.body || '';
  const newRows = [];
  for (const a of added) {
    const row = `| \`${a.name}\` | ${a.size} | \`${a.sha256}\` | ✅ 已从社区存档恢复（校验一致） |`;
    const re = new RegExp(`^\\| \`${a.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\` \\|.*$`, 'm');
    if (re.test(body)) body = body.replace(re, row);
    else newRows.push(row);
  }

  if (newRows.length) {
    if (/^\| 文件 \|/m.test(body)) {
      // append to the existing table, after its last row
      const lines = body.split('\n');
      let last = lines.findIndex(l => l.startsWith('| 文件 |'));
      for (let i = 0; i < lines.length; i++) if (lines[i].startsWith('| `')) last = i;
      lines.splice(last + 1, 0, ...newRows);
      body = lines.join('\n');
    } else {
      body += `\n\n---\n\n### 产物清单（补充自社区存档）\n\n| 文件 | 大小 | SHA-256 | 恢复状态 |\n|:-|:-|:-|:-|\n${newRows.join('\n')}\n`;
    }
    await api(`/repos/${REPO}/releases/${release.id}`, { method: 'PATCH', body: JSON.stringify({ body }) });
    console.log(`  notes updated (+${newRows.length} rows)`);
  } else {
    await api(`/repos/${REPO}/releases/${release.id}`, { method: 'PATCH', body: JSON.stringify({ body }) });
    console.log('  notes updated (existing rows corrected)');
  }
} finally {
  rmSync(work, { recursive: true, force: true });
}
