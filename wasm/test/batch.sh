#!/bin/sh
# batch.sh <DemosDir> <DataDir> <count>: run the newest demos headless and print one line each
SP=${TMPDIR:-/tmp}
ls -t "$1"/*.hwd | head -n "$3" | while read -r f; do
  out=$(timeout 120 node "$(dirname "$0")/events.cjs" "$f" "$2" 2>&1 | tail -c 300000)
  printf '%s ' "$(basename "$f" | cut -c1-16)"
  printf '%s' "$out" | node -e '
    let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{const r=JSON.parse(s);const turns=r.events.filter(e=>e[1]===1).length;
    console.log("ticks",r.totalTicks,"state",r.state,"turns",turns,"alive",r.health.length,"teamsAlive",[...new Set(r.health.map(h=>h[0]>>4))].join("/"));}
    catch(e){console.log("FAILED",s.slice(-200).replace(/\n/g," "))}})'
done
