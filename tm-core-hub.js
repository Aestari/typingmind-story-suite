(function () {
  'use strict';

  /* Emergency hard kill-switch (disables everything including Hub) */
  if (
    window.location.search.indexOf('tm_safe=1') !== -1 ||
    localStorage.getItem('tm_ext_disable') === '1'
  ) {
    return;
  }

  /* Prevent double initialization */
  if (window.TMCore && window.TMCore._version) {
    return;
  }

  var VERSION = '2.6.10';
  var CFG_KEY = 'tm_suite_hub_cfg_v1';
  var BUST_KEY = 'tm_suite_bust_ts';
  var HIDDEN_PAGES_KEY = 'tm_hidden_pages_v1';

  /* Detect if this window is running as a live Split Column child pane (iframe) */
  var SPLIT_PANE_NUM = (function () {
    try {
      var m = (window.location.search || '').match(/[?&]tm_split_pane=(\d+)/);
      return (m && window.self !== window.top) ? parseInt(m[1], 10) : 0;
    } catch (e) { return 0; }
  })();
  var IS_SPLIT_CHILD = SPLIT_PANE_NUM > 0;
  var IS_SPLIT_BOOK_MODE = IS_SPLIT_CHILD && /[?&]tm_split_book=1(?:&|$)/.test(window.location.search || '');
  var IS_SPLIT_MOBILE_BOOK = IS_SPLIT_CHILD && /[?&]tm_split_mbook=1(?:&|$)/.test(window.location.search || '');
  var STYLE_ID = 'tm-core-hub-style';
  var DOCK_ID = 'tm-core-hub-dock';
  var COMPOSER_DOCK_ID = 'tm-core-composer-dock';
  var PANEL_ID = 'tm-core-hub-panel';
  var TOAST_ID = 'tm-core-hub-toast';

  var DEFAULT_BASE_URL = 'https://aestari.github.io/typingmind-story-suite/';

  /* Clean temporary _tm_r cache-bust param out of the URL bar after a Hard Refresh */
  try {
    if (window.location.search && window.location.search.indexOf('_tm_r=') !== -1 && window.history && window.history.replaceState) {
      var cleanedSearch = window.location.search
        .replace(/([?&])_tm_r=\d+(&?)/g, function (_m, p1, p2) { return p1 === '?' && p2 ? '?' : (p2 ? p1 : ''); })
        .replace(/\?$/, '');
      window.history.replaceState(null, '', window.location.pathname + cleanedSearch + window.location.hash);
    }
  } catch (e) {}

  /* Capture base URL from the script tag that loaded tm-core-hub.js (with safe fallback if TypingMind runs it inline) */
  var DETECTED_BASE_URL = (function () {
    try {
      var cur = document.currentScript;
      if (cur && cur.src) {
        return cur.src.replace(/[^\/?#]+(?:\?.*)?(?:#.*)?$/, '');
      }
      var scripts = document.getElementsByTagName('script');
      for (var i = scripts.length - 1; i >= 0; i--) {
        var s = scripts[i].src || '';
        if (/tm-core-hub\.js/i.test(s)) {
          return s.replace(/[^\/?#]+(?:\?.*)?(?:#.*)?$/, '');
        }
      }
    } catch (e) {}
    return DEFAULT_BASE_URL;
  })();

  function isMobileDevice() {
    var ua = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent || '');
    return ua || window.innerWidth < 900;
  }

  var DEVICE_KEY = isMobileDevice() ? 'mobile' : 'desktop';

  /* Module Registry (maps feature keys to script files & lazy-load behavior) */
  var MODULE_META = [
    {
      id: 'typography',
      file: 'modules/tm-reading-nav.js',
      bundle: 'readingNav',
      label: 'Reader Typography',
      desc: 'Font style, size, margins & line spacing',
      instant: true,
      lazy: false,
      desktopDefault: true,
      mobileDefault: true
    },
    {
      id: 'chapters',
      file: 'modules/tm-reading-nav.js',
      bundle: 'readingNav',
      label: 'Chapter Navigator',
      desc: 'Table of contents & smooth scene jump',
      instant: true,
      lazy: false,
      desktopDefault: true,
      mobileDefault: true
    },
    {
      id: 'turnFolder',
      file: 'modules/tm-reading-nav.js',
      bundle: 'readingNav',
      label: 'Turn Folder & Read Mode',
      desc: 'Fold/unfold messages & auto-hide patch clutter',
      instant: true,
      lazy: false,
      desktopDefault: true,
      mobileDefault: true
    },
    {
      id: 'sideDock',
      file: 'modules/tm-side-dock.js',
      bundle: 'sideDock',
      label: 'Side Writer Dock',
      desc: 'Split-screen prompt box & Latest Output panel (auto-shows on ≥640px)',
      instant: true,
      lazy: false,
      desktopDefault: true,
      mobileDefault: true
    },
    {
      id: 'modelLedger',
      file: 'modules/tm-model-ledger.js',
      bundle: 'modelLedger',
      label: 'Page Model Ledger',
      desc: 'Tracks which AI model wrote each reply/page',
      instant: true,
      lazy: false,
      desktopDefault: true,
      mobileDefault: true
    },
    {
      id: 'styleLinter',
      file: 'modules/tm-style-linter.js',
      bundle: 'styleLinter',
      label: 'Style Linter & Auto-Patcher',
      desc: 'Live prose checks, highlights & rewrite popover',
      instant: false,
      lazy: false,
      desktopDefault: true,
      mobileDefault: true
    },
    {
      id: 'styleStudio',
      file: 'modules/tm-style-studio.js',
      bundle: 'styleStudio',
      label: 'Style Studio, Miner & Guidelines',
      desc: 'Loads on demand when you open the Linter panel',
      instant: false,
      lazy: true,
      desktopDefault: true,
      mobileDefault: true
    },
    {
      id: 'branchPatcher',
      file: 'modules/tm-branch-patcher.js',
      bundle: 'branchPatcher',
      label: 'Prompt Branch Patcher',
      desc: 'Splice revisions back into earlier turns + undo',
      instant: false,
      lazy: false,
      desktopDefault: true,
      mobileDefault: false
    },
    {
      id: 'docxExporter',
      file: 'modules/tm-docx-exporter.js',
      bundle: 'docxExporter',
      label: 'Word (.docx) Exporter',
      desc: 'Loads on demand when you click the .docx button',
      instant: true,
      lazy: true,
      desktopDefault: true,
      mobileDefault: false
    },
    {
      id: 'pageCompare',
      file: 'modules/tm-page-compare.js',
      bundle: 'pageCompare',
      label: 'Live Split Columns & Delete Page',
      desc: '2/3 real live TypingMind columns side-by-side + guarded delete',
      instant: true,
      lazy: true,
      desktopDefault: true,
      mobileDefault: true
    },
    {
      id: 'usageMonitor',
      file: 'modules/tm-usage-monitor.js',
      bundle: 'usageMonitor',
      label: 'API Usage, Cost & Cache Monitor',
      desc: 'Rolling burn alerts, AUD landed costs, 5m/1h cache timer & sidebar view',
      instant: true,
      lazy: false,
      desktopDefault: true,
      mobileDefault: true
    },
    {
      id: 'agentAuditor',
      file: 'modules/tm-agent-auditor.js',
      bundle: 'agentAuditor',
      label: 'Agent Auditor & 1-Click Backup',
      desc: 'Check agent folder/chat usage, last-used dates & export backups (loads on demand)',
      instant: true,
      lazy: true,
      desktopDefault: true,
      mobileDefault: false
    }
  ];

  var PRESETS = {
    drafting: {
      label: '✍️ Drafting',
      desc: 'Side Dock, Chapters, Model Ledger, Typography, Turn Folder & Usage Monitor',
      flags: {
        typography: true,
        chapters: true,
        turnFolder: true,
        sideDock: true,
        modelLedger: true,
        styleLinter: false,
        styleStudio: false,
        branchPatcher: false,
        docxExporter: true,
        pageCompare: true,
        usageMonitor: true,
        agentAuditor: true
      }
    },
    polishing: {
      label: '🧹 Polishing',
      desc: 'Style Linter, Studio, Branch Patcher, Turn Folder, Model Ledger & Usage Monitor',
      flags: {
        typography: true,
        chapters: true,
        turnFolder: true,
        sideDock: false,
        modelLedger: true,
        styleLinter: true,
        styleStudio: true,
        branchPatcher: true,
        docxExporter: true,
        pageCompare: true,
        usageMonitor: true,
        agentAuditor: true
      }
    },
    reading: {
      label: '📖 Reading',
      desc: 'Clean Typography, Chapters & Turn Folder with Read Mode ON',
      readMode: true,
      flags: {
        typography: true,
        chapters: true,
        turnFolder: true,
        sideDock: false,
        modelLedger: false,
        styleLinter: false,
        styleStudio: false,
        branchPatcher: false,
        docxExporter: true,
        pageCompare: false,
        usageMonitor: false,
        agentAuditor: false
      }
    },
    safe: {
      label: '🛡️ Safe Mode',
      desc: 'Pause all modules (keeps only this Hub button)',
      flags: {
        typography: false,
        chapters: false,
        turnFolder: false,
        sideDock: false,
        modelLedger: false,
        styleLinter: false,
        styleStudio: false,
        branchPatcher: false,
        docxExporter: false,
        pageCompare: false,
        usageMonitor: false,
        agentAuditor: false
      }
    },
    all: {
      label: '✨ All On',
      desc: 'Enable all modules for this device',
      flags: {
        typography: true,
        chapters: true,
        turnFolder: true,
        sideDock: true,
        modelLedger: true,
        styleLinter: true,
        styleStudio: true,
        branchPatcher: true,
        docxExporter: true,
        pageCompare: true,
        usageMonitor: true,
        agentAuditor: true
      }
    }
  };

  function buildDefaultDeviceFlags(isMob) {
    var out = {};
    MODULE_META.forEach(function (m) {
      out[m.id] = isMob ? m.mobileDefault : m.desktopDefault;
    });
    return out;
  }

  function loadJson(key, fallback) {
    try {
      var raw = localStorage.getItem(key);
      if (!raw) return fallback;
      var parsed = JSON.parse(raw);
      return parsed !== null && typeof parsed === 'object' ? parsed : fallback;
    } catch (e) {
      return fallback;
    }
  }

  function saveJson(key, val) {
    try {
      localStorage.setItem(key, JSON.stringify(val));
    } catch (e) {}
  }

  function loadConfig() {
    var saved = loadJson(CFG_KEY, null);
    var def = {
      desktop: buildDefaultDeviceFlags(false),
      mobile: buildDefaultDeviceFlags(true),
      channel: 'stable',
      customBaseUrl: '',
      testBaseUrl: '',
      customModuleUrls: {},
      experimentalDeletePage: true
    };
    if (!saved) return def;
    def.desktop = Object.assign(def.desktop, saved.desktop || {});
    def.mobile = Object.assign(def.mobile, saved.mobile || {});
    /* One-time migration for foldable phones: enable sideDock on mobile profile so unfolded mode shows ◫ */
    if (!saved._v202FoldableSideDock) {
      def.mobile.sideDock = true;
      def._v202FoldableSideDock = true;
      saveJson(CFG_KEY, def);
    } else {
      def._v202FoldableSideDock = true;
    }
    def.channel = saved.channel === 'test' ? 'test' : 'stable';
    def.customBaseUrl = typeof saved.customBaseUrl === 'string' ? saved.customBaseUrl : '';
    def.testBaseUrl = typeof saved.testBaseUrl === 'string' ? saved.testBaseUrl : '';
    def.customModuleUrls = (saved.customModuleUrls && typeof saved.customModuleUrls === 'object') ? saved.customModuleUrls : {};
    if (!saved._v211EnableTestDelete) {
      def.experimentalDeletePage = true;
      def._v211EnableTestDelete = true;
      saveJson(CFG_KEY, def);
    } else {
      def.experimentalDeletePage = !!saved.experimentalDeletePage;
      def._v211EnableTestDelete = true;
    }
    return def;
  }

  var config = loadConfig();
  function saveConfig() {
    saveJson(CFG_KEY, config);
  }

  /* --- Shared Helpers: UI Isolation, Clean Text, Chat Key, Patch Detection --- */
  function markUI(node) {
    if (node && node.setAttribute) {
      node.setAttribute('data-tm-ui', '1');
    }
    return node;
  }

  function isInsideTMUI(node) {
    if (!node) return false;
    var el = node.nodeType === 1 ? node : node.parentElement;
    if (!el || !el.closest) return false;
    return !!el.closest(
      '[data-tm-ui="1"], #' + DOCK_ID + ', #' + PANEL_ID + ', #' + TOAST_ID +
      ', #tm-ext-stylelinter-popover, #tm-ext-stylelinter-drawer, #tm-ext-docx-manager-modal, #tm-pc-modal, #tm-pc-workspace, #tm-split-topbar, #tm-split-frames-wrap, .tm-split-edge-arrow' +
      ', #tm-ext-sidedock-ref-panel, #tm-ext-chapters-panel, #tm-ext-reader-panel' +
      ', .tm-pml-v7-row, .tm-tf-header-strip, .tm-bp-turn-bar, .tm-bp-patched-pill, .tm-bp-original-text, .tm-pc-inline-wrap'
    );
  }

  var OVERLAY_REMOVE_SELECTOR = [
    '[data-tm-ui="1"]',
    '.tm-pml-v7-row',
    '.tm-pml-v7-picker',
    '.tm-pc-inline-wrap',
    '.tm-tf-header-strip',
    '[data-tm-fold-header]',
    '[class*="tm-bp-patched-pill"]',
    '[class*="tm-bp-original-text"]',
    '[class*="tm-bp-turn-bar"]',
    '[class*="tm-bp-preview-actions"]',
    '[class*="tm-bp-diff-drawer"]',
    '[data-tm-original-text]',
    '[class*="tm-cn"]',
    '[id*="tm-cn"]'
  ].join(', ');

  function stripExtensionNodes(clonedEl, includeStyleHighlights) {
    if (!clonedEl || !clonedEl.querySelectorAll) return clonedEl;
    clonedEl.querySelectorAll(OVERLAY_REMOVE_SELECTOR).forEach(function (n) {
      if (n.parentNode) n.parentNode.removeChild(n);
    });
    if (includeStyleHighlights) {
      clonedEl.querySelectorAll('mark.tm-sl-persistent-mark, mark.tm-sl-exact-mark').forEach(function (mk) {
        if (mk.parentNode) {
          mk.parentNode.replaceChild(document.createTextNode(mk.textContent || ''), mk);
        }
      });
    }
    return clonedEl;
  }

  function isSkippedOverlayEl(el) {
    if (!el || el.nodeType !== 1) return false;
    if (el.getAttribute && el.getAttribute('data-tm-ui') === '1') return true;
    var tag = el.tagName;
    if (tag === 'STYLE' || tag === 'SCRIPT' || tag === 'NOSCRIPT') return true;
    var cl = el.classList;
    if (!cl || !cl.length) return false;
    return (
      cl.contains('tm-pml-v7-row') ||
      cl.contains('tm-tf-header-strip') ||
      cl.contains('tm-bp-patched-pill') ||
      cl.contains('tm-bp-original-text') ||
      cl.contains('tm-bp-turn-bar') ||
      cl.contains('tm-bp-preview-actions') ||
      cl.contains('tm-bp-diff-drawer') ||
      cl.contains('tm-bp-modal-bg') ||
      cl.contains('tm-sl-badge') ||
      cl.contains('tm-sl-tooltip')
    );
  }

  /* Zero-clone fast text extractor (20-50x faster than cloneNode(true), zero GC stutter!) */
  function getCleanText(node) {
    if (!node) return '';
    if (node.nodeType === 3) return (node.nodeValue || '').trim();
    var parts = [];
    function walk(cur) {
      var child = cur.firstChild;
      while (child) {
        if (child.nodeType === 3) {
          if (child.nodeValue) parts.push(child.nodeValue);
        } else if (child.nodeType === 1 && !isSkippedOverlayEl(child)) {
          walk(child);
        }
        child = child.nextSibling;
      }
    }
    walk(node);
    return parts.join('').trim();
  }

  function getChatKey() {
    var h = (window.location.hash || '').replace(/^#/, '');
    var p = window.location.pathname || '';
    return (h || p || 'default-chat').slice(0, 120) || 'default-chat';
  }

  function getLegacyThreadKey() {
    var p = (window.location.pathname || '').trim();
    var h = (window.location.hash || '').trim();
    var q = (window.location.search || '').replace(/([?&])tm_safe=1(&|$)/, '').trim();
    return (p + q + h) || 'default_thread';
  }

  /* Unified patch-turn recognition shared across Turn Folder, Branch Patcher & DOCX Exporter.
     Checks the opening 360 chars (not strictly ^) so timestamps/headers never break detection. */
  function isPatchPromptText(text) {
    var head = String(text || '').trim().slice(0, 360);
    if (!head) return false;
    return (
      /\bSurgical Line-Patch Request\b/i.test(head) ||
      /\bFuzzy Context Revision\b/i.test(head) ||
      /\bRevise ONLY (?:this passage|the highlighted target)\b/i.test(head) ||
      /\bPatch this passage\b/i.test(head) ||
      /\bStrict Rewrite \/ Cut:/i.test(head) ||
      /\bStyle Auto-Patch Instructions\b/i.test(head) ||
      /\bStyle Constraints for Next Continuation\b/i.test(head) ||
      /\bRegarding the passage around\s+["\u201c]/i.test(head) ||
      /\bHighlighted target:\s*["\u201c]/i.test(head) ||
      /(?:^|\n)\s*Replace with:\s*(?:\n|$)/i.test(head) ||
      /\bTarget\s*#\d+\s*\[Assistant Turn\s*#\d+/i.test(head)
    );
  }

  /* Unified Quick-Edit Prompt Builder (used by both Style Linter & Side Writer Dock) */
  function buildQuickEditPrompt(kind, quote, contextBlock, extraSuffix) {
    var cleanQuote = String(quote || '').trim();
    if (!cleanQuote) return '';
    var ctx = contextBlock ? ('\n' + contextBlock) : '';
    var suffix = extraSuffix ? String(extraSuffix) : '';

    if (kind === 'fuzzy') {
      return (
        'Fuzzy Context Revision (use surrounding paragraph only for tone/flow context; revise ONLY the highlighted target):\n' +
        'Highlighted target: "' + cleanQuote + '"' + ctx +
        '\nRevision direction: ' + suffix
      );
    }
    if (kind === 'patch') {
      return (
        'Revise ONLY the highlighted target within this paragraph (do NOT alter surrounding context or regenerate the whole reply):\n' +
        'Highlighted target: "' + cleanQuote + '"' + ctx +
        '\nRevision direction: ' + suffix
      );
    }
    if (kind === 'strict' || kind === 'cut') {
      return (
        'Strict Rewrite / Cut (use paragraph context only to locate the passage; replace ONLY the highlighted target with zero changes to surrounding text):\n' +
        'Highlighted target: "' + cleanQuote + '"' + ctx +
        '\nReplace with: ' + suffix
      );
    }
    /* 'hard' verbatim blockquote */
    return cleanQuote.split(/\r?\n/).map(function (l) { return '> ' + l; }).join('\n') + '\n\n';
  }

  function insertIntoComposer(textToInsert, opts) {
    opts = opts || {};
    var ta =
      document.querySelector('[data-tm-input-pane="true"] textarea') ||
      document.querySelector('[data-element-id="chat-space-end-part"] textarea') ||
      document.querySelector('textarea');
    if (!ta || !textToInsert) return false;
    var existing = ta.value || '';
    var nextVal = opts.replace
      ? String(textToInsert)
      : ((existing && !existing.endsWith('\n') ? existing + '\n\n' : existing) + String(textToInsert));
    var setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set;
    if (setter) setter.call(ta, nextVal);
    else ta.value = nextVal;
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    ta.focus();
    return true;
  }

  function outermostBlocks(nodes) {
    return nodes.filter(function (el) {
      return !nodes.some(function (other) { return other !== el && other.contains(el); });
    });
  }

  function getChatRoot() {
    return document.querySelector('[data-element-id="chat-space-wrapper"]') || document.querySelector('main') || document.body;
  }

  var blockCacheAi = { list: null, expiresAt: 0 };
  var blockCacheUser = { list: null, expiresAt: 0 };
  var streamStateCache = { val: false, expiresAt: 0 };

  function invalidateDomQueryCaches() {
    blockCacheAi.expiresAt = 0;
    blockCacheUser.expiresAt = 0;
    streamStateCache.expiresAt = 0;
  }

  function getAssistantBlocks() {
    var now = Date.now();
    if (blockCacheAi.list && now < blockCacheAi.expiresAt) return blockCacheAi.list;
    var root = getChatRoot();
    if (!root) return [];
    var primary = Array.from(
      root.querySelectorAll('[data-element-id="ai-response"], [data-element-id="response-block"], [data-message-role="assistant"]')
    ).filter(function (el) {
      return (
        !el.closest('[data-element-id="user-message"], [data-message-role="user"]') &&
        !el.querySelector('[data-element-id="user-message"], [data-message-role="user"]') &&
        !isInsideTMUI(el)
      );
    });
    var res = primary.length > 0
      ? outermostBlocks(primary)
      : outermostBlocks(Array.from(root.querySelectorAll('.prose, .markdown-body')).filter(function (el) {
          return !el.closest('[data-element-id="user-message"], [data-message-role="user"]') && !isInsideTMUI(el);
        }));
    blockCacheAi = { list: res, expiresAt: now + 120 };
    return res;
  }

  function getUserBlocks() {
    var now = Date.now();
    if (blockCacheUser.list && now < blockCacheUser.expiresAt) return blockCacheUser.list;
    var root = getChatRoot();
    if (!root) return [];
    var res = outermostBlocks(
      Array.from(root.querySelectorAll('[data-element-id="user-message"], [data-message-role="user"]')).filter(function (el) {
        return !isInsideTMUI(el);
      })
    );
    blockCacheUser = { list: res, expiresAt: now + 120 };
    return res;
  }

  /* Detect whether TypingMind is actively streaming without forcing synchronous layout reflows (cached 180ms) */
  function isAIStreaming() {
    var now = Date.now();
    if (now < streamStateCache.expiresAt) return streamStateCache.val;
    var isStreaming = false;
    var stopBtn = document.querySelector(
      'button[data-element-id="stop-generating-button"], button[data-element-id="abort-button"], button[aria-label*="Stop"], button[title*="Stop"]'
    );
    if (stopBtn && !stopBtn.hidden && !stopBtn.classList.contains('hidden')) {
      isStreaming = true;
    } else {
      var endPart = document.querySelector('[data-element-id="chat-space-end-part"]');
      if (endPart) {
        var btns = endPart.querySelectorAll('button');
        for (var i = 0; i < btns.length; i++) {
          var b = btns[i];
          if (b.hidden || b.classList.contains('hidden') || b.closest('[data-tm-ui="1"]')) continue;
          var t = (b.textContent || '').trim();
          if (/^stop(?:\s+generating)?$/i.test(t)) { isStreaming = true; break; }
        }
      }
    }
    streamStateCache = { val: isStreaming, expiresAt: now + 180 };
    return isStreaming;
  }

  /* --- Single Shared Smart DOM Observer & Chat Switch Dispatcher --- */
  var domSubscribers = {};
  var chatSubscribers = {};
  var lastKnownChatKey = getChatKey();
  var mutationBurstCount = 0;
  var burstResetTimer = null;
  var observerCoalesceTimer = null;
  var mainObserver = null;

  function notifyChatChangeIfNeeded() {
    var nowKey = getChatKey();
    if (nowKey !== lastKnownChatKey) {
      var prev = lastKnownChatKey;
      lastKnownChatKey = nowKey;
      invalidateDomQueryCaches();
      Object.keys(chatSubscribers).forEach(function (id) {
        try { chatSubscribers[id](nowKey, prev); } catch (e) {}
      });
    }
  }

  function scheduleSubscribers() {
    invalidateDomQueryCaches();
    notifyChatChangeIfNeeded();
    var streaming = isAIStreaming() || mutationBurstCount > 12;
    Object.keys(domSubscribers).forEach(function (id) {
      var sub = domSubscribers[id];
      if (!sub || typeof sub.fn !== 'function') return;
      var delay = streaming && sub.pauseDuringStream ? Math.max(sub.debounce, 550) : sub.debounce;
      if (sub.timer) clearTimeout(sub.timer);
      sub.timer = setTimeout(function () {
        sub.timer = null;
        if (sub.pauseDuringStream && isAIStreaming()) {
          /* Defer again gently while actively streaming */
          sub.timer = setTimeout(function () {
            sub.timer = null;
            try { sub.fn(); } catch (e) {}
          }, 500);
          return;
        }
        try { sub.fn(); } catch (e) {}
      }, delay);
    });
  }

  function startSharedObserver() {
    if (mainObserver || !window.MutationObserver || !document.documentElement) return;
    mainObserver = new MutationObserver(function (mutations) {
      var relevant = false;
      for (var i = 0; i < mutations.length; i++) {
        if (!isInsideTMUI(mutations[i].target)) {
          relevant = true;
          break;
        }
      }
      if (!relevant) return;
      mutationBurstCount++;
      if (burstResetTimer) clearTimeout(burstResetTimer);
      burstResetTimer = setTimeout(function () { mutationBurstCount = 0; }, 450);
      /* Coalesce rapid React/streaming bursts so we don't churn 8 timers 60 times/sec */
      if (!observerCoalesceTimer) {
        observerCoalesceTimer = setTimeout(function () {
          observerCoalesceTimer = null;
          scheduleSubscribers();
        }, 50);
      }
    });
    mainObserver.observe(document.documentElement, { childList: true, subtree: true });
  }

  function onDomChange(id, fn, opts) {
    opts = opts || {};
    domSubscribers[id] = {
      fn: fn,
      debounce: typeof opts.debounce === 'number' ? opts.debounce : 220,
      pauseDuringStream: !!opts.pauseDuringStream,
      timer: null
    };
    startSharedObserver();
  }

  function offDomChange(id) {
    if (domSubscribers[id] && domSubscribers[id].timer) {
      clearTimeout(domSubscribers[id].timer);
    }
    delete domSubscribers[id];
  }

  function onChatChange(id, fn) {
    chatSubscribers[id] = fn;
  }

  function offChatChange(id) {
    delete chatSubscribers[id];
  }

  window.addEventListener('hashchange', notifyChatChangeIfNeeded);
  window.addEventListener('popstate', notifyChatChangeIfNeeded);

  /* --- Shared Right-Sidebar Coordinator (Prevents Side Dock & Style Linter Collision) --- */
  var rightPaneOwner = null;
  var rightPaneYieldCallbacks = {};

  function registerRightPane(ownerId, onYield) {
    rightPaneYieldCallbacks[ownerId] = onYield;
  }

  function claimRightPane(ownerId) {
    if (rightPaneOwner && rightPaneOwner !== ownerId) {
      var prevOwner = rightPaneOwner;
      rightPaneOwner = ownerId;
      if (typeof rightPaneYieldCallbacks[prevOwner] === 'function') {
        try { rightPaneYieldCallbacks[prevOwner](ownerId); } catch (e) {}
      }
    } else {
      rightPaneOwner = ownerId;
    }
  }

  function releaseRightPane(ownerId) {
    if (rightPaneOwner === ownerId) {
      rightPaneOwner = null;
    }
  }

  /* --- Toast Notification Helper --- */
  var toastTimer = null;
  function showToast(msg, durationMs) {
    if (!document.body) return;
    var el = document.getElementById(TOAST_ID);
    if (!el) {
      el = document.createElement('div');
      el.id = TOAST_ID;
      markUI(el);
      document.body.appendChild(el);
    }
    el.textContent = msg;
    el.style.display = 'flex';
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      el.style.display = 'none';
    }, durationMs || 2600);
  }

  /* --- Feature Toggle Bus & Module Loader --- */
  var featureToggleListeners = {};
  var bundleLoadState = {}; // { [bundleKey]: { status: 'idle'|'loading'|'loaded'|'error', ms: number, error: string, promise: Promise } }
  var needsReload = false;

  function isEnabled(featureId) {
    return !!(config[DEVICE_KEY] && config[DEVICE_KEY][featureId]);
  }

  function resolveBaseUrl() {
    if (config.channel === 'test') {
      if (config.testBaseUrl && config.testBaseUrl.trim()) {
        return config.testBaseUrl.trim().replace(/\/?$/, '/');
      }
      /* Auto-swap @main -> @test on jsDelivr or /main/ -> /test/ on raw.githubusercontent */
      if (/@main\b/i.test(DETECTED_BASE_URL)) {
        return DETECTED_BASE_URL.replace(/@main\b/i, '@test');
      }
      if (/\/main\//i.test(DETECTED_BASE_URL)) {
        return DETECTED_BASE_URL.replace(/\/main\//i, '/test/');
      }
    }
    if (config.customBaseUrl && config.customBaseUrl.trim()) {
      return config.customBaseUrl.trim().replace(/\/?$/, '/');
    }
    return DETECTED_BASE_URL;
  }

  function resolveModuleUrl(meta) {
    var rawUrl;
    if (config.customModuleUrls && config.customModuleUrls[meta.bundle]) {
      rawUrl = config.customModuleUrls[meta.bundle];
    } else {
      var base = resolveBaseUrl();
      rawUrl = base ? (base + meta.file) : meta.file;
    }
    var sep = rawUrl.indexOf('?') === -1 ? '?' : '&';
    var bustTs = '';
    try { bustTs = localStorage.getItem(BUST_KEY) || ''; } catch (e) {}
    return rawUrl + sep + 'v=' + encodeURIComponent(VERSION) + (bustTs ? ('&t=' + encodeURIComponent(bustTs)) : '');
  }

  function hardRefreshSuite() {
    var now = String(Date.now());
    try { localStorage.setItem(BUST_KEY, now); } catch (e) {}
    showToast('🔄 Clearing cache & reloading latest suite...', 2500);

    var reloaded = false;
    var doReload = function () {
      if (reloaded) return;
      reloaded = true;
      var search = (window.location.search || '').replace(/([?&])_tm_r=\d+(&?)/g, function (_m, p1, p2) {
        return p1 === '?' && p2 ? '?' : (p2 ? p1 : '');
      }).replace(/\?$/, '');
      var sep = search ? '&' : '?';
      window.location.replace(window.location.pathname + search + sep + '_tm_r=' + now + (window.location.hash || ''));
    };

    /* Safety timer so reload always fires even on slow mobile networks */
    setTimeout(doReload, 2800);

    var tasks = [];
    /* Force browser HTTP cache to re-download root tm-core-hub.js immediately (bypasses GitHub Pages 10-min max-age) */
    try {
      var hubUrl = (resolveBaseUrl() || DEFAULT_BASE_URL) + 'tm-core-hub.js';
      if (typeof window.fetch === 'function') {
        tasks.push(window.fetch(hubUrl, { cache: 'reload' }).catch(function () {
          return window.fetch(hubUrl, { cache: 'reload', mode: 'no-cors' }).catch(function () {});
        }));
      }
    } catch (e) {}

    try {
      if (window.caches && typeof window.caches.keys === 'function') {
        tasks.push(
          window.caches.keys().then(function (keys) {
            return Promise.all(keys.map(function (k) {
              return window.caches.open(k).then(function (cache) {
                return cache.keys().then(function (reqs) {
                  return Promise.all(reqs.map(function (req) {
                    if (req && req.url && /typingmind-story-suite|tm-core-hub|tm-reading-nav|tm-side-dock|tm-model-ledger|tm-style-linter|tm-style-studio|tm-branch-patcher|tm-docx-exporter|tm-page-compare|tm-usage-monitor|tm-agent-auditor/i.test(req.url)) {
                      return cache.delete(req);
                    }
                    return null;
                  }));
                });
              }).catch(function () {});
            }));
          }).catch(function () {})
        );
      }
    } catch (e) {}

    if (tasks.length) {
      Promise.all(tasks).then(doReload, doReload);
    } else {
      setTimeout(doReload, 80);
    }
  }

  function loadBundle(bundleKey) {
    var meta = MODULE_META.find(function (m) { return m.bundle === bundleKey || m.id === bundleKey; });
    if (!meta) return Promise.reject(new Error('Unknown module: ' + bundleKey));
    var key = meta.bundle;

    if (bundleLoadState[key] && bundleLoadState[key].promise) {
      return bundleLoadState[key].promise;
    }

    var url = resolveModuleUrl(meta);
    var t0 = Date.now();
    var entry = { status: 'loading', ms: 0, error: '', url: url, promise: null };
    bundleLoadState[key] = entry;
    renderHubPanelIfOpen();

    entry.promise = new Promise(function (resolve, reject) {
      var script = document.createElement('script');
      script.src = url;
      script.async = true;
      script.setAttribute('data-tm-ui', '1');
      script.setAttribute('data-tm-bundle', key);
      script.onload = function () {
        entry.status = 'loaded';
        entry.ms = Date.now() - t0;
        renderHubPanelIfOpen();
        resolve(entry);
      };
      script.onerror = function () {
        entry.status = 'error';
        entry.ms = Date.now() - t0;
        entry.error = 'Failed to load ' + url;
        entry.promise = null;
        renderHubPanelIfOpen();
        reject(new Error(entry.error));
      };
      (document.head || document.documentElement).appendChild(script);
    });

    return entry.promise;
  }

  function setFeatureEnabled(featureId, enabled) {
    var meta = MODULE_META.find(function (m) { return m.id === featureId; });
    if (!meta) return;
    var nextVal = !!enabled;
    var prevVal = isEnabled(featureId);
    if (prevVal === nextVal) return;

    config[DEVICE_KEY][featureId] = nextVal;
    saveConfig();

    /* Notify live listener if registered */
    if (typeof featureToggleListeners[featureId] === 'function') {
      try { featureToggleListeners[featureId](nextVal); } catch (e) {}
    }

    if (nextVal) {
      /* Load module immediately if non-lazy (or ensure launcher button shows for lazy ones) */
      if (!meta.lazy) {
        loadBundle(meta.bundle).catch(function (err) {
          showToast('Could not load ' + meta.label + ': ' + err.message, 4000);
        });
      }
      if (featureId === 'docxExporter') syncLazyDocxButton();
      if (featureId === 'pageCompare') {
        syncLazySplitButton();
        if (window.TMPageModelLedger && typeof window.TMPageModelLedger.refresh === 'function') {
          window.TMPageModelLedger.refresh();
        }
      }
    } else {
      if (featureId === 'docxExporter') syncLazyDocxButton();
      if (featureId === 'pageCompare') {
        syncLazySplitButton();
        if (window.TMPageModelLedger && typeof window.TMPageModelLedger.refresh === 'function') {
          window.TMPageModelLedger.refresh();
        }
      }
      if (!meta.instant && bundleLoadState[meta.bundle] && bundleLoadState[meta.bundle].status === 'loaded') {
        needsReload = true;
      }
    }
    renderHubPanelIfOpen();
  }

  function onFeatureToggle(featureId, fn) {
    featureToggleListeners[featureId] = fn;
  }

  function applyPreset(presetKey) {
    var preset = PRESETS[presetKey];
    if (!preset) return;
    Object.keys(preset.flags).forEach(function (fid) {
      var val = preset.flags[fid];
      if (DEVICE_KEY === 'mobile' && fid === 'docxExporter') {
        val = false;
      }
      setFeatureEnabled(fid, val);
    });
    if (preset.readMode) {
      localStorage.setItem('tm_turn_read_mode_v2', '1');
      if (window.TMTurnFolder && typeof window.TMTurnFolder.setAutoFoldPatches === 'function') {
        window.TMTurnFolder.setAutoFoldPatches(true);
      }
      if (window.TMTurnFolder && typeof window.TMTurnFolder.setBookReadMode === 'function') {
        window.TMTurnFolder.setBookReadMode(true);
      }
    } else if (presetKey === 'drafting' || presetKey === 'polishing') {
      if (window.TMTurnFolder && typeof window.TMTurnFolder.setBookReadMode === 'function') {
        window.TMTurnFolder.setBookReadMode(false);
      }
    }
    showToast('Switched to ' + preset.label + (needsReload ? ' — click Reload to unload heavy modules' : ''), 2800);
    renderHubPanelIfOpen();
  }

  /* --- Shared Styles & Dual-Dock UI (Header Dock + Composer Bar Dock) --- */
  var HUB_CSS = [
    '#' + DOCK_ID + ' { display: inline-flex; align-items: center; gap: 5px; margin-right: 6px; flex-shrink: 0; font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; }',
    '#' + DOCK_ID + '.tm-dock-fixed { position: fixed; top: 10px; right: 165px; z-index: 9500; margin-right: 0; }',
    '@media (max-width: 899px) { #' + DOCK_ID + '.tm-dock-fixed { top: 8px; right: 112px; gap: 4px; } }',
    '#' + COMPOSER_DOCK_ID + ' { display: inline-flex; align-items: center; gap: 5px; margin-right: 4px; flex-shrink: 0; flex-wrap: wrap; font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; }',
    '#' + COMPOSER_DOCK_ID + '.tm-dock-fixed { position: fixed; bottom: 72px; right: 18px; z-index: 9400; margin-right: 0; }',
    '.tm-hub-pill-btn { height: 30px; padding: 0 9px; border-radius: 8px; border: 1px solid rgba(255,255,255,0.16); background: rgba(24,24,27,0.92); color: #e4e4e7; font-size: 11.5px; font-weight: 600; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; gap: 4px; backdrop-filter: blur(6px); transition: background-color 0.14s, border-color 0.14s; white-space: nowrap; }',
    '.tm-hub-pill-btn:hover { background: #27272a; border-color: rgba(255,255,255,0.32); }',
    '.tm-hub-pill-btn.active { background: rgba(56,189,248,0.22); border-color: rgba(56,189,248,0.6); color: #7dd3fc; }',
    '.tm-hub-pill-btn.sky { border-color: rgba(56,189,248,0.38); color: #7dd3fc; }',
    '.tm-hub-pill-btn.emerald { border-color: rgba(52,211,153,0.42); color: #6ee7b7; }',
    '.tm-hub-pill-btn.warn { border-color: rgba(248,113,113,0.45); color: #fca5a5; }',
    '.tm-hub-pill-btn.icon-only { width: 32px; padding: 0; }',
    '#' + PANEL_ID + ' { position: fixed; top: 48px; right: 16px; width: 370px; max-width: calc(100vw - 24px); max-height: calc(100vh - 70px); overflow-y: auto; z-index: 10020; background: #141418; border: 1px solid rgba(255,255,255,0.2); border-radius: 12px; box-shadow: 0 18px 44px rgba(0,0,0,0.78); color: #f4f4f5; font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; font-size: 12px; display: none; flex-direction: column; }',
    '#' + PANEL_ID + '.open { display: flex; }',
    '.tm-hub-head { display: flex; align-items: center; justify-content: space-between; padding: 10px 12px; border-bottom: 1px solid rgba(255,255,255,0.1); background: rgba(255,255,255,0.03); }',
    '.tm-hub-body { padding: 10px 12px; display: flex; flex-direction: column; gap: 10px; }',
    '.tm-hub-section-title { font-size: 10.5px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: #a1a1aa; margin-bottom: 4px; }',
    '.tm-hub-presets { display: flex; flex-wrap: wrap; gap: 5px; }',
    '.tm-hub-preset-btn { padding: 4px 8px; border-radius: 6px; border: 1px solid rgba(255,255,255,0.15); background: #27272a; color: #e4e4e7; font-size: 11px; font-weight: 600; cursor: pointer; }',
    '.tm-hub-preset-btn:hover { background: #3f3f46; border-color: rgba(56,189,248,0.45); color: #fff; }',
    '.tm-hub-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 7px 8px; border-radius: 8px; background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.07); }',
    '.tm-hub-row-info { display: flex; flex-direction: column; gap: 2px; min-width: 0; }',
    '.tm-hub-row-title { font-weight: 600; color: #f4f4f5; display: flex; align-items: center; gap: 5px; flex-wrap: wrap; }',
    '.tm-hub-row-desc { font-size: 10.5px; color: #a1a1aa; }',
    '.tm-hub-tag { font-size: 9.5px; font-weight: 700; padding: 1px 5px; border-radius: 4px; background: rgba(56,189,248,0.14); color: #7dd3fc; border: 1px solid rgba(56,189,248,0.3); }',
    '.tm-hub-tag.loaded { background: rgba(52,211,153,0.14); color: #6ee7b7; border-color: rgba(52,211,153,0.32); }',
    '.tm-hub-tag.err { background: rgba(248,113,113,0.16); color: #fca5a5; border-color: rgba(248,113,113,0.4); }',
    '.tm-hub-switch { position: relative; width: 34px; height: 19px; flex-shrink: 0; }',
    '.tm-hub-switch input { opacity: 0; width: 0; height: 0; }',
    '.tm-hub-slider { position: absolute; cursor: pointer; inset: 0; background: #3f3f46; border-radius: 999px; transition: 0.16s; }',
    '.tm-hub-slider::before { content: ""; position: absolute; height: 13px; width: 13px; left: 3px; bottom: 3px; background: #fff; border-radius: 50%; transition: 0.16s; }',
    '.tm-hub-switch input:checked + .tm-hub-slider { background: #0284c7; }',
    '.tm-hub-switch input:checked + .tm-hub-slider::before { transform: translateX(15px); }',
    '.tm-hub-reload-bar { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 7px 10px; border-radius: 8px; background: rgba(245,158,11,0.14); border: 1px solid rgba(251,191,36,0.45); color: #fde68a; font-size: 11px; font-weight: 600; }',
    '.tm-hub-adv { border-top: 1px solid rgba(255,255,255,0.1); padding-top: 8px; display: flex; flex-direction: column; gap: 6px; }',
    '.tm-hub-input { width: 100%; box-sizing: border-box; padding: 5px 7px; border-radius: 6px; border: 1px solid rgba(255,255,255,0.18); background: #09090b; color: #e4e4e7; font-size: 11px; }',
    '#' + TOAST_ID + ' { position: fixed; bottom: 72px; left: 50%; transform: translateX(-50%); z-index: 10030; display: none; align-items: center; gap: 8px; padding: 8px 14px; border-radius: 9px; background: #18181b; border: 1px solid rgba(56,189,248,0.55); color: #e0f2fe; font-size: 12px; font-weight: 600; box-shadow: 0 10px 28px rgba(0,0,0,0.72); pointer-events: none; }',
    /* Pure-CSS instant zero-CPU suppression for TypingMind's random "List more" quick button */
    'button[data-element-id="list-more-button"], button[data-element-key="list-more"] { display: none !important; }',
    /* Balanced narrow reading margins on mobile (fixes TypingMind ps-12 / pe-2 asymmetric skew WITHOUT clipping < 2 / 2 > page turn arrows) */
    '@media (max-width: 768px) {',
    '  .dynamic-chat-content-container { padding-left: 4px !important; padding-right: 4px !important; }',
    '  .dynamic-chat-content-container > div[class*="-mx-"] { margin-left: 0 !important; margin-right: 0 !important; }',
    '  [data-element-id="response-block"] { padding-left: 6px !important; padding-right: 6px !important; margin-left: auto !important; margin-right: auto !important; max-width: 100% !important; box-sizing: border-box !important; }',
    '  [data-element-id="response-block"] [class*="-ml-"], [data-element-id="response-block"] [class*="-ms-"], [data-element-id="response-block"] [class*="-left-"] { margin-left: 0 !important; margin-inline-start: 0 !important; left: 0 !important; }',
    '  [data-element-id="response-block"]:has(> div.absolute) { padding-top: 36px !important; }',
    '  [data-element-id="response-block"] > div.absolute { left: 6px !important; top: 5px !important; transform: scale(0.82); transform-origin: top left; }',
    '}'
  ].join('\n');

  function ensureHubStyle() {
    if (!document.head || document.getElementById(STYLE_ID)) return;
    var s = document.createElement('style');
    s.id = STYLE_ID;
    s.textContent = HUB_CSS;
    markUI(s);
    document.head.appendChild(s);
  }

  /* Top-right Header Dock (ONLY .docx + 🧩 Hub — strictly shown ONLY when chat header is visibly on screen) */
  var dockButtons = {};
  var composerButtons = {};

  function isElVisiblyOnScreen(el) {
    if (!el || !document.body || !document.body.contains(el)) return false;
    if (el.offsetParent === null) return false;
    var r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return false;
    /* Must actually be inside the visible viewport (not slid off-screen behind a mobile sidebar) */
    if (r.right <= 4 || r.left >= window.innerWidth - 4) return false;
    if (r.bottom <= 0 || r.top >= window.innerHeight) return false;
    return true;
  }

  function isMobileSidebarCoveringScreen() {
    if (window.innerWidth >= 900) return false;
    /* On mobile, if the chat list/sidebar search box or New chat green bar is visibly on screen, sidebar is open */
    var sideSearch = document.querySelector('input[placeholder*="Search chats"]');
    if (sideSearch && isElVisiblyOnScreen(sideSearch)) {
      var sr = sideSearch.getBoundingClientRect();
      if (sr.width > window.innerWidth * 0.45) return true;
    }
    return false;
  }

  function findFirstVisibleHeaderAnchor() {
    var selectors = [
      '#tm-ext-chapters-desktop-btn',
      '[data-element-id="chat-space-beginning-part"] button[data-element-id="minimap-button"]',
      'button[data-element-id="minimap-button"]',
      '#tm-ext-chapters-mobile-btn',
      'button[data-element-id="chat-header-more-button"]'
    ];
    for (var i = 0; i < selectors.length; i++) {
      var matches = document.querySelectorAll(selectors[i]);
      for (var j = 0; j < matches.length; j++) {
        var el = matches[j];
        if (el && el.parentElement && isElVisiblyOnScreen(el)) {
          var r = el.getBoundingClientRect();
          if (r.top < 80) return el;
        }
      }
    }
    return null;
  }

  function isChatPageVisible() {
    if (isMobileSidebarCoveringScreen()) return false;
    if (findFirstVisibleHeaderAnchor()) return true;
    var composerTa =
      document.querySelector('[data-element-id="chat-space-end-part"] textarea') ||
      document.querySelector('[data-tm-input-pane="true"] textarea');
    if (composerTa && isElVisiblyOnScreen(composerTa)) return true;
    /* Fallback for Full-Screen Mobile Book Read Mode where both top header & bottom composer are hidden */
    var mid = document.querySelector('[data-element-id="chat-space-middle-part"]');
    if (mid && isElVisiblyOnScreen(mid) && !document.getElementById('tm-usage-spending-page')) return true;
    return false;
  }

  function mountHeaderDockPosition(dock) {
    if (!dock || !document.body) return;
    /* Inside a live split child pane, keep header clean (no duplicate Hub/.docx buttons) */
    if (IS_SPLIT_CHILD || isMobileSidebarCoveringScreen()) {
      dock.style.display = 'none';
      return;
    }
    var anchor = findFirstVisibleHeaderAnchor();
    if (anchor && anchor.parentElement) {
      dock.classList.remove('tm-dock-fixed');
      dock.style.display = 'inline-flex';
      if (dock.parentElement !== anchor.parentElement || dock.nextSibling !== anchor) {
        anchor.parentElement.insertBefore(dock, anchor);
      }
      return;
    }
    /* Not on a visible chat page -> hide cleanly (never float over Agents / Settings / Sidebar!) */
    dock.style.display = 'none';
  }

  function ensureDock() {
    if (!document.body) return null;
    ensureHubStyle();
    var dock = document.getElementById(DOCK_ID);
    if (!dock) {
      dock = document.createElement('div');
      dock.id = DOCK_ID;
      dock.style.display = 'none';
      markUI(dock);
      document.body.appendChild(dock);
    }
    mountHeaderDockPosition(dock);

    if (!document.getElementById('tm-hub-toggle-btn')) {
      var hubBtn = document.createElement('button');
      hubBtn.id = 'tm-hub-toggle-btn';
      hubBtn.type = 'button';
      hubBtn.className = 'tm-hub-pill-btn';
      hubBtn.title = 'TypingMind Story Suite — Extension Hub';
      hubBtn.textContent = '🧩';
      hubBtn.addEventListener('click', function (e) {
        e.stopPropagation();
        toggleHubPanel();
      });
      dock.appendChild(hubBtn);
    }
    return dock;
  }

  /* Bottom Composer Dock (Note This, Eye/Highlights, Linter, Side Dock — strictly shown ONLY inside a visible chat composer bar) */
  function findComposerNewChatButton() {
    if (isMobileSidebarCoveringScreen()) return null;
    var explicits = document.querySelectorAll('button[data-element-id="new-chat-button-in-chat-space"], button[data-element-id="new-chat-button"]');
    for (var k = 0; k < explicits.length; k++) {
      var ex = explicits[k];
      if (isElVisiblyOnScreen(ex)) {
        var r0 = ex.getBoundingClientRect();
        if (r0.top > 80) return ex;
      }
    }
    var endPart = document.querySelector('[data-tm-input-pane="true"]') || document.querySelector('[data-element-id="chat-space-end-part"]');
    if (!endPart || !isElVisiblyOnScreen(endPart)) return null;
    var btns = endPart.querySelectorAll('button');
    for (var i = 0; i < btns.length; i++) {
      if (btns[i].closest('[data-tm-ui="1"]')) continue;
      if (!isElVisiblyOnScreen(btns[i])) continue;
      var txt = (btns[i].textContent || '').trim();
      if (txt === 'New chat' || txt === '+ New chat') {
        var r = btns[i].getBoundingClientRect();
        if (r.top > 80) return btns[i];
      }
    }
    return null;
  }

  function mountComposerDockPosition(cDock) {
    if (!cDock || !document.body) return;
    var nc = findComposerNewChatButton();
    if (nc && nc.parentElement) {
      cDock.classList.remove('tm-dock-fixed');
      cDock.style.display = 'inline-flex';
      if (cDock.parentElement !== nc.parentElement || cDock.nextSibling !== nc) {
        nc.parentElement.insertBefore(cDock, nc);
      }
      return;
    }
    /* Not on a visible chat composer -> hide cleanly (never float over Agents / Mobile Sidebar!) */
    cDock.style.display = 'none';
  }

  function ensureComposerDock() {
    if (!document.body) return null;
    ensureHubStyle();
    var cDock = document.getElementById(COMPOSER_DOCK_ID);
    if (!cDock) {
      cDock = document.createElement('div');
      cDock.id = COMPOSER_DOCK_ID;
      cDock.style.display = 'none';
      markUI(cDock);
      document.body.appendChild(cDock);
    }
    mountComposerDockPosition(cDock);
    return cDock;
  }

  function insertOrderedButtonInto(container, id, opts, beforeNode, mapObj) {
    if (!container) return null;
    var existing = document.getElementById(id);
    if (existing) existing.remove();

    var btn = document.createElement('button');
    btn.id = id;
    btn.type = 'button';
    btn.className = 'tm-hub-pill-btn' + (opts.variant ? (' ' + opts.variant) : '');
    if (opts.html) btn.innerHTML = opts.html;
    else btn.textContent = opts.label || '';
    if (opts.title) btn.title = opts.title;
    btn.dataset.order = String(opts.order || 50);
    if (opts.onClick) {
      btn.addEventListener('click', function (e) {
        e.stopPropagation();
        opts.onClick(e, btn);
      });
    }
    if (opts.onMouseDown) {
      btn.addEventListener('mousedown', opts.onMouseDown);
    }
    if (opts.onTouchStart) {
      btn.addEventListener('touchstart', opts.onTouchStart);
    }
    markUI(btn);
    mapObj[id] = btn;

    var inserted = false;
    var children = Array.from(container.children);
    for (var i = 0; i < children.length; i++) {
      var c = children[i];
      if (beforeNode && c === beforeNode) break;
      if (parseInt(c.dataset.order || '50', 10) > parseInt(btn.dataset.order, 10)) {
        container.insertBefore(btn, c);
        inserted = true;
        break;
      }
    }
    if (!inserted) {
      container.insertBefore(btn, beforeNode || null);
    }
    return btn;
  }

  function registerDockButton(id, opts) {
    var dock = ensureDock();
    var hubBtn = document.getElementById('tm-hub-toggle-btn');
    return insertOrderedButtonInto(dock, id, opts, hubBtn, dockButtons);
  }

  function removeDockButton(id) {
    var el = document.getElementById(id);
    if (el && el.parentNode) el.parentNode.removeChild(el);
    delete dockButtons[id];
  }

  function registerComposerButton(id, opts) {
    var cDock = ensureComposerDock();
    return insertOrderedButtonInto(cDock, id, opts, null, composerButtons);
  }

  function removeComposerButton(id) {
    var el = document.getElementById(id);
    if (el && el.parentNode) el.parentNode.removeChild(el);
    delete composerButtons[id];
  }

  /* Lazy-load trigger for Live Split Columns on the bottom composer bar (next to ◫ Side Dock).
     Automatically HIDDEN on narrow folded screens (<640px) OR when Turn #1 only has 1 page (1/1). */
  function syncLazySplitButton() {
    var btnId = 'tm-hub-split-composer-btn';
    var turn1Pager = (!IS_SPLIT_CHILD && isEnabled('pageCompare') && window.innerWidth >= 640)
      ? findNativePagerForTurn(1)
      : null;
    if (!turn1Pager || turn1Pager.totalPages <= 1) {
      removeComposerButton(btnId);
      return;
    }
    if (document.getElementById(btnId)) return;
    registerComposerButton(btnId, {
      html: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2"/><line x1="12" y1="3" x2="12" y2="21"/></svg>',
      title: 'Live Split Columns for Main Prompt (Turn #1 • ' + turn1Pager.totalPages + ' pages)',
      variant: 'icon-only',
      order: 75,
      onClick: function () {
        if (window.TMPageCompare && typeof window.TMPageCompare.open === 'function') {
          window.TMPageCompare.open(1);
          return;
        }
        showToast('⏳ Loading Live Split Columns...', 1800);
        loadBundle('pageCompare').then(function () {
          if (window.TMPageCompare && typeof window.TMPageCompare.open === 'function') {
            window.TMPageCompare.open(1);
          }
        }).catch(function (err) {
          showToast('Could not load Split Columns: ' + err.message, 3500);
        });
      }
    });
  }

  /* Lazy-load trigger for Word (.docx) Exporter (88 KB only downloads when clicked!) */
  function syncLazyDocxButton() {
    var btnId = 'tm-hub-lazy-docx-btn';
    if (!isEnabled('docxExporter') || isMobileDevice()) {
      removeDockButton(btnId);
      return;
    }
    if (document.getElementById(btnId)) return;
    registerDockButton(btnId, {
      label: '📄 .docx',
      title: 'Word (.docx) Export Manager (loads on demand)',
      variant: 'sky',
      order: 80,
      onClick: function (_e, btn) {
        if (window.TMDocxExporter && typeof window.TMDocxExporter.open === 'function') {
          window.TMDocxExporter.open();
          return;
        }
        var prev = btn.textContent;
        btn.disabled = true;
        btn.textContent = '⏳ .docx...';
        loadBundle('docxExporter').then(function () {
          btn.disabled = false;
          btn.textContent = prev;
          if (window.TMDocxExporter && typeof window.TMDocxExporter.open === 'function') {
            window.TMDocxExporter.open();
          }
        }).catch(function (err) {
          btn.disabled = false;
          btn.textContent = prev;
          showToast('Could not load Word Exporter: ' + err.message, 4000);
        });
      }
    });
  }

  /* --- Hub Panel UI --- */
  function ensureHubPanel() {
    if (!document.body) return null;
    var panel = document.getElementById(PANEL_ID);
    if (!panel) {
      panel = document.createElement('div');
      panel.id = PANEL_ID;
      markUI(panel);
      document.body.appendChild(panel);
      document.addEventListener('click', function (e) {
        var hubBtn = document.getElementById('tm-hub-toggle-btn');
        if (!panel.classList.contains('open')) return;
        if (!panel.contains(e.target) && (!hubBtn || !hubBtn.contains(e.target))) {
          panel.classList.remove('open');
          if (hubBtn) hubBtn.classList.remove('active');
        }
      });
    }
    return panel;
  }

  function renderHubPanel() {
    var panel = ensureHubPanel();
    if (!panel) return;
    panel.innerHTML = '';

    var head = document.createElement('div');
    head.className = 'tm-hub-head';
    var titleWrap = document.createElement('div');
    titleWrap.innerHTML =
      '<strong style="font-size:13px;">🧩 Story Suite Hub</strong> ' +
      '<span style="font-size:10.5px;color:#7dd3fc;">v' + VERSION + ' • ' + (DEVICE_KEY === 'mobile' ? '📱 Mobile' : '🖥️ Desktop') + '</span>';
    var headRight = document.createElement('div');
    headRight.style.cssText = 'display:inline-flex;align-items:center;gap:5px;';

    var hardRefreshBtn = document.createElement('button');
    hardRefreshBtn.type = 'button';
    hardRefreshBtn.className = 'tm-hub-preset-btn';
    hardRefreshBtn.style.cssText = 'border-color:rgba(56,189,248,0.45);color:#7dd3fc;';
    hardRefreshBtn.title = 'Clear extension cache, pull latest updates from GitHub Pages, and reload into this chat';
    hardRefreshBtn.textContent = '🔄 Hard Refresh';
    hardRefreshBtn.onclick = function () { hardRefreshSuite(); };

    var labQuickBtn = document.createElement('button');
    labQuickBtn.type = 'button';
    labQuickBtn.className = 'tm-hub-preset-btn';
    labQuickBtn.style.cssText = 'border-color:rgba(167,139,250,0.5);color:#ddd6fe;';
    labQuickBtn.title = 'Open the Guidelines Training Lab (3-Tier Rulebook, Thread Miner & AI Distillation)';
    labQuickBtn.textContent = '🧪 Lab';
    labQuickBtn.onclick = function () {
      panel.classList.remove('open');
      var hb = document.getElementById('tm-hub-toggle-btn');
      if (hb) hb.classList.remove('active');
      if (window.TMCore && typeof window.TMCore.openTrainingLab === 'function') {
        window.TMCore.openTrainingLab('rulebook');
      }
    };

    var closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'tm-hub-preset-btn';
    closeBtn.textContent = '✕';
    closeBtn.onclick = function () {
      panel.classList.remove('open');
      var hb = document.getElementById('tm-hub-toggle-btn');
      if (hb) hb.classList.remove('active');
    };
    headRight.appendChild(labQuickBtn);
    headRight.appendChild(hardRefreshBtn);
    headRight.appendChild(closeBtn);
    head.appendChild(titleWrap);
    head.appendChild(headRight);
    panel.appendChild(head);

    var body = document.createElement('div');
    body.className = 'tm-hub-body';

    if (needsReload) {
      var reloadBar = document.createElement('div');
      reloadBar.className = 'tm-hub-reload-bar';
      var rTxt = document.createElement('span');
      rTxt.textContent = 'Refresh page to fully unload switched-off modules.';
      var rBtn = document.createElement('button');
      rBtn.type = 'button';
      rBtn.className = 'tm-hub-preset-btn';
      rBtn.textContent = '↻ Reload Now';
      rBtn.onclick = function () { window.location.reload(); };
      reloadBar.appendChild(rTxt);
      reloadBar.appendChild(rBtn);
      body.appendChild(reloadBar);
    }

    /* Glanceable Mobile + Desktop API Usage & Burn Strip (Rolling 24h | Rolling 7d | OpenRouter Remaining) */
    if (isEnabled('usageMonitor')) {
      var uStats = (window.TMUsageMonitor && typeof window.TMUsageMonitor.getGlanceStats === 'function')
        ? window.TMUsageMonitor.getGlanceStats()
        : null;
      var uCard = document.createElement('div');
      uCard.style.cssText = 'display:flex;flex-direction:column;gap:6px;padding:8px 9px;border-radius:8px;background:rgba(16,185,129,0.08);border:1px solid ' +
        (uStats && uStats.severity === 'red' ? 'rgba(248,113,113,0.55)' : (uStats && uStats.severity === 'amber' ? 'rgba(251,191,36,0.5)' : 'rgba(52,211,153,0.32)')) + ';';
      var uGrid = document.createElement('div');
      uGrid.style.cssText = 'display:grid;grid-template-columns:repeat(' + (uStats && uStats.orRemaining ? '3' : '2') + ', minmax(0,1fr));gap:6px;text-align:center;';
      uGrid.innerHTML =
        '<div><div style="font-size:9.5px;color:#a1a1aa;text-transform:uppercase;">Rolling 24h</div><strong style="font-size:12.5px;color:#f4f4f5;">' + (uStats ? uStats.rolling24h : '—') + '</strong></div>' +
        '<div><div style="font-size:9.5px;color:#a1a1aa;text-transform:uppercase;">Rolling 7d</div><strong style="font-size:12.5px;color:#f4f4f5;">' + (uStats ? uStats.rolling7d : '—') + '</strong></div>' +
        (uStats && uStats.orRemaining ? ('<div><div style="font-size:9.5px;color:#c8ff00;text-transform:uppercase;">OR Left</div><strong style="font-size:12.5px;color:#6ee7b7;">' + uStats.orRemaining + '</strong></div>') : '');
      var uOpenBtn = document.createElement('button');
      uOpenBtn.type = 'button';
      uOpenBtn.className = 'tm-hub-preset-btn';
      uOpenBtn.style.cssText = 'width:100%;text-align:center;padding:5px;border-color:rgba(52,211,153,0.45);color:#a7f3d0;';
      uOpenBtn.textContent = '💰 Open Usage, Costs & Cache Dashboard';
      uOpenBtn.onclick = function () {
        panel.classList.remove('open');
        var hb = document.getElementById('tm-hub-toggle-btn');
        if (hb) hb.classList.remove('active');
        if (window.TMUsageMonitor && typeof window.TMUsageMonitor.open === 'function') {
          window.TMUsageMonitor.open();
        } else {
          loadBundle('usageMonitor').then(function () {
            if (window.TMUsageMonitor && typeof window.TMUsageMonitor.open === 'function') {
              window.TMUsageMonitor.open();
            }
          }).catch(function () {});
        }
      };
      uCard.appendChild(uGrid);
      uCard.appendChild(uOpenBtn);
      body.appendChild(uCard);
    }

    /* Presets */
    var presetSec = document.createElement('div');
    var pTitle = document.createElement('div');
    pTitle.className = 'tm-hub-section-title';
    pTitle.textContent = '1-Click Workflow Modes';
    presetSec.appendChild(pTitle);

    var pWrap = document.createElement('div');
    pWrap.className = 'tm-hub-presets';
    Object.keys(PRESETS).forEach(function (k) {
      var pr = PRESETS[k];
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'tm-hub-preset-btn';
      b.textContent = pr.label;
      b.title = pr.desc;
      b.onclick = function () { applyPreset(k); };
      pWrap.appendChild(b);
    });
    presetSec.appendChild(pWrap);
    body.appendChild(presetSec);

    /* Auto-Fold Completed Patches Switch (folds finished inline patches once a new prompt is started below them) */
    var readRow = document.createElement('div');
    readRow.className = 'tm-hub-row';
    readRow.style.borderColor = 'rgba(251,191,36,0.3)';
    var readInfo = document.createElement('div');
    readInfo.className = 'tm-hub-row-info';
    readInfo.innerHTML =
      '<div class="tm-hub-row-title"><span>🩹 Auto-Fold Completed Patches</span></div>' +
      '<div class="tm-hub-row-desc">Auto-folds finished inline patches once a new prompt starts below them (keeps active patches open)</div>';
    var readSw = document.createElement('label');
    readSw.className = 'tm-hub-switch';
    var readCb = document.createElement('input');
    readCb.type = 'checkbox';
    readCb.checked = (window.TMTurnFolder && typeof window.TMTurnFolder.isAutoFoldPatches === 'function')
      ? window.TMTurnFolder.isAutoFoldPatches()
      : (localStorage.getItem('tm_turn_read_mode_v2') === '1');
    readCb.onchange = function () {
      if (readCb.checked && !isEnabled('turnFolder')) {
        setFeatureEnabled('turnFolder', true);
      }
      localStorage.setItem('tm_turn_read_mode_v2', readCb.checked ? '1' : '0');
      if (window.TMTurnFolder && typeof window.TMTurnFolder.setAutoFoldPatches === 'function') {
        window.TMTurnFolder.setAutoFoldPatches(readCb.checked);
      }
      renderHubPanel();
    };
    var readSl = document.createElement('span');
    readSl.className = 'tm-hub-slider';
    readSw.appendChild(readCb);
    readSw.appendChild(readSl);
    readRow.appendChild(readInfo);
    readRow.appendChild(readSw);
    body.appendChild(readRow);

    /* Quick Open Linter shortcut (handy on narrow folded phones where the bottom Linter button is hidden) */
    if (isEnabled('styleLinter') && window.TMStyleEngine && typeof window.TMStyleEngine.openDrawer === 'function') {
      var openLinterBtn = document.createElement('button');
      openLinterBtn.type = 'button';
      openLinterBtn.className = 'tm-hub-preset-btn';
      openLinterBtn.style.cssText = 'width:100%;text-align:center;padding:6px;border-color:rgba(56,189,248,0.35);color:#e0f2fe;';
      openLinterBtn.textContent = '🧹 Open Style Linter & Guidelines Drawer';
      openLinterBtn.onclick = function () {
        panel.classList.remove('open');
        var hb = document.getElementById('tm-hub-toggle-btn');
        if (hb) hb.classList.remove('active');
        window.TMStyleEngine.openDrawer();
      };
      body.appendChild(openLinterBtn);
    }

    /* 1-Click All-Threads Model Backfill (scans TypingMind IDB with dry-run preview before unlocking old Agents) */
    if (isEnabled('modelLedger')) {
      var backfillBtn = document.createElement('button');
      backfillBtn.type = 'button';
      backfillBtn.className = 'tm-hub-preset-btn';
      backfillBtn.style.cssText = 'width:100%;text-align:center;padding:6px;border-color:rgba(129,140,248,0.45);color:#c7d2fe;';
      backfillBtn.textContent = '🔍 Backfill Models (All Threads)';
      backfillBtn.title = 'Scan all saved chats for exact per-message models & locked Agents (shows preview before saving)';
      backfillBtn.onclick = function () {
        panel.classList.remove('open');
        var hb = document.getElementById('tm-hub-toggle-btn');
        if (hb) hb.classList.remove('active');
        if (window.TMPageModelLedger && typeof window.TMPageModelLedger.openBackfillModal === 'function') {
          window.TMPageModelLedger.openBackfillModal();
        } else {
          loadBundle('modelLedger').then(function () {
            if (window.TMPageModelLedger && typeof window.TMPageModelLedger.openBackfillModal === 'function') {
              window.TMPageModelLedger.openBackfillModal();
            }
          }).catch(function () {});
        }
      };
      body.appendChild(backfillBtn);
    }

    /* 1-Click Agent Auditor & Auto-Backup (scans folders/chats for agent usage + exports backup to file or Local Lab) */
    if (isEnabled('agentAuditor')) {
      var auditBtn = document.createElement('button');
      auditBtn.type = 'button';
      auditBtn.className = 'tm-hub-preset-btn';
      auditBtn.style.cssText = 'width:100%;text-align:center;padding:6px;border-color:rgba(16,185,129,0.45);color:#a7f3d0;';
      auditBtn.textContent = '🤖 Agent Audit & 1-Click Backup';
      auditBtn.title = 'Check which agents are assigned to folders/chats, when last used, and back them up in 1 click';
      auditBtn.onclick = function () {
        panel.classList.remove('open');
        var hb = document.getElementById('tm-hub-toggle-btn');
        if (hb) hb.classList.remove('active');
        if (window.TMAgentAuditor && typeof window.TMAgentAuditor.open === 'function') {
          window.TMAgentAuditor.open();
        } else {
          loadBundle('agentAuditor').then(function () {
            if (window.TMAgentAuditor && typeof window.TMAgentAuditor.open === 'function') {
              window.TMAgentAuditor.open();
            }
          }).catch(function (err) {
            showToast('Could not load Agent Auditor: ' + (err && err.message ? err.message : 'error'), 4000);
          });
        }
      };
      body.appendChild(auditBtn);
    }

    /* Individual Module Switches */
    var modSec = document.createElement('div');
    var mTitle = document.createElement('div');
    mTitle.className = 'tm-hub-section-title';
    mTitle.textContent = 'Modules (' + (DEVICE_KEY === 'mobile' ? 'Mobile Profile' : 'Desktop Profile') + ')';
    modSec.appendChild(mTitle);

    var listWrap = document.createElement('div');
    listWrap.style.cssText = 'display:flex;flex-direction:column;gap:5px;';

    MODULE_META.forEach(function (m) {
      var row = document.createElement('div');
      row.className = 'tm-hub-row';

      var info = document.createElement('div');
      info.className = 'tm-hub-row-info';

      var tLine = document.createElement('div');
      tLine.className = 'tm-hub-row-title';
      var nameSpan = document.createElement('span');
      nameSpan.textContent = m.label;
      tLine.appendChild(nameSpan);

      var st = bundleLoadState[m.bundle];
      if (st && st.status === 'loaded') {
        var tag = document.createElement('span');
        tag.className = 'tm-hub-tag loaded';
        tag.textContent = 'Loaded (' + st.ms + 'ms)';
        tLine.appendChild(tag);
      } else if (st && st.status === 'error') {
        var errTag = document.createElement('span');
        errTag.className = 'tm-hub-tag err';
        errTag.textContent = 'Load Error';
        errTag.title = st.error;
        tLine.appendChild(errTag);
      } else if (m.lazy && isEnabled(m.id)) {
        var lazyTag = document.createElement('span');
        lazyTag.className = 'tm-hub-tag';
        lazyTag.textContent = 'On-Demand';
        tLine.appendChild(lazyTag);
      }

      var desc = document.createElement('div');
      desc.className = 'tm-hub-row-desc';
      desc.textContent = m.desc;

      info.appendChild(tLine);
      info.appendChild(desc);

      var sw = document.createElement('label');
      sw.className = 'tm-hub-switch';
      var cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = isEnabled(m.id);
      cb.onchange = function () { setFeatureEnabled(m.id, cb.checked); };
      var sl = document.createElement('span');
      sl.className = 'tm-hub-slider';
      sw.appendChild(cb);
      sw.appendChild(sl);

      row.appendChild(info);
      row.appendChild(sw);
      listWrap.appendChild(row);
    });
    modSec.appendChild(listWrap);
    body.appendChild(modSec);

    /* Channel & Hosting Settings (Collapsible) */
    var details = document.createElement('details');
    details.className = 'tm-hub-adv';
    var sum = document.createElement('summary');
    sum.style.cssText = 'cursor:pointer;color:#a1a1aa;font-weight:600;font-size:11px;';
    sum.textContent = '⚙️ Channel & Hosting Settings (' + (config.channel === 'test' ? 'Test' : 'Stable') + ')';
    details.appendChild(sum);

    var chRow = document.createElement('div');
    chRow.style.cssText = 'display:flex;align-items:center;gap:6px;margin-top:6px;';
    var stableBtn = document.createElement('button');
    stableBtn.type = 'button';
    stableBtn.className = 'tm-hub-preset-btn';
    stableBtn.textContent = (config.channel === 'stable' ? '● ' : '') + 'Stable';
    stableBtn.onclick = function () {
      config.channel = 'stable';
      saveConfig();
      needsReload = true;
      renderHubPanel();
    };
    var testBtn = document.createElement('button');
    testBtn.type = 'button';
    testBtn.className = 'tm-hub-preset-btn';
    testBtn.textContent = (config.channel === 'test' ? '● ' : '') + 'Test / Beta';
    testBtn.onclick = function () {
      config.channel = 'test';
      saveConfig();
      needsReload = true;
      renderHubPanel();
    };
    chRow.appendChild(stableBtn);
    chRow.appendChild(testBtn);
    details.appendChild(chRow);

    var baseInfo = document.createElement('div');
    baseInfo.style.cssText = 'font-size:10px;color:#71717a;word-break:break-all;';
    baseInfo.textContent = 'Active folder: ' + (resolveBaseUrl() || '(relative / local)');
    details.appendChild(baseInfo);

    var testUrlInput = document.createElement('input');
    testUrlInput.type = 'text';
    testUrlInput.className = 'tm-hub-input';
    testUrlInput.placeholder = 'Optional Test Channel Base URL (blank = auto @test branch)';
    testUrlInput.value = config.testBaseUrl || '';
    testUrlInput.onchange = function () {
      config.testBaseUrl = testUrlInput.value.trim();
      saveConfig();
      if (config.channel === 'test') needsReload = true;
      renderHubPanel();
    };
    details.appendChild(testUrlInput);

    /* Experimental Single-Page Delete Toggle (Opt-In for Cloud Sync safety) */
    var expRow = document.createElement('div');
    expRow.className = 'tm-hub-row';
    expRow.style.cssText = 'margin-top:6px;border-color:rgba(248,113,113,0.3);';
    var expInfo = document.createElement('div');
    expInfo.className = 'tm-hub-row-info';
    expInfo.innerHTML =
      '<div class="tm-hub-row-title"><span>🧪 Experimental: Single-Page Delete (🗑️)</span></div>' +
      '<div class="tm-hub-row-desc">Adds a guarded 🗑️ button next to multi-page turns. Test on a throwaway chat first with Cloud Sync.</div>';
    var expSw = document.createElement('label');
    expSw.className = 'tm-hub-switch';
    var expCb = document.createElement('input');
    expCb.type = 'checkbox';
    expCb.checked = !!config.experimentalDeletePage;
    expCb.onchange = function () {
      config.experimentalDeletePage = expCb.checked;
      saveConfig();
      if (window.TMPageModelLedger && typeof window.TMPageModelLedger.refresh === 'function') {
        window.TMPageModelLedger.refresh();
      }
      renderHubPanel();
    };
    var expSl = document.createElement('span');
    expSl.className = 'tm-hub-slider';
    expSw.appendChild(expCb);
    expSw.appendChild(expSl);
    expRow.appendChild(expInfo);
    expRow.appendChild(expSw);
    details.appendChild(expRow);

    var inspectBtn = document.createElement('button');
    inspectBtn.type = 'button';
    inspectBtn.className = 'tm-hub-preset-btn';
    inspectBtn.style.cssText = 'width:100%;margin-top:4px;border-color:rgba(56,189,248,0.45);color:#7dd3fc;';
    inspectBtn.title = 'Read-only diagnostic: copies TypingMind internal field names & layout pixel offsets (zero story text included)';
    inspectBtn.textContent = '🔍 Inspect Storage & Layout (Read-Only)';
    inspectBtn.onclick = function () {
      panel.classList.remove('open');
      var hb = document.getElementById('tm-hub-toggle-btn');
      if (hb) hb.classList.remove('active');
      if (window.TMCore && typeof window.TMCore.inspectStorageAndLayout === 'function') {
        window.TMCore.inspectStorageAndLayout();
      }
    };
    details.appendChild(inspectBtn);

    if (localStorage.getItem('tm_pc_last_delete_backup_v1')) {
      var undoDelBtn = document.createElement('button');
      undoDelBtn.type = 'button';
      undoDelBtn.className = 'tm-hub-preset-btn';
      undoDelBtn.style.cssText = 'width:100%;margin-top:4px;border-color:rgba(251,191,36,0.45);color:#fde68a;';
      undoDelBtn.textContent = '↩️ Undo Last Page Delete (Restore Backup)';
      undoDelBtn.onclick = function () {
        loadBundle('pageCompare').then(function () {
          if (window.TMPageCompare && typeof window.TMPageCompare.restoreLastDeleteBackup === 'function') {
            window.TMPageCompare.restoreLastDeleteBackup();
          }
        }).catch(function () {});
      };
      details.appendChild(undoDelBtn);
    }

    body.appendChild(details);
    panel.appendChild(body);
  }

  function renderHubPanelIfOpen() {
    var panel = document.getElementById(PANEL_ID);
    if (panel && panel.classList.contains('open')) {
      renderHubPanel();
    }
  }

  function toggleHubPanel() {
    var panel = ensureHubPanel();
    if (!panel) return;
    var opening = !panel.classList.contains('open');
    if (opening) renderHubPanel();
    panel.classList.toggle('open', opening);
    var hb = document.getElementById('tm-hub-toggle-btn');
    if (hb) hb.classList.toggle('active', opening);
  }

  /* --- Native TypingMind Pager Finder, Locker, Swipe FX & Stepper --- */
  var nativePagersLocked = false;

  function findAllNativePagerButtonPairs() {
    var pairs = [];
    var root = getChatRoot();
    if (!root) return pairs;
    var nodes = root.querySelectorAll('span, div, p');
    for (var i = 0; i < nodes.length; i++) {
      var n = nodes[i];
      if (isInsideTMUI(n) || n.children.length > 2) continue;
      var txt = (n.textContent || '').trim();
      var m = txt.match(/^\s*(\d+)\s*\/\s*(\d+)\s*$/);
      if (m && parseInt(m[2], 10) > 1) {
        var parent = n.parentElement;
        for (var up = 0; up < 3 && parent; up++) {
          var btns = Array.from(parent.querySelectorAll('button')).filter(function (b) { return !isInsideTMUI(b); });
          if (btns.length >= 2) {
            pairs.push({ prevBtn: btns[0], nextBtn: btns[btns.length - 1] });
            break;
          }
          parent = parent.parentElement;
        }
      }
    }
    return pairs;
  }

  function ensureSplitFxStyle() {
    if (!document.head || document.getElementById('tm-split-fx-style')) return;
    var s = document.createElement('style');
    s.id = 'tm-split-fx-style';
    s.textContent = [
      '.tm-split-pager-locked { pointer-events: none !important; opacity: 0.25 !important; cursor: default !important; }',
      '@keyframes tmSplitSlideFromRight { 0% { transform: translateX(26px); opacity: 0.68; } 100% { transform: translateX(0); opacity: 1; } }',
      '@keyframes tmSplitSlideFromLeft { 0% { transform: translateX(-26px); opacity: 0.68; } 100% { transform: translateX(0); opacity: 1; } }',
      '.tm-split-fx-next { animation: tmSplitSlideFromRight 0.24s cubic-bezier(0.22, 1, 0.36, 1); }',
      '.tm-split-fx-prev { animation: tmSplitSlideFromLeft 0.24s cubic-bezier(0.22, 1, 0.36, 1); }',
      'mark.tm-split-diff-add { background: rgba(52, 211, 153, 0.24) !important; color: inherit !important; border-bottom: 1.5px solid rgba(52, 211, 153, 0.72); border-radius: 3px; padding: 0 1px; }',
      'mark.tm-split-diff-rem { background: rgba(251, 191, 36, 0.22) !important; color: inherit !important; border-bottom: 1.5px solid rgba(251, 191, 36, 0.72); border-radius: 3px; padding: 0 1px; }'
    ].join('\n');
    markUI(s);
    document.head.appendChild(s);
  }

  function setNativePagersLocked(locked) {
    nativePagersLocked = !!locked;
    ensureSplitFxStyle();
    document.querySelectorAll('.tm-split-pager-locked').forEach(function (b) {
      if (!nativePagersLocked) b.classList.remove('tm-split-pager-locked');
    });
    if (nativePagersLocked) {
      findAllNativePagerButtonPairs().forEach(function (pair) {
        pair.prevBtn.classList.add('tm-split-pager-locked');
        pair.nextBtn.classList.add('tm-split-pager-locked');
      });
    }
  }

  function triggerSplitSwipeFx(dir) {
    ensureSplitFxStyle();
    var target =
      document.querySelector('.dynamic-chat-content-container') ||
      document.querySelector('[data-element-id="chat-space-middle-part"]') ||
      document.querySelector('[data-element-id="chat-messages-container"]') ||
      getChatRoot();
    if (!target) return;
    target.classList.remove('tm-split-fx-next', 'tm-split-fx-prev');
    void target.offsetWidth;
    target.classList.add(dir > 0 ? 'tm-split-fx-next' : 'tm-split-fx-prev');
  }

  function ownMessageScope(el) {
    if (!el) return null;
    var msgWrap = el.closest('[class*="message-index-"]');
    if (msgWrap) return msgWrap;
    var rb = el.closest('[data-element-id="response-block"]');
    if (rb) return rb;
    return el;
  }

  function getPairedUserBlockForAi(aiBlock) {
    if (!aiBlock) return null;
    var uBlocks = getUserBlocks();
    var aBlocks = getAssistantBlocks();
    var aiIdx = aBlocks.indexOf(aiBlock);
    var prevAi = aiIdx > 0 ? aBlocks[aiIdx - 1] : null;
    var paired = null;
    for (var i = 0; i < uBlocks.length; i++) {
      var u = uBlocks[i];
      var isBeforeAi = !!(u.compareDocumentPosition(aiBlock) & Node.DOCUMENT_POSITION_FOLLOWING);
      if (!isBeforeAi) continue;
      if (prevAi) {
        var isAfterPrevAi = !!(prevAi.compareDocumentPosition(u) & Node.DOCUMENT_POSITION_FOLLOWING);
        if (!isAfterPrevAi) continue;
      }
      paired = u;
    }
    return paired;
  }

  function findNativePagerForTurn(turnIdx) {
    var aiBlocks = getAssistantBlocks();
    var userBlocks = getUserBlocks();
    var targetAi = aiBlocks[turnIdx - 1] || null;
    var pairedUser = targetAi ? getPairedUserBlockForAi(targetAi) : (userBlocks[turnIdx - 1] || null);

    function scanScopeForPager(rootEl) {
      if (!rootEl) return null;
      /* Never scan the entire chat container or cross into other turns */
      if (
        rootEl.classList &&
        (rootEl.classList.contains('dynamic-chat-content-container') ||
          rootEl.getAttribute('data-element-id') === 'chat-space-middle-part' ||
          rootEl.getAttribute('data-element-id') === 'chat-space-background')
      ) {
        return null;
      }
      var nodes = rootEl.querySelectorAll('span, div, p');
      for (var i = 0; i < nodes.length; i++) {
        var n = nodes[i];
        if (isInsideTMUI(n) || n.children.length > 2) continue;
        var txt = (n.textContent || '').trim();
        var m = txt.match(/^\s*(\d+)\s*\/\s*(\d+)\s*$/);
        if (m && parseInt(m[2], 10) > 1) {
          var parent = n.parentElement;
          for (var up = 0; up < 3 && parent; up++) {
            var btns = Array.from(parent.querySelectorAll('button')).filter(function (b) { return !isInsideTMUI(b); });
            if (btns.length >= 2) {
              return {
                prevBtn: btns[0],
                nextBtn: btns[btns.length - 1],
                curPage: parseInt(m[1], 10),
                totalPages: parseInt(m[2], 10)
              };
            }
            parent = parent.parentElement;
          }
        }
      }
      return null;
    }

    /* Strictly scope to THIS turn's paired prompt & reply wrapper (skips Thought/Completed blocks cleanly, never crosses into earlier turns!) */
    var searchScopes = [ownMessageScope(pairedUser), ownMessageScope(targetAi)];
    for (var s = 0; s < searchScopes.length; s++) {
      var found = scanScopeForPager(searchScopes[s]);
      if (found) return found;
    }
    return null;
  }

  var activeStepTimer = null;
  var activeStepSeqId = 0;
  function cancelActiveStepper() {
    activeStepSeqId++;
    if (activeStepTimer) {
      clearTimeout(activeStepTimer);
      activeStepTimer = null;
    }
  }
  function stepNativeTurnToPage(turnIdx, targetPageNum, onDone) {
    cancelActiveStepper();
    var mySeq = activeStepSeqId;
    var target = parseInt(targetPageNum, 10);
    if (!target || target < 1) { if (onDone) onDone(null); return; }
    var attempts = 0;

    function tick() {
      if (mySeq !== activeStepSeqId) return;
      if (++attempts > 45) {
        activeStepTimer = null;
        if (onDone) onDone(findNativePagerForTurn(turnIdx));
        return;
      }
      var ctrl = findNativePagerForTurn(turnIdx);
      if (!ctrl) {
        activeStepTimer = setTimeout(tick, 220);
        return;
      }
      var clamped = Math.min(Math.max(1, target), ctrl.totalPages);
      if (ctrl.curPage === clamped) {
        activeStepTimer = null;
        if (onDone) onDone(ctrl);
        return;
      }
      var btn = clamped > ctrl.curPage ? ctrl.nextBtn : ctrl.prevBtn;
      if (!btn || btn.disabled) {
        activeStepTimer = null;
        if (onDone) onDone(ctrl);
        return;
      }
      btn.click();
      activeStepTimer = setTimeout(tick, 140);
    }
    tick();
  }

  function scrollToTurn(turnIdx) {
    if (!turnIdx || turnIdx <= 1) {
      var sc = document.querySelector('[data-element-id="chat-space-wrapper"]') || document.scrollingElement;
      if (sc) sc.scrollTop = 0;
      window.scrollTo(0, 0);
      return;
    }
    var users = getUserBlocks();
    var ais = getAssistantBlocks();
    var target = users[turnIdx - 1] || ais[turnIdx - 1];
    if (target && typeof target.scrollIntoView === 'function') {
      target.scrollIntoView({ behavior: 'auto', block: 'start' });
    }
  }

  function stepPathSequential(steps, idx, onAllDone) {
    if (!Array.isArray(steps) || idx >= steps.length) {
      if (onAllDone) onAllDone(null);
      return;
    }
    var cur = steps[idx];
    stepNativeTurnToPage(cur.turnIdx, cur.page, function (ctrl) {
      if (idx + 1 < steps.length) {
        setTimeout(function () { stepPathSequential(steps, idx + 1, onAllDone); }, 180);
      } else {
        if (onAllDone) onAllDone(ctrl);
      }
    });
  }

  /* Child Split-Pane Boot: hide duplicate left sidebar & obey parent window page commands */
  function initSplitChildPaneBehavior() {
    if (!IS_SPLIT_CHILD) return;
    if (document.body) document.body.classList.add('tm-split-child-pane');

    if (document.head && !document.getElementById('tm-split-child-css')) {
      var cs = document.createElement('style');
      cs.id = 'tm-split-child-css';
      cs.textContent = [
        'body.tm-split-child-pane [data-element-id="nav-container"],',
        'body.tm-split-child-pane [data-element-id="nav-sidebar-container"],',
        'body.tm-split-child-pane [data-element-id="side-bar-background"],',
        'body.tm-split-child-pane [data-element-id="workspace-bar"],',
        'body.tm-split-child-pane [data-element-id="sidebar"],',
        'body.tm-split-child-pane [data-element-id="sidebar-container"] {',
        '  display: none !important;',
        '  width: 0 !important;',
        '  min-width: 0 !important;',
        '  pointer-events: none !important;',
        '}',
        'html body.tm-split-child-pane .tm-split-child-zero-left,',
        'html body.tm-split-child-pane main,',
        'html body.tm-split-child-pane [data-element-id="chat-space-background"],',
        'html body.tm-split-child-pane [data-element-id="chat-space-middle-part"] {',
        '  margin-left: 0 !important;',
        '  padding-left: 0 !important;',
        '  left: 0 !important;',
        '  width: 100% !important;',
        '  max-width: 100% !important;',
        '  box-sizing: border-box !important;',
        '}',
        'html body.tm-split-child-pane [data-element-id="response-block"] {',
        '  padding-left: 48px !important;',
        '  padding-right: 48px !important;',
        '  max-width: 100% !important;',
        '  margin-left: auto !important;',
        '  margin-right: auto !important;',
        '  box-sizing: border-box !important;',
        '}',
        '@media (max-width: 600px) {',
        '  html body.tm-split-child-pane .dynamic-chat-content-container { padding-left: 4px !important; padding-right: 4px !important; }',
        '  html body.tm-split-child-pane [data-element-id="chat-messages-container"] { padding-left: 4px !important; padding-right: 4px !important; }',
        '  html body.tm-split-child-pane [data-element-id="response-block"] { padding-left: 10px !important; padding-right: 10px !important; }',
        '  html body.tm-split-child-pane [data-element-id="response-block"]:has(> div.absolute) { padding-top: 36px !important; }',
        '  html body.tm-split-child-pane [data-element-id="response-block"] > div.absolute { left: 10px !important; top: 5px !important; transform: scale(0.82); transform-origin: top left; }',
        '}',
        IS_SPLIT_MOBILE_BOOK
          ? 'html body.tm-split-child-pane [data-element-id="chat-space-beginning-part"], html body.tm-split-child-pane [data-element-id="chat-space-end-part"], html body.tm-split-child-pane #tm-core-hub-dock { display: none !important; }'
          : ''
      ].join('\n');
      markUI(cs);
      document.head.appendChild(cs);
    }
    ensureSplitFxStyle();

    /* Zero out any parent wrapper left-padding/margin reserved for TypingMind's 50px rail or open sidebar (never touches main Column 1 sidebar setting!) */
    function stripChildLeftOffsets() {
      var mainEl = document.querySelector('main') || document.querySelector('[data-element-id="chat-space-background"]');
      if (!mainEl) return;
      var cur = mainEl;
      var steps = 0;
      while (cur && cur !== document.body && cur !== document.documentElement && steps < 8) {
        var cs = window.getComputedStyle(cur);
        if (parseFloat(cs.paddingLeft) > 0 || parseFloat(cs.marginLeft) > 0) {
          cur.classList.add('tm-split-child-zero-left');
        }
        cur = cur.parentElement;
        steps++;
      }
    }

    var mTurn = (window.location.search || '').match(/[?&]tm_split_turn=(\d+)/);
    var mPage = (window.location.search || '').match(/[?&]tm_split_page=(\d+)/);
    var mPath = (window.location.search || '').match(/[?&]tm_split_path=([^&]+)/);
    var mLinked = (window.location.search || '').match(/[?&]tm_split_linked=([01])/);
    var initTurn = mTurn ? parseInt(mTurn[1], 10) : 1;
    var initPage = mPage ? parseInt(mPage[1], 10) : 0;
    var childLinkedMode = !mLinked || mLinked[1] === '1';

    var initSteps = [];
    if (mPath && mPath[1]) {
      decodeURIComponent(mPath[1]).split(',').forEach(function (pair) {
        var parts = pair.split(':');
        var ti = parseInt(parts[0], 10);
        var pg = parseInt(parts[1], 10);
        if (ti > 0 && pg > 0) initSteps.push({ turnIdx: ti, page: pg });
      });
    }
    if (initPage > 0 && !initSteps.some(function (s) { return s.turnIdx === initTurn; })) {
      initSteps.push({ turnIdx: initTurn, page: initPage });
    }

    stripChildLeftOffsets();
    setTimeout(stripChildLeftOffsets, 300);
    setTimeout(stripChildLeftOffsets, 1000);

    if (initSteps.length > 0) {
      setTimeout(function () {
        if (!childLinkedMode) return;
        stepPathSequential(initSteps, 0, function (ctrl) {
          /* Always check LIVE childLinkedMode so switching to Independent never gets re-locked! */
          setNativePagersLocked(!!childLinkedMode);
          if (initTurn > 1) scrollToTurn(initTurn);
          try {
            window.parent.postMessage({
              type: 'TM_SPLIT_PAGE_ACK',
              paneNum: SPLIT_PANE_NUM,
              curPage: ctrl ? ctrl.curPage : initPage,
              totalPages: ctrl ? ctrl.totalPages : 1
            }, window.location.origin);
          } catch (e) {}
        });
      }, 650);
    }

    onDomChange('tm-split-child-lock', function () {
      stripChildLeftOffsets();
      if (nativePagersLocked) setNativePagersLocked(true);
    }, { debounce: 250, pauseDuringStream: true });

    window.addEventListener('message', function (e) {
      if (e.origin !== window.location.origin || !e.data || typeof e.data !== 'object') return;
      if (e.data.type === 'TM_SPLIT_SET_LINKED') {
        childLinkedMode = !!e.data.linked;
        if (!childLinkedMode) cancelActiveStepper();
        setNativePagersLocked(childLinkedMode);
      } else if (e.data.type === 'TM_SPLIT_SWIPE_FX') {
        triggerSplitSwipeFx(e.data.dir || 1);
      } else if (e.data.type === 'TM_SPLIT_SCROLL_TO_TURN') {
        scrollToTurn(e.data.turnIdx || 1);
      } else if (e.data.type === 'TM_SPLIT_GOTO_PAGE') {
        if (e.data.linked !== undefined) childLinkedMode = !!e.data.linked;
        if (e.data.dir) triggerSplitSwipeFx(e.data.dir);
        stepNativeTurnToPage(e.data.turnIdx || 1, e.data.targetPage, function (ctrl) {
          setNativePagersLocked(!!childLinkedMode);
          try {
            window.parent.postMessage({
              type: 'TM_SPLIT_PAGE_ACK',
              paneNum: SPLIT_PANE_NUM,
              curPage: ctrl ? ctrl.curPage : e.data.targetPage,
              totalPages: ctrl ? ctrl.totalPages : 1
            }, window.location.origin);
          } catch (err) {}
        });
      }
    });
  }

  /* --- Public TMCore API --- */
  window.TMCore = {
    _version: VERSION,
    isSplitChild: IS_SPLIT_CHILD,
    isSplitBookMode: IS_SPLIT_BOOK_MODE,
    isSplitMobileBook: IS_SPLIT_MOBILE_BOOK,
    splitPaneNum: SPLIT_PANE_NUM,
    ownMessageScope: ownMessageScope,
    getPairedUserBlockForAi: getPairedUserBlockForAi,
    findNativePagerForTurn: findNativePagerForTurn,
    stepNativeTurnToPage: stepNativeTurnToPage,
    cancelActiveStepper: cancelActiveStepper,
    setNativePagersLocked: setNativePagersLocked,
    triggerSplitSwipeFx: triggerSplitSwipeFx,
    ensureSplitFxStyle: ensureSplitFxStyle,
    scrollToTurn: scrollToTurn,
    isMobile: isMobileDevice,
    deviceKey: DEVICE_KEY,
    isEnabled: isEnabled,
    setFeatureEnabled: setFeatureEnabled,
    onFeatureToggle: onFeatureToggle,
    applyPreset: applyPreset,
    loadBundle: loadBundle,
    markUI: markUI,
    isInsideTMUI: isInsideTMUI,
    stripExtensionNodes: stripExtensionNodes,
    getCleanText: getCleanText,
    getChatKey: getChatKey,
    getLegacyThreadKey: getLegacyThreadKey,
    isPatchPromptText: isPatchPromptText,
    buildQuickEditPrompt: buildQuickEditPrompt,
    insertIntoComposer: insertIntoComposer,
    getChatRoot: getChatRoot,
    getAssistantBlocks: getAssistantBlocks,
    getUserBlocks: getUserBlocks,
    isAIStreaming: isAIStreaming,
    onDomChange: onDomChange,
    offDomChange: offDomChange,
    onChatChange: onChatChange,
    offChatChange: offChatChange,
    registerRightPane: registerRightPane,
    claimRightPane: claimRightPane,
    releaseRightPane: releaseRightPane,
    registerDockButton: registerDockButton,
    removeDockButton: removeDockButton,
    registerComposerButton: registerComposerButton,
    removeComposerButton: removeComposerButton,
    ensureComposerDock: ensureComposerDock,
    isChatPageVisible: isChatPageVisible,
    hardRefresh: hardRefreshSuite,
    showToast: showToast,
    toggleHub: toggleHubPanel,
    /* Helper for Style Linter to lazy-load Style Studio when drawer opens */
    ensureStyleStudioLoaded: function () {
      if (!isEnabled('styleStudio')) return Promise.resolve(null);
      return loadBundle('styleStudio');
    },
    openTrainingLab: function (initialTab) {
      if (window.TMTrainingLab && typeof window.TMTrainingLab.open === 'function') {
        window.TMTrainingLab.open(initialTab || 'rulebook');
        return;
      }
      showToast('⏳ Opening Guidelines Training Lab...', 1800);
      var chain = window.TMStyleEngine ? Promise.resolve() : loadBundle('styleLinter');
      chain.then(function () { return loadBundle('styleStudio'); }).then(function () {
        if (window.TMTrainingLab && typeof window.TMTrainingLab.open === 'function') {
          window.TMTrainingLab.open(initialTab || 'rulebook');
        } else {
          showToast('Could not initialize Training Lab.', 3000);
        }
      }).catch(function (err) {
        showToast('Could not load Training Lab: ' + err.message, 3500);
      });
    },
    /* Helper to ask Model Ledger what model wrote a turn (returns '' if unavailable) */
    getModelForTurn: function (turnNumber, pageNum) {
      if (window.TMPageModelLedger && typeof window.TMPageModelLedger.getModelForTurn === 'function') {
        return window.TMPageModelLedger.getModelForTurn(turnNumber, pageNum);
      }
      return '';
    },
    /* Cloud-Sync-Safe Hidden Pages Helpers */
    isPageHidden: function (turnIdx, pageNum) {
      var map = loadJson(HIDDEN_PAGES_KEY, {});
      var ck = getChatKey();
      return !!(map[ck] && map[ck][String(turnIdx)] && map[ck][String(turnIdx)][String(pageNum)]);
    },
    togglePageHidden: function (turnIdx, pageNum) {
      var map = loadJson(HIDDEN_PAGES_KEY, {});
      var ck = getChatKey();
      if (!map[ck]) map[ck] = {};
      if (!map[ck][String(turnIdx)]) map[ck][String(turnIdx)] = {};
      var next = !map[ck][String(turnIdx)][String(pageNum)];
      if (next) map[ck][String(turnIdx)][String(pageNum)] = true;
      else delete map[ck][String(turnIdx)][String(pageNum)];
      saveJson(HIDDEN_PAGES_KEY, map);
      showToast(next ? ('🙈 Hidden Page ' + pageNum + ' from Compare & Word Export') : ('👁️ Unhid Page ' + pageNum), 2200);
      if (window.TMPageModelLedger && typeof window.TMPageModelLedger.refresh === 'function') {
        window.TMPageModelLedger.refresh();
      }
      return next;
    },
    isExperimentalDeleteEnabled: function () {
      return !!config.experimentalDeletePage;
    },
    /* Lazy-load & open 2/3-Column Page Compare */
    openPageCompare: function (turnIdx, blockEl) {
      if (window.TMPageCompare && typeof window.TMPageCompare.open === 'function') {
        window.TMPageCompare.open(turnIdx, blockEl);
        return;
      }
      showToast('⏳ Loading Page Compare...', 1800);
      loadBundle('pageCompare').then(function () {
        if (window.TMPageCompare && typeof window.TMPageCompare.open === 'function') {
          window.TMPageCompare.open(turnIdx, blockEl);
        }
      }).catch(function (err) {
        showToast('Could not load Page Compare: ' + err.message, 3500);
      });
    },
    /* Lazy-load & trigger guarded Experimental Single-Page Delete */
    deletePageWithConfirm: function (turnIdx, pageNum, blockEl) {
      if (!config.experimentalDeletePage) {
        showToast('Enable Experimental Single-Page Delete inside 🧩 Hub → Settings first.', 3000);
        return;
      }
      if (window.TMPageCompare && typeof window.TMPageCompare.confirmAndDeletePage === 'function') {
        window.TMPageCompare.confirmAndDeletePage(turnIdx, pageNum, blockEl);
        return;
      }
      loadBundle('pageCompare').then(function () {
        if (window.TMPageCompare && typeof window.TMPageCompare.confirmAndDeletePage === 'function') {
          window.TMPageCompare.confirmAndDeletePage(turnIdx, pageNum, blockEl);
        }
      }).catch(function (err) {
        showToast('Could not load Page Delete helper: ' + err.message, 3500);
      });
    },
    inspectStorageAndLayout: function () {
      if (window.TMPageCompare && typeof window.TMPageCompare.inspectStorageAndLayout === 'function') {
        window.TMPageCompare.inspectStorageAndLayout();
        return;
      }
      showToast('⏳ Loading Read-Only Inspector...', 1800);
      loadBundle('pageCompare').then(function () {
        if (window.TMPageCompare && typeof window.TMPageCompare.inspectStorageAndLayout === 'function') {
          window.TMPageCompare.inspectStorageAndLayout();
        }
      }).catch(function (err) {
        showToast('Could not load Inspector: ' + err.message, 3500);
      });
    }
  };

  /* --- Boot Enabled Non-Lazy Modules (kick off parallel script fetches immediately, mount UI on ready) --- */
  function startParallelBundleDownloads() {
    var bundlesToLoad = {};
    MODULE_META.forEach(function (m) {
      if (IS_SPLIT_CHILD && (m.id === 'sideDock' || m.id === 'docxExporter')) return;
      if (isEnabled(m.id) && !m.lazy) {
        bundlesToLoad[m.bundle] = true;
      }
    });
    Object.keys(bundlesToLoad).forEach(function (bKey) {
      loadBundle(bKey).catch(function () {});
    });
  }

  function bootEnabledModules() {
    initSplitChildPaneBehavior();
    ensureDock();
    syncLazyDocxButton();
    syncLazySplitButton();
    startParallelBundleDownloads();
  }

  /* Start downloading module scripts immediately in parallel without blocking on DOMContentLoaded */
  startParallelBundleDownloads();

  /* Keep both docks cleanly anchored (and hidden on non-chat views / open mobile sidebar) */
  function syncAllDocks() {
    ensureDock();
    syncLazySplitButton();
    if (Object.keys(composerButtons).length > 0) ensureComposerDock();
    syncLazyDocxButton();
  }

  onDomChange('tm-core-dock', syncAllDocks, { debounce: 260, pauseDuringStream: true });
  onChatChange('tm-core-dock', function () { setTimeout(syncAllDocks, 120); });
  var resizeDockTimer = null;
  window.addEventListener('resize', function () {
    if (resizeDockTimer) clearTimeout(resizeDockTimer);
    resizeDockTimer = setTimeout(syncAllDocks, 100);
  });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootEnabledModules);
  } else {
    bootEnabledModules();
  }
})();
