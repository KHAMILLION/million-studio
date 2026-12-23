#!/bin/sh
# This Source Code Form is subject to the terms of the Mozilla Public
# License, v. 2.0. If a copy of the MPL was not distributed with this
# file, You can obtain one at https://mozilla.org/MPL/2.0/.
# Proves that the copies in third_party are exactly what their authors
# published, by comparing them with a fresh download.
set -eu
cd "$(dirname "$0")/.."
WANT=$(python3 -c "import json;print(json.load(open('licences/native.json'))['vendored'][0]['commit'])")
VERSION=$(python3 -c "import json;print(json.load(open('licences/native.json'))['vendored'][0]['version'])")
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
git clone -q --depth 1 --branch "$VERSION" https://github.com/google/oboe "$TMP/oboe" 2>/dev/null
GOT=$(git -C "$TMP/oboe" rev-parse HEAD)
[ "$GOT" = "$WANT" ] || { echo "Oboe $VERSION is now $GOT, expected $WANT"; exit 1; }
for part in include src CMakeLists.txt LICENSE AUTHORS; do diff -r "$TMP/oboe/$part" "third_party/oboe/$part"; done
echo "third_party/oboe matches Oboe $VERSION ($WANT)"
