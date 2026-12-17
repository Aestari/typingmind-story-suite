(function () {
  'use strict';

  if (
    window.location.search.indexOf('tm_safe=1') !== -1 ||
    localStorage.getItem('tm_ext_disable') === '1'
  ) {
    return;
  }

  var Core = window.TMCore;
  function markUI(el) { return Core ? Core.markUI(el) : el; }

  var SIDE_MODE_KEY = 'tm_ext_sidedock_enabled_v2';
  var SIDE_WIDTH_KEY = 'tm_ext_sidedock_width_v2';
  var REF_OPEN_KEY = 'tm_ext_sidedock_ref_open_v2';
  var REF_HEIGHT_KEY = 'tm_ext_sidedock_ref_height_v2';

  var STYLE_ID = 'tm-ext-sidedock-style';
  var DOCK_BTN_ID = 'tm-ext-sidedock-toggle-btn';
  var REF_PANEL_ID = 'tm-ext-sidedock-ref-panel';
  var DOCK_ACTIVE_CLASS = 'tm-ext-sidedock-active';

  var MIN_VIEWPORT_WIDTH = 640;
  var MIN_SIDE_WIDTH = 320;
  var DEFAULT_SIDE_WIDTH = 460;
  var MIN_REF_HEIGHT = 110;
  var DEFAULT_REF_HEIGHT = 230;

  var moduleEnabled = Core ? Core.isEnabled('sideDock') : true;
  var isSideMode = localStorage.getItem(SIDE_MODE_KEY) === '1';
  var isRefOpen = localStorage.getItem(REF_OPEN_KEY) !== '0';
  var isRefExpanded = false;
  var sideWidth = parseInt(localStorage.getItem(SIDE_WIDTH_KEY), 10) || DEFAULT_SIDE_WIDTH;
  var refHeight = parseInt(localStorage.getItem(REF_HEIGHT_KEY), 10) || DEFAULT_REF_HEIGHT;

  var isResizingWidth = false;
  var isResizingHeight = false;
  var dragRafPending = false;
  var pendingClientX = 0;
  var pendingClientY = 0;

  function clampWidth(w) {
    var minW = window.innerWidth < 900 ? 280 : MIN_SIDE_WIDTH;
    var maxAllowed = Math.max(minW, Math.floor(window.innerWidth * 0.58));
    return Math.min(Math.max(w, minW), maxAllowed);
  }

  function clampRefHeight(h) {
    var maxAllowed = Math.max(MIN_REF_HEIGHT, Math.floor(window.innerHeight * 0.62));
    return Math.min(Math.max(h, MIN_REF_HEIGHT), maxAllowed);
  }

  sideWidth = clampWidth(sideWidth);
  refHeight = clampRefHeight(refHeight);

  function ensureStaticStyles() {
    if (!document.head || document.getElementById(STYLE_ID)) return;
    var css = [
      '@media (min-width: ' + MIN_VIEWPORT_WIDTH + 'px) {',
      '  body.' + DOCK_ACTIVE_CLASS + ' [data-element-id="chat-space-wrapper"],',
      '  body.' + DOCK_ACTIVE_CLASS + ' main {',
      '    width: 100% !important;',
      '    max-width: 100% !important;',
      '    padding-right: var(--tm-sd-w, 460px) !important;',
      '    box-sizing: border-box !important;',
      '    transition: none !important;',
      '  }',
      '  body.' + DOCK_ACTIVE_CLASS + ' [data-tm-input-pane="true"] {',
      '    position: fixed !important;',
      '    top: var(--tm-sd-top, 292px) !important;',
      '    right: 0 !important;',
      '    bottom: 0 !important;',
      '    left: auto !important;',
      '    width: var(--tm-sd-w, 460px) !important;',
      '    max-width: var(--tm-sd-w, 460px) !important;',
      '    height: calc(100vh - var(--tm-sd-top, 292px)) !important;',
      '    margin: 0 !important;',
      '    padding: 8px 12px 12px 12px !important;',
      '    background: #141417 !important;',
      '    border-left: 1px solid rgba(128,128,128,0.28) !important;',
      '    z-index: 45 !important;',
      '    display: flex !important;',
      '    flex-direction: column !important;',
      '    justify-content: flex-end !important;',
      '    box-sizing: border-box !important;',
      '    overflow-y: auto !important;',
      '    transition: none !important;',
      '    will-change: width, top, height;',
      '  }',
      '  body.' + DOCK_ACTIVE_CLASS + ' [data-tm-input-pane="true"] > div {',
      '    width: 100% !important;',
      '    max-width: 100% !important;',
      '    margin-bottom: 0 !important;',
      '    padding-bottom: 0 !important;',
      '    transition: none !important;',
      '  }',
      '  body.' + DOCK_ACTIVE_CLASS + ' [data-tm-input-pane="true"] textarea,',
      '  body.' + DOCK_ACTIVE_CLASS + ' [data-tm-input-pane="true"] [contenteditable="true"] {',
      '    min-height: 180px !important;',
      '    max-height: calc(100vh - var(--tm-sd-top, 292px) - 125px) !important;',
      '    overflow-y: auto !important;',
      '    transition: none !important;',
      '  }',
      '  body.' + DOCK_ACTIVE_CLASS + '::after {',
      '    content: "";',
      '    position: fixed;',
      '    top: 48px;',
      '    right: 0;',
      '    width: var(--tm-sd-w, 460px);',
      '    height: calc(var(--tm-sd-top, 292px) - 48px);',
      '    background: #141417;',
      '    border-left: 1px solid rgba(128,128,128,0.28);',
      '    z-index: 44;',
      '    pointer-events: none;',
      '  }',
      '  #' + REF_PANEL_ID + ' {',
      '    position: fixed;',
      '    top: 54px;',
      '    right: 12px;',
      '    width: calc(var(--tm-sd-w, 460px) - 24px);',
      '    height: var(--tm-sd-rh, 230px);',
      '    z-index: 48;',
      '    display: flex;',
      '    flex-direction: column;',
      '    background: #18181b;',
      '    border: 1px solid rgba(255,255,255,0.16);',
      '    border-radius: 9px;',
      '    box-sizing: border-box;',
      '    overflow: hidden;',
      '    transition: none !important;',
      '    will-change: width, height;',
      '  }',
      '  #' + REF_PANEL_ID + '.collapsed { height: 32px !important; }',
      '}',
      '.tm-sd-ref-head { display: flex; align-items: center; justify-content: space-between; padding: 5px 8px; background: rgba(255,255,255,0.04); border-bottom: 1px solid rgba(255,255,255,0.1); font-size: 11px; font-weight: 600; color: #cbd5e1; flex-shrink: 0; gap: 4px; flex-wrap: wrap; }',
      '.tm-sd-ref-btns { display: inline-flex; align-items: center; gap: 3px; flex-wrap: wrap; }',
      '.tm-sd-ref-btn { padding: 2px 6px; border-radius: 5px; border: 1px solid rgba(255,255,255,0.16); background: #27272a; color: #e4e4e7; font-size: 10.5px; font-weight: 500; cursor: pointer; white-space: nowrap; }',
      '.tm-sd-ref-btn:hover { background: #3f3f46; }',
      '.tm-sd-ref-btn.fuzzy { border-color: rgba(56, 189, 248, 0.45); color: #7dd3fc; }',
      '.tm-sd-ref-btn.patch { border-color: rgba(52, 211, 153, 0.45); color: #6ee7b7; }',
      '.tm-sd-ref-btn.cut { border-color: rgba(248, 113, 113, 0.45); color: #fca5a5; }',
      '.tm-sd-ref-body { flex: 1 1 auto; overflow-y: auto; padding: 8px 10px; font-size: 12px; line-height: 1.55; color: #d4d4d8; white-space: pre-wrap; word-break: break-word; }',
      '.tm-sd-h-grip { height: 16px; cursor: ns-resize; touch-action: none; background: rgba(255,255,255,0.04); border-top: 1px solid rgba(255,255,255,0.08); flex-shrink: 0; display: flex; align-items: center; justify-content: center; }',
      '.tm-sd-h-grip::after { content: ""; width: 36px; height: 3px; border-radius: 2px; background: rgba(255,255,255,0.28); }',
      '.tm-sd-h-grip:hover, .tm-sd-h-grip:active { background: rgba(56, 189, 248, 0.28); }',
      '.tm-sd-w-grip { position: fixed; top: 48px; right: calc(var(--tm-sd-w, 460px) - 11px); width: 22px; bottom: 0; cursor: ew-resize; touch-action: none; z-index: 52; display: flex; align-items: center; justify-content: center; }',
      '.tm-sd-w-grip::after { content: ""; width: 3px; height: 48px; border-radius: 2px; background: rgba(255,255,255,0.28); }',
      '.tm-sd-w-grip:hover::after, .tm-sd-w-grip:active::after { background: #38bdf8; }',
      'body.tm-sd-dragging, body.tm-sd-dragging * { user-select: none !important; transition: none !important; }'
    ].join('\n');

    var style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = css;
    markUI(style);
    document.head.appendChild(style);
  }

  function syncDimensions() {
    ensureStaticStyles();
    var w = clampWidth(sideWidth);
    var rh = isRefExpanded ? Math.floor(window.innerHeight * 0.54) : clampRefHeight(refHeight);
    var topOffset = isRefOpen ? (54 + rh + 8) : (54 + 32 + 8);
    var rootStyle = document.documentElement.style;
    rootStyle.setProperty('--tm-sd-w', w + 'px');
    rootStyle.setProperty('--tm-sd-rh', rh + 'px');
    rootStyle.setProperty('--tm-sd-top', topOffset + 'px');
  }

  function tagInputPane() {
    var existing = document.querySelector('[data-tm-input-pane="true"]');
    if (existing && document.body.contains(existing) && existing.querySelector('textarea')) {
      return existing;
    }
    var ta = document.querySelector('textarea');
    if (!ta) return null;

    var best = ta.closest('[data-element-id="chat-space-end-part"]') || ta.parentElement;
    var cur = best;
    while (cur && cur.parentElement && cur.parentElement !== document.body) {
      var parent = cur.parentElement;
      if (parent.querySelector('[data-element-id="ai-response"], [data-element-id="user-message"], [data-element-id="response-block"]')) {
        break;
      }
      var pRect = parent.getBoundingClientRect();
      if (pRect.height > 440) break;
      best = parent;
      cur = parent;
    }
    if (best) best.setAttribute('data-tm-input-pane', 'true');
    return best;
  }

  function getLatestAssistantInfo() {
    var blocks = Core ? Core.getAssistantBlocks() : [];
    if (!blocks.length) return { text: 'No assistant response in the active thread yet.', turnIndex: -1 };
    var lastIdx = blocks.length - 1;
    var clean = Core ? Core.getCleanText(blocks[lastIdx]) : (blocks[lastIdx].textContent || '').trim();
    return { text: clean || 'No assistant response in the active thread yet.', turnIndex: lastIdx };
  }

  function getSelectedOrFallbackInfo(maxLen) {
    var selObj = window.getSelection ? window.getSelection() : null;
    var selText = selObj ? selObj.toString().trim() : '';
    var turnIdx = -1;

    if (selText) {
      if (selObj && selObj.anchorNode && window.TMBranchPatcher && typeof window.TMBranchPatcher.findAssistantTurnIndexForNode === 'function') {
        var nodeEl = selObj.anchorNode.nodeType === 1 ? selObj.anchorNode : selObj.anchorNode.parentElement;
        turnIdx = window.TMBranchPatcher.findAssistantTurnIndexForNode(nodeEl);
      }
      if (turnIdx < 0) {
        var latest = getLatestAssistantInfo();
        turnIdx = latest.turnIndex;
      }
      return { text: selText, turnIndex: turnIdx };
    }

    var info = getLatestAssistantInfo();
    return {
      text: maxLen ? info.text.slice(0, maxLen) : info.text,
      turnIndex: info.turnIndex
    };
  }

  function dispatchDockQuickEdit(kind, maxLen) {
    var info = getSelectedOrFallbackInfo(maxLen);
    if (!info.text) return;

    /* Register origin passage with Branch Patcher so "Patch Back to Origin" works seamlessly */
    if (
      kind !== 'hard' &&
      info.turnIndex >= 0 &&
      window.TMBranchPatcher &&
      typeof window.TMBranchPatcher.setOriginBatch === 'function'
    ) {
      window.TMBranchPatcher.setOriginBatch([{ turnIndex: info.turnIndex, originalQuote: info.text }]);
    }

    var promptText = Core
      ? Core.buildQuickEditPrompt(kind, info.text, '', '')
      : info.text;

    if (Core) {
      Core.insertIntoComposer(promptText);
    }
  }

  function refreshRefBody() {
    var b = document.querySelector('#' + REF_PANEL_ID + ' .tm-sd-ref-body');
    if (b) b.textContent = getLatestAssistantInfo().text;
  }

  function ensureRefPanel() {
    var existing = document.getElementById(REF_PANEL_ID);
    var grip = document.querySelector('.tm-sd-w-grip');
    var activeNow = moduleEnabled && isSideMode && window.innerWidth >= MIN_VIEWPORT_WIDTH;

    if (!activeNow) {
      if (existing) existing.remove();
      if (grip) grip.remove();
      return;
    }

    if (!grip) {
      grip = document.createElement('div');
      grip.className = 'tm-sd-w-grip';
      grip.title = 'Drag to resize Side Writer width';
      markUI(grip);
      var startWidthDrag = function (e) {
        if (e.cancelable) e.preventDefault();
        isResizingWidth = true;
        document.body.classList.add('tm-sd-dragging');
      };
      grip.addEventListener('mousedown', startWidthDrag);
      grip.addEventListener('touchstart', startWidthDrag, { passive: false });
      document.body.appendChild(grip);
    }

    if (!existing) {
      var panel = document.createElement('div');
      panel.id = REF_PANEL_ID;
      markUI(panel);
      if (!isRefOpen) panel.classList.add('collapsed');

      var head = document.createElement('div');
      head.className = 'tm-sd-ref-head';
      head.innerHTML = '<span>📄 Latest Output</span>';

      var btns = document.createElement('div');
      btns.className = 'tm-sd-ref-btns';

      function makeBtn(cls, label, title, onClick) {
        var b = document.createElement('button');
        b.type = 'button';
        b.className = 'tm-sd-ref-btn' + (cls ? ' ' + cls : '');
        b.textContent = label;
        b.title = title;
        b.onclick = onClick;
        return b;
      }

      btns.appendChild(makeBtn('', '↻', 'Refresh latest output', refreshRefBody));
      btns.appendChild(makeBtn('fuzzy', '≈ Fuzzy', 'Insert fuzzy revision prompt (linked to Branch Patcher)', function () {
        dispatchDockQuickEdit('fuzzy', 180);
      }));
      btns.appendChild(makeBtn('', '❝ Hard', 'Insert exact verbatim blockquote', function () {
        dispatchDockQuickEdit('hard', 260);
      }));
      btns.appendChild(makeBtn('patch', '🩹 Patch', 'Insert targeted line-patch prompt (linked to Branch Patcher)', function () {
        dispatchDockQuickEdit('patch', 260);
      }));
      btns.appendChild(makeBtn('cut', '✂️ Cut', 'Strict rewrite / cut prompt (linked to Branch Patcher)', function () {
        dispatchDockQuickEdit('cut', 260);
      }));

      var expandBtn = makeBtn('', isRefExpanded ? '⤡' : '⤢', 'Expand/Restore reference height', function () {
        isRefExpanded = !isRefExpanded;
        expandBtn.textContent = isRefExpanded ? '⤡' : '⤢';
        syncDimensions();
      });
      var hideBtn = makeBtn('', isRefOpen ? 'Hide' : 'Show', 'Collapse/expand reference panel', function () {
        isRefOpen = !isRefOpen;
        localStorage.setItem(REF_OPEN_KEY, isRefOpen ? '1' : '0');
        panel.classList.toggle('collapsed', !isRefOpen);
        hideBtn.textContent = isRefOpen ? 'Hide' : 'Show';
        syncDimensions();
      });

      btns.appendChild(expandBtn);
      btns.appendChild(hideBtn);
      head.appendChild(btns);

      var body = document.createElement('div');
      body.className = 'tm-sd-ref-body';
      body.textContent = getLatestAssistantInfo().text;

      var hGrip = document.createElement('div');
      hGrip.className = 'tm-sd-h-grip';
      hGrip.title = 'Drag to resize reference height';
      var startHeightDrag = function (e) {
        if (e.cancelable) e.preventDefault();
        isResizingHeight = true;
        document.body.classList.add('tm-sd-dragging');
      };
      hGrip.addEventListener('mousedown', startHeightDrag);
      hGrip.addEventListener('touchstart', startHeightDrag, { passive: false });

      panel.appendChild(head);
      panel.appendChild(body);
      panel.appendChild(hGrip);
      document.body.appendChild(panel);
    }
  }

  function syncDockButton() {
    if (!Core) return;
    if (!moduleEnabled || window.innerWidth < MIN_VIEWPORT_WIDTH) {
      Core.removeComposerButton(DOCK_BTN_ID);
      return;
    }
    var btn = document.getElementById(DOCK_BTN_ID);
    if (!btn) {
      btn = Core.registerComposerButton(DOCK_BTN_ID, {
        html: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2"/><line x1="14" y1="3" x2="14" y2="21"/></svg>',
        title: 'Toggle Side Writer Dock (split-screen drafting)',
        variant: 'icon-only',
        order: 80,
        onClick: function () {
          isSideMode = !isSideMode;
          localStorage.setItem(SIDE_MODE_KEY, isSideMode ? '1' : '0');
          applyDockState();
        }
      });
    }
    if (btn) btn.classList.toggle('active', isSideMode);
  }

  function applyDockState() {
    var onChat = !Core || typeof Core.isChatPageVisible !== 'function' || Core.isChatPageVisible();
    var active = moduleEnabled && isSideMode && onChat && window.innerWidth >= MIN_VIEWPORT_WIDTH;
    if (document.body) {
      document.body.classList.toggle(DOCK_ACTIVE_CLASS, active);
    }
    if (Core) {
      if (active) Core.claimRightPane('sideDock');
      else Core.releaseRightPane('sideDock');
    }
    if (active) tagInputPane();
    syncDimensions();
    ensureRefPanel();
    syncDockButton();
  }

  /* Yield cleanly when Style Linter sidebar claims the right edge */
  if (Core) {
    Core.registerRightPane('sideDock', function () {
      if (isSideMode) {
        isSideMode = false;
        localStorage.setItem(SIDE_MODE_KEY, '0');
        applyDockState();
      }
    });
  }

  function flushDragFrame() {
    dragRafPending = false;
    if (isResizingWidth) {
      sideWidth = clampWidth(window.innerWidth - pendingClientX);
      syncDimensions();
    } else if (isResizingHeight) {
      isRefExpanded = false;
      refHeight = clampRefHeight(pendingClientY - 54);
      syncDimensions();
    }
  }

  function queueDragMove(x, y) {
    pendingClientX = x;
    pendingClientY = y;
    if (!dragRafPending) {
      dragRafPending = true;
      requestAnimationFrame(flushDragFrame);
    }
  }

  document.addEventListener('mousemove', function (e) {
    if (isResizingWidth || isResizingHeight) queueDragMove(e.clientX, e.clientY);
  });
  document.addEventListener('touchmove', function (e) {
    if ((isResizingWidth || isResizingHeight) && e.touches && e.touches[0]) {
      if (e.cancelable) e.preventDefault();
      queueDragMove(e.touches[0].clientX, e.touches[0].clientY);
    }
  }, { passive: false });

  function stopDrag() {
    if (isResizingWidth) localStorage.setItem(SIDE_WIDTH_KEY, String(sideWidth));
    if (isResizingHeight) localStorage.setItem(REF_HEIGHT_KEY, String(refHeight));
    isResizingWidth = false;
    isResizingHeight = false;
    if (document.body) document.body.classList.remove('tm-sd-dragging');
  }
  document.addEventListener('mouseup', stopDrag);
  document.addEventListener('touchend', stopDrag);
  document.addEventListener('touchcancel', stopDrag);
  window.addEventListener('resize', applyDockState);

  function setModuleEnabled(on) {
    moduleEnabled = !!on;
    applyDockState();
    if (Core) {
      if (moduleEnabled) {
        Core.onDomChange('tm-side-dock', function () {
          applyDockState();
          if (isSideMode) refreshRefBody();
        }, { debounce: 320, pauseDuringStream: true });
        Core.onChatChange('tm-side-dock', function () {
          applyDockState();
          refreshRefBody();
        });
      } else {
        Core.offDomChange('tm-side-dock');
        Core.offChatChange('tm-side-dock');
      }
    }
  }

  setModuleEnabled(moduleEnabled);
  if (Core) Core.onFeatureToggle('sideDock', setModuleEnabled);
})();
