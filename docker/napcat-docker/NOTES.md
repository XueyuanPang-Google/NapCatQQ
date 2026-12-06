# NapCat-Docker 的残骸与重建依据

原仓库 [`NapNeko/NapCat-Docker`](https://github.com/NapNeko/NapCat-Docker) 已随主仓库一起删除
（2026-11-12），Docker Hub 上的 `mlikiowa/napcat-docker` 也一并消失（2026-12-06 实测 404/403）。
这里存的是从 Internet Archive 捞回的构建文件，以及从幸存镜像 tar 里读出的完整构建步骤——
有这两样，镜像可以按原样重建。

## 文件来源

| 文件 | 来源 | 抓取时间 |
|:-|:-|:-|
| `Dockerfile` | `raw.githubusercontent.com/NapNeko/NapCat-Docker/refs/heads/main/Dockerfile` | 2026-03-27 |
| `entrypoint.sh` | 同上 `/entrypoint.sh` | 2025-09-07 |
| `get_artifacts.sh` | 同上 `/get_artifacts.sh` | 2026-03-27 |
| `README.md` | 同上 `/README.md` | 2026-09-20 |

注意：**镜像里的 `entrypoint.sh` 比归档版本更新**（多了一段 `MODE=nonebot` 的特殊处理）。归档版本可作为
参考，但不能宣称与 v4.18.42 镜像内的一致；真正的权威副本在镜像 `/app/entrypoint.sh` 里。

## 从镜像 config 读出的完整构建步骤

`v4.18.42-amd64.tar` 的 OCI config（`blobs/sha256/039f78c8…`）记录了每一层：

```
# 基镜像 mlikiowa/napcat-docker:base（已随 Docker Hub 删除）
FROM ubuntu:22.04.5 LTS
ENV DEBIAN_FRONTEND=noninteractive TZ=Asia/Shanghai
RUN apt-get update && apt-get install -y \
      libnss3 libnotify4 libsecret-1-0 libgbm1 xvfb libasound2 fonts-wqy-zenhei \
      gnutls-bin libglib2.0-dev libdbus-1-3 libgtk-3-0 libxss1 libxtst6 \
      libatspi2.0-0 libx11-xcb1 ffmpeg unzip dbus-user-session curl jq gosu tzdata \
    && echo "$TZ" > /etc/timezone && ln -sf /usr/share/zoneinfo/$TZ /etc/localtime \
    && apt autoremove -y && apt clean && rm -rf /var/lib/apt/lists/* /tmp/* /var/tmp/*

# 镜像本体
RUN useradd --no-log-init -d /app napcat
COPY NapCat.Shell.zip entrypoint.sh /app/
COPY templates/templates/ /app/templates/
RUN arch=$(arch | sed s/aarch64/arm64/ | sed s/x86_64/amd64/) && \
    curl --retry 3 --connect-timeout 30 --max-time 600 -fL -o linuxqq.deb \
      "https://qqdl.gtimg.cn/qqfile/QQNT/9.9.36/beta/9ee04bef/linuxqq_3.2.34-53644_${arch}.deb" && \
    dpkg -i --force-depends linuxqq.deb && rm linuxqq.deb
RUN chmod +x entrypoint.sh && \
    echo "(async () => {await import('file:///app/napcat/napcat.mjs');})();" > /opt/QQ/resources/app/loadNapCat.js && \
    sed -i 's|"main": "[^"]*"|"main": "./loadNapCat.js"|' /opt/QQ/resources/app/package.json
VOLUME /app/napcat/config
VOLUME /app/.config/QQ
ENTRYPOINT ["bash", "entrypoint.sh"]
```

镜像内的 `/app/templates/` 有 9 份 onebot11 模板：`astrbot dice koishi nonebot olivos q2tg qq-ai-bot sealdice ws`
（每份 540–880 字节，随镜像存活；归档里没有抓到）。

## 想重建的话

1. 从任意 `v4.18.42` 镜像 tar 里 `docker create` + `docker cp` 出 `/app/entrypoint.sh` 和 `/app/templates/`，
   这两样是唯一不在归档里的原始素材；
2. 用 `<版本> NapCat.Shell.zip` 作为构建输入（`get_artifacts.sh` 就是这么取的）；
3. 按上面的步骤写回一个单阶段 Dockerfile（基镜像已灭，把 base 的 apt 层并进去即可），
   `docker buildx build --platform linux/amd64,linux/arm64` 后推到自己的 registry。

> 这样产出的是"按原始步骤重建的同款镜像"，不是原镜像本体；原镜像本体只有 Release 里那几个 tar。
