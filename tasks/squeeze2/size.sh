#!/bin/bash
# ./size.sh codex|agy : ขนาดหลังขั้นสุดท้าย แล้วเทียบผลที่วาดกับต้นฉบับ b.js
cd "$(dirname "$0")"; node --expose-internals --no-deprecation fin2.mjs $1.js $1.min.js ${2:-1500} || exit 1
[ $1 = agy ] && export CSS=1; V=1 node same.mjs b.js $1.min.js
