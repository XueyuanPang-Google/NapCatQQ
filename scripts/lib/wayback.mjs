/**
 * Shared helpers for the Wayback-backed release restoration tools.
 *
 * Wayback answers undici with 503/504 while curl on the same host succeeds, and
 * it serves gzip bodies without content-encoding unless asked to decode, so all
 * HTTP here goes through curl with --compressed.
 */

import { execFileSync } from 'node:child_process';
import { readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

export const WAYBACK = 'https://web.archive.org';
export const SOURCE_OWNER = 'NapNeko/NapCatQQ';
export const SOURCE_REPO_ID = '777721566';
export const WAYBACK_DELAY = Number(process.env.WAYBACK_DELAY || 800);

let logFn = (m) => console.log(m);
export function setLogger (fn) { logFn = fn; }

export function epoch (stamp) {
  return Date.UTC(
    Number(stamp.slice(0, 4)), Number(stamp.slice(4, 6)) - 1, Number(stamp.slice(6, 8)),
    Number(stamp.slice(8, 10)), Number(stamp.slice(10, 12)), Number(stamp.slice(12, 14)));
}

export async function fetchWithRetry (url, { tries = 4, binary = false, timeout = 180 } = {}) {
  let lastErr;
  for (let i = 0; i < tries; i++) {
    const file = join(tmpdir(), `napcat-fetch-${process.pid}-${Date.now()}-${i}`);
    try {
      const meta = execFileSync('curl', [
        '-sS', '-L', '--compressed', '--connect-timeout', '15', '--max-time', String(timeout),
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
      // a refused/timed-out connection means the host is down, not busy: do not
      // burn the whole retry budget before the caller can notice
      if (err.status === 28 || /Failed to connect|Connection timed out/i.test(String(err.stderr || ''))) {
        logFn(`  connection to ${new URL(url).host} failed: ${lastErr.message.split('\n')[0]}`);
        throw lastErr;
      }
    }
    const backoff = Math.min(4000 * 2 ** i, 30000) + Math.floor(Math.random() * 2000);
    logFn(`  retry ${i + 1}/${tries} in ${backoff}ms (${lastErr.message})`);
    await sleep(backoff);
  }
  throw lastErr;
}

/**
 * Circuit breaker. When the archive host itself is unreachable (connection
 * refused/timeout — as opposed to a busy 5xx), retrying every tag turns a
 * five-minute job into an hour of timeouts. So failures pause archive requests
 * for a cooldown — and the job *waits out* the cooldown instead of skipping the
 * remaining tags, because skipping would silently report "nothing archived" for
 * everything after the outage. After a few such pauses the archive is taken to
 * be down for the day and every request fails fast.
 */
const BREAKER_THRESHOLD = Number(process.env.WAYBACK_BREAKER || 3);
const BREAKER_COOLDOWN_MS = Number(process.env.WAYBACK_BREAKER_COOLDOWN || 5 * 60_000);
const MAX_PAUSES = Number(process.env.WAYBACK_MAX_PAUSES || 4);
const PAUSE_WAIT_CAP = Number(process.env.WAYBACK_PAUSE_CAP || 10 * 60_000);
let consecutiveFailures = 0;
let pauseUntil = 0;
let pauses = 0;

export function waybackDown () { return pauses >= MAX_PAUSES; }

function isHostFailure (err) {
  return err.status === 28 || /Failed to connect|Connection timed out|Could not resolve host/i.test(String(err.stderr || err.message || ''));
}

function noteFailure (err) {
  if (!isHostFailure(err)) return; // a busy archive is not an outage
  consecutiveFailures++;
  if (consecutiveFailures >= BREAKER_THRESHOLD) {
    consecutiveFailures = 0;
    pauses++;
    pauseUntil = Date.now() + BREAKER_COOLDOWN_MS;
    logFn(`::warning::Wayback Machine unreachable (${err.message.split('\n')[0]}); pausing archive requests for ${BREAKER_COOLDOWN_MS >= 60_000 ? `${Math.round(BREAKER_COOLDOWN_MS / 60_000)} min` : `${Math.round(BREAKER_COOLDOWN_MS / 1000)} s`} (${pauses}/${MAX_PAUSES})`);
  }
}

function noteSuccess () {
  consecutiveFailures = 0;
  pauseUntil = 0;
}

/** Wait out an archive outage instead of letting it corrupt the remaining work. */
async function ensureWayback () {
  while (Date.now() < pauseUntil) {
    if (pauses >= MAX_PAUSES) return false;
    const wait = Math.min(pauseUntil - Date.now(), PAUSE_WAIT_CAP);
    logFn(`  waiting ${Math.round(wait / 1000)}s for the archive to come back`);
    await sleep(wait);
    pauseUntil = 0;
  }
  return pauses < MAX_PAUSES;
}

export async function cdx (target, { onlyOk = true, prefix = false, collapse = false, from = '', to = '' } = {}) {
  if (!await ensureWayback()) return [];

  const q = new URLSearchParams({
    url: target,
    output: 'json',
    fl: 'timestamp,statuscode,original',
    limit: '-5',
  });
  if (onlyOk) q.set('filter', 'statuscode:200');
  if (from) q.set('from', from);
  if (to) q.set('to', to);
  if (prefix) {
    q.set('matchType', 'prefix');
    q.set('limit', '-300');
  }
  if (collapse) q.set('collapse', 'urlkey');

  let res;
  try {
    res = await fetchWithRetry(`${WAYBACK}/cdx/search/cdx?${q}`);
    noteSuccess();
  } catch (err) {
    noteFailure(err);
    logFn(`::warning::cdx ${target} failed: ${err.message.split('\n')[0]}`);
    res = { status: 0, body: '' };
  }
  await sleep(WAYBACK_DELAY);
  if (res.status !== 200) return [];
  try {
    const rows = JSON.parse(res.body);
    return rows.slice(1).map(([timestamp, statuscode, original]) => ({ timestamp, statuscode, original }));
  } catch {
    return [];
  }
}

export function playback (timestamp, original) {
  return `${WAYBACK}/web/${timestamp}id_/${original}`;
}

export function decodeEntities (s) {
  return s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&#x27;/g, "'");
}

/**
 * Parse an archived expanded_assets page.
 *
 * Each asset is one <li> block: the download link, then the "sha256:…" digest
 * (2025+) and the human-readable size. Segmenting by block is what keeps the
 * digest attached to the right file — a fixed-width window happily picks up the
 * next asset's checksum and silently mislabels a build.
 */
export function parseAssets (html) {
  const assets = [];
  const seen = new Set();
  const blocks = html.includes('<li') ? html.split('<li').slice(1) : [html];

  for (const block of blocks) {
    const href = block.match(/\/releases\/download\/[^/]+\/([^"]+)"/);
    if (!href) continue;
    const name = decodeURIComponent(href[1]).replace(/[`"'\\]+$/, '');
    if (seen.has(name)) continue;
    const sha = block.match(/sha256:([a-f0-9]{64})/);
    const size = block.match(/([\d.]+\s*(?:Bytes|KB|MB|GB))/i);
    seen.add(name);
    assets.push({ name, sha256: sha ? sha[1] : '', size: size ? size[1] : '', url: null, source: null });
  }
  return assets;
}

export function looksBinary (buf, name) {
  if (!buf || buf.length < 1024) return false;
  if (/\.zip$/i.test(name)) return buf[0] === 0x50 && buf[1] === 0x4b;
  return true;
}

export function stripWayback (html) {
  return html
    .replace(/https?:\/\/web\.archive\.org\/web\/\d+(?:[a-z]{2}_)?\//g, '')
    .replace(/\s+data-(?:hovercard|error-text|permission-text|id|url|target|view-component)="[^"]*"/g, '');
}

export function sameName (a, b) {
  const norm = (s) => s.replace(/[`"'\\]+$/g, '').trim().toLowerCase();
  return norm(a) === norm(b);
}
