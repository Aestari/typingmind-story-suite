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

  var STYLE_ID = 'tm-pml-v7-style';
  var LEDGER_KEY = 'tm_pml_v7_ledger';
  var MODELS_KEY = 'tm_pml_v7_models';
  var MANUAL_KEY = 'tm_pml_v7_manual';

  function loadJson(key, fallback) {
    try {
      var raw = localStorage.getItem(key);
      var parsed = raw ? JSON.parse(raw) : null;
      return parsed !== null && typeof parsed === 'object' ? parsed : fallback;
    } catch (e) { return fallback; }
  }

  function saveJson(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) {}
  }

  var ledger = loadJson(LEDGER_KEY, {});
  var modelsList = loadJson(MODELS_KEY, []);
  var manualMap = loadJson(MANUAL_KEY, {});
  var activePickerId = '';
  var moduleEnabled = Core ? Core.isEnabled('modelLedger') : true;

  /* Track ONLY actively streaming reply slot so historical/flipped pages NEVER get arbitrarily stamped */
  var streamingSlotId = '';
  var streamingSlotSeenAt = 0;

  function getCanonicalKey() {
    return Core ? Core.getChatKey() : ((window.location.hash || '').replace(/^#/, '') || window.location.pathname || 'default-chat').slice(0, 120);
  }

  function getLegacyKey() {
    if (Core) return Core.getLegacyThreadKey();
    var p = (window.location.pathname || '').trim();
    var h = (window.location.hash || '').trim();
    var q = (window.location.search || '').replace(/([?&])tm_safe=1(&|$)/, '').trim();
    return (p + q + h) || 'default_thread';
  }

  function looksLikeModel(str) {
    var s = (str || '').replace(/\s+/g, ' ').trim();
    if (!s || s.length > 95) return false;
    if (/^(?:unknown|select model|search|change chat parameters|enter your message|new chat|open editor|raw editor|completed|edit mode|note this|regenerate|fold|linter)$/i.test(s)) return false;
    if (/^\d+[KM]$/i.test(s)) return false;
    if (/^[<>]?\s*\d+\s*\/\s*\d+\s*[<>]?$/.test(s)) return false;
    return /^[A-Za-z0-9._-]+:\s*.+/.test(s) ||
      /^[a-z0-9_-]+\/[a-z0-9._-]+/i.test(s) ||
      /\b(claude|gpt|o[134]|gemini|deepseek|kimi|glm|qwen|llama|mistral|grok|sonnet|opus|haiku|fable|flash|pro|hydrogen|nano)\b/i.test(s);
  }

  function addModel(name) {
    var clean = (name || '').replace(/\s+/g, ' ').trim();
    if (!looksLikeModel(clean)) return;
    if (modelsList.indexOf(clean) === -1) {
      modelsList.unshift(clean);
      if (modelsList.length > 160) modelsList.length = 160;
      saveJson(MODELS_KEY, modelsList);
    }
  }

  function harvestModelPickerItems() {
    var items = document.querySelectorAll('[data-element-id="model-picker-menu-item"]');
    for (var i = 0; i < items.length; i++) {
      var item = items[i];
      var titleNode = item.querySelector('[title]');
      var label = titleNode ? (titleNode.getAttribute('title') || titleNode.textContent || '') : (item.textContent || '');
      label = label.replace(/\s+(?:1M|164K|200K|128K|32K|NEW)$/i, '').trim();
      if (looksLikeModel(label)) {
        addModel(label);
      } else {
        var keyAttr = item.getAttribute('data-model-picker-menu-key') || '';
        if (looksLikeModel(keyAttr)) addModel(keyAttr);
      }
    }
  }

  function getSelectedModelNow() {
    harvestModelPickerItems();
    var inputPane = document.querySelector('[data-tm-input-pane="true"]') || document.querySelector('[data-element-id="chat-space-end-part"]');
    var searchScope = inputPane ? (inputPane.parentElement || inputPane) : document;
    var truncates = searchScope.querySelectorAll('.truncate, [title]');
    for (var i = 0; i < truncates.length; i++) {
      var el = truncates[i];
      if (el.closest('header, nav, [data-element-id="sidebar"], [data-element-id="model-picker-menu"], [data-tm-ui="1"]')) continue;
      var r = el.getBoundingClientRect();
      if (r.top < window.innerHeight * 0.55) continue;
      var raw = (el.getAttribute('title') || el.textContent || '').replace(/\s+(?:1M|164K|200K|128K|32K|NEW)$/i, '').trim();
      if (looksLikeModel(raw)) {
        addModel(raw);
        return raw;
      }
    }
    return '';
  }

  var css = [
    '.tm-pml-v7-row { display: flex; align-items: center; gap: 6px; margin-bottom: 6px; flex-wrap: wrap; user-select: none; }',
    '.tm-pml-v7-pill { display: inline-flex; align-items: center; gap: 5px; padding: 2px 7px; border-radius: 5px; font-size: 10.5px; font-weight: 600; font-family: inherit; background: rgba(129, 140, 248, 0.14); border: 1px solid rgba(129, 140, 248, 0.38); color: #c7d2fe; cursor: pointer; transition: background-color 0.14s, border-color 0.14s; }',
    '.tm-pml-v7-pill:hover, .tm-pml-v7-pill:focus-visible { background: rgba(129, 140, 248, 0.28); border-color: rgba(165, 180, 252, 0.72); color: #fff; outline: none; }',
    '.tm-pml-v7-pill.unknown { background: rgba(161, 161, 170, 0.12); border-color: rgba(161, 161, 170, 0.3); color: #a1a1aa; }',
    '.tm-pml-v7-pill.unknown:hover, .tm-pml-v7-pill.unknown:focus-visible { background: rgba(161, 161, 170, 0.24); border-color: rgba(212, 212, 216, 0.65); color: #f4f4f5; }',
    '.tm-pml-v7-pill.paged { background: rgba(52, 211, 153, 0.14); border-color: rgba(52, 211, 153, 0.4); color: #6ee7b7; }',
    '.tm-pml-v7-pill.paged:hover, .tm-pml-v7-pill.paged:focus-visible { background: rgba(52, 211, 153, 0.26); border-color: rgba(110, 231, 183, 0.75); color: #ecfdf5; }',
    '.tm-pml-v7-pill-action { display: none; font-size: 9.5px; font-weight: 700; padding: 0 5px; border-radius: 3px; background: rgba(0, 0, 0, 0.32); border: 1px solid rgba(255, 255, 255, 0.22); color: #fff; }',
    '.tm-pml-v7-pill:hover .tm-pml-v7-pill-action, .tm-pml-v7-pill:focus-visible .tm-pml-v7-pill-action { display: inline-flex; align-items: center; }',
    '.tm-pml-v7-btn { padding: 1px 6px; border-radius: 4px; border: 1px solid rgba(129, 140, 248, 0.42); background: #27272a; color: #c7d2fe; font-size: 10px; font-weight: 600; cursor: pointer; }',
    '.tm-pml-v7-btn:hover { background: #3f3f46; color: #fff; }',
    '.tm-pml-v7-btn.compare { border-color: rgba(56, 189, 248, 0.45); color: #7dd3fc; }',
    '.tm-pml-v7-btn.hide-pg { border-color: rgba(161, 161, 170, 0.35); color: #d4d4d8; }',
    '.tm-pml-v7-btn.hide-pg.is-hidden { border-color: rgba(251, 191, 36, 0.55); background: rgba(245, 158, 11, 0.16); color: #fcd34d; }',
    '.tm-pml-v7-btn.del-pg { border-color: rgba(248, 113, 113, 0.45); color: #fca5a5; }',
    '.tm-pml-v7-picker { display: inline-flex; align-items: center; gap: 4px; padding: 2px 6px; border-radius: 6px; background: #18181b; border: 1px solid rgba(129, 140, 248, 0.55); flex-wrap: wrap; }',
    '.tm-pml-v7-select, .tm-pml-v7-input { background: #111113; color: #e4e4e7; border: 1px solid rgba(255,255,255,0.2); border-radius: 4px; padding: 2px 6px; font-size: 10.5px; font-family: inherit; max-width: 240px; }'
  ].join('\n');

  function ensureStyle() {
    if (!document.head || document.getElementById(STYLE_ID)) return;
    var s = document.createElement('style');
    s.id = STYLE_ID;
    s.textContent = css;
    markUI(s);
    document.head.appendChild(s);
  }

  function findPagerFraction(el) {
    if (!el) return null;
    var nodes = el.querySelectorAll('span, div, button, p');
    for (var i = 0; i < nodes.length; i++) {
      var n = nodes[i];
      if (n.children.length > 4 || n.closest('[data-tm-ui="1"]')) continue;
      var t = (n.textContent || '').trim();
      if (t.length <= 16) {
        var m = t.match(/^\s*<?\s*(\d+)\s*\/\s*(\d+)\s*>?\s*$/);
        if (m) return m;
      }
    }
    return null;
  }

  function ownMessageScope(el) {
    if (!el) return null;
    var msgWrap = el.closest('[class*="message-index-"]');
    if (msgWrap) return msgWrap;
    var rb = el.closest('[data-element-id="response-block"]');
    if (rb) return rb;
    return el;
  }

  function readPageInfo(blockEl) {
    /* Strictly check ONLY this reply's own wrapper and its exact DOM-paired user prompt above it
       (skips Thought/Completed blocks cleanly, never crosses into earlier turns!). */
    var scopeFn = (Core && typeof Core.ownMessageScope === 'function') ? Core.ownMessageScope : ownMessageScope;
    var aiScope = scopeFn(blockEl);
    var m = findPagerFraction(aiScope);
    if (!m && Core && typeof Core.getPairedUserBlockForAi === 'function') {
      var pairedUser = Core.getPairedUserBlockForAi(blockEl);
      if (pairedUser) m = findPagerFraction(scopeFn(pairedUser));
    }
    if (!m && aiScope && aiScope.previousElementSibling) {
      var prev = aiScope.previousElementSibling;
      if (
        prev.querySelector('[data-element-id="user-message"], [data-message-role="user"]') &&
        !prev.querySelector('[data-element-id="ai-response"], [data-message-role="assistant"]')
      ) {
        m = findPagerFraction(prev);
      }
    }
    if (m && parseInt(m[2], 10) > 1) {
      return { page: m[1], total: parseInt(m[2], 10) || 1, isPaged: true, label: m[1] + '/' + m[2] };
    }
    return { page: '1', total: 1, isPaged: false, label: '1/1' };
  }

  function getSavedModel(turnIdx, pageNum) {
    var ck = getCanonicalKey();
    var lk = getLegacyKey();
    var pStr = String(pageNum || '1');
    var tStr = String(turnIdx);

    if (ledger[ck] && ledger[ck][tStr] && ledger[ck][tStr][pStr]) {
      return ledger[ck][tStr][pStr];
    }
    /* Seamless backward compatibility with older legacy thread keys */
    if (lk !== ck && ledger[lk] && ledger[lk][tStr] && ledger[lk][tStr][pStr]) {
      return ledger[lk][tStr][pStr];
    }
    return '';
  }

  function isManuallySet(turnIdx, pageNum) {
    var ck = getCanonicalKey();
    var lk = getLegacyKey();
    var pStr = String(pageNum || '1');
    var tStr = String(turnIdx);
    return !!(
      (manualMap[ck] && manualMap[ck][tStr] && manualMap[ck][tStr][pStr]) ||
      (lk !== ck && manualMap[lk] && manualMap[lk][tStr] && manualMap[lk][tStr][pStr])
    );
  }

  function setSavedModel(turnIdx, pageNum, modelName, isManual) {
    var clean = (modelName || '').trim();
    if (!clean) return;
    addModel(clean);
    var ck = getCanonicalKey();
    var tStr = String(turnIdx);
    var pStr = String(pageNum || '1');
    if (!ledger[ck]) ledger[ck] = {};
    if (!ledger[ck][tStr]) ledger[ck][tStr] = {};
    ledger[ck][tStr][pStr] = clean;
    saveJson(LEDGER_KEY, ledger);

    if (isManual) {
      if (!manualMap[ck]) manualMap[ck] = {};
      if (!manualMap[ck][tStr]) manualMap[ck][tStr] = {};
      manualMap[ck][tStr][pStr] = true;
      saveJson(MANUAL_KEY, manualMap);
    }
  }

  function clearSavedModel(turnIdx, pageNum) {
    var ck = getCanonicalKey();
    var lk = getLegacyKey();
    var tStr = String(turnIdx);
    var pStr = String(pageNum || '1');
    [ck, lk].forEach(function (k) {
      if (ledger[k] && ledger[k][tStr] && ledger[k][tStr][pStr] !== undefined) {
        delete ledger[k][tStr][pStr];
      }
      if (manualMap[k] && manualMap[k][tStr] && manualMap[k][tStr][pStr] !== undefined) {
        delete manualMap[k][tStr][pStr];
      }
    });
    saveJson(LEDGER_KEY, ledger);
    saveJson(MANUAL_KEY, manualMap);
  }

  function buildPicker(turnIdx, pageNum, currentModel) {
    getSelectedModelNow();
    var wrap = document.createElement('span');
    wrap.className = 'tm-pml-v7-picker';
    markUI(wrap);
    wrap.addEventListener('click', function (e) { e.stopPropagation(); });

    var sel = document.createElement('select');
    sel.className = 'tm-pml-v7-select';
    var opt0 = document.createElement('option');
    opt0.value = '';
    opt0.textContent = modelsList.length ? ('Select model (' + modelsList.length + ')...') : 'Type model below...';
    sel.appendChild(opt0);

    modelsList.forEach(function (m) {
      var o = document.createElement('option');
      o.value = m;
      o.textContent = m;
      if (currentModel && m === currentModel) o.selected = true;
      sel.appendChild(o);
    });

    var optCustom = document.createElement('option');
    optCustom.value = '__CUSTOM__';
    optCustom.textContent = '+ Custom...';
    sel.appendChild(optCustom);

    var inp = document.createElement('input');
    inp.type = 'text';
    inp.className = 'tm-pml-v7-input';
    inp.placeholder = currentModel || 'Model name...';
    inp.style.display = modelsList.length === 0 ? 'inline-block' : 'none';

    sel.addEventListener('change', function () {
      if (sel.value === '__CUSTOM__') {
        inp.style.display = 'inline-block';
        inp.focus();
      } else if (sel.value) {
        setSavedModel(turnIdx, pageNum, sel.value, true);
        activePickerId = '';
        render();
      }
    });

    inp.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && inp.value.trim()) {
        e.preventDefault();
        setSavedModel(turnIdx, pageNum, inp.value.trim(), true);
        activePickerId = '';
        render();
      } else if (e.key === 'Escape') {
        activePickerId = '';
        render();
      }
    });

    var ok = document.createElement('button');
    ok.type = 'button';
    ok.className = 'tm-pml-v7-btn';
    ok.textContent = 'Save';
    ok.onclick = function () {
      var chosen = (sel.value && sel.value !== '__CUSTOM__') ? sel.value : inp.value.trim();
      if (chosen) {
        setSavedModel(turnIdx, pageNum, chosen, true);
        activePickerId = '';
        render();
      }
    };

    var clearBtn = null;
    if (currentModel) {
      clearBtn = document.createElement('button');
      clearBtn.type = 'button';
      clearBtn.className = 'tm-pml-v7-btn del-pg';
      clearBtn.title = 'Clear this saved label back to Unknown';
      clearBtn.textContent = 'Clear';
      clearBtn.onclick = function () {
        clearSavedModel(turnIdx, pageNum);
        activePickerId = '';
        render();
      };
    }

    var cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.className = 'tm-pml-v7-btn';
    cancel.textContent = 'Cancel';
    cancel.onclick = function () {
      activePickerId = '';
      render();
    };

    wrap.appendChild(sel);
    wrap.appendChild(inp);
    wrap.appendChild(ok);
    if (clearBtn) wrap.appendChild(clearBtn);
    wrap.appendChild(cancel);
    return wrap;
  }

  function render() {
    if (!moduleEnabled) return;
    ensureStyle();
    var ck = getCanonicalKey();
    var blocks = Core ? Core.getAssistantBlocks() : [];
    var selectedNow = getSelectedModelNow();
    var streamingNow = !!(Core && Core.isAIStreaming());

    blocks.forEach(function (blockEl, idx) {
      var turnIdx = idx + 1;
      var pInfo = readPageInfo(blockEl);
      var saved = getSavedModel(turnIdx, pInfo.page);
      var slotId = ck + '#' + turnIdx + ':' + pInfo.page;

      /* Strict anti-mislabeling: auto-stamp ONLY when TypingMind is genuinely streaming THIS reply right now
         (or finished streaming this exact slot within the last 4 seconds). NEVER guesses on chat load or page flip! */
      var isActivelyStreamingLatest = streamingNow && (idx === blocks.length - 1);
      if (isActivelyStreamingLatest) {
        streamingSlotId = slotId;
        streamingSlotSeenAt = Date.now();
      }
      var wasJustStreamed = (slotId === streamingSlotId) && ((Date.now() - streamingSlotSeenAt) < 4000);

      if (!saved && selectedNow && (isActivelyStreamingLatest || wasJustStreamed)) {
        var cleanLen = (Core ? Core.getCleanText(blockEl) : (blockEl.textContent || '')).length;
        if (cleanLen > 8) {
          setSavedModel(turnIdx, pInfo.page, selectedNow, false);
          saved = selectedNow;
        }
      }

      var isUnknown = !saved;
      var manual = !isUnknown && isManuallySet(turnIdx, pInfo.page);
      var actionText = manual ? '✎ Override' : '✎ Set';
      var text = (isUnknown ? 'Unknown' : saved) + (pInfo.isPaged ? ' [' + pInfo.label + ']' : '');
      var wantPicker = activePickerId === slotId;

      var row = blockEl.querySelector(':scope > .tm-pml-v7-row');
      if (!row) {
        row = document.createElement('div');
        row.className = 'tm-pml-v7-row';
        markUI(row);
        /* Place cleanly after Turn Folder strip if present */
        var tfStrip = blockEl.querySelector(':scope > .tm-tf-header-strip');
        if (tfStrip && tfStrip.nextSibling) {
          blockEl.insertBefore(row, tfStrip.nextSibling);
        } else if (tfStrip) {
          blockEl.appendChild(row);
        } else {
          blockEl.insertBefore(row, blockEl.firstChild);
        }
      }

      var showPageTools = pInfo.isPaged && Core && Core.isEnabled('pageCompare');
      var showFollowupSplit = showPageTools && turnIdx > 1 && !Core.isSplitChild && window.innerWidth >= 640;
      var showExpDel = showPageTools && Core.isExperimentalDeleteEnabled();
      var sig = '🤖 ' + text + '|' + (manual ? 'M' : 'A') + '|' + (showFollowupSplit ? 'S' : '0') + '|' + (showExpDel ? 'D' : 'N');

      var pill = row.querySelector('.tm-pml-v7-pill');
      var hasPicker = !!row.querySelector('.tm-pml-v7-picker');
      if (pill && pill.dataset.renderSig === sig && pill.dataset.slotId === slotId && hasPicker === wantPicker) {
        return;
      }

      row.innerHTML = '';

      if (wantPicker) {
        row.appendChild(buildPicker(turnIdx, pInfo.page, saved));
      } else {
        pill = document.createElement('button');
        pill.type = 'button';
        pill.className = 'tm-pml-v7-pill' + (isUnknown ? ' unknown' : (pInfo.isPaged ? ' paged' : ''));
        pill.dataset.slotId = slotId;
        pill.dataset.renderSig = sig;
        pill.title = manual
          ? 'Manually set model — click to Override or Clear'
          : 'Click to Set model manually';

        var lblSpan = document.createElement('span');
        lblSpan.className = 'tm-pml-v7-pill-label';
        lblSpan.textContent = '🤖 ' + text;

        var actSpan = document.createElement('span');
        actSpan.className = 'tm-pml-v7-pill-action';
        actSpan.textContent = actionText;

        pill.appendChild(lblSpan);
        pill.appendChild(actSpan);
        pill.onclick = function (e) {
          e.stopPropagation();
          activePickerId = slotId;
          render();
        };
        row.appendChild(pill);

        if (showFollowupSplit) {
          var splitBtn = document.createElement('button');
          splitBtn.type = 'button';
          splitBtn.className = 'tm-pml-v7-btn compare';
          splitBtn.title = 'Open Live Split Columns for Follow-Up Turn #' + turnIdx + ' (' + pInfo.total + ' pages)';
          splitBtn.innerHTML = '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" style="vertical-align:-1px;"><rect x="3" y="3" width="18" height="18" rx="2"/><line x1="12" y1="3" x2="12" y2="21"/></svg>';
          splitBtn.onclick = function (e) {
            e.stopPropagation();
            Core.openPageCompare(turnIdx, blockEl);
          };
          row.appendChild(splitBtn);
        }

        if (showPageTools && showExpDel) {
          var delBtn = document.createElement('button');
          delBtn.type = 'button';
          delBtn.className = 'tm-pml-v7-btn del-pg';
          delBtn.title = 'Delete Page ' + pInfo.page + '/' + pInfo.total + ' (prompt + paired answer, requires confirmation)';
          delBtn.textContent = '🗑️ Delete Page';
          delBtn.onclick = function (e) {
            e.stopPropagation();
            Core.deletePageWithConfirm(turnIdx, pInfo.page, blockEl);
          };
          row.appendChild(delBtn);
        }
      }
    });
  }

  function teardown() {
    document.querySelectorAll('.tm-pml-v7-row').forEach(function (r) { r.remove(); });
  }

  window.TMPageModelLedger = {
    refresh: render,
    getModels: function () { return modelsList.slice(); },
    getLedger: function () { return loadJson(LEDGER_KEY, {}); },
    getModelForTurn: function (turnNumber, pageNum) {
      return getSavedModel(turnNumber, pageNum || '1');
    }
  };

  function setModuleEnabled(on) {
    moduleEnabled = !!on;
    if (moduleEnabled) {
      render();
      if (Core) {
        Core.onDomChange('tm-model-ledger', render, { debounce: 250, pauseDuringStream: false });
        Core.onChatChange('tm-model-ledger', function () {
          activePickerId = '';
          streamingSlotId = '';
          streamingSlotSeenAt = 0;
          setTimeout(render, 150);
        });
      }
    } else {
      if (Core) {
        Core.offDomChange('tm-model-ledger');
        Core.offChatChange('tm-model-ledger');
      }
      teardown();
    }
  }

  setModuleEnabled(moduleEnabled);
  if (Core) Core.onFeatureToggle('modelLedger', setModuleEnabled);
})();
