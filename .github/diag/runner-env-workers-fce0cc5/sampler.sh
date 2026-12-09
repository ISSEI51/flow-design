#!/usr/bin/env bash
# 一時的な診断（非出荷）。<interval> 秒ごとに、CPU の時間の内訳（/proc/stat の 1 行目。steal と iowait を含む）、
# load average、PSI（/proc/pressure/cpu、memory、io）、MemAvailable、この job の cgroup の cpu.stat を 1 行の JSON で記録する。
# lane-heartbeat.mjs の cpuBusyPercent は Node の os.cpus() から求めるため、steal と iowait を含まない。この記録はその補い。
# 値は生のカウンタで、差分の計算は後で行う。コマンドの引数と環境変数は記録しない。
#
# 使い方: sampler.sh <output-jsonl> <interval-seconds>    （SIGTERM で終わる）
set -u
OUT=$1
INTERVAL=$2
cg=$(sed -n 's/^0:://p' /proc/self/cgroup 2>/dev/null | head -n 1)
cgdir=/sys/fs/cgroup${cg}
trap 'exit 0' TERM INT
q() { printf '"%s"' "$(printf '%s' "$1" | tr -d '"\\' | tr '\n\t' '  ')"; }
while :; do
  now=$(date +%s%3N)
  stat=$(head -n 1 /proc/stat 2>/dev/null)
  running=$(sed -n 's/^procs_running //p' /proc/stat 2>/dev/null)
  blocked=$(sed -n 's/^procs_blocked //p' /proc/stat 2>/dev/null)
  load=$(cat /proc/loadavg 2>/dev/null)
  pcpu=$(cat /proc/pressure/cpu 2>/dev/null)
  pmem=$(head -n 1 /proc/pressure/memory 2>/dev/null)
  pio=$(head -n 1 /proc/pressure/io 2>/dev/null)
  avail=$(sed -n 's/^MemAvailable: *\([0-9]*\) kB/\1/p' /proc/meminfo 2>/dev/null)
  cgstat=$(cat "$cgdir/cpu.stat" 2>/dev/null)
  printf '{"t":%s,"stat":%s,"procsRunning":%s,"procsBlocked":%s,"loadavg":%s,"psiCpu":%s,"psiMemory":%s,"psiIo":%s,"memAvailableKiB":%s,"cgroupCpuStat":%s}\n' \
    "$now" "$(q "$stat")" "${running:-null}" "${blocked:-null}" "$(q "$load")" "$(q "$pcpu")" "$(q "$pmem")" "$(q "$pio")" \
    "${avail:-null}" "$(q "$cgstat")" >> "$OUT"
  sleep "$INTERVAL" &
  wait $!
done
