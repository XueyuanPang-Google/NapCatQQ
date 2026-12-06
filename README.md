<img src="https://napcat.napneko.icu/assets/newnewlogo.png" width = "305" height = "411" alt="NapCat" align=right />
<div align="center">

# NapCat

_Modern protocol-side framework implemented based on NTQQ._

> 「云起兮风生，心向远方兮路未曾至。」

</div>

---

> **复活存档说明 / Revival archive**
>
> 原仓库 [NapNeko/NapCatQQ](https://github.com/NapNeko/NapCatQQ) 已于 2026-11 停止维护：代码、分支、标签与全部 Release 被一并清空，只剩一句「到这里告一段落」。
>
> 本仓库是社区复活存档：从 GitCode 镜像恢复了完整 git 历史与 761 个 tag，并逐条从 Wayback Machine 与社区存档重建 Release 产物。761 个版本已全部重建，其中 9 个版本、36 个文件（约 4.6 GiB，含 Docker 镜像 tar）找回了本体并逐个比对 SHA-256，其余版本保留产物清单与原始哈希、标注「附件已丢失」。恢复方法与来源见 [docs/RELEASES-RESTORE.md](./docs/RELEASES-RESTORE.md)。
>
> 本项目版权归原作者所有，本仓库只做存档与可用性修复。

## 状态 / Status

- **源码**：完整 git 历史、44 个分支、761 个 tag，提交哈希与原仓库一致；`main` 上 `Build NapCat Artifacts` 可正常构建出 `NapCat.Shell` 与 `NapCat.Framework`。
- **Release**：761 个版本全部重建；9 个版本带回 36 个文件（约 4.6 GiB，含 Docker 镜像），其余保留原始产物清单与 SHA-256，附件标注「已丢失」。
- **文档**：README 的死链、错引号、错编号已修，文档改指仍可访问的镜面；恢复细节见 [docs/RELEASES-RESTORE.md](./docs/RELEASES-RESTORE.md)。
- **校验**：`verify-attachments` 每周核对附件哈希，附件与原件或独立镜像不一致会让 CI 失败。

## Docker 镜像（存档）

官方镜像既不在 GHCR 也不在 Docker Hub 了：`ghcr.io/napneko/napcat` 返回 403，Docker Hub 上
`mlikiowa/napcat-docker`、`napneko/napcat` 等均为 404（2026-12-06 实测）。它们原本由两个已被删除的仓库
`NapNeko/NapCat-Docker`、`NapNeko/NapCat-Framework-Docker` 构建推送，仓库一没，镜像也随之消失。

唯一幸存的是发版时导出成 tar 的镜像（镜像内 RepoTag 为 `mlikiowa/napcat-docker:<版本>`），本仓库已收回：

| 版本 | amd64 | arm64 |
|:-|:-|:-|
| v4.18.42（最后一版） | ✅ | ✅ |
| v4.18.19 | ✅ | ✅ |
| v4.17.23 | ✅（fallback v4.17.22） | — |
| v4.15.0 | ✅ | ✅ |

每个 `.tar` 旁都附了原发布的 `.sha256`，先校验再导入：

```bash
sha256sum -c napcat-docker-v4.18.42-amd64.tar.sha256   # 校验
docker load -i napcat-docker-v4.18.42-amd64.tar        # 导入 → mlikiowa/napcat-docker:v4.18.42
docker images | grep -i napcat
```

镜像内已带运行环境，启动方式与原版一致（挂载 `./napcat/config`、映射 WebUI 与 OneBot 端口）。
**其余版本没有镜像可用**——Registry 里的旧 tag 已随上游一起删除，只能靠这些 tar 保底。

### 自建镜像（GHCR，按原始步骤重建）

原镜像的构建仓库也没了，但它的完整构建文件从存活分叉 `j-dank/NapCat-Docker` 拿了回来，
放在 [docker/napcat-docker](./docker/napcat-docker)，并配好了两个工作流。已发布：

```bash
docker pull ghcr.io/xueyuanpang-google/napcat-docker:v4.18.42   # 也可用 :latest
```

- `docker-base`：自建 base（Ubuntu 22.04 + Xvfb 等依赖 + 从归档镜像里取出的 Linux QQ）
- `docker-image`：指定任意 release tag，下载该版本 `NapCat.Shell.zip`，构建 amd64+arm64 并推送

> 这是"按原始步骤重建的同款镜像"，不是原镜像本体；原镜像本体只有上面那些 tar。
> 腾讯的 linuxqq 下载链接已全部 404，所以 QQ 运行时改为从归档镜像中提取（同一版本，且不再依赖 CDN）。

## New Framework?

可以试试更新更好用的 [SnowLuma](https://github.com/SnowLuma/SnowLuma) 作为 NapCat GUI 替代品。

## Welcome

- NapCatQQ is a modern implementation of the Bot protocol based on NTQQ.
  - NapCatQQ 是现代化的基于 NTQQ 的 Bot 协议端实现

## Feature

- **Easy to Use**
  - 作为初学者能够轻松使用.
- **Quick and Efficient**
  - 在低内存操作系统长时运行.
- **Rich API Interface**
  - 完整实现了大部分标准接口.
- **Stable and Reliable**
  - 持续稳定的开发与维护.

## Quick Start

可前往本仓库的 [Releases](https://github.com/XueyuanPang-Google/NapCatQQ/releases/) 页面下载最新版本；历史版本由存档恢复，部分版本缺少附件，请以各 Release 的说明为准。

**首次使用**请务必查看以下文档了解安装与使用教程。

> 项目非盈利，涉及对接问题 / 基础问题 / 下层框架问题请自行搜索解决，本项目社区不提供此类解答。

## Link

| Docs | [![Cloudflare.Pages](https://img.shields.io/badge/docs%20on-Cloudflare.Pages-blue)](https://napcat.pages.dev/) | [![Cloudflare.Pages2](https://img.shields.io/badge/docs%20on-Cloudflare.Pages2-blue)](https://napneko.pages.dev/) | [![Cloudflare.HKServer](https://img.shields.io/badge/docs%20on-Cloudflare.HKServer-informational)](https://napcat.napneko.icu/) |
|:-:|:-:|:-:|:-:|

| Docs | [![Github.IO](https://img.shields.io/badge/docs%20on-Github.IO-orange)](https://web.archive.org/web/20251122082838/https://napneko.github.io/) | [![Cloudflare.Worker](https://img.shields.io/badge/docs%20on-Cloudflare.Worker-black)](https://web.archive.org/web/20251109082300/https://napneko.github.io/guide/install) | [![NapCat.Top](https://img.shields.io/badge/docs%20on-NapCat.Top-red)](https://web.archive.org/web/2026/https://napcat.top/) |
|:-:|:-:|:-:|:-:|

| QQ Group | [![NapCat Family Group 4](https://img.shields.io/badge/NapCat%20Family%20Group%204-Join-blue)](https://qm.qq.com/q/E4nfkGD6oK) | [![NapCat Family Group 3](https://img.shields.io/badge/NapCat%20Family%20Group%203-Join-blue)](https://qm.qq.com/q/XyiyGPqa42) | [![NapCat Family Group 2](https://img.shields.io/badge/NapCat%20Family%20Group%202-Join-blue)](https://qm.qq.com/q/gq18RH7o7S) | [![NapCat Family Group 1](https://img.shields.io/badge/NapCat%20Family%20Group%201-Join-blue)](https://qm.qq.com/q/VwpnklcXqo) |
|:-:|:-:|:-:|:-:|:-:|

| Telegram | [![Telegram](https://img.shields.io/badge/Telegram-napcatqq-blue)](https://t.me/napcatqq) |
|:-:|:-:|

| DeepWiki | [![Ask DeepWiki](https://deepwiki.com/badge.svg)](https://deepwiki.com/NapNeko/NapCatQQ) |
|:-:|:-:|

> QQ群因为特殊原因需要入群密钥，请在 webui 关于页面获取，仅最新的 100 个版本以内有效。

社区相关日后会进一步加强审核，并严格限制一定时间的入群人数，请具备一定编程基础和问题解决能力再申请入群。

[困困猫猫的高中](https://qm.qq.com/q/14aUVclRUA)

## Thanks

- [Lagrange](https://github.com/LagrangeDev/Lagrange.Core) 对本项目的大力支持 参考部分代码 已获授权

- [AstrBot](https://github.com/AstrBotDevs/AstrBot) 是完美适配本项目的 LLM Bot 框架 在此推荐一下

- [MaiBot](https://github.com/MaiM-with-u/MaiBot) 一只赛博群友 麦麦 Bot 框架 在此推荐一下

- [qq-chat-exporter](https://github.com/shuakami/qq-chat-exporter/) 基于 NapCat 的消息导出工具 在此推荐一下

- 还要感谢 [Internet Archive](https://web.archive.org/) 与各社区存档仓库，让这些历史版本得以重见天日

- 不过最最重要的 还是需要感谢屏幕前的你哦~

---

## License

本项目采用 混合协议 开源，因此使用本项目时，你需要注意以下几点：

1. 第三方库代码或修改部分遵循其原始开源许可.
2. 本项目获取部分项目授权而不受部分约束.
3. 项目其余逻辑代码采用[本仓库开源许可](./LICENSE).

**本仓库仅用于提高易用性，实现消息推送类功能，此外，禁止任何项目未经仓库主作者授权基于 NapCat 代码开发。使用请遵守当地法律法规，由此造成的问题由使用者和提供违规使用教程者负责。**
