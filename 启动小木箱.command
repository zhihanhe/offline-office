#!/bin/bash
set -eu
cd "$(dirname "$0")"
if [ -d "app/local-browser" ]; then cd app; fi
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
case "$(uname -m)" in
  arm64) chip=arm64 ;;
  x86_64) chip=x64 ;;
  *) echo '当前 Mac 架构不受支持。'; exit 1 ;;
esac
if [ -x "./runtime/$chip/node" ]; then
  exec "./runtime/$chip/node" local-browser/start.mjs
fi
if command -v node >/dev/null && node -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 22 ? 0 : 1)'; then
  exec node local-browser/start.mjs
fi
echo '精简包需要 Node.js 22 或更新版本。请安装 Node.js LTS 后重新打开本文件，或使用含运行环境的 Mac 版。'
echo 'https://nodejs.org/'
read -r -p '按回车键退出。'
