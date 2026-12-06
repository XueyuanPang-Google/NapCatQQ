FROM ubuntu:22.04

# Same packages as the deleted mlikiowa/napcat-docker:base, read back from the
# layer history of the surviving v4.18.42 image tarball.
ENV DEBIAN_FRONTEND=noninteractive \
    TZ=Asia/Shanghai

RUN apt-get update && apt-get install -y \
    libnss3 \
    libnotify4 \
    libsecret-1-0 \
    libgbm1 \
    xvfb \
    libasound2 \
    fonts-wqy-zenhei \
    gnutls-bin \
    libglib2.0-dev \
    libdbus-1-3 \
    libgtk-3-0 \
    libxss1 \
    libxtst6 \
    libatspi2.0-0 \
    libx11-xcb1 \
    ffmpeg \
    unzip \
    dbus-user-session \
    curl \
    jq \
    gosu \
    tzdata && \
    echo "${TZ}" > /etc/timezone && \
    ln -sf /usr/share/zoneinfo/${TZ} /etc/localtime && \
    apt autoremove -y && \
    apt clean && \
    rm -rf \
    /var/lib/apt/lists/* \
    /tmp/* \
    /var/tmp/*

# Linux QQ used to be installed from a Tencent .deb; every download URL in the
# original Dockerfile now 404s, so the runtime is taken out of the archived
# image tarball instead (identical build, and immune to CDN rotation).
ARG TARGETARCH
COPY QQ-${TARGETARCH}/QQ/ /opt/QQ/
RUN chmod +x /opt/QQ/qq && ln -sf /opt/QQ/qq /usr/bin/qq
