#!/bin/bash
d="$(dirname "$0")/$1"; rm -f "$d/shots.done"; printf '%s\n%s\n' "$2" "${3:-1440x900,1024x768,390x844}" > "$d/req.tmp" && mv "$d/req.tmp" "$d/shots.req"
for i in $(seq 200); do [ -f "$d/shots.done" ] && { cat "$d/shots.done"; echo; exit 0; }; sleep .5; done; echo "ตัวถ่ายภาพไม่ตอบ แจ้งหัวหน้า"; exit 1
