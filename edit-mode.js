/* ============================================================================
 * 모두에이전트 스테이징 전용 「✏️ 편집 모드」
 * ----------------------------------------------------------------------------
 * 대표님이 스테이징 화면을 보면서 직접 문구·글자 크기·섹션을 고치고,
 * 바뀐 내역만 채팅에 붙여넣거나 메일로 한 번에 전달할 수 있는 도구입니다.
 *
 * ⚠️ 안전장치 — 이 스크립트와 UI 는 오직 아래 조건에서만 동작합니다.
 *    - 운영 도메인(modooagent.co.kr / *.modooagent.co.kr) 에서는 절대 동작하지 않음
 *    - 그리고 ① 경로가 /modooagent-dev 로 시작(스테이징 미리보기)  또는
 *              ② 주소에 ?edit=1 이 붙어 있을 때(운영 도메인이 아닐 것)
 *    → dev 브랜치를 main 에 머지해도 운영 사이트에는 편집 버튼이 보이지 않습니다.
 *
 * 사용법: 스테이징 페이지 우측 하단 「✏️ 편집 모드」 → 고칠 글자를 클릭해 직접 수정
 *         (선택 요소 위 미니 툴바: A+ A- 폰트 · 줄+ 줄- 줄간격 · 숨김 · 복원)
 *         → 하단 바에서 「📋 수정본 복사」 또는 「📧 제티(이메일)로 바로 보내기」
 * ========================================================================== */
(function () {
  'use strict';

  /* ── 스테이징 전용 안전장치 ─────────────────────────────────────────── */
  function isAllowedLocation(hostname, pathname, search) {
    var h = String(hostname || '').toLowerCase();
    if (h === 'modooagent.co.kr' || (h.length > 17 && h.slice(-17) === '.modooagent.co.kr')) return false;
    var p = String(pathname || '');
    if (p.indexOf('/modooagent-dev') === 0) return true;
    var s = String(search || '');
    return /(?:^|[?&])edit=1(?:&|$)/.test(s);
  }

  if (!isAllowedLocation(location.hostname, location.pathname, location.search)) return;
  if (window.__modooEditModeBooted) return;
  window.__modooEditModeBooted = true;

  /* ── 설정 ───────────────────────────────────────────────────────────── */
  var WEB3FORMS_URL = 'https://api.web3forms.com/submit';
  var WEB3FORMS_KEY = '8f9ac249-16a1-43be-97fe-2d4f3d8b9505';
  var MAIL_SUBJECT = '[모두에이전트 스테이징 수정요청]';
  var MAIL_FROM = '모두에이전트 스테이징 편집 모드';

  var EDITABLE_SELECTOR = 'h1,h2,h3,h4,h5,h6,p,span,a,button,li,label,strong,em,b,small,td,th,dt,dd,summary,blockquote,figcaption,legend';
  var BLOCKED_TAGS = {
    SCRIPT: 1, STYLE: 1, NOSCRIPT: 1, TEMPLATE: 1, INPUT: 1, TEXTAREA: 1, SELECT: 1, OPTION: 1,
    IMG: 1, VIDEO: 1, AUDIO: 1, IFRAME: 1, CANVAS: 1, BR: 1, HR: 1, SVG: 1, PATH: 1
  };

  /* ── 상태 ───────────────────────────────────────────────────────────── */
  var editing = false;
  var selected = null;
  var hoverEl = null;
  var changes = new Map();       // element -> change entry
  var origCache = new WeakMap(); // element -> { text, html, inlineFont, ... }
  var touched = new Set();       // contentEditable 로 만졌던 요소들
  var currentListEls = [];
  var toastTimer = null;
  var ui = {};

  /* ── 유틸 ───────────────────────────────────────────────────────────── */
  function norm(s) {
    return String(s == null ? '' : s).replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
  }
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function kstStamp() {
    var d = new Date(Date.now() + 9 * 60 * 60 * 1000);
    var p = function (n) { return String(n).padStart(2, '0'); };
    return d.getUTCFullYear() + '-' + p(d.getUTCMonth() + 1) + '-' + p(d.getUTCDate()) + ' '
      + p(d.getUTCHours()) + ':' + p(d.getUTCMinutes()) + ' KST';
  }
  function isOurUI(node) {
    return !!(node && node.nodeType === 1 && node.closest && node.closest('#me-root'));
  }

  /* ── 원본 기억 (data-orig) ──────────────────────────────────────────── */
  function getOrig(el) {
    var o = origCache.get(el);
    if (!o) {
      var text = norm(el.textContent);
      o = {
        text: text,
        html: el.innerHTML,
        inlineFont: el.style.fontSize || '',
        inlineLineHeight: el.style.lineHeight || ''
      };
      if (el.getAttribute('data-orig') === null) el.setAttribute('data-orig', text);
      origCache.set(el, o);
    }
    return o;
  }

  function createEntry(el) {
    var o = getOrig(el);
    var entry = {
      origDisplay: o.text,
      origHTML: o.html,
      inlineFont: o.inlineFont,
      inlineLineHeight: o.inlineLineHeight,
      textChanged: false,
      fontChanged: false,
      fontFrom: null,
      fontTo: null,
      lineChanged: false,
      lineFrom: null,
      lineTo: null,
      hidden: false,
      hideTarget: null,
      hidePrevDisplay: '',
      hidePrevPriority: ''
    };
    changes.set(el, entry);
    return entry;
  }

  /* ── 편집 대상 판별 ─────────────────────────────────────────────────── */
  function resolveTarget(node) {
    var el = node && node.nodeType === 1 ? node : (node && node.parentElement);
    if (!el) return null;
    if (isOurUI(el)) return null;

    var editableHost = el.closest ? el.closest('[contenteditable="true"]') : null;
    if (editableHost && !isOurUI(editableHost)) return editableHost;

    if (el.tagName === 'I' || el.tagName === 'PATH' || el.tagName === 'SVG') {
      el = el.parentElement;
      if (!el) return null;
    }
    if (BLOCKED_TAGS[el.tagName]) return null;

    var t = el.closest ? el.closest(EDITABLE_SELECTOR) : null;
    if (!t || t === document.body || t === document.documentElement) return null;
    if (isOurUI(t)) return null;
    if (!t.textContent || !t.textContent.trim()) return null;
    return t;
  }

  /* ── 요소 선택 · contentEditable 활성화 ──────────────────────────────── */
  function placeCaretAtEnd(el) {
    var sel = window.getSelection ? window.getSelection() : null;
    if (!sel) return;
    try {
      var range = document.createRange();
      range.selectNodeContents(el);
      range.collapse(false);
      sel.removeAllRanges();
      sel.addRange(range);
    } catch (e) {}
  }

  function selectElement(el, ev) {
    if (selected && selected !== el) selected.classList.remove('me-editing');
    getOrig(el);
    touched.add(el);
    if (el.getAttribute('contenteditable') !== 'true') el.setAttribute('contenteditable', 'true');
    el.classList.remove('me-hover');
    el.classList.add('me-editing');
    selected = el;

    var sel = window.getSelection ? window.getSelection() : null;
    var savedRange = null;
    if (ev && sel && sel.rangeCount && !sel.isCollapsed) {
      try {
        if (el.contains(sel.anchorNode) && el.contains(sel.focusNode)) savedRange = sel.getRangeAt(0).cloneRange();
      } catch (e) {}
    }

    try { el.focus({ preventScroll: true }); } catch (e) { try { el.focus(); } catch (e2) {} }

    if (savedRange && sel) {
      try { sel.removeAllRanges(); sel.addRange(savedRange); } catch (e) {}
    } else if (sel) {
      var placed = false;
      if (ev && document.caretRangeFromPoint) {
        try {
          var r = document.caretRangeFromPoint(ev.clientX, ev.clientY);
          if (r && el.contains(r.startContainer)) {
            sel.removeAllRanges();
            sel.addRange(r);
            placed = true;
          }
        } catch (e) {}
      }
      if (!placed) placeCaretAtEnd(el);
    }
    showMini(el);
  }

  function clearSelection() {
    if (selected) selected.classList.remove('me-editing');
    selected = null;
    if (ui.mini) ui.mini.hidden = true;
  }

  function clearHover() {
    if (hoverEl) hoverEl.classList.remove('me-hover');
    hoverEl = null;
  }

  /* ── 텍스트 변경 수집 ───────────────────────────────────────────────── */
  function handleEdit(el) {
    if (!el || !el.isContentEditable || isOurUI(el)) return;
    var o = getOrig(el);
    var cur = norm(el.textContent);
    var entry = changes.get(el);

    if (cur !== o.text) {
      if (!entry) entry = createEntry(el);
      entry.textChanged = true;
    } else if (entry) {
      entry.textChanged = false;
    }

    if (entry && !entry.textChanged && !entry.fontChanged && !entry.lineChanged && !entry.hidden) {
      changes.delete(el);
    }
    refreshChanges();
    positionMini();
  }

  /* ── 폰트 크기 A+ / A- ──────────────────────────────────────────────── */
  function applyFont(delta) {
    if (!selected) return;
    var el = selected;
    var entry = changes.get(el);
    var cur = parseFloat(window.getComputedStyle(el).fontSize);
    if (!cur || isNaN(cur)) cur = 16;
    var before = Math.round(cur);
    var next = Math.max(8, before + delta);

    if (!entry) entry = createEntry(el);
    if (!entry.fontChanged) { entry.fontFrom = before; entry.fontChanged = true; }
    entry.fontTo = next;
    el.style.fontSize = next + 'px';

    if (entry.fontTo === entry.fontFrom && !entry.textChanged && !entry.lineChanged && !entry.hidden) {
      el.style.fontSize = entry.inlineFont || '';
      entry.fontChanged = false;
      entry.fontFrom = null;
      entry.fontTo = null;
      changes.delete(el);
    }
    refreshChanges();
    positionMini();
  }

  /* ── 줄간격 줄+ / 줄- ───────────────────────────────────────────────── */
  var LINE_STEP = 0.15;   // 한 번에 0.15배
  var LINE_MIN = 1.0;     // 최소 1.0배
  var LINE_MAX = 4.0;     // 최대 4.0배 (레이아웃이 깨지지 않는 선)

  function fmt2(n) {
    var v = Number(n);
    if (!isFinite(v)) v = 0;
    return (Math.round(v * 100) / 100).toFixed(2);
  }

  /* 현재 적용된 줄간격을 글자 크기 대비 배수로 읽는다 (computed lineHeight ÷ fontSize) */
  function currentLineRatio(el) {
    var cs = window.getComputedStyle(el);
    var fs = parseFloat(cs.fontSize);
    if (!fs || isNaN(fs)) fs = 16;
    var raw = String(cs.lineHeight || '').trim();
    var ratio;
    if (/px$/i.test(raw)) {
      ratio = parseFloat(raw) / fs;
    } else if (/^[\d.]+$/.test(raw)) {
      ratio = parseFloat(raw);          // 이미 배수(normal 외)인 경우
    } else {
      ratio = parseFloat(raw) / fs;     // 일부 브라우저가 'normal'을 px로 안 줄 때
    }
    if (!ratio || isNaN(ratio) || !isFinite(ratio) || ratio <= 0) ratio = 1.4;
    return Math.round(ratio * 100) / 100;
  }

  function applyLine(delta) {
    if (!selected) return;
    var el = selected;
    var entry = changes.get(el);
    var before = currentLineRatio(el);
    var next = Math.round((before + delta) * 100) / 100;
    if (next < LINE_MIN) next = LINE_MIN;
    if (next > LINE_MAX) next = LINE_MAX;

    if (next === before) {
      toast(delta > 0
        ? '줄간격은 최대 ' + fmt2(LINE_MAX) + '배까지 넓힐 수 있습니다.'
        : '줄간격은 최소 ' + fmt2(LINE_MIN) + '배까지 줄일 수 있습니다.');
      positionMini();
      return;
    }

    if (!entry) entry = createEntry(el);
    if (!entry.lineChanged) { entry.lineFrom = before; entry.lineChanged = true; }
    entry.lineTo = next;
    el.style.lineHeight = fmt2(next);

    /* 처음 값으로 되돌아오면 변경 내역에서 뺀다 */
    if (entry.lineTo === entry.lineFrom && !entry.textChanged && !entry.fontChanged && !entry.hidden) {
      el.style.lineHeight = entry.inlineLineHeight || '';
      entry.lineChanged = false;
      entry.lineFrom = null;
      entry.lineTo = null;
      changes.delete(el);
    }

    toast('줄간격 ' + fmt2(before) + ' → ' + fmt2(next) + '배');
    refreshChanges();
    positionMini();
  }

  /* ── 숨김 ───────────────────────────────────────────────────────────── */
  function hideTargetFor(el) {
    var tag = el.tagName;
    if (tag === 'H1' || tag === 'H2') {
      var sec = el.closest ? el.closest('section') : null;
      if (sec) return sec;
    }
    return el;
  }

  function hideSelected() {
    if (!selected) return;
    var el = selected;
    var entry = changes.get(el);
    if (!entry) entry = createEntry(el);
    var target = hideTargetFor(el);
    entry.hidden = true;
    entry.hideTarget = target;
    entry.hidePrevDisplay = target.style.getPropertyValue('display');
    entry.hidePrevPriority = target.style.getPropertyPriority('display');
    target.style.setProperty('display', 'none', 'important');

    el.classList.remove('me-editing', 'me-hover');
    selected = null;
    ui.mini.hidden = true;
    refreshChanges();
    toast('숨김 처리했습니다. 하단 「수정됨」 목록에서 복원할 수 있어요.');
  }

  /* ── 원래대로 복원 ──────────────────────────────────────────────────── */
  function restoreRaw(el) {
    var entry = changes.get(el);
    if (!entry) return;
    if (entry.hidden && entry.hideTarget) {
      if (entry.hidePrevDisplay) {
        entry.hideTarget.style.setProperty('display', entry.hidePrevDisplay, entry.hidePrevPriority || '');
      } else {
        entry.hideTarget.style.removeProperty('display');
      }
    }
    if (entry.textChanged) el.innerHTML = entry.origHTML;
    if (entry.fontChanged) el.style.fontSize = entry.inlineFont || '';
    if (entry.lineChanged) el.style.lineHeight = entry.inlineLineHeight || '';
    changes.delete(el);
  }

  function restoreSelected() {
    if (!selected) return;
    var el = selected;
    if (!changes.has(el)) {
      el.removeAttribute('contenteditable');
      el.classList.remove('me-editing', 'me-hover');
      touched.delete(el);
      selected = null;
      ui.mini.hidden = true;
      toast('원래 상태 그대로입니다.');
      return;
    }
    restoreRaw(el);
    el.removeAttribute('contenteditable');
    el.classList.remove('me-editing', 'me-hover');
    touched.delete(el);
    selected = null;
    ui.mini.hidden = true;
    refreshChanges();
    toast('원래대로 되돌렸습니다.');
  }

  function restoreByEl(el) {
    if (!el) return;
    restoreRaw(el);
    el.removeAttribute('contenteditable');
    el.classList.remove('me-editing', 'me-hover');
    touched.delete(el);
    if (selected === el) { selected = null; ui.mini.hidden = true; }
    refreshChanges();
  }

  function resetAll() {
    if (!changes.size && !touched.size) { toast('되돌릴 편집 내용이 없습니다.'); return; }
    if (changes.size && !window.confirm('모든 편집 내용을 원래대로 되돌릴까요?')) return;
    Array.from(changes.keys()).forEach(function (el) { restoreRaw(el); });
    touched.forEach(function (el) {
      el.removeAttribute('contenteditable');
      el.classList.remove('me-editing', 'me-hover');
    });
    touched.clear();
    clearHover();
    selected = null;
    if (ui.mini) ui.mini.hidden = true;
    if (ui.list) ui.list.hidden = true;
    refreshChanges();
    toast('모든 편집 내용을 초기화했습니다.');
  }

  /* ── 변경 내역 텍스트 ───────────────────────────────────────────────── */
  function currentTextOf(el) {
    try { return norm(el.textContent); } catch (e) { return ''; }
  }

  function describeEntry(entry, el) {
    var orig = entry.origDisplay;
    var cur = entry.textChanged ? currentTextOf(el) : orig;
    var s = (entry.textChanged && cur !== orig) ? (orig + ' -> ' + cur) : orig;
    var tags = [];
    if (entry.fontChanged) tags.push('폰트 크기 ' + entry.fontFrom + 'px -> ' + entry.fontTo + 'px');
    if (entry.lineChanged) tags.push('줄간격 ' + fmt2(entry.lineFrom) + ' -> ' + fmt2(entry.lineTo));
    if (entry.hidden) tags.push('숨김');
    if (tags.length) s += ' (' + tags.join(', ') + ')';
    return s;
  }

  function buildChangeText() {
    var lines = [];
    var n = 0;
    changes.forEach(function (entry, el) {
      n++;
      lines.push('[' + n + '] ' + describeEntry(entry, el));
    });
    var head = [
      '■ 모두에이전트 스테이징 수정 요청',
      '· 페이지: ' + location.href,
      '· 시간: ' + kstStamp(),
      '· 수정: ' + n + '건'
    ];
    return head.join('\n') + (n ? '\n\n' + lines.join('\n') : '');
  }

  function renderList() {
    currentListEls = Array.from(changes.keys());
    var html = '';
    currentListEls.forEach(function (el, i) {
      var entry = changes.get(el);
      if (!entry) return;
      html += '<div class="me-list-row">'
        + '<span class="me-list-idx">[' + (i + 1) + ']</span>'
        + '<span class="me-list-text">' + esc(describeEntry(entry, el)) + '</span>'
        + '<button type="button" class="me-list-restore" data-me-restore="' + i + '">복원</button>'
        + '</div>';
    });
    ui.list.innerHTML = html;
  }

  /* ── 복사 ───────────────────────────────────────────────────────────── */
  function legacyCopy(text) {
    try {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.top = '0';
      ta.style.left = '-9999px';
      document.body.appendChild(ta);
      ta.select();
      ta.setSelectionRange(0, ta.value.length);
      var ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch (e) { return false; }
  }

  function copyText(text) {
    return new Promise(function (resolve, reject) {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(resolve, function () {
          if (legacyCopy(text)) resolve(); else reject(new Error('copy failed'));
        });
      } else if (legacyCopy(text)) {
        resolve();
      } else {
        reject(new Error('copy failed'));
      }
    });
  }

  function copyChanges() {
    if (!changes.size) { toast('수정된 항목이 없습니다.'); return; }
    var text = buildChangeText();
    copyText(text).then(function () {
      toast('복사됐습니다! 제티 채팅창에 붙여넣기 하세요');
    }, function () {
      toast('복사에 실패했습니다. 아래 「수정됨」 목록을 열어 확인해 주세요.');
      if (ui.list) { ui.list.hidden = false; renderList(); updateLayout(); }
    });
  }

  /* ── 이메일 전송 (Web3Forms) ────────────────────────────────────────── */
  function sendEmail() {
    if (!changes.size) { toast('수정된 항목이 없습니다.'); return; }
    var text = buildChangeText();
    var btn = ui.email;
    if (btn.disabled) return;
    var oldLabel = btn.textContent;
    btn.disabled = true;
    btn.textContent = '📧 전송 중…';

    fetch(WEB3FORMS_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
      body: JSON.stringify({
        access_key: WEB3FORMS_KEY,
        subject: MAIL_SUBJECT,
        from_name: MAIL_FROM,
        page_url: location.href,
        changed_count: changes.size,
        message: text
      })
    })
      .then(function (r) { return r.json(); })
      .then(function (data) {
        if (!data || !data.success) throw new Error((data && data.message) || 'send failed');
        toast('제티에게 전송했습니다! (mrpark10@gmail.com)');
      })
      .catch(function () {
        copyText(text).then(function () {
          toast('메일 전송에 실패해 수정본을 클립보드에 복사했습니다. 채팅에 붙여넣어 주세요.');
        }, function () {
          toast('메일 전송에 실패했습니다. 잠시 후 다시 시도해 주세요.');
        });
      })
      .then(function () {
        btn.disabled = changes.size === 0;
        btn.textContent = oldLabel;
      });
  }

  /* ── 플로팅 UI 레이아웃 ─────────────────────────────────────────────── */
  function updateLayout() {
    var barH = ui.bottom && !ui.bottom.hidden ? ui.bottom.offsetHeight : 0;
    if (ui.fab) ui.fab.style.bottom = barH ? (barH + 14) + 'px' : '';
    if (ui.list && !ui.list.hidden) ui.list.style.bottom = (barH + 10) + 'px';
    document.documentElement.style.setProperty('--me-bar-h', barH + 'px');
    if (selected && ui.mini && !ui.mini.hidden) positionMini();
  }

  function positionMini() {
    if (!selected || !ui.mini || ui.mini.hidden) return;
    var r = selected.getBoundingClientRect();
    var mw = ui.mini.offsetWidth || 210;
    var mh = ui.mini.offsetHeight || 40;
    var vw = window.innerWidth || document.documentElement.clientWidth;
    var vh = window.innerHeight || document.documentElement.clientHeight;
    if (r.bottom < 0 || r.top > vh) { ui.mini.style.visibility = 'hidden'; return; }
    ui.mini.style.visibility = 'visible';
    var top = r.top - mh - 8;
    if (top < 8) top = r.bottom + 8;
    if (top + mh > vh - 8) top = Math.max(8, r.top - mh - 8);
    var left = Math.min(Math.max(8, r.left), Math.max(8, vw - mw - 8));
    ui.mini.style.top = top + 'px';
    ui.mini.style.left = left + 'px';
  }

  function showMini(el) {
    if (!ui.mini) return;
    ui.mini.hidden = false;
    ui.mini.style.visibility = 'visible';
    positionMini();
  }

  function toast(msg) {
    if (!ui.toast) return;
    ui.toast.textContent = msg;
    ui.toast.hidden = false;
    var barH = ui.bottom && !ui.bottom.hidden ? ui.bottom.offsetHeight : 0;
    ui.toast.style.bottom = (barH + 72) + 'px';
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { ui.toast.hidden = true; }, 2800);
  }

  function refreshChanges() {
    var n = changes.size;
    if (ui.count) {
      ui.count.textContent = n + '건 수정됨';
      ui.count.classList.toggle('me-zero', n === 0);
    }
    if (ui.copy) ui.copy.disabled = n === 0;
    if (ui.email) ui.email.disabled = n === 0;
    if (ui.reset) ui.reset.disabled = (n === 0 && !editing);
    if (ui.bottom) ui.bottom.hidden = !(editing || n > 0);
    if (n === 0 && ui.list) ui.list.hidden = true;
    if (ui.list && !ui.list.hidden) renderList();
    updateLayout();
  }

  /* ── 편집 모드 ON/OFF ───────────────────────────────────────────────── */
  function setEditing(on) {
    editing = !!on;
    document.body.classList.toggle('me-mode-on', editing);
    if (editing) {
      ui.fab.classList.add('me-on');
      ui.fab.textContent = '편집 중 · 완료';
      ui.fab.setAttribute('aria-pressed', 'true');
      refreshChanges();
      toast('편집 모드를 켰습니다. 고칠 글자를 눌러 직접 수정하세요.');
    } else {
      ui.fab.classList.remove('me-on');
      ui.fab.textContent = '✏️ 편집 모드';
      ui.fab.setAttribute('aria-pressed', 'false');
      clearHover();
      touched.forEach(function (el) {
        el.removeAttribute('contenteditable');
        el.classList.remove('me-editing', 'me-hover');
      });
      touched.clear();
      selected = null;
      if (ui.mini) ui.mini.hidden = true;
      refreshChanges();
    }
  }

  /* ── UI 생성 ────────────────────────────────────────────────────────── */
  function injectStyle() {
    var css = ''
      + '#me-root{font-family:inherit;}'
      + '#me-root *{box-sizing:border-box;}'
      + '#me-root button{margin:0;padding:0;font-family:inherit;line-height:1.2;cursor:pointer;border-width:0;border-style:solid;box-shadow:none;text-transform:none;letter-spacing:normal;background-image:none;}'
      + '#me-root .me-fab{position:fixed;right:16px;bottom:16px;z-index:2147483002;display:inline-flex;align-items:center;gap:6px;'
      + 'padding:12px 16px;border-radius:999px;background-color:#0f172a;color:#fff;font-size:14px;font-weight:800;'
      + 'box-shadow:0 8px 24px rgba(15,23,42,.35);border:1px solid rgba(255,255,255,.15);white-space:nowrap;'
      + 'transition:background-color .15s,box-shadow .15s;}'
      + '#me-root .me-fab:hover{background-color:#1e293b;}'
      + '#me-root .me-fab.me-on{background-color:#2563eb;box-shadow:0 8px 24px rgba(37,99,235,.45);}'
      + '#me-root .me-fab.me-on::before{content:"";width:8px;height:8px;border-radius:50%;background:#fff;animation:me-pulse 1.2s infinite;}'
      + '@keyframes me-pulse{0%,100%{opacity:1}50%{opacity:.3}}'
      + '#me-root .me-bottom{position:fixed;left:0;right:0;bottom:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;'
      + 'gap:8px 10px;flex-wrap:wrap;padding:10px 14px;background-color:rgba(15,23,42,.96);color:#fff;'
      + 'box-shadow:0 -8px 24px rgba(15,23,42,.28);}'
      + '#me-root .me-bottom[hidden]{display:none;}'
      + '#me-root .me-count{background-color:rgba(255,255,255,.12);color:#fff;border:1px solid rgba(255,255,255,.22);border-radius:999px;'
      + 'padding:7px 12px;font-size:12px;font-weight:800;white-space:nowrap;}'
      + '#me-root .me-count.me-zero{opacity:.65;}'
      + '#me-root .me-actions{display:flex;align-items:center;justify-content:center;gap:8px;flex-wrap:wrap;}'
      + '#me-root .me-btn{border-radius:10px;padding:9px 12px;font-size:12px;font-weight:800;white-space:nowrap;'
      + 'background-color:rgba(255,255,255,.1);color:#fff;border:1px solid rgba(255,255,255,.22);}'
      + '#me-root .me-btn:hover{background-color:rgba(255,255,255,.2);}'
      + '#me-root .me-btn.me-primary{background-color:#2563eb;border-color:#3b82f6;}'
      + '#me-root .me-btn.me-primary:hover{background-color:#1d4ed8;}'
      + '#me-root .me-btn:disabled{opacity:.45;cursor:default;}'
      + '#me-root .me-mini{position:fixed;z-index:2147483005;display:flex;align-items:center;gap:4px;padding:5px;background-color:#0f172a;'
      + 'border-radius:12px;box-shadow:0 8px 22px rgba(15,23,42,.35);border:1px solid rgba(255,255,255,.15);}'
      + '#me-root .me-mini[hidden]{display:none;}'
      + '#me-root .me-mini button{padding:7px 10px;border-radius:8px;font-size:12px;font-weight:800;color:#fff;background-color:transparent;}'
      + '#me-root .me-mini button:hover{background-color:rgba(255,255,255,.16);}'
      + '#me-root .me-mini button[data-act="plus"],#me-root .me-mini button[data-act="minus"]{background-color:rgba(37,99,235,.9);}'
      + '#me-root .me-mini button[data-act="plus"]:hover,#me-root .me-mini button[data-act="minus"]:hover{background-color:#2563eb;}'
      + '#me-root .me-mini button[data-act="line-plus"],#me-root .me-mini button[data-act="line-minus"]{background-color:rgba(79,70,229,.9);}'
      + '#me-root .me-mini button[data-act="line-plus"]:hover,#me-root .me-mini button[data-act="line-minus"]:hover{background-color:#4f46e5;}'
      + '#me-root .me-mini button[data-act="hide"]{background-color:rgba(225,29,72,.85);}'
      + '#me-root .me-mini button[data-act="hide"]:hover{background-color:#e11d48;}'
      + '#me-root .me-list{position:fixed;left:12px;right:12px;bottom:76px;z-index:2147483001;max-width:760px;margin:0 auto;'
      + 'max-height:44vh;overflow:auto;background-color:#fff;color:#0f172a;border-radius:14px;'
      + 'box-shadow:0 14px 40px rgba(15,23,42,.35);border:1px solid #e2e8f0;padding:8px;font-size:12px;}'
      + '#me-root .me-list[hidden]{display:none;}'
      + '#me-root .me-list-row{display:flex;gap:8px;align-items:flex-start;padding:8px;border-bottom:1px solid #f1f5f9;}'
      + '#me-root .me-list-row:last-child{border-bottom:0;}'
      + '#me-root .me-list-idx{font-weight:900;color:#2563eb;flex:0 0 auto;}'
      + '#me-root .me-list-text{flex:1;min-width:0;word-break:break-word;line-height:1.45;}'
      + '#me-root .me-list-restore{flex:0 0 auto;padding:5px 9px;border-radius:8px;background-color:#f1f5f9;color:#0f172a;font-size:11px;font-weight:800;border:1px solid #e2e8f0;}'
      + '#me-root .me-list-restore:hover{background-color:#e2e8f0;}'
      + '#me-root .me-toast{position:fixed;left:50%;bottom:110px;transform:translateX(-50%);z-index:2147483006;background-color:#111827;color:#fff;'
      + 'padding:10px 16px;border-radius:999px;font-size:12px;font-weight:700;box-shadow:0 8px 24px rgba(0,0,0,.35);'
      + 'max-width:calc(100vw - 24px);text-align:center;line-height:1.4;}'
      + '#me-root .me-toast[hidden]{display:none;}'
      + '.me-editing{outline:2px dashed #2563eb !important;outline-offset:3px !important;border-radius:4px;cursor:text !important;}'
      + '.me-hover{outline:1px dashed rgba(37,99,235,.55) !important;outline-offset:2px !important;cursor:text !important;}'
      + 'body.me-mode-on [contenteditable="true"]{cursor:text;}'
      + 'body.me-mode-on a[href],body.me-mode-on button{cursor:text;}';

    var style = document.createElement('style');
    style.id = 'me-style';
    style.textContent = css;
    document.head.appendChild(style);
  }

  function buildUI() {
    var root = document.createElement('div');
    root.id = 'me-root';

    root.innerHTML = ''
      + '<button type="button" class="me-fab" aria-pressed="false" title="스테이징 화면 직접 편집 모드">✏️ 편집 모드</button>'
      + '<div class="me-mini" hidden role="toolbar" aria-label="선택한 요소 편집 도구">'
      + '  <button type="button" data-act="plus" title="폰트 크게">A+</button>'
      + '  <button type="button" data-act="minus" title="폰트 작게">A-</button>'
      + '  <button type="button" data-act="line-plus" title="줄간격 넓게" aria-label="줄간격 넓게">줄+</button>'
      + '  <button type="button" data-act="line-minus" title="줄간격 좁게" aria-label="줄간격 좁게">줄-</button>'
      + '  <button type="button" data-act="hide" title="이 요소/섹션 숨기기">숨김</button>'
      + '  <button type="button" data-act="restore" title="원래대로 복원">복원</button>'
      + '</div>'
      + '<div class="me-list" hidden aria-label="수정된 항목 목록"></div>'
      + '<div class="me-bottom" hidden role="region" aria-label="편집 변경 내역 전달 바">'
      + '  <button type="button" class="me-count me-zero" aria-expanded="false" title="수정된 항목 목록 보기">0건 수정됨</button>'
      + '  <div class="me-actions">'
      + '    <button type="button" class="me-btn me-primary" data-act="copy">📋 수정본 복사 (채팅 붙여넣기용)</button>'
      + '    <button type="button" class="me-btn" data-act="email">📧 제티(이메일)로 바로 보내기</button>'
      + '    <button type="button" class="me-btn" data-act="reset">↺ 전체 초기화</button>'
      + '  </div>'
      + '</div>'
      + '<div class="me-toast" hidden role="status" aria-live="polite"></div>';

    document.body.appendChild(root);

    ui.root = root;
    ui.fab = root.querySelector('.me-fab');
    ui.mini = root.querySelector('.me-mini');
    ui.list = root.querySelector('.me-list');
    ui.bottom = root.querySelector('.me-bottom');
    ui.count = root.querySelector('.me-count');
    ui.copy = root.querySelector('[data-act="copy"]');
    ui.email = root.querySelector('[data-act="email"]');
    ui.reset = root.querySelector('[data-act="reset"]');
    ui.toast = root.querySelector('.me-toast');

    /* FAB 토글 */
    ui.fab.addEventListener('click', function () { setEditing(!editing); });

    /* 미니 바 */
    ui.mini.addEventListener('mousedown', function (e) { e.preventDefault(); });
    ui.mini.addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('button') : null;
      if (!b) return;
      var act = b.getAttribute('data-act');
      if (act === 'plus') applyFont(2);
      else if (act === 'minus') applyFont(-2);
      else if (act === 'line-plus') applyLine(LINE_STEP);
      else if (act === 'line-minus') applyLine(-LINE_STEP);
      else if (act === 'hide') hideSelected();
      else if (act === 'restore') restoreSelected();
    });

    /* 하단 바 */
    ui.copy.addEventListener('click', copyChanges);
    ui.email.addEventListener('click', sendEmail);
    ui.reset.addEventListener('click', resetAll);
    ui.count.addEventListener('click', function () {
      if (!changes.size) { toast('아직 수정된 항목이 없습니다.'); return; }
      ui.list.hidden = !ui.list.hidden;
      ui.count.setAttribute('aria-expanded', String(!ui.list.hidden));
      if (!ui.list.hidden) renderList();
      updateLayout();
    });

    /* 목록의 개별 복원 */
    ui.list.addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('[data-me-restore]') : null;
      if (!b) return;
      var i = parseInt(b.getAttribute('data-me-restore'), 10);
      if (isNaN(i)) return;
      restoreByEl(currentListEls[i]);
    });
  }

  /* ── 문서 이벤트 ────────────────────────────────────────────────────── */
  function bindDocumentEvents() {
    /* 편집 모드에서 텍스트 클릭 → 바로 contentEditable */
    document.addEventListener('click', function (e) {
      if (!editing) return;
      if (isOurUI(e.target)) return;

      var target = resolveTarget(e.target);
      if (target) {
        e.preventDefault();
        e.stopPropagation();
        if (e.stopImmediatePropagation) e.stopImmediatePropagation();
        selectElement(target, e);
        return;
      }

      /* 글자 없는 링크·버튼(로고 이미지 등)은 편집 중 실수로 이동하지 않게 차단 */
      var link = e.target.closest ? e.target.closest('a[href], button') : null;
      if (link && !isOurUI(link)) {
        e.preventDefault();
        e.stopPropagation();
        if (e.stopImmediatePropagation) e.stopImmediatePropagation();
      }
      clearSelection();
    }, true);

    /* 호버 시 점선 미리보기 */
    document.addEventListener('mouseover', function (e) {
      if (!editing) return;
      if (isOurUI(e.target)) { clearHover(); return; }
      var t = resolveTarget(e.target);
      if (t === hoverEl) return;
      clearHover();
      if (t) { hoverEl = t; t.classList.add('me-hover'); }
    }, true);

    /* 직접 입력 수집 */
    document.addEventListener('input', function (e) {
      if (!editing) return;
      var el = e.target;
      if (el && el.isContentEditable && !isOurUI(el)) handleEdit(el);
    }, true);

    /* Enter: 줄바꿈·폼 제출 방지 / Escape: 선택 해제 / 붙여넣기: 서식 없는 텍스트만 */
    document.addEventListener('keydown', function (e) {
      if (!editing) return;
      var el = e.target;
      if (!el || !el.isContentEditable || isOurUI(el)) return;
      if (e.key === 'Enter') {
        e.preventDefault();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        clearSelection();
        try { el.blur(); } catch (err) {}
      }
    }, true);

    document.addEventListener('paste', function (e) {
      if (!editing) return;
      var el = e.target;
      if (!el || !el.isContentEditable || isOurUI(el)) return;
      e.preventDefault();
      var text = '';
      try { text = (e.clipboardData || window.clipboardData).getData('text/plain') || ''; } catch (err) {}
      text = text.replace(/\r\n/g, '\n').replace(/\n+/g, ' ');
      try { document.execCommand('insertText', false, text); } catch (err) {}
    }, true);

    /* 스크롤·크기 변경 시 플로팅 바 위치 갱신 */
    window.addEventListener('scroll', function () {
      if (ui.mini && !ui.mini.hidden) positionMini();
    }, true);
    window.addEventListener('resize', function () { updateLayout(); });
  }

  /* ── 시작 ───────────────────────────────────────────────────────────── */
  function boot() {
    if (document.getElementById('me-root')) return;
    injectStyle();
    buildUI();
    bindDocumentEvents();
    window.addEventListener('load', updateLayout);
  }

  /* 테스트·검증용 읽기 핸들 (스테이징 전용 스크립트 안에서만 존재) */
  window.__modooEditMode = {
    isAllowedLocation: isAllowedLocation,
    isEditing: function () { return editing; },
    getCount: function () { return changes.size; },
    getText: function () { return buildChangeText(); },
    getLineRatio: function (el) { return el ? currentLineRatio(el) : null; },
    version: '2026-12-17c'
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
