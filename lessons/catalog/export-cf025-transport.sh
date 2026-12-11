#!/bin/sh
# CF02.5 F025F/F025H: compile and export at 1080p into local/cf025t/video. Usage: sh export-cf025-transport.sh [name ...]
set -e
O=local/cf025t
mkdir -p $O/video
[ $# -gt 0 ] || set -- car train aircraft workshop-9x16 workshop-16x9
for name in "$@"; do
  case $name in
    workshop*) assets=local/cf02/assets; surfaces=$O/surfaces;;
    *) assets=$O/assets; surfaces=$O/surfaces-day;;
  esac
  case $name in *9x16) aspect=9:16;; *) aspect=16:9;; esac
  node tools/build/dist/cli.js compile $O/demos/$name.json --out $O/demos/$name.ves --manifest $O/demos/$name.manifest.json | tail -1
  start=$(date +%s)
  npm run -s video -- $O/demos/$name.ves --assets $assets --surfaces $surfaces --aspect $aspect --renderer gpu --silent --workers 1 --overwrite --out $O/video/$name.mp4 | tail -4
  echo "$name exportSeconds=$(( $(date +%s) - start ))"
done
