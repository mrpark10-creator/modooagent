#!/usr/bin/env bash
# dev → 스테이징 미리보기 저장소(mrpark10-creator/modooagent-dev) 푸시
#
# 왜 필요한가:
#   운영 저장소(modooagent)는 루트의 CNAME 파일(modooagent.co.kr)로 대표 도메인을 잡고 있다.
#   그 파일이 스테이징 저장소에 그대로 올라가면 스테이징 Pages가 같은 도메인을 차지하려 해
#   운영 도메인이 흔들리고, mrpark10-creator.github.io/modooagent-dev/ 주소도 죽는다.
#   그래서 이 스크립트는 dev 트리에서 CNAME만 빼고, 미리보기용으로만 필요한 3가지를 바꿔 푸시한다.
#
# 바꾸는 것 (스테이징 빌드에서만 — dev·main 소스는 그대로):
#   1) CNAME 삭제             → 운영 도메인 탈취 방지, 프로젝트 경로로 서빙
#   2) <meta name="robots" content="noindex,nofollow">  → 검색·AI 중복 노출 방지
#   3) 방문자 카운터 네임스페이스 modooagent-co-kr → modooagent-dev  → 운영 집계 오염 방지
#   4) GA4 config에 send_page_view:false → 운영 분석 리포트 오염 방지
#
# 사용:
#   ./scripts/push-staging.sh          # dev 브랜치를 푸시
#   ./scripts/push-staging.sh <branch> # 다른 브랜치를 푸시
set -euo pipefail
cd "$(dirname "$0")/.."

SRC="${1:-dev}"
REMOTE="${STAGING_REMOTE:-staging}"
SHA="$(git rev-parse --short "$SRC")"
TMP="$(mktemp -d)"
cleanup() {
  git worktree remove --force "$TMP" >/dev/null 2>&1 || true
  rm -rf "$TMP"
}
trap cleanup EXIT

echo "[1/4] worktree: $SRC ($SHA) → $TMP"
git worktree add --detach "$TMP" "$SRC" >/dev/null
cd "$TMP"

echo "[2/4] 스테이징 전용 변환"
rm -f CNAME
for f in index.html pdm/index.html agent/index.html; do
  [ -f "$f" ] || continue
  if grep -q 'name="robots"' "$f"; then
    # 이미 있는 robots 메타(index, follow)를 미리보기용 noindex로 바꾼다
    sed -i 's|<meta name="robots" content="[^"]*">|<meta name="robots" content="noindex,nofollow">|' "$f"
  else
    sed -i 's|  <meta name="viewport"|  <meta name="robots" content="noindex,nofollow">\n  <meta name="viewport"|' "$f"
  fi
  sed -i "s|const COUNTER_SPACE = 'modooagent-co-kr';|const COUNTER_SPACE = 'modooagent-dev';|" "$f"
  sed -i "s|gtag('config', 'G-T64XXDX7RH');|gtag('config', 'G-T64XXDX7RH', { send_page_view: false });|" "$f"
  echo "   - $f"
done
if [ -z "$(git status --porcelain)" ]; then
  echo "   (변경 없음 — 이미 스테이징 형태)"
fi

echo "[3/4] 커밋"
git add -A
git -c user.name="mrpark10-creator" -c user.email="mrpark10@gmail.com" \
  commit -qm "chore(staging): 미리보기 빌드 — 소스 $SRC@$SHA (CNAME 제외·noindex·카운터 분리)" || true
git --no-pager log --oneline -1

echo "[4/4] push $REMOTE main"
git push --force "$REMOTE" HEAD:main
echo "완료 → https://mrpark10-creator.github.io/modooagent-dev/  (Pages 반영 1~2분)"
