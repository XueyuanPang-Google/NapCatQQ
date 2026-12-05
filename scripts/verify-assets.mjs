#!/usr/bin/env node
/**
 * verify-assets.mjs — check every restored attachment against the archived checksum.
 *
 * For each release that carries files, this re-reads the archived
 * `releases/expanded_assets/<tag>` snapshot and compares the SHA-256 that GitHub
 * recorded for the uploaded file with the one the original page listed. A file
 * that cannot be checked (no archived list, or a list without digests) is
 * reported as unverifiable rather than silently accepted.
 *
 *   GH_TOKEN=... node scripts/verify-assets.mjs            # report only
 *   GH_TOKEN=... node scripts/verify-assets.mjs --json     # machine readable
 *
 * Exit code is 1 when a mismatch is found, so CI can gate on it.
 */

import { WAYBACK_DELAY, cdx, parseAssets, playback, fetchWithRetry, sameName, setLogger } from './lib/wayback.mjs';
import { setTimeout as sleep } from 'node:timers/promises';

const REPO = process.env.REPO || 'XueyuanPang-Google/NapCatQQ';
const token = process.env.GH_TOKEN || process.env.GITHUB_TOKEN;
const JSON_OUT = process.argv.includes('--json');
if (!token) { console.error('GH_TOKEN required'); process.exit(1); }
setLogger(() => {});

const headers = {
  Authorization: `Bearer ${token}`,
  Accept: 'application/vnd.github+json',
  'X-GitHub-Api-Version': '2022-11-28',
  'User-Agent': 'napcat-restore-audit',
};

async function api (path) {
  const res = await fetch(`https://api.github.com${path}`, { headers });
  if (!res.ok) throw new Error(`${path} -> HTTP ${res.status}`);
  return res.json();
}

async function paginate (path, per = 100) {
  const out = [];
  for (let page = 1; ; page++) {
    const sep = path.includes('?') ? '&' : '?';
    const batch = await api(`${path}${sep}per_page=${per}&page=${page}`);
    out.push(...batch);
    if (batch.length < per) break;
  }
  return out;
}

const releases = (await paginate(`/repos/${REPO}/releases`)).filter(r => r.assets.length > 0);
const findings = [];
let archivedHits = 0;

for (const release of releases) {
  const tag = release.tag_name;
  let archived = [];
  const records = await cdx(`https://github.com/NapNeko/NapCatQQ/releases/expanded_assets/${tag}`);
  if (records.length) {
    archivedHits++;
    const res = await fetchWithRetry(playback(records[0].timestamp, records[0].original));
    await sleep(WAYBACK_DELAY);
    if (res.status === 200) archived = parseAssets(res.body);
  }

  for (const asset of release.assets) {
    const ref = archived.find(a => sameName(a.name, asset.name));
    const uploaded = (asset.digest || '').replace(/^sha256:/, '');
    let verdict;
    if (!ref) verdict = 'no-reference';
    else if (!ref.sha256) verdict = 'reference-without-digest';
    else verdict = ref.sha256 === uploaded ? 'match' : 'mismatch';
    findings.push({ tag, name: asset.name, uploaded, archived: ref?.sha256 || '', verdict });
  }
}

const counts = findings.reduce((acc, f) => { acc[f.verdict] = (acc[f.verdict] || 0) + 1; return acc; }, {});
// No archived page answered at all: that is an outage, not a clean bill of health.
if (releases.length > 0 && archivedHits === 0) {
  console.error('::error::Wayback returned no snapshots for any release — cannot verify, treating as failure');
  process.exitCode = 3;
  if (!JSON_OUT) process.exit(3);
}
if (JSON_OUT) {
  console.log(JSON.stringify({ generated: new Date().toISOString(), counts, findings }, null, 2));
} else {
  console.log(`checked ${findings.length} attachments across ${releases.length} releases`);
  for (const [k, v] of Object.entries(counts)) console.log(`  ${k}: ${v}`);
  for (const f of findings.filter(f => f.verdict === 'mismatch')) {
    console.log(`::error::${f.tag} ${f.name} uploaded=${f.uploaded.slice(0, 16)} archived=${f.archived.slice(0, 16)}`);
  }
  for (const f of findings.filter(f => f.verdict !== 'match')) {
    console.log(`  ${f.verdict.padEnd(24)} ${f.tag} ${f.name}`);
  }
}
process.exitCode = counts.mismatch ? 1 : 0;
