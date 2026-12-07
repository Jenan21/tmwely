#!/bin/bash
cd "$(dirname "$0")"
if ! command -v node >/dev/null 2>&1; then
  echo "يرجى تثبيت Node.js 22 أولاً من https://nodejs.org"
  read -p "اضغط Enter للإغلاق..."
  exit 1
fi
if [ ! -d "node_modules" ]; then
  echo "جارٍ تجهيز التطبيق لأول مرة..."
  npm install --omit=dev
fi
(sleep 1.5 && open "http://localhost:3000") &
node --disable-warning=ExperimentalWarning server.js
