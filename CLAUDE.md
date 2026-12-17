# jangpan-guide 작업 규칙 (중요)

장판(1500폭) 구매 가이드. floor-preview(데코타일 구매 가이드)를 바탕으로 만든 별도 저장소다. 두 저장소는 서로 영향 없음.
이 저장소는 코드 압축(minify) 구조다. 반드시 지켜라.

## 원본과 압축본
- 원본(사람이 읽는 코드)은 `src/` 안에만 있다: `src/index.html`, `src/products.js`, `src/jangpan.js`(장판 계산기),
  `src/refine.js`, `src/orient.js`, `src/camera.js`, `src/samcut.js`
- 루트의 같은 이름 파일들은 빌드로 생성된 **압축본**이다. 손으로 고치지 마라.
- 에셋(fonts, tiles, models, brand, thumbs, sample, licenses)은 루트에 그대로 둔다.

## 수정 방법
1. `src/` 안의 해당 파일을 고친다.
2. 배포할 때마다 `src/index.html`의 `const VERSION="..."`을 올린다 (version.txt는 빌드가 맞춤).
   형식: 년도 + 총 업데이트 횟수(두 자리) + J. 예) 202603J = 2026년, 총 3번째 업데이트. 횟수는 배포마다 1씩 더함.
   (지금까지: 2026.12.14a = 1번, 2026.12.14b = 2번, 202603J = 3번, 202604J = 4번, 202605J = 5번, 202606J = 6번, 202607J = 7번, 202608J = 8번, 202609J = 9번, 202610J = 10번, 202611J = 11번, 202612J = 12번, 202613J = 13번, 202614J = 14번, 202615J = 15번, 202616J = 16번, 202617J = 17번, 202618J = 18번, 202619J = 19번, 202620J = 20번, 202621J = 21번, 202622J = 22번, 202623J = 23번, 202624J = 24번, 202625J = 25번, 202626J = 26번, 202627J = 27번)
   jangpan.js 를 고쳤으면 index.html 안 `jangpan.js?v=` 값도 같은 버전으로.
3. 루트에서 `./build.sh` 실행 → 루트에 압축본 생성 + version.txt 갱신.
4. `git add -A && git commit && git push` 로 배포. 커밋에 src/와 압축본이 같이 들어가야 한다.

## 배포
- GitHub Pages 가 main 브랜치 루트를 서빙. `.nojekyll` 지우지 마라.
- 주소: https://ds4eqm-lgtm.github.io/jangpan-guide/ (커스텀 도메인 없음. CNAME 넣지 마라, 데코타일 쪽 도메인과 겹침)

## 커밋 서명
Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01BGqePryQZJy6PENTDoZnm5
