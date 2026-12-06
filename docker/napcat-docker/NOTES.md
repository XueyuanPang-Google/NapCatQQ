# NapCat-Docker 的复原与重建

原仓库 [`NapNeko/NapCat-Docker`](https://github.com/NapNeko/NapCat-Docker) 随主仓库一起被删
（2026-11-12），Docker Hub 上的 `mlikiowa/napcat-docker` 也一并消失（2026-12-06 实测 404/403）。
但**整个仓库还能拿回来**，这里就是拿回来的那份，并配好了重建流程。

## 这份文件从哪来

- 主体：存活的分叉 [`j-dank/NapCat-Docker`](https://github.com/j-dank/NapCat-Docker)（上游删库后 fork 被脱钩，
  内容仍是原样：`Dockerfile`、`base/Dockerfile`、`entrypoint.sh`、`get_artifacts.sh`、`templates/`、`compose/`、
  以及 4 个原始工作流）。
- 交叉验证：Internet Archive 抓取的 `raw.githubusercontent.com/NapNeko/NapCat-Docker/...`
  （Dockerfile 2026-03-27、entrypoint 2025-09-07、README 2026-09-20）与分叉内容一致。
- 权威对照：从幸存镜像 tar 的 OCI config 读出的层历史，与这里的 `base/Dockerfile` + `Dockerfile` 逐步吻合
  （基座 Ubuntu 22.04.5、QQ deb `linuxqq_3.2.34-53644`、9 个模板、两个 VOLUME、ENTRYPOINT）。

## 相对原版改了什么

| 位置 | 改动 | 原因 |
|:-|:-|:-|
| `Dockerfile` | `FROM ghcr.io/xueyuanpang-google/napcat-docker:base` | 原 `mlikiowa/napcat-docker:base` 已从 Registry 删除 |
| `base/Dockerfile` | 补回 `ffmpeg` | 镜像历史里有它（`entrypoint.sh` 也导出 `FFMPEG_PATH`），分叉版本漏了 |
| `get_artifacts.sh` | 从本仓库的 Release 取 `NapCat.Shell.zip` | 原仓库 Release 已不存在 |

其余文件未改，`entrypoint.sh`、`templates/` 与 v4.18.42 镜像内的一致（模板 9 份，540–912 字节）。

## 重建

1. `docker-base` 工作流：构建并推送 `ghcr.io/<owner>/napcat-docker:base`（amd64+arm64）。
2. `docker-image` 工作流：指定版本（或取最新），下载该版本 `NapCat.Shell.zip`，构建并推送
   `ghcr.io/<owner>/napcat-docker:<版本>` 与 `:latest`。

已发布并验证：`ghcr.io/xueyuanpang-google/napcat-docker:v4.18.42`（amd64+arm64），
CI 里回拉该镜像做过冒烟测试——`/opt/QQ/resources/app/loadNapCat.js` 存在、`/app/templates` 有 9 份模板。

推出来的镜像按原始步骤构建，功能等同；**它不是原来的镜像本体**——原镜像本体只有 Release 里那几个 tar。

## 仍在 Registry 上的原版

没有。`ghcr.io/napneko/napcat` 403、Docker Hub `mlikiowa/napcat-docker` / `napneko/napcat` 均 404。
想用原版请 `docker load` Release 里的 tar（v4.15.0 / v4.17.23 / v4.18.19 / v4.18.42）。
