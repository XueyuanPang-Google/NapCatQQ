#!/usr/bin/env node
/**
 * wayback-restore.mjs — rebuild deleted GitHub Releases from archived snapshots.
 *
 * For every tag of the restored NapCatQQ repository this script:
 *   1. looks up Wayback Machine captures of the original release page and of its
 *      asset list (releases/tag/<tag> and releases/expanded_assets/<tag>),
 *   2. rebuilds the release notes (original body when archived, otherwise a
 *      clearly-marked reconstruction from git),
 *   3. restores every asset that Wayback actually stored, and records the
 *      original SHA-256 so missing binaries stay verifiable,
 *   4. falls back to community archive forks for assets Wayback never captured,
 *   5. creates the release through the GitHub API, one tag at a time.
 *
 * Everything is resumable: an existing release is skipped unless FORCE=true.
 *
 * Environment (all optional except GH_TOKEN):
 *   GH_TOKEN        token with contents:write
 *   REPO            owner/name, defaults to GITHUB_REPOSITORY
 *   TAGS            space/comma separated tags, or "all" (default)
 *   LIMIT           max number of releases to create in this run (default 20)
 *   ORDER           "oldest" (default) or "newest"
 *   ONLY_ARCHIVED   true => only tags that have Wayback coverage
 *   FORCE           true => recreate/update releases that already exist
 *   DRY_RUN         true => print what would happen, create nothing
 *   WAYBACK_DELAY   ms to sleep between Wayback requests (default 700)
 */

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const GH_TOKEN = process.env.GH_TOKEN;
const REPO = process.env.REPO || process.env.GITHUB_REPOSITORY || 'XueyuanPang-Google/NapCatQQ';
const TAGS = (process.env.TAGS || 'all').trim();
const LIMIT = Number(process.env.LIMIT || 20);
const ORDER = (process.env.ORDER || 'oldest').toLowerCase();
const ONLY_ARCHIVED = truthy(process.env.ONLY_ARCHIVED);
const FORCE = truthy(process.env.FORCE);
const DRY_RUN = truthy(process.env.DRY_RUN);
const WAYBACK_DELAY = Number(process.env.WAYBACK_DELAY || 700);

const WAYBACK = 'https://web.archive.org';
const SOURCE_OWNER = 'NapNeko/NapCatQQ';
const SOURCE_REPO_ID = '777721566'; // repository id, part of every asset object URL
/** Forks that saved release assets before the shutdown; first hit wins. */
const FALLBACK_REPOS = (process.env.FALLBACK_REPOS ||
  'lingyezhixing/NapCatQQ,XingYunStar/NapCatQQ,Billtranscend/NapCatQQ,Ming-QWQ520/NapCatQQ-M,kongdaokeji/NapCatQQ')
  .split(',').map(s => s.trim()).filter(Boolean);

const DOC_HOST_REWRITES = [
  [/https?:\/\/napneko\.github\.io\//g, 'https://napcat.pages.dev/'],
  [/https?:\/\/doc\.napneko\.icu\//g, 'https://napcat.pages.dev/'],
];
const COMMIT_REWRITES = [
  [new RegExp(`https://github\\.com/${SOURCE_OWNER}/(commit|compare|tree|blob)/`, 'g'),
    `https://github.com/${REPO}/$1/`],
];

if (!GH_TOKEN) fail('GH_TOKEN is required');

function truthy (v) { return /^(1|true|yes|on)$/i.test(String(v || '').trim()); }
function fail (msg) { console.error(`::error::${msg}`); process.exit(1); }
function log (msg) { console.log(msg); }
function summary (md) {
  try {
    const p = process.env.GITHUB_STEP_SUMMARY;
    if (p) writeFileSync(p, md, { flag: 'a' });
  } catch { /* ignore */ }
}

function git (args) {
  return execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).trim();
}

async function gh (args, { binary = false } = {}) {
  const env = { ...process.env, GH_TOKEN, GIT_TERMINAL_PROMPT: '0' };
  try {
    return execFileSync('gh', args, {
      encoding: binary ? 'buffer' : 'utf8',
      env,
      maxBuffer: 512 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (err) {
    const stderr = (err.stderr || '').toString().trim().split('\n').slice(0, 4).join(' | ');
    throw new Error(`${err.message}${stderr ? ` :: ${stderr}` : ''}`);
  }
}

/* ------------------------------------------------------------------ */
/* tags                                                                */
/* ------------------------------------------------------------------ */

function allTags () {
  const raw = git(['for-each-ref', '--sort=creatordate', '--format=%(refname:short)|%(creatordate:unix)', 'refs/tags']);
  return raw.split('\n').filter(Boolean).map(line => {
    const [tag, ts] = line.split('|');
    return { tag, ts: Number(ts) };
  });
}

function selectedTags () {
  let tags = allTags();
  if (TAGS && TAGS.toLowerCase() !== 'all') {
    const wanted = new Set(TAGS.split(/[\s,]+/).filter(Boolean).map(t => t.replace(/^refs\/tags\//, '')));
    const known = new Set(tags.map(t => t.tag));
    for (const w of wanted) if (!known.has(w)) log(`::warning::unknown tag ${w}`);
    tags = tags.filter(t => wanted.has(t.tag));
  }
  if (ORDER === 'newest') tags.reverse();

  const shards = Number(process.env.SHARDS || 1);
  const shard = Number(process.env.SHARD || 0);
  if (shards > 1) tags = tags.filter((_, i) => i % shards === shard);
  return tags;
}

/* ------------------------------------------------------------------ */
/* wayback                                                             */
/* ------------------------------------------------------------------ */

/**
 * curl-backed GET. Wayback's CDX endpoint regularly answers undici with 503
 * while curl on the same host is fine, so every hop goes through curl.
 */
async function fetchWithRetry (url, { tries = 4, binary = false, timeout = 180 } = {}) {
  let lastErr;
  for (let i = 0; i < tries; i++) {
    const file = join(tmpdir(), `napcat-fetch-${process.pid}-${Date.now()}-${i}`);
    try {
      const meta = execFileSync('curl', [
        '-sS', '-L', '--compressed', '--max-time', String(timeout),
        '-o', file, '-w', '%{http_code} %{content_type}',
        url,
      ], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
      const [codeStr, ...ctParts] = meta.split(' ');
      const status = Number(codeStr);
      const contentType = ctParts.join(' ');
      const body = readFileSync(file);
      rmSync(file, { force: true });
      if (status === 404) return { status, contentType, body: binary ? Buffer.alloc(0) : '' };
      if (status === 429 || status >= 500 || status === 0) {
        lastErr = new Error(`HTTP ${status}`);
      } else {
        return { status, contentType, body: binary ? body : body.toString('utf8') };
      }
    } catch (err) {
      rmSync(file, { force: true });
      lastErr = err;
    }
    const backoff = Math.min(4000 * 2 ** i, 30000) + Math.floor(Math.random() * 2000);
    log(`  retry ${i + 1}/${tries} in ${backoff}ms (${lastErr.message})`);
    await sleep(backoff);
  }
  throw lastErr;
}

async function cdx (target, { onlyOk = true, prefix = false, collapse = false, from = '', to = '' } = {}) {
  const q = new URLSearchParams({
    url: target,
    output: 'json',
    fl: 'timestamp,statuscode,original',
    limit: '-5', // newest 5
  });
  if (onlyOk) q.set('filter', 'statuscode:200');
  if (from) q.set('from', from);
  if (to) q.set('to', to);
  if (prefix) {
    q.set('matchType', 'prefix');
    q.set('limit', '-300');
  }
  if (collapse) q.set('collapse', 'urlkey');
  const res = await fetchWithRetry(`${WAYBACK}/cdx/search/cdx?${q}`).catch(err => {
    log(`::warning::cdx ${target} failed: ${err.message.split('\n')[0]}`);
    return { status: 0, body: '' };
  });
  await sleep(WAYBACK_DELAY);
  if (res.status !== 200) return [];
  try {
    const rows = JSON.parse(res.body);
    return rows.slice(1).map(([timestamp, statuscode, original]) => ({ timestamp, statuscode, original }));
  } catch {
    log(`::warning::cdx ${target} returned ${res.status} / ${res.body.length} bytes of non-JSON`);
    return [];
  }
}

function playback (timestamp, original) {
  return `${WAYBACK}/web/${timestamp}id_/${original}`;
}

function stripWayback (html) {
  let out = html
    .replace(/https?:\/\/web\.archive\.org\/web\/\d+(?:[a-z]{2}_)?\//g, '')
    .replace(/\s+data-(?:hovercard|error-text|permission-text|id|url|target|view-component)="[^"]*"/g, '');
  for (const [re, to] of DOC_HOST_REWRITES) out = out.replace(re, to);
  for (const [re, to] of COMMIT_REWRITES) out = out.replace(re, to);
  return out;
}

function htmlToText (html) {
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|li|h[1-6]|div)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, '\n\n').trim();
}

/** Pull the release body out of an archived release page. */
function parseReleasePage (html) {
  const titleMatch = html.match(/<title>\s*Release\s+(.+?)\s+·/i) || html.match(/<h1[^>]*>([^<]{1,200})<\/h1>/i);
  const startMarker = html.search(/class="markdown-body[^"]*"/);
  let body = '';
  if (startMarker > -1) {
    const from = html.indexOf('>', startMarker) + 1;
    const footerOffset = html.slice(from).search(/<div[^>]*class="Box-footer"/);
    body = html.slice(from, footerOffset > -1 ? from + footerOffset : undefined);
    body = body
      .replace(/^<h1[^>]*>[\s\S]*?<\/h1>/, '') // title is already the release name
      .replace(/\s*<\/div>\s*$/, '') // wrapper divs that belong to the page
      .replace(/(?:\s*<\/div>)+\s*$/, '');
  }
  return {
    title: titleMatch ? decodeEntities(titleMatch[1]).trim() : '',
    bodyHtml: body ? stripWayback(body).trim() : '',
  };
}

function decodeEntities (s) {
  return s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&#x27;/g, "'");
}

/** Parse an archived expanded_assets page: names, sizes, original sha256. */
function parseAssets (html) {
  const assets = [];
  const seen = new Set();
  for (const m of html.matchAll(/href="[^"]*\/releases\/download\/[^/]+\/([^"]+)"/g)) {
    const name = decodeURIComponent(m[1]);
    if (seen.has(name)) continue;
    // sha256 digests only appear on pages rendered after 2025; older snapshots
    // still name the files and their sizes, which is all we can record there
    const window = html.slice(m.index, m.index + 1500);
    const sha = window.match(/sha256:([a-f0-9]{64})/);
    const size = window.match(/([\d.]+\s*(?:Bytes|KB|MB|GB))/i);
    seen.add(name);
    assets.push({ name, sha256: sha ? sha[1] : '', size: size ? size[1] : '', url: null, source: null });
  }
  return assets;
}

/**
 * Assets are stored by Wayback under object URLs that do not contain the tag,
 * only the file name — so the tag has to be inferred from capture time: a blob
 * captured within half an hour of the release page belongs to that release.
 */
let assetBlobPromise = null;
async function assetBlobs () {
  if (!assetBlobPromise) {
    assetBlobPromise = (async () => {
      const blobs = [];
      for (const prefix of [
        `release-assets.githubusercontent.com/github-production-release-asset/${SOURCE_REPO_ID}/`,
        `objects.githubusercontent.com/github-production-release-asset-2e65be/${SOURCE_REPO_ID}/`,
      ]) {
        const records = await cdx(prefix, { prefix: true, onlyOk: true, collapse: true });
        for (const rec of records) {
          const filename = decodeURIComponent((rec.original.match(/filename(?:=|%3D)([^&]+)/) || [])[1] || '').replace(/\+/g, ' ');
          if (filename) blobs.push({ timestamp: rec.timestamp, original: rec.original, filename });
        }
      }
      log(`asset blobs archived by Wayback: ${blobs.length}`);
      return blobs;
    })();
  }
  return assetBlobPromise;
}

function sameName (a, b) {
  const norm = s => s.replace(/[`"'\\]+$/g, '').trim().toLowerCase();
  return norm(a) === norm(b);
}

function epoch (stamp) {
  return Date.UTC(
    Number(stamp.slice(0, 4)), Number(stamp.slice(4, 6)) - 1, Number(stamp.slice(6, 8)),
    Number(stamp.slice(8, 10)), Number(stamp.slice(10, 12)), Number(stamp.slice(12, 14)));
}

/**
 * A blob capture usually happened while somebody was looking at the releases
 * list, so the release at the top of the nearest archived list page is the one
 * being fetched. Used when the tag has no captured page to correlate with.
 */
const topTagCache = new Map();
async function topTagNear (stamp) {
  const day = stamp.slice(0, 8);
  if (topTagCache.has(day)) return topTagCache.get(day);
  let guess = null;
  const from = new Date(epoch(stamp) - 20 * 60 * 1000).toISOString().replace(/[-:T]/g, '').slice(0, 14);
  const to = new Date(epoch(stamp) + 20 * 60 * 1000).toISOString().replace(/[-:T]/g, '').slice(0, 14);
  for (const listUrl of [`https://github.com/${SOURCE_OWNER}/releases`, `https://github.com/${SOURCE_OWNER}/releases?page=1`]) {
    const records = (await cdx(listUrl, { onlyOk: false, from, to })).filter(r => r.statuscode === '200');
    const near = records
      .map(r => ({ ...r, delta: Math.abs(epoch(r.timestamp) - epoch(stamp)) }))
      .sort((a, b) => a.delta - b.delta)[0];
    if (!near || near.delta > 20 * 60 * 1000) continue;
    const res = await fetchWithRetry(playback(near.timestamp, near.original));
    await sleep(WAYBACK_DELAY);
    if (res.status === 200 && /text\/html/.test(res.contentType)) {
      const hit = res.body.match(/\/releases\/tag\/([^"'?#]+)/);
      if (hit) { guess = decodeURIComponent(hit[1]); break; }
    }
  }
  topTagCache.set(day, guess);
  return guess;
}

/**
 * Find a Wayback capture of the asset download itself. Two routes: a blob
 * captured in the same crawl session, or a capture of the download URL that
 * playback can still resolve to stored bytes.
 */
async function resolveAssetCapture (tag, name, stampHints = [], dest = null) {
  const hints = stampHints.map(epoch);
  for (const blob of await assetBlobs()) {
    if (!sameName(blob.filename, name)) continue;
    const ts = epoch(blob.timestamp);
    const byTime = hints.length > 0 && hints.some(h => Math.abs(h - ts) <= 30 * 60 * 1000);
    if (!byTime && (await topTagNear(blob.timestamp)) !== tag) continue;
    if (await downloadTo(playback(blob.timestamp, blob.original), dest, name)) return true;
  }

  const target = `https://github.com/${SOURCE_OWNER}/releases/download/${tag}/${name}`;
  const records = (await cdx(target, { onlyOk: false }))
    // "-" is a revisit record: the bytes live in the record it points back to
    .filter(r => r.statuscode === '200' || r.statuscode === '302' || r.statuscode === '-');
  for (const rec of records) {
    if (await downloadTo(playback(rec.timestamp, rec.original), dest, name)) return true;
  }
  return false;
}

/** curl-based download with resume + validation, returns the bytes or null. */
async function downloadTo (url, dest, name, tries = 3) {
  const file = dest || join(tmpdir(), `napcat-asset-${process.pid}-${Math.random().toString(36).slice(2)}`);
  for (let i = 0; i < tries; i++) {
    try {
      execFileSync('curl', [
        '-sS', '-L', '--compressed', '--fail', '-C', '-',
        '--max-time', '1500', '--retry', '2', '--retry-delay', '5',
        '-o', file, url,
      ], { stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1024 * 1024 });
      const buf = readFileSync(file);
      if (looksBinary(buf, name)) return dest ? true : buf;
      throw new Error('payload is not the expected binary');
    } catch (err) {
      const size = (() => { try { return statSync(file).size; } catch { return 0; } })();
      log(`  download ${name} attempt ${i + 1}/${tries} failed after ${size} bytes`);
    }
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* fallback archives                                                   */
/* ------------------------------------------------------------------ */

async function fallbackAssets (tag) {
  const found = [];
  for (const repo of FALLBACK_REPOS) {
    let release;
    try {
      release = JSON.parse(await gh(['api', `repos/${repo}/releases/tags/${tag}`]));
    } catch { continue; }
    for (const a of release.assets || []) {
      // only NapCat payloads; skip sha256 sidecars (we recompute ourselves)
      if (!/\.(zip|tar|tar\.gz|tgz|7z|exe|AppImage)$/i.test(a.name)) continue;
      found.push({ name: a.name, sha256: '', size: `${Math.round(a.size / 1024)} KB`, url: `gh:${repo}:${a.name}`, source: `https://github.com/${repo}/releases/tag/${tag}` });
    }
    if (found.length) break;
  }
  return found;
}

/* ------------------------------------------------------------------ */
/* main                                                               */
/* ------------------------------------------------------------------ */

const ALLOWED_ASSET = /^(NapCat\.|napcat-|napcat\.)/i;

function looksBinary (buf, name) {
  if (!buf || buf.length < 1024) return false;
  if (/\.zip$/i.test(name)) return buf[0] === 0x50 && buf[1] === 0x4b;
  if (/\.(tar|tar\.gz|tgz)$/i.test(name)) return true;
  return true;
}

async function restoreTag (tag, workDir) {
  const sha = git(['rev-list', '-n', '1', `refs/tags/${tag}`]);
  const originalPage = `https://github.com/${SOURCE_OWNER}/releases/tag/${tag}`;
  const originalAssets = `https://github.com/${SOURCE_OWNER}/releases/expanded_assets/${tag}`;

  const pages = await cdx(originalPage);
  let extra = await cdx(originalAssets);

  // assets named on the release page itself are a last-ditch hint
  let title = '';
  let bodyHtml = '';
  if (pages.length) {
    const snap = playback(pages[0].timestamp, pages[0].original);
    const res = await fetchWithRetry(snap);
    await sleep(WAYBACK_DELAY);
    if (res.status === 200 && /text\/html/.test(res.contentType)) ({ title, bodyHtml } = parseReleasePage(res.body));
  } else if (ONLY_ARCHIVED) {
    // expanded_assets alone still counts as coverage
    if (!extra.length) return { tag, status: 'skipped-unarchived' };
  }

  let assets = [];
  if (extra.length) {
    const snap = playback(extra[0].timestamp, extra[0].original);
    const res = await fetchWithRetry(snap);
    await sleep(WAYBACK_DELAY);
    if (res.status === 200 && /text\/html/.test(res.contentType)) assets = parseAssets(res.body);
  }
  const archivedAssets = assets.length;
  if (!assets.length) assets = await fallbackAssets(tag);
  else {
    // Wayback lost the binaries for some of these; try the forks too
    const missing = assets.filter(a => !a.url);
    if (missing.length) {
      const fb = await fallbackAssets(tag);
      for (const name of missing.map(a => a.name)) {
        const hit = fb.find(f => f.name === name);
        if (hit) Object.assign(assets.find(a => a.name === name), { url: hit.url, source: hit.source });
      }
    }
  }
  if (!assets.length) {
    // no archived asset list: fall back to blobs whose crawl session pointed at
    // this very release, but mark them as inferred
    const seen = new Set();
    for (const blob of await assetBlobs()) {
      if (!ALLOWED_ASSET.test(blob.filename) || seen.has(blob.filename)) continue;
      if (await topTagNear(blob.timestamp) !== tag) continue;
      seen.add(blob.filename);
      assets.push({ name: blob.filename, sha256: '', size: '', url: null, source: null, inferred: true });
    }
  }

  assets = assets.filter(a => ALLOWED_ASSET.test(a.name));

  // download what we can
  const restored = [];
  const lost = [];
  mkdirSync(workDir, { recursive: true });
  for (const asset of assets) {
    if (asset.url && asset.url.startsWith('gh:')) {
      const [, repo, ...rest] = asset.url.split(':');
      const name = rest.join(':');
      try {
        await gh(['release', 'download', tag, '--repo', repo, '--pattern', name, '--dir', workDir, '--clobber']);
        const file = join(workDir, name);
        const buf = readFileSync(file);
        if (!looksBinary(buf, name)) throw new Error('not a binary');
        restored.push({ ...asset, file, sha256: createHash('sha256').update(buf).digest('hex') });
      } catch (err) {
        log(`  asset ${name} (${repo}) failed: ${err.message.split('\n')[0]}`);
        lost.push(asset);
      }
      continue;
    }
    if (!asset.url) {
      const file = join(workDir, asset.name);
      const stampHints = [...pages, ...extra].map(r => r.timestamp);
      try {
        if (!await resolveAssetCapture(tag, asset.name, stampHints, file)) throw new Error('no archived capture');
        const buf = readFileSync(file);
        const got = createHash('sha256').update(buf).digest('hex');
        if (asset.sha256 && got !== asset.sha256) {
          throw new Error(`sha256 mismatch (${got.slice(0, 12)}… != ${asset.sha256.slice(0, 12)}…, likely another build)`);
        }
        restored.push({ ...asset, file, sha256: got });
        log(`  asset ${asset.name} restored from Wayback`);
      } catch (err) {
        log(`  asset ${asset.name} (wayback) failed: ${err.message.split('\n')[0]}`);
        lost.push(asset);
      }
      continue;
    }
    try {
      const res = await fetchWithRetry(asset.url, { binary: true, tries: 3 });
      await sleep(WAYBACK_DELAY);
      const buf = res.body;
      if (res.status !== 200 || !looksBinary(buf, asset.name)) throw new Error(`bad payload (HTTP ${res.status}, ${buf.length} bytes)`);
      const file = join(workDir, asset.name);
      writeFileSync(file, buf);
      restored.push({ ...asset, file, sha256: createHash('sha256').update(buf).digest('hex') });
    } catch (err) {
      log(`  asset ${asset.name} (wayback) failed: ${err.message.split('\n')[0]}`);
      lost.push(asset);
    }
  }

  const notes = buildNotes({ tag, sha, title, bodyHtml, assets, restored, lost, archivedAssets, hasPage: pages.length > 0 });
  const prerelease = /-(alpha|beta|rc|pre|preview)/i.test(tag);
  const releaseTitle = title || `NapCat ${tag}`;

  if (DRY_RUN) {
    log(`[dry-run] ${tag} title="${releaseTitle}" assets=${restored.length}/${assets.length} archivedPage=${pages.length > 0}`);
    return { tag, status: 'dry-run', restored: restored.length, lost: lost.length };
  }

  /** Create the release over REST so API error bodies stay visible. */
  async function createRelease () {
    const res = await fetch(`https://api.github.com/repos/${REPO}/releases`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${GH_TOKEN}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'Content-Type': 'application/json',
        'User-Agent': 'napcat-archive-restorer',
      },
      body: JSON.stringify({
        tag_name: tag,
        target_commitish: sha,
        name: releaseTitle,
        body: notes,
        prerelease,
        draft: false,
      }),
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`release create HTTP ${res.status}: ${text.slice(0, 400)}`);
  }

  await createRelease();
  if (restored.length) {
    await gh(['release', 'upload', tag, ...restored.map(a => a.file), '--repo', REPO, '--clobber']);
  }
  log(`::notice::created release ${tag} (${restored.length} assets restored, ${lost.length} lost)`);
  return { tag, status: 'created', restored: restored.length, lost: lost.length };
}

function prevTagOf (sha) {
  try {
    return git(['describe', '--tags', '--abbrev=0', `${sha}^`]);
  } catch {
    return '';
  }
}

function commitHighlights (sha, prev) {
  try {
    const range = prev ? `${prev}..${sha}` : `${sha}~3..${sha}`;
    return git(['log', '--no-merges', '--format=%s', '-6', range]).split('\n').filter(Boolean);
  } catch {
    return [];
  }
}

function buildNotes ({ tag, sha, title, bodyHtml, assets, restored, lost, archivedAssets, hasPage }) {
  const lines = [];
  const commitDate = git(['log', '-1', '--format=%ad', '--date=short', sha]);
  const commitSubject = git(['log', '-1', '--format=%s', sha]);
  const prevTag = prevTagOf(sha);

  if (bodyHtml) lines.push(bodyHtml, '');
  else {
    lines.push('> ⚠️ 该版本的原始 Release 说明未被 Internet Archive 收录，以下内容由 git 历史重建。', '');
    lines.push(`- 提交：\`${sha}\``, `- 日期：${commitDate}`);
    const highlights = commitHighlights(sha, prevTag);
    if (highlights.length) {
      lines.push('', prevTag ? `- 自 ${prevTag} 以来的改动：` : '- 近期改动：', ...highlights.map(s => `  - ${s}`));
    } else {
      lines.push(`- 说明：${commitSubject}`);
    }
    if (prevTag) lines.push('', `- 完整变更：https://github.com/${REPO}/compare/${prevTag}...${tag}`);
    lines.push('');
  }

  if (assets.length) {
    lines.push('---', '', '### 产物清单（原 Release 附件，按原 SHA-256 校验）', '');
    lines.push('| 文件 | 大小 | 原始 SHA-256 | 恢复状态 |', '|:-|:-|:-|:-|');
    for (const a of assets) {
      const ok = restored.some(r => r.name === a.name);
      const hit = restored.find(r => r.name === a.name);
      const state = !ok
        ? '❌ 附件已丢失'
        : (hit.source
            ? '✅ 已从社区存档恢复'
            : (a.inferred || !a.sha256
                ? '⚠️ 已恢复（按抓取时间推断归属）'
                : (hit.sha256 === a.sha256 ? '✅ 已恢复（校验一致）' : '⚠️ 已恢复（哈希与原件不符）')));
      lines.push(`| \`${a.name}\` | ${a.size || '?'} | ${a.sha256 ? '`' + a.sha256 + '`' : 'n/a'} | ${state} |`);
    }
    if (lodossSummary(lost)) lines.push('', `> 缺失 ${lost.length} 个附件：Internet Archive 与社区存档均未保留，可凭上表哈希校验自行补档。`);
    lines.push('');
  }

  lines.push('---', '',
    `- 原始 Release：${`https://github.com/${SOURCE_OWNER}/releases/tag/${tag}`}`,
    `- 恢复来源：${hasPage || archivedAssets ? 'Internet Archive Wayback Machine' : 'git 历史'}${restored.some(r => r.source) ? ' + 社区存档仓库' : ''}`,
    '- 由 `scripts/wayback-restore.mjs` 自动重建，如与原件不符请提 issue。');
  return lines.join('\n');
}

function lodossSummary (lost) { return lost.length > 0; }

async function main () {
  const tags = selectedTags();
  log(`repo=${REPO} candidates=${tags.length} limit=${LIMIT} order=${ORDER} dry=${DRY_RUN} force=${FORCE}`);

  const existing = new Set();
  try {
    const raw = await gh(['api', `repos/${REPO}/releases?per_page=100`, '--paginate', '--jq', '.[].tag_name']);
    for (const t of String(raw).split('\n').filter(Boolean)) existing.add(t.trim());
  } catch (err) {
    log(`::warning::could not list existing releases: ${err.message.split('\n')[0]}`);
  }
  log(`existing releases: ${existing.size}`);

  const workRoot = mkdtempSync(join(tmpdir(), 'wayback-restore-'));
  const results = [];
  let created = 0;
  for (const { tag } of tags) {
    if (created >= LIMIT) break;
    if (existing.has(tag) && !FORCE) { results.push({ tag, status: 'exists' }); continue; }
    if (existing.has(tag) && FORCE && !DRY_RUN) {
      await gh(['release', 'delete', tag, '--repo', REPO, '--yes']).catch(() => {});
      existing.delete(tag);
      await sleep(600);
    }
    const workDir = join(workRoot, tag.replace(/[^\w.-]/g, '_'));
    log(`\n=== ${tag} ===`);
    try {
      const r = await restoreTag(tag, workDir);
      results.push(r);
      if (r.status === 'created' || r.status === 'dry-run') created++;
    } catch (err) {
      log(`::error::${tag}: ${err.message.split('\n')[0]}`);
      results.push({ tag, status: 'failed', error: err.message.split('\n')[0] });
      created++;
    }
    if (created < LIMIT) await sleep(1200);
  }
  rmSync(workRoot, { recursive: true, force: true });

  const counts = results.reduce((acc, r) => { acc[r.status] = (acc[r.status] || 0) + 1; return acc; }, {});
  log(`\ndone: ${JSON.stringify(counts)}`);
  summary(`\n### wayback-restore ${new Date().toISOString()}\n\n${Object.entries(counts).map(([k, v]) => `- ${k}: ${v}`).join('\n')}\n`);
  writeFileSync(join(process.cwd(), 'wayback-restore-result.json'), JSON.stringify(results, null, 2));
  if (counts.failed && counts.failed > 0) process.exitCode = 0; // resumable, partial failures are expected
}

main().catch(err => { fail((err.stack || err.message || String(err))); });
