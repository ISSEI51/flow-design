#!/bin/bash
# proof only: cheap /proc samples of every web process each second, and stacks when the main thread is busy
out=$1; mkdir -p "$out"; declare -A seen
while :; do
  for p in $(pgrep -x 'WPEWebProcess|WebKitWebProces'); do
    read -r _ < /proc/$p/stat 2>/dev/null || continue
    s=$(sed 's/.*) //' /proc/$p/stat 2>/dev/null | awk '{print $1,$12,$13}'); v=$(awk '/ctxt/{printf "%s ",$2}' /proc/$p/task/$p/status 2>/dev/null)
    echo "$(date -u +%T.%3N) $p $(ps -o etimes= -p $p) state,ut,st=$s vol,nonvol=$v wchan=$(cat /proc/$p/wchan 2>/dev/null)" >> "$out/samples.log"
    age=$(ps -o etimes= -p $p | tr -d ' ')
    if [ "${age:-0}" -ge 15 ] && [ "${seen[$p]:-0}" -lt 2 ]; then
      n=$(( ${seen[$p]:-0} + 1 )); seen[$p]=$n
      ( TIMEFORMAT="%R s eu-stack"; time timeout 20 sudo -n eu-stack -p $p > "$out/$p.$n.eu.txt" 2>&1 ) 2>> "$out/times.log"
      ( TIMEFORMAT="%R s gdb"; time timeout 20 sudo -n gdb -p $p -batch -nx -ex 'thread apply all bt 40' > "$out/$p.$n.gdb.txt" 2>&1 ) 2>> "$out/times.log"
      for t in /proc/$p/task/*; do echo "$(basename $t) $(cat $t/comm) $(sed 's/.*) //' $t/stat | awk '{print $1,$12,$13}') $(cat $t/wchan)"; done > "$out/$p.$n.threads.txt" 2>/dev/null
    fi
  done
  sleep 1
done
