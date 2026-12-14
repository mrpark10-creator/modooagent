/**
 * AEO Auto-Audit — 공용 진단 코어 (zero dependency, ESM)
 * ---------------------------------------------------------------------------
 * 이 파일 하나에 URL 검증(SSRF 차단)·페치·10항목 판정·점수 계산이 모두 들어 있습니다.
 *   - Cloudflare Worker : aeo-audit-worker.js 가 이 모듈을 import (wrangler가 번들)
 *   - 로컬 Node 테스트   : test-audit.mjs 가 같은 모듈을 import
 * 즉 "로컬에서 통과한 로직"과 "배포되는 로직"이 문자 그대로 동일한 코드입니다.
 *
 * 런타임 제약: Worker·Node 양쪽에서 도는 순수 Web API만 사용합니다.
 *   (fetch, URL, AbortController, TextDecoder, Response 없음 — fetch는 주입받습니다)
 */

export const AUDIT_VERSION = '1.0.0';

/** 기준선 AI 크롤러 — 반드시 허용되어야 하는 4종 (robots.txt 검사 대상) */
export const REQUIRED_AI_BOTS = [
  { token: 'gptbot', label: 'GPTBot', owner: 'OpenAI' },
  { token: 'claudebot', label: 'ClaudeBot', owner: 'Anthropic' },
  { token: 'perplexitybot', label: 'PerplexityBot', owner: 'Perplexity' },
  { token: 'yeti', label: 'Yeti', owner: '네이버' },
];

/** 참고용 확장 목록 — 차단되어 있으면 detail에 경고로만 남깁니다(감점 없음) */
export const EXTRA_AI_BOTS = [
  { token: 'oai-searchbot', label: 'OAI-SearchBot' },
  { token: 'google-extended', label: 'Google-Extended' },
  { token: 'ccbot', label: 'CCBot' },
  { token: 'anthropic-ai', label: 'anthropic-ai' },
  { token: 'claude-web', label: 'Claude-Web' },
  { token: 'applebot-extended', label: 'Applebot-Extended' },
];

// HTTP 헤더는 ASCII만 허용됩니다(By테스트에서 ByteString 오류로 확인). 한글 금지.
const USER_AGENT =
  'ModooAgent-AEO-Audit/1.0 (+https://modooagent.co.kr/; free URL AEO audit)';
const ACCEPT_LANGUAGE = 'ko-KR,ko;q=0.9,en-US;q=0.8,en;q=0.7';

const DEFAULT_TIMEOUT_MS = 6000;
const MAX_HTML_BYTES = 300_000;
const MAX_TEXT_BYTES = 200_000;

/* =========================================================================
 * 1. 입력 검증 — SSRF 안전장치
 * ========================================================================= */

const BLOCKED_HOST_SUFFIXES = [
  '.localhost',
  '.local',
  '.internal',
  '.intranet',
  '.corp',
  '.home.arpa',
  '.lan',
];

const BLOCKED_HOSTS = new Set([
  'localhost',
  'localhost.localdomain',
  'metadata',
  'metadata.google.internal',
  'instance-data',
  'kubernetes.default',
]);

/** "2130706433" 같은 정수형 IPv4 표기를 점 표기로 되돌립니다. */
function integerHostToIpv4(host) {
  if (!/^\d+$/.test(host)) return null;
  const n = Number(host);
  if (!Number.isSafeInteger(n) || n <= 0 || n > 0xffffffff) return null;
  return [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.');
}

/** 사설·내부·메타데이터 주소 여부 */
export function isBlockedHost(rawHost) {
  const host = String(rawHost || '')
    .trim()
    .toLowerCase()
    .replace(/^\[/, '')
    .replace(/\]$/, '')
    .replace(/\.$/, '');
  if (!host) return true;

  if (BLOCKED_HOSTS.has(host)) return true;
  if (BLOCKED_HOST_SUFFIXES.some((s) => host.endsWith(s))) return true;

  // IPv4 (점 표기 또는 정수 표기)
  const v4host = integerHostToIpv4(host) || host;
  const v4 = v4host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (v4) {
    const [a, b, c] = v4.slice(1).map(Number);
    if ([a, b, c, Number(v4[4])].some((n) => n > 255)) return true; // 잘못된 표기는 차단
    if (a === 0) return true; // 0.0.0.0/8
    if (a === 10) return true; // 사설
    if (a === 127) return true; // 루프백
    if (a === 169 && b === 254) return true; // 링크로컬·클라우드 메타데이터(169.254.169.254)
    if (a === 172 && b >= 16 && b <= 31) return true; // 사설
    if (a === 192 && b === 168) return true; // 사설
    if (a === 192 && b === 0) return true; // 192.0.0.0/24, 192.0.2.0/24
    if (a === 198 && (b === 18 || b === 19)) return true; // 벤치마크
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    if (a >= 224) return true; // 멀티캐스트·예약
    return false;
  }

  // IPv6
  if (host.includes(':')) {
    if (host === '::' || host === '::1') return true;
    if (/^fe[89ab]/.test(host)) return true; // 링크로컬 fe80::/10
    if (/^f[cd]/.test(host)) return true; // ULA fc00::/7
    const mapped = host.match(/::ffff:(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/);
    if (mapped) return isBlockedHost(mapped[1]);
    if (host.startsWith('64:ff9b::')) return true;
    return false;
  }

  // 점이 하나도 없는 단일 라벨 호스트(내부 DNS 별칭)는 외부 서비스로 취급하지 않습니다.
  if (!host.includes('.')) return true;

  return false;
}

/**
 * 사용자 입력 URL 정규화.
 * @returns {{ok:true,url:string,host:string,scheme:string,pathName:string}|{ok:false,error:string,code:string}}
 */
export function normalizeTargetUrl(input) {
  let raw = String(input == null ? '' : input).trim();
  if (!raw) {
    return { ok: false, code: 'EMPTY_URL', error: '진단할 주소를 입력해 주세요. 예) https://modooagent.co.kr' };
  }
  if (raw.length > 2048) {
    return { ok: false, code: 'TOO_LONG', error: '주소가 너무 깁니다(2,048자 이내).' };
  }
  // 스킴이 없으면 https로 시도 (예: "modooagent.co.kr")
  if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(raw)) raw = 'https://' + raw;

  let u;
  try {
    u = new URL(raw);
  } catch {
    return { ok: false, code: 'BAD_URL', error: 'URL 형식이 올바르지 않습니다. 예) https://회사홈페이지.co.kr' };
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') {
    return { ok: false, code: 'BAD_SCHEME', error: 'http:// 또는 https:// 주소만 진단할 수 있습니다.' };
  }
  if (u.username || u.password) {
    return { ok: false, code: 'CREDENTIALS_IN_URL', error: '아이디·비밀번호가 들어간 주소는 진단할 수 없습니다.' };
  }
  if (!u.hostname) {
    return { ok: false, code: 'NO_HOST', error: '도메인을 찾을 수 없습니다.' };
  }
  if (isBlockedHost(u.hostname)) {
    return {
      ok: false,
      code: 'BLOCKED_HOST',
      error: '내부·사설망 주소(로컬호스트, 192.168.x.x 등)는 진단할 수 없습니다. 실제 외부에 공개된 홈페이지 주소를 넣어 주세요.',
    };
  }
  u.hash = '';
  if (!u.pathname) u.pathname = '/';
  return { ok: true, url: u.toString(), host: u.hostname.toLowerCase(), scheme: u.protocol.replace(':', ''), pathName: u.pathname };
}

/* =========================================================================
 * 2. 페치 (타임아웃 + 본문 상한 + 상태 보존)
 * ========================================================================= */

/**
 * @returns {Promise<{ok:boolean,status:number,finalUrl:string,contentType:string,body:string,error?:string,elapsedMs:number}>}
 */
export async function fetchText(fetchImpl, targetUrl, options = {}) {
  const timeoutMs = options.timeoutMs || DEFAULT_TIMEOUT_MS;
  const maxBytes = options.maxBytes || MAX_TEXT_BYTES;
  const accept = options.accept || 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8';
  const startedAt = Date.now();

  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => { try { ctrl.abort(); } catch { /* noop */ } }, timeoutMs) : null;

  try {
    const res = await fetchImpl(targetUrl, {
      method: 'GET',
      redirect: 'follow',
      headers: {
        'user-agent': USER_AGENT,
        accept,
        'accept-language': ACCEPT_LANGUAGE,
        'cache-control': 'no-cache',
      },
      signal: ctrl ? ctrl.signal : undefined,
    });

    const contentType = (res.headers && res.headers.get ? res.headers.get('content-type') : '') || '';
    const binary = /^(image|video|audio|font)\/|octet-stream|application\/(pdf|zip|msword|x-)/i.test(contentType);
    let body = '';

    if (!binary && res.body && typeof res.body.getReader === 'function') {
      const reader = res.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let bytes = 0;
      while (bytes < maxBytes) {
        const chunk = await reader.read();
        if (chunk.done) break;
        bytes += chunk.value.byteLength;
        body += decoder.decode(chunk.value, { stream: true });
        if (bytes >= maxBytes) { try { await reader.cancel(); } catch { /* noop */ } break; }
      }
      body += decoder.decode();
    } else if (!binary) {
      body = await res.text();
      if (body.length > maxBytes) body = body.slice(0, maxBytes);
    }

    return {
      ok: res.ok,
      status: res.status,
      finalUrl: res.url || targetUrl,
      contentType,
      body,
      elapsedMs: Date.now() - startedAt,
    };
  } catch (err) {
    const name = (err && err.name) || '';
    const message = (err && err.message) || String(err);
    return {
      ok: false,
      status: 0,
      finalUrl: targetUrl,
      contentType: '',
      body: '',
      error: name === 'AbortError' ? 'timeout' : message,
      elapsedMs: Date.now() - startedAt,
    };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/* =========================================================================
 * 3. 파서 — 메타태그 / title / canonical / JSON-LD / robots.txt
 * ========================================================================= */

function decodeEntities(text) {
  return String(text || '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(Number(d)));
}

function collapse(text, len = 160) {
  const s = decodeEntities(String(text || '')).replace(/\s+/g, ' ').trim();
  return s.length > len ? s.slice(0, len) + '…' : s;
}

/** <meta ...> 태그를 전부 읽어 속성 맵 배열로 돌려줍니다(속성 순서 무관). */
export function parseMetaTags(html) {
  const out = [];
  const tagRe = /<meta\b[^>]*>/gi;
  const attrRe = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/g;
  let m;
  while ((m = tagRe.exec(html))) {
    const attrs = {};
    let a;
    attrRe.lastIndex = 0;
    while ((a = attrRe.exec(m[0]))) {
      attrs[a[1].toLowerCase()] = a[2] !== undefined ? a[2] : a[3] !== undefined ? a[3] : a[4] !== undefined ? a[4] : '';
    }
    out.push(attrs);
  }
  return out;
}

/** name/property/http-equiv 중 하나로 meta content를 찾습니다. */
export function findMeta(metas, keys) {
  const wanted = keys.map((k) => k.toLowerCase());
  for (const attrs of metas) {
    const id = (attrs.name || attrs.property || attrs['http-equiv'] || attrs.itemprop || '').toLowerCase();
    if (wanted.includes(id)) return attrs.content !== undefined ? decodeEntities(attrs.content) : '';
  }
  return null;
}

export function extractTitle(html) {
  const m = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  return m ? collapse(m[1], 200) : '';
}

export function extractCanonical(html) {
  const linkRe = /<link\b[^>]*>/gi;
  const attrRe = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/g;
  let m;
  while ((m = linkRe.exec(html))) {
    const attrs = {};
    let a;
    attrRe.lastIndex = 0;
    while ((a = attrRe.exec(m[0]))) {
      attrs[a[1].toLowerCase()] = a[2] !== undefined ? a[2] : a[3] !== undefined ? a[3] : a[4] !== undefined ? a[4] : '';
    }
    const rel = String(attrs.rel || '').toLowerCase();
    if (/(^|\s)canonical(\s|$)/.test(rel)) return decodeEntities(attrs.href || '');
  }
  return '';
}

function collectTypes(node, bucket, depth = 0) {
  if (depth > 12 || node == null) return;
  if (Array.isArray(node)) {
    for (const item of node) collectTypes(item, bucket, depth + 1);
    return;
  }
  if (typeof node !== 'object') return;
  const t = node['@type'];
  if (typeof t === 'string') bucket.add(t);
  else if (Array.isArray(t)) t.forEach((v) => typeof v === 'string' && bucket.add(v));
  for (const key of Object.keys(node)) {
    if (key === '@context') continue;
    collectTypes(node[key], bucket, depth + 1);
  }
}

/**
 * <script type="application/ld+json"> 블록을 찾아 실제로 JSON.parse 합니다.
 * 흔한 형식 오류(후행 쉼표, HTML 주석)는 1회 보정 후 재시도합니다.
 */
export function extractJsonLd(html) {
  const blocks = [];
  const re = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = re.exec(html))) {
    if (!/type\s*=\s*["']?\s*application\/ld\+json/i.test(m[1])) continue;
    blocks.push(m[2]);
  }

  const parsed = [];
  const types = new Set();
  const errors = [];
  let repaired = 0;

  for (const rawBlock of blocks) {
    const text = String(rawBlock)
      .replace(/^\s*<!\[CDATA\[/, '')
      .replace(/\]\]>\s*$/, '')
      .replace(/<!--[\s\S]*?-->/g, '')
      .trim();
    if (!text) { errors.push('빈 블록'); continue; }
    try {
      const data = JSON.parse(text);
      parsed.push(data);
      collectTypes(data, types);
    } catch {
      const fixed = text.replace(/,\s*([}\]])/g, '$1').replace(/^\uFEFF/, '');
      try {
        const data = JSON.parse(fixed);
        parsed.push(data);
        collectTypes(data, types);
        repaired += 1;
      } catch (err2) {
        errors.push((err2 && err2.message) ? String(err2.message).slice(0, 120) : 'JSON 해석 실패');
      }
    }
  }

  return { blockCount: blocks.length, parsed, types: [...types], errors, repaired };
}

/** robots.txt → 그룹 배열 + sitemap 목록 */
export function parseRobotsTxt(text) {
  const groups = [];
  const sitemaps = [];
  let current = null;
  let lastWasAgent = false;

  for (const rawLine of String(text || '').split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, '').trim();
    if (!line) { lastWasAgent = false; continue; }
    const m = line.match(/^([A-Za-z][A-Za-z0-9_-]*)\s*:\s*(.*)$/);
    if (!m) continue;
    const field = m[1].toLowerCase();
    const value = m[2].trim();

    if (field === 'user-agent') {
      if (!current || !lastWasAgent) {
        current = { agents: [], rules: [] };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
      lastWasAgent = true;
    } else if (field === 'allow' || field === 'disallow') {
      lastWasAgent = false;
      if (current) current.rules.push({ type: field, path: value });
    } else if (field === 'sitemap') {
      lastWasAgent = false;
      if (value) sitemaps.push(value);
    } else {
      lastWasAgent = false;
    }
  }
  return { groups, sitemaps };
}

/** 주어진 경로에 대해 봇이 허용되는지 (RFC 9309: 가장 긴 일치 우선, 동일 길이는 allow 우선) */
export function robotsAllows(robots, botToken, targetPath = '/') {
  const token = String(botToken || '').toLowerCase();
  if (!robots || !robots.groups) return { allowed: true, matchedGroup: null };

  const specific = [];
  const wildcard = [];
  for (const g of robots.groups) {
    const isSpecific = g.agents.some((a) => a && a !== '*' && (a === token || a.includes(token)));
    const isWildcard = g.agents.includes('*');
    if (isSpecific) specific.push(g);
    else if (isWildcard) wildcard.push(g);
  }
  const group = specific.length ? specific : wildcard;
  if (!group.length) return { allowed: true, matchedGroup: null };

  let best = null;
  for (const g of group) {
    for (const rule of g.rules) {
      if (rule.path === '') continue; // "Disallow:" 빈 값 = 전체 허용
      let rulePath = rule.path;
      const starIdx = rulePath.indexOf('*');
      if (starIdx >= 0) rulePath = rulePath.slice(0, starIdx);
      const applies = rulePath === '' || rulePath === '/' || targetPath.startsWith(rulePath) || rulePath === '/*';
      if (!applies) continue;
      const len = rule.path.length;
      if (!best || len > best.len || (len === best.len && rule.type === 'allow')) {
        best = { len, type: rule.type, path: rule.path };
      }
    }
  }
  if (!best) return { allowed: true, matchedGroup: group };
  return { allowed: best.type === 'allow', matchedGroup: group, rule: best };
}

/* =========================================================================
 * 4. 10항목 판정
 * ========================================================================= */

const WEIGHTS = {
  https: 10,
  robots: 12,
  sitemap: 8,
  llms: 15,
  jsonld: 15,
  faq: 10,
  og: 9,
  canonical: 8,
  viewport: 5,
  analytics: 8,
};
// 합계 = 10+12+8+15+15+10+9+8+5+8 = 100

function check(id, category, name, passed, detail, fixHint) {
  return { id, category, name, passed: !!passed, weight: WEIGHTS[id], detail, fixHint };
}

/** 검색엔진/브라우저 표준 이외에 LLM이 쓰는 관용적 FAQ 패턴 */
function detectFaq(html, jsonldTypes) {
  const typeHit = jsonldTypes.filter((t) => /^(FAQPage|QAPage)$/i.test(t));
  if (typeHit.length) return { passed: true, how: 'schema', types: typeHit };

  const lower = html.toLowerCase();
  const hasFaqHeading = /자주\s*묻는\s*질문|frequently\s+asked\s+questions|>faq<|id=["']faq/.test(html) || lower.includes('faq');
  const qMarks = (html.match(/(?:^|[\s>"(\-])(?:Q|질문)\s*[.\uFF0E:：)]/g) || []).length;
  const aMarks = (html.match(/(?:^|[\s>"(\-])(?:A|답변)\s*[.\uFF0E:：)]/g) || []).length;
  const dtDd = (html.match(/<dt\b/gi) || []).length;
  const pairs = Math.max(qMarks, dtDd);

  if (hasFaqHeading && pairs >= 2) return { passed: true, how: 'markup', qaPairs: pairs };
  if (pairs >= 2 && aMarks >= 1) return { passed: true, how: 'markup-loose', qaPairs: pairs };
  return { passed: false, how: 'none', hasFaqHeading, qaPairs: pairs };
}

function detectAnalytics(html) {
  const ids = new Set();
  const gtag = /gtag\s*\(/.test(html);
  const gtm = html.match(/GTM-[A-Z0-9]{4,9}/gi) || [];
  const g4 = html.match(/G-[A-Z0-9]{6,12}/g) || [];
  const ua = html.match(/UA-\d{4,12}-\d{1,4}/g) || [];
  const pixels = {
    'GA4(ID)': g4,
    'GTM': gtm,
    'UA(구버전)': ua,
  };
  Object.values(pixels).forEach((arr) => arr.forEach((v) => ids.add(v)));
  if (gtag) ids.add('gtag()');
  if (/googletagmanager\.com\/gtag\/js/.test(html)) ids.add('gtag.js');
  return { found: [...ids].slice(0, 6), gtag, count: ids.size };
}

/**
 * AEO 10항목 실측 진단을 실행합니다.
 *
 * @param {string} inputUrl 사용자가 넣은 주소
 * @param {{fetch?:Function, timeoutMs?:number, now?:()=>number, includeRaw?:boolean}} [options]
 * @returns {Promise<object>} JSON 결과 (실패 시 {ok:false, code, error})
 */
export async function runAudit(inputUrl, options = {}) {
  const fetchImpl = options.fetch || (typeof fetch !== 'undefined' ? fetch : null);
  const timeoutMs = options.timeoutMs || DEFAULT_TIMEOUT_MS;
  const startedAt = Date.now();

  if (typeof fetchImpl !== 'function') {
    return { ok: false, code: 'NO_FETCH', error: '이 실행 환경에는 fetch가 없습니다.' };
  }

  const target = normalizeTargetUrl(inputUrl);
  if (!target.ok) return { ok: false, code: target.code, error: target.error, url: String(inputUrl || '') };

  const auditUrl = target.url;

  /* --- 4-1. 홈페이지 (HTTPS 승격 시도 포함) --- */
  let home = await fetchText(fetchImpl, auditUrl, { timeoutMs, maxBytes: MAX_HTML_BYTES });
  let httpsUpgraded = false;
  let httpsProbe = null;

  if (target.scheme === 'http') {
    const u = new URL(auditUrl);
    u.protocol = 'https:';
    httpsProbe = await fetchText(fetchImpl, u.toString(), { timeoutMs, maxBytes: MAX_HTML_BYTES });
    if (httpsProbe.ok) { home = httpsProbe; httpsUpgraded = true; }
  }

  if (!home.ok) {
    const reason = home.error === 'timeout'
      ? `${Math.round(timeoutMs / 1000)}초 안에 응답이 없었습니다(시간 초과).`
      : home.status
        ? `HTTP ${home.status} 응답을 받았습니다.`
        : `접속하지 못했습니다(${home.error || '알 수 없는 오류'}).`;
    return {
      ok: false,
      code: home.error === 'timeout' ? 'TIMEOUT' : 'SITE_UNREACHABLE',
      error: `진단 대상 홈페이지를 열지 못했습니다. ${reason}`,
      url: auditUrl,
      status: home.status || 0,
      hint: '주소가 정확한지, 외부에서 접속 가능한 사이트인지 확인해 주세요. 방화벽·봇 차단이 걸린 사이트는 진단이 막힐 수 있습니다.',
    };
  }

  const finalUrl = home.finalUrl || auditUrl;
  const html = home.body || '';

  /* --- 4-2. robots.txt · sitemap.xml · llms.txt 병렬 수집 --- */
  const origin = (() => {
    try { return new URL(finalUrl).origin; } catch { return new URL(auditUrl).origin; }
  })();
  const [robotsRes, sitemapRes, llmsRes] = await Promise.all([
    fetchText(fetchImpl, origin + '/robots.txt', { timeoutMs, maxBytes: MAX_TEXT_BYTES, accept: 'text/plain,*/*' }),
    fetchText(fetchImpl, origin + '/sitemap.xml', { timeoutMs, maxBytes: MAX_TEXT_BYTES, accept: 'application/xml,text/xml,*/*' }),
    fetchText(fetchImpl, origin + '/llms.txt', { timeoutMs, maxBytes: MAX_TEXT_BYTES, accept: 'text/plain,text/markdown,*/*' }),
  ]);

  const metas = parseMetaTags(html);
  const title = extractTitle(html);
  const canonical = extractCanonical(html);
  const metaDescription = findMeta(metas, ['description']);
  const ogTitle = findMeta(metas, ['og:title']);
  const ogDescription = findMeta(metas, ['og:description']);
  const ogImage = findMeta(metas, ['og:image']);
  const viewport = findMeta(metas, ['viewport']);
  const jsonld = extractJsonLd(html);
  const analytics = detectAnalytics(html);
  const robots = parseRobotsTxt(robotsRes.ok ? robotsRes.body : '');

  const checks = [];

  /* 1) HTTPS */
  {
    const finalProto = (() => { try { return new URL(finalUrl).protocol; } catch { return ''; } })();
    const passed = finalProto === 'https:' && home.ok;
    let detail;
    if (passed) {
      detail = httpsUpgraded
        ? `http 주소로 입력하셨지만 https://${target.host} 로 정상 접속됩니다.`
        : `${target.host} 는 https로 정상 서비스 중입니다.`;
    } else if (target.scheme === 'http' && httpsProbe) {
      detail = httpsProbe.status
        ? `https://${target.host} 접속 시 HTTP ${httpsProbe.status} — https가 열리지 않습니다.`
        : `https://${target.host} 접속 실패(${httpsProbe.error === 'timeout' ? '시간 초과' : httpsProbe.error || '오류'}).`;
    } else {
      detail = 'https 연결을 확인하지 못했습니다.';
    }
    checks.push(check('https', '보안', 'HTTPS 접속', passed, detail,
      'SSL 인증서를 발급(무료 Let\'s Encrypt·Cloudflare)하고 http→https 301 리다이렉트를 설정하세요. AI 에이전트는 http 사이트를 신뢰 후보에서 먼저 제외합니다.'));
  }

  /* 2) robots.txt & AI 봇 허용 */
  {
    const exists = robotsRes.ok && robotsRes.body.trim().length > 0;
    const blocked = [];
    const allowed = [];
    if (exists) {
      for (const bot of REQUIRED_AI_BOTS) {
        const verdict = robotsAllows(robots, bot.token, '/');
        (verdict.allowed ? allowed : blocked).push(bot.label);
      }
    }
    const extraBlocked = exists
      ? EXTRA_AI_BOTS.filter((b) => !robotsAllows(robots, b.token, '/').allowed).map((b) => b.label)
      : [];

    let detail;
    if (!exists) {
      detail = robotsRes.status
        ? `/robots.txt 응답이 HTTP ${robotsRes.status} 입니다(파일 없음).`
        : `/robots.txt 에 접속하지 못했습니다(${robotsRes.error === 'timeout' ? '시간 초과' : robotsRes.error}).`;
      detail += ' AI 크롤러가 사이트 구조를 파악할 공식 안내문이 없는 상태입니다.';
    } else if (blocked.length) {
      detail = `robots.txt는 있지만 ${blocked.join('·')} 를 차단하고 있습니다. 해당 AI는 이 사이트를 아예 읽지 않습니다.`;
    } else {
      detail = `robots.txt(200) 확인. GPTBot·ClaudeBot·PerplexityBot·Yeti 4종 모두 허용 중입니다.`;
    }
    if (extraBlocked.length) detail += ` (참고: ${extraBlocked.join('·')} 도 차단 중)`;

    checks.push(check('robots', 'AI 크롤러', 'robots.txt & AI 봇 허용', exists && blocked.length === 0, detail,
      'robots.txt 에서 User-agent: GPTBot / ClaudeBot / PerplexityBot / Yeti 에 Disallow: / 가 있는 줄을 지우세요. 그리고 Sitemap: https://내도메인/sitemap.xml 한 줄을 추가하세요.'));
  }

  /* 3) sitemap.xml */
  {
    const body = sitemapRes.ok ? sitemapRes.body : '';
    const isUrlset = /<urlset\b/i.test(body);
    const isIndex = /<sitemapindex\b/i.test(body);
    const locCount = (body.match(/<loc>/gi) || []).length;
    const passed = sitemapRes.ok && (isUrlset || isIndex);
    const detail = passed
      ? `sitemap.xml(${sitemapRes.status}) 확인. ${isIndex ? '사이트맵 인덱스' : 'URL 목록'} 형식이고 URL ${locCount}개가 등록되어 있습니다.`
      : sitemapRes.ok
        ? `sitemap.xml 응답은 왔지만 <urlset>·<sitemapindex> 태그가 없습니다. HTML 오류 페이지일 수 있습니다.`
        : sitemapRes.status
          ? `sitemap.xml 이 HTTP ${sitemapRes.status} 입니다.`
          : `sitemap.xml 접속 실패(${sitemapRes.error === 'timeout' ? '시간 초과' : sitemapRes.error}).`;
    checks.push(check('sitemap', 'AI 크롤러', 'sitemap.xml', passed, detail,
      'XML 사이트맵을 만들고(제품·회사소개·FAQ 페이지 포함) /sitemap.xml 에 올린 뒤 robots.txt 에 Sitemap: 줄로 알려주세요.'));
  }

  /* 4) llms.txt */
  {
    const body = (llmsRes.ok ? llmsRes.body : '').trim();
    const looksHtml = /^<(!doctype|html)/i.test(body);
    const meaningful = body.length >= 40 && !looksHtml;
    const passed = llmsRes.ok && meaningful;
    const detail = passed
      ? `llms.txt(${llmsRes.status}) 확인. ${body.length.toLocaleString('ko-KR')}자 분량의 AI용 명세가 게시되어 있습니다.`
      : llmsRes.ok
        ? looksHtml
          ? 'llms.txt 주소가 HTML 페이지로 되돌아옵니다(파일이 없고 404 페이지를 대신 보여주는 상태).'
          : `llms.txt 응답은 있으나 내용이 비어 있거나 ${body.length}자로 너무 짧습니다.`
        : llmsRes.status === 404
          ? 'llms.txt 가 없습니다(404). AI가 회사·제품을 요약해 갈 공식 명세가 없는 상태입니다.'
          : llmsRes.status
            ? `llms.txt 가 HTTP ${llmsRes.status} 입니다.`
            : `llms.txt 접속 실패(${llmsRes.error === 'timeout' ? '시간 초과' : llmsRes.error}).`;
    checks.push(check('llms', 'AI 명세', 'llms.txt (AI용 사이트 명세)', passed, detail,
      '사이트 루트에 llms.txt 를 만들고 회사명·주소·연락처·주력 제품/서비스·가격대·주요 페이지 링크를 AI가 읽기 쉬운 목록으로 적으세요. (llmstxt.org 형식)'));
  }

  /* 5) Schema.org JSON-LD */
  {
    const passed = jsonld.parsed.length > 0;
    const readableTypes = jsonld.types.filter((t) => typeof t === 'string');
    let detail;
    if (passed) {
      detail = `유효한 JSON-LD ${jsonld.parsed.length}블록 발견. 스키마 종류: ${readableTypes.slice(0, 6).join(', ') || '(종류 표기 없음)'}`;
      if (jsonld.types.some((t) => /Organization|LocalBusiness|ProfessionalService|Corporation/i.test(t))) {
        detail += '. 회사 정보 스키마 포함.';
      }
    } else if (jsonld.blockCount > 0) {
      detail = `JSON-LD 태그 ${jsonld.blockCount}개가 있으나 JSON 해석에 실패했습니다(${jsonld.errors[0] || '형식 오류'}). AI가 읽지 못하는 깨진 마크업입니다.`;
    } else {
      detail = 'JSON-LD 구조화 데이터가 전혀 없습니다. AI 에이전트는 회사·제품 정보를 사람이 읽는 화면에서만 추측해야 합니다.';
    }
    if (jsonld.repaired) detail += ' (자동 보정으로 해석한 블록 포함)';
    checks.push(check('jsonld', '구조화 데이터', 'Schema.org JSON-LD', passed, detail,
      'Organization(또는 LocalBusiness) + Product/Service + FAQPage 스키마를 JSON-LD로 넣으세요. 회사명·주소·전화·영업시간·제품 스펙이 기계가 읽는 형태로 들어가야 AI가 후보로 올립니다.'));
  }

  /* 6) FAQ / 구조화 질문 */
  {
    const faq = detectFaq(html, jsonld.types);
    const detail = faq.passed
      ? faq.how === 'schema'
        ? `FAQPage(QAPage) 스키마로 질문·답변이 구조화되어 있습니다 (${faq.types.join(', ')}).`
        : `화면에 질문·답변 섹션이 ${faq.qaPairs}쌍 이상 구조화되어 있습니다(스키마 없음 — JSON-LD FAQPage 추가를 권장).`
      : 'FAQPage 스키마도, 화면상 Q&A 섹션도 확인되지 않았습니다. AI가 인용할 "질문-답" 형태의 근거가 없습니다.';
    checks.push(check('faq', '구조화 데이터', 'FAQ / 구조화 질문', faq.passed, detail,
      '실제 고객 질문 5~10개(가격·납기·MOQ·AS·지역)를 Q/A로 페이지에 쓰고, 같은 내용을 FAQPage JSON-LD로 감싸세요. AI 인용률이 가장 크게 오르는 항목입니다.'));
  }

  /* 7) OpenGraph & Meta Description */
  {
    const hasDesc = !!metaDescription && metaDescription.trim().length >= 20;
    const hasOgTitle = !!(ogTitle && ogTitle.trim());
    const hasOgDesc = !!(ogDescription && ogDescription.trim());
    const passed = hasDesc && hasOgTitle && hasOgDesc;
    const missing = [];
    if (!hasDesc) missing.push(metaDescription ? 'meta description(20자 미만)' : 'meta description');
    if (!hasOgTitle) missing.push('og:title');
    if (!hasOgDesc) missing.push('og:description');
    const detail = passed
      ? `og:title·og:description·meta description 모두 있습니다. 설명: "${collapse(metaDescription, 70)}"`
      : `누락/부족: ${missing.join(', ')}.` + (hasDesc ? ` 현재 설명: "${collapse(metaDescription, 60)}"` : '');
    checks.push(check('og', '메타 정보', 'OpenGraph & Meta Description', passed, detail,
      'og:title·og:description·meta description 세 가지를 모두 채우세요. 80~120자 안에 "무엇을·어디서·왜 우리인지"를 숫자와 함께 적으면 AI 요약문에 그대로 인용됩니다.'));
  }

  /* 8) Canonical & Title */
  {
    const hasTitle = title.length >= 5;
    const hasCanonical = /^https?:\/\//i.test(canonical);
    const passed = hasTitle && hasCanonical;
    const parts = [];
    parts.push(hasTitle ? `title "${collapse(title, 60)}"` : 'title 없음/4자 이하');
    parts.push(hasCanonical ? `canonical ${collapse(canonical, 60)}` : 'canonical 링크 없음');
    checks.push(check('canonical', '메타 정보', 'Canonical & Title', passed, parts.join(' · '),
      '<title>을 "회사명 | 핵심 서비스 | 지역" 형태로 30~60자에 맞추고, <link rel="canonical" href="대표주소"> 를 넣어 중복 주소를 하나로 모으세요.'));
  }

  /* 9) Mobile Viewport */
  {
    const passed = !!viewport && /width\s*=\s*device-width/i.test(viewport);
    const detail = passed
      ? `viewport 메타 확인 ("${collapse(viewport, 80)}").`
      : viewport
        ? `viewport 메타가 있으나 device-width 설정이 없습니다 ("${collapse(viewport, 60)}").`
        : 'viewport 메타태그가 없습니다. 모바일 AI 에이전트·브라우저가 데스크톱 화면으로 축소해 읽습니다.';
    checks.push(check('viewport', '기술', 'Mobile Viewport', passed, detail,
      '<meta name="viewport" content="width=device-width, initial-scale=1"> 를 <head>에 넣고, 모바일에서 표·견적 폼이 깨지지 않는지 확인하세요.'));
  }

  /* 10) Analytics (GA4/GTM) */
  {
    const passed = analytics.count > 0;
    const detail = passed
      ? `추적 코드 확인: ${analytics.found.join(', ')}`
      : 'GA4(gtag)·GTM 태그가 확인되지 않습니다. AI 유입을 측정할 수 없어 개선 효과를 알 수 없습니다.';
    checks.push(check('analytics', '측정', 'Analytics (GA4 / GTM)', passed, detail,
      'GA4 속성을 만들고 gtag.js 를 <head>에 넣으세요. AI 에이전트 유입은 직접검색으로 잡히므로, UTM·이벤트를 함께 심어야 효과를 볼 수 있습니다.'));
  }

  /* --- 4-3. 점수·등급·요약 --- */
  const score = checks.reduce((sum, c) => sum + (c.passed ? c.weight : 0), 0);
  const passedCount = checks.filter((c) => c.passed).length;
  const grade = score >= 90 ? 'A' : score >= 75 ? 'B' : score >= 60 ? 'C' : score >= 40 ? 'D' : 'F';
  const gradeLabel = {
    A: 'AI 추천 준비 우수',
    B: '양호 — 마무리 보완 단계',
    C: '보완 필요 — 핵심 항목 누락',
    D: 'AI 투명인간 위험',
    F: 'AI 노출 불가 수준',
  }[grade];

  const failed = checks.filter((c) => !c.passed);
  const failNames = failed.slice(0, 3).map((c) => c.name);
  const summary = failed.length === 0
    ? `10항목 전부 통과(${score}점). AI 에이전트가 회사 정보를 읽고 인용할 최소 조건을 모두 갖췄습니다.`
    : `${checks.length}항목 중 ${passedCount}항목 통과(${score}점, ${grade}등급). 미통과: ${failNames.join(', ')}${failed.length > 3 ? ` 외 ${failed.length - 3}개` : ''}. ` +
      `${failed[0].name} 부터 손보면 AI 인용 가능성이 가장 크게 올라갑니다.`;

  const result = {
    ok: true,
    url: auditUrl,
    finalUrl,
    host: target.host,
    score,
    grade,
    gradeLabel,
    summary,
    passedCount,
    totalCount: checks.length,
    checks,
    auditedAt: new Date(options.now ? options.now() : Date.now()).toISOString(),
    engineVersion: AUDIT_VERSION,
    elapsedMs: Date.now() - startedAt,
    evidence: {
      httpStatus: home.status,
      httpsUpgraded,
      finalUrl,
      title,
      metaDescription: metaDescription ? collapse(metaDescription, 200) : '',
      canonical,
      jsonLdTypes: jsonld.types.slice(0, 12),
      jsonLdBlocks: jsonld.blockCount,
      robotsStatus: robotsRes.status,
      robotsSitemaps: robots.sitemaps.slice(0, 5),
      sitemapStatus: sitemapRes.status,
      llmsStatus: llmsRes.status,
      llmsBytes: (llmsRes.body || '').length,
      analytics: analytics.found,
      fetchedAt: new Date(options.now ? options.now() : Date.now()).toISOString(),
    },
  };

  return result;
}
