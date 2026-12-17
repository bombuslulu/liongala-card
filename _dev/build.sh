#!/bin/sh
# 用法：ADMIN_EMAILS="a@x.com,b@y.com" ./build.sh
set -e
cd "$(dirname "$0")"
npx esbuild src/fb.js --bundle --minify --format=iife --target=es2019 --outfile=public/fb.js --log-level=warning
npx esbuild src/fb-admin.js --bundle --minify --format=iife --target=es2019 --alias:firebase/firestore/lite=firebase/firestore --outfile=public/fb-admin.js --log-level=warning
LIST=$(printf '%s' "$ADMIN_EMAILS" | python3 -c "import sys,json;print(json.dumps([e.strip().lower() for e in sys.stdin.read().split(',') if e.strip()]))")
sed "s|ADMIN_EMAILS|$LIST|" firestore.rules > firestore.build.rules
ls -la public/fb.js
