#!/bin/bash
set -euo pipefail

# Fetch the build input from the archive repository that still has the release
# binaries (the original home is gone). Override with NAPCAT_REPO if forking.
token="$1"
version="$2"
repo="${NAPCAT_REPO:-XueyuanPang-Google/NapCatQQ}"

archive=$(mktemp ./NapCat.Shell.zip.XXXXXX)
trap 'rm -f -- "$archive"' EXIT
curl -fLsS --connect-timeout 20 --max-time 1800 \
    --proto '=http,https' --proto-redir '=http,https' \
    -H "Authorization: Bearer $token" \
    "https://github.com/${repo}/releases/download/$version/NapCat.Shell.zip" \
    -o "$archive"
unzip -tq "$archive"
mv -- "$archive" NapCat.Shell.zip
echo "已下载 NapCat $version"
