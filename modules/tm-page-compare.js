(function () {
  'use strict';

  if (
    window.location.search.indexOf('tm_safe=1') !== -1 ||
    localStorage.getItem('tm_ext_disable') === '1'
  ) {
    return;
  }

  var Core = window.TMCore;
  var STYLE_ID = 'tm-split-style';
  var TOPBAR_ID = 'tm-split-topbar';
  var FRAMES_WRAP_ID = 'tm-split-frames-wrap';
  var LEFT_ARROW_ID = 'tm-split-edge-left';
  var RIGHT_ARROW_ID = 'tm-split-edge-right';
  var HOST_CLASS = 'tm-split-host-active';
  var BACKUP_KEY = 'tm_pc_last_delete_backup_v1';

  /* Live Split State */
  var splitActive = false;
  var activeTurnIdx = 1;
  var totalPages = 2;
  var numCols = 2; // 2 or 3
  var linkedMode = true; // true = Sequential Pages (1, 2, 3...) + locked column arrows + big far-edge arrows
  var diffMode = false; // live sentence/phrase diff highlights across columns
  var syncScrollMode = false; // live synced scrolling across columns
  var isSyncingScroll = false;
  var scrollCleanupFns = [];
  var ancestorPathPrefix = ''; // e.g. "1:9,2:1" when splitting a follow-up turn > 1
  var diffRefreshTimer = null;
  var windowStartPage = 1;
  var paneIframes = []; // [iframe2] or [iframe2, iframe3]
  var chatResizeObs = null;

  var ICON_2_COLS = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2"/><line x1="12" y1="3" x2="12" y2="21"/></svg>';
  var ICON_3_COLS = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2"/><line x1="9" y1="3" x2="9" y2="21"/><line x1="15" y1="3" x2="15" y2="21"/></svg>';

  function isDeleteEnabled() {
    return !Core || typeof Core.isExperimentalDeleteEnabled !== 'function' || Core.isExperimentalDeleteEnabled();
  }

  function normSpaces(s) {
    return String(s || '').replace(/\s+/g, ' ').trim().toLowerCase();
  }

  function getMsgPlainContent(msg) {
    if (!msg) return '';
    var c = msg.content !== undefined ? msg.content : (msg.text !== undefined ? msg.text : '');
    if (typeof c === 'string') return c;
    if (Array.isArray(c)) {
      return c.map(function (part) {
        if (typeof part === 'string') return part;
        if (part && typeof part.text === 'string') return part.text;
        return '';
      }).filter(Boolean).join('\n');
    }
    return '';
  }

  function getActiveChatIdCandidatesFromUrl() {
    var ids = [];
    var h = window.location.hash || '';
    var p = window.location.pathname || '';
    var q = window.location.search || '';
    var m1 = h.match(/#chat=([^&]+)/i);
    if (m1 && m1[1]) ids.push(decodeURIComponent(m1[1]));
    var m2 = q.match(/[?&]chat=([^&]+)/i);
    if (m2 && m2[1]) ids.push(decodeURIComponent(m2[1]));
    var m3 = p.match(/\/chat\/([^/?#]+)/i);
    if (m3 && m3[1]) ids.push(decodeURIComponent(m3[1]));
    var out = [];
    ids.forEach(function (id) {
      if (!id) return;
      if (out.indexOf(id) === -1) out.push(id);
      if (id.indexOf('CHAT_') !== 0 && out.indexOf('CHAT_' + id) === -1) out.push('CHAT_' + id);
      if (id.indexOf('CHAT_') === 0 && out.indexOf(id.slice(5)) === -1) out.push(id.slice(5));
    });
    return out;
  }

  function extractProseNeedles(blockEl) {
    var needles = [];
    if (!blockEl) return needles;
    var paras = blockEl.querySelectorAll('p, li');
    for (var i = 0; i < paras.length; i++) {
      if (paras[i].closest('[data-tm-ui="1"], details, summary, button')) continue;
      var t = normSpaces(paras[i].textContent || '');
      if (t.length >= 24 && !/^thought for\b/i.test(t)) {
        needles.push(t.slice(0, 64));
        if (needles.length >= 3) break;
      }
    }
    if (!needles.length) {
      var full = normSpaces(Core ? Core.getCleanText(blockEl) : (blockEl.textContent || ''));
      full = full.replace(/^thought for [^.\n]{1,40}/i, '').trim();
      if (full.length >= 16) needles.push(full.slice(0, 64));
    }
    return needles;
  }

  /* =====================================================================
     PART 1: TRUE LIVE NATIVE TYPINGMIND SPLIT COLUMNS (2 OR 3 COLUMNS)
     - Column 1 is your actual live TypingMind view (left sidebar intact!)
     - Columns 2 & 3 are real live TypingMind iframes docked beside Column 1
     - Toggle between Linked (consecutive + big far-left/right arrows)
       and Independent (each column navigates any page freely)
     ===================================================================== */

  var SPLIT_CSS = [
    'body.' + HOST_CLASS + ' [data-element-id="chat-space-wrapper"],',
    'body.' + HOST_CLASS + ' main {',
    '  padding-right: var(--tm-split-right-w, 50vw) !important;',
    '  padding-top: 34px !important;',
    '  box-sizing: border-box !important;',
    '}',
    'html body.' + HOST_CLASS + ' [data-element-id="response-block"] {',
    '  padding-left: 48px !important;',
    '  padding-right: 48px !important;',
    '  max-width: 100% !important;',
    '  margin-left: auto !important;',
    '  margin-right: auto !important;',
    '  box-sizing: border-box !important;',
    '}',
    '@media (max-width: 1100px) {',
    '  html body.' + HOST_CLASS + ' .dynamic-chat-content-container { padding-left: 4px !important; padding-right: 4px !important; }',
    '  html body.' + HOST_CLASS + ' [data-element-id="chat-messages-container"] { padding-left: 4px !important; padding-right: 4px !important; }',
    '  html body.' + HOST_CLASS + ' [data-element-id="response-block"] { padding-left: 10px !important; padding-right: 10px !important; }',
    '  html body.' + HOST_CLASS + ' [data-element-id="response-block"]:has(> div.absolute) { padding-top: 36px !important; }',
    '  html body.' + HOST_CLASS + ' [data-element-id="response-block"] > div.absolute { left: 10px !important; top: 5px !important; transform: scale(0.82); transform-origin: top left; }',
    '}',
    '#' + TOPBAR_ID + ' {',
    '  position: fixed;',
    '  top: 0;',
    '  left: var(--tm-split-left, 0px);',
    '  right: 0;',
    '  height: 34px;',
    '  z-index: 9650;',
    '  background: #141418;',
    '  border-bottom: 1px solid rgba(56,189,248,0.4);',
    '  display: flex;',
    '  align-items: center;',
    '  justify-content: space-between;',
    '  padding: 0 10px;',
    '  gap: 8px;',
    '  font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;',
    '  color: #f4f4f5;',
    '  font-size: 11.5px;',
    '  box-sizing: border-box;',
    '}',
    '.tm-sp-grp { display: inline-flex; align-items: center; gap: 5px; flex-wrap: nowrap; }',
    '.tm-sp-btn { padding: 3px 8px; border-radius: 6px; border: 1px solid rgba(255,255,255,0.16); background: #27272a; color: #e4e4e7; font-size: 11px; font-weight: 600; cursor: pointer; white-space: nowrap; display: inline-flex; align-items: center; gap: 4px; }',
    '.tm-sp-btn:hover { background: #3f3f46; color: #fff; }',
    '.tm-sp-btn.active { background: rgba(56,189,248,0.22); border-color: rgba(56,189,248,0.65); color: #7dd3fc; }',
    '.tm-sp-btn.danger { background: rgba(239,68,68,0.16); border-color: rgba(248,113,113,0.45); color: #fca5a5; }',
    '#' + FRAMES_WRAP_ID + ' {',
    '  position: fixed;',
    '  top: 34px;',
    '  right: 0;',
    '  bottom: 0;',
    '  width: var(--tm-split-right-w, 50vw);',
    '  z-index: 9500;',
    '  display: flex;',
    '  background: #0f0f12;',
    '  border-left: 2px solid rgba(56,189,248,0.42);',
    '  box-sizing: border-box;',
    '}',
    '.tm-split-iframe {',
    '  flex: 1 1 0;',
    '  width: 0;',
    '  height: 100%;',
    '  border: none;',
    '  border-left: 2px solid rgba(255,255,255,0.14);',
    '  background: #141418;',
    '}',
    '.tm-split-iframe:first-child { border-left: none; }',
    '.tm-split-edge-arrow {',
    '  position: fixed;',
    '  top: 50%;',
    '  transform: translateY(-50%);',
    '  z-index: 9700;',
    '  width: 36px;',
    '  height: 96px;',
    '  border-radius: 10px;',
    '  border: 1.5px solid #38bdf8;',
    '  background: rgba(14, 165, 233, 0.32);',
    '  color: #ffffff;',
    '  font-size: 30px;',
    '  font-weight: 700;',
    '  line-height: 1;',
    '  cursor: pointer;',
    '  display: flex;',
    '  align-items: center;',
    '  justify-content: center;',
    '  backdrop-filter: blur(6px);',
    '  box-shadow: 0 6px 24px rgba(0,0,0,0.65);',
    '  transition: background-color 0.14s, opacity 0.14s, transform 0.12s;',
    '  user-select: none;',
    '}',
    '.tm-split-edge-arrow:hover:not(:disabled) { background: rgba(2,132,199,0.92); color: #fff; border-color: #bae6fd; transform: translateY(-50%) scale(1.04); }',
    '.tm-split-edge-arrow:disabled { opacity: 0.24; cursor: default; border-color: rgba(255,255,255,0.2); background: rgba(24,24,27,0.55); }',
    '#' + LEFT_ARROW_ID + ' { left: calc(var(--tm-split-left, 0px) + 8px); }',
    '#' + RIGHT_ARROW_ID + ' { right: 16px; }'
  ].join('\n');

  function ensureStyle() {
    if (!document.head || document.getElementById(STYLE_ID)) return;
    var s = document.createElement('style');
    s.id = STYLE_ID;
    s.textContent = SPLIT_CSS;
    if (Core) Core.markUI(s);
    document.head.appendChild(s);
  }

  function buildChildPaneUrl(paneNum, turnIdx, targetPage) {
    var cleanSearch = (window.location.search || '')
      .replace(/([?&])tm_split_(?:pane|turn|page|linked|path|book|mbook)=[^&]*(&?)/g, function (_m, p1, p2) {
        return p1 === '?' && p2 ? '?' : (p2 ? p1 : '');
      })
      .replace(/\?$/, '');
    var sep = cleanSearch ? '&' : '?';
    var fullPath = ancestorPathPrefix
      ? (ancestorPathPrefix + ',' + turnIdx + ':' + targetPage)
      : (turnIdx + ':' + targetPage);
    var inBook = !!(window.TMTurnFolder && typeof window.TMTurnFolder.isBookReadMode === 'function' && window.TMTurnFolder.isBookReadMode());
    var inMobBook = !!(inBook && document.body && document.body.classList.contains('tm-book-mobile'));
    return (
      window.location.origin +
      window.location.pathname +
      cleanSearch +
      sep +
      'tm_split_pane=' + paneNum +
      '&tm_split_turn=' + turnIdx +
      '&tm_split_page=' + targetPage +
      '&tm_split_path=' + encodeURIComponent(fullPath) +
      '&tm_split_linked=' + (linkedMode ? '1' : '0') +
      (inBook ? '&tm_split_book=1' : '') +
      (inMobBook ? '&tm_split_mbook=1' : '') +
      (window.location.hash || '')
    );
  }

  /* --- Capture-Level Synced Scrolling Across Host Column 1 & Live Child Iframes --- */
  function isValidChatScroller(el) {
    if (!el || el.nodeType !== 1) return false;
    if (el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.tagName === 'PRE') return false;
    if (el.closest && el.closest('[data-tm-ui="1"], [data-element-id="nav-sidebar-container"], [data-element-id="side-bar-background"], [data-element-id="sidebar"], [data-element-id="sidebar-container"]')) return false;
    if (el.clientHeight < 150) return false;
    return el.scrollHeight > el.clientHeight + 20;
  }

  function findScrollContainerInDoc(doc) {
    if (!doc) return null;
    if (doc.__tmLastRealScroller && doc.body && doc.body.contains(doc.__tmLastRealScroller) && isValidChatScroller(doc.__tmLastRealScroller)) {
      return doc.__tmLastRealScroller;
    }
    var midPart = doc.querySelector('[data-element-id="chat-space-middle-part"]');
    if (midPart && isValidChatScroller(midPart)) return midPart;
    var msgCont = doc.querySelector('[data-element-id="chat-messages-container"]');
    var cur = msgCont;
    while (cur && cur !== doc.body && cur !== doc.documentElement) {
      if (isValidChatScroller(cur)) return cur;
      cur = cur.parentElement;
    }
    var wrap = doc.querySelector('[data-element-id="chat-space-background"]') || doc.querySelector('[data-element-id="chat-space-wrapper"]') || doc.querySelector('main');
    if (wrap) {
      if (isValidChatScroller(wrap)) return wrap;
      var innerDivs = wrap.querySelectorAll('div');
      var best = null;
      var bestH = 0;
      for (var i = 0; i < innerDivs.length; i++) {
        var d = innerDivs[i];
        if (isValidChatScroller(d) && d.clientHeight > bestH) {
          best = d;
          bestH = d.clientHeight;
        }
      }
      if (best) return best;
    }
    return doc.scrollingElement || doc.documentElement;
  }

  function detachSyncScrollListeners() {
    scrollCleanupFns.forEach(function (fn) { try { fn(); } catch (e) {} });
    scrollCleanupFns = [];
  }

  function alignAllColumnsToActiveTurn() {
    var docs = [document];
    paneIframes.forEach(function (ifr) {
      try { if (ifr && ifr.contentDocument) docs.push(ifr.contentDocument); } catch (e) {}
    });

    if (activeTurnIdx <= 1) {
      docs.forEach(function (d) {
        var sc = findScrollContainerInDoc(d);
        if (sc) sc.scrollTop = 0;
        if (d.defaultView) d.defaultView.scrollTo(0, 0);
      });
      return;
    }

    if (Core && typeof Core.scrollToTurn === 'function') {
      Core.scrollToTurn(activeTurnIdx);
    }
    paneIframes.forEach(function (ifr) {
      try {
        if (ifr && ifr.contentWindow) {
          ifr.contentWindow.postMessage({ type: 'TM_SPLIT_SCROLL_TO_TURN', turnIdx: activeTurnIdx }, window.location.origin);
        }
      } catch (e) {}
    });
  }

  function attachSyncScrollListeners(alignNow) {
    detachSyncScrollListeners();
    if (!splitActive || !syncScrollMode) return;

    if (alignNow) {
      alignAllColumnsToActiveTurn();
    }

    var docs = [document];
    paneIframes.forEach(function (ifr) {
      try { if (ifr && ifr.contentDocument) docs.push(ifr.contentDocument); } catch (e) {}
    });

    function bindCapturedScroll(sourceDoc) {
      if (!sourceDoc) return;
      var onScroll = function (e) {
        if (!syncScrollMode || isSyncingScroll) return;
        var rawTarget = e.target;
        var sEl = (rawTarget === sourceDoc || rawTarget === sourceDoc.documentElement || rawTarget === sourceDoc.body)
          ? (sourceDoc.scrollingElement || sourceDoc.documentElement)
          : rawTarget;

        if (!sEl || (sEl !== sourceDoc.scrollingElement && sEl !== sourceDoc.documentElement && !isValidChatScroller(sEl))) {
          return;
        }
        sourceDoc.__tmLastRealScroller = sEl;

        var topPx = sEl.scrollTop;
        isSyncingScroll = true;
        docs.forEach(function (otherDoc) {
          if (otherDoc === sourceDoc) return;
          var oEl = findScrollContainerInDoc(otherDoc);
          if (!oEl) return;
          var oMax = Math.max(0, oEl.scrollHeight - oEl.clientHeight);
          oEl.scrollTop = Math.min(topPx, oMax);
        });
        if (window.requestAnimationFrame) {
          window.requestAnimationFrame(function () { isSyncingScroll = false; });
        } else {
          setTimeout(function () { isSyncingScroll = false; }, 16);
        }
      };

      /* Capture phase catches EVERY non-bubbling inner scroll container automatically! */
      sourceDoc.addEventListener('scroll', onScroll, true);
      scrollCleanupFns.push(function () {
        sourceDoc.removeEventListener('scroll', onScroll, true);
      });
    }

    docs.forEach(bindCapturedScroll);
  }

  function syncSplitGeometry() {
    if (!splitActive) return;
    /* Enforce 2-column cap on unfolded mobile / narrower screens (< 1100px) */
    if (window.innerWidth < 1100 && numCols === 3) {
      numCols = 2;
      rebuildChildIframes();
      renderTopbarAndArrows();
    }
    var chatWrap = document.querySelector('[data-element-id="chat-space-background"]') || document.querySelector('[data-element-id="chat-space-wrapper"]') || document.querySelector('main');
    var leftEdge = 0;
    if (chatWrap) {
      var r = chatWrap.getBoundingClientRect();
      if (r.left > 0 && r.left < window.innerWidth * 0.5) {
        leftEdge = Math.round(r.left);
      }
    }
    var availW = Math.max(360, window.innerWidth - leftEdge);
    var col1W = Math.floor(availW / numCols);
    var rightW = availW - col1W;
    document.documentElement.style.setProperty('--tm-split-left', leftEdge + 'px');
    document.documentElement.style.setProperty('--tm-split-right-w', rightW + 'px');
  }

  /* --- Live Diff Highlights Directly Inside Real TypingMind Columns --- */
  function clearDiffMarksInDoc(doc) {
    if (!doc) return;
    doc.querySelectorAll('mark.tm-split-diff-add, mark.tm-split-diff-rem').forEach(function (mk) {
      var p = mk.parentNode;
      if (!p) return;
      p.replaceChild(doc.createTextNode(mk.textContent || ''), mk);
      p.normalize();
    });
  }

  function clearAllLiveDiffs() {
    clearDiffMarksInDoc(document);
    paneIframes.forEach(function (ifr) {
      try { if (ifr && ifr.contentDocument) clearDiffMarksInDoc(ifr.contentDocument); } catch (e) {}
    });
  }

  function getAiBlockInDoc(doc, turnIdx) {
    if (!doc) return null;
    var root = doc.querySelector('[data-element-id="chat-space-wrapper"]') || doc.querySelector('main') || doc.body;
    if (!root) return null;
    var nodes = Array.from(root.querySelectorAll('[data-element-id="ai-response"], [data-element-id="response-block"], [data-message-role="assistant"]')).filter(function (el) {
      return !el.closest('[data-element-id="user-message"], [data-message-role="user"], [data-tm-ui="1"]');
    });
    var outer = nodes.filter(function (el) {
      return !nodes.some(function (other) { return other !== el && other.contains(el); });
    });
    return outer[turnIdx - 1] || null;
  }

  function extractSentenceSetFromBlock(blockEl) {
    var set = {};
    if (!blockEl) return set;
    var paras = blockEl.querySelectorAll('p, li');
    paras.forEach(function (p) {
      if (p.closest('[data-tm-ui="1"], details, summary, button')) return;
      var txt = (p.textContent || '').trim();
      txt.split(/(?<=[.!?])\s+/).forEach(function (s) {
        var norm = normSpaces(s);
        if (norm.length >= 6) set[norm] = true;
      });
    });
    return set;
  }

  function highlightDifferingSentencesInBlock(doc, blockEl, otherSentenceSet, markClass) {
    if (!doc || !blockEl) return;
    var paras = blockEl.querySelectorAll('p, li');
    paras.forEach(function (p) {
      if (p.closest('[data-tm-ui="1"], details, summary, button')) return;
      var walker = doc.createTreeWalker(p, NodeFilter.SHOW_TEXT, null);
      var textNodes = [];
      var tn;
      while ((tn = walker.nextNode())) {
        if (tn.nodeValue && tn.nodeValue.trim().length >= 4) textNodes.push(tn);
      }
      textNodes.forEach(function (node) {
        var parts = node.nodeValue.split(/((?<=[.!?])\s+)/);
        var anyDiff = false;
        var frag = doc.createDocumentFragment();
        parts.forEach(function (part) {
          var norm = normSpaces(part);
          if (norm.length >= 6 && !otherSentenceSet[norm]) {
            anyDiff = true;
            var mk = doc.createElement('mark');
            mk.className = markClass;
            mk.textContent = part;
            frag.appendChild(mk);
          } else {
            frag.appendChild(doc.createTextNode(part));
          }
        });
        if (anyDiff && node.parentNode) {
          node.parentNode.replaceChild(frag, node);
        }
      });
    });
  }

  function applyLiveDiffsAcrossColumns() {
    clearAllLiveDiffs();
    if (!splitActive || !diffMode) return;
    if (Core && typeof Core.ensureSplitFxStyle === 'function') Core.ensureSplitFxStyle();

    var col1Block = getAiBlockInDoc(document, activeTurnIdx);
    if (!col1Block) return;
    var col1Set = extractSentenceSetFromBlock(col1Block);

    var firstOtherSet = null;
    paneIframes.forEach(function (ifr) {
      try {
        var doc = ifr && ifr.contentDocument;
        if (!doc) return;
        if (ifr.contentWindow && ifr.contentWindow.TMCore && typeof ifr.contentWindow.TMCore.ensureSplitFxStyle === 'function') {
          ifr.contentWindow.TMCore.ensureSplitFxStyle();
        }
        var b = getAiBlockInDoc(doc, activeTurnIdx);
        if (!b) return;
        if (!firstOtherSet) firstOtherSet = extractSentenceSetFromBlock(b);
        highlightDifferingSentencesInBlock(doc, b, col1Set, 'tm-split-diff-add');
      } catch (e) {}
    });

    if (firstOtherSet) {
      highlightDifferingSentencesInBlock(document, col1Block, firstOtherSet, 'tm-split-diff-rem');
    }
  }

  function scheduleDiffRefresh(delayMs) {
    if (diffRefreshTimer) clearTimeout(diffRefreshTimer);
    if (!diffMode) return;
    diffRefreshTimer = setTimeout(applyLiveDiffsAcrossColumns, delayMs || 700);
  }

  function broadcastLinkedLockState() {
    if (!linkedMode && Core && typeof Core.cancelActiveStepper === 'function') {
      Core.cancelActiveStepper();
    }
    if (Core && typeof Core.setNativePagersLocked === 'function') {
      Core.setNativePagersLocked(linkedMode);
    }
    paneIframes.forEach(function (ifr) {
      try {
        if (ifr && ifr.contentWindow) {
          ifr.contentWindow.postMessage({ type: 'TM_SPLIT_SET_LINKED', linked: linkedMode }, window.location.origin);
        }
      } catch (e) {}
    });
  }

  function clampWindowStart() {
    var maxStart = Math.max(1, totalPages - numCols + 1);
    windowStartPage = Math.min(Math.max(1, windowStartPage), maxStart);
  }

  function syncLinkedPagesToAllColumns(swipeDir) {
    if (!splitActive) return;
    clampWindowStart();
    if (diffMode) clearAllLiveDiffs();

    if (swipeDir && Core && typeof Core.triggerSplitSwipeFx === 'function') {
      Core.triggerSplitSwipeFx(swipeDir);
    }

    /* Column 1 (native host TypingMind) -> windowStartPage */
    if (Core && typeof Core.stepNativeTurnToPage === 'function') {
      Core.stepNativeTurnToPage(activeTurnIdx, windowStartPage, function (ctrl) {
        if (ctrl && ctrl.totalPages > 1 && ctrl.totalPages !== totalPages) {
          totalPages = ctrl.totalPages;
          renderTopbarAndArrows();
        }
        if (Core.setNativePagersLocked) Core.setNativePagersLocked(linkedMode);
      });
    }

    /* Columns 2 & 3 (live TypingMind iframes) -> windowStartPage + 1, windowStartPage + 2 */
    paneIframes.forEach(function (ifr, idx) {
      var targetPg = Math.min(totalPages, windowStartPage + idx + 1);
      try {
        if (ifr && ifr.contentWindow) {
          ifr.contentWindow.postMessage({
            type: 'TM_SPLIT_GOTO_PAGE',
            turnIdx: activeTurnIdx,
            targetPage: targetPg,
            linked: linkedMode,
            dir: swipeDir || 0
          }, window.location.origin);
        }
      } catch (e) {}
    });

    broadcastLinkedLockState();
    renderTopbarAndArrows();
    if (diffMode) scheduleDiffRefresh(750);
  }

  function rebuildChildIframes() {
    var wrap = document.getElementById(FRAMES_WRAP_ID);
    if (!wrap) return;
    var needed = numCols - 1; // 1 iframe for 2 cols, 2 iframes for 3 cols

    /* Reuse existing iframes if count matches; add/remove cleanly when switching 2 <-> 3 cols */
    while (paneIframes.length > needed) {
      var rem = paneIframes.pop();
      if (rem && rem.parentNode) rem.parentNode.removeChild(rem);
    }

    clampWindowStart();
    while (paneIframes.length < needed) {
      var paneNum = paneIframes.length + 2; // 2 or 3
      var initPg = Math.min(totalPages, windowStartPage + (paneNum - 1));
      var ifr = document.createElement('iframe');
      ifr.className = 'tm-split-iframe';
      ifr.setAttribute('data-tm-split-pane', String(paneNum));
      ifr.src = buildChildPaneUrl(paneNum, activeTurnIdx, initPg);
      ifr.addEventListener('load', function () {
        if (syncScrollMode) setTimeout(function () { attachSyncScrollListeners(true); }, 900);
        if (diffMode) scheduleDiffRefresh(1100);
      });
      wrap.appendChild(ifr);
      paneIframes.push(ifr);
    }

    syncSplitGeometry();
  }

  function renderTopbarAndArrows() {
    if (!splitActive) return;
    clampWindowStart();

    var topbar = document.getElementById(TOPBAR_ID);
    if (topbar) {
      topbar.innerHTML = '';
      var leftGrp = document.createElement('div');
      leftGrp.className = 'tm-sp-grp';

      var endPage = Math.min(totalPages, windowStartPage + numCols - 1);
      var lbl = document.createElement('strong');
      lbl.textContent = linkedMode
        ? ('⫴ Turn #' + activeTurnIdx + ' • Pages ' + windowStartPage + '–' + endPage + ' of ' + totalPages)
        : ('⫴ Turn #' + activeTurnIdx + ' • Independent Mode');
      leftGrp.appendChild(lbl);

      var btn2 = document.createElement('button');
      btn2.type = 'button';
      btn2.className = 'tm-sp-btn' + (numCols === 2 ? ' active' : '');
      btn2.title = '2 Columns Side-by-Side';
      btn2.innerHTML = ICON_2_COLS;
      btn2.onclick = function () {
        if (numCols === 2) return;
        numCols = 2;
        rebuildChildIframes();
        if (linkedMode) syncLinkedPagesToAllColumns(0);
        else { renderTopbarAndArrows(); scheduleDiffRefresh(800); }
      };
      leftGrp.appendChild(btn2);

      /* Limit to 2 columns on unfolded mobile / narrower windows (< 1100px) */
      if (window.innerWidth >= 1100) {
        var btn3 = document.createElement('button');
        btn3.type = 'button';
        btn3.className = 'tm-sp-btn' + (numCols === 3 ? ' active' : '');
        btn3.title = '3 Columns Side-by-Side';
        btn3.innerHTML = ICON_3_COLS;
        btn3.onclick = function () {
          if (numCols === 3) return;
          numCols = 3;
          rebuildChildIframes();
          if (linkedMode) syncLinkedPagesToAllColumns(0);
          else { renderTopbarAndArrows(); scheduleDiffRefresh(800); }
        };
        leftGrp.appendChild(btn3);
      }

      var rightGrp = document.createElement('div');
      rightGrp.className = 'tm-sp-grp';

      var diffBtn = document.createElement('button');
      diffBtn.type = 'button';
      diffBtn.className = 'tm-sp-btn' + (diffMode ? ' active' : '');
      diffBtn.title = 'Highlight differing sentences across columns (Column 1 = baseline)';
      diffBtn.textContent = diffMode ? '🔍 Diffs: ON' : '🔍 Diffs';
      diffBtn.onclick = function () {
        diffMode = !diffMode;
        if (diffMode) applyLiveDiffsAcrossColumns();
        else clearAllLiveDiffs();
        renderTopbarAndArrows();
      };

      var syncScrollBtn = document.createElement('button');
      syncScrollBtn.type = 'button';
      syncScrollBtn.className = 'tm-sp-btn' + (syncScrollMode ? ' active' : '');
      syncScrollBtn.title = syncScrollMode
        ? 'Sync Scroll ON (click to unlink scrolling without resetting positions)'
        : 'Sync Scroll OFF (click to align all columns and scroll them together)';
      syncScrollBtn.textContent = syncScrollMode ? '🔗 Sync Scroll: ON' : '🔗 Sync Scroll';
      syncScrollBtn.onclick = function () {
        syncScrollMode = !syncScrollMode;
        if (syncScrollMode) attachSyncScrollListeners(true);
        else detachSyncScrollListeners();
        renderTopbarAndArrows();
      };

      var modeBtn = document.createElement('button');
      modeBtn.type = 'button';
      modeBtn.className = 'tm-sp-btn' + (linkedMode ? ' active' : '');
      modeBtn.title = linkedMode
        ? 'Sequential Pages: Columns stay strictly 1, 2, 3… controlled by big ‹ › edge arrows. Click for Independent mode.'
        : 'Independent: Every column navigates freely on its own. Click to switch back to Sequential Pages.';
      modeBtn.textContent = linkedMode ? '📑 Sequential Pages' : '🔓 Independent';
      modeBtn.onclick = function () {
        linkedMode = !linkedMode;
        if (linkedMode) syncLinkedPagesToAllColumns(0);
        else {
          broadcastLinkedLockState();
          renderTopbarAndArrows();
        }
      };

      var exitBtn = document.createElement('button');
      exitBtn.type = 'button';
      exitBtn.className = 'tm-sp-btn danger';
      exitBtn.textContent = '✕ Exit Split';
      exitBtn.onclick = closeLiveSplit;

      rightGrp.appendChild(syncScrollBtn);
      rightGrp.appendChild(diffBtn);
      rightGrp.appendChild(modeBtn);
      rightGrp.appendChild(exitBtn);

      topbar.appendChild(leftGrp);
      topbar.appendChild(rightGrp);
    }

    /* Big Far-Left & Far-Right Edge Arrows (ALWAYS visible in Sequential Pages mode!) */
    var leftArr = document.getElementById(LEFT_ARROW_ID);
    var rightArr = document.getElementById(RIGHT_ARROW_ID);

    if (linkedMode && totalPages > 1) {
      if (!leftArr) {
        leftArr = document.createElement('button');
        leftArr.id = LEFT_ARROW_ID;
        leftArr.type = 'button';
        leftArr.className = 'tm-split-edge-arrow';
        leftArr.textContent = '‹';
        leftArr.title = 'Previous page set (shifts all columns left by 1 page)';
        if (Core) Core.markUI(leftArr);
        leftArr.onclick = function () {
          if (windowStartPage > 1) {
            windowStartPage--;
            syncLinkedPagesToAllColumns(-1);
          }
        };
        document.body.appendChild(leftArr);
      }
      if (!rightArr) {
        rightArr = document.createElement('button');
        rightArr.id = RIGHT_ARROW_ID;
        rightArr.type = 'button';
        rightArr.className = 'tm-split-edge-arrow';
        rightArr.textContent = '›';
        rightArr.title = 'Next page set (shifts all columns right by 1 page)';
        if (Core) Core.markUI(rightArr);
        rightArr.onclick = function () {
          var maxStart = Math.max(1, totalPages - numCols + 1);
          if (windowStartPage < maxStart) {
            windowStartPage++;
            syncLinkedPagesToAllColumns(1);
          }
        };
        document.body.appendChild(rightArr);
      }
      leftArr.disabled = windowStartPage <= 1;
      rightArr.disabled = windowStartPage >= Math.max(1, totalPages - numCols + 1);
    } else {
      if (leftArr) leftArr.remove();
      if (rightArr) rightArr.remove();
    }
  }

  function closeLiveSplit() {
    detachSyncScrollListeners();
    syncScrollMode = false;
    clearAllLiveDiffs();
    diffMode = false;
    splitActive = false;
    ancestorPathPrefix = '';
    paneIframes = [];
    if (Core && typeof Core.cancelActiveStepper === 'function') {
      Core.cancelActiveStepper();
    }
    if (Core && typeof Core.setNativePagersLocked === 'function') {
      Core.setNativePagersLocked(false);
    }
    var splitComposerBtn = document.getElementById('tm-hub-split-composer-btn');
    if (splitComposerBtn) splitComposerBtn.classList.remove('active');
    if (document.body) document.body.classList.remove(HOST_CLASS);
    [TOPBAR_ID, FRAMES_WRAP_ID, LEFT_ARROW_ID, RIGHT_ARROW_ID].forEach(function (id) {
      var el = document.getElementById(id);
      if (el) el.remove();
    });
    if (chatResizeObs) {
      try { chatResizeObs.disconnect(); } catch (e) {}
      chatResizeObs = null;
    }
    if (Core && typeof Core.releaseRightPane === 'function') {
      Core.releaseRightPane('pageSplit');
    }
  }

  function detectBestPagedTurn() {
    var aiBlocks = Core ? Core.getAssistantBlocks() : [];
    var totalTurns = Math.max(1, aiBlocks.length);
    var bestTurn = 1;
    var bestCtrl = null;
    for (var i = totalTurns; i >= 1; i--) {
      var c = (Core && typeof Core.findNativePagerForTurn === 'function') ? Core.findNativePagerForTurn(i) : null;
      if (c && c.totalPages > 1) {
        bestTurn = i;
        bestCtrl = c;
        /* Prefer a paged turn that is currently visible on screen */
        var blk = aiBlocks[i - 1];
        if (blk) {
          var r = blk.getBoundingClientRect();
          if (r.bottom > 80 && r.top < window.innerHeight - 80) {
            return { turnIdx: i, ctrl: c };
          }
        }
      }
    }
    return { turnIdx: bestTurn, ctrl: bestCtrl };
  }

  function openLiveSplit(turnIdx) {
    /* Don't allow nested splits inside a child split iframe */
    if (Core && Core.isSplitChild) {
      if (Core) Core.showToast('Already inside a live split column.', 2000);
      return;
    }
    if (window.innerWidth < 640) {
      if (Core) Core.showToast('Unfold or widen screen to use Split Columns.', 2400);
      return;
    }
    if (splitActive) {
      closeLiveSplit();
      return;
    }

    ensureStyle();
    var ctrl = null;
    if (turnIdx) {
      activeTurnIdx = turnIdx;
      ctrl = (Core && typeof Core.findNativePagerForTurn === 'function') ? Core.findNativePagerForTurn(activeTurnIdx) : null;
    } else {
      var found = detectBestPagedTurn();
      activeTurnIdx = found.turnIdx;
      ctrl = found.ctrl;
    }

    totalPages = ctrl ? ctrl.totalPages : 1;
    var currentPg = ctrl ? ctrl.curPage : 1;
    numCols = (window.innerWidth >= 1360 && totalPages >= 3) ? 3 : 2;
    linkedMode = totalPages > 1;
    diffMode = false;
    syncScrollMode = false;

    /* Capture ancestor branch pages (Turns 1..activeTurnIdx-1) so follow-up splits stay on the exact same branch */
    var ancParts = [];
    for (var k = 1; k < activeTurnIdx; k++) {
      var ancCtrl = (Core && typeof Core.findNativePagerForTurn === 'function') ? Core.findNativePagerForTurn(k) : null;
      if (ancCtrl && ancCtrl.totalPages > 1) {
        ancParts.push(k + ':' + ancCtrl.curPage);
      }
    }
    ancestorPathPrefix = ancParts.join(',');

    /* Sequential Pages starts cleanly at 1, 2, 3... (or 1, 2) */
    windowStartPage = 1;

    if (Core && typeof Core.claimRightPane === 'function') {
      Core.claimRightPane('pageSplit');
    }

    splitActive = true;
    if (document.body) document.body.classList.add(HOST_CLASS);
    var splitComposerBtn = document.getElementById('tm-hub-split-composer-btn');
    if (splitComposerBtn) splitComposerBtn.classList.add('active');

    var topbar = document.createElement('div');
    topbar.id = TOPBAR_ID;
    if (Core) Core.markUI(topbar);
    document.body.appendChild(topbar);

    var framesWrap = document.createElement('div');
    framesWrap.id = FRAMES_WRAP_ID;
    if (Core) Core.markUI(framesWrap);
    document.body.appendChild(framesWrap);

    syncSplitGeometry();
    rebuildChildIframes();
    renderTopbarAndArrows();
    broadcastLinkedLockState();

    /* Step Host Column 1 to Page 1 cleanly so columns display sequentially: 1 | 2 | 3 */
    if (linkedMode && currentPg !== windowStartPage && Core && typeof Core.stepNativeTurnToPage === 'function') {
      Core.stepNativeTurnToPage(activeTurnIdx, windowStartPage, function () {
        if (linkedMode && Core.setNativePagersLocked) Core.setNativePagersLocked(true);
        if (activeTurnIdx > 1 && Core.scrollToTurn) Core.scrollToTurn(activeTurnIdx);
      });
    } else if (activeTurnIdx > 1 && Core && typeof Core.scrollToTurn === 'function') {
      Core.scrollToTurn(activeTurnIdx);
    }

    /* Watch left sidebar open/close so columns resize automatically without ever hiding the sidebar! */
    var chatWrap = document.querySelector('[data-element-id="chat-space-background"]') || document.querySelector('[data-element-id="chat-space-wrapper"]') || document.querySelector('main');
    if (window.ResizeObserver && chatWrap) {
      chatResizeObs = new ResizeObserver(function () { syncSplitGeometry(); });
      chatResizeObs.observe(chatWrap);
    }
    window.addEventListener('resize', syncSplitGeometry);
  }

  /* Yield cleanly if user switches to Side Writer Dock or Style Linter Sidebar */
  if (Core && typeof Core.registerRightPane === 'function') {
    Core.registerRightPane('pageSplit', function () {
      if (splitActive) closeLiveSplit();
    });
  }

  if (Core && typeof Core.onChatChange === 'function') {
    Core.onChatChange('tm-live-split', function () {
      if (splitActive) closeLiveSplit();
    });
  }

  /* =====================================================================
     PART 2: GUARDED SINGLE-PAGE DELETE (TypingMind `threads[]` Schema) & UNDO
     ===================================================================== */
  function extractPlainContent(c) {
    if (!c) return '';
    if (typeof c === 'string') return c;
    if (Array.isArray(c)) {
      return c.map(function (part) {
        if (typeof part === 'string') return part;
        if (part && typeof part.text === 'string') return part.text;
        return '';
      }).filter(Boolean).join('\n');
    }
    if (typeof c === 'object' && typeof c.text === 'string') return c.text;
    return '';
  }

  function readChatRecordFromKeyval(chatKeyInDB, callback) {
    if (!window.indexedDB) { callback({ error: 'Browser database unavailable.' }); return; }
    var req = window.indexedDB.open('keyval-store');
    req.onerror = function () { callback({ error: 'Could not open TypingMind storage.' }); };
    req.onsuccess = function (e) {
      try {
        var db = e.target.result;
        if (!db.objectStoreNames.contains('keyval')) { callback({ error: 'TypingMind chat store not found.' }); return; }
        var tx = db.transaction('keyval', 'readonly');
        var g = tx.objectStore('keyval').get(chatKeyInDB);
        g.onsuccess = function () {
          if (!g.result || typeof g.result !== 'object') { callback({ error: 'Chat record not found.' }); return; }
          callback({ error: '', key: chatKeyInDB, chatObj: g.result });
        };
        g.onerror = function () { callback({ error: 'Could not read chat record.' }); };
      } catch (err) {
        callback({ error: 'Storage read error: ' + err.message });
      }
    };
  }

  function writeChatRecordToKeyval(chatKeyInDB, updatedChat, callback) {
    var req = window.indexedDB.open('keyval-store');
    req.onerror = function () { callback('Could not open TypingMind storage for writing.'); };
    req.onsuccess = function (e) {
      try {
        var db = e.target.result;
        var tx = db.transaction('keyval', 'readwrite');
        tx.objectStore('keyval').put(updatedChat, chatKeyInDB);
        tx.oncomplete = function () { callback(''); };
        tx.onerror = function () { callback('IndexedDB write transaction failed.'); };
      } catch (err) {
        callback('Delete write failed: ' + err.message);
      }
    };
  }

  function locateActiveChatRecord(blockEl, callback) {
    var needles = extractProseNeedles(blockEl);
    var urlChatIds = getActiveChatIdCandidatesFromUrl();
    if (!window.indexedDB) { callback({ error: 'Browser database unavailable.' }); return; }

    var req = window.indexedDB.open('keyval-store');
    req.onerror = function () { callback({ error: 'Could not open TypingMind storage.' }); };
    req.onsuccess = function (e) {
      try {
        var db = e.target.result;
        if (!db.objectStoreNames.contains('keyval')) { callback({ error: 'TypingMind chat store not found.' }); return; }
        var tx = db.transaction('keyval', 'readonly');
        var store = tx.objectStore('keyval');
        var directHits = [];
        urlChatIds.forEach(function (cid) {
          var g = store.get(cid);
          g.onsuccess = function () {
            if (g.result && typeof g.result === 'object') directHits.push({ key: cid, val: g.result });
          };
        });

        tx.oncomplete = function () {
          var validDirect = directHits.find(function (h) { return Array.isArray(h.val.messages) || !!h.val.messageMap; });
          if (validDirect) {
            callback({ error: '', key: validDirect.key, chatObj: validDirect.val, needles: needles });
            return;
          }
          var tx2 = db.transaction('keyval', 'readonly');
          var st2 = tx2.objectStore('keyval');
          var keysReq = st2.getAllKeys();
          var valsReq = st2.getAll();
          tx2.oncomplete = function () {
            var keys = keysReq.result || [];
            var vals = valsReq.result || [];
            var bestIdx = -1;
            var bestScore = 0;
            for (var i = 0; i < vals.length; i++) {
              var v = vals[i];
              if (!v || typeof v !== 'object') continue;
              var msgList = Array.isArray(v.messages) ? v.messages : (v.messageMap ? Object.values(v.messageMap) : null);
              if (!msgList || !msgList.length) continue;
              var score = 0;
              for (var j = 0; j < msgList.length; j++) {
                var low = normSpaces(getMsgPlainContent(msgList[j]));
                for (var n = 0; n < needles.length; n++) {
                  if (low.indexOf(needles[n]) !== -1) score += 3;
                }
              }
              if (score > bestScore) { bestScore = score; bestIdx = i; }
            }
            if (bestIdx === -1) { callback({ error: 'Could not locate this chat in TypingMind storage.' }); return; }
            callback({ error: '', key: keys[bestIdx], chatObj: vals[bestIdx], needles: needles });
          };
        };
      } catch (err) {
        callback({ error: 'Storage read error: ' + err.message });
      }
    };
  }

  function analyzeActiveTurnForDelete(chatObj, turnIdx, needles) {
    if (!chatObj || !Array.isArray(chatObj.messages) || !chatObj.messages.length) {
      return { error: 'Chat message list not found.' };
    }
    var msgs = chatObj.messages;

    /* 1. Locate the active assistant message matching this blockEl (or turnIdx-th assistant) */
    var aiIdx = -1;
    var bestSc = 0;
    var aiIndices = [];
    for (var i = 0; i < msgs.length; i++) {
      var m = msgs[i];
      if (!m || m.role !== 'assistant') continue;
      aiIndices.push(i);
      var low = normSpaces(getMsgPlainContent(m));
      var sc = 0;
      for (var n = 0; n < needles.length; n++) {
        if (needles[n] && low.indexOf(needles[n]) !== -1) sc += 2;
      }
      if (sc > bestSc) { bestSc = sc; aiIdx = i; }
    }
    if (aiIdx === -1 && turnIdx >= 1 && aiIndices[turnIdx - 1] !== undefined) {
      aiIdx = aiIndices[turnIdx - 1];
    }

    /* 2. Locate the paired user prompt message right before aiIdx (or turnIdx-th user message) */
    var userIdx = -1;
    if (aiIdx > 0) {
      for (var u = aiIdx - 1; u >= 0; u--) {
        if (msgs[u] && msgs[u].role === 'user') { userIdx = u; break; }
      }
    }
    if (userIdx === -1) {
      var userIndices = [];
      for (var k = 0; k < msgs.length; k++) {
        if (msgs[k] && msgs[k].role === 'user') userIndices.push(k);
      }
      if (turnIdx >= 1 && userIndices[turnIdx - 1] !== undefined) userIdx = userIndices[turnIdx - 1];
    }

    var userMsg = userIdx !== -1 ? msgs[userIdx] : null;
    var aiMsg = aiIdx !== -1 ? msgs[aiIdx] : null;

    /* 3. Determine which message owns the sibling `threads[]` array */
    var holderKind = '';
    var holderIdx = -1;
    var holderMsg = null;

    if (userMsg && Array.isArray(userMsg.threads) && userMsg.threads.length >= 1) {
      holderKind = 'user_threads';
      holderIdx = userIdx;
      holderMsg = userMsg;
    } else if (aiMsg && Array.isArray(aiMsg.threads) && aiMsg.threads.length >= 1) {
      holderKind = 'assistant_threads';
      holderIdx = aiIdx;
      holderMsg = aiMsg;
    } else {
      return { error: 'Single page only (no alternate threads attached to this turn).' };
    }

    var totalPagesInDB = 1 + holderMsg.threads.length;
    var lastTurnMsgIdx = aiIdx !== -1 ? aiIdx : userIdx;
    var downstreamCount = Math.max(0, msgs.length - (lastTurnMsgIdx + 1));

    return {
      error: '',
      holderKind: holderKind,
      holderIdx: holderIdx,
      userIdx: userIdx,
      aiIdx: aiIdx,
      totalPages: totalPagesInDB,
      downstreamCount: downstreamCount,
      promptText: userMsg ? getMsgPlainContent(userMsg) : '',
      assistantText: aiMsg ? getMsgPlainContent(aiMsg) : '',
      fingerprint: {
        aiUuid: aiMsg && aiMsg.uuid ? String(aiMsg.uuid) : '',
        aiId: aiMsg && aiMsg.id ? String(aiMsg.id) : '',
        aiNorm: normSpaces(aiMsg ? getMsgPlainContent(aiMsg) : '').slice(0, 180),
        promptNorm: normSpaces(userMsg ? getMsgPlainContent(userMsg) : '').slice(0, 180)
      }
    };
  }

  function findMatchingInactiveThreadIndex(threads, fp) {
    if (!Array.isArray(threads) || !threads.length) return { idx: -1, score: 0, downstream: 0 };
    var bestIdx = -1;
    var bestScore = 0;
    var bestDownstream = 0;

    for (var i = 0; i < threads.length; i++) {
      var th = threads[i];
      if (!th || typeof th !== 'object') continue;
      var thMsgs = Array.isArray(th.messages) ? th.messages : [];
      var thAi = thMsgs.find(function (m) { return m && m.role === 'assistant'; }) || thMsgs[0] || null;
      var sc = 0;

      if (thAi) {
        if (fp.aiUuid && thAi.uuid && String(thAi.uuid) === fp.aiUuid) sc += 1000;
        if (fp.aiId && thAi.id && String(thAi.id) === fp.aiId) sc += 900;
        if (fp.aiNorm) {
          var thAiNorm = normSpaces(getMsgPlainContent(thAi)).slice(0, 180);
          if (thAiNorm && thAiNorm === fp.aiNorm) sc += 400;
          else if (thAiNorm && (thAiNorm.indexOf(fp.aiNorm.slice(0, 80)) !== -1 || fp.aiNorm.indexOf(thAiNorm.slice(0, 80)) !== -1)) sc += 200;
        }
      }
      if (fp.promptNorm && th.userMessageContent !== undefined) {
        var thPrNorm = normSpaces(extractPlainContent(th.userMessageContent)).slice(0, 180);
        if (thPrNorm && thPrNorm === fp.promptNorm) sc += 120;
      }

      if (sc > bestScore) {
        bestScore = sc;
        bestIdx = i;
        bestDownstream = Math.max(0, thMsgs.length - 1);
      }
    }
    return { idx: bestIdx, score: bestScore, downstream: bestDownstream };
  }

  function finishDeleteReload(pageNum) {
    if (Core) Core.showToast('🗑️ Deleted Page ' + pageNum + ' — reloading chat...', 2200);
    setTimeout(function () {
      try {
        if (Core && Core.isSplitChild && window.top && window.top.location) {
          window.top.location.reload();
          return;
        }
      } catch (e) {}
      window.location.reload();
    }, 350);
  }

  function confirmAndDeletePage(turnIdx, pageNum, blockEl) {
    if (!isDeleteEnabled()) {
      if (Core) Core.showToast('Enable Single-Page Delete inside 🧩 Hub → Settings first.', 3000);
      return;
    }

    locateActiveChatRecord(blockEl, function (loc) {
      if (loc.error) {
        alert('Could not locate this chat in browser storage: ' + loc.error);
        return;
      }
      var info = analyzeActiveTurnForDelete(loc.chatObj, turnIdx, loc.needles || []);
      if (info.error) {
        alert('Could not locate multiple sibling pages in browser storage: ' + info.error);
        return;
      }
      if (info.downstreamCount > 0) {
        alert(
          '⚠️ Safety Lock: Page ' + pageNum + ' has ' + info.downstreamCount +
          ' later message(s) below it.\n\n' +
          'Single-Page Delete is blocked on branches with follow-up turns so you never lose later story chapters.'
        );
        return;
      }

      var modelName = (Core && Core.getModelForTurn(turnIdx, pageNum)) || 'Unknown';
      var previewPrompt = (info.promptText || '').replace(/\s+/g, ' ').slice(0, 110);
      var previewAns = (info.assistantText || '').replace(/\s+/g, ' ').slice(0, 140);
      var scopeNote = info.holderKind === 'user_threads'
        ? 'BOTH this page\'s prompt AND its paired AI reply'
        : 'this regenerated AI reply (keeping the shared prompt for the other pages)';

      if (!window.confirm(
        '🗑️ Delete Page ' + pageNum + ' of ' + info.totalPages + '?\n\n' +
        '• Model: ' + modelName + '\n' +
        '• Status: 🍂 Dead-end leaf (0 replies below)\n' +
        '• Action: Removes ' + scopeNote + '.\n\n' +
        (previewPrompt ? ('Prompt: "' + previewPrompt + '…"\n') : '') +
        'Answer: "' + previewAns + '…"\n\n' +
        'An automatic Undo Backup is saved in 🧩 Hub → Settings before deleting, and the page will reload.'
      )) return;

      /* Save automatic full Undo Backup before making any change */
      try {
        localStorage.setItem(BACKUP_KEY, JSON.stringify({
          savedAt: Date.now(),
          chatKeyInDB: loc.key,
          deletedPage: pageNum,
          chatSnapshot: loc.chatObj
        }));
      } catch (e) {}

      /* Strategy 1 (Zero-Format-Risk Native Switch):
         Click TypingMind's own < (or >) pager button once so TypingMind itself
         moves the target page into `threads[]` and promotes the neighbor page cleanly.
         Then splice ONLY that 1 inactive entry out of `threads[]`! */
      var pager = (Core && typeof Core.findNativePagerForTurn === 'function')
        ? Core.findNativePagerForTurn(turnIdx)
        : null;
      var switchBtn = null;
      if (pager) {
        if (pager.curPage > 1 && pager.prevBtn && !pager.prevBtn.disabled) switchBtn = pager.prevBtn;
        else if (pager.nextBtn && !pager.nextBtn.disabled) switchBtn = pager.nextBtn;
      }

      function runDirectPromotionFallback() {
        var fresh = JSON.parse(JSON.stringify(loc.chatObj));
        var holder = fresh.messages && fresh.messages[info.holderIdx];
        if (!holder || !Array.isArray(holder.threads) || !holder.threads.length) {
          alert('Delete aborted safely: sibling threads could not be verified.');
          return;
        }
        var promoteIdx = Math.max(0, holder.threads.length - 1);
        var promoted = holder.threads.splice(promoteIdx, 1)[0];
        if (info.holderKind === 'user_threads') {
          if (promoted.userMessageContent !== undefined) {
            if (typeof holder.content === 'string' && Array.isArray(promoted.userMessageContent)) {
              var plain = extractPlainContent(promoted.userMessageContent);
              holder.content = plain || promoted.userMessageContent;
            } else {
              holder.content = promoted.userMessageContent;
            }
          }
          if (promoted.userMessageOutputSettings !== undefined) {
            holder.outputSettings = promoted.userMessageOutputSettings;
          }
          if (promoted.createdAt !== undefined) holder.createdAt = promoted.createdAt;
          fresh.messages = fresh.messages.slice(0, info.holderIdx + 1).concat(Array.isArray(promoted.messages) ? promoted.messages : []);
        } else {
          var repMsgs = Array.isArray(promoted.messages) && promoted.messages.length ? promoted.messages : [promoted];
          fresh.messages = fresh.messages.slice(0, info.holderIdx).concat(repMsgs);
        }
        fresh.updatedAt = new Date();
        writeChatRecordToKeyval(loc.key, fresh, function (wErr) {
          if (wErr) { alert(wErr); return; }
          finishDeleteReload(pageNum);
        });
      }

      if (!switchBtn) {
        runDirectPromotionFallback();
        return;
      }

      /* Temporarily unlock native pagers if Sequential Split mode had them locked */
      if (Core && typeof Core.setNativePagersLocked === 'function') {
        Core.setNativePagersLocked(false);
      }
      if (Core) Core.showToast('🗑️ Switching page & removing Page ' + pageNum + '...', 2500);
      switchBtn.click();

      /* Poll IndexedDB briefly for TypingMind to flush the page switch into `threads[]` */
      var pollCount = 0;
      function pollAndSplice() {
        pollCount++;
        readChatRecordFromKeyval(loc.key, function (rd) {
          if (!rd.error && rd.chatObj && Array.isArray(rd.chatObj.messages)) {
            var hMsg = rd.chatObj.messages[info.holderIdx];
            if (hMsg && Array.isArray(hMsg.threads) && hMsg.threads.length) {
              var found = findMatchingInactiveThreadIndex(hMsg.threads, info.fingerprint);
              if (found.idx !== -1 && found.score >= 200) {
                if (found.downstream > 0) {
                  alert('⚠️ Safety Lock: Verified ' + found.downstream + ' downstream turn(s) inside this thread. Delete cancelled.');
                  return;
                }
                hMsg.threads.splice(found.idx, 1);
                rd.chatObj.updatedAt = new Date();
                writeChatRecordToKeyval(loc.key, rd.chatObj, function (wErr) {
                  if (wErr) { alert(wErr); return; }
                  finishDeleteReload(pageNum);
                });
                return;
              }
            }
          }
          if (pollCount < 7) {
            setTimeout(pollAndSplice, 260);
          } else {
            runDirectPromotionFallback();
          }
        });
      }
      setTimeout(pollAndSplice, 320);
    });
  }

  function restoreLastDeleteBackup() {
    var raw = null;
    try { raw = localStorage.getItem(BACKUP_KEY); } catch (e) {}
    if (!raw) { alert('No recent page-delete backup found.'); return; }
    var bak;
    try { bak = JSON.parse(raw); } catch (e) { alert('Backup unreadable.'); return; }
    if (!bak || !bak.chatKeyInDB || !bak.chatSnapshot) { alert('No valid backup found.'); return; }
    var when = new Date(bak.savedAt || Date.now()).toLocaleString();
    if (!window.confirm('↩️ Restore chat snapshot from before deleting Page ' + bak.deletedPage + ' (' + when + ')?\n\nThe page will reload immediately.')) return;

    bak.chatSnapshot.updatedAt = new Date();
    writeChatRecordToKeyval(bak.chatKeyInDB, bak.chatSnapshot, function (wErr) {
      if (wErr) { alert('Restore failed: ' + wErr); return; }
      try { localStorage.removeItem(BACKUP_KEY); } catch (e) {}
      if (Core) Core.showToast('↩️ Restored deleted page — reloading...', 2000);
      setTimeout(function () { window.location.reload(); }, 350);
    });
  }

  /* =====================================================================
     PART 3: READ-ONLY STORAGE & LAYOUT INSPECTOR (ZERO STORY TEXT)
     ===================================================================== */
  function describeValueShape(v, depth) {
    if (v === null) return 'null';
    if (v === undefined) return 'undefined';
    var t = typeof v;
    if (t === 'string') return 'str(' + v.length + ')';
    if (t === 'number') return 'num';
    if (t === 'boolean') return 'bool:' + v;
    if (Array.isArray(v)) {
      if (depth >= 2 || v.length === 0) return 'Array(' + v.length + ')';
      var sample = v[0];
      if (sample && typeof sample === 'object' && !Array.isArray(sample)) {
        var keyUnion = {};
        var lim = Math.min(v.length, 6);
        for (var i = 0; i < lim; i++) {
          if (v[i] && typeof v[i] === 'object') {
            Object.keys(v[i]).forEach(function (k) {
              if (!keyUnion[k]) keyUnion[k] = describeValueShape(v[i][k], depth + 1);
            });
          }
        }
        return { _type: 'Array(' + v.length + ')', itemShape: keyUnion };
      }
      return 'Array(' + v.length + ':' + typeof sample + ')';
    }
    if (t === 'object') {
      var ks = Object.keys(v);
      if (depth >= 2) return 'Obj(' + ks.length + ' keys)';
      var sub = {};
      ks.slice(0, 25).forEach(function (k) {
        if (k === 'role' && typeof v[k] === 'string') sub[k] = 'role:' + v[k];
        else sub[k] = describeValueShape(v[k], depth + 1);
      });
      if (ks.length > 25) sub._moreKeys = ks.length - 25;
      return sub;
    }
    return t;
  }

  function inspectDocLayout(doc, label) {
    if (!doc || !doc.body) return { label: label, error: 'no document' };
    var win = doc.defaultView || window;
    var out = {
      label: label,
      winW: win.innerWidth,
      winH: win.innerHeight,
      leftSideElements: [],
      userMsgChain: [],
      aiRespChain: []
    };

    try {
      var allEls = doc.querySelectorAll('[data-element-id], aside, nav');
      for (var i = 0; i < allEls.length; i++) {
        var el = allEls[i];
        var did = el.getAttribute('data-element-id') || '';
        var r = el.getBoundingClientRect();
        var cs = win.getComputedStyle(el);
        var isLeftBar = (r.width >= 30 && r.width <= 420 && r.height >= 240 && r.left <= 340);
        var isNamedSide = /side|nav|bar|workspace|menu|chat-space|chat-messages/i.test(did);
        if (isLeftBar || isNamedSide) {
          out.leftSideElements.push({
            tag: el.tagName,
            did: did || null,
            l: Math.round(r.left),
            r: Math.round(r.right),
            w: Math.round(r.width),
            h: Math.round(r.height),
            disp: cs.display,
            pos: cs.position,
            padL: cs.paddingLeft,
            padR: cs.paddingRight,
            marL: cs.marginLeft,
            cls: String(el.className || '').slice(0, 100)
          });
          if (out.leftSideElements.length >= 24) break;
        }
      }
    } catch (e) {}

    function traceChain(startEl) {
      var chain = [];
      var cur = startEl;
      var steps = 0;
      while (cur && cur !== doc.documentElement && steps < 10) {
        var r = cur.getBoundingClientRect();
        var cs = win.getComputedStyle(cur);
        chain.push({
          tag: cur.tagName,
          did: cur.getAttribute('data-element-id') || null,
          l: Math.round(r.left),
          r: Math.round(r.right),
          w: Math.round(r.width),
          padL: cs.paddingLeft,
          padR: cs.paddingRight,
          marL: cs.marginLeft,
          marR: cs.marginRight,
          maxW: cs.maxWidth,
          cls: String(cur.className || '').slice(0, 100)
        });
        cur = cur.parentElement;
        steps++;
      }
      return chain;
    }

    var uEl = doc.querySelector('[data-element-id="user-message"]');
    var aEl = doc.querySelector('[data-element-id="ai-response"]');
    if (uEl) out.userMsgChain = traceChain(uEl);
    if (aEl) out.aiRespChain = traceChain(aEl);
    return out;
  }

  function showInspectorModal(reportText) {
    var existing = document.getElementById('tm-inspector-modal');
    if (existing) existing.remove();

    var bg = document.createElement('div');
    bg.id = 'tm-inspector-modal';
    bg.style.cssText = 'position:fixed;inset:0;z-index:10050;background:rgba(0,0,0,0.72);display:flex;align-items:center;justify-content:center;padding:16px;box-sizing:border-box;font-family:system-ui,-apple-system,sans-serif;';
    if (Core) Core.markUI(bg);

    var box = document.createElement('div');
    box.style.cssText = 'width:min(760px,96vw);max-height:86vh;background:#18181b;border:1px solid rgba(56,189,248,0.5);border-radius:12px;display:flex;flex-direction:column;overflow:hidden;color:#f4f4f5;box-shadow:0 20px 50px rgba(0,0,0,0.8);';

    var head = document.createElement('div');
    head.style.cssText = 'padding:12px 14px;background:#111114;border-bottom:1px solid rgba(255,255,255,0.12);display:flex;align-items:center;justify-content:space-between;gap:8px;';
    head.innerHTML = '<div><strong style="font-size:13px;">🔍 Storage &amp; Layout Report (Read-Only • Zero Story Text)</strong><div style="font-size:11px;color:#a1a1aa;">Click Copy Report and paste it in chat so we can fix Delete Page, Sidebars, and Centering precisely.</div></div>';

    var btnGrp = document.createElement('div');
    btnGrp.style.cssText = 'display:flex;gap:6px;flex-shrink:0;';

    var copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.style.cssText = 'padding:6px 12px;border-radius:6px;border:1px solid rgba(56,189,248,0.6);background:rgba(56,189,248,0.22);color:#bae6fd;font-size:12px;font-weight:600;cursor:pointer;';
    copyBtn.textContent = '📋 Copy Report';
    copyBtn.onclick = function () {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(reportText).then(function () {
          copyBtn.textContent = '✅ Copied!';
          setTimeout(function () { copyBtn.textContent = '📋 Copy Report'; }, 1800);
        }).catch(function () {
          ta.select();
          try { document.execCommand('copy'); copyBtn.textContent = '✅ Copied!'; } catch (e) {}
        });
      } else {
        ta.select();
        try { document.execCommand('copy'); copyBtn.textContent = '✅ Copied!'; } catch (e) {}
      }
    };

    var closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.style.cssText = 'padding:6px 10px;border-radius:6px;border:1px solid rgba(255,255,255,0.2);background:#27272a;color:#e4e4e7;font-size:12px;cursor:pointer;';
    closeBtn.textContent = '✕ Close';
    closeBtn.onclick = function () { bg.remove(); };

    btnGrp.appendChild(copyBtn);
    btnGrp.appendChild(closeBtn);
    head.appendChild(btnGrp);

    var ta = document.createElement('textarea');
    ta.readOnly = true;
    ta.value = reportText;
    ta.style.cssText = 'flex:1 1 auto;min-height:360px;width:100%;padding:12px;background:#09090b;color:#d4d4d8;border:none;font-family:ui-monospace,Consolas,monospace;font-size:11px;line-height:1.45;resize:none;box-sizing:border-box;outline:none;';

    box.appendChild(head);
    box.appendChild(ta);
    bg.appendChild(box);
    bg.onclick = function (e) { if (e.target === bg) bg.remove(); };
    document.body.appendChild(bg);
  }

  function inspectStorageAndLayout() {
    var report = {
      suiteVersion: Core ? Core._version : 'unknown',
      splitActive: splitActive,
      numCols: numCols,
      urlHashPattern: (window.location.hash || '').replace(/[a-f0-9-]{8,}/gi, '<ID>'),
      layoutHost: inspectDocLayout(document, 'host'),
      layoutChild1: (paneIframes[0] && paneIframes[0].contentDocument)
        ? inspectDocLayout(paneIframes[0].contentDocument, 'childPane2')
        : null,
      sidebarLocalStorageKeys: {},
      indexedDB: {}
    };

    try {
      for (var i = 0; i < localStorage.length; i++) {
        var lk = localStorage.key(i);
        if (lk && /side|bar|collapse|layout|nav/i.test(lk) && !/token|key|secret|auth|email/i.test(lk)) {
          var lv = localStorage.getItem(lk);
          report.sidebarLocalStorageKeys[lk] = (lv && lv.length <= 40) ? lv : ('str(' + (lv ? lv.length : 0) + ')');
        }
      }
    } catch (e) {}

    function finalize() {
      showInspectorModal(JSON.stringify(report, null, 2));
    }

    if (!window.indexedDB) {
      report.indexedDB.error = 'no indexedDB';
      finalize();
      return;
    }

    var dbsPromise = (typeof window.indexedDB.databases === 'function')
      ? window.indexedDB.databases().then(function (list) {
          return (list || []).map(function (d) { return d.name + ' (v' + d.version + ')'; });
        }).catch(function () { return ['unavailable']; })
      : Promise.resolve(['not_supported']);

    dbsPromise.then(function (dbNames) {
      report.indexedDB.databases = dbNames;
      var req = window.indexedDB.open('keyval-store');
      req.onerror = function () {
        report.indexedDB.keyvalError = 'could not open keyval-store';
        finalize();
      };
      req.onsuccess = function (e) {
        try {
          var db = e.target.result;
          report.indexedDB.objectStores = Array.prototype.slice.call(db.objectStoreNames || []);
          if (!db.objectStoreNames.contains('keyval')) { finalize(); return; }
          var tx = db.transaction('keyval', 'readonly');
          var st = tx.objectStore('keyval');
          var keysReq = st.getAllKeys();
          var valsReq = st.getAll();
          tx.oncomplete = function () {
            var keys = keysReq.result || [];
            var vals = valsReq.result || [];
            var prefixes = {};
            var urlIds = getActiveChatIdCandidatesFromUrl();
            var matchedIdCore = '';
            urlIds.forEach(function (cid) {
              var bare = cid.replace(/^CHAT_/, '');
              if (bare.length > matchedIdCore.length) matchedIdCore = bare;
            });

            var relatedKeyTypes = [];
            var firstAi = (Core && Core.getAssistantBlocks().length) ? Core.getAssistantBlocks()[0] : null;
            var needles = extractProseNeedles(firstAi);
            var bestChatIdx = -1;
            var bestScore = 0;

            for (var i = 0; i < keys.length; i++) {
              var kStr = String(keys[i]);
              var prefMatch = kStr.match(/^([A-Za-z0-9]+[_-])/);
              var pref = prefMatch ? prefMatch[1] : (kStr.length > 24 ? '<long-key>' : kStr);
              prefixes[pref] = (prefixes[pref] || 0) + 1;

              if (matchedIdCore && kStr.indexOf(matchedIdCore) !== -1) {
                var vRel = vals[i];
                relatedKeyTypes.push({
                  keyPattern: kStr.replace(matchedIdCore, '<CHAT_ID>'),
                  valType: Array.isArray(vRel) ? ('Array(' + vRel.length + ')') : typeof vRel,
                  topKeys: (vRel && typeof vRel === 'object' && !Array.isArray(vRel)) ? Object.keys(vRel) : null
                });
              }

              var v = vals[i];
              if (!v || typeof v !== 'object') continue;
              if (urlIds.indexOf(kStr) !== -1) {
                bestChatIdx = i;
                bestScore = 9999;
                continue;
              }
              if (bestScore < 9999) {
                var ml = Array.isArray(v.messages) ? v.messages : (v.messageMap ? Object.values(v.messageMap) : null);
                if (ml && ml.length) {
                  var sc = 0;
                  for (var j = 0; j < ml.length; j++) {
                    var low = normSpaces(getMsgPlainContent(ml[j]));
                    for (var n = 0; n < needles.length; n++) {
                      if (low.indexOf(needles[n]) !== -1) sc += 3;
                    }
                  }
                  if (sc > bestScore) { bestScore = sc; bestChatIdx = i; }
                }
              }
            }

            report.indexedDB.keyPrefixes = prefixes;
            report.indexedDB.relatedKeysForThisChat = relatedKeyTypes;

            if (bestChatIdx !== -1) {
              var chatK = String(keys[bestChatIdx]);
              var chatV = vals[bestChatIdx];
              var chatSummary = {
                matchedKeyPattern: chatK.replace(/[a-f0-9-]{8,}/gi, '<ID>'),
                topLevelKeys: {}
              };
              Object.keys(chatV || {}).forEach(function (tk) {
                var tv = chatV[tk];
                if (/msg|message|branch|node|tree|fork|ver|hist|turn|page|child|parent|sib|alt|thread/i.test(tk)) {
                  chatSummary.topLevelKeys[tk] = describeValueShape(tv, 0);
                } else {
                  chatSummary.topLevelKeys[tk] = Array.isArray(tv) ? ('Array(' + tv.length + ')') : (tv && typeof tv === 'object' ? 'Obj(' + Object.keys(tv).length + ')' : typeof tv);
                }
              });

              /* Also summarize roles + linkage fields across ALL items in messages/messageMap */
              var rawMsgs = Array.isArray(chatV.messages) ? chatV.messages : (chatV.messageMap ? Object.values(chatV.messageMap) : []);
              var msgDigest = [];
              for (var m = 0; m < Math.min(rawMsgs.length, 30); m++) {
                var item = rawMsgs[m];
                if (!item || typeof item !== 'object') continue;
                var row = { idx: m, role: item.role || null, keys: Object.keys(item) };
                Object.keys(item).forEach(function (ik) {
                  if (/id|parent|child|branch|ver|hist|fork|page|sib|alt|prev|next|index|active|selected|uuid/i.test(ik)) {
                    var iv = item[ik];
                    if (Array.isArray(iv)) row[ik] = 'Array(' + iv.length + ')';
                    else if (iv && typeof iv === 'object') row[ik] = 'Obj(' + Object.keys(iv).length + ')';
                    else if (typeof iv === 'string') row[ik] = iv ? 'str(' + iv.length + ')' : '""';
                    else row[ik] = iv;
                  }
                });
                msgDigest.push(row);
              }
              chatSummary.totalMessagesInField = rawMsgs.length;
              chatSummary.messagesDigest = msgDigest;
              report.indexedDB.matchedChat = chatSummary;
            } else {
              report.indexedDB.matchedChat = 'NOT_FOUND';
            }

            finalize();
          };
        } catch (err) {
          report.indexedDB.error = err.message;
          finalize();
        }
      };
    });
  }

  window.TMPageCompare = {
    open: openLiveSplit,
    close: closeLiveSplit,
    confirmAndDeletePage: confirmAndDeletePage,
    restoreLastDeleteBackup: restoreLastDeleteBackup,
    inspectStorageAndLayout: inspectStorageAndLayout
  };
})();
