#!/bin/sh
# 部署：GOOGLE_APPLICATION_CREDENTIALS=金鑰.json PROJECT=專案ID ADMIN_EMAILS="a@x.com,b@y.com" ./deploy.sh
set -e
cd "$(dirname "$0")"
[ -n "$PROJECT" ] || { echo "請設定 PROJECT"; exit 1; }
./build.sh
npx firebase deploy --project "$PROJECT" --only firestore:rules,hosting --non-interactive
