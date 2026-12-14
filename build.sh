#!/bin/bash
# 원본(src/)을 압축해서 루트에 깔아줌. 루트 파일이 실제로 서비스되는 압축본.
# 수정은 반드시 src/ 안에서 하고, 그다음 이 파일을 실행해서 다시 압축함.
#   ./build.sh  →  루트에 압축된 index.html, *.js 생성 + version.txt 갱신
set -e
cd "$(dirname "$0")"
V=$(grep -oP 'const VERSION="\K[^"]+' src/index.html)

# 1) 외부 자바스크립트 압축 (최상위 이름은 그대로 둠: 파일끼리 window.* 로 공유하므로)
for f in products refine orient camera samcut jangpan; do
  npx --yes terser@5.31.0 "src/$f.js" -c -m -o "$f.js"
done

# 2) index.html 압축 (안의 CSS, 자바스크립트까지 같이 압축, 주석 제거, 소스맵 없음)
npx --yes html-minifier-terser@7.2.0 \
  --collapse-whitespace --remove-comments \
  --minify-css true --minify-js true \
  -o index.html src/index.html

# 3) version.txt 를 VERSION 과 똑같이 맞춤
printf '%s\n' "$V" > version.txt
echo "압축 완료: $V"
