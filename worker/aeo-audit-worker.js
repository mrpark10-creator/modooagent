/**
 * AEO Auto-Audit Worker (Cloudflare Workers, zero dependency)
 * ---------------------------------------------------------------------------
 * GET  /?url=https://회사.co.kr      → 10항목 실측 진단 JSON
 * GET  /health                       → 상태 확인
 *
 * 보안 메모
 *  - http/https만 허용, 사설·내부·메타데이터 IP 차단(SSRF), 6초 타임아웃, 응답 본문 상한.
 *  - CORS는 운영 도메인(modooagent.co.kr)과 스테이징(github.io)만 허용 목록으로 엽니다.
 *    (목록에 없는 Origin은 Access-Control-Allow-Origin을 붙이지 않아 브라우저가 막습니다.)
 *  - 캐시: 같은 URL은 10분간 캐시 응답을 재사용해 원본 사이트 부담과 Worker 호출을 줄입니다.
 */

import { runAudit, AUDIT_VERSION } from './audit-core.js';

const ALLOWED_ORIGINS = [
  'https://modooagent.co.kr',
  'https://www.modooagent.co.kr',
  'https://mrpark10-creator.github.io',
  'http://localhost:8080',
  'http://127.0.0.1:8080',
];

const CACHE_TTL_SECONDS = 600;

function corsHeaders(origin) {
  const allowed = origin && ALLOWED_ORIGINS.includes(origin);
  const headers = {
    'access-control-allow-methods': 'GET, OPTIONS',
    'access-control-allow-headers': 'content-type',
    'access-control-max-age': '86400',
    vary: 'Origin',
  };
  if (allowed) headers['access-control-allow-origin'] = origin;
  return headers;
}

function json(data, status, origin, extraHeaders) {
  return new Response(JSON.stringify(data), {
    status: status || 200,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      ...corsHeaders(origin),
      ...(extraHeaders || {}),
    },
  });
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const origin = request.headers.get('Origin') || '';

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders(origin) });
    }
    if (request.method !== 'GET') {
      return json({ ok: false, code: 'METHOD_NOT_ALLOWED', error: 'GET 요청만 지원합니다.' }, 405, origin, { allow: 'GET, OPTIONS' });
    }
    if (url.pathname === '/health' || url.pathname === '/') {
      if (url.pathname === '/health') {
        return json({ ok: true, engineVersion: AUDIT_VERSION, now: new Date().toISOString() }, 200, origin);
      }
    }

    const target = url.searchParams.get('url') || url.searchParams.get('u');
    if (!target) {
      return json(
        { ok: false, code: 'EMPTY_URL', error: 'url 파라미터가 필요합니다. 예) /?url=https://modooagent.co.kr', engineVersion: AUDIT_VERSION },
        400,
        origin,
      );
    }

    // ---- 캐시 조회 (같은 주소 10분) ----
    const cache = typeof caches !== 'undefined' ? caches.default : null;
    const cacheKeyUrl = `https://aeo-audit-cache.internal/v1/${encodeURIComponent(target.trim().toLowerCase())}`;
    const cacheKey = new Request(cacheKeyUrl, { method: 'GET' });

    if (cache) {
      try {
        const hit = await cache.match(cacheKey);
        if (hit) {
          const data = await hit.json();
          return json({ ...data, cached: true }, 200, origin, { 'x-aeo-cache': 'HIT' });
        }
      } catch { /* 캐시는 실패해도 진단은 계속합니다 */ }
    }

    let result;
    try {
      result = await runAudit(target);
    } catch (err) {
      return json(
        { ok: false, code: 'AUDIT_FAILED', error: `진단 중 오류가 발생했습니다: ${(err && err.message) || err}`, engineVersion: AUDIT_VERSION },
        500,
        origin,
      );
    }

    if (!result.ok) {
      const status = ['EMPTY_URL', 'BAD_URL', 'BAD_SCHEME', 'BLOCKED_HOST', 'NO_HOST', 'CREDENTIALS_IN_URL', 'TOO_LONG'].includes(result.code)
        ? 400
        : result.code === 'TIMEOUT'
          ? 504
          : 502;
      return json({ ...result, engineVersion: AUDIT_VERSION }, status, origin);
    }

    if (cache && ctx && typeof ctx.waitUntil === 'function') {
      const toCache = new Response(JSON.stringify(result), {
        headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': `public, max-age=${CACHE_TTL_SECONDS}` },
      });
      try { ctx.waitUntil(cache.put(cacheKey, toCache)); } catch { /* 캐시 실패 무시 */ }
    }

    return json(result, 200, origin, { 'x-aeo-cache': cache ? 'MISS' : 'OFF' });
  },
};
