#!/usr/bin/env bash
# OD Clip binary assets (icons, sound presets) are stored as base64 text in
# assets-b64/ so the repository can be pushed through text-only tooling.
# Run this once after cloning to restore the real binary files.
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
find "$root/assets-b64" -name '*.b64' | while read -r f; do
  rel="${f#"$root/assets-b64/"}"
  rel="${rel%.b64}"
  mkdir -p "$root/$(dirname "$rel")"
  base64 -d "$f" > "$root/$rel"
  echo "restored $rel"
done
