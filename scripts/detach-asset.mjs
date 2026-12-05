/**
 * Remove a mis-attributed attachment and correct the release notes.
 *
 *   GH_TOKEN=... node scripts/detach-asset.mjs <tag> <asset-name>...
 *
 * Used when a restored file turns out to belong to a different release: the
 * bytes are dropped from the release and the table row is rewritten to "missing"
 * so the record stays honest.
 */

const REPO = process.env.REPO || 'XueyuanPang-Google/NapCatQQ';
const token = process.env.GH_TOKEN || process.env.GITHUB_TOKEN;
if (!token) { console.error('GH_TOKEN required'); process.exit(1); }

const [tag, ...names] = process.argv.slice(2);
if (!tag || !names.length) { console.error('usage: detach-asset.mjs <tag> <asset-name>...'); process.exit(1); }

const headers = {
  Authorization: `Bearer ${token}`,
  Accept: 'application/vnd.github+json',
  'X-GitHub-Api-Version': '2022-11-28',
  'User-Agent': 'napcat-archive-restorer',
  'Content-Type': 'application/json',
};

const res = await fetch(`https://api.github.com/repos/${REPO}/releases/tags/${tag}`, { headers });
if (!res.ok) { console.error(`GET release ${tag}: HTTP ${res.status}`); process.exit(1); }
const release = await res.json();

for (const name of names) {
  const asset = release.assets.find((a) => a.name === name);
  if (!asset) { console.log(`  ${name}: not attached, nothing to do`); continue; }
  const del = await fetch(`https://api.github.com/repos/${REPO}/releases/assets/${asset.id}`, { method: 'DELETE', headers });
  console.log(`  ${name}: delete -> HTTP ${del.status}`);
}

let body = release.body || '';
for (const name of names) {
  body = body.replace(
    new RegExp(`^\\| \`${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\` \\|([^|]*)\\|([^|]*)\\|[^|]*\\|$`, 'm'),
    `| \`${name}\` |$1|$2| ❌ 附件已丢失 |`,
  );
}
const lostCount = (body.match(/❌ 附件已丢失/g) || []).length;
body = body.replace(/^> 缺失 \d+ 个附件：/m, `> 缺失 ${lostCount} 个附件：`);

const patch = await fetch(`https://api.github.com/repos/${REPO}/releases/${release.id}`, {
  method: 'PATCH',
  headers,
  body: JSON.stringify({ body }),
});
console.log(`  notes patch -> HTTP ${patch.status}`);
if (!patch.ok) console.log(await patch.text());
