(function () {
  'use strict';

  if (
    window.location.search.indexOf('tm_safe=1') !== -1 ||
    localStorage.getItem('tm_ext_disable') === '1'
  ) {
    return;
  }

  /* Never mount usage monitor inside split-column child iframes */
  if (window.TMCore && window.TMCore.isSplitChild) {
    return;
  }

  var Core = window.TMCore;
  function markUI(el) { return Core ? Core.markUI(el) : el; }

  var STYLE_ID = 'tm-usage-monitor-style';
  var RAIL_BTN_ID = 'tm-usage-rail-btn';
  var SOFT_CONFIRM_ID = 'tm-usage-soft-confirm';
  var TOAST_ID = 'tm-usage-burn-toast';
  var PAGE_ID = 'tm-usage-spending-page';

  var CFG_KEY = 'tm_usage_cfg_v1';
  var EVENTS_KEY = 'tm_usage_events_v1';
  var ALERT_STATE_KEY = 'tm_usage_alert_state_v1';
  var OR_CACHE_KEY = 'tm_usage_or_live_v1';

  var DEFAULT_CFG = {
    currencyMode: 'AUD',      // 'AUD' | 'USD'
    currencyCode: 'A$',
    fxRate: 1.52,
    gstPct: 10,
    cardFeePct: 3.5,
    alertsEnabled: true,
    softConfirm24h: true,
    cacheTtlPref: 'auto',     // 'auto' | '5m' | '1h'
    /* Calibrated USD thresholds */
    replyAmberUsd: 0.20,
    replyRedUsd: 0.40,
    replyCacheWriteWarnTokens: 30000,
    burn15mUsd: 0.75,
    burn15mNonCachedTokens: 150000,
    cap24hAmberUsd: 2.00,
    cap24hRedUsd: 3.50,
    cap7dUsd: 15.00,
    cap30dUsd: 60.00,
    /* Optional OpenRouter live balance sync */
    orApiKey: '',
    orSyncEnabled: false,
    mergeOrModels: true,
    mutedUntil: 0,
    softConfirmBypassUntil: 0
  };

  /* USD per 1M tokens (input, output, cacheWrite5m mult, cacheWrite1h mult, cacheRead mult) */
  var MODEL_PRICING = [
    { rx: /claude.*opus[-.\s]*4|opus[-.\s]*4/i, inp: 15.0, out: 75.0, cw5: 1.25, cw1h: 2.0, cr: 0.1 },
    { rx: /claude.*(?:sonnet|3\.5|3\.7|4\.5|5\.5)|sonnet/i, inp: 3.0, out: 15.0, cw5: 1.25, cw1h: 2.0, cr: 0.1 },
    { rx: /claude.*haiku.*(?:3\.5|4)|haiku/i, inp: 0.80, out: 4.0, cw5: 1.25, cw1h: 2.0, cr: 0.1 },
    { rx: /gemini.*(?:2\.5|3|4).*pro/i, inp: 1.25, out: 10.0, cw5: 1.0, cw1h: 1.25, cr: 0.25 },
    { rx: /gemini.*(?:hydrogen|flash)/i, inp: 0.30, out: 2.50, cw5: 1.0, cw1h: 1.25, cr: 0.25 },
    { rx: /gpt-5|o3(?!-mini)/i, inp: 2.0, out: 10.0, cw5: 1.0, cw1h: 1.0, cr: 0.25 },
    { rx: /gpt-4o-mini|o4-mini|o3-mini/i, inp: 0.60, out: 2.40, cw5: 1.0, cw1h: 1.0, cr: 0.5 },
    { rx: /gpt-4o|gpt-4\.1/i, inp: 2.50, out: 10.0, cw5: 1.0, cw1h: 1.0, cr: 0.5 },
    { rx: /deepseek.*r1|deepseek.*reasoner/i, inp: 0.55, out: 2.19, cw5: 1.0, cw1h: 1.0, cr: 0.25 },
    { rx: /deepseek/i, inp: 0.27, out: 1.10, cw5: 1.0, cw1h: 1.0, cr: 0.25 },
    { rx: /grok/i, inp: 3.0, out: 15.0, cw5: 1.0, cw1h: 1.0, cr: 0.25 },
    { rx: /kimi|moonshot/i, inp: 0.60, out: 2.50, cw5: 1.0, cw1h: 1.0, cr: 0.25 },
    { rx: /glm|z\.ai/i, inp: 0.50, out: 2.0, cw5: 1.0, cw1h: 1.0, cr: 0.25 },
    { rx: /mistral|mixtral/i, inp: 2.0, out: 6.0, cw5: 1.0, cw1h: 1.0, cr: 0.5 },
    { rx: /qwen/i, inp: 0.40, out: 1.20, cw5: 1.0, cw1h: 1.0, cr: 0.5 },
    { rx: /llama/i, inp: 0.40, out: 0.80, cw5: 1.0, cw1h: 1.0, cr: 0.5 }
  ];
  var FALLBACK_PRICE = { inp: 3.0, out: 15.0, cw5: 1.25, cw1h: 2.0, cr: 0.1 };

  function loadJson(key, fallback) {
    try {
      var raw = localStorage.getItem(key);
      if (!raw) return fallback;
      var parsed = JSON.parse(raw);
      return parsed !== null && parsed !== undefined ? parsed : fallback;
    } catch (e) { return fallback; }
  }

  function saveJson(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) {}
  }

  var cfg = Object.assign({}, DEFAULT_CFG, loadJson(CFG_KEY, {}));
  var events = loadJson(EVENTS_KEY, []);
  if (!Array.isArray(events)) events = [];
  var eventIndexById = {};
  var eventIndexByChatBucket = {};
  function rebuildEventIndexes() {
    eventIndexById = {};
    eventIndexByChatBucket = {};
    for (var i = 0; i < events.length; i++) {
      var e = events[i];
      if (!e) continue;
      eventIndexById[e.id] = i;
      if (e.chatId) {
        var bk = e.chatId + ':' + Math.floor((e.ts || 0) / 15000) + ':' + Math.round((e.outputTokens || 0) / 12);
        eventIndexByChatBucket[bk] = i;
      }
    }
  }
  rebuildEventIndexes();

  var alertState = loadJson(ALERT_STATE_KEY, { activeCrossings: {} });
  if (!alertState || typeof alertState !== 'object') alertState = { activeCrossings: {} };
  if (!alertState.activeCrossings) alertState.activeCrossings = {};
  var orLiveData = loadJson(OR_CACHE_KEY, null);

  var moduleEnabled = Core ? Core.isEnabled('usageMonitor') : true;
  var activeDashboardTab = 'overview'; // 'overview' | 'threads' | 'log' | 'settings'
  var activeRange = '30d'; // '15m' | '24h' | '7d' | '30d' | 'all'
  var activeChartGranularity = 'daily'; // 'daily' | 'weekly' | 'monthly' | 'yearly' | 'alltime'
  var activeChartGroup = 'provider'; // 'provider' | 'model'
  var selectedChartYear = new Date().getFullYear();
  var selectedChartBucketKey = '';
  var breakdownMode = 'providers'; // 'providers' | 'models'
  var MODEL_PALETTE = ['#3b82f6', '#f43f5e', '#10b981', '#f59e0b', '#a855f7', '#06b6d4', '#ec4899', '#84cc16', '#f97316', '#6366f1'];

  function canonicalizeModelName(rawName, mergeOr, providerHint) {
    var raw = String(rawName || 'Unknown').trim();
    if (!raw || raw.toLowerCase() === 'unknown') return 'Unknown';
    var isOr = /^openrouter\//i.test(raw) || raw.indexOf('/') !== -1 || /^[a-z0-9._-]+:\s+/i.test(raw) || String(providerHint || '').toLowerCase().indexOf('openrouter') !== -1;

    var s = raw
      .replace(/^openrouter\//i, '')
      .replace(/^[a-z0-9._-]+\//i, '')
      .replace(/^[a-z0-9._-]+:\s+/i, '');

    var hasThinking = /:thinking\b|-thinking\b/i.test(s);
    s = s
      .replace(/:(?:free|nitro|exacto|floor|beta|extended|thinking)\b/ig, '')
      .replace(/-\d{8}$/, '')
      .replace(/-latest$/i, '')
      .replace(/(\d)-(\d)/g, '$1.$2')
      .replace(/[_-]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    var wordMap = {
      claude: 'Claude', sonnet: 'Sonnet', opus: 'Opus', haiku: 'Haiku',
      gemini: 'Gemini', pro: 'Pro', flash: 'Flash', lite: 'Lite', ultra: 'Ultra',
      gpt: 'GPT', mini: 'Mini', nano: 'Nano', preview: 'Preview', exp: 'Exp',
      deepseek: 'DeepSeek', r1: 'R1', v3: 'V3', chat: 'Chat', reasoner: 'Reasoner',
      grok: 'Grok', kimi: 'Kimi', glm: 'GLM', llama: 'Llama', mistral: 'Mistral',
      mixtral: 'Mixtral', qwen: 'Qwen', thinking: 'Thinking'
    };
    s = s.split(' ').map(function (w) {
      var lw = w.toLowerCase();
      if (wordMap[lw]) return wordMap[lw];
      if (/^o\d/.test(lw) || /^k\d/.test(lw)) return w;
      return w.charAt(0).toUpperCase() + w.slice(1);
    }).join(' ');

    if (hasThinking && !/\bThinking\b/i.test(s)) s += ' (Thinking)';
    if (!mergeOr && isOr) return s + ' · OR';
    return s || raw;
  }

  function getEventModelKey(ev) {
    var mergeOr = cfg.mergeOrModels !== false;
    return canonicalizeModelName(ev && ev.model, mergeOr, ev && ev.provider);
  }

  function buildModelColorMap() {
    var totals = {};
    events.forEach(function (ev) {
      if (!ev) return;
      var mk = getEventModelKey(ev);
      totals[mk] = (totals[mk] || 0) + (ev.usd || 0);
    });
    var sorted = Object.keys(totals).sort(function (a, b) { return totals[b] - totals[a]; });
    var map = {};
    sorted.forEach(function (mk, idx) {
      map[mk] = MODEL_PALETTE[idx % MODEL_PALETTE.length];
    });
    return map;
  }

  function getWeekStartDate(ts) {
    var d = new Date(ts || Date.now());
    var day = d.getDay(); // 0=Sun..6=Sat
    var diffToMon = (day === 0 ? -6 : 1 - day);
    return new Date(d.getFullYear(), d.getMonth(), d.getDate() + diffToMon);
  }

  function getEventYearsInfo() {
    var yearSet = {};
    var minTs = Infinity;
    var maxTs = 0;
    events.forEach(function (ev) {
      if (!ev || !ev.ts) return;
      if (ev.ts < minTs) minTs = ev.ts;
      if (ev.ts > maxTs) maxTs = ev.ts;
      yearSet[new Date(ev.ts).getFullYear()] = true;
    });
    var curYear = new Date().getFullYear();
    yearSet[curYear] = true;
    var years = Object.keys(yearSet).map(function (y) { return parseInt(y, 10); }).sort(function (a, b) { return b - a; });
    var spanDays = (minTs < Infinity && maxTs > minTs) ? ((maxTs - minTs) / 86400000) : 0;
    return {
      years: years,
      hasOverOneYear: years.length > 1 || spanDays > 365
    };
  }
  var lastRegenClickAt = 0;
  var idbSyncInFlight = false;
  var lastFullIdbSyncAt = 0;
  var lastOrFetchAt = 0;
  var pageLayoutRO = null;
  var wsBarRO = null;
  var sidebarTrackRaf = 0;

  var PROVIDER_META = {
    anthropic: { key: 'anthropic', label: 'Anthropic API (Claude)', short: 'Anthropic', color: '#3b82f6', role: 'Direct Claude API story engine' },
    openrouter: { key: 'openrouter', label: 'OpenRouter', short: 'OpenRouter', color: '#f43f5e', role: 'Multi-model API router (Claude / other)' },
    google: { key: 'google', label: 'Google AI (Gemini)', short: 'Google AI', color: '#eab308', role: 'Direct Gemini API models' },
    openai: { key: 'openai', label: 'OpenAI API', short: 'OpenAI', color: '#22c55e', role: 'Direct GPT / o-series API models' },
    other: { key: 'other', label: 'Other APIs', short: 'Other', color: '#a855f7', role: 'Other custom / third-party APIs' }
  };
  var PROVIDER_ORDER = ['anthropic', 'openrouter', 'google', 'openai', 'other'];

  function classifyEventProvider(ev) {
    var prov = String((ev && ev.provider) || '').toLowerCase();
    var mdl = String((ev && ev.model) || '').toLowerCase();
    if (prov.indexOf('openrouter') !== -1 || mdl.indexOf('openrouter') !== -1 || mdl.indexOf('/') !== -1 || /^[a-z0-9._-]+:\s+/.test(mdl)) {
      return 'openrouter';
    }
    if (prov.indexOf('anthropic') !== -1 || /claude|sonnet|opus|haiku/.test(mdl)) {
      return 'anthropic';
    }
    if (prov.indexOf('google') !== -1 || prov.indexOf('gemini') !== -1 || /gemini/.test(mdl)) {
      return 'google';
    }
    if (prov.indexOf('openai') !== -1 || /\bgpt\b|^o[134]/.test(mdl)) {
      return 'openai';
    }
    return 'other';
  }

  function formatDateYmd(ts) {
    var d = new Date(ts || Date.now());
    var y = d.getFullYear();
    var m = String(d.getMonth() + 1).padStart(2, '0');
    var day = String(d.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + day;
  }

  function formatMonthYm(ts) {
    var d = new Date(ts || Date.now());
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
  }

  function saveCfg() { saveJson(CFG_KEY, cfg); }
  function saveEvents() {
    if (events.length > 4500) {
      events.sort(function (a, b) { return (b.ts || 0) - (a.ts || 0); });
      events.length = 4500;
      rebuildEventIndexes();
    }
    saveJson(EVENTS_KEY, events);
  }
  function saveAlertState() { saveJson(ALERT_STATE_KEY, alertState); }

  function getLandedMultiplier() {
    if (cfg.currencyMode !== 'AUD') return 1;
    var fx = parseFloat(cfg.fxRate) || 1.52;
    var gst = parseFloat(cfg.gstPct);
    if (isNaN(gst)) gst = 10;
    var fee = parseFloat(cfg.cardFeePct);
    if (isNaN(fee)) fee = 3.5;
    return fx * (1 + gst / 100) * (1 + fee / 100);
  }

  function fmtUsd(usd) {
    var v = Number(usd) || 0;
    if (v > 0 && v < 0.01) return '$' + v.toFixed(4);
    return '$' + v.toFixed(2);
  }

  function fmtMoneyPrimary(usd) {
    var v = Number(usd) || 0;
    if (cfg.currencyMode === 'AUD') {
      var aud = v * getLandedMultiplier();
      var code = (cfg.currencyCode || 'A$').trim();
      return code + (aud > 0 && aud < 0.01 ? aud.toFixed(4) : aud.toFixed(2));
    }
    return fmtUsd(v);
  }

  function fmtMoneyWithSub(usd) {
    var primary = fmtMoneyPrimary(usd);
    if (cfg.currencyMode === 'AUD') {
      return primary + ' (' + fmtUsd(usd) + ' USD)';
    }
    return primary;
  }

  function fmtTokens(n) {
    var v = Math.round(Number(n) || 0);
    if (v >= 1000000) return (v / 1000000).toFixed(2) + 'M';
    if (v >= 1000) return (v / 1000).toFixed(1) + 'K';
    return String(v);
  }

  function getPricingForModel(modelName) {
    var m = String(modelName || '');
    for (var i = 0; i < MODEL_PRICING.length; i++) {
      if (MODEL_PRICING[i].rx.test(m)) return MODEL_PRICING[i];
    }
    return FALLBACK_PRICE;
  }

  function computeCostUsd(usageObj, modelName) {
    if (!usageObj || typeof usageObj !== 'object') return 0;
    /* 1. Always prefer exact server-reported cost (OpenRouter usage.cost or TypingMind msg.cost) */
    var explicitCost = Number(usageObj.cost || usageObj.total_cost || usageObj.usdCost || 0);
    if (explicitCost > 0 && isFinite(explicitCost)) return explicitCost;

    var p = getPricingForModel(modelName);
    var inTok = Number(usageObj.input_tokens || usageObj.prompt_tokens || 0);
    var outTok = Number(usageObj.output_tokens || usageObj.completion_tokens || 0);
    var crTok = Number(usageObj.cache_read_input_tokens || (usageObj.prompt_tokens_details && usageObj.prompt_tokens_details.cached_tokens) || 0);

    var cwExt = Number(usageObj.extended_cache_creation_input_tokens || 0);
    var cwTotal = Number(usageObj.cache_creation_input_tokens || 0);
    if (usageObj.cache_creation && typeof usageObj.cache_creation === 'object') {
      var e5 = Number(usageObj.cache_creation.ephemeral_5m_input_tokens || 0);
      var e1h = Number(usageObj.cache_creation.ephemeral_1h_input_tokens || 0);
      if (e1h > 0) cwExt = Math.max(cwExt, e1h);
      if (e5 + e1h > cwTotal) cwTotal = e5 + e1h;
    }
    var cw5 = Math.max(0, cwTotal - cwExt);

    /* OpenAI/OpenRouter sometimes folds cached tokens inside prompt_tokens; Anthropic keeps them separate.
       Avoid double-charging: if inTok >= crTok + cwTotal and provider isn't raw Anthropic, subtract cached from base input. */
    var baseIn = inTok;
    var isAnthropicSeparate = (usageObj.input_tokens !== undefined) || (inTok < crTok && crTok > 0);
    if (!isAnthropicSeparate && crTok > 0 && baseIn >= crTok) {
      baseIn = Math.max(0, baseIn - crTok - cwTotal);
    }

    var usd =
      (baseIn / 1e6) * p.inp +
      (outTok / 1e6) * p.out +
      (cw5 / 1e6) * (p.inp * p.cw5) +
      (cwExt / 1e6) * (p.inp * p.cw1h) +
      (crTok / 1e6) * (p.inp * p.cr);

    return Math.max(0, usd);
  }

  function extractBareChatId() {
    var h = String(window.location.hash || '');
    var m = h.match(/chat=([A-Za-z0-9_-]+)/i);
    if (m && m[1]) return m[1];
    if (Core && typeof Core.getChatKey === 'function') {
      var ck = Core.getChatKey();
      var m2 = ck.match(/chat=([A-Za-z0-9_-]+)/i);
      if (m2 && m2[1]) return m2[1];
    }
    return '';
  }

  function normalizeEventFromUsage(raw) {
    var inTok = Number(raw.inputTokens || 0);
    var outTok = Number(raw.outputTokens || 0);
    var crTok = Number(raw.cacheReadTokens || 0);
    var cw5Tok = Number(raw.cacheWrite5mTokens || 0);
    var cw1hTok = Number(raw.cacheWrite1hTokens || 0);
    var totalTok = Number(raw.totalTokens || (inTok + outTok + crTok + cw5Tok + cw1hTok));
    var nonCachedTok = Math.max(0, inTok + outTok + cw5Tok + cw1hTok);
    return {
      id: String(raw.id || ((raw.chatId || 'chat') + ':' + (raw.ts || Date.now()))),
      ts: Number(raw.ts) || Date.now(),
      chatId: String(raw.chatId || ''),
      chatTitle: String(raw.chatTitle || 'Chat'),
      model: String(raw.model || 'Unknown'),
      provider: String(raw.provider || ''),
      inputTokens: inTok,
      outputTokens: outTok,
      cacheReadTokens: crTok,
      cacheWrite5mTokens: cw5Tok,
      cacheWrite1hTokens: cw1hTok,
      totalTokens: totalTok,
      nonCachedTokens: nonCachedTok,
      usd: Number(raw.usd) || 0,
      isRerun: !!raw.isRerun,
      isExistingThread: !!raw.isExistingThread,
      source: raw.source || 'idb'
    };
  }

  /* O(1) hash-indexed upsert (eliminates O(N^2) boot lag across 300+ chats!) */
  function upsertEvent(evObj) {
    if (!evObj || (!evObj.totalTokens && !evObj.usd)) return false;
    var norm = normalizeEventFromUsage(evObj);
    var existingIdx = Object.prototype.hasOwnProperty.call(eventIndexById, norm.id) ? eventIndexById[norm.id] : -1;
    var bucketKey = norm.chatId ? (norm.chatId + ':' + Math.floor((norm.ts || 0) / 15000) + ':' + Math.round((norm.outputTokens || 0) / 12)) : '';
    if (existingIdx === -1 && bucketKey && Object.prototype.hasOwnProperty.call(eventIndexByChatBucket, bucketKey)) {
      var candIdx = eventIndexByChatBucket[bucketKey];
      var cand = events[candIdx];
      if (cand && cand.chatId === norm.chatId && Math.abs((cand.ts || 0) - norm.ts) < 15000 && Math.abs((cand.outputTokens || 0) - norm.outputTokens) <= 12) {
        existingIdx = candIdx;
      }
    }
    if (existingIdx !== -1 && events[existingIdx]) {
      var prev = events[existingIdx];
      events[existingIdx] = Object.assign({}, prev, norm, {
        id: prev.source === 'idb' ? prev.id : norm.id,
        chatTitle: (norm.chatTitle && norm.chatTitle !== 'Chat') ? norm.chatTitle : prev.chatTitle,
        isRerun: !!(prev.isRerun || norm.isRerun),
        usd: (prev.source === 'sse' && prev.usd > 0 && norm.source === 'idb') ? prev.usd : (norm.usd > 0 ? norm.usd : prev.usd)
      });
      eventIndexById[events[existingIdx].id] = existingIdx;
      if (bucketKey) eventIndexByChatBucket[bucketKey] = existingIdx;
      return false;
    }
    var newIdx = events.length;
    events.push(norm);
    eventIndexById[norm.id] = newIdx;
    if (bucketKey) eventIndexByChatBucket[bucketKey] = newIdx;
    return true;
  }

  /* =====================================================================
     LIVE SSE / FETCH INTERCEPTOR (Non-invasive clone for exact server usage)
     ===================================================================== */
  var fetchPatched = false;
  function installNonInvasiveFetchTap() {
    if (fetchPatched || typeof window.fetch !== 'function') return;
    fetchPatched = true;
    var origFetch = window.fetch;

    window.fetch = function (input, init) {
      var url = typeof input === 'string' ? input : (input && input.url ? String(input.url) : '');
      var isLlmEndpoint = /anthropic\.com\/v1\/messages|openrouter\.ai\/api\/v1\/chat\/completions|openai\.com\/v1\/(?:chat\/completions|responses)|generativelanguage\.googleapis\.com/i.test(url);

      var promise = origFetch.apply(this, arguments);
      if (!isLlmEndpoint || !moduleEnabled) return promise;

      promise.then(function (resp) {
        if (!resp || !resp.ok || typeof resp.clone !== 'function') return;
        try {
          var cloned = resp.clone();
          var ctype = (cloned.headers && cloned.headers.get('content-type')) || '';
          var reqModel = '';
          if (init && typeof init.body === 'string') {
            try {
              var pb = JSON.parse(init.body);
              if (pb && pb.model) reqModel = String(pb.model);
            } catch (e0) {}
          }
          var chatIdNow = extractBareChatId();
          var isRerunNow = (Date.now() - lastRegenClickAt) < 12000;

          if (/text\/event-stream|stream/i.test(ctype)) {
            if (!cloned.body || typeof cloned.body.getReader !== 'function') return;
            var reader = cloned.body.getReader();
            var decoder = new TextDecoder('utf-8');
            var buf = '';
            var acc = {
              model: reqModel,
              inputTokens: 0,
              outputTokens: 0,
              cacheReadTokens: 0,
              cacheWrite5mTokens: 0,
              cacheWrite1hTokens: 0,
              explicitUsd: 0
            };

            function processSseLine(line) {
              var trimmed = line.trim();
              if (!trimmed || trimmed.indexOf('data:') !== 0) return;
              var payload = trimmed.slice(5).trim();
              if (!payload || payload === '[DONE]') return;
              try {
                var obj = JSON.parse(payload);
                if (obj.model) acc.model = String(obj.model);
                if (obj.message && obj.message.model) acc.model = String(obj.message.model);

                var u = obj.usage || (obj.message && obj.message.usage) || (obj.response && obj.response.usage) || null;
                if (u && typeof u === 'object') {
                  if (u.input_tokens) acc.inputTokens = Math.max(acc.inputTokens, Number(u.input_tokens));
                  if (u.prompt_tokens) acc.inputTokens = Math.max(acc.inputTokens, Number(u.prompt_tokens));
                  if (u.output_tokens) acc.outputTokens = Math.max(acc.outputTokens, Number(u.output_tokens));
                  if (u.completion_tokens) acc.outputTokens = Math.max(acc.outputTokens, Number(u.completion_tokens));
                  if (u.cache_read_input_tokens) acc.cacheReadTokens = Math.max(acc.cacheReadTokens, Number(u.cache_read_input_tokens));
                  if (u.prompt_tokens_details && u.prompt_tokens_details.cached_tokens) {
                    acc.cacheReadTokens = Math.max(acc.cacheReadTokens, Number(u.prompt_tokens_details.cached_tokens));
                  }
                  if (u.cache_creation && typeof u.cache_creation === 'object') {
                    if (u.cache_creation.ephemeral_5m_input_tokens) acc.cacheWrite5mTokens = Math.max(acc.cacheWrite5mTokens, Number(u.cache_creation.ephemeral_5m_input_tokens));
                    if (u.cache_creation.ephemeral_1h_input_tokens) acc.cacheWrite1hTokens = Math.max(acc.cacheWrite1hTokens, Number(u.cache_creation.ephemeral_1h_input_tokens));
                  } else if (u.cache_creation_input_tokens) {
                    var ext = Number(u.extended_cache_creation_input_tokens || 0);
                    acc.cacheWrite1hTokens = Math.max(acc.cacheWrite1hTokens, ext);
                    acc.cacheWrite5mTokens = Math.max(acc.cacheWrite5mTokens, Math.max(0, Number(u.cache_creation_input_tokens) - ext));
                  }
                  if (u.cost) acc.explicitUsd = Math.max(acc.explicitUsd, Number(u.cost));
                }
                if (obj.usageMetadata) {
                  var gm = obj.usageMetadata;
                  if (gm.promptTokenCount) acc.inputTokens = Math.max(acc.inputTokens, Number(gm.promptTokenCount));
                  if (gm.candidatesTokenCount) acc.outputTokens = Math.max(acc.outputTokens, Number(gm.candidatesTokenCount));
                  if (gm.cachedContentTokenCount) acc.cacheReadTokens = Math.max(acc.cacheReadTokens, Number(gm.cachedContentTokenCount));
                }
              } catch (eJson) {}
            }

            function pump() {
              reader.read().then(function (res) {
                if (res.done) {
                  if (buf) buf.split(/\r?\n/).forEach(processSseLine);
                  if (acc.inputTokens > 0 || acc.outputTokens > 0 || acc.explicitUsd > 0) {
                    var calcUsd = acc.explicitUsd > 0 ? acc.explicitUsd : computeCostUsd({
                      input_tokens: acc.inputTokens,
                      output_tokens: acc.outputTokens,
                      cache_read_input_tokens: acc.cacheReadTokens,
                      cache_creation_input_tokens: acc.cacheWrite5mTokens + acc.cacheWrite1hTokens,
                      extended_cache_creation_input_tokens: acc.cacheWrite1hTokens
                    }, acc.model);
                    var ev = normalizeEventFromUsage({
                      id: 'sse-' + (chatIdNow || 'live') + '-' + Date.now(),
                      ts: Date.now(),
                      chatId: chatIdNow,
                      chatTitle: getVisibleChatTitle(),
                      model: acc.model || 'Unknown',
                      provider: /openrouter/i.test(url) ? 'openrouter' : (/anthropic/i.test(url) ? 'anthropic' : (/googleapis/i.test(url) ? 'google' : 'openai')),
                      inputTokens: acc.inputTokens,
                      outputTokens: acc.outputTokens,
                      cacheReadTokens: acc.cacheReadTokens,
                      cacheWrite5mTokens: acc.cacheWrite5mTokens,
                      cacheWrite1hTokens: acc.cacheWrite1hTokens,
                      usd: calcUsd,
                      isRerun: isRerunNow,
                      isExistingThread: (Core ? Core.getAssistantBlocks().length : 0) > 1,
                      source: 'sse'
                    });
                    upsertEvent(ev);
                    saveEvents();
                    evaluateAlertsAfterReply(ev);
                    updateRailBadgeAndHub();
                  }
                  return;
                }
                buf += decoder.decode(res.value, { stream: true });
                var lines = buf.split(/\r?\n/);
                buf = lines.pop() || '';
                lines.forEach(processSseLine);
                pump();
              }).catch(function () {});
            }
            pump();
          } else if (/json/i.test(ctype)) {
            cloned.json().then(function (obj) {
              if (!obj || typeof obj !== 'object') return;
              var u = obj.usage || obj.usageMetadata;
              if (!u) return;
              var mdl = obj.model || reqModel || 'Unknown';
              var calcUsd = computeCostUsd(u, mdl);
              var ev = normalizeEventFromUsage({
                id: 'json-' + (chatIdNow || 'live') + '-' + Date.now(),
                ts: Date.now(),
                chatId: chatIdNow,
                chatTitle: getVisibleChatTitle(),
                model: mdl,
                provider: /openrouter/i.test(url) ? 'openrouter' : '',
                inputTokens: Number(u.input_tokens || u.prompt_tokens || u.promptTokenCount || 0),
                outputTokens: Number(u.output_tokens || u.completion_tokens || u.candidatesTokenCount || 0),
                cacheReadTokens: Number(u.cache_read_input_tokens || u.cachedContentTokenCount || 0),
                cacheWrite5mTokens: Math.max(0, Number(u.cache_creation_input_tokens || 0) - Number(u.extended_cache_creation_input_tokens || 0)),
                cacheWrite1hTokens: Number(u.extended_cache_creation_input_tokens || 0),
                usd: calcUsd,
                isRerun: isRerunNow,
                isExistingThread: (Core ? Core.getAssistantBlocks().length : 0) > 1,
                source: 'sse'
              });
              upsertEvent(ev);
              saveEvents();
              evaluateAlertsAfterReply(ev);
              updateRailBadgeAndHub();
            }).catch(function () {});
          }
        } catch (err) {}
      }).catch(function () {});

      return promise;
    };
  }

  function getVisibleChatTitle() {
    var h = document.querySelector('[data-element-id="chat-space-beginning-part"] h1, [data-element-id="chat-title"]');
    if (h && h.textContent) return h.textContent.trim().slice(0, 80);
    return (document.title || 'Chat').replace(/\s*[-|]\s*TypingMind.*$/i, '').trim().slice(0, 80) || 'Chat';
  }

  /* =====================================================================
     TYPINGMIND INDEXEDDB HISTORICAL & SINGLE-CHAT SYNC
     ===================================================================== */
  function ingestChatObject(bareId, chatObj, isOnlyActiveChat) {
    if (!chatObj || typeof chatObj !== 'object' || chatObj.deletedAt) return 0;
    var title = String(chatObj.chatTitle || 'Untitled Chat').slice(0, 90);
    var added = 0;
    var latestTsInChat = 0;
    var latestContextTokens = 0;
    var latestIsExt = false;
    var latestModel = chatObj.model || '';

    function walkMessages(arr, depth, isBranchThread) {
      if (!Array.isArray(arr)) return;
      var aiIndexInBranch = 0;
      arr.forEach(function (msg) {
        if (!msg || typeof msg !== 'object') return;
        if (msg.role === 'assistant' && msg.usage && typeof msg.usage === 'object') {
          aiIndexInBranch++;
          var ts = msg.createdAt ? Date.parse(msg.createdAt) : 0;
          if (!ts || isNaN(ts)) ts = chatObj.updatedAt ? Date.parse(chatObj.updatedAt) : Date.now();
          var mdl = (msg.modelInfo && (msg.modelInfo.title || msg.modelInfo.id)) || msg.model || chatObj.model || 'Unknown';
          var u = msg.usage;
          var inTok = Number(u.input_tokens || u.prompt_tokens || 0);
          var outTok = Number(u.output_tokens || u.completion_tokens || 0);
          var crTok = Number(u.cache_read_input_tokens || (u.prompt_tokens_details && u.prompt_tokens_details.cached_tokens) || 0);
          var cwExt = Number(u.extended_cache_creation_input_tokens || 0);
          var cwTotal = Number(u.cache_creation_input_tokens || 0);
          if (u.cache_creation && typeof u.cache_creation === 'object') {
            if (u.cache_creation.ephemeral_1h_input_tokens) cwExt = Math.max(cwExt, Number(u.cache_creation.ephemeral_1h_input_tokens));
            cwTotal = Math.max(cwTotal, Number(u.cache_creation.ephemeral_5m_input_tokens || 0) + cwExt);
          }
          var cw5 = Math.max(0, cwTotal - cwExt);
          var usd = computeCostUsd(Object.assign({}, u, msg.cost ? { cost: msg.cost } : {}), mdl);

          var idKey = msg.uuid ? ('idb-' + msg.uuid) : ('idb-' + bareId + '-' + ts + '-' + outTok);
          var wasNew = upsertEvent({
            id: idKey,
            ts: ts,
            chatId: bareId,
            chatTitle: title,
            model: mdl,
            provider: msg.provider || '',
            inputTokens: inTok,
            outputTokens: outTok,
            cacheReadTokens: crTok,
            cacheWrite5mTokens: cw5,
            cacheWrite1hTokens: cwExt,
            totalTokens: Number(u.total_tokens || (inTok + outTok + crTok + cw5 + cwExt)),
            usd: usd,
            isRerun: !!isBranchThread,
            isExistingThread: aiIndexInBranch > 1 || depth > 0,
            source: 'idb'
          });
          if (wasNew) added++;

          if (ts >= latestTsInChat) {
            latestTsInChat = ts;
            latestContextTokens = inTok + crTok + cw5 + cwExt + outTok;
            latestIsExt = cwExt > 0 || (cfg.cacheTtlPref === '1h');
            latestModel = mdl;
          }
        }
        if (Array.isArray(msg.threads) && msg.threads.length) {
          msg.threads.forEach(function (th, thIdx) {
            if (th && Array.isArray(th.messages)) {
              /* Any alternate branch (index > 0 or inside threads[]) represents a rerun / regenerated branch */
              walkMessages(th.messages, depth + 1, true);
            }
          });
        }
      });
    }

    walkMessages(chatObj.messages, 0, false);
    return added;
  }

  function syncActiveChatFromIDB(cb) {
    var bareId = extractBareChatId();
    if (!bareId || !window.indexedDB) { if (cb) cb(); return; }
    try {
      var req = window.indexedDB.open('keyval-store');
      req.onerror = function () { if (cb) cb(); };
      req.onsuccess = function (e) {
        try {
          var db = e.target.result;
          if (!db.objectStoreNames.contains('keyval')) { if (cb) cb(); return; }
          var tx = db.transaction('keyval', 'readonly');
          var st = tx.objectStore('keyval');
          var r = st.get('CHAT_' + bareId);
          r.onsuccess = function () {
            var added = 0;
            if (r.result) added = ingestChatObject(bareId, r.result, true);
            if (added > 0) saveEvents();
            updateRailBadgeAndHub();
            if (cb) cb(added);
          };
          r.onerror = function () { if (cb) cb(); };
        } catch (err) { if (cb) cb(); }
      };
    } catch (err2) { if (cb) cb(); }
  }

  function syncAllChatsFromIDB(force, cb) {
    if (!window.indexedDB) { if (cb) cb(0); return; }
    if (!force && (idbSyncInFlight || (Date.now() - lastFullIdbSyncAt) < 25000)) {
      if (cb) cb(0);
      return;
    }
    idbSyncInFlight = true;
    try {
      var req = window.indexedDB.open('keyval-store');
      req.onerror = function () { idbSyncInFlight = false; if (cb) cb(0); };
      req.onsuccess = function (e) {
        try {
          var db = e.target.result;
          if (!db.objectStoreNames.contains('keyval')) { idbSyncInFlight = false; if (cb) cb(0); return; }
          var tx = db.transaction('keyval', 'readonly');
          var st = tx.objectStore('keyval');
          var kReq = st.getAllKeys();
          var vReq = st.getAll();
          tx.oncomplete = function () {
            idbSyncInFlight = false;
            lastFullIdbSyncAt = Date.now();
            var ks = kReq.result || [];
            var vs = vReq.result || [];
            var totalAdded = 0;
            for (var i = 0; i < ks.length; i++) {
              var k = String(ks[i] || '');
              if (k.indexOf('CHAT_') === 0 && vs[i]) {
                totalAdded += ingestChatObject(k.slice(5), vs[i], false);
              }
            }
            if (totalAdded > 0) saveEvents();
            updateRailBadgeAndHub();
            if (cb) cb(totalAdded);
          };
          tx.onerror = function () { idbSyncInFlight = false; if (cb) cb(0); };
        } catch (err) { idbSyncInFlight = false; if (cb) cb(0); }
      };
    } catch (err2) { idbSyncInFlight = false; if (cb) cb(0); }
  }

  /* =====================================================================
     OPTIONAL OPENROUTER LIVE KEY SYNC (Desktop + Mobile Cross-Sync)
     ===================================================================== */
  function fetchOpenRouterLiveStats(force, cb) {
    var key = (cfg.orApiKey || '').trim();
    if (!cfg.orSyncEnabled || !key || typeof fetch !== 'function') {
      if (cb) cb(orLiveData);
      return;
    }
    if (!force && orLiveData && (Date.now() - lastOrFetchAt) < 300000) {
      if (cb) cb(orLiveData);
      return;
    }
    lastOrFetchAt = Date.now();
    fetch('https://openrouter.ai/api/v1/key', {
      method: 'GET',
      headers: { 'Authorization': 'Bearer ' + key }
    }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    }).then(function (json) {
      var d = (json && json.data) ? json.data : json;
      if (d && typeof d === 'object') {
        orLiveData = {
          label: d.label || 'OpenRouter Key',
          usage: Number(d.usage || 0),
          usageDaily: Number(d.usage_daily || 0),
          usageWeekly: Number(d.usage_weekly || 0),
          usageMonthly: Number(d.usage_monthly || 0),
          limit: d.limit !== null && d.limit !== undefined ? Number(d.limit) : null,
          limitRemaining: d.limit_remaining !== null && d.limit_remaining !== undefined ? Number(d.limit_remaining) : null,
          fetchedAt: Date.now(),
          error: ''
        };
        saveJson(OR_CACHE_KEY, orLiveData);
        updateRailBadgeAndHub();
      }
      if (cb) cb(orLiveData);
    }).catch(function (err) {
      orLiveData = Object.assign({}, orLiveData || {}, { error: String(err.message || 'Sync failed'), fetchedAt: Date.now() });
      if (cb) cb(orLiveData);
    });
  }

  /* =====================================================================
     ROLLING WINDOW ANALYTICS & 5m vs 1h CACHE ADVISOR
     ===================================================================== */
  function computeRollingSummary(windowMs) {
    var now = Date.now();
    var cutoff = windowMs > 0 ? (now - windowMs) : 0;
    var out = {
      count: 0,
      usd: 0,
      rerunUsd: 0,
      rerunCount: 0,
      inputTokens: 0,
      outputTokens: 0,
      cacheReadTokens: 0,
      cacheWrite5mTokens: 0,
      cacheWrite1hTokens: 0,
      totalTokens: 0,
      nonCachedTokens: 0,
      cacheSavingsUsd: 0,
      byProvider: {},
      byModel: {},
      byChat: {},
      byDay: {},
      peakDay: null,
      matchedEvents: []
    };

    events.forEach(function (ev) {
      if (!ev || (cutoff > 0 && (ev.ts || 0) < cutoff)) return;
      out.count++;
      out.usd += ev.usd || 0;
      if (ev.isRerun) {
        out.rerunUsd += ev.usd || 0;
        out.rerunCount++;
      }
      out.inputTokens += ev.inputTokens || 0;
      out.outputTokens += ev.outputTokens || 0;
      out.cacheReadTokens += ev.cacheReadTokens || 0;
      out.cacheWrite5mTokens += ev.cacheWrite5mTokens || 0;
      out.cacheWrite1hTokens += ev.cacheWrite1hTokens || 0;
      out.totalTokens += ev.totalTokens || 0;
      out.nonCachedTokens += ev.nonCachedTokens || 0;

      var p = getPricingForModel(ev.model);
      if (ev.cacheReadTokens > 0) {
        out.cacheSavingsUsd += (ev.cacheReadTokens / 1e6) * p.inp * (1 - p.cr);
      }

      var cwEv = (ev.cacheWrite5mTokens || 0) + (ev.cacheWrite1hTokens || 0);
      var pKey = classifyEventProvider(ev);
      if (!out.byProvider[pKey]) {
        var pm = PROVIDER_META[pKey] || PROVIDER_META.other;
        out.byProvider[pKey] = {
          key: pKey,
          label: pm.label,
          short: pm.short,
          color: pm.color,
          role: pm.role,
          usd: 0,
          tokens: 0,
          inputTokens: 0,
          outputTokens: 0,
          cacheReadTokens: 0,
          cacheWriteTokens: 0,
          count: 0,
          lastTs: 0
        };
      }
      var pr = out.byProvider[pKey];
      pr.usd += ev.usd || 0;
      pr.tokens += ev.totalTokens || 0;
      pr.inputTokens += ev.inputTokens || 0;
      pr.outputTokens += ev.outputTokens || 0;
      pr.cacheReadTokens += ev.cacheReadTokens || 0;
      pr.cacheWriteTokens += cwEv;
      pr.count++;
      if ((ev.ts || 0) > pr.lastTs) pr.lastTs = ev.ts || 0;

      var mk = getEventModelKey(ev);
      if (!out.byModel[mk]) {
        out.byModel[mk] = {
          model: mk,
          providerKey: pKey,
          hasDirect: false,
          hasOr: false,
          color: (PROVIDER_META[pKey] || PROVIDER_META.other).color,
          usd: 0,
          tokens: 0,
          inputTokens: 0,
          outputTokens: 0,
          cacheReadTokens: 0,
          cacheWriteTokens: 0,
          count: 0,
          lastTs: 0
        };
      }
      var mr = out.byModel[mk];
      if (pKey === 'openrouter') mr.hasOr = true;
      else mr.hasDirect = true;
      mr.usd += ev.usd || 0;
      mr.tokens += ev.totalTokens || 0;
      mr.inputTokens += ev.inputTokens || 0;
      mr.outputTokens += ev.outputTokens || 0;
      mr.cacheReadTokens += ev.cacheReadTokens || 0;
      mr.cacheWriteTokens += cwEv;
      mr.count++;
      if ((ev.ts || 0) > mr.lastTs) mr.lastTs = ev.ts || 0;

      var ck = ev.chatId || 'unknown';
      if (!out.byChat[ck]) out.byChat[ck] = { chatId: ck, title: ev.chatTitle || 'Chat', usd: 0, tokens: 0, count: 0, rerunUsd: 0, lastTs: 0 };
      out.byChat[ck].usd += ev.usd || 0;
      out.byChat[ck].tokens += ev.totalTokens || 0;
      out.byChat[ck].count++;
      if (ev.isRerun) out.byChat[ck].rerunUsd += ev.usd || 0;
      if ((ev.ts || 0) > out.byChat[ck].lastTs) out.byChat[ck].lastTs = ev.ts || 0;
      if (ev.chatTitle && ev.chatTitle !== 'Chat') out.byChat[ck].title = ev.chatTitle;

      var dk = formatDateYmd(ev.ts);
      if (!out.byDay[dk]) out.byDay[dk] = { dateKey: dk, usd: 0, count: 0 };
      out.byDay[dk].usd += ev.usd || 0;
      out.byDay[dk].count++;

      out.matchedEvents.push(ev);
    });

    Object.keys(out.byDay).forEach(function (dk) {
      if (!out.peakDay || out.byDay[dk].usd > out.peakDay.usd) {
        out.peakDay = out.byDay[dk];
      }
    });

    out.matchedEvents.sort(function (a, b) { return (b.ts || 0) - (a.ts || 0); });
    return out;
  }

  function computeChartBuckets(granularity, groupMode, modelColorMap, yearInfo) {
    var now = new Date();
    var buckets = [];
    var byKey = {};
    var monthShort = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    var curYear = now.getFullYear();
    var curMonth = now.getMonth();

    function makeBucket(key, shortLabel, fullLabel, isCurrent) {
      var obj = {
        key: key,
        shortLabel: shortLabel,
        fullLabel: fullLabel,
        isCurrent: !!isCurrent,
        totalUsd: 0,
        count: 0,
        tokens: 0,
        byProvider: { anthropic: 0, openrouter: 0, google: 0, openai: 0, other: 0 },
        byModel: {},
        segments: {}
      };
      buckets.push(obj);
      byKey[key] = obj;
    }

    if (granularity === 'weekly') {
      var thisMon = getWeekStartDate(now.getTime());
      for (var wi = 11; wi >= 0; wi--) {
        var ws = new Date(thisMon.getFullYear(), thisMon.getMonth(), thisMon.getDate() - wi * 7);
        var we = new Date(ws.getFullYear(), ws.getMonth(), ws.getDate() + 6);
        var wk = formatDateYmd(ws.getTime());
        var isCurW = (wi === 0);
        var wShort = isCurW ? 'This Wk*' : (monthShort[ws.getMonth()] + ' ' + ws.getDate());
        var wFull = monthShort[ws.getMonth()] + ' ' + ws.getDate() + ' – ' + monthShort[we.getMonth()] + ' ' + we.getDate() + ', ' + we.getFullYear() + (isCurW ? ' (This week)' : '');
        makeBucket(wk, wShort, wFull, isCurW);
      }
    } else if (granularity === 'monthly') {
      for (var mi = 11; mi >= 0; mi--) {
        var md = new Date(curYear, curMonth - mi, 1);
        var mk = md.getFullYear() + '-' + String(md.getMonth() + 1).padStart(2, '0');
        var isCurM = (mi === 0);
        makeBucket(
          mk,
          isCurM ? (monthShort[md.getMonth()] + '*') : String(md.getMonth() + 1).padStart(2, '0'),
          monthShort[md.getMonth()] + ' ' + md.getFullYear() + (isCurM ? ' (in progress)' : ''),
          isCurM
        );
      }
    } else if (granularity === 'yearly') {
      var yr = selectedChartYear || curYear;
      for (var ym = 0; ym < 12; ym++) {
        var ymk = yr + '-' + String(ym + 1).padStart(2, '0');
        var isCurYm = (yr === curYear && ym === curMonth);
        makeBucket(
          ymk,
          monthShort[ym] + (isCurYm ? '*' : ''),
          monthShort[ym] + ' ' + yr + (isCurYm ? ' (in progress)' : ''),
          isCurYm
        );
      }
    } else if (granularity === 'alltime') {
      var yrsAsc = (yearInfo && yearInfo.years ? yearInfo.years.slice() : [curYear]).sort(function (a, b) { return a - b; });
      yrsAsc.forEach(function (y) {
        var isCurY = (y === curYear);
        makeBucket(String(y), String(y) + (isCurY ? '*' : ''), 'Year ' + y + (isCurY ? ' (in progress)' : ''), isCurY);
      });
    } else {
      for (var di = 13; di >= 0; di--) {
        var dd = new Date(curYear, curMonth, now.getDate() - di);
        var dk = formatDateYmd(dd.getTime());
        var isToday = (di === 0);
        makeBucket(dk, isToday ? 'Today*' : String(dd.getDate()).padStart(2, '0'), dk + (isToday ? ' (Today)' : ''), isToday);
      }
    }

    var provTotals = {};
    var modelTotals = {};
    events.forEach(function (ev) {
      if (!ev || !ev.ts) return;
      var k;
      if (granularity === 'weekly') k = formatDateYmd(getWeekStartDate(ev.ts).getTime());
      else if (granularity === 'monthly' || granularity === 'yearly') k = formatMonthYm(ev.ts);
      else if (granularity === 'alltime') k = String(new Date(ev.ts).getFullYear());
      else k = formatDateYmd(ev.ts);
      var b = byKey[k];
      if (!b) return;
      var pk = classifyEventProvider(ev);
      var mn = getEventModelKey(ev);
      var u = ev.usd || 0;
      b.totalUsd += u;
      b.count++;
      b.tokens += ev.totalTokens || 0;
      b.byProvider[pk] = (b.byProvider[pk] || 0) + u;
      b.byModel[mn] = (b.byModel[mn] || 0) + u;
      provTotals[pk] = (provTotals[pk] || 0) + u;
      modelTotals[mn] = (modelTotals[mn] || 0) + u;
    });

    /* Build clean, dynamic legend series (only shows active providers; top 6 models + Other if needed) */
    var series = [];
    if (groupMode === 'model') {
      var sortedModels = Object.keys(modelTotals).filter(function (m) { return modelTotals[m] > 0; }).sort(function (a, b) { return modelTotals[b] - modelTotals[a]; });
      var topModels = sortedModels.slice(0, 6);
      var hasOverflow = sortedModels.length > 6;
      var topSet = {};
      topModels.forEach(function (m) {
        topSet[m] = true;
        series.push({
          key: m,
          label: m,
          fullTitle: m,
          color: (modelColorMap && modelColorMap[m]) || MODEL_PALETTE[0]
        });
      });
      if (hasOverflow) {
        series.push({ key: '__other_models__', label: 'Other models', fullTitle: 'Other models', color: '#64748b' });
      }
      buckets.forEach(function (b) {
        Object.keys(b.byModel).forEach(function (m) {
          var v = b.byModel[m] || 0;
          if (v <= 0) return;
          var sk = topSet[m] ? m : '__other_models__';
          b.segments[sk] = (b.segments[sk] || 0) + v;
        });
      });
    } else {
      PROVIDER_ORDER.forEach(function (pk) {
        if ((provTotals[pk] || 0) > 0) {
          series.push({
            key: pk,
            label: PROVIDER_META[pk].short,
            fullTitle: PROVIDER_META[pk].label,
            color: PROVIDER_META[pk].color
          });
        }
      });
      if (!series.length) {
        ['anthropic', 'openrouter'].forEach(function (pk) {
          series.push({ key: pk, label: PROVIDER_META[pk].short, fullTitle: PROVIDER_META[pk].label, color: PROVIDER_META[pk].color });
        });
      }
      buckets.forEach(function (b) {
        series.forEach(function (s) {
          var v = b.byProvider[s.key] || 0;
          if (v > 0) b.segments[s.key] = v;
        });
      });
    }

    var capUsd = cfg.cap24hRedUsd || 3.5;
    if (granularity === 'weekly') capUsd = cfg.cap7dUsd || 15;
    else if (granularity === 'monthly' || granularity === 'yearly') capUsd = cfg.cap30dUsd || 60;
    else if (granularity === 'alltime') capUsd = (cfg.cap30dUsd || 60) * 12;

    var maxUsd = capUsd * 1.18;
    var overCapCount = 0;
    buckets.forEach(function (b) {
      if (b.totalUsd > maxUsd) maxUsd = b.totalUsd * 1.12;
      if (b.totalUsd > capUsd) overCapCount++;
    });
    if (maxUsd <= 0) maxUsd = 1;

    return {
      buckets: buckets,
      series: series,
      capUsd: capUsd,
      maxUsd: maxUsd,
      overCapCount: overCapCount
    };
  }

  /* Standard (5m) vs Extended (1h) Cache Advisor over rolling 7 days */
  function computeCacheAdvisor7d() {
    var cutoff = Date.now() - 7 * 86400000;
    var byChat = {};
    events.forEach(function (ev) {
      if (!ev || !ev.chatId || (ev.ts || 0) < cutoff) return;
      if (!byChat[ev.chatId]) byChat[ev.chatId] = [];
      byChat[ev.chatId].push(ev);
    });

    var misses5to60m = 0;
    var extraMissCostUsd = 0;
    var extra1hUpfrontUsd = 0;

    Object.keys(byChat).forEach(function (cid) {
      var list = byChat[cid].sort(function (a, b) { return (a.ts || 0) - (b.ts || 0); });
      for (var i = 1; i < list.length; i++) {
        var prev = list[i - 1];
        var cur = list[i];
        var gapMs = (cur.ts || 0) - (prev.ts || 0);
        if (gapMs > 300000 && gapMs <= 3600000) {
          var written = (cur.cacheWrite5mTokens || 0);
          if (written >= 10000) {
            misses5to60m++;
            var p = getPricingForModel(cur.model);
            /* Extra paid on a 5m cache rewrite (1.25x) vs what a warm cache read (0.1x) would have cost */
            extraMissCostUsd += (written / 1e6) * p.inp * (p.cw5 - p.cr);
            /* Upfront surcharge if previous turn had used 1h write (2.0x) instead of 5m write (1.25x) */
            var prevWritten = (prev.cacheWrite5mTokens || written);
            extra1hUpfrontUsd += (prevWritten / 1e6) * p.inp * (p.cw1h - p.cw5);
          }
        }
      }
    });

    return {
      misses: misses5to60m,
      extraCostUsd: extraMissCostUsd,
      netSavingsWith1hUsd: Math.max(0, extraMissCostUsd - extra1hUpfrontUsd)
    };
  }

  /* =====================================================================
     PROGRESSIVE ANTI-FATIGUE ALERTS + SOFT CONFIRM BANNER
     ===================================================================== */
  function showBurnWarningToast(severity, title, detail) {
    if (!cfg.alertsEnabled || Date.now() < (cfg.mutedUntil || 0)) return;
    ensureStyle();
    var t = document.getElementById(TOAST_ID);
    if (!t) {
      t = document.createElement('div');
      t.id = TOAST_ID;
      markUI(t);
      document.body.appendChild(t);
    }
    t.className = 'tm-um-toast ' + (severity === 'red' ? 'sev-red' : 'sev-amber') + ' show';
    t.innerHTML = '';

    var bodyDiv = document.createElement('div');
    bodyDiv.className = 'tm-um-toast-body';
    var strong = document.createElement('strong');
    strong.textContent = (severity === 'red' ? '🔥 ' : '⚠️ ') + title;
    var sub = document.createElement('div');
    sub.className = 'tm-um-toast-sub';
    sub.textContent = detail;
    bodyDiv.appendChild(strong);
    bodyDiv.appendChild(sub);

    var actDiv = document.createElement('div');
    actDiv.className = 'tm-um-toast-actions';
    var viewBtn = document.createElement('button');
    viewBtn.type = 'button';
    viewBtn.className = 'tm-um-mini-btn primary';
    viewBtn.textContent = 'View Usage';
    viewBtn.onclick = function (e) { e.stopPropagation(); t.classList.remove('show'); openDashboardModal(); };

    var muteBtn = document.createElement('button');
    muteBtn.type = 'button';
    muteBtn.className = 'tm-um-mini-btn';
    muteBtn.textContent = 'Mute 30m';
    muteBtn.onclick = function (e) {
      e.stopPropagation();
      cfg.mutedUntil = Date.now() + 1800000;
      saveCfg();
      t.classList.remove('show');
    };

    actDiv.appendChild(viewBtn);
    actDiv.appendChild(muteBtn);
    t.appendChild(bodyDiv);
    t.appendChild(actDiv);

    clearTimeout(t._fadeTimer);
    t._fadeTimer = setTimeout(function () {
      t.classList.remove('show');
    }, 6800);
  }

  function evaluateAlertsAfterReply(ev) {
    if (!ev) return;
    var s15 = computeRollingSummary(15 * 60000);
    var s24 = computeRollingSummary(24 * 3600000);
    var s7d = computeRollingSummary(7 * 86400000);
    var s30d = computeRollingSummary(30 * 86400000);

    var triggered = null;

    function checkCrossing(key, isOver, severity, title, detail) {
      if (isOver) {
        if (!alertState.activeCrossings[key]) {
          alertState.activeCrossings[key] = Date.now();
          if (!triggered || severity === 'red') {
            triggered = { severity: severity, title: title, detail: detail };
          }
        }
      } else if (alertState.activeCrossings[key]) {
        /* Rolling window dropped back below cap -> arm alert cleanly for future crossings */
        delete alertState.activeCrossings[key];
      }
    }

    /* 1. Single-reply spike / cache miss (per-reply so fires directly on that turn) */
    var cwTotal = (ev.cacheWrite5mTokens || 0) + (ev.cacheWrite1hTokens || 0);
    if (ev.usd >= cfg.replyRedUsd) {
      triggered = {
        severity: 'red',
        title: 'Heavy Single-Reply Spike (' + fmtMoneyPrimary(ev.usd) + ')',
        detail: ev.model + ' • ' + fmtTokens(ev.totalTokens) + ' tok (' + fmtUsd(ev.usd) + ' USD)'
      };
    } else if (ev.usd >= cfg.replyAmberUsd || (ev.isExistingThread && cwTotal > cfg.replyCacheWriteWarnTokens)) {
      triggered = {
        severity: 'amber',
        title: (ev.isExistingThread && cwTotal > cfg.replyCacheWriteWarnTokens)
          ? ('Cache Miss Rewrite (' + fmtTokens(cwTotal) + ' tok written)')
          : ('High Single-Reply Cost (' + fmtMoneyPrimary(ev.usd) + ')'),
        detail: ev.model + ' • ' + fmtMoneyWithSub(ev.usd)
      };
    }

    /* 2. Rolling 15m rapid burn (rerun guard) */
    checkCrossing(
      'burn15m',
      s15.usd >= cfg.burn15mUsd || s15.nonCachedTokens >= cfg.burn15mNonCachedTokens,
      'red',
      'Rapid 15-Min Burn (' + fmtMoneyPrimary(s15.usd) + ')',
      fmtTokens(s15.nonCachedTokens) + ' non-cached tokens across ' + s15.count + ' replies in 15m (' + fmtUsd(s15.usd) + ' USD)'
    );

    /* 3. Rolling 24h progressive caps */
    checkCrossing(
      'cap24h_red',
      s24.usd >= cfg.cap24hRedUsd,
      'red',
      'Rolling 24h Cap Reached (' + fmtMoneyPrimary(s24.usd) + ')',
      'Exceeded ' + fmtMoneyWithSub(cfg.cap24hRedUsd) + ' rolling 24h peak limit'
    );
    checkCrossing(
      'cap24h_amber',
      s24.usd >= cfg.cap24hAmberUsd,
      'amber',
      'Rolling 24h Pace Alert (' + fmtMoneyPrimary(s24.usd) + ')',
      'Crossed ' + fmtMoneyWithSub(cfg.cap24hAmberUsd) + ' rolling 24h pace threshold'
    );

    /* 4. Rolling 7d & 30d caps */
    checkCrossing(
      'cap7d',
      s7d.usd >= cfg.cap7dUsd,
      'amber',
      'Rolling 7-Day Cap Reached (' + fmtMoneyPrimary(s7d.usd) + ')',
      'Exceeded ' + fmtMoneyWithSub(cfg.cap7dUsd) + ' 7-day rolling budget'
    );
    checkCrossing(
      'cap30d',
      s30d.usd >= cfg.cap30dUsd,
      'red',
      'Rolling 30-Day Cap Reached (' + fmtMoneyPrimary(s30d.usd) + ')',
      'Exceeded ' + fmtMoneyWithSub(cfg.cap30dUsd) + ' 30-day rolling budget'
    );

    saveAlertState();
    if (triggered) {
      showBurnWarningToast(triggered.severity, triggered.title, triggered.detail);
    }
    updateSoftConfirmBanner(s24.usd);
  }

  /* =====================================================================
     UI: NATIVE "SPENDING" SIDEBAR BUTTON & FULL-PAGE DASHBOARD
     ===================================================================== */
  function escHtml(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  var css = [
    /* Sidebar button — adapts seamlessly between Expanded (icon + Spending text) and Compact (36x36 icon-only) */
    '#' + RAIL_BTN_ID + ' { position: relative; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 3px; width: 52px; min-height: 48px; padding: 6px 2px; border-radius: 10px; border: none; background: transparent; color: rgba(255,255,255,0.72); cursor: pointer; transition: background-color 0.14s, color 0.14s; margin: 2px auto; font-family: inherit; box-sizing: border-box; flex-shrink: 0; }',
    '#' + RAIL_BTN_ID + ':hover { background: rgba(255,255,255,0.16); color: #fff; }',
    '#' + RAIL_BTN_ID + '.active { background: rgba(255,255,255,0.2); color: #fff; }',
    '#' + RAIL_BTN_ID + '.compact { width: 36px; height: 36px; min-height: 36px; padding: 0; gap: 0; margin: 0 auto; }',
    '#' + RAIL_BTN_ID + '.compact .tm-um-rail-lbl { display: none !important; }',
    '#' + RAIL_BTN_ID + '.compact .tm-um-status-dot { top: 4px; right: 4px; width: 6px; height: 6px; }',
    '.tm-um-rail-lbl { font-size: 10px; font-weight: 500; line-height: 1.1; letter-spacing: -0.01em; white-space: nowrap; }',
    '.tm-um-status-dot { display: none; position: absolute; top: 5px; right: 9px; width: 7px; height: 7px; border-radius: 999px; box-shadow: 0 0 0 1.5px #18181b; }',
    '.tm-um-status-dot.amber { display: block; background: #fbbf24; }',
    '.tm-um-status-dot.red { display: block; background: #f87171; animation: tmUmPulse 1.4s infinite; }',
    'body:has(#' + PAGE_ID + ') #tm-rn-jump-top, body:has(#' + PAGE_ID + ') #tm-rn-jump-bot { display: none !important; }',
    '@keyframes tmUmPulse { 0%,100% { transform: scale(1); opacity: 1; } 50% { transform: scale(1.28); opacity: 0.75; } }',

    '#' + SOFT_CONFIRM_ID + ' { display: none; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; padding: 7px 11px; margin: 0 auto 6px auto; max-width: 820px; border-radius: 9px; background: rgba(127, 29, 29, 0.36); border: 1px solid rgba(248, 113, 113, 0.55); color: #fecaca; font-size: 11.5px; font-weight: 600; }',
    '#' + SOFT_CONFIRM_ID + '.show { display: flex; }',

    '.tm-um-toast { position: fixed; top: 58px; left: 50%; transform: translateX(-50%) translateY(-10px); z-index: 10050; display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 9px 13px; border-radius: 10px; background: #11141c; border: 1px solid rgba(251,191,36,0.6); color: #f4f4f5; font-size: 12px; box-shadow: 0 14px 36px rgba(0,0,0,0.82); opacity: 0; pointer-events: none; transition: opacity 0.25s ease, transform 0.25s ease; max-width: min(520px, 94vw); }',
    '.tm-um-toast.sev-red { border-color: rgba(248,113,113,0.75); background: #1d1115; }',
    '.tm-um-toast.show { opacity: 1; pointer-events: auto; transform: translateX(-50%) translateY(0); }',
    '.tm-um-toast-body { display: flex; flex-direction: column; gap: 2px; min-width: 0; }',
    '.tm-um-toast-sub { font-size: 11px; color: #9ca3af; }',
    '.tm-um-toast-actions { display: flex; gap: 5px; flex-shrink: 0; }',

    /* Buttons */
    '.tm-um-btn { padding: 7px 13px; border-radius: 8px; border: 1px solid rgba(255,255,255,0.14); background: #161a24; color: #e5e7eb; font-size: 12px; font-weight: 600; cursor: pointer; white-space: nowrap; transition: background-color 0.14s, border-color 0.14s; }',
    '.tm-um-btn:hover { background: #1f2533; border-color: rgba(255,255,255,0.24); }',
    '.tm-um-btn.blue { background: #3b82f6; border-color: #60a5fa; color: #fff; }',
    '.tm-um-btn.blue:hover { background: #2563eb; }',
    '.tm-um-mini-btn { padding: 5px 10px; border-radius: 7px; border: 1px solid rgba(255,255,255,0.14); background: #161a24; color: #d4d4d8; font-size: 11.5px; font-weight: 600; cursor: pointer; white-space: nowrap; transition: background-color 0.14s, border-color 0.14s; }',
    '.tm-um-mini-btn:hover { background: #222838; color: #fff; }',
    '.tm-um-mini-btn.primary { background: rgba(59,130,246,0.22); border-color: rgba(96,165,250,0.65); color: #bfdbfe; }',

    /* Full-Page Workspace View — dynamically tracks TypingMind sidebar width via --tm-um-left */
    '#' + PAGE_ID + ' { position: fixed; top: 0; right: 0; bottom: 0; left: var(--tm-um-left, 56px); z-index: 55; background: #0a0c10; display: flex; flex-direction: column; overflow: hidden; font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; color: #f3f4f6; border-left: 1px solid rgba(255,255,255,0.08); }',
    '@media (max-width: 767px) { #' + PAGE_ID + ' { left: 0 !important; z-index: 10070; border-left: none; } }',
    '.tm-um-shell { width: 100%; height: 100%; display: flex; flex-direction: column; overflow: hidden; }',
    '.tm-um-body { flex: 1 1 auto; overflow-y: auto; padding: 24px 28px 36px; }',
    '@media (max-width: 767px) { .tm-um-body { padding: 14px 14px 28px; } }',
    '.tm-um-inner { max-width: 1180px; margin: 0 auto; display: flex; flex-direction: column; gap: 16px; }',

    /* Editorial Top Header (mirrors tracker aesthetic) */
    '.tm-um-hero { display: flex; align-items: flex-start; justify-content: space-between; gap: 14px; flex-wrap: wrap; padding-bottom: 4px; }',
    '.tm-um-eyebrow { font-size: 11px; font-weight: 700; letter-spacing: 0.1em; text-transform: uppercase; color: #71717a; margin-bottom: 4px; }',
    '.tm-um-title { font-size: 24px; font-weight: 800; letter-spacing: -0.02em; color: #ffffff; line-height: 1.15; margin: 0; }',
    '.tm-um-subtitle { font-size: 12.5px; color: #9ca3af; margin-top: 5px; line-height: 1.4; }',
    '.tm-um-hero-actions { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }',

    /* Sub-Nav Bar */
    '.tm-um-navrow { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; padding-bottom: 6px; border-bottom: 1px solid rgba(255,255,255,0.08); }',
    '.tm-um-tabs { display: flex; gap: 6px; flex-wrap: wrap; }',
    '.tm-um-tab { padding: 6px 13px; border-radius: 8px; border: 1px solid rgba(255,255,255,0.1); background: #11141c; color: #9ca3af; font-size: 12.5px; font-weight: 600; cursor: pointer; }',
    '.tm-um-tab:hover { color: #f3f4f6; background: #181c27; }',
    '.tm-um-tab.active { background: rgba(59,130,246,0.18); border-color: rgba(96,165,250,0.6); color: #dbeafe; }',

    /* KPI Row */
    '.tm-um-kpi-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(215px, 1fr)); gap: 12px; }',
    '.tm-um-kpi { background: #11141c; border: 1px solid #1e2330; border-radius: 12px; padding: 15px 17px; display: flex; flex-direction: column; gap: 6px; }',
    '.tm-um-kpi-lbl { font-size: 12px; color: #9ca3af; font-weight: 500; }',
    '.tm-um-kpi-val { font-size: 26px; font-weight: 800; color: #ffffff; letter-spacing: -0.02em; font-variant-numeric: tabular-nums; line-height: 1.15; }',
    '.tm-um-kpi-val.blue { color: #60a5fa; }',
    '.tm-um-kpi-val.amber { color: #fbbf24; }',
    '.tm-um-kpi-val.emerald { color: #34d399; }',
    '.tm-um-kpi-sub { font-size: 11.5px; color: #71717a; line-height: 1.35; }',

    /* Two-column Dashboard Panels */
    '.tm-um-split-mid { display: grid; grid-template-columns: minmax(310px, 0.92fr) minmax(360px, 1.25fr); gap: 14px; align-items: stretch; }',
    '.tm-um-split-bot { display: grid; grid-template-columns: minmax(340px, 1.18fr) minmax(300px, 0.92fr); gap: 14px; align-items: start; }',
    '@media (max-width: 960px) { .tm-um-split-mid, .tm-um-split-bot { grid-template-columns: 1fr; } }',

    '.tm-um-panel { background: #11141c; border: 1px solid #1e2330; border-radius: 12px; padding: 17px 19px; display: flex; flex-direction: column; gap: 12px; }',
    '.tm-um-panel-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; flex-wrap: wrap; }',
    '.tm-um-panel-title { font-size: 15px; font-weight: 700; color: #ffffff; line-height: 1.25; }',
    '.tm-um-panel-sub { font-size: 12px; color: #71717a; margin-top: 2px; }',

    /* Interactive Cap Sliders & Pace Bars */
    '.tm-um-slider-row { display: flex; flex-direction: column; gap: 5px; }',
    '.tm-um-slider-top { display: flex; justify-content: space-between; align-items: baseline; font-size: 12.5px; color: #d1d5db; }',
    '.tm-um-slider { width: 100%; accent-color: #3b82f6; cursor: pointer; height: 5px; }',
    '.tm-um-pace-block { display: flex; flex-direction: column; gap: 5px; padding-top: 6px; border-top: 1px solid rgba(255,255,255,0.06); }',
    '.tm-um-pace-top { display: flex; justify-content: space-between; align-items: baseline; font-size: 12.5px; gap: 8px; flex-wrap: wrap; }',
    '.tm-um-pace-foot { display: flex; justify-content: space-between; align-items: baseline; font-size: 11px; color: #71717a; gap: 8px; flex-wrap: wrap; }',
    '.tm-um-bar-bg { height: 8px; border-radius: 999px; background: #1c202c; overflow: hidden; }',
    '.tm-um-bar-fill { height: 100%; border-radius: 999px; background: #3b82f6; transition: width 0.2s ease; }',
    '.tm-um-bar-fill.amber { background: #f59e0b; }',
    '.tm-um-bar-fill.red { background: #ef4444; }',

    /* Stacked Provider Bar Chart */
    '.tm-um-legend { display: flex; gap: 12px; flex-wrap: wrap; align-items: center; font-size: 11.5px; color: #9ca3af; }',
    '.tm-um-legend-item { display: inline-flex; align-items: center; gap: 5px; }',
    '.tm-um-dot { width: 8px; height: 8px; border-radius: 2px; display: inline-block; flex-shrink: 0; }',
    '.tm-um-dot.round { border-radius: 999px; }',
    '.tm-um-chart-wrap { position: relative; display: flex; gap: 10px; height: 196px; padding-top: 14px; padding-bottom: 22px; box-sizing: border-box; user-select: none; }',
    '.tm-um-chart-yaxis { display: flex; flex-direction: column; justify-content: space-between; align-items: flex-end; font-size: 10.5px; color: #6b7280; padding-bottom: 2px; min-width: 46px; font-variant-numeric: tabular-nums; }',
    '.tm-um-chart-plot { position: relative; flex: 1 1 auto; display: flex; align-items: flex-end; gap: 6px; border-bottom: 1px solid #1e2330; padding: 0 4px; }',
    '.tm-um-chart-capline { position: absolute; left: 0; right: 0; border-top: 1.5px dashed rgba(239,68,68,0.75); pointer-events: none; z-index: 3; }',
    '.tm-um-chart-caplbl { position: absolute; right: 2px; top: -15px; font-size: 10px; font-weight: 700; color: #f87171; background: rgba(17,20,28,0.88); padding: 0 4px; border-radius: 4px; }',
    '.tm-um-bar-col { flex: 1 1 0; height: 100%; display: flex; flex-direction: column; justify-content: flex-end; align-items: center; position: relative; cursor: pointer; border-radius: 5px 5px 0 0; transition: background-color 0.12s; }',
    '.tm-um-bar-col:hover { background: rgba(255,255,255,0.04); }',
    '.tm-um-bar-col.selected { background: rgba(59,130,246,0.14); }',
    '.tm-um-bar-stack { width: 72%; max-width: 30px; min-width: 8px; display: flex; flex-direction: column-reverse; border-radius: 4px 4px 0 0; overflow: hidden; z-index: 2; }',
    '.tm-um-bar-xlbl { position: absolute; bottom: -20px; font-size: 10px; color: #71717a; white-space: nowrap; font-variant-numeric: tabular-nums; }',
    '.tm-um-bar-col.selected .tm-um-bar-xlbl, .tm-um-bar-col.current .tm-um-bar-xlbl { color: #e5e7eb; font-weight: 700; }',
    '.tm-um-chart-inspect { background: #0d1017; border: 1px solid #1e2330; border-radius: 8px; padding: 9px 12px; font-size: 12px; color: #d1d5db; display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; }',

    /* Provider / Model Sub-Cards (2-col grid matching screenshot) */
    '.tm-um-subgrid { display: grid; grid-template-columns: repeat(auto-fit, minmax(230px, 1fr)); gap: 10px; }',
    '.tm-um-subcard { background: #0d1017; border: 1px solid #1e2330; border-radius: 10px; padding: 12px 13px; display: flex; flex-direction: column; gap: 7px; }',
    '.tm-um-subcard-top { display: flex; justify-content: space-between; align-items: center; gap: 8px; font-size: 13px; font-weight: 700; color: #f3f4f6; }',
    '.tm-um-subcard-desc { font-size: 11.5px; color: #9ca3af; line-height: 1.4; }',
    '.tm-um-subcard-foot { display: flex; justify-content: space-between; font-size: 11px; color: #6b7280; margin-top: 2px; }',

    /* Token Split Stacked Visual Bar */
    '.tm-um-tok-bar { height: 9px; border-radius: 999px; background: #1c202c; display: flex; overflow: hidden; }',
    '.tm-um-advisor { background: rgba(59,130,246,0.1); border: 1px solid rgba(59,130,246,0.32); border-radius: 10px; padding: 12px 14px; font-size: 12.5px; color: #dbeafe; line-height: 1.5; }',
    '.tm-um-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 10px 13px; border-radius: 9px; background: #0d1017; border: 1px solid #1e2330; font-size: 12.5px; flex-wrap: wrap; }',
    '.tm-um-input { background: #0a0c10; color: #f4f4f5; border: 1px solid #272d3d; border-radius: 7px; padding: 7px 10px; font-size: 12.5px; width: 100%; box-sizing: border-box; }',
    '.tm-um-set-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 10px; }'
  ].join('\n');

  function ensureStyle() {
    if (!document.head || document.getElementById(STYLE_ID)) return;
    var s = document.createElement('style');
    s.id = STYLE_ID;
    s.textContent = css;
    markUI(s);
    document.head.appendChild(s);
  }

  function getBurnSeverityNow() {
    var s15 = computeRollingSummary(15 * 60000);
    var s24 = computeRollingSummary(24 * 3600000);
    if (s24.usd >= cfg.cap24hRedUsd || s15.usd >= cfg.burn15mUsd || s15.nonCachedTokens >= cfg.burn15mNonCachedTokens) return 'red';
    if (s24.usd >= cfg.cap24hAmberUsd) return 'amber';
    return 'ok';
  }

  /* =====================================================================
     DYNAMIC SIDEBAR WIDTH & COMPACT-MODE TRACKING
     ===================================================================== */
  function computeWorkspaceLeftPx() {
    if (window.innerWidth < 768) return 0;
    var left = 50;
    var wsBar = document.querySelector('[data-element-id="workspace-bar"]');
    if (wsBar) {
      var wr = wsBar.getBoundingClientRect();
      if (wr && wr.right > 20 && wr.right < 140) left = Math.round(wr.right);
    }
    var mainEl = document.querySelector('main');
    if (mainEl) {
      var mr = mainEl.getBoundingClientRect();
      if (mr && mr.left >= left && mr.left < window.innerWidth * 0.65) {
        left = Math.round(mr.left);
      }
    }
    var navSide = document.querySelector('[data-element-id="nav-sidebar-container"]');
    if (navSide) {
      var st = window.getComputedStyle(navSide);
      var sr = navSide.getBoundingClientRect();
      if (st.display !== 'none' && parseFloat(st.opacity || '1') > 0.1 && sr.right > left && sr.right < window.innerWidth * 0.65) {
        left = Math.round(sr.right);
      }
    }
    return left;
  }

  function syncPageLeftPosition() {
    var pg = document.getElementById(PAGE_ID);
    if (!pg) return;
    var leftPx = computeWorkspaceLeftPx();
    document.documentElement.style.setProperty('--tm-um-left', leftPx + 'px');
  }

  function startSmoothLeftTrack(durationMs) {
    if (!document.getElementById(PAGE_ID)) return;
    if (sidebarTrackRaf) cancelAnimationFrame(sidebarTrackRaf);
    var endAt = Date.now() + (durationMs || 420);
    function tick() {
      if (!document.getElementById(PAGE_ID)) { sidebarTrackRaf = 0; return; }
      syncPageLeftPosition();
      if (Date.now() < endAt) {
        sidebarTrackRaf = requestAnimationFrame(tick);
      } else {
        sidebarTrackRaf = 0;
      }
    }
    sidebarTrackRaf = requestAnimationFrame(tick);
  }

  function attachPageLayoutObservers() {
    detachPageLayoutObservers();
    syncPageLeftPosition();
    if (typeof ResizeObserver === 'function') {
      pageLayoutRO = new ResizeObserver(function () { syncPageLeftPosition(); });
      var mainEl = document.querySelector('main');
      var navSide = document.querySelector('[data-element-id="nav-sidebar-container"]');
      var wsBar = document.querySelector('[data-element-id="workspace-bar"]');
      if (mainEl) pageLayoutRO.observe(mainEl);
      if (navSide) pageLayoutRO.observe(navSide);
      if (wsBar) pageLayoutRO.observe(wsBar);
    }
    window.addEventListener('resize', syncPageLeftPosition);
  }

  function detachPageLayoutObservers() {
    if (pageLayoutRO) {
      try { pageLayoutRO.disconnect(); } catch (e) {}
      pageLayoutRO = null;
    }
    if (sidebarTrackRaf) {
      cancelAnimationFrame(sidebarTrackRaf);
      sidebarTrackRaf = 0;
    }
    window.removeEventListener('resize', syncPageLeftPosition);
  }

  function closeSpendingPage() {
    var pg = document.getElementById(PAGE_ID);
    if (pg) pg.remove();
    detachPageLayoutObservers();
    var btn = document.getElementById(RAIL_BTN_ID);
    if (btn) btn.classList.remove('active');
  }

  function syncRailButtonCompactMode(btn, wsBar, refBtn) {
    if (!btn) return;
    var isCompact = false;
    var sibling = refBtn || (wsBar && wsBar.querySelector('[data-element-id="workspace-tab-models"], [data-element-id="workspace-tab-agents"], [data-element-id="workspace-tab-settings"]'));
    if (sibling) {
      var sr = sibling.getBoundingClientRect();
      var txt = (sibling.innerText || '').trim();
      if ((sr.height > 0 && sr.height <= 42) || !txt) {
        isCompact = true;
      }
    } else if (wsBar) {
      var wr = wsBar.getBoundingClientRect();
      if (wr.width > 0 && wr.width <= 54) isCompact = true;
    }
    btn.classList.toggle('compact', isCompact);
  }

  function mountLeftSidebarButton() {
    if (!moduleEnabled || !document.body) return;
    ensureStyle();
    var wsBar = document.querySelector('[data-element-id="workspace-bar"]');
    if (!wsBar) return;

    var btn = document.getElementById(RAIL_BTN_ID);
    if (!btn) {
      btn = document.createElement('button');
      btn.id = RAIL_BTN_ID;
      btn.type = 'button';
      btn.title = 'Spending & API Usage';
      btn.setAttribute('aria-label', 'Spending');
      btn.innerHTML =
        '<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round">' +
        '<circle cx="12" cy="12" r="9"/><path d="M14.8 9.2c-.4-.9-1.4-1.5-2.8-1.5-1.6 0-2.7.8-2.7 2 0 2.5 5.6 1.2 5.6 4.1 0 1.3-1.2 2.2-2.9 2.2-1.5 0-2.6-.7-3-1.6"/><path d="M12 6v12"/>' +
        '</svg><span class="tm-um-rail-lbl">Spending</span><span class="tm-um-status-dot"></span>';
      markUI(btn);
      btn.onclick = function (e) {
        e.stopPropagation();
        if (document.getElementById(PAGE_ID)) closeSpendingPage();
        else openDashboardModal();
      };
    }

    var modelsBtn = wsBar.querySelector('[data-element-id="workspace-tab-models"], [data-element-id="workspace-tab-settings"]');
    if (modelsBtn && modelsBtn.parentElement) {
      if (btn.parentElement !== modelsBtn.parentElement) {
        modelsBtn.parentElement.insertBefore(btn, modelsBtn.nextSibling);
      }
    } else if (btn.parentElement !== wsBar) {
      wsBar.appendChild(btn);
    }

    syncRailButtonCompactMode(btn, wsBar, modelsBtn);

    if (!wsBarRO && typeof ResizeObserver === 'function') {
      wsBarRO = new ResizeObserver(function () {
        var b = document.getElementById(RAIL_BTN_ID);
        var wb = document.querySelector('[data-element-id="workspace-bar"]');
        if (b && wb) syncRailButtonCompactMode(b, wb, null);
      });
      wsBarRO.observe(wsBar);
    }

    if (document.getElementById(PAGE_ID)) btn.classList.add('active');
    else btn.classList.remove('active');
  }

  function updateSoftConfirmBanner(usd24h) {
    var existing = document.getElementById(SOFT_CONFIRM_ID);
    var overCap = cfg.softConfirm24h && (usd24h >= cfg.cap24hRedUsd) && Date.now() >= (cfg.softConfirmBypassUntil || 0);
    if (!overCap) {
      if (existing) existing.classList.remove('show');
      return;
    }
    var endPart = document.querySelector('[data-element-id="chat-space-end-part"]');
    if (!endPart) return;
    if (!existing) {
      existing = document.createElement('div');
      existing.id = SOFT_CONFIRM_ID;
      markUI(existing);
      endPart.insertBefore(existing, endPart.firstChild);
    }
    existing.className = 'show';
    existing.innerHTML = '';
    var txt = document.createElement('span');
    txt.textContent = '🛑 Rolling 24h cap reached: ' + fmtMoneyWithSub(usd24h) + ' / ' + fmtMoneyPrimary(cfg.cap24hRedUsd);
    var actions = document.createElement('div');
    actions.style.cssText = 'display:flex;gap:6px;';
    var contBtn = document.createElement('button');
    contBtn.type = 'button';
    contBtn.className = 'tm-um-mini-btn';
    contBtn.textContent = 'Continue Anyway (2h)';
    contBtn.onclick = function () {
      cfg.softConfirmBypassUntil = Date.now() + 7200000;
      saveCfg();
      existing.classList.remove('show');
    };
    var viewBtn = document.createElement('button');
    viewBtn.type = 'button';
    viewBtn.className = 'tm-um-mini-btn primary';
    viewBtn.textContent = 'Spending';
    viewBtn.onclick = function () { openDashboardModal(); };
    actions.appendChild(contBtn);
    actions.appendChild(viewBtn);
    existing.appendChild(txt);
    existing.appendChild(actions);
  }

  function updateRailBadgeAndHub() {
    mountLeftSidebarButton();
    var s24 = computeRollingSummary(24 * 3600000);
    var sev = getBurnSeverityNow();
    var btn = document.getElementById(RAIL_BTN_ID);
    if (btn) {
      var dot = btn.querySelector('.tm-um-status-dot');
      if (dot) {
        dot.className = 'tm-um-status-dot' + (sev === 'red' ? ' red' : (sev === 'amber' ? ' amber' : ''));
      }
      btn.title = 'Spending • Rolling 24h: ' + fmtMoneyWithSub(s24.usd);
    }
    updateSoftConfirmBanner(s24.usd);
  }

  /* Track Regenerate clicks + ONLY close Spending page on real navigation tabs (NEVER when toggling sidebar open/close!) */
  var CLOSE_ON_TAB_IDS = {
    'workspace-tab-chat': 1,
    'workspace-tab-chats': 1,
    'workspace-tab-agents': 1,
    'workspace-tab-prompts': 1,
    'workspace-tab-plugins': 1,
    'workspace-tab-models': 1,
    'workspace-tab-kb': 1,
    'workspace-tab-knowledge': 1,
    'workspace-tab-teams': 1,
    'workspace-tab-settings': 1,
    'new-chat-button-in-side-bar': 1
  };
  var SIDEBAR_TOGGLE_IDS = {
    'sidebar-close-button': 1,
    'workspace-logo-button-compact': 1,
    'workspace-logo-button': 1,
    'open-sidebar-button': 1,
    'show-open-sidebar-button': 1
  };

  document.addEventListener('click', function (e) {
    if (!moduleEnabled) return;
    var btn = e.target && e.target.closest ? e.target.closest('button, a') : null;
    if (!btn) return;
    var did = (btn.getAttribute('data-element-id') || '').trim();

    if (btn.id !== RAIL_BTN_ID && document.getElementById(PAGE_ID)) {
      if (SIDEBAR_TOGGLE_IDS[did]) {
        /* Sidebar is opening or closing — keep Spending open and smoothly slide it to match! */
        startSmoothLeftTrack(420);
        setTimeout(function () {
          var rb = document.getElementById(RAIL_BTN_ID);
          var wb = document.querySelector('[data-element-id="workspace-bar"]');
          if (rb && wb) syncRailButtonCompactMode(rb, wb, null);
        }, 120);
        return;
      }
      if (CLOSE_ON_TAB_IDS[did] || (did.indexOf('workspace-tab-') === 0 && did !== 'workspace-tab-search-chats')) {
        closeSpendingPage();
        return;
      }
      /* Clicking an actual chat item in the sidebar list navigates to that chat -> close Spending */
      if (btn.closest('[data-element-id="sidebar-middle-part"]')) {
        var href = btn.getAttribute('href') || '';
        if (href.indexOf('#chat=') !== -1 || btn.getAttribute('data-chat-id') || did.indexOf('chat-item') !== -1) {
          closeSpendingPage();
          return;
        }
      }
      /* Any other click inside the left workspace rail or sidebar (e.g. collapse/expand/compact toggle) keeps Spending open & smoothly tracks its edge */
      if (btn.closest('[data-element-id="workspace-bar"], [data-element-id="nav-container"]')) {
        startSmoothLeftTrack(420);
        setTimeout(function () {
          var rb2 = document.getElementById(RAIL_BTN_ID);
          var wb2 = document.querySelector('[data-element-id="workspace-bar"]');
          if (rb2 && wb2) syncRailButtonCompactMode(rb2, wb2, null);
        }, 120);
        return;
      }
    } else if (SIDEBAR_TOGGLE_IDS[did]) {
      setTimeout(function () {
        var rb = document.getElementById(RAIL_BTN_ID);
        var wb = document.querySelector('[data-element-id="workspace-bar"]');
        if (rb && wb) syncRailButtonCompactMode(rb, wb, null);
      }, 120);
    }

    if (btn.closest('[data-tm-ui="1"]')) return;
    var label = ((btn.getAttribute('aria-label') || '') + ' ' + (btn.title || '') + ' ' + (btn.textContent || '')).toLowerCase();
    var lowDid = did.toLowerCase();
    if (lowDid.indexOf('regenerate') !== -1 || /\b(?:regenerate|retry)\b/.test(label)) {
      lastRegenClickAt = Date.now();
    }
  }, true);

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && document.getElementById(PAGE_ID)) {
      closeSpendingPage();
    }
  });

  /* =====================================================================
     FULL-PAGE SPENDING DASHBOARD (High-Contrast Tracker Layout)
     ===================================================================== */
  function openDashboardModal(initialTab) {
    if (initialTab) activeDashboardTab = initialTab;
    ensureStyle();
    renderDashboardModal();
    attachPageLayoutObservers();
    /* Full all-chats scan runs lazily ONLY when you open Spending! */
    syncAllChatsFromIDB(false, function () {
      if (document.getElementById(PAGE_ID)) renderDashboardModal();
    });
    if (cfg.orSyncEnabled && cfg.orApiKey) {
      fetchOpenRouterLiveStats(false, function () {
        if (document.getElementById(PAGE_ID)) renderDashboardModal();
      });
    }
  }

  function renderDashboardModal() {
    var page = document.getElementById(PAGE_ID);
    var prevScrollTop = 0;
    if (!page) {
      page = document.createElement('div');
      page.id = PAGE_ID;
      markUI(page);
      document.body.appendChild(page);
    } else {
      var prevBody = page.querySelector('.tm-um-body');
      if (prevBody) prevScrollTop = prevBody.scrollTop || 0;
    }
    syncPageLeftPosition();

    var railBtn = document.getElementById(RAIL_BTN_ID);
    if (railBtn) railBtn.classList.add('active');

    var rangeMsMap = { '15m': 15 * 60000, '24h': 24 * 3600000, '7d': 7 * 86400000, '30d': 30 * 86400000, 'all': 0 };
    var rangeLabelMap = { '15m': '15m', '24h': '24h', '7d': '7d', '30d': '30d', 'all': 'All Time' };
    var summary = computeRollingSummary(rangeMsMap[activeRange] || 0);
    var s15 = computeRollingSummary(15 * 60000);
    var s24 = computeRollingSummary(24 * 3600000);
    var s7d = computeRollingSummary(7 * 86400000);
    var s30d = computeRollingSummary(30 * 86400000);
    var sAll = computeRollingSummary(0);
    var advisor = computeCacheAdvisor7d();

    var shell = document.createElement('div');
    shell.className = 'tm-um-shell';

    var bodyScroll = document.createElement('div');
    bodyScroll.className = 'tm-um-body';
    var inner = document.createElement('div');
    inner.className = 'tm-um-inner';
    bodyScroll.appendChild(inner);

    /* 1. Editorial Hero Header */
    var hero = document.createElement('div');
    hero.className = 'tm-um-hero';
    var heroLeft = document.createElement('div');
    var totalChatsTracked = Object.keys(sAll.byChat).length;
    heroLeft.innerHTML =
      '<div class="tm-um-eyebrow">TYPINGMIND · CLAUDE API · OPENROUTER</div>' +
      '<h1 class="tm-um-title">API Spend &amp; Token Budget Tracker</h1>' +
      '<div class="tm-um-subtitle">' +
      (cfg.currencyMode === 'AUD'
        ? ('Landed AUD active (FX ' + cfg.fxRate + ' · GST ' + cfg.gstPct + '% · Card Fee ' + cfg.cardFeePct + '%)')
        : 'Raw USD display active') +
      ' · ' + sAll.count + ' tracked replies across ' + totalChatsTracked + ' threads.</div>';

    var heroRight = document.createElement('div');
    heroRight.className = 'tm-um-hero-actions';

    var currToggle = document.createElement('button');
    currToggle.type = 'button';
    currToggle.className = 'tm-um-btn blue';
    currToggle.textContent = cfg.currencyMode === 'AUD' ? '🇦🇺 AUD Landed' : '🇺🇸 USD Raw';
    currToggle.onclick = function () {
      cfg.currencyMode = cfg.currencyMode === 'AUD' ? 'USD' : 'AUD';
      saveCfg();
      updateRailBadgeAndHub();
      renderDashboardModal();
    };

    var syncBtn = document.createElement('button');
    syncBtn.type = 'button';
    syncBtn.className = 'tm-um-btn';
    syncBtn.textContent = '↻ Rescan Chats';
    syncBtn.onclick = function () {
      syncBtn.textContent = '⏳ Scanning...';
      syncAllChatsFromIDB(true, function () {
        if (cfg.orSyncEnabled && cfg.orApiKey) {
          fetchOpenRouterLiveStats(true, function () { renderDashboardModal(); });
        } else {
          renderDashboardModal();
        }
      });
    };

    var closeB = document.createElement('button');
    closeB.type = 'button';
    closeB.className = 'tm-um-btn';
    closeB.textContent = '← Back to Chat';
    closeB.onclick = function () { closeSpendingPage(); };

    heroRight.appendChild(currToggle);
    heroRight.appendChild(syncBtn);
    heroRight.appendChild(closeB);
    hero.appendChild(heroLeft);
    hero.appendChild(heroRight);
    inner.appendChild(hero);

    /* 2. Sub-Navigation Tabs + Timeframe Selector */
    var navRow = document.createElement('div');
    navRow.className = 'tm-um-navrow';
    var leftTabs = document.createElement('div');
    leftTabs.className = 'tm-um-tabs';
    [
      { id: 'overview', label: 'Overview' },
      { id: 'threads', label: 'Top Threads (' + Object.keys(summary.byChat).length + ')' },
      { id: 'log', label: 'Recent Log' },
      { id: 'settings', label: 'Settings & Sync' }
    ].forEach(function (tb) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'tm-um-tab' + (activeDashboardTab === tb.id ? ' active' : '');
      b.textContent = tb.label;
      b.onclick = function () { activeDashboardTab = tb.id; renderDashboardModal(); };
      leftTabs.appendChild(b);
    });
    navRow.appendChild(leftTabs);

    if (activeDashboardTab !== 'settings') {
      var rightRanges = document.createElement('div');
      rightRanges.style.cssText = 'display:flex;gap:5px;flex-wrap:wrap;';
      [
        { id: '15m', label: '15m' },
        { id: '24h', label: '24h' },
        { id: '7d', label: '7d' },
        { id: '30d', label: '30d' },
        { id: 'all', label: 'All' }
      ].forEach(function (rg) {
        var rb = document.createElement('button');
        rb.type = 'button';
        rb.className = 'tm-um-mini-btn' + (activeRange === rg.id ? ' primary' : '');
        rb.textContent = rg.label;
        rb.onclick = function () { activeRange = rg.id; renderDashboardModal(); };
        rightRanges.appendChild(rb);
      });
      navRow.appendChild(rightRanges);
    }
    inner.appendChild(navRow);

    /* =================================================================
       TAB 1: OVERVIEW (Mirrors Tracker Layout)
       ================================================================= */
    if (activeDashboardTab === 'overview') {
      var rerunPct = summary.usd > 0 ? Math.round((summary.rerunUsd / summary.usd) * 100) : 0;
      var cacheTotalPrompt = summary.inputTokens + summary.cacheReadTokens + summary.cacheWrite5mTokens + summary.cacheWrite1hTokens;
      var cacheHitPct = cacheTotalPrompt > 0 ? Math.round((summary.cacheReadTokens / cacheTotalPrompt) * 100) : 0;
      var activeDays30 = Math.max(1, Object.keys(s30d.byDay).length);
      var avgDaily30Usd = s30d.usd / 30;
      var peakDay = summary.peakDay || s30d.peakDay || sAll.peakDay;

      /* Row 1: 4 High-Contrast KPI Cards */
      var kpiGrid = document.createElement('div');
      kpiGrid.className = 'tm-um-kpi-grid';
      kpiGrid.innerHTML =
        '<div class="tm-um-kpi">' +
          '<div class="tm-um-kpi-lbl">API Spend (' + rangeLabelMap[activeRange] + ')</div>' +
          '<div class="tm-um-kpi-val">' + fmtMoneyPrimary(summary.usd) + '</div>' +
          '<div class="tm-um-kpi-sub">' + fmtUsd(summary.usd) + ' USD · ' + summary.count + ' replies · ' + fmtTokens(summary.totalTokens) + ' tok</div>' +
        '</div>' +
        '<div class="tm-um-kpi">' +
          '<div class="tm-um-kpi-lbl">Rolling 30d Pace</div>' +
          '<div class="tm-um-kpi-val blue">' + fmtMoneyPrimary(s30d.usd) + '</div>' +
          '<div class="tm-um-kpi-sub">24h: ' + fmtMoneyPrimary(s24.usd) + ' · Avg ' + fmtMoneyPrimary(avgDaily30Usd) + '/day (' + activeDays30 + ' active d)</div>' +
        '</div>' +
        '<div class="tm-um-kpi">' +
          '<div class="tm-um-kpi-lbl">Reruns &amp; Cache Savings</div>' +
          '<div class="tm-um-kpi-val">' + rerunPct + '% <span style="font-size:14px;font-weight:600;color:#9ca3af;">reruns</span></div>' +
          '<div class="tm-um-kpi-sub">' + fmtMoneyPrimary(summary.rerunUsd) + ' reruns · ' + cacheHitPct + '% cache hit (saved ~' + fmtMoneyPrimary(summary.cacheSavingsUsd) + ')</div>' +
        '</div>' +
        '<div class="tm-um-kpi">' +
          '<div class="tm-um-kpi-lbl">Peak Usage Day</div>' +
          '<div class="tm-um-kpi-val amber">' + (peakDay ? fmtMoneyPrimary(peakDay.usd) : fmtMoneyPrimary(0)) + '</div>' +
          '<div class="tm-um-kpi-sub">' + (peakDay ? (peakDay.dateKey + ' (' + peakDay.count + ' replies)') : 'No data yet') + ' · 15m burn: ' + fmtMoneyPrimary(s15.usd) + '</div>' +
        '</div>';
      inner.appendChild(kpiGrid);

      /* Row 2: Two-Column Mid Section (Left: Budget & Pace Sliders | Right: Stacked Provider Bar Chart) */
      var midGrid = document.createElement('div');
      midGrid.className = 'tm-um-split-mid';

      /* LEFT PANEL: Rolling Budget & Pace (with interactive sliders + AUD Landed toggle!) */
      var pacePanel = document.createElement('div');
      pacePanel.className = 'tm-um-panel';
      var paceHead = document.createElement('div');
      paceHead.className = 'tm-um-panel-head';
      paceHead.innerHTML = '<div><div class="tm-um-panel-title">Rolling Budget &amp; Pace</div><div class="tm-um-panel-sub">Claude API + OpenRouter live rolling windows</div></div>';
      pacePanel.appendChild(paceHead);

      function addCapSlider(label, cfgKey, minVal, maxVal, stepVal, suffix) {
        var wrap = document.createElement('div');
        wrap.className = 'tm-um-slider-row';
        var top = document.createElement('div');
        top.className = 'tm-um-slider-top';
        var lblSpan = document.createElement('span');
        lblSpan.textContent = label;
        var valStrong = document.createElement('strong');
        valStrong.style.color = '#ffffff';
        valStrong.textContent = fmtMoneyPrimary(cfg[cfgKey]) + suffix + (cfg.currencyMode === 'AUD' ? (' (' + fmtUsd(cfg[cfgKey]) + ')') : '');
        top.appendChild(lblSpan);
        top.appendChild(valStrong);

        var slider = document.createElement('input');
        slider.type = 'range';
        slider.className = 'tm-um-slider';
        slider.min = String(minVal);
        slider.max = String(maxVal);
        slider.step = String(stepVal);
        slider.value = String(cfg[cfgKey]);
        slider.oninput = function () {
          var v = parseFloat(slider.value) || minVal;
          cfg[cfgKey] = v;
          valStrong.textContent = fmtMoneyPrimary(v) + suffix + (cfg.currencyMode === 'AUD' ? (' (' + fmtUsd(v) + ')') : '');
        };
        slider.onchange = function () {
          cfg[cfgKey] = parseFloat(slider.value) || minVal;
          saveCfg();
          updateRailBadgeAndHub();
          renderDashboardModal();
        };
        wrap.appendChild(top);
        wrap.appendChild(slider);
        pacePanel.appendChild(wrap);
      }

      addCapSlider('Rolling 24h Peak Cap', 'cap24hRedUsd', 0.5, 15, 0.25, '/24h');
      addCapSlider('Rolling 7-Day Cap', 'cap7dUsd', 2, 60, 1, '/7d');
      addCapSlider('Rolling 30-Day Cap', 'cap30dUsd', 10, 250, 5, '/30d');

      var landedChkWrap = document.createElement('label');
      landedChkWrap.style.cssText = 'display:inline-flex;align-items:center;gap:7px;font-size:12px;color:#d1d5db;cursor:pointer;margin-top:2px;';
      var landedChk = document.createElement('input');
      landedChk.type = 'checkbox';
      landedChk.checked = (cfg.currencyMode === 'AUD');
      landedChk.style.accentColor = '#3b82f6';
      landedChk.onchange = function () {
        cfg.currencyMode = landedChk.checked ? 'AUD' : 'USD';
        saveCfg();
        updateRailBadgeAndHub();
        renderDashboardModal();
      };
      landedChkWrap.appendChild(landedChk);
      landedChkWrap.appendChild(document.createTextNode('Include AUD Landed FX (' + cfg.fxRate + ') + GST (' + cfg.gstPct + '%) + Fee (' + cfg.cardFeePct + '%)'));
      pacePanel.appendChild(landedChkWrap);

      function addPaceBar(title, sumObj, warnUsd, maxUsd) {
        var cur = sumObj.usd;
        var pct = maxUsd > 0 ? Math.round((cur / maxUsd) * 100) : 0;
        var fillPct = Math.min(100, pct);
        var isOver = cur >= maxUsd;
        var isWarn = !isOver && cur >= warnUsd;
        var cls = isOver ? 'red' : (isWarn ? 'amber' : '');
        var valColor = isOver ? '#f87171' : (isWarn ? '#fbbf24' : '#e5e7eb');

        var claudeUsd = (sumObj.byProvider.anthropic && sumObj.byProvider.anthropic.usd) || 0;
        var orUsd = (sumObj.byProvider.openrouter && sumObj.byProvider.openrouter.usd) || 0;
        var otherUsd = Math.max(0, cur - claudeUsd - orUsd);
        var parts = [];
        if (claudeUsd > 0) parts.push('Claude ' + fmtMoneyPrimary(claudeUsd));
        if (orUsd > 0) parts.push('OpenRouter ' + fmtMoneyPrimary(orUsd));
        if (otherUsd > 0.005) parts.push('Other ' + fmtMoneyPrimary(otherUsd));
        var leftSub = parts.length ? parts.join(' · ') : (sumObj.count + ' replies');
        var diffUsd = Math.abs(maxUsd - cur);
        var rightSub = isOver
          ? ('<span style="color:#f87171;font-weight:600;">' + fmtMoneyPrimary(diffUsd) + ' over cap</span>')
          : (fmtMoneyPrimary(diffUsd) + ' remaining');

        var blk = document.createElement('div');
        blk.className = 'tm-um-pace-block';
        blk.innerHTML =
          '<div class="tm-um-pace-top">' +
            '<strong style="color:#e5e7eb;">' + title + '</strong>' +
            '<strong style="color:' + valColor + ';font-variant-numeric:tabular-nums;">' + fmtMoneyPrimary(cur) + ' / ' + fmtMoneyPrimary(maxUsd) + ' (' + pct + '%)</strong>' +
          '</div>' +
          '<div class="tm-um-bar-bg"><div class="tm-um-bar-fill ' + cls + '" style="width:' + fillPct + '%;"></div></div>' +
          '<div class="tm-um-pace-foot"><span>' + leftSub + '</span><span>' + rightSub + '</span></div>';
        pacePanel.appendChild(blk);
      }

      addPaceBar('Rolling 24h · TypingMind API', s24, cfg.cap24hAmberUsd, cfg.cap24hRedUsd);
      addPaceBar('Rolling 7-Day · Weekly Pace', s7d, cfg.cap7dUsd * 0.78, cfg.cap7dUsd);
      addPaceBar('Rolling 30-Day · Monthly Pace', s30d, cfg.cap30dUsd * 0.80, cfg.cap30dUsd);
      midGrid.appendChild(pacePanel);

      /* RIGHT PANEL: Interactive Stacked Bar Chart (By Provider / By Model · Daily / Weekly / Monthly / Yearly / All Time) */
      var yearInfo = getEventYearsInfo();
      if (activeChartGranularity === 'alltime' && !yearInfo.hasOverOneYear) {
        activeChartGranularity = 'yearly';
      }
      if (yearInfo.years.indexOf(selectedChartYear) === -1) {
        selectedChartYear = yearInfo.years[0] || new Date().getFullYear();
      }
      var modelColorMap = buildModelColorMap();
      var chartPanel = document.createElement('div');
      chartPanel.className = 'tm-um-panel';
      var chartData = computeChartBuckets(activeChartGranularity, activeChartGroup, modelColorMap, yearInfo);

      var chartHead = document.createElement('div');
      chartHead.className = 'tm-um-panel-head';
      var chLeft = document.createElement('div');
      var groupWord = activeChartGroup === 'model' ? 'Model' : 'Provider';
      var titleBySpan = {
        daily: 'Daily API Spend by ' + groupWord + ' (14d)',
        weekly: 'Weekly API Spend by ' + groupWord + ' (12w)',
        monthly: 'Monthly API Spend by ' + groupWord + ' (12m)',
        yearly: selectedChartYear + ' API Spend by ' + groupWord + ' (Jan–Dec)',
        alltime: 'All-Time API Spend by ' + groupWord
      };
      var capDescBySpan = {
        daily: '24h Peak Cap.',
        weekly: '7-Day Weekly Cap.',
        monthly: '30-Day Monthly Cap.',
        yearly: '30-Day Monthly Cap.',
        alltime: 'Annualized Cap (12× Monthly).'
      };
      chLeft.innerHTML =
        '<div class="tm-um-panel-title">' + (titleBySpan[activeChartGranularity] || titleBySpan.daily) + '</div>' +
        '<div class="tm-um-panel-sub">Click any bar to inspect breakdown. Dashed line = ' + (capDescBySpan[activeChartGranularity] || 'Cap.') + '</div>';

      var chControls = document.createElement('div');
      chControls.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap;align-items:center;';

      var chGroupWrap = document.createElement('div');
      chGroupWrap.style.cssText = 'display:flex;gap:4px;align-items:center;';
      [
        { id: 'provider', label: 'By Provider' },
        { id: 'model', label: 'By Model' }
      ].forEach(function (gm) {
        var mb = document.createElement('button');
        mb.type = 'button';
        mb.className = 'tm-um-mini-btn' + (activeChartGroup === gm.id ? ' primary' : '');
        mb.textContent = gm.label;
        mb.onclick = function () {
          activeChartGroup = gm.id;
          renderDashboardModal();
        };
        chGroupWrap.appendChild(mb);
      });

      if (activeChartGroup === 'model') {
        var mergeBtn = document.createElement('button');
        mergeBtn.type = 'button';
        var isMerged = cfg.mergeOrModels !== false;
        mergeBtn.className = 'tm-um-mini-btn' + (isMerged ? ' primary' : '');
        mergeBtn.textContent = isMerged ? '✓ Merge OR' : 'Split OR';
        mergeBtn.title = 'Merge OpenRouter models with identically named direct models and hide the OR prefix';
        mergeBtn.onclick = function () {
          cfg.mergeOrModels = !(cfg.mergeOrModels !== false);
          saveCfg();
          renderDashboardModal();
        };
        chGroupWrap.appendChild(mergeBtn);
      }

      var spanBtns = [
        { id: 'daily', label: 'Daily' },
        { id: 'weekly', label: 'Weekly' },
        { id: 'monthly', label: 'Monthly' },
        { id: 'yearly', label: 'Yearly' }
      ];
      if (yearInfo.hasOverOneYear) {
        spanBtns.push({ id: 'alltime', label: 'All Time' });
      }
      var chToggle = document.createElement('div');
      chToggle.style.cssText = 'display:flex;gap:4px;flex-wrap:wrap;';
      spanBtns.forEach(function (g) {
        var gb = document.createElement('button');
        gb.type = 'button';
        gb.className = 'tm-um-mini-btn' + (activeChartGranularity === g.id ? ' primary' : '');
        gb.textContent = g.label;
        gb.onclick = function () {
          activeChartGranularity = g.id;
          selectedChartBucketKey = '';
          renderDashboardModal();
        };
        chToggle.appendChild(gb);
      });
      chControls.appendChild(chGroupWrap);
      chControls.appendChild(chToggle);
      chartHead.appendChild(chLeft);
      chartHead.appendChild(chControls);
      chartPanel.appendChild(chartHead);

      /* Expandable Year selector pills (future-ready: shows 2026, 2025... automatically when Yearly is active & multiple years exist) */
      if (activeChartGranularity === 'yearly' && yearInfo.years.length > 1) {
        var yrBar = document.createElement('div');
        yrBar.style.cssText = 'display:flex;gap:5px;flex-wrap:wrap;align-items:center;';
        yearInfo.years.forEach(function (y) {
          var yb = document.createElement('button');
          yb.type = 'button';
          yb.className = 'tm-um-mini-btn' + (selectedChartYear === y ? ' primary' : '');
          yb.textContent = String(y);
          yb.onclick = function () {
            selectedChartYear = y;
            selectedChartBucketKey = '';
            renderDashboardModal();
          };
          yrBar.appendChild(yb);
        });
        chartPanel.appendChild(yrBar);
      }

      /* Dynamic Legend (only shows providers or models that actually have usage!) */
      var legend = document.createElement('div');
      legend.className = 'tm-um-legend';
      chartData.series.forEach(function (s) {
        var item = document.createElement('span');
        item.className = 'tm-um-legend-item';
        item.title = s.fullTitle;
        item.innerHTML = '<span class="tm-um-dot" style="background:' + s.color + ';"></span>' + escHtml(s.label);
        legend.appendChild(item);
      });
      chartPanel.appendChild(legend);

      /* Ensure default selected bucket is the latest active bucket (or today/this month) */
      var inspectedBucket = null;
      if (selectedChartBucketKey) {
        for (var bi = 0; bi < chartData.buckets.length; bi++) {
          if (chartData.buckets[bi].key === selectedChartBucketKey) { inspectedBucket = chartData.buckets[bi]; break; }
        }
      }
      if (!inspectedBucket && chartData.buckets.length) {
        for (var bi2 = chartData.buckets.length - 1; bi2 >= 0; bi2--) {
          if (chartData.buckets[bi2].totalUsd > 0) { inspectedBucket = chartData.buckets[bi2]; break; }
        }
        if (!inspectedBucket) inspectedBucket = chartData.buckets[chartData.buckets.length - 1];
      }

      /* Chart Plot */
      var chartWrap = document.createElement('div');
      chartWrap.className = 'tm-um-chart-wrap';

      var yAxis = document.createElement('div');
      yAxis.className = 'tm-um-chart-yaxis';
      [1, 0.75, 0.5, 0.25, 0].forEach(function (frac) {
        var yLbl = document.createElement('span');
        yLbl.textContent = fmtMoneyPrimary(chartData.maxUsd * frac);
        yAxis.appendChild(yLbl);
      });
      chartWrap.appendChild(yAxis);

      var plot = document.createElement('div');
      plot.className = 'tm-um-chart-plot';

      var capPct = Math.min(96, Math.max(4, (chartData.capUsd / chartData.maxUsd) * 100));
      var capLine = document.createElement('div');
      capLine.className = 'tm-um-chart-capline';
      capLine.style.bottom = capPct.toFixed(1) + '%';
      capLine.innerHTML = '<span class="tm-um-chart-caplbl">Cap ' + fmtMoneyPrimary(chartData.capUsd) + '</span>';
      plot.appendChild(capLine);

      chartData.buckets.forEach(function (b) {
        var col = document.createElement('div');
        var isSel = inspectedBucket && inspectedBucket.key === b.key;
        col.className = 'tm-um-bar-col' + (isSel ? ' selected' : '') + (b.isCurrent ? ' current' : '');
        col.title = b.fullLabel + ': ' + fmtMoneyWithSub(b.totalUsd) + ' (' + b.count + ' replies)';
        col.onclick = function () {
          selectedChartBucketKey = b.key;
          renderDashboardModal();
        };

        var totalPct = chartData.maxUsd > 0 ? Math.min(100, (b.totalUsd / chartData.maxUsd) * 100) : 0;
        var stack = document.createElement('div');
        stack.className = 'tm-um-bar-stack';
        stack.style.height = (b.totalUsd > 0 ? Math.max(3, totalPct) : 0).toFixed(1) + '%';

        if (b.totalUsd > 0) {
          chartData.series.forEach(function (s) {
            var v = b.segments[s.key] || 0;
            if (v <= 0) return;
            var seg = document.createElement('div');
            seg.style.height = ((v / b.totalUsd) * 100).toFixed(2) + '%';
            seg.style.minHeight = '2px';
            seg.style.background = s.color;
            stack.appendChild(seg);
          });
        }

        var xLbl = document.createElement('span');
        xLbl.className = 'tm-um-bar-xlbl';
        xLbl.textContent = b.shortLabel;

        col.appendChild(stack);
        col.appendChild(xLbl);
        plot.appendChild(col);
      });

      chartWrap.appendChild(plot);
      chartPanel.appendChild(chartWrap);

      /* Selected Bar Inspector Strip */
      if (inspectedBucket) {
        var insp = document.createElement('div');
        insp.className = 'tm-um-chart-inspect';
        var segBreakdown = [];
        chartData.series.forEach(function (s) {
          var v = inspectedBucket.segments[s.key] || 0;
          if (v > 0) {
            segBreakdown.push('<span style="color:' + s.color + ';font-weight:600;" title="' + escHtml(s.fullTitle) + '">' + escHtml(s.label) + ' ' + fmtMoneyPrimary(v) + '</span>');
          }
        });
        insp.innerHTML =
          '<div><strong style="color:#fff;">' + inspectedBucket.fullLabel + '</strong> · ' +
          '<strong style="color:#60a5fa;">' + fmtMoneyPrimary(inspectedBucket.totalUsd) + '</strong> ' +
          '<span style="color:#71717a;">(' + fmtUsd(inspectedBucket.totalUsd) + ' USD · ' + inspectedBucket.count + ' replies)</span></div>' +
          '<div style="display:flex;gap:10px;flex-wrap:wrap;font-size:11.5px;">' + (segBreakdown.length ? segBreakdown.join(' · ') : '<span style="color:#6b7280;">No API spend recorded</span>') + '</div>';
        chartPanel.appendChild(insp);
      }

      var capNote = document.createElement('div');
      capNote.style.cssText = 'font-size:11.5px;color:#71717a;';
      var unitMap = { daily: ['days', '/day'], weekly: ['weeks', '/wk'], monthly: ['months', '/mo'], yearly: ['months', '/mo'], alltime: ['years', '/yr'] };
      var uPair = unitMap[activeChartGranularity] || unitMap.daily;
      capNote.textContent = chartData.overCapCount + ' of ' + chartData.buckets.length + ' ' + uPair[0] +
        ' exceeded your ' + fmtMoneyPrimary(chartData.capUsd) + uPair[1] + ' cap. (*Current period in progress.)';
      chartPanel.appendChild(capNote);

      midGrid.appendChild(chartPanel);
      inner.appendChild(midGrid);

      /* Row 3: Bottom Two-Column Section (Left: Provider & Model Breakdown Cards | Right: Cache Intel + Top Threads) */
      var botGrid = document.createElement('div');
      botGrid.className = 'tm-um-split-bot';

      /* LEFT BOTTOM: Provider & Model Breakdown (2-column sub-cards like Screenshot 3!) */
      var provPanel = document.createElement('div');
      provPanel.className = 'tm-um-panel';
      var pHead = document.createElement('div');
      pHead.className = 'tm-um-panel-head';
      var pHeadL = document.createElement('div');
      pHeadL.innerHTML =
        '<div class="tm-um-panel-title">' + (breakdownMode === 'providers' ? 'Provider Breakdown &amp; Role in Your Stack' : 'Model Breakdown (' + rangeLabelMap[activeRange] + ')') + '</div>' +
        '<div class="tm-um-panel-sub">Totals for ' + rangeLabelMap[activeRange] + ' · ' + fmtMoneyWithSub(summary.usd) + '</div>';
      var pHeadR = document.createElement('div');
      pHeadR.style.cssText = 'display:flex;gap:4px;flex-wrap:wrap;';
      [
        { id: 'providers', label: 'By Provider' },
        { id: 'models', label: 'By Model' }
      ].forEach(function (bm) {
        var bb = document.createElement('button');
        bb.type = 'button';
        bb.className = 'tm-um-mini-btn' + (breakdownMode === bm.id ? ' primary' : '');
        bb.textContent = bm.label;
        bb.onclick = function () { breakdownMode = bm.id; renderDashboardModal(); };
        pHeadR.appendChild(bb);
      });
      if (breakdownMode === 'models') {
        var bMerge = document.createElement('button');
        bMerge.type = 'button';
        var bMerged = cfg.mergeOrModels !== false;
        bMerge.className = 'tm-um-mini-btn' + (bMerged ? ' primary' : '');
        bMerge.textContent = bMerged ? '✓ Merge OR' : 'Split OR';
        bMerge.title = 'Merge OpenRouter models with identically named direct models';
        bMerge.onclick = function () {
          cfg.mergeOrModels = !(cfg.mergeOrModels !== false);
          saveCfg();
          renderDashboardModal();
        };
        pHeadR.appendChild(bMerge);
      }
      pHead.appendChild(pHeadL);
      pHead.appendChild(pHeadR);
      provPanel.appendChild(pHead);

      var subGrid = document.createElement('div');
      subGrid.className = 'tm-um-subgrid';
      var itemsList = breakdownMode === 'providers'
        ? Object.values(summary.byProvider).sort(function (a, b) { return b.usd - a.usd; })
        : Object.values(summary.byModel).sort(function (a, b) { return b.usd - a.usd; });

      if (!itemsList.length) {
        var emptyP = document.createElement('div');
        emptyP.style.cssText = 'font-size:12.5px;color:#71717a;padding:8px 0;';
        emptyP.textContent = 'No API usage recorded in this timeframe yet.';
        provPanel.appendChild(emptyP);
      } else {
        var totalUsdForShare = summary.usd > 0 ? summary.usd : 1;
        itemsList.slice(0, 10).forEach(function (it) {
          var sharePct = ((it.usd / totalUsdForShare) * 100);
          var titleStr = breakdownMode === 'providers' ? it.label : it.model;
          var cardColor = breakdownMode === 'providers' ? it.color : (modelColorMap[it.model] || it.color);
          var routeNote = (breakdownMode === 'models' && it.hasDirect && it.hasOr) ? 'Direct + OpenRouter<br/>' : '';
          var descStr = breakdownMode === 'providers'
            ? (it.role + '<br/>In ' + fmtTokens(it.inputTokens) + ' · Out ' + fmtTokens(it.outputTokens) + ' · Cache R ' + fmtTokens(it.cacheReadTokens) + ' · W ' + fmtTokens(it.cacheWriteTokens))
            : (routeNote + 'In ' + fmtTokens(it.inputTokens) + ' · Out ' + fmtTokens(it.outputTokens) + ' · Cache Read ' + fmtTokens(it.cacheReadTokens) + ' · Write ' + fmtTokens(it.cacheWriteTokens));
          var sc = document.createElement('div');
          sc.className = 'tm-um-subcard';
          sc.innerHTML =
            '<div class="tm-um-subcard-top">' +
              '<span style="display:inline-flex;align-items:center;gap:7px;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' +
                '<span class="tm-um-dot round" style="background:' + cardColor + ';"></span>' +
                '<span style="overflow:hidden;text-overflow:ellipsis;" title="' + escHtml(titleStr) + '">' + escHtml(titleStr) + '</span>' +
              '</span>' +
              '<span style="font-variant-numeric:tabular-nums;flex-shrink:0;">' + fmtMoneyPrimary(it.usd) + '</span>' +
            '</div>' +
            '<div class="tm-um-bar-bg" style="height:5px;"><div class="tm-um-bar-fill" style="width:' + Math.max(3, sharePct).toFixed(1) + '%;background:' + cardColor + ';"></div></div>' +
            '<div class="tm-um-subcard-desc">' + descStr + '</div>' +
            '<div class="tm-um-subcard-foot"><span>' + it.count + 'x · ' + sharePct.toFixed(1) + '% share</span><span>Last: ' + (it.lastTs ? formatDateYmd(it.lastTs) : '—') + '</span></div>';
          subGrid.appendChild(sc);
        });
        provPanel.appendChild(subGrid);
      }
      botGrid.appendChild(provPanel);

      /* RIGHT BOTTOM: Stacked Cache Intelligence + Token Split + OpenRouter Live + Top 5 Threads */
      var rightCol = document.createElement('div');
      rightCol.style.cssText = 'display:flex;flex-direction:column;gap:14px;';

      /* Cache & Token Efficiency Panel */
      var effPanel = document.createElement('div');
      effPanel.className = 'tm-um-panel';
      effPanel.innerHTML =
        '<div class="tm-um-panel-head"><div><div class="tm-um-panel-title">Prompt Cache &amp; Token Split</div><div class="tm-um-panel-sub">5m vs. 1h Extended cache advisor + token mix</div></div></div>';

      var advDiv = document.createElement('div');
      advDiv.className = 'tm-um-advisor';
      if (advisor.misses > 0) {
        advDiv.innerHTML =
          '<strong>💡 7-Day Cache Advisor:</strong> ' + advisor.misses + ' cache miss(es) in the 5–60 min gap cost ~<strong>' + fmtMoneyWithSub(advisor.extraCostUsd) + '</strong> extra. ' +
          (advisor.netSavingsWith1hUsd > 0.01
            ? ('Switching to <strong>Extended (1h)</strong> caching would have saved ~<strong style="color:#6ee7b7;">' + fmtMoneyWithSub(advisor.netSavingsWith1hUsd) + '</strong> net!')
            : 'Standard 5m caching is currently still cheaper than 1h Extended for your pacing.');
      } else {
        advDiv.innerHTML = '<strong>💡 7-Day Cache Advisor:</strong> No large (>10K tok) cache misses detected in the 5–60 minute gap window this week.';
      }
      effPanel.appendChild(advDiv);

      /* Visual Token Split Bar */
      var tokSum = Math.max(1, summary.inputTokens + summary.outputTokens + summary.cacheReadTokens + summary.cacheWrite5mTokens + summary.cacheWrite1hTokens);
      var tokParts = [
        { lbl: 'Input', val: summary.inputTokens, color: '#60a5fa' },
        { lbl: 'Output', val: summary.outputTokens, color: '#a78bfa' },
        { lbl: 'Cache Read', val: summary.cacheReadTokens, color: '#34d399' },
        { lbl: 'Cache Write (5m)', val: summary.cacheWrite5mTokens, color: '#fbbf24' },
        { lbl: 'Cache Write (1h)', val: summary.cacheWrite1hTokens, color: '#f43f5e' }
      ];
      var tokBar = document.createElement('div');
      tokBar.className = 'tm-um-tok-bar';
      tokParts.forEach(function (tp) {
        if (tp.val <= 0) return;
        var s = document.createElement('div');
        s.style.width = ((tp.val / tokSum) * 100).toFixed(2) + '%';
        s.style.background = tp.color;
        s.title = tp.lbl + ': ' + fmtTokens(tp.val);
        tokBar.appendChild(s);
      });
      effPanel.appendChild(tokBar);

      var tokLegend = document.createElement('div');
      tokLegend.style.cssText = 'display:flex;gap:10px;flex-wrap:wrap;font-size:11.5px;color:#d1d5db;';
      tokParts.forEach(function (tp) {
        var sp = document.createElement('span');
        sp.innerHTML = '<span class="tm-um-dot round" style="background:' + tp.color + ';margin-right:4px;"></span>' + tp.lbl + ': <strong>' + fmtTokens(tp.val) + '</strong>';
        tokLegend.appendChild(sp);
      });
      effPanel.appendChild(tokLegend);

      /* OpenRouter Live Sync Strip (if enabled) */
      if (cfg.orSyncEnabled && cfg.orApiKey && orLiveData) {
        var orBox = document.createElement('div');
        orBox.style.cssText = 'background:#0d1017;border:1px solid rgba(244,63,94,0.35);border-radius:9px;padding:10px 12px;font-size:12px;';
        if (orLiveData.error) {
          orBox.innerHTML = '<strong style="color:#fb7185;">OpenRouter Live Sync Error:</strong> ' + escHtml(orLiveData.error);
        } else {
          orBox.innerHTML =
            '<div style="font-size:11px;font-weight:700;color:#fb7185;text-transform:uppercase;margin-bottom:4px;">OpenRouter Account Live Sync (PC + Mobile)</div>' +
            '<div style="display:flex;gap:12px;flex-wrap:wrap;">' +
            '<span>Today: <strong>' + fmtMoneyPrimary(orLiveData.usageDaily) + '</strong></span>' +
            '<span>Week: <strong>' + fmtMoneyPrimary(orLiveData.usageWeekly) + '</strong></span>' +
            '<span>Month: <strong>' + fmtMoneyPrimary(orLiveData.usageMonthly) + '</strong></span>' +
            (orLiveData.limitRemaining !== null ? ('<span>Remaining: <strong style="color:#34d399;">' + fmtMoneyPrimary(orLiveData.limitRemaining) + '</strong></span>') : '') +
            '</div>';
        }
        effPanel.appendChild(orBox);
      }
      rightCol.appendChild(effPanel);

      /* Top 5 Costliest Threads Quick Card */
      var topPanel = document.createElement('div');
      topPanel.className = 'tm-um-panel';
      var tHead = document.createElement('div');
      tHead.className = 'tm-um-panel-head';
      tHead.innerHTML = '<div><div class="tm-um-panel-title">Top Costliest Threads</div><div class="tm-um-panel-sub">Highest spend in ' + rangeLabelMap[activeRange] + '</div></div>';
      var viewAllBtn = document.createElement('button');
      viewAllBtn.type = 'button';
      viewAllBtn.className = 'tm-um-mini-btn';
      viewAllBtn.textContent = 'View all →';
      viewAllBtn.onclick = function () { activeDashboardTab = 'threads'; renderDashboardModal(); };
      tHead.appendChild(viewAllBtn);
      topPanel.appendChild(tHead);

      var topChats = Object.values(summary.byChat).sort(function (a, b) { return b.usd - a.usd; }).slice(0, 5);
      if (!topChats.length) {
        var nc = document.createElement('div');
        nc.style.cssText = 'font-size:12px;color:#71717a;';
        nc.textContent = 'No threads in this window yet.';
        topPanel.appendChild(nc);
      } else {
        topChats.forEach(function (c, idx) {
          var r = document.createElement('div');
          r.className = 'tm-um-row';
          var rl = document.createElement('div');
          rl.style.cssText = 'min-width:0;flex:1 1 160px;';
          rl.innerHTML =
            '<div style="font-weight:700;color:#f3f4f6;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="' + escHtml(c.title) + '">#' + (idx + 1) + ' ' + escHtml(c.title) + '</div>' +
            '<div style="font-size:11px;color:#71717a;">' + c.count + ' replies · ' + fmtTokens(c.tokens) + ' tok' + (c.rerunUsd > 0 ? (' · Reruns ' + fmtMoneyPrimary(c.rerunUsd)) : '') + '</div>';
          var rr = document.createElement('div');
          rr.style.cssText = 'display:flex;align-items:center;gap:8px;flex-shrink:0;';
          var cs = document.createElement('strong');
          cs.style.color = '#60a5fa';
          cs.textContent = fmtMoneyPrimary(c.usd);
          rr.appendChild(cs);
          if (c.chatId && c.chatId !== 'unknown') {
            var ob = document.createElement('button');
            ob.type = 'button';
            ob.className = 'tm-um-mini-btn primary';
            ob.textContent = '↗';
            ob.title = 'Open thread';
            ob.onclick = function () { closeSpendingPage(); window.location.hash = '#chat=' + c.chatId; };
            rr.appendChild(ob);
          }
          r.appendChild(rl);
          r.appendChild(rr);
          topPanel.appendChild(r);
        });
      }
      rightCol.appendChild(topPanel);
      botGrid.appendChild(rightCol);
      inner.appendChild(botGrid);

    /* =================================================================
       TAB 2: TOP THREADS
       ================================================================= */
    } else if (activeDashboardTab === 'threads') {
      var thrPanel = document.createElement('div');
      thrPanel.className = 'tm-um-panel';
      thrPanel.innerHTML = '<div class="tm-um-panel-head"><div><div class="tm-um-panel-title">Top Threads by API Spend (' + rangeLabelMap[activeRange] + ')</div><div class="tm-um-panel-sub">Click Open to jump directly into any story thread.</div></div></div>';
      var chatsArr = Object.values(summary.byChat).sort(function (a, b) { return b.usd - a.usd; });
      if (!chatsArr.length) {
        var emptyT = document.createElement('div');
        emptyT.style.cssText = 'font-size:12.5px;color:#71717a;';
        emptyT.textContent = 'No thread usage found in this window.';
        thrPanel.appendChild(emptyT);
      } else {
        chatsArr.slice(0, 30).forEach(function (c, idx) {
          var row = document.createElement('div');
          row.className = 'tm-um-row';
          var left = document.createElement('div');
          left.innerHTML =
            '<strong style="color:#fff;">#' + (idx + 1) + ' ' + escHtml(c.title) + '</strong>' +
            '<div style="font-size:11.5px;color:#71717a;">' + c.count + ' replies · ' + fmtTokens(c.tokens) + ' tok' + (c.rerunUsd > 0 ? (' · Reruns: ' + fmtMoneyPrimary(c.rerunUsd)) : '') + (c.lastTs ? (' · Last ' + formatDateYmd(c.lastTs)) : '') + '</div>';
          var right = document.createElement('div');
          right.style.cssText = 'display:flex;align-items:center;gap:10px;';
          var costSpan = document.createElement('strong');
          costSpan.style.color = '#60a5fa';
          costSpan.textContent = fmtMoneyWithSub(c.usd);
          right.appendChild(costSpan);
          if (c.chatId && c.chatId !== 'unknown') {
            var openBtn = document.createElement('button');
            openBtn.type = 'button';
            openBtn.className = 'tm-um-mini-btn primary';
            openBtn.textContent = '↗ Open';
            openBtn.onclick = function () {
              closeSpendingPage();
              window.location.hash = '#chat=' + c.chatId;
            };
            right.appendChild(openBtn);
          }
          row.appendChild(left);
          row.appendChild(right);
          thrPanel.appendChild(row);
        });
      }
      inner.appendChild(thrPanel);

    /* =================================================================
       TAB 3: RECENT LOG
       ================================================================= */
    } else if (activeDashboardTab === 'log') {
      var logPanel = document.createElement('div');
      logPanel.className = 'tm-um-panel';
      logPanel.innerHTML = '<div class="tm-um-panel-head"><div><div class="tm-um-panel-title">Recent Replies Log (' + rangeLabelMap[activeRange] + ')</div><div class="tm-um-panel-sub">Exact per-reply token counts, provider classification, and cache status.</div></div></div>';
      var list = summary.matchedEvents.slice(0, 60);
      if (!list.length) {
        var emptyL = document.createElement('div');
        emptyL.style.cssText = 'font-size:12.5px;color:#71717a;';
        emptyL.textContent = 'No replies logged in this timeframe.';
        logPanel.appendChild(emptyL);
      } else {
        list.forEach(function (ev) {
          var dt = new Date(ev.ts || Date.now());
          var timeStr = dt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) + ' · ' + formatDateYmd(ev.ts);
          var cw = (ev.cacheWrite5mTokens || 0) + (ev.cacheWrite1hTokens || 0);
          var badge = ev.cacheReadTokens > 5000 ? '🔥 Cache Hit' : (cw > 10000 ? '❄️ Cache Write' : '');
          var pm = PROVIDER_META[classifyEventProvider(ev)] || PROVIDER_META.other;
          var row = document.createElement('div');
          row.className = 'tm-um-row';
          row.innerHTML =
            '<div>' +
              '<span class="tm-um-dot round" style="background:' + pm.color + ';margin-right:6px;"></span>' +
              '<strong style="color:#fff;">' + escHtml(ev.chatTitle) + '</strong> ' +
              (ev.isRerun ? '<span style="color:#fbbf24;font-size:10.5px;font-weight:700;">[Rerun]</span> ' : '') +
              '<div style="font-size:11.5px;color:#71717a;margin-top:2px;">' + timeStr + ' · ' + escHtml(ev.model) + ' · ' + fmtTokens(ev.totalTokens) + ' tok' + (badge ? (' · ' + badge) : '') + '</div>' +
            '</div>' +
            '<div style="text-align:right;">' +
              '<strong style="color:#f3f4f6;">' + fmtMoneyPrimary(ev.usd) + '</strong>' +
              '<div style="font-size:10.5px;color:#71717a;">' + fmtUsd(ev.usd) + ' USD</div>' +
            '</div>';
          logPanel.appendChild(row);
        });
      }
      inner.appendChild(logPanel);

    /* =================================================================
       TAB 4: SETTINGS & SYNC
       ================================================================= */
    } else if (activeDashboardTab === 'settings') {
      function mkField(label, key, type, step) {
        var wrap = document.createElement('label');
        wrap.style.cssText = 'display:flex;flex-direction:column;gap:4px;font-size:12px;color:#d1d5db;';
        wrap.textContent = label;
        var inp = document.createElement('input');
        inp.className = 'tm-um-input';
        inp.type = type || 'number';
        if (step) inp.step = step;
        inp.value = cfg[key] !== undefined ? cfg[key] : '';
        inp.onchange = function () {
          cfg[key] = (type === 'text' || type === 'password') ? inp.value.trim() : (parseFloat(inp.value) || 0);
          saveCfg();
          updateRailBadgeAndHub();
        };
        wrap.appendChild(inp);
        return wrap;
      }

      function mkChk(lbl, k) {
        var l = document.createElement('label');
        l.style.cssText = 'display:inline-flex;align-items:center;gap:6px;cursor:pointer;font-size:12.5px;color:#d1d5db;';
        var c = document.createElement('input');
        c.type = 'checkbox';
        c.checked = !!cfg[k];
        c.style.accentColor = '#3b82f6';
        c.onchange = function () { cfg[k] = c.checked; saveCfg(); updateRailBadgeAndHub(); };
        l.appendChild(c);
        l.appendChild(document.createTextNode(lbl));
        return l;
      }

      /* 1. Landed Currency Card */
      var curCard = document.createElement('div');
      curCard.className = 'tm-um-panel';
      curCard.innerHTML = '<div class="tm-um-panel-head"><div><div class="tm-um-panel-title">Landed Currency Settings</div><div class="tm-um-panel-sub">Convert raw USD API pricing into your real landed AUD cost (FX + GST + Bank FX fee).</div></div></div>';
      var curGrid = document.createElement('div');
      curGrid.className = 'tm-um-set-grid';
      curGrid.appendChild(mkField('FX Rate (USD → AUD)', 'fxRate', 'number', '0.01'));
      curGrid.appendChild(mkField('Tax / GST (%)', 'gstPct', 'number', '0.5'));
      curGrid.appendChild(mkField('Card FX Fee (%)', 'cardFeePct', 'number', '0.1'));
      curCard.appendChild(curGrid);
      inner.appendChild(curCard);

      /* 2. Rolling Alert Thresholds Card */
      var capCard = document.createElement('div');
      capCard.className = 'tm-um-panel';
      capCard.innerHTML = '<div class="tm-um-panel-head"><div><div class="tm-um-panel-title">Rolling Burn Caps (USD Base) &amp; Alert Behavior</div><div class="tm-um-panel-sub">Alerts fire once per threshold crossing to avoid fatigue.</div></div></div>';
      var capGrid = document.createElement('div');
      capGrid.className = 'tm-um-set-grid';
      capGrid.appendChild(mkField('Single-Reply Amber ($ USD)', 'replyAmberUsd', 'number', '0.05'));
      capGrid.appendChild(mkField('Single-Reply Red ($ USD)', 'replyRedUsd', 'number', '0.05'));
      capGrid.appendChild(mkField('15-Min Rapid Burn ($ USD)', 'burn15mUsd', 'number', '0.05'));
      capGrid.appendChild(mkField('15-Min Non-Cached Tokens', 'burn15mNonCachedTokens', 'number', '10000'));
      capGrid.appendChild(mkField('Rolling 24h Amber ($ USD)', 'cap24hAmberUsd', 'number', '0.25'));
      capGrid.appendChild(mkField('Rolling 24h Red ($ USD)', 'cap24hRedUsd', 'number', '0.25'));
      capGrid.appendChild(mkField('Rolling 7-Day Cap ($ USD)', 'cap7dUsd', 'number', '1'));
      capGrid.appendChild(mkField('Rolling 30-Day Cap ($ USD)', 'cap30dUsd', 'number', '5'));
      capCard.appendChild(capGrid);

      var togglesRow = document.createElement('div');
      togglesRow.style.cssText = 'display:flex;gap:18px;flex-wrap:wrap;margin-top:4px;';
      togglesRow.appendChild(mkChk('Enable fading in-chat burn alerts', 'alertsEnabled'));
      togglesRow.appendChild(mkChk('Soft-confirm banner when Rolling 24h hits 100%', 'softConfirm24h'));
      capCard.appendChild(togglesRow);
      inner.appendChild(capCard);

      /* 3. OpenRouter Live Sync Card */
      var orSetCard = document.createElement('div');
      orSetCard.className = 'tm-um-panel';
      orSetCard.innerHTML = '<div class="tm-um-panel-head"><div><div class="tm-um-panel-title">Optional OpenRouter Live Key Sync (PC + Mobile)</div><div class="tm-um-panel-sub">Stored locally in this browser only; reads GET openrouter.ai/api/v1/key for exact combined account spend &amp; remaining credits.</div></div></div>';
      var orGrid = document.createElement('div');
      orGrid.style.cssText = 'display:flex;gap:10px;align-items:flex-end;flex-wrap:wrap;';
      var keyField = mkField('OpenRouter API Key (sk-or-...)', 'orApiKey', 'password');
      keyField.style.flex = '1 1 260px';
      orGrid.appendChild(keyField);
      orGrid.appendChild(mkChk('Enable Live Sync', 'orSyncEnabled'));
      var testOrBtn = document.createElement('button');
      testOrBtn.type = 'button';
      testOrBtn.className = 'tm-um-btn blue';
      testOrBtn.textContent = '↻ Sync Now';
      testOrBtn.onclick = function () {
        testOrBtn.textContent = '⏳ Syncing...';
        fetchOpenRouterLiveStats(true, function () { renderDashboardModal(); });
      };
      orGrid.appendChild(testOrBtn);
      orSetCard.appendChild(orGrid);
      inner.appendChild(orSetCard);

      /* 4. Cross-Device Export / Import JSON */
      var ioCard = document.createElement('div');
      ioCard.className = 'tm-um-panel';
      ioCard.innerHTML = '<div class="tm-um-panel-head"><div><div class="tm-um-panel-title">Cross-Device Log Sync (Export / Import JSON)</div><div class="tm-um-panel-sub">Merge desktop &amp; phone usage logs cleanly with automatic deduplication by timestamp + chat ID.</div></div></div>';
      var ioBtns = document.createElement('div');
      ioBtns.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap;';

      var expBtn = document.createElement('button');
      expBtn.type = 'button';
      expBtn.className = 'tm-um-btn blue';
      expBtn.textContent = '⬇ Export Usage JSON (' + events.length + ' turns)';
      expBtn.onclick = function () {
        var payload = JSON.stringify({ version: 1, exportedAt: Date.now(), events: events }, null, 2);
        var blob = new Blob([payload], { type: 'application/json' });
        var url = URL.createObjectURL(blob);
        var a = document.createElement('a');
        a.href = url;
        a.download = 'typingmind-usage-' + new Date().toISOString().slice(0, 10) + '.json';
        a.click();
        setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
      };

      var impFile = document.createElement('input');
      impFile.type = 'file';
      impFile.accept = '.json,application/json';
      impFile.style.display = 'none';
      impFile.onchange = function () {
        var f = impFile.files && impFile.files[0];
        if (!f) return;
        var fr = new FileReader();
        fr.onload = function () {
          try {
            var data = JSON.parse(String(fr.result || '{}'));
            var arr = Array.isArray(data) ? data : (Array.isArray(data.events) ? data.events : []);
            var added = 0;
            arr.forEach(function (it) { if (upsertEvent(it)) added++; });
            saveEvents();
            updateRailBadgeAndHub();
            if (Core && Core.showToast) Core.showToast('✅ Imported & merged ' + added + ' new usage turn(s)!', 3000);
            renderDashboardModal();
          } catch (err) {
            alert('Invalid JSON file: ' + err.message);
          }
        };
        fr.readAsText(f);
      };

      var impBtn = document.createElement('button');
      impBtn.type = 'button';
      impBtn.className = 'tm-um-btn';
      impBtn.textContent = '⬆ Import & Merge JSON';
      impBtn.onclick = function () { impFile.click(); };

      ioBtns.appendChild(expBtn);
      ioBtns.appendChild(impBtn);
      ioBtns.appendChild(impFile);
      ioCard.appendChild(ioBtns);
      inner.appendChild(ioCard);
    }

    shell.appendChild(bodyScroll);
    page.innerHTML = '';
    page.appendChild(shell);
    if (prevScrollTop > 0) bodyScroll.scrollTop = prevScrollTop;
  }

  /* =====================================================================
     PUBLIC API (Used by Hub Mobile Summary Strip + Direct Opening)
     ===================================================================== */
  window.TMUsageMonitor = {
    open: openDashboardModal,
    close: closeSpendingPage,
    getGlanceStats: function () {
      var s24 = computeRollingSummary(24 * 3600000);
      var s7d = computeRollingSummary(7 * 86400000);
      var orRem = (cfg.orSyncEnabled && cfg.orApiKey && orLiveData && orLiveData.limitRemaining !== null && !orLiveData.error)
        ? fmtMoneyPrimary(orLiveData.limitRemaining)
        : '';
      return {
        rolling24h: fmtMoneyPrimary(s24.usd),
        rolling24hUsd: fmtUsd(s24.usd),
        rolling7d: fmtMoneyPrimary(s7d.usd),
        orRemaining: orRem,
        severity: getBurnSeverityNow()
      };
    },
    rescan: function () { syncAllChatsFromIDB(true); }
  };

  function teardown() {
    detachPageLayoutObservers();
    if (wsBarRO) {
      try { wsBarRO.disconnect(); } catch (e) {}
      wsBarRO = null;
    }
    [RAIL_BTN_ID, SOFT_CONFIRM_ID, TOAST_ID, PAGE_ID, 'tm-usage-cache-pill', 'tm-usage-cold-warn-badge'].forEach(function (id) {
      var n = document.getElementById(id);
      if (n) n.remove();
    });
  }

  function setModuleEnabled(on) {
    moduleEnabled = !!on;
    if (moduleEnabled) {
      installNonInvasiveFetchTap();
      ensureStyle();
      mountLeftSidebarButton();
      /* Fast single-chat sync only on boot (<1ms) — full 300-chat scan runs lazily ONLY when you open Spending! */
      syncActiveChatFromIDB();
      if (cfg.orSyncEnabled && cfg.orApiKey) {
        setTimeout(function () { fetchOpenRouterLiveStats(false); }, 2500);
      }
      if (Core) {
        Core.onDomChange('tm-usage-monitor', function () {
          var rb = document.getElementById(RAIL_BTN_ID);
          var wb = document.querySelector('[data-element-id="workspace-bar"]');
          if (!rb) mountLeftSidebarButton();
          else if (wb) syncRailButtonCompactMode(rb, wb, null);
          if (document.getElementById(PAGE_ID)) syncPageLeftPosition();
        }, { debounce: 500, pauseDuringStream: true });
        Core.onChatChange('tm-usage-monitor', function () {
          /* Switching to a different chat thread from sidebar closes Spending so user sees the chat */
          if (document.getElementById(PAGE_ID)) closeSpendingPage();
          setTimeout(function () { syncActiveChatFromIDB(); }, 300);
        });
      }
    } else {
      if (Core) {
        Core.offDomChange('tm-usage-monitor');
        Core.offChatChange('tm-usage-monitor');
      }
      teardown();
    }
  }

  setModuleEnabled(moduleEnabled);
  if (Core) Core.onFeatureToggle('usageMonitor', setModuleEnabled);
})();
