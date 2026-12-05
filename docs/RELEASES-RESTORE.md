# Release 恢复记录 / Release restoration

## 发生了什么

2026 年 11 月，上游 `NapNeko/NapCatQQ` 停止维护。仓库里的代码、分支、760 个 tag 与全部 Release
在 `363a5956`、`105f38e3` 两次提交里被清空，README 只留下「到这里告一段落」。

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

## 覆盖范围与已知局限

- Wayback 只抓到约 60 个 tag 的页面和 13 个附件本体，集中在 v1.6.4、v2.4.4、v4.8.9x–v4.9.7x、v4.10.9。
- 社区仓库（`XingYunStar`、`lingyezhixing`、`Billtranscend`、`Ming-QWQ520`、`kongdaokeji`）只保留了 v4.15.0 及之后的少量版本。
- v1.0–v1.5、v1.7–v2.3、v2.5–v4.7、v4.8.0–v4.8.9x、v4.9.8x、v4.10–v4.14、v4.16 目前**没有**已知的附件存档。
  这些版本仍然重建了 Release 页面与 SHA-256 清单，补档时可以据此校验。
- 部分快照只记录了「某个时间点有人在下载列表页顶部的版本」，这类附件按抓取时间归属，
  正文里标注为「按抓取时间推断归属」，并尽量用 SHA-256 交叉验证。
- 少数快照里的下载 URL 带编码尾巴（`%60`、`%5C`），脚本会逐个探测能解析到实体的那一条。

## 想补档？

1. 手上有旧版本安装包：欢迎提 issue 或直接给对应 Release 补附件，SHA-256 见各 Release 正文。
2. 发现某个附件还原错了（版本对不上）：提 issue 并附上正确文件即可，`sha256` 一比对就清楚。

## 致谢

Internet Archive、GitCode 镜像，以及上述几个社区存档仓库。版权归 NapCat 原作者所有。
