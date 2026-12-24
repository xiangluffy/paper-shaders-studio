#!/usr/bin/env bash
set -euo pipefail

PROJECT_DIR="$(cd -- "$(dirname -- "$0")" && pwd -P)"
cd "$PROJECT_DIR"

pause_on_error() {
  local code=$?
  if [ "$code" -ne 0 ]; then
    printf '\n[启动中止] 退出码：%s\n' "$code"
    if [ -t 0 ] && [ "${PAPER_NO_OPEN:-0}" != '1' ]; then
      read -r -p '按回车键关闭窗口…' _
    fi
  fi
  exit "$code"
}
trap pause_on_error EXIT

printf '\n============================================\n'
printf '  Paper Shaders Studio V2 · 126 套本地壁纸\n'
printf '============================================\n\n'

for tool in node npm; do
  if ! command -v "$tool" >/dev/null 2>&1; then
    printf '[错误] 未检测到 %s。请先安装 Node.js 20.19+ (https://nodejs.org) 后重新双击。\n' "$tool"
    exit 1
  fi
done

if ! node -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>20||(a===20&&b>=19)?0:1)'; then
  printf '[错误] 需要 Node.js >= 20.19.0，当前版本：'
  node --version
  exit 1
fi

if [ ! -d node_modules ] || [ ! -f node_modules/vite/bin/vite.js ] || [ package-lock.json -nt node_modules/.package-lock.json ]; then
  printf '首次启动或依赖有更新，正在安装本地依赖…\n'
  npm ci || npm install
fi

exec node scripts/launch.mjs
