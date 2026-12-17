(function () {
  'use strict';

  if (window.location.search.indexOf('tm_safe=1') !== -1 || localStorage.getItem('tm_ext_disable') === '1') {
    return;
  }

  var PATCH_LEDGER_KEY = 'tm_branch_patched_spans_v1';
  var UPDATED_LEDGER_KEY = 'tm_branch_updated_patches_v1';
  var ORIGIN_SESSION_KEY = 'tm_branch_active_origin_v1';
  var BRANCH_APPEND_MODE_KEY = 'tm_branch_append_mode_v1';
  var STYLE_ID = 'tm-ext-branchpatcher-style';
  var TOAST_ID = 'tm-ext-branchpatcher-toast';

  function loadJSON(key, fallback, useSession) {
    try {
      var store = useSession ? window.sessionStorage : window.localStorage;
      var raw = store.getItem(key);
      if (!raw) return fallback;
      var parsed = JSON.parse(raw);
      return parsed !== null && parsed !== undefined ? parsed : fallback;
    } catch (e) {
      return fallback;
    }
  }

  function saveJSON(key, val, useSession) {
    try {
      var store = useSession ? window.sessionStorage : window.localStorage;
      store.setItem(key, JSON.stringify(val));
    } catch (e) {}
  }

  var patchedLedger = loadJSON(PATCH_LEDGER_KEY, [], false);
  var updatedLedger = loadJSON(UPDATED_LEDGER_KEY, [], false);
  var activeOriginMeta = loadJSON(ORIGIN_SESSION_KEY, null, true);
  var branchAppendMode = loadJSON(BRANCH_APPEND_MODE_KEY, false, true);
  var isMacroRunning = false;
  var isApplyingIndicators = false;
  var observerTimer = null;
  var pageRefreshTimer = null;
  var aiBlocksCache = { list: null, expiresAt: 0 };
  var italicDoneSet = new WeakSet();

  function setBranchAppendMode(enabled) {
    branchAppendMode = !!enabled;
    saveJSON(BRANCH_APPEND_MODE_KEY, branchAppendMode, true);
    return branchAppendMode;
  }

  function isBranchAppendMode() {
    return !!branchAppendMode;
  }

  function getActiveChatKey() {
    var h = (window.location.hash || '').replace(/^#/, '');
    var p = window.location.pathname || '';
    return (h || p || 'default-chat').slice(0, 120) || 'default-chat';
  }

  var css = [
    '.tm-bp-btn { display: inline-flex; align-items: center; gap: 4px; padding: 4px 8px; border-radius: 6px; border: 1px solid rgba(255,255,255,0.16); background: #27272a; color: #f4f4f5; font-size: 11px; font-weight: 600; cursor: pointer; white-space: nowrap; transition: background-color 0.14s, border-color 0.14s; }',
    '.tm-bp-btn:hover { background: #3f3f46; }',
    '.tm-bp-btn:disabled { opacity: 0.6; cursor: wait; }',
    '.tm-bp-btn.amber { border-color: rgba(251, 191, 36, 0.48); color: #fcd34d; background: rgba(245, 158, 11, 0.12); }',
    '.tm-bp-btn.amber:hover { background: rgba(245, 158, 11, 0.22); }',
    '.tm-bp-btn.scan { border-color: rgba(56, 189, 248, 0.48); color: #7dd3fc; background: rgba(14, 165, 233, 0.12); }',
    '.tm-bp-btn.scan:hover { background: rgba(14, 165, 233, 0.22); }',
    '.tm-bp-btn.clear { border-color: rgba(248, 113, 113, 0.48); color: #fca5a5; background: rgba(239, 68, 68, 0.12); }',
    '.tm-bp-btn.clear:hover { background: rgba(239, 68, 68, 0.22); }',
    '.tm-bp-turn-bar { display: inline-flex; align-items: center; gap: 6px; margin-top: 8px; flex-wrap: wrap; }',
    '.tm-bp-patched-block { border-left: 3px solid #34d399 !important; background: rgba(52, 211, 153, 0.06) !important; padding-left: 10px !important; border-radius: 4px; position: relative; }',
    '.tm-bp-patched-italic { font-style: italic; }',
    '.tm-bp-patched-pill { display: inline-flex; align-items: center; gap: 4px; padding: 2px 7px; border-radius: 5px; background: rgba(16, 185, 129, 0.16); border: 1px solid rgba(52, 211, 153, 0.45); color: #6ee7b7; font-size: 10.5px; font-weight: 700; cursor: pointer; user-select: none; }',
    '.tm-bp-patched-pill:hover { background: rgba(16, 185, 129, 0.28); }',
    '.tm-bp-patched-pill.updated { background: rgba(59, 130, 246, 0.16); border-color: rgba(96, 165, 250, 0.45); color: #93c5fd; }',
    '.tm-bp-patched-pill.orphaned { background: rgba(245, 158, 11, 0.15); border-color: rgba(251, 191, 36, 0.45); color: #fcd34d; }',
    '.tm-bp-original-text { display: none; font-weight: 700 !important; font-style: italic !important; color: #fcd34d; margin-top: 6px; }',
    '.tm-bp-original-text.visible { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 8px; width: 100%; }',
    '.tm-bp-original-copy { flex: 1 1 260px; min-width: 0; }',
    '.tm-bp-preview-actions { display: inline-flex; align-items: center; gap: 5px; margin-left: auto; flex-shrink: 0; font-style: normal !important; font-weight: 600 !important; flex-wrap: wrap; }',
    '.tm-bp-mini-action { display: inline-flex; align-items: center; padding: 1px 7px; border-radius: 5px; border: 1px solid rgba(255,255,255,0.2); background: #27272a; color: #f4f4f5; font-size: 10.5px; font-weight: 600; cursor: pointer; font-style: normal !important; white-space: nowrap; }',
    '.tm-bp-mini-action:hover { background: #3f3f46; }',
    '.tm-bp-mini-action.opt.active { border-color: rgba(56, 189, 248, 0.65); background: rgba(14, 165, 233, 0.22); color: #7dd3fc; }',
    '.tm-bp-mini-action.reset { border-color: rgba(248, 113, 113, 0.45); color: #fca5a5; }',
    '.tm-bp-mini-action.update { border-color: rgba(52, 211, 153, 0.45); color: #6ee7b7; }',
    '.tm-bp-diff-para { margin: 0 0 1em 0; line-height: inherit; }',
    '.tm-bp-diff-para:last-child { margin-bottom: 0; }',
    '.tm-bp-diff-italic { font-style: italic; }',
    '.tm-bp-diff-drawer { display: none !important; }',
    'body.tm-bp-editing .tm-bp-patched-pill, body.tm-bp-editing .tm-bp-original-text, body.tm-bp-editing .tm-bp-turn-bar { display: none !important; }',
    'body.tm-bp-editing .tm-bp-patched-block { border-left: none !important; background: transparent !important; padding-left: 0 !important; }',
    '#' + TOAST_ID + ' { position: fixed; bottom: 74px; left: 50%; transform: translateX(-50%); z-index: 10000; display: none; align-items: center; gap: 8px; padding: 7px 14px; border-radius: 8px; background: #18181b; border: 1px solid rgba(52, 211, 153, 0.55); color: #6ee7b7; font-size: 12px; font-weight: 600; box-shadow: 0 8px 24px rgba(0,0,0,0.7); pointer-events: none; }'
  ].join('\n');

  function ensureStyle() {
    if (!document.head || document.getElementById(STYLE_ID)) return;
    var s = document.createElement('style');
    s.id = STYLE_ID;
    s.textContent = css;
    document.head.appendChild(s);
  }

  function syncEditorBodyFlag() {
    if (!document.body) return;
    var inputs = Array.from(document.querySelectorAll('textarea:not([tabindex="-1"]), [contenteditable="true"]'));
    var editingTurn = inputs.some(function (node) {
      if (node.closest('#tm-ext-stylelinter-popover, #tm-ext-stylelinter-drawer, [data-element-id="chat-space-end-part"]')) return false;
      var r = node.getBoundingClientRect();
      return r.width > 80 && r.height > 24 && !!node.closest('[data-element-id="response-block"], [data-element-id="ai-response"], [data-element-id="user-message"], [data-message-role="assistant"], [data-message-role="user"], [role="dialog"]');
    });
    if (document.body.classList.contains('tm-bp-editing') !== editingTurn) {
      document.body.classList.toggle('tm-bp-editing', editingTurn);
    }
  }

  function collapseRepeatedPhrases(str) {
    var s = String(str || '');
    if (s.length < 24) return s;
    return s.replace(/(.{12,180}?)\s+\1/g, '$1');
  }

  function stripTurnHeaderNoise(text) {
    var cleaned = String(text || '')
      .replace(/Reply\s*#\d+\s*/gi, '')
      .replace(/SetReply\s*#\d+\s*/gi, '')
      .replace(/(?:▸\s*Unfold|▾\s*Fold|Fold)\s*\d{1,2}:\d{2}/gi, '')
      .replace(/\b\d{1,2}:\d{2}(?=[A-Z\u201c"])/g, '')
      .trim();
    return collapseRepeatedPhrases(cleaned);
  }

  function normalizeForMatch(str) {
    return collapseRepeatedPhrases(String(str || ''))
      .replace(/[\u2018\u2019]/g, "'")
      .replace(/[\u201C\u201D]/g, '"')
      .replace(/\.{2,}/g, '.')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();
  }

  /* Reads clean text without including injected pills, previews, or action bars (prevents nesting dolls) */
  function getCleanBlockText(el) {
    if (!el) return '';
    if (window.TMCore && typeof window.TMCore.getCleanText === 'function') {
      return stripTurnHeaderNoise(window.TMCore.getCleanText(el));
    }
    if (!el.querySelector('.tm-bp-patched-pill, .tm-bp-original-text, .tm-bp-turn-bar, .tm-bp-preview-actions, .tm-pml-v7-row, .tm-tf-header-strip, [data-tm-ui="1"]')) {
      return stripTurnHeaderNoise(el.textContent || '');
    }
    var clone = el.cloneNode(true);
    clone.querySelectorAll('[data-tm-ui="1"], .tm-pml-v7-row, .tm-bp-patched-pill, .tm-bp-original-text, .tm-bp-turn-bar, .tm-bp-preview-actions, .tm-bp-diff-drawer, .tm-tf-header-strip').forEach(function (n) {
      n.remove();
    });
    return stripTurnHeaderNoise(clone.textContent || '');
  }

  function getChatRoot() {
    return document.querySelector('[data-element-id="chat-space-wrapper"]') || document.querySelector('main') || document.body;
  }

  function filterOutermost(nodes) {
    return nodes.filter(function (el) {
      return !nodes.some(function (other) { return other !== el && other.contains(el); });
    });
  }

  function getAssistantMessageBlocks(forceRefresh) {
    var now = Date.now();
    if (!forceRefresh && aiBlocksCache.list && now < aiBlocksCache.expiresAt) {
      return aiBlocksCache.list;
    }
    var root = getChatRoot();
    var primary = Array.from(root.querySelectorAll('[data-element-id="ai-response"], [data-element-id="response-block"], [data-message-role="assistant"]')).filter(function (el) {
      return !el.closest('[data-element-id="user-message"], [data-message-role="user"], #tm-ext-stylelinter-popover, #tm-ext-stylelinter-drawer');
    });
    var result = primary.length > 0
      ? filterOutermost(primary)
      : filterOutermost(Array.from(root.querySelectorAll('.prose, .markdown-body')).filter(function (el) {
          return !el.closest('[data-element-id="user-message"], [data-message-role="user"], #tm-ext-stylelinter-popover, #tm-ext-stylelinter-drawer');
        }));
    aiBlocksCache = { list: result, expiresAt: now + 120 };
    return result;
  }

  function invalidateBlocksCache() {
    aiBlocksCache.expiresAt = 0;
  }

  function findAssistantTurnIndexForNode(node) {
    if (!node) return -1;
    var el = node.nodeType === 1 ? node : node.parentElement;
    if (!el) return -1;
    var aiBlocks = getAssistantMessageBlocks();
    for (var i = 0; i < aiBlocks.length; i++) {
      if (aiBlocks[i].contains(el)) return i;
    }
    return -1;
  }

  function getSingleTurnRowWrapper(innerBlockEl) {
    if (!innerBlockEl) return null;
    var root = getChatRoot();
    var best = innerBlockEl;
    var cur = innerBlockEl.parentElement;
    for (var up = 0; up < 7 && cur && cur !== root && cur !== document.body; up++) {
      var aiCount = cur.querySelectorAll('[data-element-id="ai-response"], [data-element-id="response-block"], [data-message-role="assistant"]').length;
      var userCount = cur.querySelectorAll('[data-element-id="user-message"], [data-message-role="user"]').length;
      if (aiCount > 1 || userCount > 1) break;
      if (aiCount >= 1 && userCount >= 1) break;
      best = cur;
      cur = cur.parentElement;
    }
    return best;
  }

  function getPrecedingPromptTextForBlock(respEl) {
    var row = getSingleTurnRowWrapper(respEl);
    var prev = row && row.previousElementSibling ? row.previousElementSibling : null;
    if (!prev) return '';
    return (window.TMCore && typeof window.TMCore.getCleanText === 'function')
      ? window.TMCore.getCleanText(prev)
      : (prev.textContent || '').trim();
  }

  function extractOriginalQuoteFromPatchPrompt(promptText) {
    var p = String(promptText || '');
    if (!p) return '';
    var hl = p.match(/Highlighted target:\s*["\u201c]([^"\u201d\n]+)["\u201d]/i);
    if (hl && hl[1] && hl[1].trim().length >= 6) return stripTurnHeaderNoise(hl[1]);
    var around = p.match(/Regarding the passage around\s*["\u201c]([^"\u201d\n]+)["\u201d]/i);
    if (around && around[1] && around[1].trim().length >= 6) return stripTurnHeaderNoise(around[1]);
    var bq = p.match(/>\s*["\u201c]([^"\u201d\n]+)["\u201d]/);
    if (bq && bq[1] && bq[1].trim().length >= 6) return stripTurnHeaderNoise(bq[1]);
    return '';
  }

  function extractTargetOriginalQuotesFromPrompt(promptText) {
    var map = {};
    var rx = /Target\s*#(\d+)[^\n]*\n[\s\S]*?>\s*"([\s\S]*?)"/gi;
    var m;
    while ((m = rx.exec(promptText || '')) !== null) {
      map[parseInt(m[1], 10)] = stripTurnHeaderNoise(m[2]);
    }
    return map;
  }

  function isPatchAnswerBlock(respEl) {
    if (!respEl) return false;
    var prevText = getPrecedingPromptTextForBlock(respEl);
    if (window.TMCore && typeof window.TMCore.isPatchPromptText === 'function') {
      if (window.TMCore.isPatchPromptText(prevText)) return true;
    } else if (/^(?:Surgical Line-Patch Request|Fuzzy Context Revision|Revise ONLY|Patch this passage|Strict Rewrite \/ Cut:|Regarding the passage around)/i.test(prevText)) {
      return true;
    }
    var ownText = stripTurnHeaderNoise(getCleanBlockText(respEl));
    return /(?:^|\n)\s*(?:Target\s*#\d+|Option\s*(?:#?\d+|[A-Z]))\s*:/i.test(ownText);
  }

  function stripHighlightFromPatchAnswerBlock(block) {
    if (!block) return;
    block.querySelectorAll('.tm-bp-patched-block').forEach(function (el) {
      el.classList.remove('tm-bp-patched-block');
    });
    block.querySelectorAll('em.tm-bp-patched-italic').forEach(function (em) {
      em.replaceWith(document.createTextNode(em.textContent || ''));
    });
  }

  function readFastBlockText(respEl) {
    if (!respEl) return '';
    var proseNodes = respEl.querySelectorAll('.prose, .markdown-body');
    var targetScope = proseNodes.length ? proseNodes[proseNodes.length - 1] : respEl;
    return getCleanBlockText(targetScope);
  }

  function extractRawAnswerText(respEl) {
    if (!respEl) return '';
    var proseNodes = respEl.querySelectorAll('.prose, .markdown-body');
    var targetScope = proseNodes.length ? proseNodes[proseNodes.length - 1] : respEl;
    return getCleanBlockText(targetScope);
  }

  function buildDifferentialParagraphs(targetText, referenceText) {
    var container = document.createElement('span');
    var cleanTarget = stripTurnHeaderNoise(targetText || '');
    if (!cleanTarget) return container;

    var paragraphs = cleanTarget.split(/\n{2,}/);
    var refParas = stripTurnHeaderNoise(referenceText || '').split(/\n{2,}/);
    var refNormSet = refParas.map(function (p) { return normalizeForMatch(p); });

    paragraphs.forEach(function (para, idx) {
      var pEl = document.createElement('p');
      pEl.className = 'tm-bp-diff-para';

      var exactSamePara = refNormSet.indexOf(normalizeForMatch(para)) !== -1;

      if (exactSamePara || !referenceText) {
        pEl.textContent = para;
      } else {
        var bestRef = refParas[idx] || (refParas.length === 1 ? refParas[0] : '');
        if (!bestRef) {
          var emWhole = document.createElement('em');
          emWhole.className = 'tm-bp-diff-italic';
          emWhole.textContent = para;
          pEl.appendChild(emWhole);
        } else {
          var prefixLen = 0;
          var minLen = Math.min(para.length, bestRef.length);
          while (prefixLen < minLen && para[prefixLen] === bestRef[prefixLen]) prefixLen++;
          while (prefixLen > 0 && para[prefixLen - 1] !== ' ' && para[prefixLen - 1] !== '\n') prefixLen--;

          var suffixLen = 0;
          while (
            suffixLen < (para.length - prefixLen) &&
            suffixLen < (bestRef.length - prefixLen) &&
            para[para.length - 1 - suffixLen] === bestRef[bestRef.length - 1 - suffixLen]
          ) suffixLen++;
          while (suffixLen > 0 && para[para.length - suffixLen] !== ' ' && para[para.length - suffixLen] !== '\n') suffixLen--;

          var head = para.slice(0, prefixLen);
          var changed = para.slice(prefixLen, para.length - suffixLen);
          var tail = suffixLen > 0 ? para.slice(para.length - suffixLen) : '';

          if (head) pEl.appendChild(document.createTextNode(head));
          if (changed) {
            var emDiff = document.createElement('em');
            emDiff.className = 'tm-bp-diff-italic';
            emDiff.textContent = changed;
            pEl.appendChild(emDiff);
          }
          if (tail) pEl.appendChild(document.createTextNode(tail));
        }
      }

      container.appendChild(pEl);
    });

    return container;
  }

  function italicizePatchedPassageInElement(el, rec) {
    if (!el || italicDoneSet.has(el) || el.querySelector('em.tm-bp-patched-italic')) return;
    italicDoneSet.add(el);
    var origText = stripTurnHeaderNoise(rec.originalQuote || '');
    var patchedText = stripTurnHeaderNoise(rec.patchedSnippet || '');
    if (!origText && !patchedText) return;

    var walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, {
      acceptNode: function (n) {
        if (!n.nodeValue || !n.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
        if (n.parentElement && n.parentElement.closest('.tm-bp-patched-pill, .tm-bp-original-text, .tm-bp-turn-bar, em.tm-bp-patched-italic')) {
          return NodeFilter.FILTER_REJECT;
        }
        return NodeFilter.FILTER_ACCEPT;
      }
    });

    var textNodes = [];
    var cur;
    while ((cur = walker.nextNode())) textNodes.push(cur);

    var needles = [];
    if (patchedText) {
      needles.push(patchedText);
      var pFirstSentence = patchedText.split(/[.!?](?:\s|$)/)[0].trim();
      if (pFirstSentence.length >= 12) needles.push(pFirstSentence);
    }
    if (origText) {
      var oFirstSentence = origText.split(/[.!?](?:\s|$)/)[0].trim();
      if (oFirstSentence.length >= 12) needles.push(oFirstSentence);
    }

    for (var nIdx = 0; nIdx < textNodes.length; nIdx++) {
      var tn = textNodes[nIdx];
      var val = tn.nodeValue || '';
      var lowerVal = val.toLowerCase();

      for (var k = 0; k < needles.length; k++) {
        var needle = needles[k];
        var pos = lowerVal.indexOf(needle.toLowerCase());
        if (pos !== -1) {
          var before = val.slice(0, pos);
          var match = val.slice(pos, pos + needle.length);
          var after = val.slice(pos + needle.length);
          var frag = document.createDocumentFragment();
          if (before) frag.appendChild(document.createTextNode(before));
          var em = document.createElement('em');
          em.className = 'tm-bp-patched-italic';
          em.textContent = match;
          frag.appendChild(em);
          if (after) frag.appendChild(document.createTextNode(after));
          tn.parentNode.replaceChild(frag, tn);
          return;
        }
      }
    }
  }

  function showToast(msg, durationMs) {
    if (!document.body) return;
    var t = document.getElementById(TOAST_ID);
    if (!t) {
      t = document.createElement('div');
      t.id = TOAST_ID;
      document.body.appendChild(t);
    }
    t.textContent = msg;
    t.style.display = 'inline-flex';
    clearTimeout(t._timer);
    t._timer = setTimeout(function () { t.style.display = 'none'; }, durationMs || 2800);
  }

  function findActiveEditSurfaceWithAnchor(searchAnchorLower) {
    var candidates = Array.from(document.querySelectorAll('textarea, [contenteditable="true"]'));
    for (var i = 0; i < candidates.length; i++) {
      var node = candidates[i];
      if (node.closest('#tm-ext-stylelinter-popover, #tm-ext-stylelinter-drawer')) continue;
      var raw = node.tagName === 'TEXTAREA' ? (node.value || '') : (node.innerText || node.textContent || '');
      if (searchAnchorLower && normalizeForMatch(raw).indexOf(normalizeForMatch(searchAnchorLower)) !== -1) {
        return node;
      }
    }
    return null;
  }

  function findRawTextareaWithAnchor(searchAnchorLower) {
    var textareas = Array.from(document.querySelectorAll('textarea'));
    for (var i = 0; i < textareas.length; i++) {
      var ta = textareas[i];
      if (ta.closest('#tm-ext-stylelinter-popover, #tm-ext-stylelinter-drawer')) continue;
      if (searchAnchorLower && normalizeForMatch(ta.value || '').indexOf(normalizeForMatch(searchAnchorLower)) !== -1) {
        return ta;
      }
    }
    return null;
  }

  function triggerReactHoverOnChain(startEl, stopEl) {
    var chain = [];
    var cur = startEl;
    while (cur && cur !== document.body) {
      chain.push(cur);
      if (cur === stopEl) break;
      cur = cur.parentElement;
    }

    chain.forEach(function (node) {
      var rect = node.getBoundingClientRect();
      var cx = Math.round(rect.left + Math.max(20, rect.width - 60));
      var cy = Math.round(rect.top + Math.max(10, rect.height - 20));
      var evtOpts = { bubbles: true, cancelable: true, view: window, clientX: cx, clientY: cy };

      try {
        node.dispatchEvent(new PointerEvent('pointerover', evtOpts));
        node.dispatchEvent(new PointerEvent('pointerenter', Object.assign({}, evtOpts, { bubbles: false })));
        node.dispatchEvent(new PointerEvent('pointermove', evtOpts));
      } catch (e1) {}

      node.dispatchEvent(new MouseEvent('mouseover', evtOpts));
      node.dispatchEvent(new MouseEvent('mouseenter', Object.assign({}, evtOpts, { bubbles: false })));
      node.dispatchEvent(new MouseEvent('mousemove', evtOpts));

      var keys = Object.keys(node);
      for (var k = 0; k < keys.length; k++) {
        if (keys[k].indexOf('__reactProps$') === 0) {
          var props = node[keys[k]];
          if (props) {
            if (typeof props.onMouseEnter === 'function') {
              try { props.onMouseEnter({ target: node, currentTarget: node, bubbles: true }); } catch (e2) {}
            }
            if (typeof props.onPointerEnter === 'function') {
              try { props.onPointerEnter({ target: node, currentTarget: node, bubbles: true }); } catch (e3) {}
            }
          }
        }
      }
    });
  }

  function isEditIconButton(btn) {
    if (!btn || btn.classList.contains('tm-bp-btn')) return false;
    var attrs = [
      btn.getAttribute('aria-label') || '',
      btn.getAttribute('title') || '',
      btn.getAttribute('data-tooltip') || '',
      btn.getAttribute('data-element-id') || '',
      btn.innerText || ''
    ].join(' ').toLowerCase();

    if (attrs.indexOf('raw') !== -1 || attrs.indexOf('editor') !== -1) return false;
    if (/\bedit\b/.test(attrs)) return true;

    var svg = btn.querySelector('svg');
    if (svg) {
      var html = svg.innerHTML || '';
      if (html.indexOf('M17 3a2.85') !== -1 || html.indexOf('M11 4H4a2') !== -1 || html.indexOf('M12 20h9') !== -1 || html.indexOf('16.862') !== -1 || html.indexOf('m18 5-3-3') !== -1) {
        return true;
      }
    }
    return false;
  }

  function findActionToolbarEditButton(turnWrapper, isUserTurn) {
    if (!turnWrapper) return null;

    var allBtns = Array.from(turnWrapper.querySelectorAll('button')).filter(function (b) {
      return !b.classList.contains('tm-bp-btn') && !b.closest('#tm-ext-stylelinter-popover, #tm-ext-stylelinter-drawer');
    });

    for (var i = 0; i < allBtns.length; i++) {
      if (isEditIconButton(allBtns[i])) return allBtns[i];
    }

    var checkedContainers = [];
    for (var j = 0; j < allBtns.length; j++) {
      var parent = allBtns[j].parentElement;
      if (!parent || checkedContainers.indexOf(parent) !== -1) continue;
      checkedContainers.push(parent);

      var siblingBtns = Array.from(parent.querySelectorAll(':scope > button')).filter(function (sb) {
        return !sb.classList.contains('tm-bp-btn') && !!sb.querySelector('svg');
      });
      var parentText = (parent.innerText || '').trim();
      var hasTimestamp = /\b\d{1,2}:\d{2}\b/.test(parentText);

      if (siblingBtns.length === 4) {
        return siblingBtns[1];
      }
      if (siblingBtns.length === 3 && (hasTimestamp || isUserTurn)) {
        return siblingBtns[0];
      }
    }

    return null;
  }

  function revealAndFindEditButtonAsync(innerBlockEl, isUserTurn, callback) {
    var turnRow = getSingleTurnRowWrapper(innerBlockEl);
    if (!turnRow) { callback(null); return; }

    try {
      turnRow.scrollIntoView({ behavior: 'instant', block: 'end' });
    } catch (e) {
      turnRow.scrollIntoView(false);
    }

    var attempt = 0;
    function pollForHoverToolbar() {
      attempt++;
      triggerReactHoverOnChain(innerBlockEl, turnRow);
      var btn = findActionToolbarEditButton(turnRow, isUserTurn);
      if (btn) {
        callback(btn);
        return;
      }
      if (attempt < 8) {
        setTimeout(pollForHoverToolbar, 45);
      } else {
        callback(null);
      }
    }

    setTimeout(pollForHoverToolbar, 45);
  }

  function resolveOriginTurnIndexForQuote(cleanQuote, explicitTurnIndex) {
    var aiBlocks = getAssistantMessageBlocks();
    if (typeof explicitTurnIndex === 'number' && explicitTurnIndex >= 0 && explicitTurnIndex < aiBlocks.length) {
      return explicitTurnIndex;
    }
    var anchorLower = normalizeForMatch(cleanQuote || '').slice(0, 52);
    if (anchorLower) {
      for (var i = aiBlocks.length - 1; i >= 0; i--) {
        if (normalizeForMatch(readFastBlockText(aiBlocks[i])).indexOf(anchorLower) !== -1) {
          return i;
        }
      }
    }
    return aiBlocks.length > 0 ? aiBlocks.length - 1 : 0;
  }

  function getUserTurnContainerForOriginTurn(originTurnIndex) {
    var root = getChatRoot();
    var explicit = Array.from(root.querySelectorAll('[data-element-id="user-message"], [data-message-role="user"]')).filter(function (el) {
      return !el.closest('#tm-ext-stylelinter-popover, #tm-ext-stylelinter-drawer');
    });
    var userTurns = explicit.length > 0 ? filterOutermost(explicit).map(getSingleTurnRowWrapper).filter(Boolean) : [];
    var aiBlocks = getAssistantMessageBlocks();

    if (typeof originTurnIndex === 'number' && originTurnIndex >= 0 && aiBlocks[originTurnIndex]) {
      var aiRow = getSingleTurnRowWrapper(aiBlocks[originTurnIndex]);
      var prev = aiRow && aiRow.previousElementSibling ? aiRow.previousElementSibling : null;
      if (prev && userTurns.indexOf(prev) !== -1) {
        return prev;
      }
    }

    if (userTurns.length > 0) {
      return userTurns[userTurns.length - 1];
    }

    if (!aiBlocks.length) return null;
    var lastAiRow = getSingleTurnRowWrapper(aiBlocks[aiBlocks.length - 1]);
    var fallbackPrev = lastAiRow ? lastAiRow.previousElementSibling : null;
    if (fallbackPrev && !fallbackPrev.querySelector('[data-element-id="ai-response"], [data-element-id="response-block"], [data-message-role="assistant"]')) {
      return fallbackPrev;
    }
    return null;
  }

  function setReactInputValue(inputEl, nextVal) {
    inputEl.focus();
    if (inputEl.tagName === 'TEXTAREA') {
      var setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set;
      if (setter) setter.call(inputEl, nextVal);
      else inputEl.value = nextVal;
      inputEl.dispatchEvent(new Event('input', { bubbles: true }));
      inputEl.dispatchEvent(new Event('change', { bubbles: true }));
    } else {
      inputEl.innerText = nextVal;
      inputEl.dispatchEvent(new Event('input', { bubbles: true }));
    }
  }

  function stripExistingPatchBlocks(text) {
    var raw = String(text || '');
    if (!raw) return '';
    return raw
      .replace(/(?:\n{0,2})(?:Surgical Line-Patch Request|Style Constraints for Next Continuation|Revise this passage:|Strict Rewrite \/ Cut:|Revise ONLY this passage from your previous response)[\s\S]*$/i, '')
      .trim();
  }

  function findButtonByTextContains(scopeEl, substrings) {
    var root = scopeEl || document;
    var btns = root.querySelectorAll('button');
    for (var i = 0; i < btns.length; i++) {
      var txt = (btns[i].innerText || '').trim();
      for (var c = 0; c < substrings.length; c++) {
        if (txt === substrings[c] || txt.indexOf(substrings[c]) !== -1) {
          var r = btns[i].getBoundingClientRect();
          if (r.width > 0 && r.height > 0) return btns[i];
        }
      }
    }
    return null;
  }

  function setOriginBatch(targetsList) {
    var valid = (targetsList || []).filter(function (t) { return t && t.originalQuote && t.originalQuote.trim(); });
    if (!valid.length) return;
    var first = valid[0];
    var cleanFirstQuote = stripTurnHeaderNoise(first.originalQuote);
    var aiBlocks = getAssistantMessageBlocks(true);
    var resolvedTurnIdx = resolveOriginTurnIndexForQuote(cleanFirstQuote, first.turnIndex);

    var sameTurnTargets = valid.filter(function (t) {
      return typeof t.turnIndex !== 'number' || t.turnIndex < 0 || t.turnIndex === resolvedTurnIdx;
    });
    var hasMixedTurns = sameTurnTargets.length < valid.length;

    activeOriginMeta = {
      chatKey: getActiveChatKey(),
      originTurnIndex: resolvedTurnIdx,
      minRevisionTurnIndex: aiBlocks.length,
      originalQuote: cleanFirstQuote,
      searchAnchor: cleanFirstQuote.slice(0, 52),
      hasMixedTurns: hasMixedTurns,
      targets: sameTurnTargets.map(function (t) {
        var cq = stripTurnHeaderNoise(t.originalQuote);
        return {
          turnIndex: resolvedTurnIdx,
          originalQuote: cq,
          searchAnchor: cq.slice(0, 52)
        };
      }),
      createdAt: Date.now()
    };
    saveJSON(ORIGIN_SESSION_KEY, activeOriginMeta, true);
    scheduleSafeRun(20);
  }

  function appendToLastPromptBranch(snippetText, originTurnIndex, instructionPrefix, skipTrailingQuote, opts) {
    var cleanSnippet = stripTurnHeaderNoise(snippetText);
    if (!cleanSnippet && !skipTrailingQuote) return;

    var targetTurnIdx = resolveOriginTurnIndexForQuote(
      cleanSnippet || (activeOriginMeta && activeOriginMeta.originalQuote) || '',
      typeof originTurnIndex === 'number' ? originTurnIndex : (activeOriginMeta ? activeOriginMeta.originTurnIndex : -1)
    );

    var replacementBlock = skipTrailingQuote
      ? ((instructionPrefix || '').trim() + '\n')
      : ((instructionPrefix || 'Revise this passage:') + '\n> "' + cleanSnippet + '"\n');

    if (cleanSnippet && !skipTrailingQuote) {
      setOriginBatch([{ turnIndex: targetTurnIdx, originalQuote: cleanSnippet }]);
    }

    var targetUserTurn = getUserTurnContainerForOriginTurn(targetTurnIdx);
    if (!targetUserTurn) {
      replacePatchInBottomComposer(replacementBlock);
      showToast('Loaded patch into composer for Turn #' + (targetTurnIdx + 1));
      return;
    }

    var userAnchor = (targetUserTurn.innerText || '').trim().slice(0, 48).toLowerCase();

    function replaceInUserSurface(surfaceEl) {
      var currentRaw = surfaceEl.tagName === 'TEXTAREA' ? (surfaceEl.value || '') : (surfaceEl.innerText || '');
      var baseWithoutPriorPatch = stripExistingPatchBlocks(currentRaw);
      var nextText = baseWithoutPriorPatch
        ? (baseWithoutPriorPatch + '\n\n' + replacementBlock.trim() + '\n')
        : replacementBlock;
      setReactInputValue(surfaceEl, nextText);
      if (opts && opts.autoSubmit) {
        setTimeout(function () {
          var submitBtn = findButtonByTextContains(document, ['Send', 'Submit', 'Update', 'Save & Submit']);
          if (submitBtn) submitBtn.click();
        }, 90);
      }
      showToast('🌿 Loaded into Turn #' + (targetTurnIdx + 1) + ' prompt — submit to create new page');
      scheduleSafeRun(20);
    }

    var alreadyOpenSurface = findActiveEditSurfaceWithAnchor(userAnchor);
    if (alreadyOpenSurface) {
      replaceInUserSurface(alreadyOpenSurface);
      return;
    }

    revealAndFindEditButtonAsync(targetUserTurn, true, function (editBtn) {
      if (!editBtn) {
        replacePatchInBottomComposer(replacementBlock);
        showToast('Loaded patch into composer (prompt Edit icon not exposed)');
        scheduleSafeRun(20);
        return;
      }

      editBtn.click();

      var attempts = 0;
      var poll = setInterval(function () {
        attempts++;
        var surface = findActiveEditSurfaceWithAnchor(userAnchor);
        if (surface) {
          clearInterval(poll);
          replaceInUserSurface(surface);
        } else if (attempts >= 18) {
          clearInterval(poll);
          replacePatchInBottomComposer(replacementBlock);
        }
      }, 45);
    });
  }

  function replacePatchInBottomComposer(textToInsert) {
    var nodes = document.querySelectorAll('textarea, [contenteditable="true"]');
    var inputBox = null;
    for (var i = 0; i < nodes.length; i++) {
      if (nodes[i].closest('#tm-ext-stylelinter-popover, #tm-ext-stylelinter-drawer')) continue;
      var r = nodes[i].getBoundingClientRect();
      if (r.width > 180 && r.height > 20) { inputBox = nodes[i]; break; }
    }
    if (!inputBox) return;

    inputBox.focus();
    if (inputBox.tagName === 'TEXTAREA') {
      var baseText = stripExistingPatchBlocks(inputBox.value || '');
      var nextValue = baseText ? (baseText + '\n\n' + textToInsert.trim() + '\n') : textToInsert;
      setReactInputValue(inputBox, nextValue);
    } else {
      var baseEditable = stripExistingPatchBlocks(inputBox.innerText || '');
      var nextEditable = baseEditable ? (baseEditable + '\n\n' + textToInsert.trim() + '\n') : textToInsert;
      setReactInputValue(inputBox, nextEditable);
    }
    scheduleSafeRun(20);
  }

  function stripOuterBlockQuotes(text) {
    var t = stripTurnHeaderNoise(text).replace(/^>\s*/gm, '').trim();
    if ((t.startsWith('"') && t.endsWith('"')) || (t.startsWith('\u201c') && t.endsWith('\u201d'))) {
      t = t.slice(1, -1).trim();
    }
    return t;
  }

  function parseTargetSectionsFromRevision(revisedText) {
    var clean = stripTurnHeaderNoise(revisedText);
    var targetHeaderRx = /(?:^|\n)\s*\*{0,2}Target\s*#(\d+)\s*:?\*{0,2}\s*\n?/gi;
    var matches = [];
    var m;
    while ((m = targetHeaderRx.exec(clean)) !== null) {
      matches.push({ targetNum: parseInt(m[1], 10), headerStart: m.index, bodyStart: m.index + m[0].length });
    }
    if (!matches.length) return null;

    var sections = [];
    for (var i = 0; i < matches.length; i++) {
      var start = matches[i].bodyStart;
      var end = (i + 1 < matches.length) ? matches[i + 1].headerStart : clean.length;
      var body = stripOuterBlockQuotes(clean.slice(start, end));
      if (body) sections.push({ targetNum: matches[i].targetNum, text: body });
    }
    return sections.length ? sections : null;
  }

  function parseOptionSectionsFromRevision(revisedText) {
    var clean = stripTurnHeaderNoise(revisedText);
    if (!clean || parseTargetSectionsFromRevision(clean)) return null;

    var optionHeaderRx = /(?:^|\n)\s*(?:#{1,3}\s*)?\*{0,2}(?:Option|Choice|Draft|Variant)\s*#?(\d+|[A-Z])\s*:?\*{0,2}\s*(?:\n|:|\s+)/gi;
    var matches = [];
    var m;
    while ((m = optionHeaderRx.exec(clean)) !== null) {
      matches.push({ label: 'Option ' + m[1], headerStart: m.index, bodyStart: m.index + m[0].length });
    }

    if (matches.length < 2) {
      matches = [];
      var numberedRx = /(?:^|\n)\s*\*{0,2}(\d+)[\.\)]\*{0,2}\s+(?=\S)/g;
      while ((m = numberedRx.exec(clean)) !== null) {
        matches.push({ label: 'Option ' + m[1], headerStart: m.index, bodyStart: m.index + m[0].length });
      }
    }

    if (matches.length < 2) return null;

    var options = [];
    for (var i = 0; i < matches.length; i++) {
      var start = matches[i].bodyStart;
      var end = (i + 1 < matches.length) ? matches[i + 1].headerStart : clean.length;
      var body = stripOuterBlockQuotes(clean.slice(start, end)).replace(/^-{3,}\s*$/gm, '').trim();
      if (body) {
        options.push({ index: i, label: matches[i].label, text: body });
      }
    }
    return options.length >= 2 ? options : null;
  }

  function spliceSinglePair(fullMarkdown, originalQuote, replacementText) {
    if (!fullMarkdown) return null;
    var orig = stripTurnHeaderNoise(originalQuote);
    var rep = stripTurnHeaderNoise(replacementText);
    if (!orig || !rep) return null;

    if (fullMarkdown.indexOf(orig) !== -1) return fullMarkdown.replace(orig, rep);

    var normOrig = normalizeForMatch(orig);
    var paragraphs = fullMarkdown.split(/\n{2,}/);
    var anchor = normOrig.slice(0, 42);
    var tailAnchor = normOrig.length > 24 ? normOrig.slice(-24) : '';
    var words = normOrig.split(/\s+/).filter(Boolean);
    var headWords = words.slice(0, 6).join(' ');
    var tailWords = words.length > 6 ? words.slice(-6).join(' ') : '';

    for (var i = 0; i < paragraphs.length; i++) {
      var normPara = normalizeForMatch(paragraphs[i]);
      if (normPara.indexOf(normOrig) !== -1) {
        return paragraphs.slice(0, i).concat([rep]).concat(paragraphs.slice(i + 1)).join('\n\n');
      }
      if (anchor.length >= 16 && normPara.indexOf(anchor) !== -1) {
        if (!tailAnchor || normPara.indexOf(tailAnchor) !== -1) {
          paragraphs[i] = rep;
          return paragraphs.join('\n\n');
        }
      }
      if (headWords.length >= 16 && tailWords.length >= 12 && normPara.indexOf(headWords) !== -1 && normPara.indexOf(tailWords) !== -1) {
        paragraphs[i] = rep;
        return paragraphs.join('\n\n');
      }
    }
    return null;
  }

  function clearElementPatchDom(node) {
    if (!node) return;
    node.classList.remove('tm-bp-patched-block');
    delete node.dataset.tmBpMarked;
    delete node.dataset.tmBpUpdatedMarked;
    node.querySelectorAll('.tm-bp-patched-pill, .tm-bp-original-text, .tm-bp-preview-actions').forEach(function (n) { n.remove(); });
    node.querySelectorAll('em.tm-bp-patched-italic').forEach(function (em) {
      em.replaceWith(document.createTextNode(em.textContent || ''));
    });
  }

  function removeLedgerRecordAndDom(rec, markedEl) {
    patchedLedger = patchedLedger.filter(function (item) { return item.id !== rec.id; });
    saveJSON(PATCH_LEDGER_KEY, patchedLedger.slice(0, 150), false);

    var nodesToClean = [];
    if (markedEl) nodesToClean.push(markedEl);
    document.querySelectorAll('[data-tm-bp-marked="' + rec.id + '"]').forEach(function (n) {
      if (nodesToClean.indexOf(n) === -1) nodesToClean.push(n);
    });
    nodesToClean.forEach(clearElementPatchDom);
  }

  function recordUpdatedState(rec) {
    var chatKey = getActiveChatKey();
    var cleanOrig = stripTurnHeaderNoise(rec.originalQuote || '');
    var cleanPatched = stripTurnHeaderNoise(rec.patchedSnippet || '');
    var cleanAnchor = (rec.anchor || cleanPatched.slice(0, 56)).toLowerCase();
    updatedLedger = updatedLedger.filter(function (u) {
      return !(u.chatKey === chatKey && normalizeForMatch(u.anchor) === normalizeForMatch(cleanAnchor));
    });
    updatedLedger.unshift({
      id: 'upd-' + Date.now(),
      chatKey: chatKey,
      originTurnIndex: rec.originTurnIndex,
      originalQuote: cleanOrig,
      patchedSnippet: cleanPatched,
      anchor: cleanAnchor,
      updatedAt: Date.now()
    });
    saveJSON(UPDATED_LEDGER_KEY, updatedLedger.slice(0, 150), false);
  }

  function attachPillToElement(el, rec, mode) {
    if (!el || el.closest('.tm-bp-original-text') || el.querySelector('.tm-bp-patched-pill')) return;
    var cleanOrig = stripTurnHeaderNoise(rec.originalQuote || '');
    var cleanPatched = stripTurnHeaderNoise(rec.patchedSnippet || '');
    var isUpdatedPill = mode === 'updated';
    var isOrphanedPill = mode === 'orphaned';
    var isPatchAns = mode === 'patch-answer';
    var isOpened = false;

    var pill = document.createElement('span');
    pill.setAttribute('data-tm-ui', '1');
    pill.className = 'tm-bp-patched-pill' + (isUpdatedPill ? ' updated' : '') + (isOrphanedPill ? ' orphaned' : '');
    pill.style.marginLeft = '8px';
    pill.textContent = isUpdatedPill
      ? '🩹 Patched · Updated'
      : (isOrphanedPill ? '🩹 Patched (Orphaned)' : '🩹 Patched');
    pill.dataset.originalQuote = cleanOrig;

    var origSpan = document.createElement('span');
    origSpan.setAttribute('data-tm-ui', '1');
    origSpan.className = 'tm-bp-original-text';
    origSpan.setAttribute('data-tm-original-text', '1');
    origSpan.style.fontWeight = '700';
    origSpan.style.fontStyle = 'italic';

    var origCopy = document.createElement('span');
    origCopy.className = 'tm-bp-original-copy';
    if (isOrphanedPill) {
      origCopy.textContent = 'Orphaned match — no separate original text stored.';
    } else {
      origCopy.appendChild(buildDifferentialParagraphs(cleanOrig, cleanPatched));
    }
    origSpan.appendChild(origCopy);

    if (!isUpdatedPill && !isOrphanedPill) {
      var actionsWrap = document.createElement('span');
      actionsWrap.className = 'tm-bp-preview-actions';

      if (Array.isArray(rec.options) && rec.options.length > 1) {
        rec.options.forEach(function (optTxt, optIdx) {
          var optSwitchBtn = document.createElement('button');
          optSwitchBtn.type = 'button';
          optSwitchBtn.className = 'tm-bp-mini-action opt' + (rec.selectedOptionIndex === optIdx ? ' active' : '');
          optSwitchBtn.textContent = 'Opt ' + (optIdx + 1);
          optSwitchBtn.title = stripTurnHeaderNoise(optTxt).slice(0, 120);
          optSwitchBtn.onclick = function (ev) {
            ev.stopPropagation();
            switchPatchedOption(rec, optIdx, el);
          };
          actionsWrap.appendChild(optSwitchBtn);
        });
      }

      var resetBtn = document.createElement('button');
      resetBtn.type = 'button';
      resetBtn.className = 'tm-bp-mini-action reset';
      resetBtn.textContent = 'Reset';
      resetBtn.onclick = function (ev) {
        ev.stopPropagation();
        runHandsOffResetOrUpdate('reset', rec, el, rec.originTurnIndex || 0);
      };
      actionsWrap.appendChild(resetBtn);

      if (!isPatchAns) {
        var updateBtn = document.createElement('button');
        updateBtn.type = 'button';
        updateBtn.className = 'tm-bp-mini-action update';
        updateBtn.textContent = 'Update';
        updateBtn.onclick = function (ev) {
          ev.stopPropagation();
          runHandsOffResetOrUpdate('update', rec, el, rec.originTurnIndex || 0);
        };
        actionsWrap.appendChild(updateBtn);
      }

      origSpan.appendChild(actionsWrap);
    }

    pill.addEventListener('mouseenter', function () {
      if (!isOpened) pill.textContent = 'See original';
    });
    pill.addEventListener('mouseleave', function () {
      if (!isOpened) {
        pill.textContent = isUpdatedPill
          ? '🩹 Patched · Updated'
          : (isOrphanedPill ? '🩹 Patched (Orphaned)' : '🩹 Patched');
      }
    });
    pill.onclick = function (e) {
      e.stopPropagation();
      isOpened = !isOpened;
      origSpan.classList.toggle('visible', isOpened);
      pill.textContent = isOpened ? 'Hide original' : 'See original';
    };

    el.appendChild(pill);
    el.appendChild(origSpan);
  }

  function scanAndSyncAlreadyPatchedLines() {
    var chatKey = getActiveChatKey();
    var aiBlocks = getAssistantMessageBlocks();
    var chatUpdates = updatedLedger.filter(function (u) { return u.chatKey === chatKey; });
    var chatPatches = patchedLedger.filter(function (p) { return p.chatKey === chatKey; });
    var restoredCount = 0;

    for (var b = 0; b < aiBlocks.length; b++) {
      var ansB = aiBlocks[b];
      if (!isPatchAnswerBlock(ansB)) continue;
      stripHighlightFromPatchAnswerBlock(ansB);

      var rawAns = readFastBlockText(ansB);
      var promptQuotesByTarget = extractTargetOriginalQuotesFromPrompt(getPrecedingPromptTextForBlock(ansB));
      var parsedTargets = parseTargetSectionsFromRevision(rawAns);
      var ansParas = Array.from(ansB.querySelectorAll('p, li, blockquote')).filter(function (p) {
        return !p.closest('.tm-bp-original-text');
      });

      if (parsedTargets && parsedTargets.length) {
        parsedTargets.forEach(function (sec) {
          var secNorm = normalizeForMatch(sec.text || '');
          if (!secNorm) return;
          var matchedPatch = chatPatches.find(function (p) {
            return p.anchor && secNorm.indexOf(normalizeForMatch(p.anchor).slice(0, 32)) !== -1;
          });
          var matchedUpd = chatUpdates.find(function (u) {
            return u.anchor && secNorm.indexOf(normalizeForMatch(u.anchor).slice(0, 32)) !== -1;
          });
          var promptOrig = promptQuotesByTarget[sec.targetNum] || '';
          var recForSec = matchedPatch || matchedUpd || {
            originalQuote: promptOrig || sec.text,
            patchedSnippet: sec.text
          };
          if (!recForSec.originalQuote && promptOrig) recForSec.originalQuote = promptOrig;

          for (var ap = 0; ap < ansParas.length; ap++) {
            var pEl = ansParas[ap];
            if (normalizeForMatch(getCleanBlockText(pEl)).indexOf(secNorm.slice(0, 32)) !== -1 && !pEl.querySelector('.tm-bp-patched-pill')) {
              attachPillToElement(pEl, recForSec, matchedUpd && !matchedPatch ? 'updated' : 'patch-answer');
              break;
            }
          }
        });
      } else if (ansParas.length) {
        var lastP = ansParas[ansParas.length - 1];
        if (!lastP.querySelector('.tm-bp-patched-pill')) {
          var anyUpd = chatUpdates.find(function (u) { return u.anchor && normalizeForMatch(rawAns).indexOf(normalizeForMatch(u.anchor)) !== -1; });
          var anyPat = chatPatches.find(function (p) { return p.anchor && normalizeForMatch(rawAns).indexOf(normalizeForMatch(p.anchor)) !== -1; });
          if (anyUpd || anyPat) {
            attachPillToElement(lastP, anyPat || anyUpd, anyUpd && !anyPat ? 'updated' : 'patch-answer');
          }
        }
      }
    }

    chatUpdates.forEach(function (upd) {
      var updAnchorNorm = normalizeForMatch(upd.anchor || '');
      if (updAnchorNorm.length < 10) return;

      for (var i = 0; i < aiBlocks.length; i++) {
        var block = aiBlocks[i];
        if (isPatchAnswerBlock(block)) continue;
        var candidates = Array.from(block.querySelectorAll('p, li, blockquote')).filter(function (p) {
          return !p.closest('.tm-bp-original-text');
        });
        for (var c = 0; c < candidates.length; c++) {
          var el = candidates[c];
          var txtNorm = normalizeForMatch(getCleanBlockText(el));
          if (txtNorm.indexOf(updAnchorNorm) !== -1) {
            clearElementPatchDom(el);
          }
        }
      }
    });

    chatPatches.forEach(function (rec) {
      if (!rec.anchor || rec.anchor.length < 10) return;
      var normAnchor = normalizeForMatch(rec.anchor);
      for (var i = 0; i < aiBlocks.length; i++) {
        var block = aiBlocks[i];
        if (isPatchAnswerBlock(block)) continue;
        var candidates = Array.from(block.querySelectorAll('p, li, blockquote')).filter(function (p) {
          return !p.closest('.tm-bp-original-text');
        });
        for (var c = 0; c < candidates.length; c++) {
          var el = candidates[c];
          if (el.querySelector('.tm-bp-patched-pill')) continue;
          var txtNorm = normalizeForMatch(getCleanBlockText(el));
          if (txtNorm.indexOf(normAnchor) !== -1) {
            if (!el.classList.contains('tm-bp-patched-block')) {
              el.classList.add('tm-bp-patched-block');
              italicizePatchedPassageInElement(el, rec);
            }
            el.dataset.tmBpMarked = rec.id;
            attachPillToElement(el, rec, 'origin');
            restoredCount++;
            break;
          }
        }
      }
    });

    for (var bIdx = 0; bIdx < aiBlocks.length; bIdx++) {
      var ansBlock = aiBlocks[bIdx];
      if (!isPatchAnswerBlock(ansBlock)) continue;
      var parsedTargets = parseTargetSectionsFromRevision(readFastBlockText(ansBlock));
      if (!parsedTargets || !parsedTargets.length) continue;

      parsedTargets.forEach(function (sec) {
        var repText = stripTurnHeaderNoise(sec.text || '');
        var repNorm = normalizeForMatch(repText);
        if (repNorm.length < 12) return;

        for (var oIdx = 0; oIdx < bIdx; oIdx++) {
          var origBlock = aiBlocks[oIdx];
          if (isPatchAnswerBlock(origBlock)) continue;
          var paras = Array.from(origBlock.querySelectorAll('p, li, blockquote')).filter(function (p) {
            return !p.closest('.tm-bp-original-text');
          });
          for (var p = 0; p < paras.length; p++) {
            var pEl = paras[p];
            if (pEl.querySelector('.tm-bp-patched-pill')) continue;
            var pNorm = normalizeForMatch(getCleanBlockText(pEl));
            if (pNorm.indexOf(repNorm) !== -1) {
              var fakeRec = { originalQuote: repText, patchedSnippet: repText };
              pEl.classList.add('tm-bp-patched-block');
              italicizePatchedPassageInElement(pEl, fakeRec);
              attachPillToElement(pEl, fakeRec, 'orphaned');
              restoredCount++;
              return;
            }
          }
        }
      });
    }

    return restoredCount;
  }

  function applyPatchedIndicators() {
    if (isApplyingIndicators) return;
    if (document.body && document.body.classList.contains('tm-bp-editing')) return;

    var chatKey = getActiveChatKey();
    var relevant = patchedLedger.filter(function (p) { return p.chatKey === chatKey; });
    isApplyingIndicators = true;
    try {
      var aiBlocks = getAssistantMessageBlocks();
      if (relevant.length) {
        relevant.forEach(function (rec) {
          if (!rec.anchor || rec.anchor.length < 10) return;

          var cleanOrig = stripTurnHeaderNoise(rec.originalQuote || '');
          var cleanPatched = stripTurnHeaderNoise(rec.patchedSnippet || '');

          for (var i = 0; i < aiBlocks.length; i++) {
            var block = aiBlocks[i];
            if (isPatchAnswerBlock(block)) {
              stripHighlightFromPatchAnswerBlock(block);
              continue;
            }
            var candidates = Array.from(block.querySelectorAll('p, li, blockquote')).filter(function (p) {
              return !p.closest('.tm-bp-original-text');
            });
            for (var c = 0; c < candidates.length; c++) {
              var el = candidates[c];
              if (el.dataset.tmBpMarked || el.querySelector('.tm-bp-patched-pill')) continue;
              var txtNorm = normalizeForMatch(getCleanBlockText(el));
              if (txtNorm.indexOf(normalizeForMatch(rec.anchor)) !== -1) {
                el.dataset.tmBpMarked = rec.id;
                el.classList.add('tm-bp-patched-block');
                italicizePatchedPassageInElement(el, { originalQuote: cleanOrig, patchedSnippet: cleanPatched });
                attachPillToElement(el, {
                  id: rec.id,
                  originTurnIndex: i,
                  originalQuote: cleanOrig,
                  patchedSnippet: cleanPatched,
                  anchor: rec.anchor,
                  options: rec.options,
                  selectedOptionIndex: rec.selectedOptionIndex
                }, 'origin');
                break;
              }
            }
          }
        });
      }
      scanAndSyncAlreadyPatchedLines();
    } finally {
      isApplyingIndicators = false;
    }
  }

  function runManualRescan() {
    if (isMacroRunning) return;
    invalidateBlocksCache();
    ensureStyle();
    syncEditorBodyFlag();
    applyPatchedIndicators();
    var restored = scanAndSyncAlreadyPatchedLines();
    injectActionBars();
    showToast(restored > 0 ? ('↻ Rescanned and flagged ' + restored + ' line(s)') : '↻ Rescanned patched lines and statuses', 2400);
  }

  function clearSelectedOrTargetedPatch() {
    var selText = '';
    try { selText = String(window.getSelection ? window.getSelection().toString() : '').trim(); } catch (e) {}
    var normSel = normalizeForMatch(selText);
    var chatKey = getActiveChatKey();

    if (normSel.length >= 4) {
      var matchingRecs = patchedLedger.filter(function (rec) {
        if (rec.chatKey !== chatKey) return false;
        var hay = normalizeForMatch((rec.originalQuote || '') + ' ' + (rec.patchedSnippet || '') + ' ' + (rec.anchor || ''));
        return hay.indexOf(normSel) !== -1 || normSel.indexOf(normalizeForMatch(rec.anchor || '')) !== -1;
      });
      if (matchingRecs.length) {
        matchingRecs.forEach(function (r) { removeLedgerRecordAndDom(r, null); });
        showToast('✕ Cleared ' + matchingRecs.length + ' matching patch mark(s)', 2400);
        return;
      }
    }

    var chatRecs = patchedLedger.filter(function (rec) { return rec.chatKey === chatKey; });
    if (chatRecs.length) {
      removeLedgerRecordAndDom(chatRecs[0], null);
      showToast('✕ Cleared latest patch mark in this chat', 2400);
      return;
    }

    var clearedAny = 0;
    document.querySelectorAll('.tm-bp-patched-block, .tm-bp-patched-pill, .tm-bp-original-text, em.tm-bp-patched-italic').forEach(function (el) {
      if (el.classList.contains('tm-bp-patched-block')) {
        el.classList.remove('tm-bp-patched-block');
        delete el.dataset.tmBpMarked;
        delete el.dataset.tmBpUpdatedMarked;
        clearedAny++;
      } else if (el.classList.contains('tm-bp-patched-pill') || el.classList.contains('tm-bp-original-text')) {
        el.remove();
        clearedAny++;
      } else if (el.tagName === 'EM' && el.classList.contains('tm-bp-patched-italic')) {
        el.replaceWith(document.createTextNode(el.textContent || ''));
        clearedAny++;
      }
    });

    showToast(clearedAny ? '✕ Cleared visible patch marks' : 'No patch marks to clear in this chat', 2200);
  }

  function runHandsOffResetOrUpdate(mode, rec, markedEl, turnIdx) {
    if (isMacroRunning) return;

    if (mode === 'update') {
      var existingEditor = findActiveEditSurfaceWithAnchor((rec.anchor || '').toLowerCase());
      recordUpdatedState(rec);
      removeLedgerRecordAndDom(rec, markedEl);
      if (existingEditor) {
        var saveBtn = findButtonByTextContains(document, ['Update', 'Done', 'Save & Submit', 'Save']);
        if (saveBtn) saveBtn.click();
      }
      showToast('✓ Marked as Patched · Updated', 2400);
      scheduleSafeRun(120);
      return;
    }

    var aiBlocks = getAssistantMessageBlocks();
    var originTurnIdx = typeof rec.originTurnIndex === 'number' ? rec.originTurnIndex : turnIdx;
    var targetBlock = aiBlocks[originTurnIdx] || (markedEl ? markedEl.closest('[data-element-id="ai-response"], [data-element-id="response-block"], [data-message-role="assistant"], .prose, .markdown-body') : null);
    var searchKey = (rec.anchor || stripTurnHeaderNoise(rec.patchedSnippet || '').slice(0, 40)).toLowerCase();

    if (!targetBlock || !searchKey) {
      removeLedgerRecordAndDom(rec, markedEl);
      showToast('✓ Cleared patch indicator', 2200);
      return;
    }

    isMacroRunning = true;
    showToast('⏳ Resetting passage to original text...', 1800);

    function finishReset(ok, textMsg, forceClearIfUnmatched) {
      isMacroRunning = false;
      if (ok || forceClearIfUnmatched) removeLedgerRecordAndDom(rec, markedEl);
      if (ok && rec && rec.originalQuote) {
        /* Restore active origin & rebuild patch-answer action bars so 🩹 Patch Back to Origin reappears immediately */
        setOriginBatch([{ turnIndex: originTurnIdx, originalQuote: rec.originalQuote }]);
        document.querySelectorAll('.tm-bp-turn-bar').forEach(function (oldBar) { oldBar.remove(); });
        setTimeout(function () {
          invalidateBlocksCache();
          injectActionBars();
        }, 140);
      }
      showToast(textMsg, 2800);
    }

    function applyRevertInEditor(editorEl) {
      var md = editorEl.tagName === 'TEXTAREA' ? editorEl.value : (editorEl.innerText || '');
      var revertedMd = spliceSinglePair(md, rec.patchedSnippet || rec.anchor, rec.originalQuote || '');
      if (revertedMd) {
        setReactInputValue(editorEl, revertedMd);
        setTimeout(function () {
          var doneBtn = findButtonByTextContains(document, ['Update', 'Done', 'Save & Submit', 'Save']);
          if (doneBtn) doneBtn.click();
          finishReset(true, '↩ Reset to original text', false);
        }, 110);
      } else {
        finishReset(false, 'Cleared stuck mark — text not found in editor; edit manually if needed.', true);
      }
    }

    var openSurf = findActiveEditSurfaceWithAnchor(searchKey);
    if (openSurf) {
      applyRevertInEditor(openSurf);
      return;
    }

    revealAndFindEditButtonAsync(targetBlock, false, function (editBtn) {
      if (!editBtn) {
        finishReset(false, 'Cleared stuck mark — could not open Edit toolbar automatically.', true);
        return;
      }
      editBtn.click();
      var attempts = 0;
      var poll = setInterval(function () {
        attempts++;
        var ed = findRawTextareaWithAnchor(searchKey) || (attempts >= 8 ? findActiveEditSurfaceWithAnchor(searchKey) : null);
        if (ed) {
          clearInterval(poll);
          applyRevertInEditor(ed);
        } else if (attempts >= 26) {
          clearInterval(poll);
          finishReset(false, 'Cleared stuck mark — editor timed out.', true);
        }
      }, 45);
    });
  }

  function switchPatchedOption(rec, nextOptionIndex, markedEl) {
    if (isMacroRunning || !Array.isArray(rec.options) || !rec.options[nextOptionIndex]) return;
    if (rec.selectedOptionIndex === nextOptionIndex) return;

    var currentText = stripTurnHeaderNoise(rec.patchedSnippet || rec.options[rec.selectedOptionIndex || 0] || '');
    var nextText = stripTurnHeaderNoise(rec.options[nextOptionIndex]);
    var aiBlocks = getAssistantMessageBlocks();
    var targetBlock = aiBlocks[rec.originTurnIndex];
    var searchKey = (rec.anchor || currentText.slice(0, 40)).toLowerCase();

    if (!targetBlock || !searchKey) return;

    isMacroRunning = true;
    showToast('⏳ Switching to Option ' + (nextOptionIndex + 1) + '...', 1800);

    function finishSwitch(ok, msg) {
      isMacroRunning = false;
      if (ok) {
        rec.selectedOptionIndex = nextOptionIndex;
        rec.patchedSnippet = nextText.slice(0, 260);
        rec.anchor = nextText.slice(0, 56).toLowerCase();
        saveJSON(PATCH_LEDGER_KEY, patchedLedger.slice(0, 150), false);
        document.querySelectorAll('[data-tm-bp-marked="' + rec.id + '"]').forEach(clearElementPatchDom);
        scheduleSafeRun(120);
      }
      showToast(msg, 2800);
    }

    function applySwapInEditor(editorEl) {
      var md = editorEl.tagName === 'TEXTAREA' ? editorEl.value : (editorEl.innerText || '');
      var swappedMd = spliceSinglePair(md, currentText, nextText);
      if (swappedMd) {
        setReactInputValue(editorEl, swappedMd);
        setTimeout(function () {
          var doneBtn = findButtonByTextContains(document, ['Update', 'Done', 'Save & Submit', 'Save']);
          if (doneBtn) doneBtn.click();
          finishSwitch(true, '✓ Switched to Option ' + (nextOptionIndex + 1));
        }, 110);
      } else {
        finishSwitch(false, 'Opened editor, but could not match current option to swap.');
      }
    }

    var openSurf = findActiveEditSurfaceWithAnchor(searchKey);
    if (openSurf) {
      applySwapInEditor(openSurf);
      return;
    }

    revealAndFindEditButtonAsync(targetBlock, false, function (editBtn) {
      if (!editBtn) {
        finishSwitch(false, 'Could not open Edit toolbar to switch option.');
        return;
      }
      editBtn.click();
      var attempts = 0;
      var poll = setInterval(function () {
        attempts++;
        var ed = findRawTextareaWithAnchor(searchKey) || (attempts >= 8 ? findActiveEditSurfaceWithAnchor(searchKey) : null);
        if (ed) {
          clearInterval(poll);
          applySwapInEditor(ed);
        } else if (attempts >= 26) {
          clearInterval(poll);
          finishSwitch(false, 'Editor timed out while switching options.');
        }
      }, 45);
    });
  }

  function patchBackToOrigin(revisedText, triggerBtn, optionMeta) {
    if (isMacroRunning) return;
    if (!activeOriginMeta || !activeOriginMeta.originalQuote) {
      alert('No origin passage recorded yet. Highlight a passage in an earlier AI message or use the Style Linter first.');
      return;
    }

    var cleanRevised = stripTurnHeaderNoise(revisedText);
    if (!cleanRevised) return;

    var aiBlocks = getAssistantMessageBlocks(true);
    var targetBlock = aiBlocks[activeOriginMeta.originTurnIndex];
    var anchorLower = normalizeForMatch(activeOriginMeta.searchAnchor);

    if (!targetBlock || normalizeForMatch(readFastBlockText(targetBlock)).indexOf(anchorLower) === -1) {
      for (var i = 0; i < aiBlocks.length; i++) {
        if (normalizeForMatch(readFastBlockText(aiBlocks[i])).indexOf(anchorLower) !== -1) {
          targetBlock = aiBlocks[i];
          activeOriginMeta.originTurnIndex = i;
          break;
        }
      }
    }

    isMacroRunning = true;
    var prevBtnText = triggerBtn ? triggerBtn.textContent : '';
    if (triggerBtn) {
      triggerBtn.disabled = true;
      triggerBtn.textContent = '⏳ Patching...';
    }
    showToast('⏳ Patching Turn #' + (activeOriginMeta.originTurnIndex + 1) + ' (hands off ~0.5s)...', 1800);

    var scrollContainer = document.querySelector('[data-element-id="chat-space-wrapper"]') || document.documentElement;
    var savedScrollTop = scrollContainer.scrollTop || window.scrollY || 0;

    function finishMacro(success, msg) {
      isMacroRunning = false;
      invalidateBlocksCache();
      if (triggerBtn) {
        triggerBtn.disabled = false;
        triggerBtn.textContent = success ? '✓ Patched to Origin' : prevBtnText;
      }
      if (typeof scrollContainer.scrollTop === 'number') scrollContainer.scrollTop = savedScrollTop;
      window.scrollTo(0, savedScrollTop);
      if (msg) showToast(msg, 3400);
      scheduleSafeRun(120);
    }

    function executeSpliceIntoEditorSurface(editorEl) {
      var workingMarkdown = editorEl.tagName === 'TEXTAREA' ? editorEl.value : (editorEl.innerText || '');
      var appliedPairs = [];
      var skippedTargets = [];
      var parsedTargets = optionMeta ? null : parseTargetSectionsFromRevision(cleanRevised);
      var originTargets = Array.isArray(activeOriginMeta.targets) && activeOriginMeta.targets.length
        ? activeOriginMeta.targets
        : [{ turnIndex: activeOriginMeta.originTurnIndex, originalQuote: activeOriginMeta.originalQuote }];

      if (parsedTargets && parsedTargets.length > 0) {
        parsedTargets.forEach(function (sec) {
          var idx = sec.targetNum - 1;
          var origObj = originTargets[idx];
          if (!origObj) {
            skippedTargets.push(sec.targetNum);
            return;
          }
          var nextMd = spliceSinglePair(workingMarkdown, origObj.originalQuote, sec.text);
          if (nextMd) {
            workingMarkdown = nextMd;
            appliedPairs.push({ orig: stripTurnHeaderNoise(origObj.originalQuote), rep: stripTurnHeaderNoise(sec.text) });
          } else {
            skippedTargets.push(sec.targetNum);
          }
        });
      } else {
        var chosenRep = stripTurnHeaderNoise(optionMeta && optionMeta.selectedText ? optionMeta.selectedText : stripOuterBlockQuotes(cleanRevised));
        var cleanOrig = stripTurnHeaderNoise(activeOriginMeta.originalQuote);
        var singleMd = spliceSinglePair(workingMarkdown, cleanOrig, chosenRep);
        if (singleMd) {
          workingMarkdown = singleMd;
          appliedPairs.push({ orig: cleanOrig, rep: chosenRep });
        }
      }

      if (!appliedPairs.length) {
        finishMacro(false, 'Opened editor, but exact quote could not be auto-matched — paste manually and click Update.');
        return;
      }

      setReactInputValue(editorEl, workingMarkdown);

      setTimeout(function () {
        var doneBtn = findButtonByTextContains(document, ['Update', 'Done', 'Save & Submit', 'Save']);
        if (doneBtn) {
          doneBtn.click();
          var chatKey = getActiveChatKey();
          appliedPairs.forEach(function (pair, pIdx) {
            var newAnchor = pair.rep.slice(0, 56).toLowerCase();
            var oldOrigNorm = normalizeForMatch(pair.orig);
            patchedLedger = patchedLedger.filter(function (oldRec) {
              if (oldRec.chatKey !== chatKey) return true;
              var oldHay = normalizeForMatch((oldRec.originalQuote || '') + ' ' + (oldRec.patchedSnippet || '') + ' ' + (oldRec.anchor || ''));
              return oldHay.indexOf(oldOrigNorm.slice(0, 36)) === -1;
            });

            var entry = {
              id: 'patch-' + Date.now() + '-' + pIdx,
              chatKey: chatKey,
              originTurnIndex: activeOriginMeta.originTurnIndex,
              originalQuote: pair.orig,
              patchedSnippet: pair.rep.slice(0, 260),
              anchor: newAnchor,
              patchedAt: Date.now()
            };
            if (optionMeta && Array.isArray(optionMeta.allOptions)) {
              entry.options = optionMeta.allOptions.map(function (o) { return stripTurnHeaderNoise(o); });
              entry.selectedOptionIndex = optionMeta.selectedIndex || 0;
            }
            patchedLedger.unshift(entry);
          });
          saveJSON(PATCH_LEDGER_KEY, patchedLedger.slice(0, 150), false);
          var totalAttempted = parsedTargets ? parsedTargets.length : 1;
          var skippedNote = skippedTargets.length ? (' (Target #' + skippedTargets.join(', #') + ' skipped)') : '';
          var mixedNote = activeOriginMeta.hasMixedTurns ? ' (other turns skipped)' : '';
          var optNote = optionMeta ? (' (Option ' + ((optionMeta.selectedIndex || 0) + 1) + ')') : '';
          finishMacro(true, '🩹 Patched ' + appliedPairs.length + '/' + totalAttempted + ' into Turn #' + (activeOriginMeta.originTurnIndex + 1) + optNote + skippedNote + mixedNote);
        } else {
          finishMacro(false, 'Spliced text in editor — click Update to finish.');
        }
      }, 110);
    }

    function pollForOpenEditorAndSplice() {
      var stepAttempts = 0;
      var openedModalClicked = false;
      var editorPoll = setInterval(function () {
        stepAttempts++;

        if (!openedModalClicked) {
          var openEdBtn = findButtonByTextContains(document, ['Open Editor', 'Raw Editor']);
          if (openEdBtn) {
            openedModalClicked = true;
            openEdBtn.click();
            return;
          }
        }

        var rawTa = findRawTextareaWithAnchor(anchorLower);
        if (rawTa) {
          clearInterval(editorPoll);
          executeSpliceIntoEditorSurface(rawTa);
          return;
        }

        if (stepAttempts >= 8) {
          var anySurface = findActiveEditSurfaceWithAnchor(anchorLower);
          if (anySurface) {
            clearInterval(editorPoll);
            executeSpliceIntoEditorSurface(anySurface);
            return;
          }
        }

        if (stepAttempts >= 26) {
          clearInterval(editorPoll);
          finishMacro(false, 'Editor timed out — verify Edit mode opened on Turn #' + (activeOriginMeta.originTurnIndex + 1) + '.');
        }
      }, 45);
    }

    var alreadyOpen = findActiveEditSurfaceWithAnchor(anchorLower);
    if (alreadyOpen) {
      pollForOpenEditorAndSplice();
      return;
    }

    if (!targetBlock) {
      finishMacro(false, 'Could not locate Turn #' + (activeOriginMeta.originTurnIndex + 1) + ' in the active thread.');
      return;
    }

    revealAndFindEditButtonAsync(targetBlock, false, function (editBtn) {
      if (!editBtn) {
        finishMacro(false, 'Could not mount Edit (✎) toolbar on Turn #' + (activeOriginMeta.originTurnIndex + 1) + '.');
        return;
      }
      editBtn.click();
      pollForOpenEditorAndSplice();
    });
  }

  function resolveOriginTurnForPatchBlock(respBlock) {
    if (activeOriginMeta && typeof activeOriginMeta.originTurnIndex === 'number' && activeOriginMeta.originTurnIndex >= 0) {
      return activeOriginMeta.originTurnIndex;
    }
    var promptTxt = getPrecedingPromptTextForBlock(respBlock);
    var quoteMatch = promptTxt.match(/>\s*"([^"\n]+)"/);
    if (quoteMatch && quoteMatch[1]) {
      var foundIdx = resolveOriginTurnIndexForQuote(quoteMatch[1], -1);
      if (foundIdx >= 0) return foundIdx;
    }
    var aiBlocks = getAssistantMessageBlocks();
    var myIdx = aiBlocks.indexOf(respBlock);
    return myIdx > 0 ? (myIdx - 1) : 0;
  }

  function buildBarForBlock(respBlock, isLatestBlock) {
    if (!respBlock || respBlock.querySelector('.tm-bp-turn-bar')) return;
    var fastText = readFastBlockText(respBlock);
    if (!fastText || fastText.length < 2) return;

    var parsedOptions = parseOptionSectionsFromRevision(fastText);
    var isPatchAns = isPatchAnswerBlock(respBlock);
    var hasMultiOptions = !!(parsedOptions && parsedOptions.length >= 2);
    var hasActiveOrigin = !!(activeOriginMeta && activeOriginMeta.originalQuote);

    /* Only show action bar on actual patch-related answers (never clutter normal story chapters!) */
    if (!isPatchAns && !(isLatestBlock && hasActiveOrigin)) return;

    var originIdx = resolveOriginTurnForPatchBlock(respBlock);
    var promptOrigQuote = extractOriginalQuoteFromPatchPrompt(getPrecedingPromptTextForBlock(respBlock));
    var effectiveOrigQuote = (hasActiveOrigin && activeOriginMeta.originTurnIndex === originIdx)
      ? activeOriginMeta.originalQuote
      : (promptOrigQuote || (hasActiveOrigin ? activeOriginMeta.originalQuote : ''));

    /* Check whether this revision is already applied in the patched ledger for this chat */
    var chatKeyNow = getActiveChatKey();
    var fastNorm = normalizeForMatch(fastText);
    var alreadyApplied = patchedLedger.some(function (rec) {
      if (!rec || rec.chatKey !== chatKeyNow || !rec.anchor) return false;
      return fastNorm.indexOf(normalizeForMatch(rec.anchor).slice(0, 32)) !== -1;
    });

    var bar = document.createElement('div');
    bar.setAttribute('data-tm-ui', '1');
    bar.className = 'tm-bp-turn-bar';

    if (hasMultiOptions) {
      var allOptionTexts = parsedOptions.map(function (o) { return o.text; });
      parsedOptions.forEach(function (opt) {
        var optBtn = document.createElement('button');
        optBtn.type = 'button';
        optBtn.className = 'tm-bp-btn amber';
        optBtn.textContent = '🩹 Patch ' + opt.label + ' (Turn #' + (originIdx + 1) + ')';
        optBtn.title = opt.text.slice(0, 140);
        optBtn.onclick = function (e) {
          e.stopPropagation();
          if ((!activeOriginMeta || !activeOriginMeta.originalQuote) && effectiveOrigQuote) {
            setOriginBatch([{ turnIndex: originIdx, originalQuote: effectiveOrigQuote }]);
          }
          patchBackToOrigin(extractRawAnswerText(respBlock), optBtn, {
            selectedIndex: opt.index,
            selectedText: opt.text,
            allOptions: allOptionTexts
          });
        };
        bar.appendChild(optBtn);
      });
    } else if (effectiveOrigQuote && !alreadyApplied) {
      var targetCount = (hasActiveOrigin && Array.isArray(activeOriginMeta.targets) && activeOriginMeta.targets.length > 1 && activeOriginMeta.originTurnIndex === originIdx)
        ? (' (' + activeOriginMeta.targets.length + ' targets)')
        : '';

      var patchBtn = document.createElement('button');
      patchBtn.type = 'button';
      patchBtn.className = 'tm-bp-btn amber';
      patchBtn.textContent = '🩹 Patch Back to Origin (Turn #' + (originIdx + 1) + ')' + targetCount;

      patchBtn.onclick = function (e) {
        e.stopPropagation();
        if (!activeOriginMeta || activeOriginMeta.originTurnIndex !== originIdx || !activeOriginMeta.originalQuote) {
          setOriginBatch([{ turnIndex: originIdx, originalQuote: effectiveOrigQuote }]);
        }
        patchBackToOrigin(extractRawAnswerText(respBlock), patchBtn, null);
      };

      bar.appendChild(patchBtn);
    }

    var rescanBtn = document.createElement('button');
    rescanBtn.type = 'button';
    rescanBtn.className = 'tm-bp-btn scan';
    rescanBtn.textContent = '↻ Rescan';
    rescanBtn.title = 'Re-scan turn blocks for patched lines and updated statuses';
    rescanBtn.onclick = function (e) {
      e.stopPropagation();
      runManualRescan();
    };
    bar.appendChild(rescanBtn);

    var clearBtn = document.createElement('button');
    clearBtn.type = 'button';
    clearBtn.className = 'tm-bp-btn clear';
    clearBtn.textContent = '✕ Clear Patch';
    clearBtn.title = 'Clear patch mark for selected text (or latest/visible marks in chat)';
    clearBtn.onclick = function (e) {
      e.stopPropagation();
      clearSelectedOrTargetedPatch();
    };
    bar.appendChild(clearBtn);

    if (bar.children.length > 0) {
      respBlock.appendChild(bar);
    }
  }

  function refreshSinglePatchBlock(respBlock) {
    if (!respBlock) return;
    invalidateBlocksCache();
    respBlock.querySelectorAll('.tm-bp-turn-bar').forEach(function (oldBar) { oldBar.remove(); });
    var aiBlocks = getAssistantMessageBlocks();
    var idx = aiBlocks.indexOf(respBlock);
    if (idx === -1) return;
    if (activeOriginMeta && idx === activeOriginMeta.originTurnIndex) return;
    buildBarForBlock(respBlock, idx === aiBlocks.length - 1);
  }

  function findNearbyAssistantBlock(targetEl) {
    if (!targetEl) return null;
    var aiBlocks = getAssistantMessageBlocks();
    for (var i = 0; i < aiBlocks.length; i++) {
      if (aiBlocks[i].contains(targetEl)) return aiBlocks[i];
    }
    var row = getSingleTurnRowWrapper(targetEl);
    if (row) {
      var inside = row.querySelector('[data-element-id="ai-response"], [data-element-id="response-block"], [data-message-role="assistant"], .prose, .markdown-body');
      if (inside) return inside;
      var nextRow = row.nextElementSibling;
      if (nextRow) {
        for (var j = 0; j < aiBlocks.length; j++) {
          if (nextRow.contains(aiBlocks[j])) return aiBlocks[j];
        }
      }
    }
    return null;
  }

  function triggerSnappyPageRefresh(targetEl) {
    var block = findNearbyAssistantBlock(targetEl);
    clearTimeout(pageRefreshTimer);
    var runNow = function () {
      var target = block || getAssistantMessageBlocks(true).slice(-1)[0];
      if (target) refreshSinglePatchBlock(target);
    };
    if (window.requestAnimationFrame) window.requestAnimationFrame(runNow);
    else runNow();
    pageRefreshTimer = setTimeout(runNow, 90);
  }

  function injectActionBars() {
    var aiBlocks = getAssistantMessageBlocks();
    var latestIdx = aiBlocks.length - 1;
    if (latestIdx < 0) return;

    for (var i = 0; i < aiBlocks.length; i++) {
      var block = aiBlocks[i];
      if (activeOriginMeta && i === activeOriginMeta.originTurnIndex) {
        block.querySelectorAll('.tm-bp-turn-bar').forEach(function (oldBar) { oldBar.remove(); });
        continue;
      }
      buildBarForBlock(block, i === latestIdx);
    }
  }

  function scheduleSafeRun(delayMs) {
    clearTimeout(observerTimer);
    observerTimer = setTimeout(function () {
      if (isApplyingIndicators || isMacroRunning) return;
      invalidateBlocksCache();
      ensureStyle();
      syncEditorBodyFlag();
      injectActionBars();
    }, typeof delayMs === 'number' ? delayMs : 40);
  }

  window.TMBranchPatcher = {
    setOriginBatch: setOriginBatch,
    appendToLastPrompt: appendToLastPromptBranch,
    patchBackToOrigin: patchBackToOrigin,
    findAssistantTurnIndexForNode: findAssistantTurnIndexForNode,
    getActiveOrigin: function () { return activeOriginMeta; },
    setBranchAppendMode: setBranchAppendMode,
    isBranchAppendMode: isBranchAppendMode,
    clearSelectedPatch: clearSelectedOrTargetedPatch,
    rescan: runManualRescan
  };

  function boot() {
    invalidateBlocksCache();
    ensureStyle();
    syncEditorBodyFlag();
    injectActionBars();
    applyPatchedIndicators();
  }

  boot();
  setTimeout(boot, 500);

  document.addEventListener('click', function (e) {
    var btn = e.target && e.target.closest ? e.target.closest('button') : null;
    if (!btn || btn.closest('#tm-ext-stylelinter-popover, #tm-ext-stylelinter-drawer, .tm-bp-turn-bar')) return;
    var label = ((btn.getAttribute('aria-label') || '') + ' ' + (btn.title || '') + ' ' + (btn.textContent || '')).toLowerCase();
    var pagerScope = btn.parentElement ? (btn.parentElement.textContent || '') : '';
    if (/[<>]|\b\d+\s*\/\s*\d+\b|\[\d+\s*\/\s*\d+\]/.test(pagerScope) || /\b(prev|previous|next)\b/.test(label)) {
      triggerSnappyPageRefresh(btn);
    }
  }, true);

  if (window.TMCore && typeof window.TMCore.onDomChange === 'function') {
    window.TMCore.onDomChange('tm-branch-patcher', function () {
      scheduleSafeRun(60);
    }, { debounce: 250, pauseDuringStream: true });
    window.TMCore.onChatChange('tm-branch-patcher', function () {
      invalidateBlocksCache();
      setTimeout(boot, 180);
    });
  } else {
    var domObserver = new MutationObserver(function (mutations) {
      if (isApplyingIndicators || isMacroRunning) return;
      var onlyOwnChanges = mutations.every(function (m) {
        var t = m.target && m.target.nodeType === 1 ? m.target : (m.target && m.target.parentElement);
        return !!(t && t.closest('.tm-bp-patched-pill, .tm-bp-original-text, .tm-bp-turn-bar, .tm-bp-preview-actions, em.tm-bp-patched-italic, [data-tm-ui="1"]'));
      });
      if (onlyOwnChanges) return;
      scheduleSafeRun(120);
    });
    if (document.body) domObserver.observe(document.body, { childList: true, subtree: true });
  }
  document.addEventListener('focusin', function () { scheduleSafeRun(80); }, true);
  document.addEventListener('focusout', function () { scheduleSafeRun(120); }, true);
})();