#!/bin/sh
set -eu
cd "$(dirname "$0")"
if [ -d "app/local-browser" ]; then cd app; fi
exec node local-browser/start.mjs
