#!/usr/bin/env bash
# Proof only (never merged). usage: zz-crash-proof.sh <out> <test list file> <seconds> <core: yes|no> [JSC_x=y ...]
# Runs the listed tests again and again with JSC options for the browser, and counts the web processes that end by a signal.
set -u
OUT=$1 LIST=$2 SECONDS_MAX=$3 CORE=$4; shift 4
mkdir -p "$OUT"; printf '%s\n' "$@" > "$OUT/options.txt"; cat "$LIST" > "$OUT/list.txt"
pw() { node node_modules/playwright/cli.js test -c preview/playwright.config.ts --test-list="$LIST" --project=webkit --project=webkit-mobile --reporter=list "$@"; }
# one pass with the log of the collector: collections per second and the kind of the scheduler
probe() { # name, options
  local name=$1; shift
  head -5 "$LIST" > "$OUT/probe-list.txt"
  env "$@" JSC_logGC=1 DEBUG=pw:browser timeout -k 10 150 bash -c "$(declare -f pw); LIST=$OUT/probe-list.txt; pw --workers=2 --timeout=60000 --output=$OUT/r-$name" > "$OUT/probe-$name.log" 2>&1
  echo "PROBE $name collections $(grep -c 'START' "$OUT/probe-$name.log") $(grep -E '^ +[0-9]+ (passed|failed)' "$OUT/probe-$name.log" | tr '\n' ' ')" | tee -a "$OUT/summary.txt"
  grep -aE 'invalid option|START' "$OUT/probe-$name.log" | head -400 > "$OUT/probe-$name.short.log"; rm "$OUT/probe-$name.log"; fuser -k 5489/tcp > /dev/null 2>&1; sleep 1; rm -rf "$OUT/r-$name"
}
if [ "${PROBE:-yes}" = yes ]; then probe normal A=1; [ "$#" -gt 0 ] && probe options "$@"; fi
[ "$CORE" = no ] && { sudo sysctl -w kernel.core_pattern=core >/dev/null; ulimit -c 0; }
# what reaches the web process: its JSC_ variables and its threads
( declare -A seen; while sleep 3; do for p in $(pgrep -x WPEWebProcess); do
    a=$(ps -o etimes= -p "$p" 2>/dev/null | tr -d ' '); [ -n "$a" ] && [ "$a" -ge 3 ] && [ -z "${seen[$p]:-}" ] || continue; seen[$p]=1
    echo "$p env: $(tr '\0' '\n' < /proc/$p/environ 2>/dev/null | grep ^JSC_ | sort | tr '\n' ' ') threads: $(cat /proc/$p/task/*/comm 2>/dev/null | sort | uniq -c | tr -s ' ' | tr '\n' ',')"
  done; done > "$OUT/processes.txt" 2>/dev/null ) & SAMPLER=$!
START=$(date +%s)
env "$@" DEBUG=pw:browser timeout -k 20 $((SECONDS_MAX + 60)) bash -c "$(declare -f pw); LIST=$LIST; pw --repeat-each=2000 --workers=${WORKERS:-2} --timeout=${LIMIT:-60000} --global-timeout=$((SECONDS_MAX * 1000)) ${TRACE:---trace=retain-on-failure} --output=$OUT/r" > "$OUT/raw.log" 2>&1
END=$(date +%s)
kill $SAMPLER
sudo journalctl -k -o short-iso-precise --no-pager --since=@$START > "$OUT/kernel.txt"
crash=$(grep -cE 'WPEWebProcess|HeapHelper|segfault|trap ' "$OUT/kernel.txt")
grep -aE '^APP \{' "$OUT/raw.log" | node -e 'const t={};require("fs").readFileSync(0,"utf8").trim().split("\n").filter(Boolean).forEach(l=>{for(const[k,v]of Object.entries(JSON.parse(l.slice(4))))t[k]=(t[k]||0)+v});console.log("APP TOTAL",JSON.stringify(t))' | tee -a "$OUT/summary.txt"
{ echo "SECONDS $((END - START))"; echo "TESTS passed $(grep -cE '^ +✓' "$OUT/raw.log") failed $(grep -cE '^ +✘' "$OUT/raw.log")"
  echo "CRASH LINES $crash"; echo "BY PLACE:"
  grep -E 'segfault|trap |general protection' "$OUT/kernel.txt" | sed -E 's/.*kernel: (traps: )?([^[]+)\[[0-9]+\]:? (segfault at [0-9a-f]+|trap [a-z0-9 ]+|general protection[a-z ]*).* in ([^[]+)\[([0-9a-f]+),.*/\2 | \3 | \4+0x\5/' | sort | uniq -c | sort -rn | head -30
  echo "THREADS:"; sed -E 's/^[0-9]+ //' "$OUT/processes.txt" | sort | uniq -c | sort -rn | head -4 | cut -c1-900; } | tee -a "$OUT/summary.txt"
grep -aE 'GC Verifier|invalid option|ASSERT' "$OUT/raw.log" | sed -E 's/0x[0-9a-f]+/ADDR/g; s/pid=[0-9]+/pid/' | sort | uniq -c | sort -rn | head -6 | tee -a "$OUT/summary.txt"
grep -hoE 'Error: .*(crashed|closed|exceeded).*|Test timeout.*' "$OUT/raw.log" | sort | uniq -c | sort -rn | head -8 | tee -a "$OUT/summary.txt"
if [ "$CORE" = yes ]; then
  sleep 25; timeout -k 5 280 node scripts/verify/webkit-records.mjs collect "$OUT" "$START"
  coredumpctl list --no-pager --since=@$START > "$OUT/cores.txt" 2>&1; tail -20 "$OUT/cores.txt"
fi
rm -rf "$OUT/r"; true
