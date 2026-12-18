#!/bin/sh
# Generate a macOS + iOS project locally. Signing is performed in Xcode.
set -eu
cd "$(dirname "$0")/.."
if ! command -v xcrun >/dev/null 2>&1; then
  echo "请在已安装 Xcode 的 Mac 上运行此脚本。" >&2
  exit 1
fi
tool=safari-web-extension-packager
if ! xcrun --find "$tool" >/dev/null 2>&1; then
  tool=safari-web-extension-converter
  xcrun --find "$tool" >/dev/null
fi
zip=$(awk '/xiaomuxiang-safari-.*\.zip$/ {print $2}' downloads/SHA256SUMS)
[ -n "$zip" ] && [ -f "downloads/$zip" ] || exit 1
(cd downloads && shasum -a 256 -c SHA256SUMS)
project=$(mktemp -d "$PWD/extension/build-mac.XXXXXX")
mkdir "$project/Resources"
ditto -x -k "downloads/$zip" "$project/Resources"
xcrun "$tool" "$project/Resources" \
  --project-location "$project" \
  --app-name Woodbox \
  --bundle-identifier "${BUNDLE_ID:-com.zhihanhe.woodbox}" \
  --no-prompt --no-open
printf '项目保存在 %s\n请在 Xcode 里选择自己的开发团队和签名。\n' "$project"
