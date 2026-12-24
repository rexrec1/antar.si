#!/bin/sh
# Puts the files of the web app into /out while the app is being installed or updated (Dockerfile, stage 1). In this order:
#   1. ./www: files built on the user's own computer (npm run build:app)
#   2. the ready-made package of this version, which GitHub builds with every release: a download of about 20 MB
#   3. a build from the repository, when there is no package (yet): a few minutes on a Raspberry Pi
# Whatever comes out has an index.html, or the installation stops with an error.
set -e
FILES="${1:-/files}"
OUT="${2:-/out}"

# "0.8.0" from the line `version: "0.8.0"`: what Home Assistant shows is what has to be inside
version="$(sed -n 's/^version: *"\{0,1\}\([^"]*\)"\{0,1\} *$/\1/p' "$FILES/config.yaml")"
newest() { printf '%s\n%s\n' "$1" "$2" | sort -V | tail -n 1; }

# The package named after the version, else the latest one when it is not older than what is being installed
package() {
  for name in "homescape-$version" homescape; do
    rm -rf /tmp/package && mkdir -p /tmp/package
    echo "Downloading $HOMESCAPE_PACKAGES/$name.tar.gz"
    wget -q -T 60 -O /tmp/package.tar.gz "$HOMESCAPE_PACKAGES/$name.tar.gz" || continue
    tar -xzf /tmp/package.tar.gz -C /tmp/package || continue
    has="$(cat /tmp/package/version.txt 2>/dev/null)" || continue
    [ -f /tmp/package/index.html ] && [ "$(newest "$has" "$version")" = "$has" ] || continue
    echo "Using the package of version $has"
    mv /tmp/package "$OUT" && rm -f /tmp/package.tar.gz
    return 0
  done
  echo "No package for version $version"
  return 1
}

build() {
  echo "Building from $HOMESCAPE_REPO ${HOMESCAPE_REF:-(default branch)}, this takes a few minutes"
  apk add --no-cache git nodejs npm
  git clone --depth 1 ${HOMESCAPE_REF:+--branch "$HOMESCAPE_REF"} "$HOMESCAPE_REPO" /src
  cd /src
  npm ci --no-audit --no-fund
  # Without the type check: it runs on GitHub, and would only make a small computer wait and need more memory
  npx vite build
  cp -r dist "$OUT"
}

if [ -f "$FILES/www/index.html" ]; then
  echo "Using the files in www"
  cp -r "$FILES/www" "$OUT"
elif [ -n "$HOMESCAPE_REF" ] || ! package; then
  build
fi
test -f "$OUT/index.html"
