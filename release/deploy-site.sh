#!/bin/bash
# Deploys the editor site to https://storykit.wleeaf.dev (static files served by Caddy on the wleeaf server).
# Builds editor/ (its prebuild copies the newest dist/Suzerain-Story-Kit-*.zip into downloads/), checks that no game
# data went into the bundle, then syncs editor/dist to the server. Caddy's site block (@storykit in
# /opt/wleeaf/caddy/Caddyfile) and the Cloudflare DNS record (CNAME storykit -> wleeaf.dev, proxied) are set up once.
#   release/deploy-site.sh
set -euo pipefail
cd "$(dirname "$0")/../editor"
HOST=${DEPLOY_HOST:-wleeaf}
DEST=/opt/wleeaf/caddy/site/storykit.wleeaf.dev

npm run build
# The site must never carry game files or game data.
if find dist -iname '*.json' -o -iname '*.bundle' -o -iname 'global-metadata*' | grep -q .; then
  echo "dist/ contains data files; refusing to deploy:" >&2
  find dist -iname '*.json' -o -iname '*.bundle' -o -iname 'global-metadata*' >&2
  exit 1
fi
ssh "$HOST" "mkdir -p $DEST"
rsync -a --delete --chmod=Du=rwx,Dgo=rx,Fu=rw,Fgo=r dist/ "$HOST:$DEST/"
echo "Deployed. Check: https://storykit.wleeaf.dev/"
[ -f dist/downloads/Suzerain-Story-Kit.zip ] && sha256sum dist/downloads/Suzerain-Story-Kit.zip
