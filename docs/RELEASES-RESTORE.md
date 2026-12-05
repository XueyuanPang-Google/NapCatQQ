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

- **760 / 760** 个 tag 全部重建了 Release，无一遗漏，`latest` 指向最后一版 `v4.18.41`。
- **58** 个版本用回了 Internet Archive 保存的原始 Release 说明；其余由 git 历史重建，并在正文首行标注。
- **11** 个版本找回了安装包，共 **26 个文件、约 2.2 GiB**，每个文件都与原件 SHA-256 比对过：
  v1.5.5、v1.6.1、v1.6.4、v4.8.93、v4.8.103、v4.8.104、v4.8.105、v4.8.120、v4.15.0、v4.17.23、v4.18.19。
- 其余版本的正文保留了完整产物清单与原始 SHA-256，只是附件本身已无人留存，标为「附件已丢失」。

## 已知局限

- Wayback 一共只抓到 33 个版本的附件清单页与 14 个附件本体，且 2026-10 之后基本没有抓取；因此 2026 年的版本大多只有说明、没有安装包。
- 社区仓库（`XingYunStar`、`lingyezhixing`、`Billtranscend`、`Ming-QWQ520`、`kongdaokeji`）只保留了 v4.15.0 及之后的少数版本，更早的版本无处可寻。
- 少数快照没抓到附件清单，只能凭「该附件与某次页面抓取属于同一分钟级会话」推断归属，这类正文标注为「按抓取时间推断归属」，共 7 个版本。
- 两处记录是 2024 年的 S3 链接，Wayback 只存了跳转、没存对象，无法取回；脚本已跳过。
- 2026-10-05 之后的 tag 在镜像里存在但上游 Releases 早已停更，这些 Release 只有提交记录，没有原始说明。

## 校验

`scripts/verify-assets.mjs`（由 `.github/workflows/verify-attachments.yml` 每周一跑一次，也可手动触发）
会重新读取每个版本的归档附件清单，把 GitHub 记录的附件哈希与原件哈希对比：

- `match`：一致。
- `mismatch`：不一致——脚本以非零退出码失败，CI 会亮红灯。
- `no-reference` / `reference-without-digest`：原页面没抓到清单或清单里没有哈希，无法核对，单独列出。

发现不一致时用 `node scripts/detach-asset.mjs <tag> <file>` 摘掉附件并把说明改回「附件已丢失」，
再用 `FORCE=true` 重跑对应 tag。

## 仓库设置上的调整

- `Auto Release Docker`、`Trigger Docker Publish on Release` 两个工作流被停用：它们靠镜像仓库的凭据发布容器，
  本存档没有这些凭据，每次发版都会失败并刷一屏红灯。需要时在 Actions 页面手动启用并补上 secrets 即可。
- 其余原仓库的 CI（`Build NapCat Artifacts`、`Build PR`、`Release Publish`、`Release Tag`、`Release Downstream`）
  原样保留，`main` 上的构建是通的。
- 恢复与校验用的两个工作流是新增的：`wayback-restore`（按 tag 重建 Release）与 `verify-attachments`（核对哈希）。

## 想补档？

1. 手上有旧版本安装包：欢迎提 issue 或直接给对应 Release 补附件，SHA-256 见各 Release 正文。
2. 发现某个附件还原错了（版本对不上）：提 issue 并附上正确文件即可，`sha256` 一比对就清楚。

## 致谢

Internet Archive、GitCode 镜像，以及上述几个社区存档仓库。版权归 NapCat 原作者所有。
