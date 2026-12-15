# AEO Auto-Audit Worker (Cloudflare)

URL을 넣으면 **실제로 사이트를 긁어** AEO 10항목을 채점하는 진단 엔진입니다.
프론트엔드(`index.html` 의 `#aeo-diag` 위젯)와 이 Worker가 `GET /?url=...` JSON 하나로 연결됩니다.

| 파일 | 역할 |
| --- | --- |
| `audit-core.js` | URL 검증(SSRF 차단)·페치·파서·10항목 판정·점수 계산 **전부** |
| `aeo-audit-worker.js` | Worker 진입점 (라우팅·CORS·캐시·에러 상태코드) |
| `test-audit.mjs` | **같은 `audit-core.js` 를 import 해서** 실제 사이트로 정확도를 검증하는 로컬 하네스 |
| `wrangler.toml` | 배포 설정 |

의존성 0개(package.json 없음). `fetch`·`URL`·`TextDecoder` 등 Web API만 씁니다.

## 1. 로컬 검증 (배포 전에 반드시)

```bash
node worker/test-audit.mjs            # 전체 (네트워크 사용)
node worker/test-audit.mjs --offline  # 파서·SSRF 단위검사만
```

- modooagent.co.kr · example.com(음성 대조군) · developers.cloudflare.com(양성 대조군)을 실제로 진단하고,
  판정 결과를 **원본 robots.txt·sitemap.xml·llms.txt·HTML과 1:1 대조**합니다.
- Worker 핸들러도 같이 검사합니다(CORS 허용/차단, SSRF 400, POST 405, /health).
- 최근 결과: **84 통과 / 0 실패** (2026-12-15 01:42 KST, node v22.14.0)
- 결과 JSON은 `worker/test-output/audit-modooagent.json` 에 저장됩니다.
  → 이 파일이 `index.html` 의 폴백 스냅샷(`AEO_SNAPSHOT_MODOO`) 원본입니다.

## 2. 라이브 배포 (Cloudflare 무료 계정 필요)

```bash
cd worker
npx wrangler@latest login      # 브라우저에서 Cloudflare 로그인 (최초 1회)
npx wrangler@latest deploy     # → https://aeo-audit.<서브도메인>.workers.dev
```

- 배포 후 나오는 주소로 바로 확인:
  ```bash
  curl -s "https://aeo-audit.<서브도메인>.workers.dev/?url=https://modooagent.co.kr" | head -c 400
  curl -s "https://aeo-audit.<서브도메인>.workers.dev/health"
  ```
- 로컬 미리보기: `npx wrangler@latest dev --port 8787` → `http://localhost:8787/?url=https://modooagent.co.kr`

### 배포 후 프론트엔드 연결 (한 줄)

`index.html` 의 스크립트 상단:

```js
const AEO_API_ENDPOINT = '';   //  ← 여기에 배포 주소를 넣으면 실시간 진단으로 전환됩니다
// 예) const AEO_API_ENDPOINT = 'https://aeo-audit.xxxx.workers.dev';
```

이 값이 비어 있는 동안 위젯은 고장 나지 않고 **실측 스냅샷 + 무료 진단 접수** 안내로 동작합니다.

### 커스텀 도메인(선택)

`wrangler.toml` 의 `routes` 주석을 풀고 `aeo-audit.modooagent.co.kr/*` 를 쓰면
`ALLOWED_ORIGINS` 는 그대로 두어도 됩니다(허용 목록은 *호출하는* 페이지 기준).

## 3. 보안 설계

- **SSRF 차단**: http/https만 허용, `localhost`·단일 라벨 호스트·`.local/.internal` 차단,
  IPv4 `0/8, 10/8, 127/8, 169.254/16, 172.16–31/12, 192.168/16, 100.64/10, 224+`,
  IPv6 `::1, fe80::/10, fc00::/7, ::ffff:사설`, 정수 표기(`2130706433`)까지 검사.
  → 클라우드 메타데이터(169.254.169.254) 접근 불가.
- **자원 보호**: 요청당 6초 타임아웃, HTML 300KB·텍스트 200KB 상한, 리다이렉트 추적.
- **CORS**: `ALLOWED_ORIGINS`(운영 도메인 + github.io 스테이징)만 `Access-Control-Allow-Origin` 부여.
  목록 밖 Origin은 헤더가 없어 브라우저가 응답을 막습니다.
- **부하 분산**: 같은 URL 10분 캐시(Cache API), 진단 1회당 외부 요청 4회(홈·robots·sitemap·llms).

## 4. 응답 형식

```json
{
  "ok": true,
  "url": "https://modooagent.co.kr/",
  "score": 100, "grade": "A", "gradeLabel": "AI 추천 준비 우수",
  "summary": "10항목 전부 통과(100점)…",
  "passedCount": 10, "totalCount": 10,
  "checks": [
    { "id": "robots", "category": "AI 크롤러", "name": "robots.txt & AI 봇 허용",
      "passed": true, "weight": 12, "detail": "…", "fixHint": "…" }
  ],
  "auditedAt": "2026-12-15T…Z",
  "engineVersion": "1.0.0",
  "elapsedMs": 834,
  "evidence": { "httpStatus": 200, "robotsStatus": 200, "sitemapStatus": 200, "llmsStatus": 200, "jsonLdTypes": ["…"] }
}
```

### 배점 (합 100)

| 항목 | 배점 | 판정 기준 |
| --- | --- | --- |
| HTTPS | 10 | 최종 응답이 https 200 (http 입력은 https 승격 시도) |
| robots.txt & AI 봇 | 12 | 200 + `GPTBot·ClaudeBot·PerplexityBot·Yeti` 미차단 (RFC 9309 최장 일치) |
| sitemap.xml | 8 | 200 + `<urlset>` 또는 `<sitemapindex>` |
| llms.txt | 15 | 200 + 40자 이상 실제 텍스트(HTML 404 페이지 제외) |
| Schema.org JSON-LD | 15 | `application/ld+json` 블록이 **실제로 JSON.parse** 성공 |
| FAQ / 구조화 질문 | 10 | `FAQPage`/`QAPage` 스키마 또는 화면 Q&A 2쌍 이상 |
| OpenGraph & description | 9 | `og:title`+`og:description`+`meta description`(20자↑) |
| Canonical & Title | 8 | `<title>` 5자↑ + 절대 URL canonical |
| Mobile Viewport | 5 | `width=device-width` |
| Analytics | 8 | `gtag(`·`G-`·`GTM-`·`UA-` |
