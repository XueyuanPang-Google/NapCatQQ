#!/usr/bin/env node
/**
 * audit-restore.mjs — report on how complete the Release restoration is.
 *
 * Read-only. Compares every tag with the releases that exist, totals the assets
 * that could be recovered, and writes a markdown report to stdout.
 *
 *   GH_TOKEN=... node scripts/audit-restore.mjs > report.md
 */

const REPO = process.env.REPO || 'XueyuanPang-Google/NapCatQQ';
const token = process.env.GH_TOKEN || process.env.GITHUB_TOKEN;
if (!token) { console.error('GH_TOKEN required'); process.exit(1); }

async function api (path) {
  const res = await fetch(`https://api.github.com${path}`, {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'napcat-restore-audit',
    },
  });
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

const tags = (await paginate(`/repos/${REPO}/tags`)).map(t => t.name);
const releases = await paginate(`/repos/${REPO}/releases`);
const byTag = new Map(releases.map(r => [r.tag_name, r]));

const missing = tags.filter(t => !byTag.has(t));
const extra = releases.filter(r => !tags.includes(r.tag_name)).map(r => r.tag_name);
const withAssets = releases.filter(r => r.assets.length > 0);
const restoredAssets = withAssets.reduce((n, r) => n + r.assets.length, 0);
const restoredBytes = withAssets.reduce((n, r) => n + r.assets.reduce((m, a) => m + a.size, 0), 0);
const lostRefs = releases.filter(r => (r.body || '').includes('附件已丢失'));
const archivedNotes = releases.filter(r => !(r.body || '').includes('由 git 历史重建'));
const inferred = releases.filter(r => (r.body || '').includes('按抓取时间推断归属'));

const md = [];
md.push('# Release restoration audit', '');
md.push(`- generated: ${new Date().toISOString()}`);
md.push(`- tags: ${tags.length}`);
md.push(`- releases: ${releases.length}`);
md.push(`- tags without a release: ${missing.length}`);
md.push(`- releases with restored assets: ${withAssets.length} (${restoredAssets} files, ${(restoredBytes / 1024 / 1024).toFixed(1)} MiB)`);
md.push(`- releases using archived original notes: ${archivedNotes.length}`);
md.push(`- releases with an inferred asset attribution: ${inferred.length}`);
md.push('');
if (missing.length) {
  md.push('## Tags without a release', '');
  for (const t of missing) md.push(`- \`${t}\``);
  md.push('');
}
if (extra.length) {
  md.push('## Releases without a matching tag', '');
  for (const t of extra) md.push(`- \`${t}\``);
  md.push('');
}
if (withAssets.length) {
  md.push('## Releases with restored assets', '', '| Release | Files | Size |', '|:-|:-|:-|');
  for (const r of withAssets) {
    const size = r.assets.reduce((m, a) => m + a.size, 0);
    md.push(`| ${r.tag_name} | ${r.assets.map(a => `\`${a.name}\``).join('<br>')} | ${(size / 1024 / 1024).toFixed(1)} MiB |`);
  }
  md.push('');
}
if (lostRefs.length) {
  md.push(`## Releases documenting lost assets (${lostRefs.length})`, '');
  md.push(lostRefs.map(r => r.tag_name).sort().join(', '));
  md.push('');
}

const report = md.join('\n');
process.stdout.write(report);
