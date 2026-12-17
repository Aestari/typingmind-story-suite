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
  var activePickerId = '';
  var moduleEnabled = Core ? Core.isEnabled('modelLedger') : true;

  /* Track slots already present when a chat first opens so old untagged replies are NEVER mislabeled */
  var baselineChatKey = '';
  var baselineTurnCount = 0;
  var baselinePagesByTurn = {}; // { [turnIdx]: totalPages }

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
    '.tm-pml-v7-pill { display: inline-flex; align-items: center; gap: 4px; padding: 2px 7px; border-radius: 5px; font-size: 10.5px; font-weight: 600; background: rgba(129, 140, 248, 0.14); border: 1px solid rgba(129, 140, 248, 0.38); color: #c7d2fe; }',
    '.tm-pml-v7-pill.unknown { background: rgba(161, 161, 170, 0.12); border-color: rgba(161, 161, 170, 0.3); color: #a1a1aa; }',
    '.tm-pml-v7-pill.paged { background: rgba(52, 211, 153, 0.14); border-color: rgba(52, 211, 153, 0.4); color: #6ee7b7; }',
    '.tm-pml-v7-btn { padding: 1px 6px; border-radius: 4px; border: 1px solid rgba(129, 140, 248, 0.42); background: #27272a; color: #c7d2fe; font-size: 10px; font-weight: 600; cursor: pointer; }',
    '.tm-pml-v7-btn:hover { background: #3f3f46; color: #fff; }',
    '.tm-pml-v7-btn.compare { border-color: rgba(56, 189, 248, 0.45); color: #7dd3fc; }',
    '.tm-pml-v7-btn.hide-pg { border-color: rgba(161, 161, 170, 0.35); color: #d4d4d8; }',
    '.tm-pml-v7-btn.hide-pg.is-hidden { border-color: rgba(251, 191, 36, 0.55); background: rgba(245, 158, 11, 0.16); color: #fcd34d; }',
    '.tm-pml-v7-btn.del-pg { border-color: rgba(248, 113, 113, 0.45); color: #fca5a5; }',
    '.tm-pml-v7-picker { display: inline-flex; align-items: center; gap: 4px; padding: 2px 6px; border-radius: 6px; background: #18181b; border: 1px solid rgba(129, 140, 248, 0.55); }',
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

  function readPageInfo(blockEl) {
    var m = findPagerFraction(blockEl) || findPagerFraction(blockEl.parentElement);
    if (!m && blockEl.parentElement && blockEl.parentElement.parentElement) {
      var group = blockEl.parentElement.parentElement;
      var children = Array.from(group.children);
      var pos = children.indexOf(blockEl.parentElement);
      for (var i = pos - 1; i >= 0; i--) {
        m = findPagerFraction(children[i]);
        if (m) break;
      }
    }
    if (m) {
      return { page: m[1], total: parseInt(m[2], 10) || 1, isPaged: m[2] !== '1', label: m[1] + '/' + m[2] };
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

  function setSavedModel(turnIdx, pageNum, modelName) {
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
        setSavedModel(turnIdx, pageNum, sel.value);
        activePickerId = '';
        render();
      }
    });

    inp.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && inp.value.trim()) {
        e.preventDefault();
        setSavedModel(turnIdx, pageNum, inp.value.trim());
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
        setSavedModel(turnIdx, pageNum, chosen);
        activePickerId = '';
        render();
      }
    };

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
    wrap.appendChild(cancel);
    return wrap;
  }

  function render() {
    if (!moduleEnabled) return;
    ensureStyle();
    var ck = getCanonicalKey();
    var blocks = Core ? Core.getAssistantBlocks() : [];
    var selectedNow = getSelectedModelNow();

    /* On first visit to a chat, snapshot existing turns so we don't mislabel historical untagged replies */
    var isFreshBaseline = (ck !== baselineChatKey);
    if (isFreshBaseline) {
      baselineChatKey = ck;
      baselineTurnCount = blocks.length;
      baselinePagesByTurn = {};
      blocks.forEach(function (blk, idx) {
        baselinePagesByTurn[idx + 1] = readPageInfo(blk).total;
      });
    }

    blocks.forEach(function (blockEl, idx) {
      var turnIdx = idx + 1;
      var pInfo = readPageInfo(blockEl);
      var saved = getSavedModel(turnIdx, pInfo.page);

      /* Auto-stamp ONLY genuinely new replies or newly regenerated pages (fixes historical mislabeling!) */
      var isNewlyGeneratedTurn = !isFreshBaseline && turnIdx > baselineTurnCount;
      var prevTotalPages = baselinePagesByTurn[turnIdx] || 1;
      var isNewlyRegeneratedPage = !isFreshBaseline && pInfo.total > prevTotalPages && parseInt(pInfo.page, 10) === pInfo.total;
      var isActivelyStreamingLatest = (idx === blocks.length - 1) && Core && Core.isAIStreaming();

      if (!saved && selectedNow && (isNewlyGeneratedTurn || isNewlyRegeneratedPage || isActivelyStreamingLatest)) {
        var cleanLen = (Core ? Core.getCleanText(blockEl) : (blockEl.textContent || '')).length;
        if (cleanLen > 8) {
          setSavedModel(turnIdx, pInfo.page, selectedNow);
          saved = selectedNow;
        }
      }

      if (turnIdx > baselineTurnCount) baselineTurnCount = turnIdx;
      if (pInfo.total > (baselinePagesByTurn[turnIdx] || 0)) baselinePagesByTurn[turnIdx] = pInfo.total;

      var isUnknown = !saved;
      var text = (isUnknown ? 'Unknown' : saved) + (pInfo.isPaged ? ' [' + pInfo.label + ']' : '');
      var slotId = ck + '#' + turnIdx + ':' + pInfo.page;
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
      var isPgHidden = showPageTools && Core.isPageHidden(turnIdx, pInfo.page);
      var showExpDel = showPageTools && Core.isExperimentalDeleteEnabled();
      var sig = '🤖 ' + text + '|' + (showPageTools ? '1' : '0') + '|' + (isPgHidden ? 'H' : 'V') + '|' + (showExpDel ? 'D' : 'N');

      var pill = row.querySelector('.tm-pml-v7-pill');
      var hasPicker = !!row.querySelector('.tm-pml-v7-picker');
      if (pill && pill.dataset.renderSig === sig && pill.dataset.slotId === slotId && hasPicker === wantPicker) {
        return;
      }

      row.innerHTML = '';
      pill = document.createElement('span');
      pill.className = 'tm-pml-v7-pill' + (isUnknown ? ' unknown' : (pInfo.isPaged ? ' paged' : ''));
      pill.dataset.slotId = slotId;
      pill.dataset.renderSig = sig;
      pill.textContent = '🤖 ' + text;
      row.appendChild(pill);

      if (wantPicker) {
        row.appendChild(buildPicker(turnIdx, pInfo.page, saved));
      } else {
        var setBtn = document.createElement('button');
        setBtn.type = 'button';
        setBtn.className = 'tm-pml-v7-btn';
        setBtn.textContent = '✎ Set';
        setBtn.onclick = function (e) {
          e.stopPropagation();
          activePickerId = slotId;
          render();
        };
        row.appendChild(setBtn);

        if (showPageTools) {
          var cmpBtn = document.createElement('button');
          cmpBtn.type = 'button';
          cmpBtn.className = 'tm-pml-v7-btn compare';
          cmpBtn.title = 'Compare all pages of Turn #' + turnIdx + ' side by side (2 or 3 columns + Diff)';
          cmpBtn.textContent = '⫴ Compare';
          cmpBtn.onclick = function (e) {
            e.stopPropagation();
            Core.openPageCompare(turnIdx, blockEl);
          };
          row.appendChild(cmpBtn);

          var hideBtn = document.createElement('button');
          hideBtn.type = 'button';
          hideBtn.className = 'tm-pml-v7-btn hide-pg' + (isPgHidden ? ' is-hidden' : '');
          hideBtn.title = isPgHidden
            ? 'Unhide Page ' + pInfo.page + ' so it shows in Compare & Word Export'
            : 'Hide Page ' + pInfo.page + ' from Compare & Word Export (Cloud-Sync safe)';
          hideBtn.textContent = isPgHidden ? '🙈 Hidden' : '🙈 Hide';
          hideBtn.onclick = function (e) {
            e.stopPropagation();
            Core.togglePageHidden(turnIdx, pInfo.page);
          };
          row.appendChild(hideBtn);

          if (showExpDel) {
            var delBtn = document.createElement('button');
            delBtn.type = 'button';
            delBtn.className = 'tm-pml-v7-btn del-pg';
            delBtn.title = 'Experimental: Delete Page ' + pInfo.page + '/' + pInfo.total + ' (prompt + paired answer, requires confirmation)';
            delBtn.textContent = '🗑️';
            delBtn.onclick = function (e) {
              e.stopPropagation();
              Core.deletePageWithConfirm(turnIdx, pInfo.page, blockEl);
            };
            row.appendChild(delBtn);
          }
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
          baselineChatKey = '';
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
