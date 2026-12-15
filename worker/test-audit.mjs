#!/usr/bin/env node
/**
 * AEO Auto-Audit — 로컬 실측 검증 하네스
 * ---------------------------------------------------------------------------
 * Worker가 배포하는 코드(worker/audit-core.js)를 *그대로* import 해서 실제 공개 사이트에
 * 돌리고, 판정 결과를 원본 응답(robots.txt·sitemap.xml·llms.txt·HTML)과 하나씩 대조합니다.
 * 즉 "엔진이 자기 주장에 동의하는지"가 아니라 "원본 데이터가 말하는 것과 같은지"를 봅니다.
 *
 * 실행:  node worker/test-audit.mjs            (전체)
 *        node worker/test-audit.mjs --offline  (네트워크 없이 파서·SSRF 단위검사만)
 */

import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  runAudit,
  normalizeTargetUrl,
  isBlockedHost,
  parseRobotsTxt,
  robotsAllows,
  extractJsonLd,
  parseMetaTags,
  extractTitle,
  extractCanonical,
  findMeta,
  AUDIT_VERSION,
} from './audit-core.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const OFFLINE = process.argv.includes('--offline');
const UA = 'ModooAgent-AEO-Audit/1.0 (+https://modooagent.co.kr/; free URL AEO audit)';

let pass = 0;
let fail = 0;
const failures = [];

function ok(name, cond, evidence) {
  if (cond) {
    pass += 1;
    console.log(`  ✅ ${name}${evidence ? `  — ${evidence}` : ''}`);
  } else {
    fail += 1;
    failures.push(name + (evidence ? ` (${evidence})` : ''));
    console.log(`  ❌ ${name}${evidence ? `  — ${evidence}` : ''}`);
  }
}

function section(title) {
  console.log(`\n${title}`);
}

async function rawFetch(url, accept = '*/*') {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 12000);
  try {
    const res = await fetch(url, {
      redirect: 'follow',
      headers: { 'user-agent': UA, accept, 'accept-language': 'ko-KR,ko;q=0.9,en;q=0.8' },
      signal: ctrl.signal,
    });
    const body = await res.text();
    return { status: res.status, ok: res.ok, body, finalUrl: res.url };
  } catch (err) {
    return { status: 0, ok: false, body: '', error: String(err && err.message) };
  } finally {
    clearTimeout(t);
  }
}

/* =========================================================================
 * A. 입력 검증 · SSRF 차단
 * ========================================================================= */
section(`A. 입력 검증·SSRF 차단 단위검사 (엔진 v${AUDIT_VERSION})`);
{
  const shouldPass = [
    'https://modooagent.co.kr',
    'modooagent.co.kr',
    'http://example.com/a/b?c=1#frag',
    'https://sub.example.co.kr:8443/',
  ];
  for (const u of shouldPass) {
    const r = normalizeTargetUrl(u);
    ok(`허용: ${u}`, r.ok, r.ok ? r.url : r.error);
  }

  const shouldFail = [
    ['http://localhost:8787/', 'BLOCKED_HOST'],
    ['http://127.0.0.1/', 'BLOCKED_HOST'],
    ['http://127.1/', 'BLOCKED_HOST'],
    ['http://10.0.0.5/', 'BLOCKED_HOST'],
    ['http://172.16.4.9/', 'BLOCKED_HOST'],
    ['http://192.168.0.10/admin', 'BLOCKED_HOST'],
    ['http://169.254.169.254/latest/meta-data/', 'BLOCKED_HOST'],
    ['http://2130706433/', 'BLOCKED_HOST'], // 127.0.0.1 정수 표기
    ['http://[::1]/', 'BLOCKED_HOST'],
    ['http://intranet/', 'BLOCKED_HOST'],
    ['ftp://example.com/file', 'BAD_SCHEME'],
    ['javascript:alert(1)', 'BAD_SCHEME'],
    ['', 'EMPTY_URL'],
    ['https://user:pw@example.com/', 'CREDENTIALS_IN_URL'],
  ];
  for (const [u, code] of shouldFail) {
    const r = normalizeTargetUrl(u);
    ok(`차단(${code}): ${u || '(빈값)'}`, !r.ok && r.code === code, r.ok ? `통과해버림 → ${r.url}` : r.code);
  }

  ok('isBlockedHost(0.0.0.0)', isBlockedHost('0.0.0.0') === true);
  ok('isBlockedHost(8.8.8.8)', isBlockedHost('8.8.8.8') === false);
  ok('isBlockedHost(modooagent.co.kr)', isBlockedHost('modooagent.co.kr') === false);
}

/* =========================================================================
 * B. 파서 단위검사 (고정 픽스처)
 * ========================================================================= */
section('B. 파서 단위검사 (픽스처)');
{
  const robots = parseRobotsTxt(
    [
      'User-agent: *',
      'Disallow: /admin',
      '',
      'User-agent: GPTBot',
      'Disallow: /',
      '',
      'User-agent: ClaudeBot',
      'User-agent: PerplexityBot',
      'Allow: /',
      '',
      'Sitemap: https://example.com/sitemap.xml',
    ].join('\n'),
  );
  ok('robots: 그룹 3개 파싱', robots.groups.length === 3, `${robots.groups.length}개`);
  ok('robots: sitemap 추출', robots.sitemaps[0] === 'https://example.com/sitemap.xml');
  ok('robots: GPTBot 차단 인식', robotsAllows(robots, 'gptbot', '/').allowed === false);
  ok('robots: ClaudeBot 허용 인식', robotsAllows(robots, 'claudebot', '/').allowed === true);
  ok('robots: Yeti(규칙 없음)→와일드카드 허용', robotsAllows(robots, 'yeti', '/').allowed === true);

  const html = `<!DOCTYPE html><html><head>
    <title>  테스트 회사 | 정밀가공  </title>
    <meta content="설명입니다 아주 긴 설명 텍스트" name="description">
    <meta property="og:title" content="OG제목">
    <link rel="stylesheet" href="/a.css">
    <link href="https://example.com/canonical" rel="canonical">
    <script type="application/ld+json">{"@context":"https://schema.org","@type":"Organization","name":"테스트"}</script>
    <script type="application/ld+json">{"@type":"FAQPage","mainEntity":[]}</script>
    <script type="application/ld+json">{broken: json,}</script>
  </head><body></body></html>`;

  const metas = parseMetaTags(html);
  ok('meta: 속성 순서 무관하게 name=description 추출', findMeta(metas, ['description']) === '설명입니다 아주 긴 설명 텍스트');
  ok('meta: og:title 추출', findMeta(metas, ['og:title']) === 'OG제목');
  ok('title: 공백 정리', extractTitle(html) === '테스트 회사 | 정밀가공', extractTitle(html));
  ok('canonical: rel 순서 무관 추출', extractCanonical(html) === 'https://example.com/canonical');

  const ld = extractJsonLd(html);
  ok('JSON-LD: 블록 3개 발견', ld.blockCount === 3, `${ld.blockCount}개`);
  ok('JSON-LD: 유효 블록 2개', ld.parsed.length === 2, `${ld.parsed.length}개`);
  ok('JSON-LD: 깨진 블록은 오류로 기록', ld.errors.length === 1, ld.errors.join(' | '));
  ok('JSON-LD: @type 수집', ld.types.includes('Organization') && ld.types.includes('FAQPage'), ld.types.join(','));

  const repaired = extractJsonLd(
    '<script type="application/ld+json">{"@type":"Product","name":"A",}</script>',
  );
  ok('JSON-LD: 후행 쉼표 자동 보정', repaired.parsed.length === 1 && repaired.repaired === 1);
}

/* =========================================================================
 * C. 실측 정확도 — modooagent.co.kr (원본 응답과 항목별 대조)
 * ========================================================================= */
async function liveModooAgent() {
  section('C. 실측 정확도 — https://modooagent.co.kr (원본 응답과 1:1 대조)');
  const t0 = Date.now();
  const result = await runAudit('https://modooagent.co.kr/');
  const ms = Date.now() - t0;

  ok('진단 실행 성공', result.ok === true, result.ok ? `${ms}ms` : result.error);
  if (!result.ok) return null;

  ok('결과 스키마: score 0~100 정수', Number.isInteger(result.score) && result.score >= 0 && result.score <= 100, String(result.score));
  ok('결과 스키마: grade A~F', ['A', 'B', 'C', 'D', 'F'].includes(result.grade), result.grade);
  ok('결과 스키마: checks 10개', result.checks.length === 10, `${result.checks.length}개`);
  ok('결과 스키마: 가중치 합 100', result.checks.reduce((s, c) => s + c.weight, 0) === 100);
  ok('결과 스키마: 모든 항목에 detail·fixHint', result.checks.every((c) => c.detail && c.fixHint && c.name && c.id));
  ok('결과 스키마: auditedAt ISO', !Number.isNaN(Date.parse(result.auditedAt)), result.auditedAt);

  // ---- 원본 데이터 직접 수집 (엔진과 별개 경로) ----
  const [home, robots, sitemap, llms] = await Promise.all([
    rawFetch('https://modooagent.co.kr/', 'text/html'),
    rawFetch('https://modooagent.co.kr/robots.txt', 'text/plain'),
    rawFetch('https://modooagent.co.kr/sitemap.xml', 'application/xml'),
    rawFetch('https://modooagent.co.kr/llms.txt', 'text/plain'),
  ]);

  const byId = (id) => result.checks.find((c) => c.id === id);
  const has = (id) => byId(id).passed;

  // 1) HTTPS
  ok('HTTPS: 홈이 https 200', home.ok && home.finalUrl.startsWith('https://'), `HTTP ${home.status}`);
  ok('HTTPS 판정 일치', has('https') === (home.ok && home.finalUrl.startsWith('https://')));

  // 2) robots.txt & AI 봇
  const robotsParsed = parseRobotsTxt(robots.ok ? robots.body : '');
  const gtBlocked = ['gptbot', 'claudebot', 'perplexitybot', 'yeti'].filter((b) => !robotsAllows(robotsParsed, b, '/').allowed);
  const expectRobots = robots.ok && robots.body.trim().length > 0 && gtBlocked.length === 0;
  ok('robots 판정 일치', has('robots') === expectRobots, `원본: HTTP ${robots.status}, 차단=${gtBlocked.join(',') || '없음'} / 엔진=${has('robots')}`);
  ok('robots detail에 실제 상태 반영', /robots\.txt/.test(byId('robots').detail), byId('robots').detail.slice(0, 80));

  // 3) sitemap.xml
  const expectSitemap = sitemap.ok && /<urlset\b|<sitemapindex\b/i.test(sitemap.body);
  ok('sitemap 판정 일치', has('sitemap') === expectSitemap, `원본: HTTP ${sitemap.status}, urlset=${/<urlset\b/i.test(sitemap.body)} / 엔진=${has('sitemap')}`);

  // 4) llms.txt
  const expectLlms = llms.ok && llms.body.trim().length >= 40 && !/^<(!doctype|html)/i.test(llms.body.trim());
  ok('llms.txt 판정 일치', has('llms') === expectLlms, `원본: HTTP ${llms.status}, ${llms.body.trim().length}자 / 엔진=${has('llms')}`);

  // 5) JSON-LD
  const ld = extractJsonLd(home.body);
  ok('JSON-LD 판정 일치', has('jsonld') === (ld.parsed.length > 0), `원본 블록 ${ld.blockCount}개·유효 ${ld.parsed.length}개 / 엔진=${has('jsonld')}`);
  ok('JSON-LD types가 evidence에 기록됨', Array.isArray(result.evidence.jsonLdTypes) && result.evidence.jsonLdTypes.length > 0, result.evidence.jsonLdTypes.join(','));

  // 6) FAQ — 원본 HTML에 FAQPage 스키마가 있는지로 교차 확인
  const gtFaqSchema = /"@type"\s*:\s*"FAQPage"/i.test(home.body) || ld.types.includes('FAQPage');
  ok('FAQ 판정 일치 (스키마 존재 시 통과)', gtFaqSchema ? has('faq') === true : true, `원본 FAQPage=${gtFaqSchema} / 엔진=${has('faq')}`);

  // 7) OG & meta description
  const metas = parseMetaTags(home.body);
  const gtDesc = findMeta(metas, ['description']);
  const gtOgT = findMeta(metas, ['og:title']);
  const gtOgD = findMeta(metas, ['og:description']);
  const expectOg = !!gtDesc && gtDesc.trim().length >= 20 && !!gtOgT && !!gtOgD;
  ok('OG·description 판정 일치', has('og') === expectOg, `원본 desc=${!!gtDesc}/og:title=${!!gtOgT}/og:desc=${!!gtOgD} / 엔진=${has('og')}`);

  // 8) canonical & title
  const gtTitle = extractTitle(home.body);
  const gtCanon = extractCanonical(home.body);
  const expectCanon = gtTitle.length >= 5 && /^https?:\/\//i.test(gtCanon);
  ok('canonical·title 판정 일치', has('canonical') === expectCanon, `title="${gtTitle.slice(0, 30)}" canonical="${gtCanon}" / 엔진=${has('canonical')}`);

  // 9) viewport
  const gtVp = findMeta(metas, ['viewport']);
  ok('viewport 판정 일치', has('viewport') === (!!gtVp && /width\s*=\s*device-width/i.test(gtVp)), `원본="${gtVp || ''}" / 엔진=${has('viewport')}`);

  // 10) analytics
  const gtGa = /gtag\s*\(|googletagmanager\.com|G-[A-Z0-9]{6,}|GTM-[A-Z0-9]{4,}/.test(home.body);
  ok('analytics 판정 일치', has('analytics') === gtGa, `원본 감지=${gtGa} / 엔진=${has('analytics')}`);

  // 점수 = 통과 가중치 합
  const computed = result.checks.reduce((s, c) => s + (c.passed ? c.weight : 0), 0);
  ok('score = 통과 가중치 합', computed === result.score, `${computed} vs ${result.score}`);
  ok('summary에 미통과 항목이 반영됨', result.passedCount === result.checks.filter((c) => c.passed).length);

  console.log(`\n  ── modooagent.co.kr 실측 결과: ${result.score}/100 (${result.grade}) · ${result.passedCount}/10 통과 · ${ms}ms`);
  console.log(`  ── ${result.summary}`);
  for (const c of result.checks) {
    console.log(`     ${c.passed ? '✓' : '✗'} [${String(c.weight).padStart(2)}점] ${c.name} — ${c.detail}`);
  }
  return result;
}

/* =========================================================================
 * D. 다른 공개 사이트 교차검증
 * ========================================================================= */
async function liveOtherSites() {
  section('D. 다른 공개 사이트 교차검증');

  // D-1. example.com — 최소 구성(모든 AEO 자산 없음). 과대평가하지 않는지 확인.
  {
    const r = await runAudit('https://example.com/');
    ok('example.com 진단 성공', r.ok === true, r.ok ? `${r.score}점` : r.error);
    if (r.ok) {
      const [robots, sitemap, llms] = await Promise.all([
        rawFetch('https://example.com/robots.txt'),
        rawFetch('https://example.com/sitemap.xml'),
        rawFetch('https://example.com/llms.txt'),
      ]);
      const id = (x) => r.checks.find((c) => c.id === x).passed;
      ok('example.com: robots.txt 없음 → 실패 판정', id('robots') === (robots.ok && robots.body.trim().length > 0 && ['gptbot', 'claudebot', 'perplexitybot', 'yeti'].every((b) => robotsAllows(parseRobotsTxt(robots.body), b, '/').allowed)), `HTTP ${robots.status}`);
      ok('example.com: sitemap 없음 → 실패 판정', id('sitemap') === (sitemap.ok && /<urlset\b|<sitemapindex\b/i.test(sitemap.body)), `HTTP ${sitemap.status}`);
      ok('example.com: llms.txt 없음 → 실패 판정', id('llms') === (llms.ok && llms.body.trim().length >= 40), `HTTP ${llms.status}`);
      ok('example.com: JSON-LD 없음 → 실패 판정', id('jsonld') === false);
      ok('example.com: 낮은 점수(≤40)', r.score <= 40, `${r.score}점 (${r.grade})`);
      console.log(`  ── example.com: ${r.score}/100 (${r.grade}) — ${r.summary}`);
    }
  }

  // D-2. developers.cloudflare.com — llms.txt 를 실제로 운영하는 사이트(양성 대조군).
  {
    const r = await runAudit('https://developers.cloudflare.com/');
    ok('developers.cloudflare.com 진단 성공', r.ok === true, r.ok ? `${r.score}점` : r.error);
    if (r.ok) {
      const llms = await rawFetch('https://developers.cloudflare.com/llms.txt');
      const id = (x) => r.checks.find((c) => c.id === x).passed;
      ok('cloudflare docs: llms.txt 통과 판정 일치', id('llms') === (llms.ok && llms.body.trim().length >= 40), `HTTP ${llms.status}, ${llms.body.length}자 / 엔진=${id('llms')}`);
      ok('cloudflare docs: HTTPS 통과', id('https') === true);
      ok('cloudflare docs: 높은 점수(≥60)', r.score >= 60, `${r.score}점 (${r.grade})`);
      console.log(`  ── developers.cloudflare.com: ${r.score}/100 (${r.grade}) — ${r.summary}`);
    }
    return { example: null, cloudflare: r };
  }
}

/* =========================================================================
 * E. Worker 핸들러 단위검사 (배포 코드 그대로 호출)
 * ========================================================================= */
async function workerHandler() {
  section('E. Worker 핸들러 검사 (배포 파일 그대로 import)');
  let worker;
  try {
    worker = (await import('./aeo-audit-worker.js')).default;
  } catch (err) {
    ok('Worker 모듈 import', false, String(err && err.message));
    return;
  }
  ok('Worker 모듈 import', typeof worker.fetch === 'function');

  const call = (path, init = {}) => worker.fetch(new Request('https://aeo-audit.test' + path, init), {}, { waitUntil() {} });

  const health = await call('/health');
  ok('GET /health → 200', health.status === 200);
  const healthJson = await health.json();
  ok('/health 가 engineVersion 반환', healthJson.ok === true && !!healthJson.engineVersion, healthJson.engineVersion);

  const noUrl = await call('/');
  ok('url 파라미터 없음 → 400', noUrl.status === 400);
  const noUrlJson = await noUrl.json();
  ok('url 없음 에러 코드 EMPTY_URL', noUrlJson.code === 'EMPTY_URL', noUrlJson.code);

  const preflight = await call('/', { method: 'OPTIONS', headers: { Origin: 'https://modooagent.co.kr' } });
  ok('OPTIONS 프리플라이트 → 204', preflight.status === 204);
  ok('CORS: modooagent.co.kr 허용', preflight.headers.get('access-control-allow-origin') === 'https://modooagent.co.kr');
  ok('CORS: methods 헤더 포함', /GET/.test(preflight.headers.get('access-control-allow-methods') || ''));

  const preflightStage = await call('/', { method: 'OPTIONS', headers: { Origin: 'https://mrpark10-creator.github.io' } });
  ok('CORS: 스테이징 github.io 허용', preflightStage.headers.get('access-control-allow-origin') === 'https://mrpark10-creator.github.io');

  const preflightEvil = await call('/', { method: 'OPTIONS', headers: { Origin: 'https://evil.example' } });
  ok('CORS: 목록 밖 Origin 은 허용 헤더 없음', preflightEvil.headers.get('access-control-allow-origin') === null);

  const blocked = await call('/?url=http://169.254.169.254/latest/meta-data/', { headers: { Origin: 'https://modooagent.co.kr' } });
  ok('SSRF: 메타데이터 주소 → 400', blocked.status === 400);
  ok('SSRF: 응답 본문에 차단 사유', /내부·사설망/.test(await blocked.text()));
  ok('CORS: 에러 응답에도 허용 헤더 유지', blocked.headers.get('access-control-allow-origin') === 'https://modooagent.co.kr');

  const post = await call('/?url=https://example.com', { method: 'POST' });
  ok('POST → 405', post.status === 405);

  if (!OFFLINE) {
    const live = await call('/?url=https://modooagent.co.kr', { headers: { Origin: 'https://modooagent.co.kr' } });
    ok('GET /?url=modooagent.co.kr → 200', live.status === 200);
    const data = await live.json();
    ok('응답 JSON에 10개 checks', data.ok === true && Array.isArray(data.checks) && data.checks.length === 10, `${data.score}점`);
    ok('응답 content-type = application/json', (live.headers.get('content-type') || '').includes('application/json'));
  }
}

/* =========================================================================
 * 실행
 * ========================================================================= */
console.log(`\n=== AEO Auto-Audit 로컬 검증 (engine v${AUDIT_VERSION}, node ${process.version}) ===`);

const outDir = join(HERE, 'test-output');
mkdirSync(outDir, { recursive: true });

let modoo = null;
if (!OFFLINE) {
  modoo = await liveModooAgent();
  await liveOtherSites();
}
await workerHandler();

if (modoo) {
  writeFileSync(join(outDir, 'audit-modooagent.json'), JSON.stringify(modoo, null, 2) + '\n');
  console.log(`\n  저장: worker/test-output/audit-modooagent.json`);
}

console.log(`\n=== 결과: ${pass} 통과 / ${fail} 실패 ===`);
if (fail) {
  console.log('실패 항목:');
  failures.forEach((f) => console.log('  - ' + f));
  process.exitCode = 1;
}
