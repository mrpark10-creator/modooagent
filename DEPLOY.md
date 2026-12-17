# 모두에이전트 랜딩페이지 배포 정보 (2026-12-14)

## 개발·운영 분리 — 스테이징 미리보기 + 4단계 릴리스 게이트 (2026-12-15 신설)

> 회사 표준 `standards/바이브코딩_표준개발절차서.md` **6-8(개발·운영 분리·4단계 릴리스 게이트)** 을 이 저장소에 적용한 결과입니다.
> **승인 없이 `main`·운영 서버에 직접 반영하지 않습니다.**

| 항목 | 값 |
| --- | --- |
| 운영 저장소 | https://github.com/mrpark10-creator/modooagent (`main` = 운영) |
| 스테이징 저장소 | https://github.com/mrpark10-creator/modooagent-dev (public, 별도 저장소) |
| 스테이징 URL | **https://mrpark10-creator.github.io/modooagent-dev/** |
| 스테이징 Pages | `main` 브랜치 / (root) · HTTPS 강제 · 커스텀 도메인 없음 |
| 스테이징 빌드 특성 | CNAME 삭제 · `robots` 메타 `noindex,nofollow` · 방문자 카운터 네임스페이스 `modooagent-dev` · GA4 `send_page_view:false` (운영 집계를 오염시키지 않음) |
| 푸시 스크립트 | `scripts/push-staging.sh` |
| 첫 검증 | 2026-12-15 00:30 KST — Pages "Your site is live"(main / root, Enforce HTTPS, Custom domain 없음) · `/` `/pdm/` `/agent/` 모두 **HTTP 200** · 운영 `modooagent.co.kr` 3경로 200 유지 |

### 왜 저장소를 나눴나

- 운영 저장소는 루트 `CNAME`(`modooagent.co.kr`)으로 대표 도메인을 잡고 있습니다. 같은 저장소의 다른 브랜치를 Pages로 열면 도메인·CNAME이 충돌하고, 운영 홈페이지도 함께 흔들립니다.
- 그래서 **운영(`modooagent`, CNAME 유지) ↔ 스테이징(`modooagent-dev`, CNAME 없음)** 으로 저장소를 분리했습니다. 스테이징은 `mrpark10-creator.github.io/modooagent-dev/` 하위 경로로만 서빙되어 **`modooagent.co.kr`을 절대 건드리지 않습니다.**
- 스테이징 푸시는 손으로 하지 않고 `scripts/push-staging.sh` 한 줄로 합니다. 이 스크립트가 임시 worktree에서 ① `CNAME` 삭제 ② `noindex` 메타 ③ 카운터 네임스페이스 교체 ④ GA4 페이지뷰 차단 을 적용해 커밋하고 `staging main`으로 force push 합니다. **`dev`·`main` 소스는 그대로**이고, 스테이징에만 미리보기용 변환이 붙습니다.
- 서브페이지 링크는 상대경로(`pdm/`, `../`)로 통일했습니다. 루트 기준 절대경로(`/pdm/`)는 `github.io/modooagent-dev/` 하위 경로에서 404가 나기 때문입니다. 상대경로는 운영·스테이징 양쪽에서 동일하게 동작합니다.

### 4단계 운영 반영 게이트 (Release Gate)

| 단계 | 하는 일 | 명령·확인 | 통과 기준 |
| :--- | :--- | :--- | :--- |
| **1. 수정 (dev)** | 요청받은 수정은 `dev` 브랜치에서만 한다. `main` 직접 수정·직접 커밋 금지 | `git checkout dev` → 수정 → 커밋 | 커밋 본문에 `Why / Verify / Risk / AI-Tool` |
| **2. 스테이징 배포 + AI 사전 검수** | `dev`를 스테이징에 올리고, AI가 3개 페이지를 직접 열어 캡처·검수해 보고한다 | `./scripts/push-staging.sh` → 1~2분 뒤 페이지 확인 | `/` `/pdm/` `/agent/` **HTTP 200** + 화면 캡처 + 링크·폼 동작 확인 |
| **3. 대표님 승인** | **대표님이 스테이징 URL을 직접 열어 확인하고 승인**한다 | https://mrpark10-creator.github.io/modooagent-dev/ | 승인 발화 없이는 4단계로 넘어가지 않는다 |
| **4. 운영 반영 + 롤백 대비** | `dev` → `main` 머지 → `origin` push(= 운영 배포) → **직전 커밋에 롤백 태그** | 아래 `## 운영 반영·롤백` 절 | 라이브 `modooagent.co.kr` 200 + 태그 푸시 완료 |

### 스테이징 배포 명령 (2단계)

```bash
git checkout dev && git pull            # 최신 dev
git status                              # 커밋 안 된 파일 0건 확인
./scripts/push-staging.sh               # CNAME 제외·noindex·카운터 분리를 적용해 staging main으로 push
curl -s -o /dev/null -w '%{http_code}\n' https://mrpark10-creator.github.io/modooagent-dev/
curl -s -o /dev/null -w '%{http_code}\n' https://mrpark10-creator.github.io/modooagent-dev/pdm/
curl -s -o /dev/null -w '%{http_code}\n' https://mrpark10-creator.github.io/modooagent-dev/agent/
```

- 다른 브랜치를 미리보기로 올리려면 `./scripts/push-staging.sh <branch>`.
- 스테이징 저장소는 **항상 dev를 덮어쓰는 미러**입니다(force push). 이력은 dev 이력 + 스테이징 빌드 커밋 1개로 유지됩니다.
- **버전 표시 규칙**: 앞으로 `dev` / `main` 배포 시 푸터의 버전 및 최종 업데이트 시각(`index.html`·`pdm/index.html`·`agent/index.html`의 `#siteVersion`)을 반드시 함께 갱신한다. (`Ver YYYY.MM.DD-vN · 최종 업데이트 YYYY-MM-DD HH:MM KST` — 스테이징 경로에서는 JS가 `Staging` 배지를 자동 표시, 운영에서는 버전·시각만 표시)

### 운영 반영·롤백 (4단계 — 승인 후에만)

```bash
git checkout main && git pull
git tag -a rollback-$(date +%Y%m%d-%H%M) -m "직전 운영 상태" && git push origin --tags   # 롤백 지점
git merge --no-ff dev -m "release: 스테이징 승인분 운영 반영"
git push origin main                                                                   # 1~2분 뒤 라이브 반영
curl -s -o /dev/null -w '%{http_code}\n' https://modooagent.co.kr/
```

- **롤백**: 문제가 생기면 `git reset --hard rollback-YYYYMMDD-HHMM && git push --force origin main` (또는 GitHub에서 이전 커밋 Revert). 태그는 배포마다 새로 남긴다.
- `main`에 CNAME(`modooagent.co.kr`)이 계속 있어야 한다 — 머지 후 사라졌으면 **배포하지 말고** 먼저 되돌린다.

## URL AEO 실측 진단기 (2026-12-15 신설)

| 항목 | 값 |
| --- | --- |
| 프론트엔드 | `index.html` 의 `#aeo-diag` 섹션 "30초 무료 URL AEO 실측 진단" (구 체크박스 자가진단 대체) |
| 진단 엔진 | `worker/audit-core.js` (SSRF 차단·페치·파서·10항목 판정, 의존성 0) |
| API 엔드포인트 | `worker/aeo-audit-worker.js` — Cloudflare Worker, `GET /?url=` · `GET /health` |
| 로컬 검증 | `node worker/test-audit.mjs` — **84 통과 / 0 실패** (2026-12-15 01:42 KST) |
| 배포 | `worker/README.md` 참조 (`npx wrangler login` → `npx wrangler deploy`) |
| 현재 상태 | **Worker 미배포** — `AEO_API_ENDPOINT` 가 비어 있어 위젯은 modooagent.co.kr 실측 스냅샷 + 무료 진단 접수로 폴백 |

- 위젯은 `index.html` 스크립트 상단 `const AEO_API_ENDPOINT = '';` **한 줄만 채우면** 실시간 진단으로 전환됩니다.
- 폴백 스냅샷(`AEO_SNAPSHOT_MODOO`)은 `worker/test-audit.mjs` 를 실제로 돌려 나온 `worker/test-output/audit-modooagent.json` 원본입니다(임의 예시 아님). 측정 시각은 `AEO_SNAPSHOT_META` 에 있습니다.
- CTA("이 진단 결과로 50만 원 AEO 스타터 신청하기")는 `#contact` 폼의 관심분야·문의내용을 자동으로 채우기만 하고 **전송은 사용자가 누를 때만** 나갑니다.
- **스파이더맵(5축 레이더) — 2026-12-15 추가**: 결과 패널 안에 10항목을 5축으로 묶은 SVG 레이더를 그립니다(외부 차트 라이브러리 없음, `index.html` 의 `RADAR_AXES`·`radarSvg()`·`radarPanel()`).
  - 축 매핑(배점 합 100) — AI 봇 접근(`robots` 12+`llms` 15) / 구조화 데이터(`jsonld` 15+`faq` 10) / 검색 메타(`og` 9+`canonical` 8) / 신뢰·측정(`viewport` 5+`analytics` 8) / 기술·탐색(`https` 10+`sitemap` 8)
  - 축 점수는 결과 JSON 의 `check.weight` 를 합산해 0~100 정규화 → `audit-core.js` 의 `WEIGHTS` 를 바꾸면 화면도 자동 반영됩니다.
  - 참조 폴리곤은 고정값 — 국내 중소기업 평균 42/28/55/48/62, AI 추천 상위 10% 92/90/94/88/95. 바꾸려면 `RADAR_AXES` 의 `avg`·`top` 만 수정.
  - '업계 추정 순위'는 총점을 평균 48·표준편차 17 정규분포로 근사해 결정적으로 계산합니다(난수 없음, 같은 점수면 늘 같은 순위). 68점 → 상위 12%, 45점 → 하위 43%(AI 추천 제외 위험군).
  - 가장 취약한 축은 빨간 점·빨간 라벨로 강조하고, 순위 요약 아래 한 줄 진단(상위 10% 기준선과의 격차)을 함께 보여줍니다.
- Worker 배포에는 Cloudflare 무료 계정 로그인(또는 API 토큰)이 필요합니다. 배포 후 `ALLOWED_ORIGINS`(운영·스테이징)는 그대로 두어도 됩니다.

## 파비콘·페이지 메타(SEO) — 2026-12-16 반영

| 항목 | 값 |
| --- | --- |
| 원본 | `downloads/modooagent-m-link-outline.png` (브랜드 M, 블루·그린 아웃라인) |
| 가공 | PIL로 흰 배경 여백을 내용 경계로 잘라 정사각 캔버스에 6.5% 여백으로 중앙 정렬 후 LANCZOS 축소(1024 마스터 → 각 규격) |
| 생성 파일 | `favicon.png`(192×192) · `favicon-48x48.png`(48×48) · `favicon.ico`(32×32+48×48 멀티) · `apple-touch-icon.png`(180×180) — 모두 저장소 루트 |
| 링크 경로 | `index.html`은 `favicon.png`(상대) · `pdm/index.html`·`agent/index.html`은 `../favicon.png` — 기존 CSS/이미지·링크의 상대경로 규칙과 동일 |
| `<head>` 위치 | `canonical` 바로 아래 `<!-- Favicon -->` 블록(ico → 48 png → 192 png → apple-touch-icon) |
| Google 검색 파비콘 | 48의 배수(48·192) 규격 제공 · 192 정사각 · `favicon.ico` 32/48 겸용 |

페이지별 제목·설명(2026-12-17 갱신 — `title`·`og:title` 동일, `description`·`og:description` 동일):

| 페이지 | title / og:title | description / og:description |
| --- | --- | --- |
| `/` | 모두에이전트 \| 중소기업 AI 도입·업무 자동화 지원 | AX 전략 수립부터 AI 검색 노출, 24시간 고객 문의 자동 응대까지. 기존 시스템 교체 없이 우리 회사 전용 AI 에이전트를 붙여 드립니다. |
| `/pdm/` | 중소기업 PDM·도면관리 프로그램 \| FlowPDM 1주일 구축 | 중소기업 PDM·도면관리 프로그램 FlowPDM. 도면 버전관리와 BOM 관리, 설계변경(ECN) 전자결재, AI 도면 검색을 5영업일 만에 구축합니다. 기존 PDM은 교체 없이 AI 애드온으로. |
| `/agent/` | 부서별 AI 비서 \| 영업·총무·CS 업무 자동화 - 모두에이전트 | 반복되는 견적서·보고서·고객 문의를 부서별 AI 비서가 대신 처리합니다. 우리 회사 업무에 딱 맞춘 AI 자동화 도입. |

- `twitter:title`·`twitter:description`(pdm·agent)도 같은 문구로 맞췄습니다.
- 파비콘을 바꾸려면 원본 PNG만 교체하고 위 4개 파일을 같은 비율로 다시 생성하면 됩니다(링크 태그 수정 불필요).

## 현재 상태

| 항목 | 값 |
| --- | --- |
| 저장소 | https://github.com/mrpark10-creator/modooagent (public) |
| 대표 도메인 | https://modooagent.co.kr/ |
| 보조 URL | https://mrpark10-creator.github.io/modooagent/ (github.io 주소는 대표 도메인으로 리다이렉트) |
| Pages 소스 | main 브랜치 / (root) |
| HTTPS | 강제 적용 (Enforce HTTPS) |
| 첫 커밋 | f596433 |
| 파비콘 | `favicon.ico`·`favicon.png`·`favicon-48x48.png`·`apple-touch-icon.png` (2026-12-16) |
| 라이브 검증 | HTTP 200, Pages 빌드 status=built (2026-12-14 21:29 KST) |

## 문의 폼 동작 방식

- 기본 action: `https://api.web3forms.com/submit` + `access_key` 히든 필드에 **2026-12-16 발급 키 적용 완료**(`index.html`·`pdm/index.html`·`agent/index.html` 동일 키).
- **수신 주소는 Web3Forms 계정 이메일(mrpark10@gmail.com)로 고정**됩니다. Web3Forms API에는 `to_email` 필드가 없어(공식 문서: `access_key`·`subject`·`from_name`·`replyto`·`ccemail`(PRO)·`redirect`·`botcheck`만 지원) 기존 `to_email` 히든 필드는 제거했습니다.
  - 답장 주소(replyto)는 폼의 `email` 값이 자동 사용되므로, 받은 메일에서 바로 회신하면 문의자에게 전달됩니다.
  - `from_name`(모두에이전트 홈페이지 / 모두PDM 문의 / 모두에이전트 AI Agent)과 스팸 차단용 `botcheck` 허니팟을 추가했습니다.
- 무료 한도: 월 250건.
- 키가 비어 있으면 JS가 전송을 가로채 `mrpark10@gmail.com` 앞으로 메일 작성 창을 엽니다.
  제목: `[모두에이전트] 무료 AEO 진단 문의 - {회사명}`, 본문에 회사명/연락처/이메일/관심분야/문의내용이 자동으로 채워집니다.
  화면에는 "메일 앱에서 전송 창을 엽니다…" 안내와 대체 링크가 표시됩니다.
- 키가 채워져 있으면 페이지 이동 없이 AJAX로 전송되고 "문의가 정상 접수되었습니다."가 표시됩니다(메일 액 불필요).
- 공개 안내에 적힌 `contact@modooagent.co.kr`은 **MX가 ImprovMX(mx1/mx2.improvmx.com)를 가리키지만 별칭·포워딩 설정 여부는 미확인**입니다. 실제 수신 주소는 mrpark10@gmail.com이므로, 안내 문구는 주소를 약속하지 않는 표현("담당자에게 전달됩니다")으로 바꾸었습니다.

### Web3Forms 연동 검증 기록 (2026-12-16 02:20~02:30 KST)

| 항목 | 결과 |
| --- | --- |
| 계정 | app.web3forms.com / mrpark10@gmail.com (이메일 인증 로그인) |
| 폼 | `modooagent Landing Inquiry` · Website URL `https://modooagent.co.kr` |
| Access Key | `8f9ac249-16a1-43be-97fe-2d4f3d8b9505` |
| 코드 반영 | `dev` 커밋 `532250a` (index·pdm·agent + 이 문서) |
| 스테이징 푸시 | `1bab41f` → `staging/main` |
| 스테이징 확인 | `/` `/pdm/` `/agent/` **HTTP 200** · 세 페이지 HTML에 `access_key` 값 포함 |
| 폼 실제 전송 테스트 | 스테이징 `/#contact`에서 테스트 1건 제출 → 브라우저에 "문의가 정상 접수되었습니다" 표시(AJAX, 페이지 이동 없음) |
| 메일 도착 확인 | 02:26 Gmail 수신함 도착 · 제목 `[모두에이전트] 신규 홈페이지 문의가 접수되었습니다` · 발신 `"모두에이전트 홈페이지" <notify+...@web3forms.com>` · `reply_to: mrpark10@gmail.com`(폼의 email 값) · 회사명·연락처·이메일·관심분야·문의내용 5항목 모두 원문 그대로 |
| 롤백 태그 | `rollback-20261216-0227` (반영 직전 운영 커밋 `b67f010`) |
| 운영 반영 | `main` 머지 `8ef80d2` → push · `modooagent.co.kr` `/` `/pdm/` `/agent/` **HTTP 200** · 운영 `robots`(index,follow)·카운터 네임스페이스(`modooagent-co-kr`) 유지 확인 |
| 확인 방법 | `curl -s https://modooagent.co.kr/ \| grep -o 'access_key" value="[^"]*"'` → 키가 나오면 적용 완료 |

## 커스텀 도메인(modooagent.co.kr) 연결 절차

1. 도메인 관리(후이즈 등) DNS 설정에서 아래 레코드 입력

   A 레코드 (호스트 `@` 또는 빈 값)

   | 타입 | 호스트 | 값 |
   | --- | --- | --- |
   | A | @ | 185.199.108.153 |
   | A | @ | 185.199.109.153 |
   | A | @ | 185.199.110.153 |
   | A | @ | 185.199.111.153 |

   CNAME (www)

   | 타입 | 호스트 | 값 |
   | --- | --- | --- |
   | CNAME | www | mrpark10-creator.github.io |

2. DNS 전파 확인(10분~수 시간): `nslookup modooagent.co.kr` → 185.199.108~111.153
3. GitHub 저장소 → Settings → Pages → Custom domain 에 `modooagent.co.kr` 입력 후 Save
   (저장소 루트의 CNAME 파일에 `modooagent.co.kr` 이 들어 있어 커밋만으로도 동일하게 적용됩니다)
4. DNS check 완료 후 **Enforce HTTPS** 체크
5. 확인: https://modooagent.co.kr 200 응답, https://www.modooagent.co.kr 도 리다이렉트 확인

> 주의: DNS를 설정하기 전에 Custom domain을 먼저 입력하면 기존 github.io 주소도 도메인으로 넘어가 일시적으로 접속이 끊깁니다.
> 순서는 반드시 1번(DNS) → 3번(Custom domain) 입니다.

## 모두PDM 서브페이지 (/pdm/) — 2026-12-14 추가

- 파일: `pdm/index.html` (단일 HTML, 메인과 같은 Tailwind + Pretendard + FontAwesome 톤)
- 라이브: https://modooagent.co.kr/pdm/ · 메인 상단 nav `모두PDM`·모바일 버튼·솔루션 섹션 아래 연결 배너에서 진입
- 구성: 히어로 → 문제 4종 → 투트랙(경량 AI-PDM 5영업일 / 기존 PDM 무교체 AI 애드온) → 팀 정액 요금 S·M·L → 보증 4종 → FAQ 5건 → 문의 폼 → 방문자 배지
- AEO: canonical·og:image(preview.png)·SoftwareApplication + FAQPage JSON-LD, `sitemap.xml`·`llms.txt` 반영
- 문의 폼: 메인과 동일한 Web3Forms + mailto 폴백. 제목은 `[모두PDM] 도입 상담 문의 - {회사명}`, 관심 트랙·편집자 인원 항목 포함
- 방문자 집계는 `/pdm/` 전용 키를 씁니다: `pdm-daily-YYYY-MM-DD`, `pdm-total` (같은 네임스페이스 `modooagent-co-kr`). 세션 플래그는 `modoopdm-visited-YYYY-MM-DD`

## 방문자 집계 (2026-12-14 추가)

- 무료 오픈 카운터 Abacus API 사용: `https://abacus.jasoncameron.dev`
  - 네임스페이스: `modooagent-co-kr`
  - 일일 키: `daily-YYYY-MM-DD` (한국시간 기준, `Intl.DateTimeFormat` `Asia/Seoul`)
  - 전체 키: `total`
  - 집계: `/hit/{namespace}/{key}` (증가+조회), 조회만: `/get/{namespace}/{key}` → `{"value": N}`
- 노출 위치: index.html 푸터 상단 배지 (`오늘 방문 N명 · 전체 방문 M명`)
- 같은 탭 세션(`sessionStorage` 플래그 `modooagent-visited-YYYY-MM-DD`)에서는 `/get`만 호출해 새로고침 중복 집계를 막고, 세션 첫 방문에만 `/hit`를 호출합니다.
- 수동 확인: `curl -s https://abacus.jasoncameron.dev/get/modooagent-co-kr/total`
- V1 CounterAPI(`api.counterapi.dev/v1`)는 2026-08-07 폐기(HTTP 410)됐고 V2는 API 키·계정이 필요해 선택하지 않았습니다.

## 재배포 방법 (2026-12-15 갱신 — 4단계 게이트 준수)

운영 반영은 위 **4단계 운영 반영 게이트**를 거칩니다. 요술처럼 `main`으로 바로 push하지 않습니다.

```bash
git checkout dev
git add -A && git commit -m "..."     # 1) 수정
./scripts/push-staging.sh              # 2) 스테이징 배포 + AI 검수·캐처 첨부
# 3) 대표님 스테이징 승인 → 4) main 머지·push(운영), 태그로 롤백 대비
```

## Google Analytics 4 (GA4) — 2026-12-15 연결

| 항목 | 값 |
| --- | --- |
| Google 계정 | mrpark10@gmail.com |
| GA 계정 | ModooAgent (계정 ID 420133117) |
| 속성 | modooagent.co.kr (속성 ID 569169664) — 시간대 대한민국(GMT+9), 통화 KRW |
| 웹 스트림 | modooagent.co.kr · https://modooagent.co.kr (스트림 ID 16547856909), 향상된 측정 ON |
| 측정 ID | **G-T64XXDX7RH** |
| 대시보드 | https://analytics.google.com/analytics/web/#/a420133117p569169664/reports/intelligenthome |
| 실시간 | https://analytics.google.com/analytics/web/#/a420133117p569169664/realtime/overview |

- `index.html`·`pdm/index.html` `<head>` 상단(viewport 메타 바로 뒤)에 gtag.js 스니펫 삽입. 두 페이지가 같은 스트림으로 집계되며, 보고서에서 페이지 경로(`/`, `/pdm/`)로 구분됩니다.
- 측정 ID를 바꾸려면 두 파일에서 `G-T64XXDX7RH`를 모두 교체.
- 문의 폼 전송 성공을 '주요 이벤트(전환)'로 잡으려면 GA4 관리 → 이벤트에서 `generate_lead` 생성 후 폼 성공 시 `gtag('event','generate_lead')` 호출을 추가하면 됩니다(현재 미적용).

## 메인 페이지 정리 — 대표님 지시 9항목 (2026-12-17, dev·스테이징만)

- 소스 커밋: `70a5782` (문구 9항목) · `05ffa9b` (방법론 카드 본문 14px 통일) — 둘 다 **dev 브랜치에만** 있고 운영(`main`) 미반영
- 스테이징: `https://mrpark10-creator.github.io/modooagent-dev/` (푸시 스크립트로 `modooagent-dev` 저장소 main에 강제 푸시)
- 반영 내용
  1. `검색(SEO)의 시대는 끝났습니다.` → `검색의 시대는 끝났습니다.`
  2. 히어로 서브카피 `<br>` 제거 → 데스크톱 한 줄(768·1024·1280·1440·1920px 실측 1줄, 360·390px 모바일 2줄), `lg:text-3xl`
  3. `AEO(에이전트 최적화)` → `에이전트 최적화(AEO)` 6곳(본문·폼 옵션·JSON-LD description)
  4. `톡톡박사·챗GPT 추천 노출 진단` → `톡톡박사·모두의 AI 추천 노출 진단`
  5. 서비스 2번 카드에서 `카카오 마켓플레이스 및` 삭제
  6. 방법론 1단계 문구 12px → **15px**, 같은 카드 줄의 2~5단계 본문은 12px → 14px로 통일
  7. 모두PDM 배너 섹션 삭제 (상단·모바일 헤더 `pdm/` 링크와 결과물 2단계 카드의 `모두PDM →` 링크는 유지)
  8. `30초 무료 URL AEO 실측 진단` → `30초 무료 수준 진단` (본문 CTA 3곳 동일 표기)
  9. Pricing 섹션·`#pricing` 앵커 제거, 내비 `도입 패키지` 삭제(`무료 진단`으로 정리), JSON-LD Offer URL → `/#contact`, `agent/`의 `../#pricing` → 자체 `#pricing`
- 유지 확인: Web3Forms Access Key, GA4 `G-T64XXDX7RH`, 파비콘 4종, 스테이징 전용 noindex·카운터 `modooagent-dev` 변환
- 남은 판단거리: 요금 숫자가 FAQ 답변·JSON-LD Offer·결과물/스토리 카드 배지(`50만 원`, `월 25만 원`)에 남아 있음 — 별도 요금 페이지로 완전 이관 시 함께 정리 필요

## 운영 반영 기록 — 메인 페이지 정리 9항목·M 파비콘·SEO 메타 (2026-12-17 02:11 KST)

| 항목 | 값 |
| --- | --- |
| 운영 커밋 | `49b6f6e` (merge `50b8a26` + `a314a9a`) — `release: 메인 페이지 정리 9항목·M 파비콘·SEO 메타 운영 반영 (스테이징 847b687 승인분, dev a314a9a)` |
| 직전 운영(롤백 지점) | `50b8a26` — 태그 **`rollback-20261217-0211`** (`git reset --hard rollback-20261217-0211 && git push --force origin main`) |
| 스테이징 검수 | `847b687` (dev `94f3840` 기준 미리보기 빌드) → 9항목 `70a5782`·`05ffa9b`·`a314a9a` 스테이징 반영 후 대표님 승인 |
| 반영 내용 | 메인 페이지 정리 9항목 + 방법론 카드 본문 14px 통일 + 브랜드 M 파비콘 4종 + 페이지별 title·description·OG 문구 |
| 검증 | `modooagent.co.kr` `/` `/pdm/` `/agent/` HTTP 200 · CNAME(`modooagent.co.kr`)·robots(index,follow)·GA4 `G-T64XXDX7RH`·Web3Forms Access Key 유지 · 라이브 화면 캡처 `downloads/modooagent-live-2026-12-17/` |
| 비고 | 이 릴리스 시점까지 `dev`에만 있던 편집 모드·진단 스냅샷 문구 정리는 운영 미반영 |

## 스테이징 전용 「✏️ 편집 모드」 (2026-12-17, dev·스테이징만 — 운영 `main` 미반영)

- 목적: 대표님이 스테이징 화면을 보면서 문구·글자 크기·섹션을 직접 고치고 변경 내역만 제티에게 전달(방안 A)
- 구성: `edit-mode.js`(저장소 루트) + 세 페이지(`index.html`·`pdm/index.html`·`agent/index.html`) 하단의 로더 스크립트
- **스테이징 전용 안전장치**
  - 로더와 `edit-mode.js` 모두 운영 도메인(`modooagent.co.kr`, `*.modooagent.co.kr`)에서는 **항상 차단**한다(`?edit=1`을 붙여도 동작하지 않음).
  - 그 외 호스트는 `location.pathname`이 `/modooagent-dev`로 시작(스테이징 미리보기)하거나 `?edit=1`이 있을 때만 동작한다.
  - 따라서 `dev`를 `main`에 머지해도 운영 사이트에는 편집 버튼·UI·스크립트가 전혀 나타나지 않는다.
- 기능
  - 우측 하단 `✏️ 편집 모드` 플로팅 버튼 → 켜면 `편집 중 · 완료`
  - 편집 대상: `h1,h2,h3,h4,h5,h6,p,span,a,button,li,label,strong,em,b,small,td,th,dt,dd,summary,blockquote,figcaption,legend` (편집 툴바 `#me-root` 제외) — 클릭 시 `contentEditable="true"`, 점선 하이라이트, `data-orig`에 원문 저장
  - 요소 위 미니 바: `A+` / `A-`(2px 단위 폰트 크기) · `숨김`(`h1`·`h2`는 해당 `<section>` 숨김) · `복원`
  - 하단 고정 바: `N건 수정됨`(클릭 → 항목별 복원 목록) · `📋 수정본 복사 (채팅 붙여넣기용)` · `📧 제티(이메일)로 바로 보내기` · `↺ 전체 초기화`
  - 복사 텍스트 형식: 머리말(페이지·시간·수정 건수) + `[1] 원래 문구 -> 바뀐 문구 (폰트 크기 16px -> 18px / 숨김)` 줄 목록
  - 이메일: Web3Forms Access Key `8f9ac249-16a1-43be-97fe-2d4f3d8b9505` · 제목 `[모두에이전트 스테이징 수정요청]` · 수신은 Web3Forms 계정 이메일(`mrpark10@gmail.com`) 고정 — 실패 시 수정본을 클립보드에 자동 복사
- 진단 위젯 폴백 스냅샷(`AEO_SNAPSHOT_MODOO`)의 옛 `title`/`description`을 현재 운영 문구로 갱신
  - title: `모두에이전트 | 중소기업 AI 도입·업무 자동화 지원`
  - meta description: `AX 전략 수립부터 AI 검색 노출, 24시간 고객 문의 자동 응대까지. 기존 시스템 교체 없이 우리 회사 전용 AI 에이전트를 붙여 드립니다.`

### 스테이징 배포·검증 기록 (2026-12-17 02:25~02:35 KST)

| 항목 | 결과 |
| --- | --- |
| 소스 커밋(dev) | `8a3d981`(편집 모드·스냅샷·릴리스 기록) · `237d57d`(CSS 명시도 수정) · `0db0cd2`(캐시 버스터) — `origin/dev` 푸시 완료 |
| 스테이징 빌드 | `7cc38f1` (`dev@0db0cd2`) → `staging/main` · Pages built · `/` `/pdm/` `/agent/` **200** · `/edit-mode.js` **200** |
| 편집 모드 버튼 | 스테이징 `/`·`/pdm/` 우측 하단 `✏️ 편집 모드` 표시 · 클릭 시 `편집 중 · 완료` 전환 + 하단 바(`0건 수정됨`, 복사·이메일 비활성) 표시 |
| 문구 수정 | h2 클릭 → `contentEditable="true"`·`data-orig`(원문)·점선 하이라이트·미니 바(`A+` `A-` `숨김` `복원`) 표시 · 직접 수정 후 `1건 수정됨` |
| 폰트 크기 | 같은 h2 `A+` 30px→32px · 다른 p `A+` 16px→18px → `2건 수정됨` |
| 복사 | `📋 수정본 복사` → 토스트 `복사됐습니다! 제티 채팅창에 붙여넣기 하세요` · 포맷 `[1] 원래 문구 -> 바뀐 문구 (폰트 크기 30px -> 32px)` / `[2] 원래 문구 (폰트 크기 16px -> 18px)` |
| 숨김·복원·초기화 | p `숨김` → `수정됨` 목록의 `복원`으로 원상복구 · `↺ 전체 초기화` confirm 확인 후 원문 복원(0건) 확인 |
| 이메일 전송 | `📧 제티(이메일)로 바로 보내기` → 토스트 `제티에게 전송했습니다! (mrpark10@gmail.com)` · Gmail 수신 확인(02:30:02, 제목 `[모두에이전트 스테이징 수정요청]`, message id `1a27fe76a8c5bfe1`, 본문에 수정 내역·페이지 URL·변경 건수 그대로 도착) |
| 운영 미노출 | `https://modooagent.co.kr/?edit=1` → `#me-root`·`edit-mode.js`·`__modooEditMode` 없음 · `isAllowedLocation()` 검증: prod root/edit=1/www=false, 스테이징 경로=true, 타 호스트 `?edit=1`=true, 그 외=false |
| 진단 스냅샷 | `modooagent.co.kr 테스트해보기` 결과 → Canonical & Title `title "모두에이전트 \| 중소기업 AI 도입·업무 자동화 지원"`, OpenGraph & Meta Description 새 설명 반영 확인 |
| 스크린샷 | `downloads/modooagent-editmode-2026-12-17/` (5장) |

## 스테이징 변경 — 첫 화면 히어로 여백·3대 솔루션 1번 카드 제목 (2026-12-17 02:46 KST, dev·스테이징만)

- 지시: 대표님 2026-12-17 02:40 "두번째 이미지 내용만 1페이지에 나왔으면 좋겠어 / `B2B 기업 AEO 최적화` -> `AI Agent에 노출` 변경"
- 수정(`index.html`)
  1. 히어로 `<section>`에 `.hero-viewport` 클래스 — `min-height: calc(100vh - 4rem)`, `@supports`로 `100svh` 우선, flex 수직 중앙 정렬, 고정 `py-16 md:py-24` → `py-12 md:py-16`. 가로 화면 높이 480px 이하에서는 `min-height:auto`(스크롤 허용).
     - 기존에는 히어로가 내용 높이만큼만 차지해 720~768px 높이 노트북에서 `모두에이전트 3대 핵심 솔루션` 제목이 첫 화면 하단에 걸쳐 보였다.
  2. 3대 핵심 솔루션 1번 카드 `<h3>` `B2B 기업 AEO 최적화` → `AI Agent에 노출`
- 검증(브라우저 실측, 스테이징)
  | 뷰포트 | 히어로 | 다음 섹션 h2 top | 첫 화면 노출 |
  | --- | --- | --- | --- |
  | 1366×768 | 65~769 | 833 | ✕ |
  | 1280×720 | 65~721 | 785 | ✕ |
  | 1920×1080 | 65~1081 | 1145 | ✕ |
  | 390×844 | 65~845 | 909 | ✕ (가로 넘침 0) |
- 배포: dev `15403c1` → 스테이징 빌드 `9b28904` · `/` `/pdm/` `/agent/` **200** · 캡처 `downloads/modooagent-staging-2026-12-17-v2/`
- 남은 판단: 1920×1080에서는 히어로가 화면을 채우며 위아래 여백이 각 ~330px(폰트 크기 유지 상태). 필요 시 큰 화면 전용 폰트 업스케일 옵션.
- **운영 `main` 미반영** — 대표님 스테이징 확인 후 4단계 승인 대기.

## 스테이징 편집 모드 — 줄간격 `줄+` / `줄-` 버튼 추가 (2026-12-17 02:56 KST, dev·스테이징만)

- 지시: 대표님 2026-12-17 02:54 — 편집 모드 미니 툴바에 줄간격 조절 버튼 2개 추가(폰트 `A+`/`A-`처럼 화면에서 직접 줄간격을 넓히고 줄이기)
- 수정(`edit-mode.js`, 세 페이지 캐시 버스터만)
  - 미니 툴바 순서: `A+` `A-` **`줄+`** **`줄-`** `숨김` `복원` — 줄간격 버튼은 보라색(`#4f46e5`)으로 폰트 버튼과 구분
  - 동작: 현재 요소의 `computed lineHeight ÷ fontSize`로 배수를 읽고 **0.15배씩** 증감, **최소 1.00배 · 최대 4.00배** 클램프. 클릭 즉시 토스트 `줄간격 1.50 → 1.65배`
  - 변경 내역: `(줄간격 1.50 -> 1.80)` 형태로 기록(폰트와 동시에 바꾸면 `(폰트 크기 36px -> 38px, 줄간격 1.50 -> 1.65)`) — 복사·이메일 본문 공통
  - `복원`·`개별 복원`·`전체 초기화` 시 `style.lineHeight`를 원래 인라인 값(`''` 포함)으로 되돌림
  - `edit-mode.js?v=20261217b` → **`?v=20261217c`** (`index.html`·`pdm/index.html`·`agent/index.html`)
- 배포: dev `a92ee2b`(히어로 부제목 보정 `bafecd3` 위) → 스테이징 빌드 `9cb30da` · `/` `/pdm/` `/agent/` **200** · `/edit-mode.js` **200**
- 검증(브라우저 실측, 스테이징)

  | 항목 | 결과 |
  | --- | --- |
  | 툴바 | `A+` `A-` `줄+` `줄-` `숨김` `복원` 6개 표시(`/`·`/pdm/`) |
  | 줄+ | `/` 히어로 h1 36px: `54px(1.50)` → `64.8px(1.80)` (2회) · 토스트 `줄간격 1.65 → 1.80배` |
  | 줄- | `1.80 → 1.65 → 1.50` 복귀 시 변경 내역 자동 제거(0건) · 인라인 `line-height` 제거 확인 |
  | 하한 | `줄-` 반복 → `1.00배`에서 멈춤 · 토스트 `줄간격은 최소 1.00배까지 줄일 수 있습니다.` |
  | 복사 텍스트 | `[1] 검색의 시대는 끝났습니다. … (줄간격 1.50 -> 1.80)` / 폰트 동시 변경 `(폰트 크기 36px -> 38px, 줄간격 1.50 -> 1.65)` |
  | 복원 | `복원` → `36px / 54px(1.50)`·인라인 스타일 없음·0건 · `↺ 전체 초기화` confirm 후 0건 |
  | `/pdm/` | 히어로 h1 `leading-snug`: `1.38 → 1.53` 정상 동작 |
  | 스크린샷 | `downloads/modooagent-editmode-line-2026-12-17/` |

- **운영 `main` 미반영** — 스테이징 확인 후 4단계 승인 대기.

## 스테이징 변경 — 첫 페이지 히어로 줄간격·문단 간격 확대 (2026-12-17 02:59 KST, dev·스테이징만)

- 지시: 대표님 2026-12-17 02:50 "글을 줄이기 보다는 줄간격을 넓혀줘 특히 첫번째 페이지 / 방문자가 가장 인상깊게 보는 곳이라 인상이 중요함" + 같은 날 02:57 추가 지시(본문 폭 2줄 정리·간격 한층 더)
- 수정(`index.html` 히어로만, **문구 변경 없음** — 클래스만 변경)
  1. 배지 ↔ h1 `mb-4` → `mb-6 md:mb-8`
  2. h1 줄간격 `leading-snug`(1.375) → `leading-[1.45] md:leading-[1.5]`(36px/54px), 아래 여백 `mb-4` → `mb-5 md:mb-7`
  3. 부제목 `leading-relaxed md:leading-relaxed lg:leading-relaxed`(30px/48.75px) · `mb-0` — Tailwind `lg:text-3xl` 기본 line-height(36px)가 덮어쓰던 것을 `bafecd3`에서 반응형 변형으로 보정
  4. 본문 위 `mt-8 md:mt-12`(32/48px) · 아래 `mb-12 md:mb-14`(48/56px) · 줄간격 `leading-[1.95] md:leading-[2.05]`(18px/36.9px)
  5. 본문 가로 폭 `max-w-2xl`(672px, 3줄) → `max-w-[840px]` — 18px 기준 두 번째 문장 한 줄 필요 폭 실측 **819px**이라 `max-w-3xl`(768px)로는 3줄이 유지돼, “깔끔한 2줄” 요구에 맞춰 840px로 확정
  6. CTA 버튼 간격 `gap-4` → `gap-4 md:gap-5`
- 검증(브라우저 실측, 스테이징)
  | 뷰포트 | 히어로 | h1 | 부제목 | 본문(줄) | CTA bottom | 다음 h2 top | 첫 화면 노출 |
  | --- | --- | --- | --- | --- | --- | --- | --- |
  | 1366×768 | 65~769 | 237~345 | 373~422 | 470~544 (**2줄**) | 654 | 833 | ✕ |
  | 1280×720 | 65~721 | 213~321 | 349~398 | 446~520 (**2줄**) | 630 | 785 | ✕ |
  | 1920×1080 | 65~1081 | 393~501 | 529~578 | 626~700 (**2줄**) | 810 | 1145 | ✕ |
  | 390×844 | 65~845 | 221~326 | 346~411 | 443~568 (4줄) | 738 | 909 | ✕ (가로 넘침 0) |
  - 부제목↔본문 48px, 본문↔CTA 56px(1366 기준). `scrollWidth = clientWidth` (1366 프레임 1351, 390 프레임 375).
- 배포: dev `e4da942` → `bafecd3` → `97a17bc` → 스테이징 빌드 `aa7512a`(`dev@97a17bc` 기준 캡처) · `/` `/pdm/` `/agent/` **200** · 캡처 `downloads/modooagent-staging-2026-12-17-v3/`
- 운영 확인: `https://modooagent.co.kr/` **200** · 이전 클래스(`max-w-2xl`·`leading-snug`·`leading-relaxed`) 유지 → **운영 `main` 미반영** — 스테이징 확인 후 4단계 승인 대기.

## 신규 — WYSIWYG 디자인 기준 페이지 `/design-guide/` + 좌측 하단 진입 버튼 (2026-12-17 03:00 KST, dev·스테이징만)

- 지시: 대표님 2026-12-17 02:56 "이것을 What you see, What you get 개념을 가져갈 수 있도록 모두에이전트 홈페이지 구석에 버튼을 하나 만들어서 클릭하면 들어가 볼수 있도록 해줘 (당분간은 버튼 운영)"
- 대상 표준: `standards/웹디자인_색상_폰트_표준템플릿.md` (v1.0, 2026-12-17 제정)
- 신규 페이지 `design-guide/index.html` — Tailwind CDN + Pretendard, `noindex, nofollow`, GA4·카운터 미탑재(내부 페이지)
  | 절 | 내용 | 실제 렌더 |
  | --- | --- | --- |
  | 01 색상 | C1 `#2563EB` · C2 `#1E3A8A` · C3 `#10B981` · C4-1 `#0F172A` · C4-2 `#475569` · C4-3 `#94A3B8` · C5-1 `#FFFFFF` · C5-2 `#F8FAFC` · C5-3 `#E2E8F0` | 실제 HEX 배경 스와치 + 역할·사용 위치, 카드 클릭 시 HEX 클립보드 복사(토스트 `C3 #10B981 복사됨` 확인) |
  | 02 폰트 | F1 48/40/36 · F2 30/24 · F3 20/18 · F4 18/16 · F5 15/14 · F6 13/12 (px) | 실제 px로 렌더, 실제 문구(검색의 시대는 끝났습니다 등), 좁은 화면은 카드 안 가로 스크롤로 축소 없이 실제 크기 유지, 크기표 클릭 시 `font-size:48px` 복사 |
  | 03 줄간격 | L1 1.35 · L2 1.6 · L3 1.85 | 같은 문단·같은 16px로 3분할, 렌더 높이 자동 측정 **108px / 128px / 148px**(1920 기준) |
  | 04 여백 | S1 16 · S2 32 · S3 64 · 섹션 96 (px) | 회색 띠 높이가 곧 여백 |
  | 05 적용 예시 | C1·F1·F4·L3·S2 조합 | 첫 화면 히어로 재현(브라우저 크롬 목업 포함) |
  | 06 원칙 | 뷰포트 맞춤·가독성 우선·한 줄 원칙 | — |
- 진입 버튼: `index.html`·`pdm/index.html`·`agent/index.html` 좌측 하단 고정 pill 「🎨 디자인 기준」
  - `position:fixed; left:16px; bottom:16px; z-index:40` · 반투명 화이트(`rgba(255,255,255,.82)`) + blur + C5-3 테두리 · hover 시 C1 배경/흰 글자
  - **우측 하단 스테이징 「✏️ 편집 모드」 버튼(z-index 2147483002)과 겹치지 않게 좌측** 배치. 편집 모드를 켜면 하단 전체 툴바(`.me-bottom`)가 이 버튼을 덮음(의도 — 편집 중 방해 방지)
  - 링크: 루트 `design-guide/` · 서브페이지 `../design-guide/` (운영·스테이징 양쪽 동일 동작)
  - 운영에도 표시(지시 "당분간은 버튼 운영"). 제거는 각 파일의 `[임시] 🎨 디자인 기준…` 주석 블록 삭제로 끝 — 다른 코드와 섞이지 않게 분리
- 검증(스테이징)
  - HTTP: `/` `/design-guide/` `/pdm/` `/agent/` 모두 **200**
  - HTML 태그 균형 검사 0건(html.parser) · `Pretendard` 로드 `document.fonts.check` true · 페이지 가로 넘침 없음(1920: `scrollWidth = clientWidth = 1905`)
  - 버튼 클릭 → `/design-guide/` 이동 확인 · 색상 카드 클립보드 복사 토스트 확인
  - 모바일 390px(iframe 실측): 헤더 축약·카드 1열·F1 카드 가로 스크롤 스크롤바 노출, 페이지 가로 넘침 0
  - 캡처: `downloads/modooagent-design-guide-2026-12-17/` (01~09)
- 배포: dev `d126235` → 스테이징 빌드 `a5d585a`
- 운영 `main` **미반영** — 4단계 승인 대기. 승인 시 `https://modooagent.co.kr/design-guide/` 로도 열린다.

## 푸터 버전·최종 업데이트 시각 표시 + H1 문구 '선택하는' (2026-12-17 03:15 KST, dev·스테이징만)

- 지시: 스테이징·운영 테스트 시 현재 페이지의 버전·최종 업데이트 시각을 바로 확인할 수 있도록 3개 페이지 푸터에 표시 + DEPLOY.md 운영 규칙 1줄. 추가 지시로 첫 화면 H1 `골라주는` → `선택하는` 변경.
- 변경:
  - `index.html` · `pdm/index.html` · `agent/index.html` 푸터 하단 중앙 `#siteVersion` — `Ver 2026.12.17-v4 · 최종 업데이트 2026-12-17 03:13 KST` (`text-[11px] text-slate-500`)
  - 경로가 `/modooagent-dev` 로 시작할 때만 JS가 앰버 `Staging` 배지 자동 부착 — 운영(`modooagent.co.kr`)에서는 버전·시각만 표시
  - `index.html` 히어로 H1: `이제 AI 에이전트가 선택하는 회사가 승리합니다.` · `design-guide/index.html` 적용 예시 동일 변경 (메타·OG·JSON-LD에 해당 문구 없음 확인)
  - `DEPLOY.md` 스테이징 배포 절에 "앞으로 `dev` / `main` 배포 시 푸터 버전·최종 업데이트 시각을 함께 갱신" 규칙 1줄 추가
- 검증(스테이징): `/` `/pdm/` `/agent/` `/design-guide/` **HTTP 200** · 세 페이지 푸터 `Ver 2026.12.17-v4 · 최종 업데이트 2026-12-17 03:13 KST` + `Staging` 배지 · `/` H1 `선택하는` 노출 · HTML 태그 균형 0건 · 캡처 `downloads/modooagent-footer-version-2026-12-17/01-staging-footer-version.png`
- 배포: dev `70bfb8f` → `8211fc2` → 스테이징 빌드 `0fe870a` (`dev@8211fc2`)
- 운영 `main` **미반영** — 4단계 승인 대기.

## 고객용 표준 Demo 쇼룸 `/demos/` — 색상 10종 + 레이아웃 타입 10종 (2026-12-17 03:10 KST, dev·스테이징만)

- 지시: 대표님 요청 "고객사 업종·취향에 따라 바로 고를 수 있는 표준 Demo 3종 쇼룸" → 1차 지시가 **색상 10종(Color1~10) + 레이아웃 타입 10종(Type1~10) 통합 쇼룸**으로 변경. 이어 "컬러가 파란색 계열의 차가운 색만 있어 따뜻한 계열도 추가" 피드백으로 **쿨톤 4종 + 웜톤 6종**으로 재배분.
- 소스 커밋: `45e6dbd` (dev) → 스테이징 빌드 `f9f785d` (`staging/main`)
- 구성 파일 (총 21개, 모두 `meta robots = noindex, nofollow`)

  | 경로 | 내용 |
  | --- | --- |
  | `demos/index.html` | 쇼룸 허브 — 상단 쿨톤 4 + 웜톤 6 카드(컬러 칩·HEX·툴팁), 하단 Type1~10 카드(레이아웃 미니 목업), 공통 안내 |
  | `demos/color1.html` ~ `color10.html` | 동일 구조(가상 기업 한결테크놀로지)에 팔레트 10종을 헤더·히어로·카드·버튼·푸터 전체에 적용 |
  | `demos/type1.html` ~ `type10.html` | 동일 팔레트(트러스트 블루)로 페이지 골격 10종 |

- 팔레트 배분

  | 구분 | Color | 이름 | Primary / Dark / Soft |
  | --- | --- | --- | --- |
  | 쿨톤 | Color1 | 트러스트 블루 | #2563EB / #1E3A8A / #EFF6FF |
  | 쿨톤 | Color2 | 딥 네이비 다크 | #38BDF8 / #0EA5E9 / #0C4A6E |
  | 쿨톤 | Color3 | 에메랄드 시안 | #0D9488 / #115E59 / #ECFEFB |
  | 쿨톤 | Color4 | 모노크롬 차콜 | #1F2937 / #0B1220 / #F3F4F6 |
  | 웜톤 | Color5 | 웜 테라코타 & 크림 | #C2410C / #7C2D12 / #FFF4EA |
  | 웜톤 | Color6 | 앰버 골드 & 다크 에스프레소 | #E0A63B / #C98A22 / #3B2B15 |
  | 웜톤 | Color7 | 웜 베이지 & 세이지 그린 | #6B7F3A / #4A5A27 / #F3F4E8 |
  | 웜톤 | Color8 | 코랄 피치 & 소프트 아이보리 | #E0604A / #B8452F / #FFF1ED |
  | 웜톤 | Color9 | 버건디 와인 & 웜 그레이 | #7F1D3A / #4C0F22 / #FBEEF1 |
  | 웜톤 | Color10 | 선셋 오렌지 & 웜 화이트 | #EA580C / #9A3412 / #FFF7ED |

- 레이아웃 타입: Type1 중앙 집중 히어로+3열 카드 / Type2 좌우 분할 히어로 / Type3 풀스크린 다크 히어로+지그재그 스펙 / Type4 벤토 그리드 / Type5 좌측 고정 사이드바+문서 카탈로그 / Type6 매거진·에디토리얼 2단 / Type7 세로 타임라인 / Type8 KPI 대형+고객사 로고월 / Type9 가격표·비교표 / Type10 원페이지 명함·즉시 문의
- 공통: 상단 고정 이동 바(← 쇼룸 목록 · Color1~10 · Type1~10, 현재 페이지 강조) · Organization/Product/FAQPage JSON-LD · 문의 폼은 실제 전송 없는 시연(필수값 검증 → 접수 완료 패널 → 다시 작성) · Type9는 요금제 버튼→폼 요금제 자동 선택
- 검증 (2026-12-17 03:10~03:20 KST)

  | 항목 | 결과 |
  | --- | --- |
  | HTTP | `/demos/` + color1~10 + type1~10 **21개 모두 200** |
  | noindex | color1·type1 응답 HTML에서 `noindex, nofollow` 확인 (전 파일 정적 검사 21/21) |
  | 모바일 오버플로 | 390px 뷰포트 기준 21개 페이지 `scrollWidth == clientWidth`(375) — 가로 넘침 0 |
  | 이동 바 | Color/Type 20개 링크·`← 쇼룸 목록` 전 페이지 존재, 쇼룸 카드 → 개별 페이지 이동 확인 |
  | 폼 시연 | `/demos/color1.html` 필수값 입력 → "상담 신청이 접수되었습니다 (데모 시연)" + 입력 요약 표시, 실제 전송 없음 |
  | Type9 요금제 | `Standard로 견적 문의` 클릭 → 희망 요금제 셀렉트가 `Standard · 790만 원`으로 자동 선택 |
  | 캡처 | `downloads/modooagent-demos-2026-12-17/` (9장 — 허브·쿨/웜 카드·Type 카드·10종 시트·상세·모바일) |

- **운영 `main` 미반영** — 스테이징 확인 후 4단계 승인 대기. `/`·`/pdm/`·`/agent/` 페이지는 무변경.

## /pdm/ 검색 키워드(SEO) 반영 + 제품명 모두PDM → FlowPDM 통일 (2026-12-17 15:22 KST, dev·스테이징만)

- 지시: 대표님 2026-12-17 통화 — "회사=모두에이전트, 제품=FlowPDM으로 정리해 보자" 승인 + "키워드 반영도 네가 해줄 수 있냐"
- 소스 커밋(dev): `e076811`(키워드·개명) → `0bb5f89`(H1 줄 끝 대시 제거) · 스테이징 빌드 `ce4a4da` (`staging/main`)
- **이름 규칙**: 회사 = 모두에이전트(ModooAgent) / 제품 = **FlowPDM(플로우PDM)**. 기존 `모두PDM`·`ModooPDM` 표기는 전부 FlowPDM으로 교체(이 문서의 과거 기록은 이력이라 그대로 둠).

### 바꾼 것 — `/pdm/index.html`

| 항목 | 이전 | 이후 |
| --- | --- | --- |
| `<title>` | 모두PDM \| 기존 시스템 교체 없는 제조 도면·문서 AI 비서 | 중소기업 PDM·도면관리 프로그램 \| FlowPDM 1주일 구축 (35자) |
| description | 중소 제조업의 도면·부품·변경이력을 1주일 만에 AI로 정리합니다… | 중소기업 PDM·도면관리 프로그램 FlowPDM. 도면 버전관리와 BOM 관리, 설계변경(ECN) 전자결재, AI 도면 검색을 5영업일 만에 구축합니다. 기존 PDM은 교체 없이 AI 애드온으로. (109자) |
| keywords | 경량PDM, AI PDM, 중소제조사 도면관리… (12개) | PDM·PDM 솔루션·중소기업 PDM·도면관리 프로그램·도면관리 시스템·설계도면 관리·도면 버전관리·도면 이력관리·도면 찾기·BOM 관리 프로그램·BOM 엑셀·설계변경 관리·SolidWorks PDM 대안·클라우드 PDM·SaaS PDM·AI PDM 등 (24개) |
| H1 | 구버전 도면 사고 · 설계변경 누락 0건 / 중소 기업용 경량 PDM + AI | 중소 제조사를 위한 도면관리 프로그램, / 구버전 도면 사고 · 설계변경 누락 0건 / 도면·BOM·설계변경 관리에 AI를 더한 경량 PDM |
| h2 (문제) | 이런 일, 한 달에 한 번은 있으시죠 | 도면·BOM이 엑셀·카톡·NAS로 흩어지면, 이런 일 한 달에 한 번은 있으시죠 |
| h2 (투트랙) | 우리 회사 상황에 맞는 두 가지 길 | 중소 제조사 도면관리, 우리 회사 상황에 맞는 두 가지 길 |
| h2 (요금) | 팀 정액. 인원이 늘어도 현장은 무료입니다 | 중소기업 PDM 도입 비용 — 팀 정액, 인원이 늘어도 현장은 무료입니다 |
| h2 (FAQ) | 도입 전에 가장 많이 물으시는 것 | 도면관리 프로그램 도입 전에 가장 많이 물으시는 것 |

- **FAQ 5 → 7건**: ① PDM이란 무엇인가요? PLM과는 무엇이 다른가요? ② 중소기업 PDM 도입 비용은 얼마인가요? (신규, 답변은 페이지의 S/M/L 25·49·79만 원, 이관비 면제, 진단 30만 원 크레딧, 애드온 별도 견적만 사용) ③~⑦ 기존 유지(보안 / CAD 파일 / 구축 기간·이관 / 데이터 반출 / 기존 PDM). 기존 5번 문항은 `SolidWorks PDM 같은 기존 PDM을 쓰고 있는데, 갈아엎어야 하나요?`로 바꾸고 "SolidWorks PDM을 포함해 어떤 PDM이든 버전·DB 구조를 먼저 확인한 뒤 범위를 정한다"는 문장만 사실 범위에서 보탬(경쟁 제품 기능·가격 비교는 페이지 근거가 없어 넣지 않음).
- **FAQPage JSON-LD 7건을 화면 FAQ와 문구 단위로 일치** — 기존에 3건(보안·구축기간·데이터 반출)은 구조화 답변이 화면 문장과 달랐고, 이번에 화면 문장 기준으로 통일.
- **SoftwareApplication**: `name` "FlowPDM (플로우PDM)" · `alternateName` ["플로우PDM","FlowPDM","중소기업 도면관리 프로그램","경량 AI-PDM"].
- 제품명 표기 11곳 교체: 헤더 로고(`FlowPDM 플로우PDM`) · 문의 폼 `subject`/`from_name` · mailto 제목·본문.

### 바꾼 것 — 그 밖의 파일

| 파일 | 교체 |
| --- | --- |
| `index.html` | nav `모두PDM`→`FlowPDM`, 모바일 버튼, 결과물 2단계 카드 링크 `FlowPDM →` (3곳) |
| `agent/index.html` | nav·부서 카드 본문·FAQ 답변·요금 카드 h3·관심 부서 옵션·푸터·JSON-LD description·keywords (11곳) |
| `llms.txt` | 섹션 제목 `## FlowPDM · 플로우PDM`, 제품명 `FlowPDM (플로우PDM)`, ② AI 제조 에이전트 문구 (3곳) |
| `design-guide/index.html` | 상단 이동 바 링크 라벨 1곳 |
| 3개 페이지 푸터 `#siteVersion` | `Ver 2026.12.17-v5 · 최종 업데이트 2026-12-17 15:22 KST` |

- 유지: 회사명 `모두에이전트(ModooAgent)`, Web3Forms Access Key, GA4 `G-T64XXDX7RH`, 카운터 키, 편집 모드·디자인 기준 버튼.

### 검증 (2026-12-17 15:22~15:27 KST)

| 항목 | 결과 |
| --- | --- |
| JSON-LD 파싱 | `index.html`·`pdm/index.html`·`agent/index.html` 3개 모두 성공 (pdm은 SoftwareApplication + FAQPage 2개 객체) |
| HTML 태그 균형 | 4개 페이지 `html.parser` 검사 오류 0건 · 미닫힘 0건 |
| FAQ 화면 ↔ JSON-LD | 질문 7/7, 답변 7/7 문구 일치(태그 제거 후 동일 문자열) |
| `모두PDM` 잔존 | `index.html`·`pdm/`·`agent/`·`llms.txt`·`design-guide/` **0건** (스테이징 실서빙 HTML 기준) |
| HTTP | 스테이징 `/` `/pdm/` `/agent/` **200** · `noindex,nofollow`·카운터 `modooagent-dev` 변환 유지 |
| 화면 | `/pdm/` title·H1·FAQ 7건 노출, 헤더 `FlowPDM 플로우PDM`, `/` nav `FlowPDM`, `/agent/` 요금 카드 `FlowPDM` |
| 모바일 390px(iframe 실측) | `/pdm/` `scrollWidth = clientWidth = 375` (가로 넘침 0) · H1 30px·150px 높이 |
| 캡처 | `downloads/modooagent-pdm-seo-2026-12-17/` (01 hero · 02 FAQ · 03 홈 nav · 04 agent 요금) |
| 운영 | `modooagent.co.kr` **미반영** — 4단계 승인 대기 |

- 남은 판단: ① 운영 반영 여부(대표님 스테이징 승인) ② `FlowPDM` 상표 출원 여부(2026-12-17 조회 이어가는 중) ③ 네이버 블로그·질문형 글은 이 페이지 문구를 기준으로 작성하면 중복 없이 이어짐.
