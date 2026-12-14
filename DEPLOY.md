# 모두에이전트 랜딩페이지 배포 정보 (2026-12-14)

## 현재 상태

| 항목 | 값 |
| --- | --- |
| 저장소 | https://github.com/mrpark10-creator/modooagent (public) |
| 대표 도메인 | https://modooagent.co.kr/ |
| 보조 URL | https://mrpark10-creator.github.io/modooagent/ (github.io 주소는 대표 도메인으로 리다이렉트) |
| Pages 소스 | main 브랜치 / (root) |
| HTTPS | 강제 적용 (Enforce HTTPS) |
| 첫 커밋 | f596433 |
| 라이브 검증 | HTTP 200, Pages 빌드 status=built (2026-12-14 21:29 KST) |

## 문의 폼 동작 방식

- 기본 action: `https://api.web3forms.com/submit` + `access_key` 히든 필드(현재 **비어 있음**).
- 키가 비어 있으면 JS가 전송을 가로채 `mrpark10@gmail.com` 앞으로 메일 작성 창을 엽니다.
  제목: `[모두에이전트] 무료 AEO 진단 문의 - {회사명}`, 본문에 회사명/연락처/이메일/관심분야/문의내용이 자동으로 채워집니다.
  화면에는 "메일 앱에서 전송 창을 엽니다…" 안내와 대체 링크가 표시됩니다.
- **Web3Forms 키를 발급받으면** index.html 의 `<input type="hidden" id="accessKeyField" name="access_key" value="">` 의 value만 채우면,
  페이지 이동 없이 AJAX로 전송되고 "문의가 정상 접수되었습니다."가 표시됩니다(메일 앱 불필요).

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

## 재배포 방법

이 폴더에서 수정 후:

```bash
git add -A && git commit -m "변경 내용" && git push
```

1~2분 뒤 라이브에 반영됩니다.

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
