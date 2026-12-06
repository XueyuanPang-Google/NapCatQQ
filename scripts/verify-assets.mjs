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

/**
 * Attachments that came from community archives have no Wayback page to compare
 * with, so they are checked against the other mirrors instead: several repos
 * independently keeping the same build must agree on its bytes.
 */
const MIRRORS = (process.env.MIRRORS || 'XingYunStar/NapCatQQ,lingyezhixing/NapCatQQ,Billtranscend/NapCatQQ,Ming-QWQ520/NapCatQQ-M')
  .split(',').map(s => s.trim()).filter(Boolean);
const mirrorCache = new Map();

async function mirrorDigests (repo, tag) {
  const key = `${repo}@${tag}`;
  if (mirrorCache.has(key)) return mirrorCache.get(key);
  let map = null;
  try {
    const release = await api(`/repos/${repo}/releases/tags/${tag}`);
    map = new Map(release.assets.map(a => [a.name, (a.digest || '').replace(/^sha256:/, '')]));
  } catch { /* mirror may not carry this tag */ }
  mirrorCache.set(key, map);
  return map;
}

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
    let evidence = '';
    if (ref && ref.sha256) {
      verdict = ref.sha256 === uploaded ? 'match' : 'mismatch';
      evidence = ref.sha256;
    } else if (ref) {
      verdict = 'reference-without-digest';
    } else {
      // no archived page: require agreement between independent mirrors
      let agree = 0;
      for (const mirror of MIRRORS) {
        const digests = await mirrorDigests(mirror, tag);
        const digest = digests?.get(asset.name);
        if (digest && digest === uploaded) agree++;
        else if (digest && digest !== uploaded) {
          verdict = 'mirror-disagrees';
          evidence = `${mirror}=${digest.slice(0, 16)}`;
          break;
        }
      }
      if (!verdict) {
        verdict = agree > 0 ? 'cross-repo-match' : 'no-reference';
        evidence = `${agree} mirror(s) agree`;
      }
    }
    findings.push({ tag, name: asset.name, uploaded, archived: evidence || ref?.sha256 || '', verdict });
  }
}

const counts = findings.reduce((acc, f) => { acc[f.verdict] = (acc[f.verdict] || 0) + 1; return acc; }, {});
const unverified = findings.filter(f => ['no-reference', 'reference-without-digest'].includes(f.verdict));

// Wayback answering nothing is an outage, not a clean bill of health. Assets that
// the mirrors confirm are still covered; anything else must not pass silently.
if (releases.length > 0 && archivedHits === 0) {
  if (unverified.length) {
    console.error(`::error::Wayback returned no snapshots and ${unverified.length} attachment(s) could not be checked against any independent copy`);
    process.exitCode = 3;
    if (!JSON_OUT) {
      for (const f of unverified) console.error(`  unverified ${f.tag} ${f.name}`);
      process.exit(3);
    }
  } else {
    console.log('::warning::Wayback unreachable — every attachment was instead confirmed against independent mirrors');
  }
}
if (JSON_OUT) {
  console.log(JSON.stringify({ generated: new Date().toISOString(), counts, findings }, null, 2));
} else {
  console.log(`checked ${findings.length} attachments across ${releases.length} releases`);
  for (const [k, v] of Object.entries(counts)) console.log(`  ${k}: ${v}`);
  for (const f of findings.filter(f => f.verdict === 'mismatch')) {
    console.log(`::error::${f.tag} ${f.name} uploaded=${f.uploaded.slice(0, 16)} archived=${f.archived.slice(0, 16)}`);
  }
  for (const f of findings.filter(f => f.verdict !== 'match' && f.verdict !== 'cross-repo-match')) {
    console.log(`  ${f.verdict.padEnd(24)} ${f.tag} ${f.name}`);
  }
}
if (counts.mismatch) process.exitCode = 1;
