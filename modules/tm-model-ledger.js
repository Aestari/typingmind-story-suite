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
  var UUID_LEDGER_KEY = 'tm_pml_v7_by_uuid';
  var OR_UUID_KEY = 'tm_pml_v7_or_uuids';
  var OR_SLOT_KEY = 'tm_pml_v7_or_slots';
  var ICONS_CACHE_KEY = 'tm_pml_v8_icons';
  var MODELS_KEY = 'tm_pml_v7_models';
  var MANUAL_KEY = 'tm_pml_v7_manual';

  /* Cleanly remove old polluted v7 icon cache so zero orphaned bloat remains in localStorage */
  try { localStorage.removeItem('tm_pml_v7_icons'); } catch (e) {}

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
  var uuidLedger = loadJson(UUID_LEDGER_KEY, {});
  var orUuidMap = loadJson(OR_UUID_KEY, {});
  var orSlotMap = loadJson(OR_SLOT_KEY, {});
  var harvestedIcons = loadJson(ICONS_CACHE_KEY, {});
  var modelsList = loadJson(MODELS_KEY, []);
  var manualMap = loadJson(MANUAL_KEY, {});
  var modelTitleById = {};
  var activePickerId = '';
  var moduleEnabled = Core ? Core.isEnabled('modelLedger') : true;

  /* Track actively streaming reply slot + recent Send/Regenerate + text growth so new replies stamp immediately */
  var streamingSlotId = '';
  var streamingSlotSeenAt = 0;
  var lastSendActionAt = 0;
  var lastLatestBlockKey = '';
  var lastLatestBlockLen = 0;
  var lastBlockCountForChat = {};

  /* Ground-truth IndexedDB chat model cache (reads TypingMind's own saved msg.model per exact message UUID!) */
  var idbModelCache = {
    chatKey: '',
    fetchedAt: 0,
    inFlight: false,
    byUuid: {},
    orByUuid: {},
    assistantEntries: [],
    byTurnIndex: {},
    orByTurnIndex: {},
    hasAgent: false,
    lockedAgentModel: '',
    lockedAgentName: ''
  };

  /* --- Provider Detection, Native Icon Harvester & Clean Crisp Fallbacks --- */
  function detectModelProviderKey(label, rawModelId) {
    var hay = (String(label || '') + ' ' + String(rawModelId || '')).toLowerCase();
    if (!hay.trim() || /\bunknown\b/.test(hay)) return 'unknown';
    if (/\b(?:anthropic|claude|sonnet|opus|haiku)\b/.test(hay)) return 'anthropic';
    if (/\b(?:google|gemini|gemma|learnlm|hydrogen|neon|carbon|helium)\b/.test(hay)) return 'google';
    if (/\b(?:openai|gpt|chatgpt|o1|o3|o4)\b/.test(hay)) return 'openai';
    if (/\b(?:xai|x-ai|spacexai|grok)\b/.test(hay)) return 'xai';
    if (/\bdeepseek\b/.test(hay)) return 'deepseek';
    if (/\b(?:moonshot|kimi)\b/.test(hay)) return 'moonshot';
    if (/\b(?:z\.ai|zai|zhipu|glm)\b/.test(hay)) return 'zai';
    if (/\b(?:meta|meta-llama|llama)\b/.test(hay)) return 'meta';
    if (/\b(?:mistral|mixtral|codestral|pixtral|ministral)\b/.test(hay)) return 'mistral';
    if (/\bgroq\b/.test(hay)) return 'groq';
    if (/\b(?:qwen|qwq|alibaba)\b/.test(hay)) return 'qwen';
    if (/\b(?:bedrock|amazon|nova)\b/.test(hay)) return 'bedrock';
    if (/\bopenrouter\b/.test(hay)) return 'openrouter';
    return 'generic';
  }

  function detectIsOpenRouter(msgObj, rawModelId, label) {
    var prov = msgObj && typeof msgObj.provider === 'string' ? msgObj.provider.toLowerCase() : '';
    if (prov.indexOf('openrouter') !== -1) return true;
    var raw = String(rawModelId || (msgObj && msgObj.model) || '').trim();
    if (raw && raw.indexOf('/') !== -1) return true;
    var lbl = String(label || '').trim();
    if (/^openrouter\s*[:\-–]/i.test(lbl)) return true;
    return false;
  }

  function cleanPillDisplayText(modelLabel, providerKey) {
    var s = String(modelLabel || '').replace(/\s+/g, ' ').trim();
    if (!s) return 'Unknown';
    /* Always strip verbose "OpenRouter:" prefix since we render the compact OR icon instead */
    s = s.replace(/^openrouter\s*[:\-–]\s*/i, '').trim();
    /* When we already render the model maker's logo icon, drop redundant "Anthropic: " / "Google: " prefix if model name stands cleanly on its own */
    if (providerKey && providerKey !== 'unknown' && providerKey !== 'generic') {
      var stripped = s.replace(/^(?:anthropic|google|openai|open\s*ai|deepseek|xai|x\.ai|spacexai|meta|mistral|moonshot|z\.ai|groq|amazon\s*bedrock|qwen)\s*[:\-–]\s*/i, '').trim();
      if (stripped.length >= 4) s = stripped;
    }
    return s;
  }

  function saveHarvestedIcon(providerKey, iconData) {
    if (!providerKey || providerKey === 'unknown' || providerKey === 'generic' || !iconData) return;
    var prev = harvestedIcons[providerKey];
    if (iconData.img) {
      /* Prefer clean real <img> URLs over raw SVGs */
      if (prev && prev.img === iconData.img) return;
      harvestedIcons[providerKey] = { img: iconData.img };
      saveJson(ICONS_CACHE_KEY, harvestedIcons);
    } else if (iconData.svg && (!prev || (!prev.img && prev.svg !== iconData.svg))) {
      harvestedIcons[providerKey] = { svg: iconData.svg };
      saveJson(ICONS_CACHE_KEY, harvestedIcons);
    }
  }

  function extractIconDataFromElement(containerEl) {
    if (!containerEl) return null;
    var img = containerEl.querySelector('img');
    if (img && img.src && img.src.length > 6 && img.src.length < 32000) {
      return { img: img.src };
    }
    var svg = containerEl.querySelector('svg');
    if (svg) {
      var html = svg.outerHTML || '';
      /* Only harvest genuine brand SVGs (skip tiny UI chevrons/gear/check icons) */
      if (html.length >= 80 && html.length <= 16000 && !/lucide-chevron|lucide-settings|lucide-check/i.test(html)) {
        return { svg: html };
      }
    }
    return null;
  }

  var lastProviderHarvestAt = 0;
  var lastBottomHarvestAt = 0;

  function harvestIconsFromTypingMindDOM() {
    var now = Date.now();
    var isStreaming = !!(Core && Core.isAIStreaming && Core.isAIStreaming());
    if (isStreaming) return;

    /* 1. Harvest from Models tab / Settings provider list ONLY when NOT in an active chat thread (throttled every 8s, scoped to main) */
    var inChatView = !!document.querySelector('[data-element-id="chat-space-middle-part"]');
    if (!inChatView && (now - lastProviderHarvestAt) > 8000) {
      lastProviderHarvestAt = now;
      var providerRowRx = /^(openai|anthropic|google|openrouter|amazon bedrock|spacexai|deepseek|moonshot|z\.ai|meta|mistral|groq)\b/i;
      var rowMap = {
        openai: 'openai',
        anthropic: 'anthropic',
        google: 'google',
        openrouter: 'openrouter',
        'amazon bedrock': 'bedrock',
        spacexai: 'xai',
        deepseek: 'deepseek',
        moonshot: 'moonshot',
        'z.ai': 'zai',
        meta: 'meta',
        mistral: 'mistral',
        groq: 'groq'
      };
      var scopeRoot = document.querySelector('main') || document.body;
      var providerNodes = scopeRoot ? scopeRoot.querySelectorAll('button, [role="button"], li, div[class*="cursor-pointer"]') : [];
      for (var i = 0; i < providerNodes.length; i++) {
        var node = providerNodes[i];
        if (node.closest('[data-tm-ui="1"]') || node.children.length > 8) continue;
        var txt = (node.textContent || '').replace(/\s+/g, ' ').trim();
        if (txt.length < 4 || txt.length > 65 || txt.indexOf('enabled') === -1) continue;
        var pm = txt.match(providerRowRx);
        if (pm && pm[1]) {
          var pKey = rowMap[pm[1].toLowerCase()];
          if (pKey) {
            var ico = extractIconDataFromElement(node);
            if (ico) saveHarvestedIcon(pKey, ico);
          }
        }
      }
    }

    /* 2. Lightweight bottom model selector button harvest (throttled every 5s, only ~4-8 buttons) */
    if ((now - lastBottomHarvestAt) > 5000) {
      lastBottomHarvestAt = now;
      var inputPane = document.querySelector('[data-tm-input-pane="true"]') || document.querySelector('[data-element-id="chat-space-end-part"]');
      if (inputPane) {
        var endBtns = inputPane.querySelectorAll('button');
        for (var j = 0; j < endBtns.length; j++) {
          var eb = endBtns[j];
          if (eb.closest('[data-tm-ui="1"]')) continue;
          var eTxt = (eb.textContent || '').replace(/\s+/g, ' ').trim();
          if (!looksLikeModel(eTxt)) continue;
          var eIco = extractIconDataFromElement(eb);
          if (!eIco) continue;
          /* If bottom button shows "Provider: Model" (OpenRouter format), its icon is OpenRouter's icon! */
          if (/^[A-Za-z0-9._-]+:\s+/.test(eTxt)) {
            saveHarvestedIcon('openrouter', eIco);
          } else {
            var directKey = detectModelProviderKey(eTxt, '');
            if (directKey !== 'unknown' && directKey !== 'generic') {
              saveHarvestedIcon(directKey, eIco);
            }
          }
        }
      }
    }
  }

  /* Crisp built-in fallback SVGs (used ONLY until TypingMind's native icon for that provider is harvested!) */
  var FALLBACK_PROVIDER_SVGS = {
    anthropic: '<svg viewBox="0 0 24 24" width="14" height="14"><circle cx="12" cy="12" r="12" fill="#d99b72"/><path d="M9.6 7h-2L4.2 17h2.1l.7-2.2h3.4l.7 2.2h2.1L9.6 7zm-2 6l1.1-3.6L9.8 13H7.6zm6.5-6h2.1l3.6 10h-2.1L14.1 7z" fill="#18181b"/></svg>',
    google: '<svg viewBox="0 0 24 24" width="14" height="14"><defs><linearGradient id="tm-g-grad" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="#4285f4"/><stop offset="45%" stop-color="#ea4335"/><stop offset="72%" stop-color="#fbbc05"/><stop offset="100%" stop-color="#34a853"/></linearGradient></defs><circle cx="12" cy="12" r="12" fill="#f4f4f5"/><path d="M12 3.5C12.7 8.4 15.6 11.3 20.5 12c-4.9.7-7.8 3.6-8.5 8.5-.7-4.9-3.6-7.8-8.5-8.5 4.9-.7 7.8-3.6 8.5-8.5z" fill="url(#tm-g-grad)"/></svg>',
    openrouter: '<svg viewBox="0 0 24 24" width="14" height="14"><circle cx="12" cy="12" r="12" fill="#09090b"/><path d="M9.8 7.5a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9zm0 2.3a2.2 2.2 0 1 1 0 4.4 2.2 2.2 0 0 1 0-4.4zM14 9.5h4.2l-1.8-2 1.4-1.3L21.5 10l-3.7 3.8-1.4-1.3 1.8-1.8H14v-1.2z" fill="#c8ff00"/></svg>',
    openai: '<svg viewBox="0 0 24 24" width="14" height="14"><circle cx="12" cy="12" r="12" fill="#09090b"/><circle cx="12" cy="12" r="5.5" fill="none" stroke="#ffffff" stroke-width="2" stroke-dasharray="5 2.5"/><circle cx="12" cy="12" r="2" fill="#ffffff"/></svg>',
    xai: '<svg viewBox="0 0 24 24" width="14" height="14"><circle cx="12" cy="12" r="12" fill="#09090b"/><path d="M6.5 6.5l4.2 5.5-4.2 5.5h2.4l3-4 3 4h2.6l-4.4-5.7 4.1-5.3h-2.4l-2.8 3.7-2.9-3.7H6.5z" fill="#ffffff"/></svg>',
    deepseek: '<svg viewBox="0 0 24 24" width="14" height="14"><circle cx="12" cy="12" r="12" fill="#5b6cf9"/><path d="M6 13.5c1.2-3.2 4.4-5 8-4.5 1.8.3 3.2 1.3 4 2.8-1.2-.2-2.2.2-2.9.9.9 1.3.4 3.2-1.4 3.8-2.6.9-6.2.1-7.7-3z" fill="#ffffff"/></svg>',
    moonshot: '<svg viewBox="0 0 24 24" width="14" height="14"><circle cx="12" cy="12" r="12" fill="#09090b"/><path d="M5 9h14M4 12h16M5 15h14M7 18h10" stroke="#ffffff" stroke-width="1.8" stroke-linecap="round"/></svg>',
    zai: '<svg viewBox="0 0 24 24" width="14" height="14"><circle cx="12" cy="12" r="12" fill="#09090b"/><path d="M7 7.5h10v2l-6.4 5H17v2H7v-2l6.4-5H7v-2z" fill="#ffffff"/></svg>',
    meta: '<svg viewBox="0 0 24 24" width="14" height="14"><circle cx="12" cy="12" r="12" fill="#0866ff"/><path d="M7.5 15.5c-1.8 0-3-1.4-3-3.5s1.2-3.5 3-3.5c2 0 3.3 2.1 4.5 3.8 1.2-1.7 2.5-3.8 4.5-3.8 1.8 0 3 1.4 3 3.5s-1.2 3.5-3 3.5c-2 0-3.3-2.1-4.5-3.8-1.2 1.7-2.5 3.8-4.5 3.8z" fill="none" stroke="#ffffff" stroke-width="1.9"/></svg>',
    mistral: '<svg viewBox="0 0 24 24" width="14" height="14"><circle cx="12" cy="12" r="12" fill="#f4f4f5"/><path d="M6 7h3v3H6V7zm9 0h3v3h-3V7zM6 10h6v3H6v-3zm6 0h6v3h-6v-3zm-6 3h3v4H6v-4zm4.5 0h3v4h-3v-4zm4.5 0h3v4h-3v-4z" fill="#f97316"/></svg>',
    groq: '<svg viewBox="0 0 24 24" width="14" height="14"><circle cx="12" cy="12" r="12" fill="#ef5b4a"/><circle cx="12" cy="10.5" r="3.2" fill="none" stroke="#ffffff" stroke-width="2"/><path d="M15.2 10.5v4.5a3 3 0 0 1-3 3h-1.8" fill="none" stroke="#ffffff" stroke-width="2" stroke-linecap="round"/></svg>',
    qwen: '<svg viewBox="0 0 24 24" width="14" height="14"><circle cx="12" cy="12" r="12" fill="#6366f1"/><circle cx="11.5" cy="11.5" r="4.5" fill="none" stroke="#ffffff" stroke-width="2.1"/><path d="M14.5 14.5l3 3" stroke="#ffffff" stroke-width="2.1" stroke-linecap="round"/></svg>',
    bedrock: '<svg viewBox="0 0 24 24" width="14" height="14"><circle cx="12" cy="12" r="12" fill="#14b8a6"/><path d="M12 6l5 3v6l-5 3-5-3V9l5-3z" fill="none" stroke="#ffffff" stroke-width="1.8"/></svg>',
    unknown: '<svg viewBox="0 0 24 24" width="14" height="14"><circle cx="12" cy="12" r="11" fill="rgba(161,161,170,0.22)" stroke="rgba(161,161,170,0.5)" stroke-width="1.5"/><text x="12" y="16" text-anchor="middle" font-size="12" font-weight="700" fill="#a1a1aa" font-family="system-ui,sans-serif">?</text></svg>',
    generic: '<svg viewBox="0 0 24 24" width="14" height="14"><circle cx="12" cy="12" r="11" fill="rgba(129,140,248,0.24)" stroke="rgba(129,140,248,0.6)" stroke-width="1.5"/><circle cx="12" cy="12" r="4" fill="#c7d2fe"/></svg>'
  };

  function createProviderIconNode(providerKey, tooltipText, isMiniBadge) {
    var wrap = document.createElement('span');
    wrap.className = 'tm-pml-v7-ico' + (isMiniBadge ? ' mini-or' : '');
    if (tooltipText) wrap.title = tooltipText;

    var cached = harvestedIcons[providerKey];
    var fallbackSvg = FALLBACK_PROVIDER_SVGS[providerKey] || FALLBACK_PROVIDER_SVGS.generic;

    if (cached && cached.img) {
      var img = document.createElement('img');
      img.src = cached.img;
      img.alt = providerKey;
      img.className = 'tm-pml-v7-ico-img';
      img.onerror = function () {
        wrap.innerHTML = fallbackSvg;
      };
      wrap.appendChild(img);
      return wrap;
    }
    if (cached && cached.svg) {
      wrap.innerHTML = cached.svg;
      var innerSvg = wrap.querySelector('svg');
      if (innerSvg) {
        innerSvg.setAttribute('width', isMiniBadge ? '12' : '14');
        innerSvg.setAttribute('height', isMiniBadge ? '12' : '14');
      }
      return wrap;
    }

    wrap.innerHTML = fallbackSvg;
    return wrap;
  }

  function extractBareChatId() {
    var h = String(window.location.hash || '');
    var m = h.match(/chat=([A-Za-z0-9_-]+)/i);
    if (m && m[1]) return m[1];
    var ck = getCanonicalKey();
    var m2 = ck.match(/chat=([A-Za-z0-9_-]+)/i);
    if (m2 && m2[1]) return m2[1];
    if (/^[A-Za-z0-9_-]{6,40}$/.test(ck)) return ck;
    return '';
  }

  function extractDomMessageUuid(blockEl) {
    if (!blockEl) return '';
    var cur = blockEl;
    for (var depth = 0; depth < 6 && cur && cur !== document.body; depth++) {
      var cls = typeof cur.className === 'string' ? cur.className : '';
      if (cls && cls.indexOf('message-id-') !== -1) {
        var m = cls.match(/\bmessage-id-([A-Za-z0-9_-]+)/);
        if (m && m[1]) return m[1];
      }
      var attrId = cur.getAttribute && (cur.getAttribute('data-message-id') || cur.getAttribute('data-uuid'));
      if (attrId && attrId.length >= 6) return attrId;
      cur = cur.parentElement;
    }
    return '';
  }

  function extractPlainMsgText(content) {
    if (!content) return '';
    if (typeof content === 'string') return content;
    if (Array.isArray(content)) {
      return content.map(function (part) {
        if (typeof part === 'string') return part;
        if (!part || typeof part !== 'object') return '';
        /* Skip reasoning/thinking blocks so rendered story text matches cleanly */
        if (part.type === 'thinking' || part.type === 'reasoning' || part.type === 'redacted_thinking') return '';
        if (typeof part.text === 'string') return part.text;
        return '';
      }).filter(Boolean).join('\n');
    }
    return '';
  }

  function normSnippet(str) {
    return String(str || '')
      .replace(/```[\s\S]*?```/g, ' ')
      .replace(/[#*_>`~]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();
  }

  function formatModelDisplayName(rawModel) {
    var s = String(rawModel || '').replace(/\s+/g, ' ').trim();
    if (!s) return '';
    var low = s.toLowerCase();
    if (modelTitleById[low]) return modelTitleById[low];

    /* Already a human-readable label (contains spaces or Provider: Name) */
    if (/^[A-Za-z0-9._-]+:\s+\S/.test(s) || (s.indexOf(' ') !== -1 && s.indexOf('/') === -1)) {
      return s;
    }

    var provider = '';
    var slug = s;
    var slashIdx = s.indexOf('/');
    if (slashIdx > 0) {
      provider = s.slice(0, slashIdx).trim();
      slug = s.slice(slashIdx + 1).trim();
    }
    /* Strip trailing dated snapshot suffix like -20250929 or -2025-09-29 */
    slug = slug.replace(/-(?:20\d{2}-?\d{2}-?\d{2}|latest)$/i, '');
    /* Convert hyphenated version pairs like claude-sonnet-4-5 -> claude-sonnet-4.5 */
    slug = slug.replace(/-(\d+)-(\d+)(?=-|$)/g, ' $1.$2');

    var words = slug.split(/[-_\s]+/).filter(Boolean).map(function (w) {
      if (/^(?:gpt|o1|o3|o4|glm|ai|vl|r1|v\d+(?:\.\d+)?)$/i.test(w)) return w.toUpperCase();
      if (/^\d+(?:\.\d+)?$/.test(w)) return w;
      return w.charAt(0).toUpperCase() + w.slice(1);
    });
    var prettySlug = words.join(' ');
    if (provider) {
      var provMap = {
        anthropic: 'Anthropic',
        google: 'Google',
        openai: 'OpenAI',
        deepseek: 'DeepSeek',
        xai: 'xAI',
        'x-ai': 'xAI',
        meta: 'Meta',
        'meta-llama': 'Meta',
        mistralai: 'Mistral',
        qwen: 'Qwen',
        moonshotai: 'Moonshot'
      };
      var prettyProv = provMap[provider.toLowerCase()] || (provider.charAt(0).toUpperCase() + provider.slice(1));
      return prettyProv + ': ' + prettySlug;
    }
    return prettySlug || s;
  }

  function extractModelLabelFromMsg(msg) {
    if (!msg || typeof msg !== 'object') return '';
    var candidate = '';
    if (msg.modelInfo && typeof msg.modelInfo === 'object') {
      candidate = msg.modelInfo.title || msg.modelInfo.name || msg.modelInfo.id || '';
    }
    if (!candidate && typeof msg.model === 'string') {
      candidate = msg.model;
    }
    if (!candidate && typeof msg.modelID === 'string') {
      candidate = msg.modelID;
    }
    candidate = String(candidate || '').trim();
    if (!candidate || /^(?:default|auto|none|unknown)$/i.test(candidate)) return '';
    return formatModelDisplayName(candidate);
  }

  /* Detect an explicitly model-locked Agent (TypingMind stores defaultModel + isEnforceDefaultModel: true!).
     Unlocked Agents have isEnforceDefaultModel: false or no locked model and return ''. */
  function extractLockedAgentModel(agentObj) {
    if (!agentObj || typeof agentObj !== 'object') return '';
    if (agentObj.isEnforceDefaultModel === false || agentObj.lockModel === false || agentObj.isModelLocked === false || agentObj.modelLocked === false || agentObj.assignModel === false) {
      return '';
    }
    var raw = '';
    if (agentObj.isEnforceDefaultModel === true && typeof agentObj.defaultModel === 'string' && agentObj.defaultModel.trim()) {
      raw = agentObj.defaultModel;
    }
    if (!raw && agentObj.modelInfo && typeof agentObj.modelInfo === 'object') {
      raw = agentObj.modelInfo.title || agentObj.modelInfo.name || agentObj.modelInfo.id || '';
    }
    if (!raw && typeof agentObj.lockedModel === 'string') raw = agentObj.lockedModel;
    if (!raw && typeof agentObj.assignedModel === 'string') raw = agentObj.assignedModel;
    if (!raw && typeof agentObj.model === 'string') raw = agentObj.model;
    if (!raw && typeof agentObj.modelID === 'string') raw = agentObj.modelID;
    if (!raw && typeof agentObj.modelId === 'string') raw = agentObj.modelId;
    raw = String(raw || '').trim();
    if (!raw || /^(?:default|auto|none|unknown|inherit|current)$/i.test(raw)) return '';
    var pretty = formatModelDisplayName(raw);
    return looksLikeModel(pretty) ? pretty : '';
  }

  function registerAgentsRecursive(val, targetMap, depth) {
    if (!val || (depth || 0) > 3) return;
    if (Array.isArray(val)) {
      val.forEach(function (it) { registerAgentsRecursive(it, targetMap, (depth || 0) + 1); });
      return;
    }
    if (typeof val !== 'object') return;
    if (val.id && (val.title || val.name || val.instruction || val.model || val.assignedModel)) {
      var prev = targetMap[val.id];
      targetMap[val.id] = prev ? Object.assign({}, prev, val) : val;
    }
    var ks = Object.keys(val);
    if (ks.length <= 200) {
      ks.forEach(function (k) {
        var sub = val[k];
        if (sub && typeof sub === 'object' && (Array.isArray(sub) || sub.id || sub.title || sub.name)) {
          registerAgentsRecursive(sub, targetMap, (depth || 0) + 1);
        }
      });
    }
  }

  function loadLocalStorageAgentsInto(targetMap) {
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i) || '';
        if (k.indexOf('tm_') === 0 || !/character|agent|persona/i.test(k)) continue;
        var raw = localStorage.getItem(k);
        if (!raw || (raw[0] !== '[' && raw[0] !== '{')) continue;
        try { registerAgentsRecursive(JSON.parse(raw), targetMap, 0); } catch (e1) {}
      }
    } catch (e2) {}
  }

  function resolveAgentForChat(chatObj, agentsById) {
    if (!chatObj || typeof chatObj !== 'object') return null;
    var embedded = (chatObj.character && typeof chatObj.character === 'object') ? chatObj.character : null;
    var cid = chatObj.characterID || chatObj.characterId || chatObj.agentID || chatObj.agentId || (embedded && embedded.id) || '';
    if (cid && agentsById && agentsById[cid]) {
      /* Merge embedded character with live agent record (live record has up-to-date lock info, embedded preserves historical snapshot) */
      return Object.assign({}, embedded || {}, agentsById[cid]);
    }
    return embedded;
  }

  function registerCatalogModels(raw) {
    if (!raw) return;
    var list = Array.isArray(raw) ? raw : (typeof raw === 'object' ? Object.values(raw) : []);
    list.forEach(function (m) {
      if (!m || typeof m !== 'object') return;
      var id = String(m.id || m.modelID || m.key || '').trim();
      var title = String(m.title || m.name || '').trim();
      if (id && title) {
        modelTitleById[id.toLowerCase()] = title;
      }
      var iconUrl = m.iconURL || m.iconUrl || m.icon || '';
      if (typeof iconUrl === 'string' && /^(?:https?:|data:image|\/)/i.test(iconUrl)) {
        var pKey = detectIsOpenRouter(m, id, title) ? 'openrouter' : detectModelProviderKey(title, id);
        if (pKey && pKey !== 'unknown' && pKey !== 'generic') {
          saveHarvestedIcon(pKey, { img: iconUrl });
        }
      }
    });
  }

  function collectAssistantModelsFromMessages(messagesArr, byUuidMap, orByUuidMap, outList, topTurnMap, orTopTurnMap, isTopLevel) {
    if (!Array.isArray(messagesArr)) return;
    var topTurnCounter = 0;
    messagesArr.forEach(function (msg) {
      if (!msg || typeof msg !== 'object') return;
      if (msg.role === 'assistant') {
        var plain = extractPlainMsgText(msg.content);
        var cleanNorm = normSnippet(plain);
        var mdl = extractModelLabelFromMsg(msg);
        var isOr = detectIsOpenRouter(msg, msg.model || '', mdl);
        if (msg.modelInfo && typeof msg.modelInfo.iconURL === 'string' && /^(?:https?:|data:image|\/)/i.test(msg.modelInfo.iconURL)) {
          var iconPKey = isOr ? 'openrouter' : detectModelProviderKey(mdl, msg.model || '');
          saveHarvestedIcon(iconPKey, { img: msg.modelInfo.iconURL });
        }
        if (mdl) {
          if (msg.uuid) {
            byUuidMap[String(msg.uuid)] = mdl;
            orByUuidMap[String(msg.uuid)] = isOr;
          }
          if (msg.id) {
            byUuidMap[String(msg.id)] = mdl;
            orByUuidMap[String(msg.id)] = isOr;
          }
          if (cleanNorm.length >= 4) {
            outList.push({ normHead: cleanNorm.slice(0, 90), normTail: cleanNorm.slice(-70), model: mdl, isOr: isOr });
          }
        }
        if (isTopLevel && cleanNorm.length >= 4) {
          topTurnCounter++;
          if (mdl) {
            topTurnMap[topTurnCounter] = mdl;
            orTopTurnMap[topTurnCounter] = isOr;
          }
        }
      }
      if (Array.isArray(msg.threads)) {
        msg.threads.forEach(function (th) {
          if (th && Array.isArray(th.messages)) {
            collectAssistantModelsFromMessages(th.messages, byUuidMap, orByUuidMap, outList, topTurnMap, orTopTurnMap, false);
          }
        });
      }
    });
  }

  function refreshIdbModelsForCurrentChat(force) {
    var ck = getCanonicalKey();
    var bareId = extractBareChatId();
    if (!bareId || !window.indexedDB) return;
    var now = Date.now();
    if (!force && idbModelCache.chatKey === ck && (idbModelCache.inFlight || (now - idbModelCache.fetchedAt) < 1600)) {
      return;
    }
    idbModelCache.chatKey = ck;
    idbModelCache.inFlight = true;
    try {
      var req = window.indexedDB.open('keyval-store');
      req.onerror = function () { idbModelCache.inFlight = false; };
      req.onsuccess = function (e) {
        try {
          var db = e.target.result;
          if (!db.objectStoreNames.contains('keyval')) { idbModelCache.inFlight = false; return; }
          var tx = db.transaction('keyval', 'readonly');
          var st = tx.objectStore('keyval');
          var rChat = st.get('CHAT_' + bareId);
          var rChars = st.get('TM_useCharacters');
          var rUserChars = st.get('TM_useUserCharacters');
          var rModels = st.get('TM_useCustomModels');
          var rKeys = st.getAllKeys();
          var charObjById = {};
          loadLocalStorageAgentsInto(charObjById);

          rKeys.onsuccess = function () {
            var ks = rKeys.result || [];
            ks.forEach(function (k) {
              var s = String(k || '');
              if (s.indexOf('CHARACTER_') === 0 || /character|agent/i.test(s)) {
                var rc = st.get(k);
                rc.onsuccess = function () {
                  if (rc.result) registerAgentsRecursive(rc.result, charObjById, 0);
                };
              }
            });
          };

          tx.oncomplete = function () {
            idbModelCache.inFlight = false;
            idbModelCache.fetchedAt = Date.now();
            if (rModels.result) registerCatalogModels(rModels.result);
            if (rChars.result) registerAgentsRecursive(rChars.result, charObjById, 0);
            if (rUserChars.result) registerAgentsRecursive(rUserChars.result, charObjById, 0);
            var chatObj = rChat.result;
            if (!chatObj || typeof chatObj !== 'object') return;

            var byUuid = {};
            var orByUuid = {};
            var entries = [];
            var byTurn = {};
            var orByTurn = {};
            collectAssistantModelsFromMessages(chatObj.messages, byUuid, orByUuid, entries, byTurn, orByTurn, true);

            var resolvedAg = resolveAgentForChat(chatObj, charObjById);
            var lockedMdl = extractLockedAgentModel(resolvedAg);
            var lockedName = resolvedAg ? (resolvedAg.title || resolvedAg.name || '') : '';

            var prevUuidCount = Object.keys(idbModelCache.byUuid || {}).length;
            var newUuidCount = Object.keys(byUuid).length;
            var changed = newUuidCount !== prevUuidCount ||
              lockedMdl !== idbModelCache.lockedAgentModel ||
              entries.length !== idbModelCache.assistantEntries.length;
            if (!changed) {
              Object.keys(byUuid).forEach(function (uk) {
                if (idbModelCache.byUuid[uk] !== byUuid[uk] || idbModelCache.orByUuid[uk] !== orByUuid[uk]) changed = true;
              });
            }
            idbModelCache.byUuid = byUuid;
            idbModelCache.orByUuid = orByUuid;
            idbModelCache.assistantEntries = entries;
            idbModelCache.byTurnIndex = byTurn;
            idbModelCache.orByTurnIndex = orByTurn;
            idbModelCache.hasAgent = !!resolvedAg;
            idbModelCache.lockedAgentModel = lockedMdl;
            idbModelCache.lockedAgentName = lockedName;

            if (changed && moduleEnabled) {
              setTimeout(render, 20);
            }
          };
          tx.onerror = function () { idbModelCache.inFlight = false; };
        } catch (err) { idbModelCache.inFlight = false; }
      };
    } catch (err2) { idbModelCache.inFlight = false; }
  }

  function lookupGroundTruthModelFromIDB(blockEl, turnIdx, isPaged, domUuid) {
    var ck = getCanonicalKey();
    if (idbModelCache.chatKey !== ck) return null;

    /* 1. Exact 1-to-1 UUID match (works for every page, thinking model, unlocked & locked Agents!) */
    if (domUuid && idbModelCache.byUuid && idbModelCache.byUuid[domUuid]) {
      return { model: idbModelCache.byUuid[domUuid], isOr: !!(idbModelCache.orByUuid && idbModelCache.orByUuid[domUuid]) };
    }

    /* 2. Markdown-stripped text fallback (only if DOM node lacked message-id-) */
    if (idbModelCache.assistantEntries.length) {
      var blockText = normSnippet(Core ? Core.getCleanText(blockEl) : (blockEl.textContent || ''));
      if (blockText.length >= 12) {
        var head = blockText.slice(0, 72);
        var tail = blockText.slice(-56);
        for (var i = 0; i < idbModelCache.assistantEntries.length; i++) {
          var ent = idbModelCache.assistantEntries[i];
          if (!ent.model) continue;
          if (ent.normHead && head.length >= 16 && (ent.normHead.indexOf(head.slice(0, 44)) !== -1 || blockText.indexOf(ent.normHead.slice(0, 44)) !== -1)) {
            return { model: ent.model, isOr: !!ent.isOr };
          }
          if (ent.normTail && tail.length >= 20 && blockText.indexOf(ent.normTail.slice(-34)) !== -1) {
            return { model: ent.model, isOr: !!ent.isOr };
          }
        }
      }
    }

    if (!isPaged && idbModelCache.byTurnIndex[turnIdx]) {
      return { model: idbModelCache.byTurnIndex[turnIdx], isOr: !!(idbModelCache.orByTurnIndex && idbModelCache.orByTurnIndex[turnIdx]) };
    }
    return null;
  }

  /* Detect user sending a prompt or clicking Regenerate so new replies stamp immediately */
  document.addEventListener('click', function (e) {
    var btn = e.target && e.target.closest ? e.target.closest('button') : null;
    if (!btn || btn.closest('[data-tm-ui="1"]')) return;
    var did = (btn.getAttribute('data-element-id') || '').toLowerCase();
    var txt = ((btn.getAttribute('aria-label') || '') + ' ' + (btn.title || '') + ' ' + (btn.textContent || '')).toLowerCase();
    if (did.indexOf('send') !== -1 || did.indexOf('regenerate') !== -1 || /\b(?:send|regenerate|retry|save & submit)\b/.test(txt)) {
      lastSendActionAt = Date.now();
      setTimeout(function () { refreshIdbModelsForCurrentChat(true); }, 1500);
    }
  }, true);

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && !e.shiftKey) {
      var t = e.target;
      if (t && (t.tagName === 'TEXTAREA' || t.isContentEditable) && !t.closest('[data-tm-ui="1"]')) {
        lastSendActionAt = Date.now();
        setTimeout(function () { refreshIdbModelsForCurrentChat(true); }, 1500);
      }
    }
  }, true);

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
      var keyAttr = item.getAttribute('data-model-picker-menu-key') || '';
      var itemIco = extractIconDataFromElement(item);
      if (looksLikeModel(label)) {
        addModel(label);
        if (keyAttr) modelTitleById[keyAttr.toLowerCase()] = label;
        if (itemIco) {
          var itemPKey = (keyAttr.indexOf('/') !== -1 || /^[A-Za-z0-9._-]+:\s+/.test(label))
            ? 'openrouter'
            : detectModelProviderKey(label, keyAttr);
          saveHarvestedIcon(itemPKey, itemIco);
        }
      } else if (looksLikeModel(keyAttr)) {
        addModel(keyAttr);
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
    '.tm-pml-v7-ico-group { display: inline-flex; align-items: center; gap: 3px; flex-shrink: 0; }',
    '.tm-pml-v7-ico { display: inline-flex; align-items: center; justify-content: center; width: 15px; height: 15px; border-radius: 999px; overflow: hidden; flex-shrink: 0; }',
    '.tm-pml-v7-ico.mini-or { width: 13px; height: 13px; opacity: 0.94; }',
    '.tm-pml-v7-ico-img { width: 100%; height: 100%; object-fit: cover; display: block; border-radius: 999px; }',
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

  function looksLikeOpenRouterModelName(modelName) {
    var s = String(modelName || '').trim();
    if (!s) return false;
    return /\bopenrouter\b/i.test(s) ||
      /^(?:openrouter|anthropic|google|openai|deepseek|xai|x-ai|meta|mistral|moonshot|qwen|cohere|perplexity)\s*:\s+/i.test(s) ||
      s.indexOf('/') !== -1;
  }

  function isOpenRouterSlot(turnIdx, pageNum, domUuid, modelName, isManualOverride) {
    /* For manually set / overridden models (e.g. custom "Gemini Neon"), respect the name itself — never inherit old OpenRouter flags! */
    if (isManualOverride) {
      return looksLikeOpenRouterModelName(modelName);
    }
    if (domUuid && idbModelCache.orByUuid && idbModelCache.orByUuid[domUuid] !== undefined) {
      return !!idbModelCache.orByUuid[domUuid];
    }
    if (domUuid && orUuidMap[domUuid] !== undefined) return !!orUuidMap[domUuid];
    var ck = getCanonicalKey();
    var slotKey = ck + '#' + turnIdx + ':' + String(pageNum || '1');
    if (orSlotMap[slotKey] !== undefined) return !!orSlotMap[slotKey];
    return looksLikeOpenRouterModelName(modelName);
  }

  function setSavedModel(turnIdx, pageNum, modelName, isManual, domUuid, isOrFlag) {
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

    var resolvedOrFlag = (typeof isOrFlag === 'boolean')
      ? isOrFlag
      : (isManual ? looksLikeOpenRouterModelName(clean) : undefined);

    if (domUuid) {
      uuidLedger[domUuid] = clean;
      saveJson(UUID_LEDGER_KEY, uuidLedger);
      if (typeof resolvedOrFlag === 'boolean') {
        orUuidMap[domUuid] = resolvedOrFlag;
        saveJson(OR_UUID_KEY, orUuidMap);
      }
    }
    if (typeof resolvedOrFlag === 'boolean') {
      orSlotMap[ck + '#' + tStr + ':' + pStr] = resolvedOrFlag;
      saveJson(OR_SLOT_KEY, orSlotMap);
    }

    if (isManual) {
      if (!manualMap[ck]) manualMap[ck] = {};
      if (!manualMap[ck][tStr]) manualMap[ck][tStr] = {};
      manualMap[ck][tStr][pStr] = true;
      saveJson(MANUAL_KEY, manualMap);
    }
  }

  function clearSavedModel(turnIdx, pageNum, domUuid) {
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
    if (domUuid && uuidLedger[domUuid] !== undefined) {
      delete uuidLedger[domUuid];
      saveJson(UUID_LEDGER_KEY, uuidLedger);
    }
    saveJson(LEDGER_KEY, ledger);
    saveJson(MANUAL_KEY, manualMap);
  }

  function buildPicker(turnIdx, pageNum, currentModel, domUuid) {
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
        setSavedModel(turnIdx, pageNum, sel.value, true, domUuid);
        activePickerId = '';
        render();
      }
    });

    inp.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && inp.value.trim()) {
        e.preventDefault();
        setSavedModel(turnIdx, pageNum, inp.value.trim(), true, domUuid);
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
        setSavedModel(turnIdx, pageNum, chosen, true, domUuid);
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
        clearSavedModel(turnIdx, pageNum, domUuid);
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
    harvestIconsFromTypingMindDOM();
    var ck = getCanonicalKey();
    var blocks = Core ? Core.getAssistantBlocks() : [];
    var selectedNow = getSelectedModelNow();
    var streamingNow = !!(Core && Core.isAIStreaming());

    /* Pull TypingMind's exact saved msg.model per message/branch from IndexedDB */
    var prevCount = lastBlockCountForChat[ck];
    var newBlockJustAppeared = (typeof prevCount === 'number' && blocks.length > prevCount);
    lastBlockCountForChat[ck] = blocks.length;
    refreshIdbModelsForCurrentChat(newBlockJustAppeared || streamingNow);

    blocks.forEach(function (blockEl, idx) {
      var turnIdx = idx + 1;
      var pInfo = readPageInfo(blockEl);
      var domUuid = extractDomMessageUuid(blockEl);
      var saved = getSavedModel(turnIdx, pInfo.page);
      var manual = isManuallySet(turnIdx, pInfo.page);
      var slotId = ck + '#' + turnIdx + ':' + pInfo.page;
      /* Only measure text length on the latest reply (zero cloning on historical turns!) */
      var isLatest = (idx === blocks.length - 1);
      var cleanLen = isLatest ? (blockEl.textContent || '').length : 0;
      var latestGrowing = false;
      if (isLatest) {
        if (slotId === lastLatestBlockKey && cleanLen > lastLatestBlockLen + 4) {
          latestGrowing = true;
        }
        lastLatestBlockKey = slotId;
        lastLatestBlockLen = cleanLen;
      }

      /* 1. Ground-truth from TypingMind's own IndexedDB CHAT_<id> record (by exact message UUID!):
            Always self-corrects stale non-manual labels, NEVER touches user's manual Set/Override! */
      if (!manual) {
        var idbMatch = lookupGroundTruthModelFromIDB(blockEl, turnIdx, pInfo.isPaged, domUuid);
        if (idbMatch && idbMatch.model && looksLikeModel(idbMatch.model)) {
          if (saved !== idbMatch.model || (domUuid && orUuidMap[domUuid] !== idbMatch.isOr)) {
            setSavedModel(turnIdx, pInfo.page, idbMatch.model, false, domUuid, idbMatch.isOr);
          }
          saved = idbMatch.model;
        } else if (domUuid && uuidLedger[domUuid] && looksLikeModel(uuidLedger[domUuid])) {
          /* Persisted UUID label from Backfill (stays pinned even if pages shift or Agent lock is later removed!) */
          if (saved !== uuidLedger[domUuid]) {
            setSavedModel(turnIdx, pInfo.page, uuidLedger[domUuid], false, domUuid, orUuidMap[domUuid]);
          }
          saved = uuidLedger[domUuid];
        } else if (!saved && idbModelCache.chatKey === ck && idbModelCache.lockedAgentModel) {
          /* Explicitly locked Agent fallback (ONLY when Agent has a real model lock, never guesses unlocked Agents!) */
          var lkIsOr = detectIsOpenRouter(null, '', idbModelCache.lockedAgentModel);
          setSavedModel(turnIdx, pInfo.page, idbModelCache.lockedAgentModel, false, domUuid, lkIsOr);
          saved = idbModelCache.lockedAgentModel;
        }
      }

      /* 2. Instant live stamping ONLY for actively streaming / freshly generated latest reply */
      var isActivelyStreamingLatest = isLatest && (streamingNow || latestGrowing || newBlockJustAppeared);
      if (isActivelyStreamingLatest) {
        streamingSlotId = slotId;
        streamingSlotSeenAt = Date.now();
      }
      var wasJustStreamed = (slotId === streamingSlotId) && ((Date.now() - streamingSlotSeenAt) < 6000);
      var justSentRecent = isLatest && ((Date.now() - lastSendActionAt) < 25000);

      if (!saved && !manual && selectedNow && (isActivelyStreamingLatest || wasJustStreamed || justSentRecent)) {
        if (cleanLen > 4) {
          var liveIsOr = /^[A-Za-z0-9._-]+:\s+/.test(selectedNow) || selectedNow.indexOf('/') !== -1;
          setSavedModel(turnIdx, pInfo.page, selectedNow, false, domUuid, liveIsOr);
          saved = selectedNow;
        }
      }

      var isUnknown = !saved;
      var actionText = manual ? '✎ Override' : '✎ Set';
      var viaOr = !isUnknown && isOpenRouterSlot(turnIdx, pInfo.page, domUuid, saved, manual);
      var providerKey = isUnknown ? 'unknown' : detectModelProviderKey(saved, '');
      var cleanLabel = isUnknown ? 'Unknown' : cleanPillDisplayText(saved, providerKey);
      var text = cleanLabel + (pInfo.isPaged ? ' [' + pInfo.label + ']' : '');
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
      var icoVer = (harvestedIcons[providerKey] ? (harvestedIcons[providerKey].img || 's') : 'f') + '|' + (viaOr && harvestedIcons.openrouter ? (harvestedIcons.openrouter.img || 's') : 'n');
      var sig = providerKey + '|' + (viaOr ? 'OR' : 'DR') + '|' + text + '|' + (manual ? 'M' : 'A') + '|' + (showFollowupSplit ? 'S' : '0') + '|' + (showExpDel ? 'D' : 'N') + '|' + icoVer;

      var pill = row.querySelector('.tm-pml-v7-pill');
      var hasPicker = !!row.querySelector('.tm-pml-v7-picker');
      if (pill && pill.dataset.renderSig === sig && pill.dataset.slotId === slotId && hasPicker === wantPicker) {
        return;
      }

      row.innerHTML = '';

      if (wantPicker) {
        row.appendChild(buildPicker(turnIdx, pInfo.page, saved, domUuid));
      } else {
        pill = document.createElement('button');
        pill.type = 'button';
        pill.className = 'tm-pml-v7-pill' + (isUnknown ? ' unknown' : (pInfo.isPaged ? ' paged' : ''));
        pill.dataset.slotId = slotId;
        pill.dataset.renderSig = sig;
        pill.title = (viaOr ? 'Routed via OpenRouter • ' : '') + (manual
          ? 'Manually set model — click to Override or Clear'
          : 'Click to Set model manually');

        var icoGroup = document.createElement('span');
        icoGroup.className = 'tm-pml-v7-ico-group';
        if (viaOr && providerKey !== 'openrouter') {
          icoGroup.appendChild(createProviderIconNode('openrouter', 'Routed via OpenRouter', true));
        }
        icoGroup.appendChild(createProviderIconNode(providerKey, saved || 'Unknown model', false));

        var lblSpan = document.createElement('span');
        lblSpan.className = 'tm-pml-v7-pill-label';
        lblSpan.textContent = text;

        var actSpan = document.createElement('span');
        actSpan.className = 'tm-pml-v7-pill-action';
        actSpan.textContent = actionText;

        pill.appendChild(icoGroup);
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

  /* =====================================================================
     1-CLICK ALL-THREADS MODEL BACKFILL (Strict Zero-Guessing + Preview)
     ===================================================================== */
  function openBackfillAllThreadsModal() {
    var existing = document.getElementById('tm-pml-backfill-modal');
    if (existing) existing.remove();

    var bg = document.createElement('div');
    bg.id = 'tm-pml-backfill-modal';
    markUI(bg);
    bg.style.cssText = 'position:fixed;inset:0;z-index:10065;background:rgba(0,0,0,0.78);display:flex;align-items:center;justify-content:center;padding:14px;box-sizing:border-box;font-family:system-ui,-apple-system,sans-serif;color:#f4f4f5;';
    bg.onclick = function (e) { if (e.target === bg) bg.remove(); };

    var box = document.createElement('div');
    box.style.cssText = 'width:min(680px,96vw);max-height:84vh;background:#141418;border:1px solid rgba(129,140,248,0.55);border-radius:12px;display:flex;flex-direction:column;overflow:hidden;box-shadow:0 22px 54px rgba(0,0,0,0.85);';

    var head = document.createElement('div');
    head.style.cssText = 'padding:12px 16px;background:#101014;border-bottom:1px solid rgba(255,255,255,0.1);display:flex;align-items:center;justify-content:space-between;gap:8px;';
    head.innerHTML = '<div><strong style="font-size:14px;">🔍 Backfill Models Across All Threads</strong><div style="font-size:11px;color:#a1a1aa;">Read-only scan of TypingMind\'s database. Locks in exact per-message models and explicitly locked Agents before you unlock them later.</div></div>';

    var closeB = document.createElement('button');
    closeB.type = 'button';
    closeB.className = 'tm-pml-v7-btn';
    closeB.style.padding = '4px 9px';
    closeB.textContent = '✕ Close';
    closeB.onclick = function () { bg.remove(); };
    head.appendChild(closeB);

    var body = document.createElement('div');
    body.style.cssText = 'flex:1 1 auto;overflow-y:auto;padding:13px 16px;display:flex;flex-direction:column;gap:10px;font-size:12px;';
    body.textContent = '⏳ Scanning all TypingMind chats & Agents (read-only)...';

    var foot = document.createElement('div');
    foot.style.cssText = 'padding:10px 16px;background:#101014;border-top:1px solid rgba(255,255,255,0.1);display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;';

    box.appendChild(head);
    box.appendChild(body);
    box.appendChild(foot);
    bg.appendChild(box);
    document.body.appendChild(bg);

    if (!window.indexedDB) {
      body.textContent = 'IndexedDB is unavailable in this browser.';
      return;
    }

    var req = window.indexedDB.open('keyval-store');
    req.onerror = function () { body.textContent = 'Could not open TypingMind database (keyval-store).'; };
    req.onsuccess = function (e) {
      try {
        var db = e.target.result;
        if (!db.objectStoreNames.contains('keyval')) { body.textContent = 'keyval store not found.'; return; }
        var tx = db.transaction('keyval', 'readonly');
        var st = tx.objectStore('keyval');
        var kReq = st.getAllKeys();
        var vReq = st.getAll();

        tx.oncomplete = function () {
          var keys = kReq.result || [];
          var vals = vReq.result || [];
          var agentsById = {};
          loadLocalStorageAgentsInto(agentsById);
          var chats = [];

          for (var i = 0; i < keys.length; i++) {
            var k = String(keys[i] || '');
            var v = vals[i];
            if (!v) continue;
            if (k === 'TM_useCustomModels') registerCatalogModels(v);
            else if (k.indexOf('CHARACTER_') === 0 || k === 'TM_useCharacters' || k === 'TM_useUserCharacters' || k === 'TM_useAgents' || /character|agent/i.test(k)) {
              registerAgentsRecursive(v, agentsById, 0);
            } else if (k.indexOf('CHAT_') === 0 && typeof v === 'object' && !v.deletedAt) {
              chats.push({ key: k, bareId: k.slice(5), chat: v });
            }
          }

          var directUpdates = []; /* { chatKey, turnIdx, pageNum, uuid, model } */
          var lockedUpdatesByAgent = {}; /* agentKey -> { agentName, model, chatIds: {}, items: [] } */
          var modelBreakdown = {};
          var unknownCount = 0;
          var manualPreserved = 0;
          var staleCorrected = 0;

          chats.forEach(function (entry) {
            var chatObj = entry.chat;
            var ck = 'chat=' + entry.bareId;
            var resolvedAg = resolveAgentForChat(chatObj, agentsById);
            var lockedModel = extractLockedAgentModel(resolvedAg);
            var lockedAgName = resolvedAg ? (resolvedAg.title || resolvedAg.name || 'Locked Agent') : '';
            var lockedAgKey = lockedModel ? ((lockedAgName || 'Agent') + '::' + lockedModel) : '';

            function walkBranch(msgList, topTurnOffset, pageNumStr, isRoot) {
              if (!Array.isArray(msgList)) return;
              var localAiTurn = topTurnOffset;
              msgList.forEach(function (msg) {
                if (!msg || typeof msg !== 'object') return;
                if (msg.role === 'assistant') {
                  var plain = extractPlainMsgText(msg.content);
                  if (plain && plain.trim().length >= 2) {
                    localAiTurn++;
                    var uuid = msg.uuid ? String(msg.uuid) : (msg.id ? String(msg.id) : '');
                    var tStr = String(localAiTurn);
                    var pStr = String(pageNumStr || '1');
                    var isMan = !!(manualMap[ck] && manualMap[ck][tStr] && manualMap[ck][tStr][pStr]);
                    if (isMan) {
                      manualPreserved++;
                      return;
                    }
                    var existingSlot = (ledger[ck] && ledger[ck][tStr] && ledger[ck][tStr][pStr]) || '';
                    var directMdl = extractModelLabelFromMsg(msg);
                    var directIsOr = detectIsOpenRouter(msg, msg.model || '', directMdl);
                    if (directMdl && looksLikeModel(directMdl)) {
                      if (existingSlot && existingSlot !== directMdl) staleCorrected++;
                      directUpdates.push({ chatKey: ck, turnIdx: localAiTurn, pageNum: pStr, uuid: uuid, model: directMdl, isOr: directIsOr });
                      modelBreakdown[directMdl] = (modelBreakdown[directMdl] || 0) + 1;
                    } else if (lockedModel) {
                      if (!lockedUpdatesByAgent[lockedAgKey]) {
                        lockedUpdatesByAgent[lockedAgKey] = {
                          key: lockedAgKey,
                          agentName: lockedAgName,
                          model: lockedModel,
                          enabled: true,
                          chatIds: {},
                          items: []
                        };
                      }
                      lockedUpdatesByAgent[lockedAgKey].chatIds[entry.bareId] = true;
                      lockedUpdatesByAgent[lockedAgKey].items.push({ chatKey: ck, turnIdx: localAiTurn, pageNum: pStr, uuid: uuid, model: lockedModel, isOr: detectIsOpenRouter(null, '', lockedModel) });
                    } else {
                      unknownCount++;
                    }
                  }
                }
                if (Array.isArray(msg.threads) && msg.threads.length) {
                  msg.threads.forEach(function (th, thIdx) {
                    if (th && Array.isArray(th.messages)) {
                      walkBranch(th.messages, localAiTurn, String(thIdx + 1), false);
                    }
                  });
                }
              });
            }

            walkBranch(chatObj.messages, 0, '1', true);
          });

          var lockedAgentList = Object.values(lockedUpdatesByAgent).sort(function (a, b) {
            return b.items.length - a.items.length;
          });

          body.innerHTML = '';

          /* Summary Metrics Card */
          var statsCard = document.createElement('div');
          statsCard.style.cssText = 'background:#1a1a22;border:1px solid rgba(255,255,255,0.12);border-radius:8px;padding:10px 12px;display:grid;grid-template-columns:repeat(auto-fit,minmax(145px,1fr));gap:8px;';
          statsCard.innerHTML =
            '<div><div style="font-size:10.5px;color:#a1a1aa;">Chats Scanned</div><strong style="font-size:16px;color:#f4f4f5;">' + chats.length + '</strong></div>' +
            '<div><div style="font-size:10.5px;color:#a1a1aa;">Exact Per-Message Models</div><strong style="font-size:16px;color:#6ee7b7;">' + directUpdates.length + '</strong></div>' +
            '<div><div style="font-size:10.5px;color:#a1a1aa;">Stale Auto-Labels Fixed</div><strong style="font-size:16px;color:#7dd3fc;">' + staleCorrected + '</strong></div>' +
            '<div><div style="font-size:10.5px;color:#a1a1aa;">Safely Left Unknown</div><strong style="font-size:16px;color:#d4d4d8;">' + unknownCount + '</strong></div>';
          body.appendChild(statsCard);

          if (manualPreserved > 0) {
            var manNote = document.createElement('div');
            manNote.style.cssText = 'font-size:11px;color:#a7f3d0;';
            manNote.textContent = '✓ ' + manualPreserved + ' manually Set / Overridden label(s) will remain 100% untouched.';
            body.appendChild(manNote);
          }

          /* Direct Per-Message Model Breakdown */
          var modelKeys = Object.keys(modelBreakdown).sort(function (a, b) { return modelBreakdown[b] - modelBreakdown[a]; });
          if (modelKeys.length) {
            var mbWrap = document.createElement('div');
            mbWrap.style.cssText = 'background:#101015;border:1px solid rgba(52,211,153,0.28);border-radius:8px;padding:9px 11px;';
            var mbTitle = document.createElement('div');
            mbTitle.style.cssText = 'font-size:11.5px;font-weight:700;color:#6ee7b7;margin-bottom:6px;';
            mbTitle.textContent = '✅ Verified Direct Per-Message Models Found in TypingMind:';
            mbWrap.appendChild(mbTitle);
            var pills = document.createElement('div');
            pills.style.cssText = 'display:flex;flex-wrap:wrap;gap:5px;';
            modelKeys.slice(0, 20).forEach(function (mk) {
              var sp = document.createElement('span');
              sp.style.cssText = 'font-size:10.5px;padding:2px 7px;border-radius:5px;background:rgba(52,211,153,0.12);border:1px solid rgba(52,211,153,0.32);color:#d1fae5;';
              sp.textContent = mk + ' (' + modelBreakdown[mk] + ')';
              pills.appendChild(sp);
            });
            mbWrap.appendChild(pills);
            body.appendChild(mbWrap);
          }

          /* Locked Agents Verification List (with individual checkboxes!) */
          var lkWrap = document.createElement('div');
          lkWrap.style.cssText = 'background:#101015;border:1px solid rgba(251,191,36,0.3);border-radius:8px;padding:9px 11px;display:flex;flex-direction:column;gap:6px;';
          var lkTitle = document.createElement('div');
          lkTitle.style.cssText = 'font-size:11.5px;font-weight:700;color:#fcd34d;';
          lkTitle.textContent = '🔒 Explicitly Locked Agents (Fallback ONLY for older messages without msg.model):';
          lkWrap.appendChild(lkTitle);

          if (!lockedAgentList.length) {
            var noLk = document.createElement('div');
            noLk.style.cssText = 'font-size:11px;color:#a1a1aa;';
            noLk.textContent = 'No messages needed a Locked-Agent fallback (either all messages already had exact per-message models, or Agents had no model lock).';
            lkWrap.appendChild(noLk);
          } else {
            lockedAgentList.forEach(function (ag) {
              var lbl = document.createElement('label');
              lbl.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:8px;padding:5px 7px;border-radius:6px;background:rgba(255,255,255,0.03);cursor:pointer;font-size:11.5px;';
              var left = document.createElement('span');
              left.style.cssText = 'display:inline-flex;align-items:center;gap:6px;';
              var cb = document.createElement('input');
              cb.type = 'checkbox';
              cb.checked = true;
              cb.onchange = function () { ag.enabled = cb.checked; };
              left.appendChild(cb);
              left.appendChild(document.createTextNode(ag.agentName + ' → ' + ag.model));
              var right = document.createElement('span');
              right.style.cssText = 'font-size:10.5px;color:#a1a1aa;white-space:nowrap;';
              right.textContent = Object.keys(ag.chatIds).length + ' chats · ' + ag.items.length + ' msgs';
              lbl.appendChild(left);
              lbl.appendChild(right);
              lkWrap.appendChild(lbl);
            });
          }
          body.appendChild(lkWrap);

          /* Footer Action Buttons */
          foot.innerHTML = '';
          var footNote = document.createElement('span');
          footNote.style.cssText = 'font-size:11px;color:#a1a1aa;';
          footNote.textContent = 'Saves by exact message UUID (stays accurate even after unlocking Agents or deleting pages).';
          var btnWrap = document.createElement('div');
          btnWrap.style.cssText = 'display:flex;gap:8px;';

          var cancelB = document.createElement('button');
          cancelB.type = 'button';
          cancelB.className = 'tm-pml-v7-btn';
          cancelB.style.padding = '6px 11px';
          cancelB.textContent = 'Cancel';
          cancelB.onclick = function () { bg.remove(); };

          var saveB = document.createElement('button');
          saveB.type = 'button';
          saveB.className = 'tm-pml-v7-btn compare';
          saveB.style.cssText = 'padding:6px 13px;background:rgba(16,185,129,0.22);border-color:rgba(52,211,153,0.6);color:#a7f3d0;font-size:11.5px;';
          saveB.textContent = '✅ Save Backfilled Models';
          saveB.onclick = function () {
            var totalSaved = 0;
            function applyRec(it) {
              addModel(it.model);
              if (it.uuid) {
                uuidLedger[it.uuid] = it.model;
                orUuidMap[it.uuid] = !!it.isOr;
              }
              if (!ledger[it.chatKey]) ledger[it.chatKey] = {};
              var ts = String(it.turnIdx);
              if (!ledger[it.chatKey][ts]) ledger[it.chatKey][ts] = {};
              if (!(manualMap[it.chatKey] && manualMap[it.chatKey][ts] && manualMap[it.chatKey][ts][it.pageNum])) {
                ledger[it.chatKey][ts][it.pageNum] = it.model;
                orSlotMap[it.chatKey + '#' + ts + ':' + it.pageNum] = !!it.isOr;
              }
              totalSaved++;
            }
            directUpdates.forEach(applyRec);
            lockedAgentList.forEach(function (ag) {
              if (ag.enabled) ag.items.forEach(applyRec);
            });
            saveJson(UUID_LEDGER_KEY, uuidLedger);
            saveJson(OR_UUID_KEY, orUuidMap);
            saveJson(OR_SLOT_KEY, orSlotMap);
            saveJson(LEDGER_KEY, ledger);
            saveJson(MODELS_KEY, modelsList);
            bg.remove();
            idbModelCache.fetchedAt = 0;
            refreshIdbModelsForCurrentChat(true);
            setTimeout(render, 60);
            if (Core && typeof Core.showToast === 'function') {
              Core.showToast('✅ Backfilled ' + totalSaved + ' message model labels across ' + chats.length + ' chats!', 3600);
            }
          };

          btnWrap.appendChild(cancelB);
          btnWrap.appendChild(saveB);
          foot.appendChild(footNote);
          foot.appendChild(btnWrap);
        };
      } catch (err) {
        body.textContent = 'Error scanning chats: ' + err.message;
      }
    };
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
    },
    openBackfillModal: openBackfillAllThreadsModal
  };

  function setModuleEnabled(on) {
    moduleEnabled = !!on;
    if (moduleEnabled) {
      render();
      if (Core) {
        Core.onDomChange('tm-model-ledger', render, { debounce: 350, pauseDuringStream: false });
        Core.onChatChange('tm-model-ledger', function () {
          activePickerId = '';
          streamingSlotId = '';
          streamingSlotSeenAt = 0;
          lastLatestBlockKey = '';
          lastLatestBlockLen = 0;
          idbModelCache = { chatKey: '', fetchedAt: 0, inFlight: false, byUuid: {}, orByUuid: {}, assistantEntries: [], byTurnIndex: {}, orByTurnIndex: {}, hasAgent: false, lockedAgentModel: '', lockedAgentName: '' };
          refreshIdbModelsForCurrentChat(true);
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
