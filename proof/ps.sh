#!/bin/bash
# proof only: no ptrace; the web processes and the core dump handler, each second
while :; do t=$(date -u +%T.%3N); ps -eo pid=,ppid=,stat=,time=,pcpu=,rss=,comm= | grep -E 'WPEWebP|coredump|MiniBr' | sed "s/^/$t /"; sleep 1; done > "$1"
