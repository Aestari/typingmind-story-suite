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
  function isFeatureOn(id) { return Core ? Core.isEnabled(id) : true; }
  function getChatKey() {
    if (Core) return Core.getChatKey();
    var h = (window.location.hash || '').replace(/^#/, '');
    var p = window.location.pathname || '';
    return (h || p || 'default-chat').slice(0, 120) || 'default-chat';
  }
  function getCleanText(node) {
    if (Core) return Core.getCleanText(node);
    return (node && node.textContent ? node.textContent : '').trim();
  }
  function isPatchText(txt) {
    if (Core) return Core.isPatchPromptText(txt);
    var t = (txt || '').trim();
    return /^(?:Surgical Line-Patch Request|Fuzzy Context Revision|Style Auto-Patch Instructions|Style Constraints for Next Continuation|Strict Rewrite \/ Cut:|Revise ONLY|Patch this passage)/i.test(t);
  }

  /* =====================================================================
     SUB-MODULE 1: READER TYPOGRAPHY (Zero background full-page text scans)
     ===================================================================== */
  var Typography = (function () {
    var STORAGE_KEY = 'tm_reader_typography_v2';
    var STYLE_ID = 'tm-ext-reader-style';
    var DYNAMIC_STYLE_ID = 'tm-ext-reader-vars';
    var MENU_ROW_ID = 'tm-ext-reader-menu-row';
    var PANEL_ID = 'tm-ext-reader-panel';

    var DEFAULTS = {
      enabled: true,
      maxWidth: 960,
      fullWidth: true,
      sideMargin: 24,
      fontSize: 16,
      lineHeight: 1.65,
      paraSpacing: 1.0,
      letterSpacing: 0,
      fontFamily: 'inherit'
    };

    var settings = (function () {
      try {
        return Object.assign({}, DEFAULTS, JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}'));
      } catch (e) {
        return Object.assign({}, DEFAULTS);
      }
    })();

    var active = false;

    function saveSettings() {
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(settings)); } catch (e) {}
    }

    var uiCSS = [
      '#' + MENU_ROW_ID + ' { width: 100%; display: flex; align-items: center; gap: 12px; padding: 10px 14px; font-size: 14px; color: #f4f4f5; background: transparent; border: none; border-top: 1px solid rgba(255,255,255,0.12); cursor: pointer; text-align: left; box-sizing: border-box; }',
      '#' + MENU_ROW_ID + ':hover, #' + MENU_ROW_ID + ':active { background: rgba(255,255,255,0.08); }',
      '#' + PANEL_ID + ' { position: fixed; top: 54px; right: 24px; width: 310px; max-height: 78vh; overflow-y: auto; background: #18181b; border: 1px solid rgba(255,255,255,0.22); border-radius: 10px; box-shadow: 0 12px 30px rgba(0,0,0,0.75); z-index: 10002; padding: 14px; display: none; flex-direction: column; gap: 11px; color: #f4f4f5; font-size: 12px; }',
      '#' + PANEL_ID + '.open { display: flex; }',
      '.tm-rd-row { display: flex; flex-direction: column; gap: 4px; }',
      '.tm-rd-head { display: flex; justify-content: space-between; align-items: center; color: #d4d4d8; font-weight: 500; }',
      '.tm-rd-val { color: #38bdf8; font-variant-numeric: tabular-nums; font-weight: 600; }',
      '.tm-rd-slider { width: 100%; accent-color: #38bdf8; cursor: pointer; }',
      '.tm-rd-select { width: 100%; padding: 5px 8px; border-radius: 6px; border: 1px solid rgba(255,255,255,0.2); background: #27272a; color: #f4f4f5; font-size: 12px; }',
      '.tm-rd-actions { display: flex; justify-content: space-between; align-items: center; padding-top: 6px; border-top: 1px solid rgba(255,255,255,0.12); }',
      '.tm-rd-reset { padding: 4px 10px; border-radius: 5px; border: 1px solid rgba(255,255,255,0.2); background: #27272a; color: #e4e4e7; cursor: pointer; font-size: 11px; }',
      '.tm-rd-reset:hover { background: #3f3f46; }',
      '@media (max-width: 960px) { #' + PANEL_ID + ' { right: 12px; left: 12px; top: 56px; width: auto; max-width: 420px; margin: 0 auto; } }'
    ].join('\n');

    function ensureBaseStyle() {
      if (!document.head || document.getElementById(STYLE_ID)) return;
      var style = document.createElement('style');
      style.id = STYLE_ID;
      style.textContent = uiCSS;
      markUI(style);
      document.head.appendChild(style);
    }

    function applyTypographyCSS() {
      if (!document.head) return;
      var dyn = document.getElementById(DYNAMIC_STYLE_ID);
      if (!dyn) {
        dyn = document.createElement('style');
        dyn.id = DYNAMIC_STYLE_ID;
        markUI(dyn);
        document.head.appendChild(dyn);
      }
      if (!active || !settings.enabled) {
        dyn.textContent = '';
        return;
      }
      var widthRule = settings.fullWidth ? '100%' : settings.maxWidth + 'px';
      dyn.textContent = [
        '[data-element-id="chat-messages-container"],',
        '[data-element-id="chat-messages-container"] > div,',
        '[data-element-id="chat-messages-container"] [class*="max-w-"],',
        '[data-element-id="chat-space-wrapper"] [class*="max-w-"],',
        '[data-element-id="ai-response"],',
        '[data-element-id="user-message"],',
        'main [class*="max-w-3xl"],',
        'main [class*="max-w-4xl"],',
        'main [class*="max-w-5xl"] {',
        '  max-width: ' + widthRule + ' !important;',
        '  width: 100% !important;',
        '  box-sizing: border-box !important;',
        '}',
        '[data-element-id="chat-messages-container"] {',
        '  padding-left: ' + settings.sideMargin + 'px !important;',
        '  padding-right: ' + settings.sideMargin + 'px !important;',
        '}',
        '@media (max-width: 768px) {',
        '  [data-element-id="chat-messages-container"] {',
        '    padding-left: ' + Math.min(settings.sideMargin, 4) + 'px !important;',
        '    padding-right: ' + Math.min(settings.sideMargin, 4) + 'px !important;',
        '  }',
        '  .dynamic-chat-content-container {',
        '    padding-left: 4px !important;',
        '    padding-right: 4px !important;',
        '  }',
        '  [data-element-id="response-block"] {',
        '    padding-left: 6px !important;',
        '    padding-right: 6px !important;',
        '    margin-left: auto !important;',
        '    margin-right: auto !important;',
        '    max-width: 100% !important;',
        '    box-sizing: border-box !important;',
        '  }',
        '  [data-element-id="response-block"]:has(> div.absolute) {',
        '    padding-top: 36px !important;',
        '  }',
        '  [data-element-id="response-block"] > div.absolute {',
        '    left: 6px !important;',
        '    top: 5px !important;',
        '    transform: scale(0.82);',
        '    transform-origin: top left;',
        '  }',
        '}',
        '[data-element-id="ai-response"],',
        '[data-element-id="user-message"],',
        '[data-element-id="chat-messages-container"] .prose,',
        '[data-element-id="chat-messages-container"] .markdown-body,',
        '[data-element-id="chat-messages-container"] p,',
        '[data-element-id="chat-messages-container"] li {',
        '  font-family: ' + settings.fontFamily + ' !important;',
        '  font-size: ' + settings.fontSize + 'px !important;',
        '  line-height: ' + settings.lineHeight + ' !important;',
        '  letter-spacing: ' + settings.letterSpacing + 'em !important;',
        '}',
        '[data-element-id="chat-messages-container"] p,',
        '[data-element-id="chat-messages-container"] ul,',
        '[data-element-id="chat-messages-container"] ol,',
        '[data-element-id="chat-messages-container"] blockquote {',
        '  margin-bottom: ' + settings.paraSpacing + 'em !important;',
        '}'
      ].join('\n');
    }

    function findMoreActionsMenuContainer() {
      /* Fast scoped search: look only inside open menus/popovers instead of walking every text node on the page */
      var menus = document.querySelectorAll('[role="menu"], [data-headlessui-state="open"], [data-radix-popper-content-wrapper], div.fixed, div.absolute');
      for (var i = menus.length - 1; i >= 0; i--) {
        var m = menus[i];
        if (m.offsetParent === null) continue;
        var txt = m.textContent || '';
        if (txt.indexOf('About this chat') !== -1 && txt.indexOf('Toggle select mode') !== -1) {
          /* Find innermost container holding both */
          var inner = m.querySelector('div');
          var target = m;
          var kids = m.querySelectorAll('div');
          for (var j = kids.length - 1; j >= 0; j--) {
            var kt = kids[j].textContent || '';
            if (kt.indexOf('About this chat') !== -1 && kt.indexOf('Toggle select mode') !== -1) {
              target = kids[j];
              break;
            }
          }
          return target || inner || m;
        }
      }
      return null;
    }

    function buildPanel() {
      if (!document.body) return null;
      var panel = document.getElementById(PANEL_ID);
      if (panel) return panel;

      panel = document.createElement('div');
      panel.id = PANEL_ID;
      markUI(panel);

      function createSliderRow(label, key, min, max, step, unit, disabledCheck) {
        var row = document.createElement('div');
        row.className = 'tm-rd-row';
        var head = document.createElement('div');
        head.className = 'tm-rd-head';
        var lbl = document.createElement('span');
        lbl.textContent = label;
        var val = document.createElement('span');
        val.className = 'tm-rd-val';
        val.textContent = settings[key] + unit;
        head.appendChild(lbl);
        head.appendChild(val);

        var input = document.createElement('input');
        input.type = 'range';
        input.className = 'tm-rd-slider';
        input.min = min;
        input.max = max;
        input.step = step;
        input.value = settings[key];
        if (disabledCheck && disabledCheck()) input.disabled = true;

        input.addEventListener('input', function () {
          settings[key] = parseFloat(input.value);
          val.textContent = settings[key] + unit;
          saveSettings();
          applyTypographyCSS();
        });
        row.appendChild(head);
        row.appendChild(input);
        return { row: row, input: input, val: val };
      }

      var marginCtrl = createSliderRow('Side Margins (L/R)', 'sideMargin', 4, 240, 4, 'px');
      var widthCtrl = createSliderRow('Max Content Width', 'maxWidth', 550, 1600, 10, 'px', function () { return settings.fullWidth; });

      var fullWidthWrap = document.createElement('label');
      fullWidthWrap.style.cssText = 'display:flex;align-items:center;gap:6px;font-size:11px;color:#a1a1aa;cursor:pointer;';
      var fullWidthCb = document.createElement('input');
      fullWidthCb.type = 'checkbox';
      fullWidthCb.checked = settings.fullWidth;
      fullWidthCb.addEventListener('change', function () {
        settings.fullWidth = fullWidthCb.checked;
        widthCtrl.input.disabled = settings.fullWidth;
        widthCtrl.val.textContent = settings.fullWidth ? 'Full (100%)' : settings.maxWidth + 'px';
        saveSettings();
        applyTypographyCSS();
      });
      if (settings.fullWidth) widthCtrl.val.textContent = 'Full (100%)';
      fullWidthWrap.appendChild(fullWidthCb);
      fullWidthWrap.appendChild(document.createTextNode('Unlock full container width (use Side Margins to wrap)'));
      widthCtrl.row.appendChild(fullWidthWrap);

      var sizeCtrl = createSliderRow('Font Size', 'fontSize', 13, 24, 1, 'px');
      var lineCtrl = createSliderRow('Line Spacing', 'lineHeight', 1.2, 2.2, 0.05, 'x');
      var paraCtrl = createSliderRow('Paragraph Gap', 'paraSpacing', 0.4, 2.0, 0.1, 'em');
      var trackCtrl = createSliderRow('Letter Spacing', 'letterSpacing', -0.02, 0.08, 0.005, 'em');

      var fontRow = document.createElement('div');
      fontRow.className = 'tm-rd-row';
      var fontHead = document.createElement('div');
      fontHead.className = 'tm-rd-head';
      var fontTitle = document.createElement('span');
      fontTitle.textContent = 'Font Style';
      fontHead.appendChild(fontTitle);

      var fontSelect = document.createElement('select');
      fontSelect.className = 'tm-rd-select';
      [
        { label: 'Default App Font', val: 'inherit' },
        { label: 'Clean Sans (Inter / System)', val: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif' },
        { label: 'Editorial Serif (Georgia / Lora)', val: 'Georgia, Cambria, "Times New Roman", Times, serif' },
        { label: 'Monospace (JetBrains / Consolas)', val: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace' }
      ].forEach(function (f) {
        var opt = document.createElement('option');
        opt.value = f.val;
        opt.textContent = f.label;
        if (settings.fontFamily === f.val) opt.selected = true;
        fontSelect.appendChild(opt);
      });
      fontSelect.addEventListener('change', function () {
        settings.fontFamily = fontSelect.value;
        saveSettings();
        applyTypographyCSS();
      });
      fontRow.appendChild(fontHead);
      fontRow.appendChild(fontSelect);

      var footer = document.createElement('div');
      footer.className = 'tm-rd-actions';
      var enableLbl = document.createElement('label');
      enableLbl.style.cssText = 'display:flex;align-items:center;gap:6px;cursor:pointer;';
      var enableCb = document.createElement('input');
      enableCb.type = 'checkbox';
      enableCb.checked = settings.enabled;
      enableCb.addEventListener('change', function () {
        settings.enabled = enableCb.checked;
        saveSettings();
        applyTypographyCSS();
      });
      enableLbl.appendChild(enableCb);
      enableLbl.appendChild(document.createTextNode('Active'));

      var resetBtn = document.createElement('button');
      resetBtn.type = 'button';
      resetBtn.className = 'tm-rd-reset';
      resetBtn.textContent = 'Reset Defaults';
      resetBtn.addEventListener('click', function () {
        settings = Object.assign({}, DEFAULTS);
        saveSettings();
        applyTypographyCSS();
        panel.remove();
        var rebuilt = buildPanel();
        if (rebuilt) rebuilt.classList.add('open');
      });
      footer.appendChild(enableLbl);
      footer.appendChild(resetBtn);

      panel.appendChild(marginCtrl.row);
      panel.appendChild(widthCtrl.row);
      panel.appendChild(sizeCtrl.row);
      panel.appendChild(lineCtrl.row);
      panel.appendChild(paraCtrl.row);
      panel.appendChild(trackCtrl.row);
      panel.appendChild(fontRow);
      panel.appendChild(footer);
      document.body.appendChild(panel);
      return panel;
    }

    function injectMenuRow() {
      if (!active || document.getElementById(MENU_ROW_ID)) return;
      var menuContainer = findMoreActionsMenuContainer();
      if (!menuContainer) return;
      var panel = buildPanel();
      if (!panel) return;

      var row = document.createElement('button');
      row.id = MENU_ROW_ID;
      row.type = 'button';
      markUI(row);

      var badge = document.createElement('span');
      badge.style.cssText = 'font-weight:700;font-size:13px;width:16px;text-align:center;';
      badge.textContent = 'Aa';
      var label = document.createElement('span');
      label.textContent = 'Reader Typography (Aa)';
      row.appendChild(badge);
      row.appendChild(label);

      row.addEventListener('click', function (e) {
        e.stopPropagation();
        var moreBtn = document.querySelector('button[data-element-id="chat-header-more-button"]');
        if (moreBtn) moreBtn.click();
        setTimeout(function () { panel.classList.add('open'); }, 40);
      });
      menuContainer.appendChild(row);
    }

    var clickBound = false;
    function bindOnce() {
      if (clickBound) return;
      clickBound = true;
      document.addEventListener('click', function (e) {
        if (!active) return;
        var panel = document.getElementById(PANEL_ID);
        var mRow = document.getElementById(MENU_ROW_ID);
        if (panel && panel.classList.contains('open') && !panel.contains(e.target) && (!mRow || !mRow.contains(e.target))) {
          panel.classList.remove('open');
        }
        if (e.target && e.target.closest && e.target.closest('button[data-element-id="chat-header-more-button"]')) {
          setTimeout(injectMenuRow, 30);
          setTimeout(injectMenuRow, 120);
        }
      }, true);
    }

    function setEnabled(on) {
      active = !!on;
      ensureBaseStyle();
      bindOnce();
      applyTypographyCSS();
      if (active) {
        buildPanel();
      } else {
        var panel = document.getElementById(PANEL_ID);
        if (panel) panel.classList.remove('open');
        var row = document.getElementById(MENU_ROW_ID);
        if (row) row.remove();
      }
    }

    return { setEnabled: setEnabled };
  })();

  /* =====================================================================
     SUB-MODULE 2: CHAPTER NAVIGATOR (Zero unthrottled MutationObserver)
     ===================================================================== */
  var Chapters = (function () {
    var STYLE_ID = 'tm-ext-chapters-style';
    var DESKTOP_BTN_ID = 'tm-ext-chapters-desktop-btn';
    var MOBILE_BTN_ID = 'tm-ext-chapters-mobile-btn';
    var PANEL_ID = 'tm-ext-chapters-panel';
    var active = false;

    var css = [
      '#' + DESKTOP_BTN_ID + ' { width: 36px; height: 36px; border-radius: 8px; background: transparent; border: none; color: inherit; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; font-size: 16px; transition: background-color 0.15s; }',
      '#' + DESKTOP_BTN_ID + ':hover { background: rgba(255,255,255,0.2); }',
      '#' + MOBILE_BTN_ID + ' { display: none; align-items: center; justify-content: center; width: 36px; height: 36px; border-radius: 8px; color: inherit; background: transparent; border: none; cursor: pointer; flex-shrink: 0; font-size: 16px; transition: background-color 0.15s; }',
      '#' + MOBILE_BTN_ID + ':hover, #' + MOBILE_BTN_ID + ':active { background: rgba(255,255,255,0.2); }',
      '#' + PANEL_ID + ' { position: fixed; top: 54px; right: 24px; width: 380px; max-height: 70vh; overflow-y: auto; background: #18181b; border: 1px solid rgba(255,255,255,0.2); border-radius: 10px; box-shadow: 0 12px 28px rgba(0,0,0,0.75); z-index: 10002; padding: 5px; display: none; flex-direction: column; gap: 3px; }',
      '#' + PANEL_ID + '.open { display: flex; }',
      '.tm-ch-header { font-size: 11px; font-weight: 700; color: #6ee7b7; padding: 4px 8px 6px; border-bottom: 1px solid rgba(255,255,255,0.1); margin-bottom: 3px; display: flex; align-items: center; justify-content: space-between; }',
      '.tm-ch-item { text-align: left; padding: 6px 8px; border-radius: 6px; border: none; background: transparent; color: #e4e4e7; cursor: pointer; display: flex; flex-direction: column; gap: 2px; }',
      '.tm-ch-item:hover { background: rgba(255,255,255,0.1); }',
      '.tm-ch-title { font-weight: 700; color: #38bdf8; font-size: 11px; line-height: 1.25; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }',
      '.tm-ch-txt { color: #a1a1aa; font-size: 10.5px; line-height: 1.3; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }',
      '@keyframes tmChFlash { 0% { outline: 2px solid #38bdf8; background-color: rgba(56, 189, 248, 0.14); } 100% { outline: 2px solid transparent; background-color: transparent; } }',
      '.tm-ch-highlight { animation: tmChFlash 1.8s ease-out; border-radius: 8px; }',
      'body.tm-book-read-mode.tm-book-mobile #' + PANEL_ID + ' { top: auto; left: 0; right: 0; bottom: 0; width: 100%; max-height: 62vh; border-radius: 16px 16px 0 0; border-left: none; border-right: none; border-bottom: none; padding: 10px 10px max(14px, env(safe-area-inset-bottom, 14px)); box-sizing: border-box; }',
      'body.tm-book-read-mode.tm-book-mobile .tm-ch-item { padding: 8px 10px; background: #27272a; margin-bottom: 2px; }',
      '@media (max-width: 960px) {',
      '  #' + DESKTOP_BTN_ID + ' { display: none !important; }',
      '  #' + MOBILE_BTN_ID + ' { display: inline-flex !important; }',
      '  #' + PANEL_ID + ' { top: auto; left: 0; right: 0; bottom: 0; width: 100%; max-height: 62vh; border-radius: 16px 16px 0 0; border-left: none; border-right: none; border-bottom: none; padding: 10px; box-sizing: border-box; }',
      '  .tm-ch-item { padding: 8px 10px; background: #27272a; margin-bottom: 2px; }',
      '}'
    ].join('\n');

    function ensureStyle() {
      if (!document.head || document.getElementById(STYLE_ID)) return;
      var s = document.createElement('style');
      s.id = STYLE_ID;
      s.textContent = css;
      markUI(s);
      document.head.appendChild(s);
    }

    function makeListIcon() {
      var ns = 'http://www.w3.org/2000/svg';
      var svg = document.createElementNS(ns, 'svg');
      svg.setAttribute('width', '18');
      svg.setAttribute('height', '18');
      svg.setAttribute('viewBox', '0 0 24 24');
      svg.setAttribute('fill', 'none');
      svg.setAttribute('stroke', 'currentColor');
      svg.setAttribute('stroke-width', '1.8');
      svg.setAttribute('stroke-linecap', 'round');
      svg.setAttribute('stroke-linejoin', 'round');
      [
        ['8', '6', '21', '6'], ['8', '12', '21', '12'], ['8', '18', '21', '18'],
        ['3', '6', '3.01', '6'], ['3', '12', '3.01', '12'], ['3', '18', '3.01', '18']
      ].forEach(function (c) {
        var line = document.createElementNS(ns, 'line');
        line.setAttribute('x1', c[0]); line.setAttribute('y1', c[1]);
        line.setAttribute('x2', c[2]); line.setAttribute('y2', c[3]);
        svg.appendChild(line);
      });
      return svg;
    }

    function isAfter(a, b) {
      return Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    }

    function getPrompts() {
      if (Core) {
        var u = Core.getUserBlocks();
        if (u.length > 0) return u;
      }
      var blocks = Array.from(document.querySelectorAll('[data-element-id="user-message"], [data-message-role="user"]'));
      return blocks.filter(function (el, idx, arr) {
        return !arr.some(function (other, oIdx) { return oIdx !== idx && other.contains(el); });
      });
    }

    function extractHeadingFromAiBlock(block) {
      if (!block) return '';
      var headings = block.querySelectorAll('h1, h2, h3, h4');
      for (var h = 0; h < headings.length; h++) {
        if (headings[h].closest('button, details, summary, [data-tm-ui="1"]')) continue;
        var hText = (headings[h].textContent || '').replace(/\s+/g, ' ').trim();
        if (hText.length > 0 && hText.length <= 90) return hText;
      }
      var paragraphs = block.querySelectorAll('p, li');
      for (var p = 0; p < paragraphs.length; p++) {
        var para = paragraphs[p];
        if (para.closest('button, details, summary, [data-tm-ui="1"]')) continue;
        var pText = getCleanText(para).replace(/\s+/g, ' ');
        if (!pText) continue;
        var boldEl = para.querySelector('strong, b');
        if (boldEl) {
          var bText = (boldEl.textContent || '').replace(/\s+/g, ' ').trim();
          if (bText.length >= 2 && bText.length <= 90 && pText.indexOf(bText) === 0) return bText;
        }
        break;
      }
      return '';
    }

    function extractSnippetFromAiBlock(block, headingToSkip) {
      if (!block) return '';
      var paras = block.querySelectorAll('p, li');
      for (var i = 0; i < paras.length; i++) {
        var p = paras[i];
        if (p.closest('button, details, summary, [data-tm-ui="1"]')) continue;
        var t = getCleanText(p).replace(/\s+/g, ' ').trim();
        if (!t || /^thought for\b/i.test(t)) continue;
        if (headingToSkip && t === headingToSkip) continue;
        if (headingToSkip && t.indexOf(headingToSkip) === 0 && t.length > headingToSkip.length + 6) {
          t = t.slice(headingToSkip.length).replace(/^[\s:\-–—]+/, '').trim();
        }
        if (t.length >= 12) return t.length > 140 ? (t.slice(0, 140) + '...') : t;
      }
      var raw = getCleanText(block).replace(/\s+/g, ' ').trim();
      return raw.length > 140 ? (raw.slice(0, 140) + '...') : raw;
    }

    function findFollowingResponseHeading(promptEl, nextPromptEl) {
      var candidates = (Core ? Core.getAssistantBlocks() : []).filter(function (el) {
        if (!isAfter(promptEl, el)) return false;
        if (nextPromptEl && !isAfter(el, nextPromptEl)) return false;
        return true;
      });
      for (var i = 0; i < candidates.length; i++) {
        var found = extractHeadingFromAiBlock(candidates[i]);
        if (found) return found;
      }
      return '';
    }

    function populatePanel(panel) {
      panel.innerHTML = '';
      var inBookMode = !!(window.TMTurnFolder && typeof window.TMTurnFolder.isBookReadMode === 'function' && window.TMTurnFolder.isBookReadMode());

      /* In Book Read Mode: filter strictly to visible Story chapters (skipping hidden patches, tone/self-audit retries, audit reports & superseded drafts) */
      if (inBookMode) {
        var aiBlocks = Core ? Core.getAssistantBlocks() : Array.from(document.querySelectorAll('[data-element-id="ai-response"], [data-message-role="assistant"]'));
        var storyBlocks = aiBlocks.filter(function (ab) {
          var row = (ab.closest && (ab.closest('[class*="message-index-"]') || ab.closest('[data-element-id="response-block"]'))) || ab;
          if (row.classList && row.classList.contains('tm-tf-book-hidden')) return false;
          if (ab.dataset && ab.dataset.tmTfPatch === '1') return false;
          return true;
        });

        var hdr = document.createElement('div');
        hdr.className = 'tm-ch-header';
        hdr.innerHTML = '<span>📖 Story Chapters (' + storyBlocks.length + ')</span><span style="font-size:10px;color:#94a3b8;font-weight:500;">Filtered for Read Mode</span>';
        panel.appendChild(hdr);

        if (storyBlocks.length === 0) {
          var emptyStory = document.createElement('div');
          emptyStory.style.cssText = 'padding: 10px; text-align: center; color: #a1a1aa; font-size: 11px;';
          emptyStory.textContent = 'No story chapters found in this thread yet.';
          panel.appendChild(emptyStory);
          return;
        }

        storyBlocks.forEach(function (ab, idx) {
          var heading = extractHeadingFromAiBlock(ab);
          var snippet = extractSnippetFromAiBlock(ab, heading);
          var isAlt = !!(ab.dataset && ab.dataset.tmTfNature === 'alt-plot');

          var item = document.createElement('button');
          item.type = 'button';
          item.className = 'tm-ch-item';

          var title = document.createElement('span');
          title.className = 'tm-ch-title';
          title.textContent = (isAlt ? '🔀 ' : '') + (heading || ('Chapter ' + (idx + 1)));

          var txt = document.createElement('span');
          txt.className = 'tm-ch-txt';
          txt.textContent = snippet || ('Story section ' + (idx + 1));

          item.appendChild(title);
          item.appendChild(txt);
          item.addEventListener('click', function () {
            ab.scrollIntoView({ behavior: 'smooth', block: 'start' });
            ab.classList.remove('tm-ch-highlight');
            void ab.offsetWidth;
            ab.classList.add('tm-ch-highlight');
            panel.classList.remove('open');
          });
          panel.appendChild(item);
        });
        return;
      }

      var prompts = getPrompts();
      if (prompts.length === 0) {
        var empty = document.createElement('div');
        empty.style.cssText = 'padding: 10px; text-align: center; color: #a1a1aa; font-size: 11px;';
        empty.textContent = 'No chapters or prompts indexed in this chat yet.';
        panel.appendChild(empty);
        return;
      }

      prompts.forEach(function (el, index) {
        var rawPrompt = getCleanText(el).replace(/\s+/g, ' ').trim();
        var nextPrompt = index + 1 < prompts.length ? prompts[index + 1] : null;
        var chapterHeading = findFollowingResponseHeading(el, nextPrompt);
        var isPatch = isPatchText(rawPrompt);

        var item = document.createElement('button');
        item.type = 'button';
        item.className = 'tm-ch-item';

        var title = document.createElement('span');
        title.className = 'tm-ch-title';
        title.textContent = (isPatch ? '🩹 ' : '') + (chapterHeading || ('Prompt ' + (index + 1)));

        var txt = document.createElement('span');
        txt.className = 'tm-ch-txt';
        txt.textContent = rawPrompt.length > 140 ? rawPrompt.slice(0, 140) + '...' : rawPrompt;

        item.appendChild(title);
        item.appendChild(txt);
        item.addEventListener('click', function () {
          el.scrollIntoView({ behavior: 'smooth', block: 'center' });
          el.classList.remove('tm-ch-highlight');
          void el.offsetWidth;
          el.classList.add('tm-ch-highlight');
          panel.classList.remove('open');
        });
        panel.appendChild(item);
      });
    }

    function ensurePanel() {
      var panel = document.getElementById(PANEL_ID);
      if (!panel && document.body) {
        panel = document.createElement('div');
        panel.id = PANEL_ID;
        markUI(panel);
        document.body.appendChild(panel);
        document.addEventListener('click', function (e) {
          var dBtn = document.getElementById(DESKTOP_BTN_ID);
          var mBtn = document.getElementById(MOBILE_BTN_ID);
          var fabChBtn = document.getElementById('tm-book-mobile-chapters-fab');
          if (!panel.classList.contains('open')) return;
          if (!panel.contains(e.target) && (!dBtn || !dBtn.contains(e.target)) && (!mBtn || !mBtn.contains(e.target)) && (!fabChBtn || !fabChBtn.contains(e.target))) {
            panel.classList.remove('open');
          }
        });
      }
      return panel;
    }

    function togglePanel(e) {
      if (e) e.stopPropagation();
      var panel = ensurePanel();
      if (!panel) return;
      var opening = !panel.classList.contains('open');
      if (opening) populatePanel(panel);
      panel.classList.toggle('open', opening);
    }

    function mountButtons() {
      if (!active || !document.body) return;
      ensureStyle();
      ensurePanel();

      var searchBtn =
        document.querySelector('[data-element-id="chat-space-beginning-part"] button[data-element-id="minimap-button"]') ||
        document.querySelector('button[data-element-id="minimap-button"]');

      if (searchBtn && searchBtn.parentElement) {
        if (!document.getElementById(DESKTOP_BTN_ID)) {
          var dBtn = document.createElement('button');
          dBtn.id = DESKTOP_BTN_ID;
          dBtn.type = 'button';
          dBtn.title = 'Chapters';
          dBtn.setAttribute('aria-label', 'Chapters');
          markUI(dBtn);
          dBtn.appendChild(makeListIcon());
          dBtn.addEventListener('click', togglePanel);
          searchBtn.insertAdjacentElement('beforebegin', dBtn);
        }
        if (!document.getElementById(MOBILE_BTN_ID)) {
          var mBtn = document.createElement('button');
          mBtn.id = MOBILE_BTN_ID;
          mBtn.type = 'button';
          mBtn.title = 'Chapters';
          mBtn.setAttribute('aria-label', 'Chapters');
          markUI(mBtn);
          mBtn.appendChild(makeListIcon());
          mBtn.addEventListener('click', togglePanel);
          searchBtn.insertAdjacentElement('afterend', mBtn);
        }
      }
    }

    function removeButtons() {
      [DESKTOP_BTN_ID, MOBILE_BTN_ID].forEach(function (id) {
        var b = document.getElementById(id);
        if (b) b.remove();
      });
      var panel = document.getElementById(PANEL_ID);
      if (panel) panel.classList.remove('open');
    }

    function setEnabled(on) {
      active = !!on;
      if (active) {
        mountButtons();
        if (Core) Core.onDomChange('tm-chapters', mountButtons, { debounce: 400, pauseDuringStream: true });
      } else {
        if (Core) Core.offDomChange('tm-chapters');
        removeButtons();
      }
    }

    return {
      setEnabled: setEnabled,
      isActive: function () { return active; },
      togglePanel: togglePanel,
      makeListIcon: makeListIcon
    };
  })();

  /* =====================================================================
     SUB-MODULE 3: TURN FOLDER + AUTO-FOLD PATCHES + DISTRACTION-FREE BOOK READ MODE
     ===================================================================== */
  var TurnFolder = (function () {
    var OVERRIDES_KEY = 'tm_turn_fold_overrides_v2';
    var READ_MODE_KEY = 'tm_turn_read_mode_v2'; // Stores "Auto-Fold Completed Patches" preference (backward-compatible key)
    var NATURE_OVERRIDES_KEY = 'tm_turn_nature_overrides_v1'; // Shared per-chat manual Turn Nature overrides (live chat + Book Read Mode + DOCX Exporter)
    var STYLE_ID = 'tm-ext-turnfolder-style';
    var BOOK_BTN_ID = 'tm-book-readmode-btn';
    var TAGS_BTN_ID = 'tm-turn-tags-btn';
    var TAG_PICKER_ID = 'tm-tf-tag-picker-menu';
    var MOBILE_FAB_ID = 'tm-book-mobile-fab';
    var MOBILE_FAB_EXIT_ID = 'tm-book-mobile-exit-btn';
    var MOBILE_FAB_SPLIT_ID = 'tm-book-mobile-split-btn';
    var MOBILE_CH_FAB_ID = 'tm-book-mobile-chapters-fab';
    var MOBILE_CH_BTN_ID = 'tm-book-mobile-chapters-btn';
    var MOBILE_SB_FAB_ID = 'tm-book-mobile-sidebar-fab';
    var MOBILE_SB_BTN_ID = 'tm-book-mobile-sidebar-btn';

    function loadJSON(key, fallback) {
      try {
        var raw = localStorage.getItem(key);
        if (!raw) return fallback;
        var parsed = JSON.parse(raw);
        return parsed !== null && parsed !== undefined ? parsed : fallback;
      } catch (e) { return fallback; }
    }
    function saveJSON(key, val) {
      try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) {}
    }

    function stripLeadingTimestamp(txt) {
      return String(txt || '')
        .replace(/^\s*(?:Prompt\s*#\d+\s*[:\-–—]?\s*)?/i, '')
        .replace(/^\s*(?:\d{1,2}:\d{2}(?:\s*[AP]M)?\s*)+/i, '')
        .trim();
    }

    function makePromptFingerprint(txt) {
      return stripLeadingTimestamp(txt).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().slice(0, 56);
    }

    function getNatureOverridesForChat() {
      var all = loadJSON(NATURE_OVERRIDES_KEY, {});
      var ck = getChatKey();
      return (all && all[ck] && typeof all[ck] === 'object') ? all[ck] : {};
    }

    function setNatureOverrideForPrompt(promptTxt, kind) {
      var fp = makePromptFingerprint(promptTxt);
      if (!fp) return;
      var all = loadJSON(NATURE_OVERRIDES_KEY, {});
      var ck = getChatKey();
      if (!all[ck] || typeof all[ck] !== 'object') all[ck] = {};
      if (!kind) delete all[ck][fp];
      else all[ck][fp] = kind;
      saveJSON(NATURE_OVERRIDES_KEY, all);
    }

    function isSameStoryRewrite(prevAiText, curAiText) {
      var prevClean = stripLeadingTimestamp(prevAiText || '');
      var curClean = stripLeadingTimestamp(curAiText || '');
      if (prevClean.length < 120 || curClean.length < 120) return false;

      /* 1. Exact matching opening title / heading line (e.g., "Letting Darkchilde" == "Letting Darkchilde") */
      var pFirst = (prevClean.split(/\r?\n+/)[0] || '').replace(/^[#*_>\s]+|[#*_:\s]+$/g, '').trim().toLowerCase();
      var cFirst = (curClean.split(/\r?\n+/)[0] || '').replace(/^[#*_>\s]+|[#*_:\s]+$/g, '').trim().toLowerCase();
      if (pFirst.length >= 6 && pFirst.length <= 90 && pFirst === cFirst) return true;

      /* 2. High distinctive-word overlap in the opening ~240 words (same scene restarted!) */
      var stop = { that: 1, this: 1, with: 1, from: 1, have: 1, were: 1, been: 1, into: 1, over: 1, back: 1, down: 1, your: 1, their: 1, there: 1, they: 1, them: 1, what: 1, when: 1, where: 1, while: 1, would: 1, could: 1, should: 1, about: 1, through: 1, around: 1, against: 1, before: 1, after: 1, still: 1, just: 1, like: 1, more: 1, some: 1, then: 1, than: 1, very: 1, even: 1, only: 1, felt: 1, feel: 1, body: 1, hand: 1, hands: 1 };
      function openingWordSet(str) {
        var words = str.slice(0, 1500).toLowerCase().match(/[a-z]{4,}/g) || [];
        var set = {};
        var count = 0;
        for (var i = 0; i < words.length && count < 120; i++) {
          var w = words[i];
          if (!stop[w] && !set[w]) { set[w] = 1; count++; }
        }
        return { set: set, count: count };
      }
      var s1 = openingWordSet(prevClean);
      var s2 = openingWordSet(curClean);
      var denom = Math.min(s1.count, s2.count);
      if (denom < 20) return false;
      var shared = 0;
      Object.keys(s1.set).forEach(function (w) { if (s2.set[w]) shared++; });
      return shared >= 14 && (shared / denom) >= 0.32;
    }

    function closeTagPickerMenu() {
      var old = document.getElementById(TAG_PICKER_ID);
      if (old) old.remove();
    }

    function openTagPickerMenu(anchorEl, promptTextForPair, currentKind, hasManualOverride) {
      closeTagPickerMenu();
      if (!anchorEl || !document.body) return;
      var menu = document.createElement('div');
      menu.id = TAG_PICKER_ID;
      menu.className = 'tm-tf-tag-picker';
      markUI(menu);

      var opts = [
        { id: 'followup', label: '📘 Story / Continuation' },
        { id: 'plot_change', label: '🔀 Alternate Plot' },
        { id: 'retry_fix', label: '🔁 Appended Retry (Rewrite)' },
        { id: 'self_audit_retry', label: '🔍 Self-Audit Retry' },
        { id: 'back_patch', label: '🩹 Inline Patch' }
      ];
      opts.forEach(function (o) {
        var b = document.createElement('button');
        b.type = 'button';
        b.className = 'tm-tf-tag-opt' + (currentKind === o.id ? ' active' : '');
        b.textContent = (currentKind === o.id ? '✓ ' : '') + o.label;
        b.onclick = function (e) {
          e.stopPropagation();
          setNatureOverrideForPrompt(promptTextForPair, o.id);
          closeTagPickerMenu();
          lastTurnCountsSig = '';
          renderTurnFolders(true);
          if (Core && Core.showToast) Core.showToast('🏷️ Reassigned tag → ' + o.label + ' (saved & synced to Export)', 2200);
        };
        menu.appendChild(b);
      });

      if (hasManualOverride) {
        var rst = document.createElement('button');
        rst.type = 'button';
        rst.className = 'tm-tf-tag-opt reset';
        rst.textContent = '↺ Reset to Auto';
        rst.onclick = function (e) {
          e.stopPropagation();
          setNatureOverrideForPrompt(promptTextForPair, null);
          closeTagPickerMenu();
          lastTurnCountsSig = '';
          renderTurnFolders(true);
          if (Core && Core.showToast) Core.showToast('↺ Restored automatic tag detection', 2000);
        };
        menu.appendChild(rst);
      }

      document.body.appendChild(menu);
      var r = anchorEl.getBoundingClientRect();
      var mW = Math.min(240, window.innerWidth - 16);
      var left = Math.max(8, Math.min(window.innerWidth - mW - 8, r.left));
      var top = Math.min(window.innerHeight - 230, r.bottom + 6);
      menu.style.left = left + 'px';
      menu.style.top = Math.max(52, top) + 'px';
    }

    document.addEventListener('click', function (e) {
      var m = document.getElementById(TAG_PICKER_ID);
      if (m && e.target && !m.contains(e.target) && !(e.target.closest && e.target.closest('.tm-tf-nature-pill'))) {
        closeTagPickerMenu();
      }
    });

    var overridesByChat = loadJSON(OVERRIDES_KEY, {});
    var autoFoldPatches = localStorage.getItem(READ_MODE_KEY) === '1';
    var isBookReadMode = !!(Core && Core.isSplitChild && Core.isSplitBookMode); // Inherits Book Read Mode automatically inside Split child panes!
    var isTagsMode = false;     // OFF by default — stamps Turn Nature pills onto live turns!
    var bookExpandedPrompts = {};
    var active = false;
    var isRendering = false;
    var lastTurnCountsSig = '';

    function getChatOverrides() {
      var ck = getChatKey();
      if (!overridesByChat[ck] || typeof overridesByChat[ck] !== 'object') {
        overridesByChat[ck] = {};
      }
      return overridesByChat[ck];
    }

    function persistOverrides() {
      saveJSON(OVERRIDES_KEY, overridesByChat);
    }

    var css = [
      '.tm-tf-header-strip { display: flex; align-items: center; justify-content: flex-end; gap: 8px; padding: 0; margin-bottom: 4px; background: transparent; border: none; font-size: 11px; color: #a1a1aa; user-select: none; }',
      '.tm-tf-header-strip .tm-tf-left-info { display: none; align-items: center; gap: 6px; flex: 1; min-width: 0; }',
      '.tm-tf-strip-actions { display: inline-flex; align-items: center; gap: 5px; flex-shrink: 0; }',
      '.tm-tf-header-strip.is-folded { justify-content: space-between; padding: 4px 9px; margin-bottom: 0; border-radius: 7px; background: #141418; border: 1px solid rgba(56, 189, 248, 0.32); color: #e4e4e7; cursor: pointer; }',
      '.tm-tf-header-strip.is-folded .tm-tf-left-info { display: flex; }',
      '.tm-tf-header-strip.is-folded:hover { background: #1c1c22; border-color: rgba(56, 189, 248, 0.55); }',
      '.tm-tf-header-strip.is-folded.is-patch-turn { border-color: rgba(251, 191, 36, 0.35); }',
      '.tm-tf-toggle-btn, .tm-tf-jump-btn { display: inline-flex; align-items: center; gap: 3px; padding: 1px 6px; border-radius: 5px; border: 1px solid rgba(255,255,255,0.14); background: rgba(39, 39, 42, 0.72); color: #a1a1aa; font-size: 10px; font-weight: 600; cursor: pointer; white-space: nowrap; flex-shrink: 0; transition: color 0.14s, background-color 0.14s, border-color 0.14s; }',
      '.tm-tf-toggle-btn:hover, .tm-tf-jump-btn:hover { background: #3f3f46; color: #f4f4f5; border-color: rgba(255,255,255,0.28); }',
      '.tm-tf-jump-btn { border-color: rgba(52, 211, 153, 0.42); color: #6ee7b7; background: rgba(16, 185, 129, 0.14); }',
      '.tm-tf-jump-btn:hover { background: rgba(16, 185, 129, 0.28); color: #d1fae5; border-color: rgba(52, 211, 153, 0.7); }',
      '.tm-tf-header-strip.is-folded .tm-tf-toggle-btn, .tm-tf-header-strip.is-folded .tm-tf-jump-btn { padding: 2px 7px; font-size: 10.5px; }',
      '.tm-tf-header-strip.is-folded .tm-tf-toggle-btn { background: #27272a; color: #e4e4e7; }',
      '.tm-tf-badge-role { font-weight: 700; font-size: 10.5px; padding: 1px 6px; border-radius: 4px; flex-shrink: 0; }',
      '.tm-tf-badge-role.user { background: rgba(52, 211, 153, 0.16); color: #6ee7b7; border: 1px solid rgba(52, 211, 153, 0.35); }',
      '.tm-tf-badge-role.ai { background: rgba(56, 189, 248, 0.16); color: #7dd3fc; border: 1px solid rgba(56, 189, 248, 0.35); }',
      '.tm-tf-badge-patch { font-weight: 700; font-size: 10px; padding: 1px 6px; border-radius: 4px; background: rgba(245, 158, 11, 0.16); color: #fcd34d; border: 1px solid rgba(251, 191, 36, 0.4); flex-shrink: 0; }',
      '.tm-tf-preview { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: #a1a1aa; font-style: italic; flex: 1 1 auto; min-width: 0; }',
      '.tm-tf-folded-hidden { display: none !important; }',
      /* Pure-CSS guarantee: hides Model pill (.tm-pml-v7-row), Rescan/Clear Patch (.tm-bp-turn-bar), and all turn content whenever folded */
      '.tm-tf-turn-folded:not(:has(textarea)) > :not(.tm-tf-header-strip) { display: none !important; }',
      /* Unified Inline Patch pair (controlled by Prompt shoulder): hide paired Answer row when Prompt is folded, and hide Answer's redundant fold button */
      '.tm-tf-paired-child-hidden { display: none !important; }',
      '.tm-tf-paired-answer-toggle-hidden { display: none !important; }',

      /* Dedicated Book Read Mode & Turn Tags buttons in Composer bar (icon-only on mobile <= 767px) */
      '#' + BOOK_BTN_ID + ', #' + TAGS_BTN_ID + ' { display: inline-flex; align-items: center; gap: 4px; height: 30px; padding: 0 9px; border-radius: 8px; border: 1px solid rgba(255,255,255,0.2); background: #18181b; color: #d4d4d8; font-size: 11.5px; font-weight: 600; cursor: pointer; white-space: nowrap; transition: background-color 0.14s, border-color 0.14s, color 0.14s; }',
      '#' + BOOK_BTN_ID + ':hover, #' + TAGS_BTN_ID + ':hover { background: #27272a; color: #fff; border-color: rgba(255,255,255,0.34); }',
      '#' + BOOK_BTN_ID + '.active { background: rgba(16, 185, 129, 0.22); border-color: rgba(52, 211, 153, 0.7); color: #a7f3d0; }',
      '#' + TAGS_BTN_ID + '.active { background: rgba(139, 92, 246, 0.24); border-color: rgba(167, 139, 250, 0.72); color: #ede9fe; }',
      '@media (max-width: 767px) { #' + BOOK_BTN_ID + ' .tm-tf-book-lbl, #' + TAGS_BTN_ID + ' .tm-tf-book-lbl { display: none !important; } #' + BOOK_BTN_ID + ', #' + TAGS_BTN_ID + ' { padding: 0 7px; } }',

      /* Live Turn-Nature Tag Pills (visible & clickable to reassign when 🏷️ Tags Mode is active) */
      '.tm-tf-nature-pill { display: none; align-items: center; gap: 4px; font-size: 10px; font-weight: 700; padding: 1px 7px; border-radius: 999px; white-space: nowrap; flex-shrink: 0; border: 1px solid transparent; cursor: pointer; transition: filter 0.12s, transform 0.12s; }',
      '.tm-tf-nature-pill:hover { filter: brightness(1.18); transform: scale(1.03); }',
      'body.tm-turn-tags-mode .tm-tf-nature-pill { display: inline-flex; }',
      '.tm-tf-tag-picker { position: fixed; z-index: 10045; min-width: 205px; background: #14161e; border: 1px solid rgba(167, 139, 250, 0.5); border-radius: 9px; padding: 5px; box-shadow: 0 12px 32px rgba(0,0,0,0.78); display: flex; flex-direction: column; gap: 3px; font-family: system-ui, -apple-system, sans-serif; }',
      '.tm-tf-tag-opt { text-align: left; padding: 6px 9px; border-radius: 6px; border: 1px solid transparent; background: transparent; color: #e4e4e7; font-size: 11.5px; font-weight: 600; cursor: pointer; }',
      '.tm-tf-tag-opt:hover { background: rgba(255,255,255,0.08); }',
      '.tm-tf-tag-opt.active { background: rgba(139, 92, 246, 0.22); border-color: rgba(167, 139, 250, 0.55); color: #ede9fe; }',
      '.tm-tf-tag-opt.reset { border-top: 1px solid rgba(255,255,255,0.1); margin-top: 2px; padding-top: 7px; color: #fca5a5; }',
      '.tm-tf-nature-pill.story { background: rgba(16, 185, 129, 0.15); border-color: rgba(52, 211, 153, 0.4); color: #6ee7b7; }',
      '.tm-tf-nature-pill.alt-plot { background: rgba(168, 85, 247, 0.18); border-color: rgba(192, 132, 252, 0.48); color: #e9d5ff; }',
      '.tm-tf-nature-pill.retry { background: rgba(59, 130, 246, 0.18); border-color: rgba(96, 165, 250, 0.48); color: #bfdbfe; }',
      '.tm-tf-nature-pill.self-audit { background: rgba(6, 182, 212, 0.18); border-color: rgba(34, 211, 238, 0.48); color: #a5f3fc; }',
      '.tm-tf-nature-pill.patch { background: rgba(245, 158, 11, 0.18); border-color: rgba(251, 191, 36, 0.48); color: #fde68a; }',
      '.tm-tf-nature-pill.audit-rep { background: rgba(236, 72, 153, 0.18); border-color: rgba(244, 114, 182, 0.48); color: #fbcfe8; }',
      '.tm-tf-nature-pill.superseded { background: rgba(113, 113, 122, 0.22); border-color: rgba(161, 161, 170, 0.45); color: #d4d4d8; border-style: dashed; }',
      'body.tm-turn-tags-mode .tm-tf-superseded-turn { opacity: 0.62; }',

      /* Distraction-Free Book Read Mode Styling */
      '.tm-tf-book-hidden { display: none !important; }',
      '.tm-tf-book-summary-row { display: none; align-items: center; gap: 8px; padding: 5px 11px; margin: 2px 0; border-radius: 8px; background: rgba(255,255,255,0.03); border: 1px dashed rgba(148, 163, 184, 0.28); color: #94a3b8; font-size: 11.5px; cursor: pointer; user-select: none; transition: background-color 0.14s, border-color 0.14s; }',
      '.tm-tf-book-summary-row:hover { background: rgba(255,255,255,0.06); border-color: rgba(148, 163, 184, 0.5); color: #e2e8f0; }',
      '.tm-tf-book-summary-row.alt-plot { background: rgba(168, 85, 247, 0.08); border-color: rgba(192, 132, 252, 0.42); color: #d8b4fe; }',
      '.tm-tf-book-summary-row.alt-plot:hover { background: rgba(168, 85, 247, 0.15); border-color: rgba(192, 132, 252, 0.68); }',
      '.tm-tf-book-sum-badge { font-size: 10px; font-weight: 700; padding: 1px 6px; border-radius: 4px; background: rgba(56, 189, 248, 0.14); color: #7dd3fc; border: 1px solid rgba(56, 189, 248, 0.32); white-space: nowrap; flex-shrink: 0; }',
      '.tm-tf-book-summary-row.alt-plot .tm-tf-book-sum-badge { background: rgba(168, 85, 247, 0.2); color: #e9d5ff; border-color: rgba(192, 132, 252, 0.5); }',
      '.tm-tf-book-sum-text { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-style: italic; flex: 1 1 auto; min-width: 0; }',
      'body.tm-book-read-mode .tm-tf-book-summary-row { display: flex; }',
      'body.tm-book-read-mode .tm-tf-book-prompt-collapsed { background: transparent !important; padding: 0 !important; width: 100% !important; box-shadow: none !important; border: none !important; }',
      'body.tm-book-read-mode .tm-tf-book-prompt-collapsed > :not(.tm-tf-book-summary-row) { display: none !important; }',
      /* Hide all editing chrome, reasoning "Thought for Xs" blocks, and message hover action bars (timestamp | regenerate | edit | copy | more) while Book Read Mode is active */
      'body.tm-book-read-mode .tm-pml-v7-row, body.tm-book-read-mode .tm-bp-patched-pill, body.tm-book-read-mode .tm-bp-original-text, body.tm-book-read-mode .tm-bp-turn-bar, body.tm-book-read-mode .tm-tf-header-strip, body.tm-book-read-mode .tm-tf-book-thought-hidden, body.tm-book-read-mode .tm-tf-book-msgbar-hidden { display: none !important; }',
      'body.tm-book-read-mode [data-element-id="response-block"] [data-element-id="message-actions"], body.tm-book-read-mode [data-element-id="response-block"] [data-element-id="response-block-actions"], body.tm-book-read-mode [data-element-id="response-block"] div:has(> button[data-element-id="copy-button"]), body.tm-book-read-mode [data-element-id="response-block"] div:has(> button[data-element-id="edit-message-button"]), body.tm-book-read-mode [data-element-id="response-block"] div:has(> button[data-element-id="more-actions-button"]), body.tm-book-read-mode [data-element-id="response-block"] div:has(> button[data-element-id="regenerate-message-button"]) { display: none !important; }',
      'body.tm-book-read-mode .tm-bp-patched-block { border-left: none !important; background: transparent !important; padding-left: 0 !important; }',
      /* Full-screen Mobile Book Read Mode (folded & unfolded phones): hide top bar + bottom composer + toolbar so text stretches edge-to-edge */
      'body.tm-book-read-mode.tm-book-mobile .tm-tf-book-mobile-hide-composer, body.tm-book-read-mode.tm-book-mobile .tm-tf-book-mobile-hide-header, body.tm-book-read-mode.tm-book-mobile [data-element-id="chat-space-beginning-part"], body.tm-book-read-mode.tm-book-mobile #tm-core-hub-dock, body.tm-book-read-mode.tm-book-mobile #tm-sl-patch-queue-tray { display: none !important; }',
      'body.tm-book-read-mode.tm-book-mobile [data-element-id="chat-space-middle-part"] { padding-bottom: 58px !important; }',
      'body.tm-book-read-mode.tm-book-mobile:not(.tm-split-host-active):not(.tm-split-child-pane) .dynamic-chat-content-container { padding-left: 4px !important; padding-right: 4px !important; }',
      'body.tm-book-read-mode.tm-book-mobile:not(.tm-split-host-active):not(.tm-split-child-pane) [data-element-id="chat-messages-container"] { padding-left: 4px !important; padding-right: 4px !important; }',
      'body.tm-book-read-mode.tm-book-mobile:not(.tm-split-host-active):not(.tm-split-child-pane) [data-element-id="response-block"] { padding-left: 8px !important; padding-right: 8px !important; }',
      '#' + MOBILE_FAB_ID + ' { position: fixed; right: 14px; bottom: max(14px, env(safe-area-inset-bottom, 14px)); z-index: 9520; display: none; align-items: center; gap: 6px; padding: 4px; border-radius: 999px; background: rgba(20, 22, 28, 0.84); border: 1px solid rgba(52, 211, 153, 0.45); backdrop-filter: blur(10px); box-shadow: 0 6px 20px rgba(0, 0, 0, 0.55); }',
      '#' + MOBILE_CH_FAB_ID + ' { position: fixed; left: 14px; bottom: max(14px, env(safe-area-inset-bottom, 14px)); z-index: 9520; display: none; align-items: center; padding: 4px; border-radius: 999px; background: rgba(20, 22, 28, 0.84); border: 1px solid rgba(56, 189, 248, 0.45); backdrop-filter: blur(10px); box-shadow: 0 6px 20px rgba(0, 0, 0, 0.55); }',
      '#' + MOBILE_SB_FAB_ID + ' { position: fixed; left: 12px; top: max(10px, env(safe-area-inset-top, 10px)); z-index: 9520; display: none; align-items: center; padding: 4px; border-radius: 999px; background: rgba(20, 22, 28, 0.82); border: 1px solid rgba(255, 255, 255, 0.22); backdrop-filter: blur(10px); box-shadow: 0 6px 20px rgba(0, 0, 0, 0.55); }',
      'body.tm-book-read-mode.tm-book-mobile:not(.tm-split-host-active) #' + MOBILE_FAB_ID + '.tm-book-fab-visible, body.tm-book-read-mode.tm-book-mobile:not(.tm-split-host-active) #' + MOBILE_CH_FAB_ID + '.tm-book-fab-visible, body.tm-book-read-mode.tm-book-mobile:not(.tm-split-host-active) #' + MOBILE_SB_FAB_ID + '.tm-book-fab-visible { display: inline-flex; }',
      '#' + MOBILE_FAB_EXIT_ID + ', #' + MOBILE_FAB_SPLIT_ID + ', #' + MOBILE_CH_BTN_ID + ', #' + MOBILE_SB_BTN_ID + ' { display: inline-flex; align-items: center; justify-content: center; width: 34px; height: 34px; padding: 0; border-radius: 999px; cursor: pointer; font-size: 15px; line-height: 1; transition: background-color 0.14s, border-color 0.14s, transform 0.14s; }',
      '#' + MOBILE_FAB_EXIT_ID + ' { border: 1px solid rgba(52, 211, 153, 0.72); background: rgba(16, 185, 129, 0.24); color: #a7f3d0; }',
      '#' + MOBILE_FAB_EXIT_ID + ':active { transform: scale(0.94); }',
      '#' + MOBILE_FAB_SPLIT_ID + ' { border: 1px solid rgba(255, 255, 255, 0.22); background: rgba(39, 39, 46, 0.85); color: #e4e4e7; }',
      '#' + MOBILE_FAB_SPLIT_ID + ':active { transform: scale(0.94); }',
      '#' + MOBILE_CH_BTN_ID + ' { border: 1px solid rgba(56, 189, 248, 0.55); background: rgba(14, 165, 233, 0.18); color: #bae6fd; }',
      '#' + MOBILE_CH_BTN_ID + ':active { transform: scale(0.94); }',
      '#' + MOBILE_SB_BTN_ID + ' { border: 1px solid rgba(255, 255, 255, 0.2); background: rgba(39, 39, 46, 0.82); color: #e4e4e7; }',
      '#' + MOBILE_SB_BTN_ID + ':active { transform: scale(0.94); }'
    ].join('\n');

    function ensureStyle() {
      if (!document.head || document.getElementById(STYLE_ID)) return;
      var s = document.createElement('style');
      s.id = STYLE_ID;
      s.textContent = css;
      markUI(s);
      document.head.appendChild(s);
    }

    function syncReadModeDockButton() {
      if (!Core) return;
      Core.removeDockButton('tm-hub-readmode-btn');
      if (Core.isSplitChild) return;

      var bookBtn = document.getElementById(BOOK_BTN_ID);
      if (!bookBtn && typeof Core.registerComposerButton === 'function') {
        bookBtn = Core.registerComposerButton(BOOK_BTN_ID, {
          order: 8,
          html: '<span>📖</span><span class="tm-tf-book-lbl">Read</span>',
          title: 'Toggle Clean Book Read Mode (hides pills, patches, superseded retries & folds follow-up prompts)',
          onClick: function () { setBookReadMode(!isBookReadMode); }
        });
      }
      if (bookBtn) {
        bookBtn.classList.toggle('active', isBookReadMode);
        var bLbl = bookBtn.querySelector('.tm-tf-book-lbl');
        if (bLbl) bLbl.textContent = isBookReadMode ? 'Reading' : 'Read';
      }

      var tagsBtn = document.getElementById(TAGS_BTN_ID);
      if (!tagsBtn && typeof Core.registerComposerButton === 'function') {
        tagsBtn = Core.registerComposerButton(TAGS_BTN_ID, {
          order: 9,
          html: '<span>🏷️</span><span class="tm-tf-book-lbl">Tags</span>',
          title: 'Toggle Turn Nature Tags (labels Story, Alternate Plot, Self-Audit Retry, Appended Retry, Inline Patch & Superseded turns)',
          onClick: function () { setTagsMode(!isTagsMode); }
        });
      }
      if (tagsBtn) {
        tagsBtn.classList.toggle('active', isTagsMode);
        var tLbl = tagsBtn.querySelector('.tm-tf-book-lbl');
        if (tLbl) tLbl.textContent = isTagsMode ? 'Tagged' : 'Tags';
      }
    }

    function isMobileBookViewport() {
      var isTouchUA = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent || '');
      var isCoarse = false;
      try { isCoarse = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches); } catch (e) {}
      return isTouchUA || isCoarse || window.innerWidth <= 960;
    }

    function isSafeComposerNode(el) {
      if (!el || el === document.body || el === document.documentElement || el.tagName === 'MAIN') return false;
      if (el.getAttribute && el.getAttribute('data-element-id') === 'chat-space-middle-part') return false;
      if (el.getAttribute && el.getAttribute('data-element-id') === 'chat-space-background') return false;
      if (el.querySelector && el.querySelector('[data-element-id="chat-space-middle-part"], [data-element-id="chat-space-background"], [data-element-id="chat-space-wrapper"], [data-element-id="chat-header"], [data-element-id="nav-container"], [data-element-id="workspace-bar"], [data-element-id="ai-response"], [data-element-id="user-message"]')) {
        return false;
      }
      return true;
    }

    function isSafeHeaderNode(el) {
      if (!el || el === document.body || el === document.documentElement || el.tagName === 'MAIN') return false;
      if (el.getAttribute && (el.getAttribute('data-element-id') === 'chat-space-middle-part' || el.getAttribute('data-element-id') === 'chat-space-background' || el.getAttribute('data-element-id') === 'chat-space-end-part')) return false;
      if (el.querySelector && el.querySelector('[data-element-id="chat-space-middle-part"], [data-element-id="chat-space-background"], [data-element-id="chat-space-wrapper"], [data-element-id="chat-space-end-part"], [data-element-id="nav-container"], [data-element-id="workspace-bar"], [data-element-id="ai-response"], [data-element-id="user-message"]')) {
        return false;
      }
      return true;
    }

    function clearMobileComposerHide() {
      document.querySelectorAll('.tm-tf-book-mobile-hide-composer, .tm-tf-book-mobile-hide-header').forEach(function (n) {
        n.classList.remove('tm-tf-book-mobile-hide-composer', 'tm-tf-book-mobile-hide-header');
      });
    }

    function ensureMobileChaptersFab() {
      if (!document.body || (Core && Core.isSplitChild)) return null;
      var chFab = document.getElementById(MOBILE_CH_FAB_ID);
      if (!chFab) {
        chFab = document.createElement('div');
        chFab.id = MOBILE_CH_FAB_ID;
        markUI(chFab);

        var chBtn = document.createElement('button');
        chBtn.type = 'button';
        chBtn.id = MOBILE_CH_BTN_ID;
        chBtn.title = 'Story Chapters';
        chBtn.setAttribute('aria-label', 'Story Chapters');
        if (Chapters && typeof Chapters.makeListIcon === 'function') {
          chBtn.appendChild(Chapters.makeListIcon());
        } else {
          chBtn.textContent = '☰';
        }
        chBtn.onclick = function (e) {
          if (Chapters && typeof Chapters.togglePanel === 'function') {
            Chapters.togglePanel(e);
          }
        };
        chFab.appendChild(chBtn);
        document.body.appendChild(chFab);
      }
      return chFab;
    }

    function openNativeSidebarFromReadMode() {
      var btn = null;
      /* Check the chat top header FIRST — on folded & unfolded mobile, its first non-TM button is TypingMind's native ⇒ open-sidebar button */
      var hdr = document.querySelector('[data-element-id="chat-space-beginning-part"]');
      if (hdr) {
        btn =
          hdr.querySelector('button[data-element-id*="sidebar"]') ||
          hdr.querySelector('button[aria-label*="sidebar" i]') ||
          hdr.querySelector('button[aria-label*="menu" i]');
        if (!btn) {
          var hdrBtns = hdr.querySelectorAll('button');
          for (var i = 0; i < hdrBtns.length; i++) {
            if (!hdrBtns[i].closest('[data-tm-ui="1"]')) {
              btn = hdrBtns[i];
              break;
            }
          }
        }
      }
      if (!btn) {
        btn =
          document.querySelector('button[data-element-id="open-sidebar-button"]') ||
          document.querySelector('button[data-element-id="sidebar-open-button"]');
      }
      if (!btn) {
        var railBtn = document.querySelector('button[data-element-id="workspace-logo-button-compact"]');
        if (railBtn && railBtn.offsetParent !== null) btn = railBtn;
      }
      if (btn && typeof btn.click === 'function') {
        btn.click();
        setTimeout(syncMobileBookChrome, 180);
      }
    }

    function ensureMobileSidebarFab() {
      if (!document.body || (Core && Core.isSplitChild)) return null;
      var sbFab = document.getElementById(MOBILE_SB_FAB_ID);
      if (!sbFab) {
        sbFab = document.createElement('div');
        sbFab.id = MOBILE_SB_FAB_ID;
        markUI(sbFab);

        var sbBtn = document.createElement('button');
        sbBtn.type = 'button';
        sbBtn.id = MOBILE_SB_BTN_ID;
        sbBtn.title = 'Open Sidebar (switch threads while staying in Read Mode)';
        sbBtn.setAttribute('aria-label', 'Open Sidebar');
        sbBtn.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="3" y1="6" x2="14" y2="6"/><line x1="3" y1="12" x2="14" y2="12"/><line x1="3" y1="18" x2="14" y2="18"/><polyline points="17 8 21 12 17 16"/></svg>';
        sbBtn.onclick = function (e) {
          e.stopPropagation();
          openNativeSidebarFromReadMode();
        };
        sbFab.appendChild(sbBtn);
        document.body.appendChild(sbFab);
      }
      return sbFab;
    }

    function ensureMobileBookFab() {
      if (!document.body || (Core && Core.isSplitChild)) return null;
      var fab = document.getElementById(MOBILE_FAB_ID);
      if (!fab) {
        fab = document.createElement('div');
        fab.id = MOBILE_FAB_ID;
        markUI(fab);

        var exitBtn = document.createElement('button');
        exitBtn.type = 'button';
        exitBtn.id = MOBILE_FAB_EXIT_ID;
        exitBtn.title = 'Exit Book Read Mode (restore prompt & toolbar)';
        exitBtn.setAttribute('aria-label', 'Exit Book Read Mode');
        exitBtn.textContent = '📖';
        exitBtn.onclick = function (e) {
          e.stopPropagation();
          setBookReadMode(false);
        };
        fab.appendChild(exitBtn);

        var splitBtn = document.createElement('button');
        splitBtn.type = 'button';
        splitBtn.id = MOBILE_FAB_SPLIT_ID;
        splitBtn.title = 'Open Live Split Columns';
        splitBtn.setAttribute('aria-label', 'Open Live Split Columns');
        splitBtn.innerHTML = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2"/><line x1="12" y1="3" x2="12" y2="21"/></svg>';
        splitBtn.onclick = function (e) {
          e.stopPropagation();
          if (Core && typeof Core.openPageCompare === 'function') {
            Core.openPageCompare(1);
          }
        };
        fab.appendChild(splitBtn);
        document.body.appendChild(fab);
      }
      return fab;
    }

    function syncMobileBookChrome() {
      var isSplitChildMobBook = !!(Core && Core.isSplitChild && Core.isSplitBookMode && Core.isSplitMobileBook);
      var isMob = isMobileBookViewport() || isSplitChildMobBook;
      var onChat = !Core || typeof Core.isChatPageVisible !== 'function' || Core.isChatPageVisible();
      var spendingOpen = !!document.getElementById('tm-usage-spending-page');
      var mobileReadActive = !!(active && isBookReadMode && isMob && (!Core || !Core.isSplitChild || isSplitChildMobBook));

      if (document.body) {
        document.body.classList.toggle('tm-book-mobile', mobileReadActive);
      }

      if (!mobileReadActive) {
        clearMobileComposerHide();
        var oldFab = document.getElementById(MOBILE_FAB_ID);
        if (oldFab) oldFab.classList.remove('tm-book-fab-visible');
        var oldChFab = document.getElementById(MOBILE_CH_FAB_ID);
        if (oldChFab) oldChFab.classList.remove('tm-book-fab-visible');
        var oldSbFab = document.getElementById(MOBILE_SB_FAB_ID);
        if (oldSbFab) oldSbFab.classList.remove('tm-book-fab-visible');
        return;
      }

      /* Hide the top chat header bar cleanly so prose starts right at the top of the screen */
      var begPart = document.querySelector('[data-element-id="chat-space-beginning-part"]');
      if (begPart && isSafeHeaderNode(begPart)) {
        var topBeg = begPart;
        var hSteps = 0;
        while (topBeg.parentElement && hSteps < 3 && isSafeHeaderNode(topBeg.parentElement)) {
          topBeg = topBeg.parentElement;
          hSteps++;
        }
        topBeg.classList.add('tm-tf-book-mobile-hide-header');
      }

      /* Hide the bottom prompt box + entire toolbar row above it (model toggle, plugins, Not This, View Offences, Tags, Linter, Side Dock, New chat, Regenerate) */
      var endPart = document.querySelector('[data-element-id="chat-space-end-part"]');
      if (endPart && isSafeComposerNode(endPart)) {
        var topEnd = endPart;
        var steps = 0;
        while (topEnd.parentElement && steps < 4 && isSafeComposerNode(topEnd.parentElement)) {
          topEnd = topEnd.parentElement;
          steps++;
        }
        topEnd.classList.add('tm-tf-book-mobile-hide-composer');
      }

      var actionBtns = document.getElementById('elements-in-action-buttons');
      if (actionBtns && isSafeComposerNode(actionBtns)) {
        var topAct = actionBtns;
        var aSteps = 0;
        while (topAct.parentElement && aSteps < 5 && isSafeComposerNode(topAct.parentElement)) {
          topAct = topAct.parentElement;
          aSteps++;
        }
        topAct.classList.add('tm-tf-book-mobile-hide-composer');
      }

      /* Show compact floating bottom-right pill with 📖 Exit (+ ⊞ Split Columns when unfolded on multi-page threads) */
      var fab = ensureMobileBookFab();
      if (fab) {
        fab.classList.toggle('tm-book-fab-visible', !!(onChat && !spendingOpen));
        var splitBtn = document.getElementById(MOBILE_FAB_SPLIT_ID);
        if (splitBtn) {
          var turn1Pager = (Core && Core.isEnabled && Core.isEnabled('pageCompare') && window.innerWidth >= 640 && typeof Core.findNativePagerForTurn === 'function')
            ? Core.findNativePagerForTurn(1)
            : null;
          var showSplit = !!(turn1Pager && turn1Pager.totalPages > 1);
          splitBtn.style.display = showSplit ? 'inline-flex' : 'none';
          if (showSplit) {
            splitBtn.title = 'Live Split Columns (Turn #1 • ' + turn1Pager.totalPages + ' pages)';
          }
        }
      }

      /* Show compact floating bottom-left Story Chapters pill */
      var chFab = ensureMobileChaptersFab();
      if (chFab) {
        var chOn = !!(Chapters && typeof Chapters.isActive === 'function' ? Chapters.isActive() : true);
        chFab.classList.toggle('tm-book-fab-visible', !!(onChat && !spendingOpen && chOn));
      }

      /* Show compact floating top-left Sidebar pill so user can switch stories without exiting Read Mode */
      var sbFab = ensureMobileSidebarFab();
      if (sbFab) {
        sbFab.classList.toggle('tm-book-fab-visible', !!(onChat && !spendingOpen));
      }
    }

    function getOuterTurnRow(innerEl) {
      if (!innerEl) return null;
      var msgIdxRow = innerEl.closest && innerEl.closest('[class*="message-index-"]');
      if (msgIdxRow) return msgIdxRow;
      var respBlk = innerEl.closest && innerEl.closest('[data-element-id="response-block"]');
      if (respBlk) return respBlk;
      var root = document.querySelector('.dynamic-chat-content-container') || document.querySelector('[data-element-id="chat-space-wrapper"]') || document.querySelector('main') || document.body;
      var best = innerEl;
      var cur = innerEl.parentElement;
      for (var up = 0; up < 7 && cur && cur !== root && cur !== document.body; up++) {
        var rbs = cur.querySelectorAll('[data-element-id="response-block"]').length;
        if (rbs > 1) break;
        best = cur;
        cur = cur.parentElement;
      }
      return best;
    }

    function syncBookMessageActionBars(outerRow, hideBars) {
      if (!outerRow || !outerRow.querySelectorAll) return;
      if (!hideBars) {
        outerRow.querySelectorAll('.tm-tf-book-msgbar-hidden').forEach(function (n) {
          n.classList.remove('tm-tf-book-msgbar-hidden');
        });
        return;
      }
      var divs = outerRow.querySelectorAll('div');
      for (var i = 0; i < divs.length; i++) {
        var d = divs[i];
        if (d.closest('[data-tm-ui="1"]') || d.classList.contains('tm-tf-book-msgbar-hidden')) continue;
        if (d.querySelector('p, h1, h2, h3, h4, blockquote, pre, textarea, [data-element-id="ai-response"], [data-element-id="user-message"]')) continue;
        var btns = Array.from(d.querySelectorAll(':scope > button, :scope > div > button')).filter(function (b) { return !b.closest('[data-tm-ui="1"]'); });
        if (btns.length < 2 || btns.length > 8) continue;
        var txt = (d.textContent || '').replace(/\s+/g, ' ').trim();
        if (txt.length > 36 || /\b\d+\s*\/\s*\d+\b/.test(txt)) continue;
        var looksLikeMsgBar = /\b\d{1,2}:\d{2}\b/.test(txt);
        if (!looksLikeMsgBar) {
          for (var j = 0; j < btns.length; j++) {
            var sig = ((btns[j].getAttribute('data-element-id') || '') + ' ' + (btns[j].getAttribute('aria-label') || '') + ' ' + (btns[j].getAttribute('title') || '')).toLowerCase();
            if (/\b(?:copy|edit|regenerate|retry|more)\b/.test(sig)) {
              looksLikeMsgBar = true;
              break;
            }
          }
        }
        if (looksLikeMsgBar) {
          d.classList.add('tm-tf-book-msgbar-hidden');
        }
      }
    }

    function syncAllBookThoughts(hideThoughts) {
      if (!hideThoughts) {
        document.querySelectorAll('.tm-tf-book-thought-hidden').forEach(function (n) {
          n.classList.remove('tm-tf-book-thought-hidden');
        });
        return;
      }
      var root =
        document.querySelector('.dynamic-chat-content-container') ||
        document.querySelector('[data-element-id="chat-space-middle-part"]') ||
        document.querySelector('main');
      if (!root) return;

      var nodes = root.querySelectorAll('button, summary, details, div, span');
      for (var i = 0; i < nodes.length; i++) {
        var el = nodes[i];
        if (el.closest('[data-tm-ui="1"], .tm-tf-book-thought-hidden, .tm-tf-book-hidden, [data-element-id="user-message"], [data-message-role="user"]')) continue;
        if (el.closest('.prose p, .markdown-body p')) continue;
        if (el.children.length > 4) continue;
        if (el.querySelector('[data-element-id="ai-response"], [data-element-id="user-message"], .prose, .markdown-body, h1, h2, h3, h4')) continue;

        var txt = (el.textContent || '').replace(/\s+/g, ' ').trim();
        if (txt.length < 6 || txt.length > 64) continue;
        if (!/^(?:Thought\s+for\b|Thinking(?:\.\.\.|…|\s+process|\s+for\b)?$)/i.test(txt)) continue;

        /* Prefer hiding the full <details> or compact thought container around the label */
        var target = el;
        var det = el.closest('details');
        if (det && !det.querySelector('[data-element-id="ai-response"], .prose, .markdown-body')) {
          target = det;
        } else {
          var steps = 0;
          while (target.parentElement && steps < 4) {
            var p = target.parentElement;
            if (p === root || p.getAttribute('data-element-id') === 'response-block' || (p.className && String(p.className).indexOf('message-index-') !== -1)) break;
            if (p.children.length > 3 || p.querySelector('[data-element-id="ai-response"], [data-element-id="user-message"], .prose, .markdown-body, h1, h2, h3, h4')) break;
            target = p;
            steps++;
          }
        }

        /* If this thought block sits in its own standalone message row (with its own avatar and no story prose), hide the whole row! */
        var row = target.closest('[class*="message-index-"]') || target.closest('[data-element-id="response-block"]');
        if (row && !row.querySelector('[data-element-id="ai-response"], [data-element-id="user-message"]')) {
          var rowTxtLen = (row.textContent || '').replace(/\s+/g, ' ').trim().length;
          var tgtTxtLen = (target.textContent || '').replace(/\s+/g, ' ').trim().length;
          if (rowTxtLen - tgtTxtLen <= 40) {
            row.classList.add('tm-tf-book-thought-hidden');
            continue;
          }
        }
        target.classList.add('tm-tf-book-thought-hidden');
      }
    }

    function setTurnFoldVisualState(container, strip, folded) {
      if (!container || !strip) return;
      strip.classList.toggle('is-folded', folded);
      var toggleBtn = strip.querySelector('.tm-tf-toggle-btn');
      if (toggleBtn) toggleBtn.textContent = folded ? '▸ Unfold' : '▾ Fold';

      var hasActiveEditor = !!container.querySelector('textarea');
      var shouldHide = !!(folded && !hasActiveEditor);
      container.classList.toggle('tm-tf-turn-folded', shouldHide);

      Array.from(container.children).forEach(function (child) {
        if (child === strip || child.classList.contains('tm-tf-book-summary-row')) return;
        if (shouldHide) child.classList.add('tm-tf-folded-hidden');
        else child.classList.remove('tm-tf-folded-hidden');
      });

      /* Sync paired Inline Patch Answer row with its controlling Prompt shoulder */
      var pairedAnsRow = container._tmTfPairedAnswerRow;
      var pairedAnsEl = container._tmTfPairedAnswerEl;
      if (pairedAnsRow) {
        var ansEditing = !!(pairedAnsRow.querySelector && pairedAnsRow.querySelector('textarea'));
        pairedAnsRow.classList.toggle('tm-tf-paired-child-hidden', shouldHide && !ansEditing);
      }
      if (pairedAnsEl) {
        pairedAnsEl.classList.remove('tm-tf-turn-folded');
        Array.from(pairedAnsEl.children).forEach(function (ch) {
          ch.classList.remove('tm-tf-folded-hidden');
        });
      }
    }

    function isTurnFolded(turnKey, isPatch, overrides, keepOpenForReview, hasNewerTurnBelow) {
      if (Object.prototype.hasOwnProperty.call(overrides, turnKey)) {
        return overrides[turnKey] === true;
      }
      if (keepOpenForReview) return false;
      return autoFoldPatches && isPatch && hasNewerTurnBelow;
    }

    function hasUnappliedPatchButton(blockEl) {
      if (!blockEl || !blockEl.querySelector) return false;
      return !!blockEl.querySelector('.tm-bp-turn-bar .tm-bp-btn.amber');
    }

    /* Smart Book Read Mode & Turn-Nature Classifier (mirrors Export Manager + Self-Audit Retry + Alternate Plot + Length/Pacing/Element Rewrites!) */
    function isSelfAuditPrompt(txt) {
      var head = stripLeadingTimestamp(txt).slice(0, 420);
      return /\*{0,2}\s*Self-Audit\s+Prompt\s*:?\*{0,2}/i.test(head) ||
        /\bScan\s+your\s+response\s+against\s+the\s+Consolidated\s+Editorial\s+Principles\b/i.test(head) ||
        (/\bConsolidated\s+Editorial\s+Principles\b/i.test(head) && /\bRevise\s+any\s+violations\s+found\b/i.test(String(txt || '')));
    }

    function classifyPromptForBookMode(promptText, isPatchFlag) {
      var t = stripLeadingTimestamp(promptText);
      /* Self-Audit Prompt is an Appended Retry (rewrites the story cleanly, superseding the draft above!) */
      if (isSelfAuditPrompt(t)) {
        return 'self_audit_retry';
      }
      if (isPatchFlag || isPatchText(t) || /\b(?:DEEP\s+CRITIC|AUDIT\s+REPORT)\b/i.test(t.slice(0, 360))) {
        return 'back_patch';
      }
      /* Check Plot Changes / Alternate Branches FIRST (even if phrased as "Try again, but...") */
      if (/\b(?:change\s+(?:the\s+)?plot|different\s+plot|alternate\s+plot|alt\s+plot|new\s+direction|different\s+direction|plot\s+twist|different\s+ending|different\s+outcome|alternate\s+version|change\s+what\s+happens|go\s+a\s+different\s+way|try\s+a\s+different|instead\s+have\s+(?:him|her|them|us)|this\s+time\s+(?:have|she|he|they|make\s+(?:him|her|them))|instead\s+(?:she|he|they)\b|branch\s+where|what\s+if\b|change\s+the\s+scene\s+so)\b/i.test(t)) {
        return 'plot_change';
      }
      /* Pure tone / style / length / pacing / story-element adjustment rewrites (supersedes earlier draft above!) */
      if (/^(?:try\s+again|regenerate|rewrite|redo|fix\s+|style\s+auto-patch|style\s+patch|small\s+things?|minor\s+change|quick\s+fix|clarification|tone\s+down|less\s+clinical|more\s+descriptive|more\s+sensory|make\s+it\s+(?:less|more|longer)|actually\b|wait\b|instead\b|revise\b|the\s+answer\s+should\s+be|your\s+pacing|pacing\s+is|i\s+would\s+like\s+it\s+if|can\s+you\s+(?:make|expand|lengthen|slow|adjust|tweak|shift))/i.test(t) ||
          /\b(?:keep\s+it\s+mostly\s+the\s+same|make\s+the\s+dialogue|avoid\s+example|do\s+not\s+list\s+all\s+of\s+the\s+details|like\s+a\s+checklist|rather\s+than\s+"[^"]+"|instead\s+of\s+"[^"]+"|tone\s+down\s+the|less\s+meta|too\s+clinical|answer\s+should\s+be\s+longer|doubl(?:e|ing)\s+(?:of\s+)?the\s+(?:length|size|word)|pacing\s+is\s+too\s+rushed|too\s+rushed|word\s+(?:count|padding)|extra\s+word\s+padding|scenes?\s+to\s+breath|pace\s+naturally|expand(?:ing)?\s+with\s+more\s+detail|happens\s+(?:around|earlier|later|before|after)\s+the\s+time|remember\s+this\s+is\s+all|again\s+(?:he|she|they)\s+won'?t)\b/i.test(t) ||
          (/"[^"]{10,}"/.test(t) && t.length < 480)) {
        return 'retry_fix';
      }
      return 'followup';
    }

    function isAuditReportReplyText(txt) {
      var head = stripLeadingTimestamp(txt).slice(0, 300);
      return /\b(?:AUDIT\s+REPORT|DEEP\s+CRITIC|Style\s+Audit|Craft\s+Audit)\b/i.test(head) && /\[P\d+\]/.test(String(txt || '').slice(0, 1200));
    }

    function summarizePromptOneLine(txt) {
      var clean = stripLeadingTimestamp(txt).replace(/\s+/g, ' ').trim();
      return clean.length > 105 ? (clean.slice(0, 105) + '…') : clean;
    }

    function renderTurnFolders(forceRecheck) {
      if (!active || isRendering) return;
      isRendering = true;
      try {
        ensureStyle();
        syncReadModeDockButton();
        if (document.body) {
          document.body.classList.toggle('tm-book-read-mode', isBookReadMode);
          document.body.classList.toggle('tm-turn-tags-mode', isTagsMode);
        }
        syncMobileBookChrome();

        var aiBlocks = Core ? Core.getAssistantBlocks() : [];
        var userBlocks = Core ? Core.getUserBlocks() : [];
        var countsSig = getChatKey() + '|' + userBlocks.length + '|' + aiBlocks.length + '|' + (autoFoldPatches ? '1' : '0') + '|' + (isBookReadMode ? 'B1' : 'B0') + '|' + (isTagsMode ? 'T1' : 'T0');

        /* Fast-skip when not forced, turn count hasn't changed, and every visible turn already has its fold strip mounted */
        if (!forceRecheck && countsSig === lastTurnCountsSig) {
          var needsWork = false;
          for (var u = 0; u < userBlocks.length; u++) {
            if (!userBlocks[u].dataset.tmTfKey || !userBlocks[u].querySelector(':scope > .tm-tf-header-strip')) { needsWork = true; break; }
          }
          if (!needsWork) {
            for (var a = 0; a < aiBlocks.length; a++) {
              var ab = aiBlocks[a];
              if (!ab.dataset.tmTfKey || !ab.querySelector(':scope > .tm-tf-header-strip')) { needsWork = true; break; }
              var hasPendingNow = hasUnappliedPatchButton(ab) ? '1' : '0';
              if (ab.dataset.tmTfPending !== hasPendingNow) { needsWork = true; break; }
            }
          }
          if (!needsWork) {
            if (isBookReadMode) {
              syncAllBookThoughts(true);
              userBlocks.forEach(function (ub) { syncBookMessageActionBars(getOuterTurnRow(ub), true); });
              aiBlocks.forEach(function (ab) { syncBookMessageActionBars(getOuterTurnRow(ab), true); });
            }
            return;
          }
        }
        lastTurnCountsSig = countsSig;

        var combined = [];
        userBlocks.forEach(function (node) { combined.push({ role: 'user', el: node }); });
        aiBlocks.forEach(function (node) { combined.push({ role: 'ai', el: node }); });

        combined.sort(function (a, b) {
          if (a.el === b.el) return 0;
          return (a.el.compareDocumentPosition(b.el) & Node.DOCUMENT_POSITION_FOLLOWING) ? -1 : 1;
        });

        var overrides = getChatOverrides();
        var userSeq = 0;
        var aiSeq = 0;

        /* Pass 1: resolve patch status, Book Read Mode classification, and pair each Patch Prompt with its Patch Answer */
        var metaList = combined.map(function (item) {
          var seq = item.role === 'user' ? (++userSeq) : (++aiSeq);
          var existingStrip = item.el.querySelector(':scope > .tm-tf-header-strip');
          var turnKey = item.el.dataset.tmTfKey;
          var isPatch = item.el.dataset.tmTfPatch === '1';
          return {
            role: item.role,
            el: item.el,
            outerRow: getOuterTurnRow(item.el),
            seq: seq,
            existingStrip: existingStrip,
            turnKey: turnKey,
            isPatch: isPatch,
            txt: '',
            bookKind: '',
            natureTag: null,
            supersededBy: '',
            pairedAnswerItem: null,
            controlledByPrompt: null,
            bookHideRow: false
          };
        });

        var prevWasPatchPrompt = false;
        metaList.forEach(function (m, idx) {
          var needText = !m.existingStrip || !m.turnKey || forceRecheck || isBookReadMode || isTagsMode || (m.role === 'ai' && prevWasPatchPrompt && !m.isPatch);
          if (needText) {
            m.txt = getCleanText(m.el);
            if (m.txt) {
              m.isPatch = m.role === 'user' ? isPatchText(m.txt) : (isPatchText(m.txt) || prevWasPatchPrompt);
              if (!m.turnKey) {
                m.turnKey = m.role + ':' + m.seq + ':' + m.txt.slice(0, 40).toLowerCase().replace(/\s+/g, ' ');
                m.el.dataset.tmTfKey = m.turnKey;
              }
              m.el.dataset.tmTfPatch = m.isPatch ? '1' : '0';
            }
          }
          /* Pair Patch Prompt (controller on Prompt's shoulder) with its following Patch Answer */
          if (m.role === 'ai' && idx > 0 && metaList[idx - 1].role === 'user' && metaList[idx - 1].isPatch) {
            m.isPatch = true;
            m.el.dataset.tmTfPatch = '1';
            metaList[idx - 1].pairedAnswerItem = m;
            m.controlledByPrompt = metaList[idx - 1];
          }
          prevWasPatchPrompt = (m.role === 'user' && m.isPatch);
        });

        /* Pass 1B: Shared Turn-Nature Classification (Manual Overrides + Prompt Classifier + Same-Story Answer Overlap!) */
        if (isBookReadMode || isTagsMode) {
          var manualNatureMap = getNatureOverridesForChat();
          var lastStoryAiItem = null;
          var lastUserItem = null;
          var lastUserKind = 'initial';

          metaList.forEach(function (m, idx) {
            if (m.role === 'user') {
              var pTxt = m.txt || getCleanText(m.el);
              m.cleanPromptText = stripLeadingTimestamp(pTxt);
              m.promptFp = makePromptFingerprint(pTxt);
              m.manualKind = (m.seq > 1 && m.promptFp && manualNatureMap[m.promptFp]) ? manualNatureMap[m.promptFp] : '';

              if (m.seq === 1) {
                m.bookKind = 'initial';
                m.natureTag = { cls: 'story', text: '📘 Opening Prompt' };
              } else {
                var nextAiItem = (idx + 1 < metaList.length && metaList[idx + 1].role === 'ai') ? metaList[idx + 1] : null;
                var nextAiTxt = nextAiItem ? (nextAiItem.txt || getCleanText(nextAiItem.el)) : '';
                var prevAiTxt = lastStoryAiItem ? (lastStoryAiItem.txt || getCleanText(lastStoryAiItem.el)) : '';

                var detectedKind = classifyPromptForBookMode(pTxt, m.isPatch);
                /* Same-story rewrite check: if prompt looked like generic followup, check if the new AI answer restarted the SAME story! */
                if (detectedKind === 'followup' && prevAiTxt && nextAiTxt && isSameStoryRewrite(prevAiTxt, nextAiTxt)) {
                  detectedKind = 'retry_fix';
                }
                m.bookKind = m.manualKind || detectedKind;

                if (m.bookKind === 'back_patch') {
                  m.bookHideRow = true;
                  m.natureTag = { cls: 'patch', text: '🩹 Inline Patch' };
                  if (nextAiItem) nextAiItem.bookHideRow = true;
                } else if (m.bookKind === 'self_audit_retry') {
                  m.bookHideRow = true;
                  m.natureTag = { cls: 'self-audit', text: '🔍 Self-Audit Retry' };
                  if (lastStoryAiItem && !lastStoryAiItem.bookHideRow) {
                    lastStoryAiItem.bookHideRow = true;
                    lastStoryAiItem.supersededBy = 'Self-Audit';
                  }
                } else if (m.bookKind === 'retry_fix') {
                  m.bookHideRow = true;
                  m.natureTag = { cls: 'retry', text: '🔁 Appended Retry' };
                  if (lastStoryAiItem && !lastStoryAiItem.bookHideRow) {
                    lastStoryAiItem.bookHideRow = true;
                    lastStoryAiItem.supersededBy = 'Retry';
                  }
                } else if (m.bookKind === 'plot_change') {
                  m.natureTag = { cls: 'alt-plot', text: '🔀 Alternate Plot' };
                } else {
                  m.natureTag = { cls: 'story', text: '📖 Story Direction' };
                }
              }
              lastUserItem = m;
              lastUserKind = m.bookKind;
            } else {
              /* Assistant turn */
              var aTxt = m.txt || getCleanText(m.el);
              m.ownerUserItem = lastUserItem;
              var ownerManual = lastUserItem ? lastUserItem.manualKind : '';
              if (ownerManual) {
                m.bookKind = ownerManual;
                if (ownerManual === 'back_patch') {
                  m.bookHideRow = true;
                  m.natureTag = { cls: 'patch', text: '🩹 Inline Patch' };
                } else if (ownerManual === 'self_audit_retry') {
                  m.natureTag = { cls: 'self-audit', text: '🔍 Self-Audit Rewrite' };
                  lastStoryAiItem = m;
                } else if (ownerManual === 'retry_fix') {
                  m.natureTag = { cls: 'retry', text: '🔁 Appended Retry' };
                  lastStoryAiItem = m;
                } else if (ownerManual === 'plot_change') {
                  m.natureTag = { cls: 'alt-plot', text: '🔀 Alternate Plot' };
                  lastStoryAiItem = m;
                } else {
                  m.natureTag = { cls: 'story', text: '📘 Story' };
                  lastStoryAiItem = m;
                }
              } else if (isAuditReportReplyText(aTxt)) {
                m.bookHideRow = true;
                m.natureTag = { cls: 'audit-rep', text: '🧠 Audit Report' };
                if (m.controlledByPrompt) m.controlledByPrompt.bookHideRow = true;
              } else if (m.isPatch || lastUserKind === 'back_patch') {
                m.bookHideRow = true;
                m.natureTag = { cls: 'patch', text: '🩹 Inline Patch' };
                if (m.controlledByPrompt) m.controlledByPrompt.bookHideRow = true;
              } else {
                if (lastUserKind === 'self_audit_retry') m.natureTag = { cls: 'self-audit', text: '🔍 Self-Audit Rewrite' };
                else if (lastUserKind === 'retry_fix') m.natureTag = { cls: 'retry', text: '🔁 Appended Retry' };
                else if (lastUserKind === 'plot_change') m.natureTag = { cls: 'alt-plot', text: '🔀 Alternate Plot' };
                else m.natureTag = { cls: 'story', text: '📘 Story' };
                if (!m.bookHideRow) lastStoryAiItem = m;
              }
            }
          });
          /* Mark superseded drafts cleanly for 🏷️ Tags Mode */
          metaList.forEach(function (m) {
            if (m.supersededBy) {
              m.natureTag = { cls: 'superseded', text: '⏭️ Superseded (' + m.supersededBy + ')' };
            }
          });
        }

        /* Pass 2: mount strips, wire Prompt-shoulder fold + Answer Go-to-Patched, and apply Book Read Mode */
        metaList.forEach(function (m, idx) {
          m.el._tmTfPairedAnswerEl = null;
          m.el._tmTfPairedAnswerRow = null;
          m.el._tmTfControlledByPromptEl = null;

          if (m.outerRow) {
            m.outerRow.classList.remove('tm-tf-paired-child-hidden');
            m.outerRow.classList.toggle('tm-tf-book-hidden', !!(isBookReadMode && m.bookHideRow));
            m.outerRow.classList.toggle('tm-tf-superseded-turn', !!(isTagsMode && m.supersededBy));
            syncBookMessageActionBars(m.outerRow, !!(isBookReadMode && !m.bookHideRow));
          }
          if (m.role === 'ai' && m.el && m.el.dataset) {
            m.el.dataset.tmTfNature = (m.natureTag && m.natureTag.cls) ? m.natureTag.cls : '';
          }

          /* Book Read Mode collapsible 1-line summary divider for Story Continuation & Alternate Plot prompts (Prompt #2+) */
          var existingSummary = m.el.querySelector(':scope > .tm-tf-book-summary-row');
          var wantSummary = isBookReadMode && m.role === 'user' && !m.bookHideRow && (m.bookKind === 'followup' || m.bookKind === 'plot_change');
          if (wantSummary) {
            var isAlt = m.bookKind === 'plot_change';
            var pSummaryTxt = summarizePromptOneLine(m.txt || getCleanText(m.el));
            if (!existingSummary) {
              existingSummary = document.createElement('div');
              existingSummary.className = 'tm-tf-book-summary-row' + (isAlt ? ' alt-plot' : '');
              markUI(existingSummary);
              (function (capturedKey, capturedEl) {
                existingSummary.addEventListener('click', function (e) {
                  e.preventDefault();
                  e.stopPropagation();
                  bookExpandedPrompts[capturedKey] = !bookExpandedPrompts[capturedKey];
                  capturedEl.classList.toggle('tm-tf-book-prompt-collapsed', !bookExpandedPrompts[capturedKey]);
                });
              })(m.turnKey, m.el);
              m.el.insertBefore(existingSummary, m.el.firstChild);
            } else {
              existingSummary.className = 'tm-tf-book-summary-row' + (isAlt ? ' alt-plot' : '');
            }
            existingSummary.innerHTML =
              '<span class="tm-tf-book-sum-badge">' + (isAlt ? '🔀 Alternate Plot' : '📖 Story Direction') + '</span>' +
              '<span class="tm-tf-book-sum-text">"' + pSummaryTxt.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;') + '"</span>' +
              '<span style="font-size:10px;opacity:0.75;flex-shrink:0;">▾</span>';
            m.el.classList.toggle('tm-tf-book-prompt-collapsed', !bookExpandedPrompts[m.turnKey]);
          } else {
            if (existingSummary) existingSummary.remove();
            m.el.classList.remove('tm-tf-book-prompt-collapsed');
          }

          if (!m.existingStrip) {
            var txt = m.txt || getCleanText(m.el);
            if (!txt) return;
            if (!m.turnKey) {
              m.turnKey = m.role + ':' + m.seq + ':' + txt.slice(0, 40).toLowerCase().replace(/\s+/g, ' ');
              m.el.dataset.tmTfKey = m.turnKey;
            }
            var strip = document.createElement('div');
            strip.className = 'tm-tf-header-strip' + (m.isPatch ? ' is-patch-turn' : '');
            markUI(strip);

            var leftGroup = document.createElement('div');
            leftGroup.className = 'tm-tf-left-info';

            var roleBadge = document.createElement('span');
            roleBadge.className = 'tm-tf-badge-role ' + m.role;
            roleBadge.textContent = m.role === 'user' ? ('Prompt #' + m.seq) : ('Reply #' + m.seq);
            leftGroup.appendChild(roleBadge);

            if (m.isPatch) {
              var patchBadge = document.createElement('span');
              patchBadge.className = 'tm-tf-badge-patch';
              patchBadge.textContent = '🩹 Inline Patch';
              leftGroup.appendChild(patchBadge);
            }

            var preview = document.createElement('span');
            preview.className = 'tm-tf-preview';
            preview.textContent = txt.replace(/\s+/g, ' ').slice(0, 95) + (txt.length > 95 ? '…' : '');
            leftGroup.appendChild(preview);

            var rightActs = document.createElement('div');
            rightActs.className = 'tm-tf-strip-actions';

            var btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'tm-tf-toggle-btn';

            (function (capturedEl, capturedKey, capturedStrip) {
              btn.addEventListener('click', function (e) {
                e.preventDefault();
                e.stopPropagation();
                e.stopImmediatePropagation();
                var ov = getChatOverrides();
                var currentlyFolded = capturedStrip.classList.contains('is-folded');
                var nextFolded = !currentlyFolded;
                ov[capturedKey] = nextFolded;
                persistOverrides();
                setTurnFoldVisualState(capturedEl, capturedStrip, nextFolded);
              });
              capturedStrip.addEventListener('click', function (e) {
                if (e.target && e.target.closest && e.target.closest('.tm-tf-toggle-btn, .tm-tf-jump-btn')) return;
                if (capturedStrip.classList.contains('is-folded')) {
                  e.preventDefault();
                  e.stopPropagation();
                  var ov = getChatOverrides();
                  ov[capturedKey] = false;
                  persistOverrides();
                  setTurnFoldVisualState(capturedEl, capturedStrip, false);
                }
              });
            })(m.el, m.turnKey, strip);

            rightActs.appendChild(btn);
            strip.appendChild(leftGroup);
            strip.appendChild(rightActs);
            var insertAnchor = m.el.querySelector(':scope > .tm-tf-book-summary-row');
            if (insertAnchor && insertAnchor.nextSibling) m.el.insertBefore(strip, insertAnchor.nextSibling);
            else m.el.insertBefore(strip, m.el.firstChild);
            m.existingStrip = strip;
          } else {
            m.existingStrip.classList.toggle('is-patch-turn', m.isPatch);
            var leftInfo = m.existingStrip.querySelector('.tm-tf-left-info');
            if (m.isPatch && leftInfo && !leftInfo.querySelector('.tm-tf-badge-patch')) {
              var pBadge = document.createElement('span');
              pBadge.className = 'tm-tf-badge-patch';
              pBadge.textContent = '🩹 Inline Patch';
              var roleB = leftInfo.querySelector('.tm-tf-badge-role');
              if (roleB && roleB.nextSibling) leftInfo.insertBefore(pBadge, roleB.nextSibling);
              else leftInfo.appendChild(pBadge);
            }
          }

          /* Render clickable live Turn-Nature Tag pill on the strip when 🏷️ Tags Mode is active */
          if (m.existingStrip) {
            var oldNature = m.existingStrip.querySelector('.tm-tf-nature-pill');
            if (isTagsMode && m.natureTag) {
              if (!oldNature) {
                oldNature = document.createElement('button');
                oldNature.type = 'button';
                var rActs = m.existingStrip.querySelector('.tm-tf-strip-actions') || m.existingStrip;
                rActs.insertBefore(oldNature, rActs.firstChild);
              }
              var ownerPrompt = m.role === 'user' ? m : m.ownerUserItem;
              var canReassign = !!(ownerPrompt && ownerPrompt.seq > 1 && ownerPrompt.cleanPromptText);
              var isManualTagged = !!(ownerPrompt && ownerPrompt.manualKind);
              oldNature.className = 'tm-tf-nature-pill ' + m.natureTag.cls;
              oldNature.textContent = m.natureTag.text + (isManualTagged ? ' ★' : '') + (canReassign ? ' ▾' : '');
              oldNature.title = canReassign
                ? 'Click to reassign this turn’s tag (saved & synced to Book Read Mode + DOCX Export)'
                : m.natureTag.text;
              oldNature.onclick = canReassign ? (function (capturedPromptTxt, capturedCurKind, capturedManual, capturedBtn) {
                return function (ev) {
                  ev.preventDefault();
                  ev.stopPropagation();
                  openTagPickerMenu(capturedBtn, capturedPromptTxt, capturedCurKind, capturedManual);
                };
              })(ownerPrompt.cleanPromptText, ownerPrompt.bookKind, isManualTagged, oldNature) : null;
            } else if (oldNature) {
              oldNature.remove();
            }
          }

          /* Keep "↗ Go to Patched" strictly on the Answer window */
          if (m.role === 'ai' && m.isPatch && m.existingStrip) {
            var actsBox = m.existingStrip.querySelector('.tm-tf-strip-actions') || m.existingStrip;
            if (!actsBox.querySelector('.tm-tf-jump-btn')) {
              var jumpBtn = document.createElement('button');
              jumpBtn.type = 'button';
              jumpBtn.className = 'tm-tf-jump-btn';
              jumpBtn.textContent = '↗ Go to Patched';
              jumpBtn.title = 'Jump straight to the patched highlight in your story';
              (function (capturedAnsEl) {
                jumpBtn.addEventListener('click', function (e) {
                  e.preventDefault();
                  e.stopPropagation();
                  e.stopImmediatePropagation();
                  if (window.TMBranchPatcher && typeof window.TMBranchPatcher.jumpToPatched === 'function') {
                    window.TMBranchPatcher.jumpToPatched(capturedAnsEl);
                  } else if (Core && Core.showToast) {
                    Core.showToast('Branch Patcher is still loading...', 2000);
                  }
                });
              })(m.el);
              var tBtn = actsBox.querySelector('.tm-tf-toggle-btn');
              if (tBtn) actsBox.insertBefore(jumpBtn, tBtn);
              else actsBox.appendChild(jumpBtn);
            }
          }

          /* If this Answer is paired under a Patch Prompt, hide ONLY the Answer's Fold/Unfold button (keep ↗ Go to Patched on Answer!) */
          if (m.controlledByPrompt) {
            m.el._tmTfControlledByPromptEl = m.controlledByPrompt.el;
            var ansToggle = m.existingStrip ? m.existingStrip.querySelector('.tm-tf-toggle-btn') : null;
            if (ansToggle) ansToggle.classList.add('tm-tf-paired-answer-toggle-hidden');
            if (m.existingStrip) m.existingStrip.classList.remove('is-folded');
            m.el.classList.remove('tm-tf-turn-folded');
            var ansPending = hasUnappliedPatchButton(m.el);
            m.el.dataset.tmTfPending = ansPending ? '1' : '0';
            return;
          } else if (m.existingStrip) {
            var ownToggle = m.existingStrip.querySelector('.tm-tf-toggle-btn');
            if (ownToggle) ownToggle.classList.remove('tm-tf-paired-answer-toggle-hidden');
          }

          /* Link controlling Prompt shoulder to its paired Answer below */
          var pairedAns = m.pairedAnswerItem;
          if (pairedAns) {
            m.el._tmTfPairedAnswerEl = pairedAns.el;
            m.el._tmTfPairedAnswerRow = pairedAns.outerRow;
          }

          /* In Book Read Mode, normal turns stay unfolded (hiding/summaries are handled cleanly by Book Read Mode CSS) */
          if (isBookReadMode) {
            setTurnFoldVisualState(m.el, m.existingStrip, false);
            return;
          }

          /* Auto-Fold Completed Patches: ONLY auto-fold once a newer prompt/turn exists below this pair AND no unapplied Patch button remains */
          var endPairIdx = pairedAns ? (idx + 1) : idx;
          var hasNewerTurnBelow = endPairIdx < (metaList.length - 1);
          var pendingPatchBtn = (pairedAns && hasUnappliedPatchButton(pairedAns.el)) || (m.role === 'ai' && hasUnappliedPatchButton(m.el));
          if (m.role === 'ai') m.el.dataset.tmTfPending = pendingPatchBtn ? '1' : '0';
          var keepOpenForReview = m.isPatch && (!hasNewerTurnBelow || pendingPatchBtn);
          var folded = isTurnFolded(m.turnKey, m.isPatch, overrides, keepOpenForReview, hasNewerTurnBelow);
          setTurnFoldVisualState(m.el, m.existingStrip, folded);
        });
        syncAllBookThoughts(isBookReadMode);
      } finally {
        isRendering = false;
      }
    }

    function teardownFolders() {
      if (document.body) {
        document.body.classList.remove('tm-book-read-mode', 'tm-turn-tags-mode', 'tm-book-mobile');
      }
      clearMobileComposerHide();
      var mobFab = document.getElementById(MOBILE_FAB_ID);
      if (mobFab) mobFab.remove();
      var mobChFab = document.getElementById(MOBILE_CH_FAB_ID);
      if (mobChFab) mobChFab.remove();
      var mobSbFab = document.getElementById(MOBILE_SB_FAB_ID);
      if (mobSbFab) mobSbFab.remove();
      if (Core && typeof Core.removeComposerButton === 'function') {
        Core.removeComposerButton(BOOK_BTN_ID);
        Core.removeComposerButton(TAGS_BTN_ID);
      }
      document.querySelectorAll('.tm-tf-folded-hidden, .tm-tf-turn-folded, .tm-tf-paired-child-hidden, .tm-tf-paired-answer-toggle-hidden, .tm-tf-book-hidden, .tm-tf-book-prompt-collapsed, .tm-tf-superseded-turn, .tm-tf-book-thought-hidden, .tm-tf-book-msgbar-hidden').forEach(function (n) {
        n.classList.remove('tm-tf-folded-hidden', 'tm-tf-turn-folded', 'tm-tf-paired-child-hidden', 'tm-tf-paired-answer-toggle-hidden', 'tm-tf-book-hidden', 'tm-tf-book-prompt-collapsed', 'tm-tf-superseded-turn', 'tm-tf-book-thought-hidden', 'tm-tf-book-msgbar-hidden');
      });
      document.querySelectorAll('.tm-tf-header-strip, .tm-tf-book-summary-row, .tm-tf-nature-pill').forEach(function (s) {
        s.remove();
      });
    }

    function setTurnFoldedByEl(blockEl, folded) {
      if (!blockEl) return false;
      /* If called with a paired Patch Answer, route automatically to its controlling Prompt shoulder! */
      var targetEl = blockEl._tmTfControlledByPromptEl || blockEl;
      var strip = targetEl.querySelector(':scope > .tm-tf-header-strip');
      var turnKey = targetEl.dataset && targetEl.dataset.tmTfKey;
      if (!strip || !turnKey) return false;
      var ov = getChatOverrides();
      ov[turnKey] = !!folded;
      persistOverrides();
      setTurnFoldVisualState(targetEl, strip, !!folded);
      return true;
    }

    function setAutoFoldPatches(enabled) {
      autoFoldPatches = !!enabled;
      localStorage.setItem(READ_MODE_KEY, autoFoldPatches ? '1' : '0');
      overridesByChat[getChatKey()] = {};
      persistOverrides();
      renderTurnFolders(true);
      if (Core) {
        Core.showToast(
          autoFoldPatches
            ? '🩹 Auto-Fold Completed Patches ON (folds finished patches once a new prompt starts below)'
            : '🩹 Auto-Fold Completed Patches OFF',
          2400
        );
      }
    }

    function setBookReadMode(enabled) {
      isBookReadMode = !!enabled;
      if (isBookReadMode) isTagsMode = false;
      bookExpandedPrompts = {};
      renderTurnFolders(true);
      if (ScrollJumpNav && typeof ScrollJumpNav.refresh === 'function') {
        setTimeout(function () { ScrollJumpNav.refresh(); }, 60);
      }
      if (Core) {
        Core.showToast(
          isBookReadMode
            ? (isMobileBookViewport()
              ? '📖 Full-Screen Read Mode ON — tap bottom-right 📖 anytime to exit'
              : '📖 Book Read Mode ON — hiding pills, patches, tone & self-audit retries')
            : '📖 Book Read Mode OFF — editing controls restored',
          2400
        );
      }
    }

    function setTagsMode(enabled) {
      isTagsMode = !!enabled;
      if (isTagsMode) isBookReadMode = false;
      renderTurnFolders(true);
      if (Core) {
        Core.showToast(
          isTagsMode
            ? '🏷️ Turn Nature Tags ON — labeling Story, Alternate Plot, Self-Audit, Retries & Patches'
            : '🏷️ Turn Nature Tags OFF',
          2200
        );
      }
    }

    window.TMTurnFolder = {
      refresh: renderTurnFolders,
      setAutoFoldPatches: setAutoFoldPatches,
      isAutoFoldPatches: function () { return autoFoldPatches; },
      setBookReadMode: setBookReadMode,
      isBookReadMode: function () { return isBookReadMode; },
      setTagsMode: setTagsMode,
      isTagsMode: function () { return isTagsMode; },
      /* Backward-compatible aliases */
      setReadMode: setAutoFoldPatches,
      isReadMode: function () { return autoFoldPatches; },
      setTurnFolded: setTurnFoldedByEl
    };

    var resizeBound = false;
    function setEnabled(on) {
      active = !!on;
      if (active) {
        if (!resizeBound) {
          resizeBound = true;
          window.addEventListener('resize', function () {
            if (active && isBookReadMode) syncMobileBookChrome();
          });
        }
        renderTurnFolders(true);
        if (Core) {
          Core.onDomChange('tm-turn-folder', renderTurnFolders, { debounce: 300, pauseDuringStream: true });
          Core.onChatChange('tm-turn-folder', function () {
            bookExpandedPrompts = {};
            lastTurnCountsSig = '';
            renderTurnFolders(true);
          });
        }
      } else {
        if (Core) {
          Core.offDomChange('tm-turn-folder');
          Core.offChatChange('tm-turn-folder');
        }
        teardownFolders();
      }
    }

    return { setEnabled: setEnabled };
  })();

  /* =====================================================================
     SUB-MODULE 4: ANTIGRAVITY-STYLE CENTERED AUTO-FADING JUMP ARROWS (↑ / ↓)
     ===================================================================== */
  var ScrollJumpNav = (function () {
    var STYLE_ID = 'tm-jump-nav-style';
    var TOP_BTN_ID = 'tm-jump-top-btn';
    var BOT_BTN_ID = 'tm-jump-bottom-btn';
    var boundScroller = null;
    var scrollHandler = null;
    var scrollerResizeObs = null;

    /* Velocity tracking state for reading-pace vs fast-scroll detection */
    var winStartTs = 0;
    var winStartTop = 0;
    var fastUpUntil = 0;
    var fastDownUntil = 0;
    var fadeTimer = null;
    var hoverTop = false;
    var hoverBot = false;

    var jumpCSS = [
      '#' + TOP_BTN_ID + ', #' + BOT_BTN_ID + ' {',
      '  position: fixed;',
      '  transform: translateX(-50%);',
      '  z-index: 9420;',
      '  width: 34px;',
      '  height: 34px;',
      '  border-radius: 50%;',
      '  border: 1px solid rgba(255, 255, 255, 0.18);',
      '  background: rgba(24, 24, 28, 0.84);',
      '  color: #e4e4e7;',
      '  font-size: 16px;',
      '  font-weight: 700;',
      '  line-height: 1;',
      '  cursor: pointer;',
      '  display: inline-flex;',
      '  align-items: center;',
      '  justify-content: center;',
      '  backdrop-filter: blur(8px);',
      '  box-shadow: 0 6px 20px rgba(0, 0, 0, 0.52);',
      '  opacity: 0;',
      '  pointer-events: none;',
      '  transition: opacity 0.24s ease, background-color 0.15s, border-color 0.15s, transform 0.16s;',
      '}',
      '#' + TOP_BTN_ID + '.tm-jump-show, #' + BOT_BTN_ID + '.tm-jump-show {',
      '  opacity: 0.78;',
      '  pointer-events: auto;',
      '}',
      '#' + TOP_BTN_ID + '.tm-jump-show:hover, #' + BOT_BTN_ID + '.tm-jump-show:hover {',
      '  opacity: 1;',
      '  background: rgba(39, 39, 46, 0.96);',
      '  border-color: rgba(56, 189, 248, 0.65);',
      '  color: #ffffff;',
      '  transform: translateX(-50%) scale(1.06);',
      '}',
      'body.tm-split-host-active #' + TOP_BTN_ID + ', body.tm-split-host-active #' + BOT_BTN_ID + ' {',
      '  display: none !important;',
      '}',
      '@media (max-width: 768px) {',
      '  #' + TOP_BTN_ID + ', #' + BOT_BTN_ID + ' { width: 44px; height: 44px; font-size: 20px; }',
      '}'
    ].join('\n');

    function ensureJumpStyle() {
      if (!document.head || document.getElementById(STYLE_ID)) return;
      var s = document.createElement('style');
      s.id = STYLE_ID;
      s.textContent = jumpCSS;
      markUI(s);
      document.head.appendChild(s);
    }

    function getChatScroller() {
      var mid = document.querySelector('[data-element-id="chat-space-middle-part"]');
      if (mid && mid.scrollHeight > mid.clientHeight + 80) return mid;
      var bg = document.querySelector('[data-element-id="chat-space-background"]') || document.querySelector('main');
      if (bg && bg.scrollHeight > bg.clientHeight + 80) return bg;
      return mid || document.scrollingElement || document.documentElement;
    }

    function ensureButtons() {
      if (!document.body || (Core && Core.isSplitChild)) return null;
      ensureJumpStyle();
      var topBtn = document.getElementById(TOP_BTN_ID);
      if (!topBtn) {
        topBtn = document.createElement('button');
        topBtn.type = 'button';
        topBtn.id = TOP_BTN_ID;
        topBtn.title = 'Jump to Top of Thread';
        topBtn.setAttribute('aria-label', 'Jump to Top of Thread');
        topBtn.textContent = '↑';
        markUI(topBtn);
        topBtn.addEventListener('mouseenter', function () { hoverTop = true; });
        topBtn.addEventListener('mouseleave', function () { hoverTop = false; scheduleFadeRefresh(1400); });
        topBtn.onclick = function (e) {
          e.stopPropagation();
          var sc = getChatScroller();
          if (sc && typeof sc.scrollTo === 'function') sc.scrollTo({ top: 0, behavior: 'smooth' });
          else if (sc) sc.scrollTop = 0;
        };
        document.body.appendChild(topBtn);
      }

      var botBtn = document.getElementById(BOT_BTN_ID);
      if (!botBtn) {
        botBtn = document.createElement('button');
        botBtn.type = 'button';
        botBtn.id = BOT_BTN_ID;
        botBtn.title = 'Jump to Latest Message';
        botBtn.setAttribute('aria-label', 'Jump to Latest Message');
        botBtn.textContent = '↓';
        markUI(botBtn);
        botBtn.addEventListener('mouseenter', function () { hoverBot = true; });
        botBtn.addEventListener('mouseleave', function () { hoverBot = false; scheduleFadeRefresh(1400); });
        botBtn.onclick = function (e) {
          e.stopPropagation();
          var sc = getChatScroller();
          if (sc && typeof sc.scrollTo === 'function') sc.scrollTo({ top: sc.scrollHeight, behavior: 'smooth' });
          else if (sc) sc.scrollTop = sc.scrollHeight;
        };
        document.body.appendChild(botBtn);
      }
      return { topBtn: topBtn, botBtn: botBtn };
    }

    function scheduleFadeRefresh(ms) {
      if (fadeTimer) clearTimeout(fadeTimer);
      fadeTimer = setTimeout(function () {
        fadeTimer = null;
        updateJumpState(false);
      }, ms || 2100);
    }

    function positionButtonsOverChat(sc, topBtn, botBtn) {
      var rect = (sc && sc.getBoundingClientRect) ? sc.getBoundingClientRect() : { left: 0, width: window.innerWidth, top: 48, bottom: window.innerHeight - 96 };
      if (!rect.width || rect.width < 120) return false;
      var cx = Math.round(rect.left + rect.width / 2);
      var isMob = window.innerWidth <= 768;
      var isMobBook = !!(document.body && document.body.classList.contains('tm-book-read-mode') && document.body.classList.contains('tm-book-mobile'));
      var topY = isMobBook
        ? Math.max(14, Math.round(rect.top + 14))
        : Math.max(54, Math.round(rect.top + 14));
      var botY = isMobBook
        ? Math.min(window.innerHeight - 54, Math.round(rect.bottom - 52))
        : Math.min(window.innerHeight - (isMob ? 98 : 86), Math.round(rect.bottom - (isMob ? 56 : 44)));
      topBtn.style.left = cx + 'px';
      topBtn.style.top = topY + 'px';
      botBtn.style.left = cx + 'px';
      botBtn.style.top = botY + 'px';
      return true;
    }

    function updateJumpState(fromScrollEvent) {
      if (Core && Core.isSplitChild) return;
      var btns = ensureButtons();
      if (!btns) return;

      var onChat = !Core || typeof Core.isChatPageVisible !== 'function' || Core.isChatPageVisible();
      var spendingOpen = !!document.getElementById('tm-usage-spending-page');
      var sc = getChatScroller();
      var maxScroll = sc ? (sc.scrollHeight - sc.clientHeight) : 0;
      var canScroll = !!(onChat && !spendingOpen && sc && maxScroll > 180);

      if (!canScroll) {
        btns.topBtn.classList.remove('tm-jump-show');
        btns.botBtn.classList.remove('tm-jump-show');
        return;
      }

      if (sc !== boundScroller) {
        if (boundScroller && scrollHandler) {
          try { boundScroller.removeEventListener('scroll', scrollHandler); } catch (e) {}
        }
        if (scrollerResizeObs) {
          try { scrollerResizeObs.disconnect(); } catch (e) {}
          scrollerResizeObs = null;
        }
        boundScroller = sc;
        winStartTop = sc.scrollTop;
        winStartTs = Date.now();
        scrollHandler = function () { updateJumpState(true); };
        try { boundScroller.addEventListener('scroll', scrollHandler, { passive: true }); } catch (e) {}
        if (window.ResizeObserver) {
          try {
            scrollerResizeObs = new ResizeObserver(function () { updateJumpState(false); });
            scrollerResizeObs.observe(boundScroller);
          } catch (e) {}
        }
      }

      if (!positionButtonsOverChat(sc, btns.topBtn, btns.botBtn)) {
        btns.topBtn.classList.remove('tm-jump-show');
        btns.botBtn.classList.remove('tm-jump-show');
        return;
      }

      var now = Date.now();
      var curTop = sc.scrollTop;
      var distFromBottom = Math.max(0, maxScroll - curTop);

      if (fromScrollEvent) {
        var dt = now - winStartTs;
        var dy = curTop - winStartTop;
        if (dt > 240) {
          winStartTs = now;
          winStartTop = curTop;
        } else if (Math.abs(dy) >= 180) {
          /* Fast scroll detected -> reveal directional arrow for ~2.1s */
          if (dy < 0) {
            fastUpUntil = now + 2100;
            fastDownUntil = 0;
          } else {
            fastDownUntil = now + 2100;
            fastUpUntil = 0;
          }
          winStartTs = now;
          winStartTop = curTop;
          scheduleFadeRefresh(2150);
        }
      }

      var atTop = curTop < 90;
      var atBottom = distFromBottom < 90;

      /* Show ↑ at the very bottom OR when fast-scrolling upward (never at the very top!) */
      var showTop = !atTop && (atBottom || hoverTop || now < fastUpUntil);
      /* Show ↓ at the very top OR when fast-scrolling downward (never at the very bottom!) */
      var showBot = !atBottom && (atTop || hoverBot || now < fastDownUntil);

      btns.topBtn.classList.toggle('tm-jump-show', showTop);
      btns.botBtn.classList.toggle('tm-jump-show', showBot);
    }

    function init() {
      if (Core && Core.isSplitChild) return;
      updateJumpState(false);
      if (Core) {
        Core.onDomChange('tm-scroll-jump-nav', function () { updateJumpState(false); }, { debounce: 300, pauseDuringStream: true });
        Core.onChatChange('tm-scroll-jump-nav', function () {
          fastUpUntil = 0;
          fastDownUntil = 0;
          setTimeout(function () { updateJumpState(false); }, 240);
        });
      }
      window.addEventListener('resize', function () { updateJumpState(false); });
    }

    return { init: init, refresh: function () { updateJumpState(false); } };
  })();

  /* Wire all sub-modules into TMCore live toggles */
  Typography.setEnabled(isFeatureOn('typography'));
  Chapters.setEnabled(isFeatureOn('chapters'));
  TurnFolder.setEnabled(isFeatureOn('turnFolder'));
  ScrollJumpNav.init();

  if (Core) {
    Core.onFeatureToggle('typography', Typography.setEnabled);
    Core.onFeatureToggle('chapters', Chapters.setEnabled);
    Core.onFeatureToggle('turnFolder', TurnFolder.setEnabled);
  }
})();
