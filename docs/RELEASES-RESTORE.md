# Release 恢复记录 / Release restoration

## 发生了什么

2026 年 11 月，上游 `NapNeko/NapCatQQ` 停止维护。仓库里的代码、分支、760 个 tag 与全部 Release
在 `363a5956`、`105f38e3` 两次提交里被清空，README 只留下「到这里告一段落」。
上游现在只剩一个 `main` 分支、0 个 tag，本仓库是这些历史版本目前唯一可查的副本。

本仓库是社区存档：

- 完整 git 历史、分支与 tag 取自 GitCode 镜像 `gh_mirrors/na/NapCatQQ`（2026-10-21 的最后状态）。
- Release 页面与附件从 Internet Archive Wayback Machine 与几个社区仓库逐条重建。

## 怎么恢复的

`scripts/wayback-restore.mjs`（由 `.github/workflows/wayback-releases.yml` 手动触发）对每个 tag 依次执行：

1. 用 CDX API 查 `releases/tag/<tag>` 与 `releases/expanded_assets/<tag>` 的历史快照；
2. 用快照还原原始 Release 说明；没有快照的版本，用 git 提交信息重建，并在正文里明确标注；
3. 从快照的附件清单里取回原始文件名、大小与 **SHA-256**，再逐个尝试取回附件本体；
4. 附件优先取 Wayback 存档；取不到时回退到社区存档仓库；
5. 下载后重算 SHA-256 与原件比对，不符就不上传——宁可缺件，也不张冠李戴；
6. 通过 GitHub API 建立 Release，并把来源和校验值写进正文。

脚本是幂等的：已存在的 Release 会跳过，中断后重跑即可。产物清单里每一行都会标出
「已恢复（校验一致）/ 附件已丢失」，因此哪一版缺件一眼可见。

## 恢复结果（2026-12-05）

- **761 / 761** 个 tag 全部重建了 Release，无一遗漏，`latest` 指向最后一版 `v4.18.42`。
- **58** 个版本用回了 Internet Archive 保存的原始 Release 说明；其余由 git 历史重建，并在正文首行标注。
- **9** 个版本找回了安装包，共 **36 个文件、约 4.6 GiB**（含 Docker 镜像 tar），每个文件都与原件 SHA-256 比对过：
  v1.6.4、v4.8.93、v4.8.103、v4.8.104、v4.8.120、v4.15.0、v4.17.23、v4.18.19、v4.18.42。
- 其余版本的正文保留了完整产物清单与原始 SHA-256，只是附件本身已无人留存，标为「附件已丢失」。

## 已知局限

- Wayback 一共只抓到 33 个版本的附件清单页与 14 个附件本体，且 2026-10 之后基本没有抓取；因此 2026 年的版本大多只有说明、没有安装包。
- 社区仓库（`XingYunStar`、`lingyezhixing`、`Billtranscend`、`Ming-QWQ520`、`kongdaokeji`）只保留了 v4.15.0 及之后的少数版本，更早的版本无处可寻。
- 少数快照没抓到附件清单，只能凭「该附件与某次页面抓取属于同一分钟级会话」推断归属，这类正文标注为「按抓取时间推断归属」，共 2 个版本（v1.6.4、v4.8.120），且无法用哈希交叉验证。
- 早期还有几份附件疑似张冠李戴（同一哈希出现在多个版本上），已全部摘除并在说明里改回「附件已丢失」——宁可缺件，不放错件。
- 两处记录是 2024 年的 S3 链接，Wayback 只存了跳转、没存对象，无法取回；脚本已跳过。
- 2026-10-05 之后的 tag 在镜像里存在但上游 Releases 早已停更，这些 Release 只有提交记录，没有原始说明。

## 校验

`scripts/verify-assets.mjs`（由 `.github/workflows/verify-attachments.yml` 每周一跑一次，也可手动触发）
会逐个版本重新核对附件：

- 与 Internet Archive 记录的原始 SHA-256 对比：`match` 一致，`mismatch` 不一致（脚本非零退出，CI 亮红灯）。
- 原页面没抓到清单的附件（即从社区仓库取的），改与 `XingYunStar`、`lingyezhixing`、`Billtranscend`、`Ming-QWQ520`
  等独立存档仓库比对：全部一致记 `cross-repo-match`，任一不一致记 `mirror-disagrees`。
- 两份证据都拿不到的记 `no-reference` / `reference-without-digest`，单独列出，不算通过。

最近一次在 CI 内的结果：21 个附件中 7 个与原件哈希一致、11 个与多个独立镜像互相印证；剩下 3 个
（v1.6.4 两个、v4.8.120 一个）来自 2024 年不显示哈希的旧页面或根本没有归档页面，只能标注为无法核对。

发现不一致时用 `node scripts/detach-asset.mjs <tag> <file>` 摘掉附件并把说明改回「附件已丢失」，
再用 `FORCE=true` 重跑对应 tag。

> Internet Archive 在 2026-12 连续多日不稳定。脚本对此有专门的熔断与等待逻辑：归档不可用时会
> 等待冷却后重试，整轮都不可用则以 `skipped-archive-down` 结束——绝不把「抓不到」写成「不存在」。

## 仓库设置上的调整

- `Auto Release Docker`、`Trigger Docker Publish on Release` 两个工作流被停用：它们靠镜像仓库的凭据发布容器，
  本存档没有这些凭据，每次发版都会失败并刷一屏红灯。需要时在 Actions 页面手动启用并补上 secrets 即可。
- 其余原仓库的 CI（`Build NapCat Artifacts`、`Build PR`、`Release Publish`、`Release Tag`、`Release Downstream`）
  原样保留，`main` 上的构建是通的。
- 恢复与校验用的两个工作流是新增的：`wayback-restore`（按 tag 重建 Release）与 `verify-attachments`（核对哈希）。

## Docker 镜像

镜像本身不在这个仓库里——上游由 `NapNeko/NapCat-Docker`、`NapNeko/NapCat-Framework-Docker` 两个独立仓库
构建并推到 `mlikiowa/napcat-docker` 与 `ghcr.io/napneko/napcat`，两个仓库随主仓库一起被删，Registry 里的
镜像也一并消失（2026-12-06 实测：GHCR 403，Docker Hub 各候选均 404）。

幸存的是发版时导出并挂到 Release 的 `napcat-docker-<版本>-<架构>.tar`（OCI 布局，RepoTag 为
`mlikiowa/napcat-docker:<版本>`）。已收回的版本：

| 版本 | 架构 | 大小 | 校验 |
|:-|:-|:-|:-|
| v4.18.42 | amd64 / arm64 | 583 / 569 MB | `.sha256` 一致 |
| v4.18.19 | amd64 / arm64 | 569 / 555 MB | `.sha256` 一致 |
| v4.17.23 | amd64（fallback v4.17.22） | 720 MB | `.sha256` 一致 |
| v4.15.0 | amd64 / arm64 | 578 / 563 MB | `.sha256` 一致 |

恢复时不是"照抄"：`scripts/attach-mirror-asset.mjs` 会读镜像站同版本的 `<文件>.sha256` 边车文件，
只有文件哈希与边车内容完全相等才会上传，所以每个 tar 都能证明是原发布的那一份。

## 想补档？

1. 手上有旧版本安装包：欢迎提 issue 或直接给对应 Release 补附件，SHA-256 见各 Release 正文。
2. 发现某个附件还原错了（版本对不上）：提 issue 并附上正确文件即可，`sha256` 一比对就清楚。

## 致谢

Internet Archive、GitCode 镜像，以及上述几个社区存档仓库。版权归 NapCat 原作者所有。
