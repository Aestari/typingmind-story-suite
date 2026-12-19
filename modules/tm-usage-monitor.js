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
  var CACHE_PILL_ID = 'tm-usage-cache-pill';
  var WARN_BADGE_ID = 'tm-usage-cold-warn-badge';
  var SOFT_CONFIRM_ID = 'tm-usage-soft-confirm';
  var TOAST_ID = 'tm-usage-burn-toast';
  var MODAL_ID = 'tm-usage-dashboard-modal';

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
  var alertState = loadJson(ALERT_STATE_KEY, { activeCrossings: {} });
  if (!alertState || typeof alertState !== 'object') alertState = { activeCrossings: {} };
  if (!alertState.activeCrossings) alertState.activeCrossings = {};
  var orLiveData = loadJson(OR_CACHE_KEY, null);

  var moduleEnabled = Core ? Core.isEnabled('usageMonitor') : true;
  var activeDashboardTab = 'overview'; // 'overview' | 'threads' | 'log' | 'settings'
  var activeRange = '24h'; // '15m' | '24h' | '7d' | '30d' | 'all'
  var lastRegenClickAt = 0;
  var midThreadEditRisk = { active: false, turnsBack: 0, estUsd: 0, ts: 0 };
  var activeChatCacheInfo = { chatId: '', lastTurnTs: 0, ttlMs: 300000, isExtended: false, estContextTokens: 0, model: '' };
  var countdownTimer = null;
  var idbSyncInFlight = false;
  var lastFullIdbSyncAt = 0;
  var lastOrFetchAt = 0;

  function saveCfg() { saveJson(CFG_KEY, cfg); }
  function saveEvents() {
    if (events.length > 4500) {
      events.sort(function (a, b) { return (b.ts || 0) - (a.ts || 0); });
      events.length = 4500;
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

  function upsertEvent(evObj) {
    if (!evObj || (!evObj.totalTokens && !evObj.usd)) return false;
    var norm = normalizeEventFromUsage(evObj);
    var existingIdx = -1;
    for (var i = 0; i < events.length; i++) {
      var cur = events[i];
      if (cur.id === norm.id) { existingIdx = i; break; }
      /* Deduplicate live SSE capture against TypingMind's IndexedDB record for the same turn (~12s window) */
      if (
        cur.chatId && norm.chatId && cur.chatId === norm.chatId &&
        Math.abs((cur.ts || 0) - norm.ts) < 15000 &&
        Math.abs((cur.outputTokens || 0) - norm.outputTokens) <= 10
      ) {
        existingIdx = i;
        break;
      }
    }
    if (existingIdx !== -1) {
      var prev = events[existingIdx];
      /* Prefer richer exact cost / live SSE data while keeping chatTitle & isRerun */
      events[existingIdx] = Object.assign({}, prev, norm, {
        id: prev.source === 'idb' ? prev.id : norm.id,
        chatTitle: (norm.chatTitle && norm.chatTitle !== 'Chat') ? norm.chatTitle : prev.chatTitle,
        isRerun: !!(prev.isRerun || norm.isRerun),
        usd: (prev.source === 'sse' && prev.usd > 0 && norm.source === 'idb') ? prev.usd : (norm.usd > 0 ? norm.usd : prev.usd)
      });
      return false;
    }
    events.unshift(norm);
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
                    updateActiveChatCacheFromEvent(ev);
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
              updateActiveChatCacheFromEvent(ev);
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

    if (isOnlyActiveChat || bareId === extractBareChatId()) {
      if (latestTsInChat >= activeChatCacheInfo.lastTurnTs || activeChatCacheInfo.chatId !== bareId) {
        activeChatCacheInfo = {
          chatId: bareId,
          lastTurnTs: latestTsInChat,
          ttlMs: (cfg.cacheTtlPref === '1h' || (cfg.cacheTtlPref === 'auto' && latestIsExt)) ? 3600000 : 300000,
          isExtended: (cfg.cacheTtlPref === '1h' || (cfg.cacheTtlPref === 'auto' && latestIsExt)),
          estContextTokens: latestContextTokens,
          model: latestModel
        };
      }
    }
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
            updateCachePillAndWarnings();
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
    if (!force && (idbSyncInFlight || (Date.now() - lastFullIdbSyncAt) < 15000)) {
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
            updateCachePillAndWarnings();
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
      byModel: {},
      byChat: {},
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

      var mk = ev.model || 'Unknown';
      if (!out.byModel[mk]) out.byModel[mk] = { model: mk, usd: 0, tokens: 0, count: 0 };
      out.byModel[mk].usd += ev.usd || 0;
      out.byModel[mk].tokens += ev.totalTokens || 0;
      out.byModel[mk].count++;

      var ck = ev.chatId || 'unknown';
      if (!out.byChat[ck]) out.byChat[ck] = { chatId: ck, title: ev.chatTitle || 'Chat', usd: 0, tokens: 0, count: 0, rerunUsd: 0 };
      out.byChat[ck].usd += ev.usd || 0;
      out.byChat[ck].tokens += ev.totalTokens || 0;
      out.byChat[ck].count++;
      if (ev.isRerun) out.byChat[ck].rerunUsd += ev.usd || 0;
      if (ev.chatTitle && ev.chatTitle !== 'Chat') out.byChat[ck].title = ev.chatTitle;

      out.matchedEvents.push(ev);
    });

    out.matchedEvents.sort(function (a, b) { return (b.ts || 0) - (a.ts || 0); });
    return out;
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

  function updateActiveChatCacheFromEvent(ev) {
    if (!ev || !ev.chatId) return;
    var isExt = (ev.cacheWrite1hTokens || 0) > 0 || cfg.cacheTtlPref === '1h';
    activeChatCacheInfo = {
      chatId: ev.chatId,
      lastTurnTs: ev.ts || Date.now(),
      ttlMs: (cfg.cacheTtlPref === '1h' || (cfg.cacheTtlPref === 'auto' && isExt)) ? 3600000 : 300000,
      isExtended: (cfg.cacheTtlPref === '1h' || (cfg.cacheTtlPref === 'auto' && isExt)),
      estContextTokens: (ev.inputTokens || 0) + (ev.cacheReadTokens || 0) + (ev.cacheWrite5mTokens || 0) + (ev.cacheWrite1hTokens || 0) + (ev.outputTokens || 0),
      model: ev.model || ''
    };
    updateCachePillAndWarnings();
  }

  /* =====================================================================
     UI: LEFT SIDEBAR RAIL BUTTON, CACHE COUNTDOWN PILL, COLD-WRITE & SOFT CONFIRM
     ===================================================================== */
  var css = [
    '#' + RAIL_BTN_ID + ' { position: relative; display: flex; align-items: center; justify-content: center; width: 36px; height: 36px; border-radius: 10px; border: none; background: transparent; color: rgba(255,255,255,0.72); cursor: pointer; transition: background-color 0.14s, color 0.14s; margin: 2px auto; }',
    '#' + RAIL_BTN_ID + ':hover { background: rgba(255,255,255,0.16); color: #fff; }',
    '.tm-um-status-dot { position: absolute; top: 5px; right: 5px; width: 7px; height: 7px; border-radius: 999px; background: #34d399; box-shadow: 0 0 0 1.5px #18181b; }',
    '.tm-um-status-dot.amber { background: #fbbf24; }',
    '.tm-um-status-dot.red { background: #f87171; animation: tmUmPulse 1.4s infinite; }',
    '@keyframes tmUmPulse { 0%,100% { transform: scale(1); opacity: 1; } 50% { transform: scale(1.28); opacity: 0.75; } }',

    '#' + CACHE_PILL_ID + ' { display: inline-flex; align-items: center; gap: 4px; padding: 3px 7px; border-radius: 7px; border: 1px solid rgba(52,211,153,0.4); background: rgba(16,185,129,0.14); color: #6ee7b7; font-size: 10.5px; font-weight: 700; cursor: pointer; white-space: nowrap; font-variant-numeric: tabular-nums; }',
    '#' + CACHE_PILL_ID + '.expiring { border-color: rgba(251,191,36,0.55); background: rgba(245,158,11,0.18); color: #fcd34d; }',
    '#' + CACHE_PILL_ID + '.cold { border-color: rgba(161,161,170,0.3); background: rgba(161,161,170,0.1); color: #a1a1aa; }',
    '#' + WARN_BADGE_ID + ' { display: none; align-items: center; gap: 4px; padding: 3px 7px; border-radius: 7px; border: 1px solid rgba(251,191,36,0.5); background: rgba(245,158,11,0.16); color: #fde68a; font-size: 10.5px; font-weight: 600; cursor: pointer; white-space: nowrap; }',
    '#' + WARN_BADGE_ID + '.show { display: inline-flex; }',

    '#' + SOFT_CONFIRM_ID + ' { display: none; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; padding: 7px 11px; margin: 0 auto 6px auto; max-width: 820px; border-radius: 9px; background: rgba(127, 29, 29, 0.36); border: 1px solid rgba(248, 113, 113, 0.55); color: #fecaca; font-size: 11.5px; font-weight: 600; }',
    '#' + SOFT_CONFIRM_ID + '.show { display: flex; }',

    '.tm-um-toast { position: fixed; top: 58px; left: 50%; transform: translateX(-50%) translateY(-10px); z-index: 10050; display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 9px 13px; border-radius: 10px; background: #18181b; border: 1px solid rgba(251,191,36,0.6); color: #f4f4f5; font-size: 12px; box-shadow: 0 14px 36px rgba(0,0,0,0.78); opacity: 0; pointer-events: none; transition: opacity 0.25s ease, transform 0.25s ease; max-width: min(520px, 94vw); }',
    '.tm-um-toast.sev-red { border-color: rgba(248,113,113,0.75); background: #201315; }',
    '.tm-um-toast.show { opacity: 1; pointer-events: auto; transform: translateX(-50%) translateY(0); }',
    '.tm-um-toast-body { display: flex; flex-direction: column; gap: 2px; min-width: 0; }',
    '.tm-um-toast-sub { font-size: 11px; color: #d4d4d8; }',
    '.tm-um-toast-actions { display: flex; gap: 5px; flex-shrink: 0; }',
    '.tm-um-mini-btn { padding: 4px 8px; border-radius: 6px; border: 1px solid rgba(255,255,255,0.2); background: #27272a; color: #f4f4f5; font-size: 10.5px; font-weight: 600; cursor: pointer; white-space: nowrap; }',
    '.tm-um-mini-btn:hover { background: #3f3f46; }',
    '.tm-um-mini-btn.primary { background: rgba(56,189,248,0.22); border-color: rgba(56,189,248,0.55); color: #bae6fd; }',

    '#' + MODAL_ID + ' { position: fixed; inset: 0; z-index: 10070; background: rgba(0,0,0,0.76); display: flex; align-items: center; justify-content: center; padding: 14px; box-sizing: border-box; font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; color: #f4f4f5; }',
    '.tm-um-shell { width: min(920px, 96vw); max-height: 88vh; background: #141418; border: 1px solid rgba(52,211,153,0.45); border-radius: 13px; box-shadow: 0 24px 60px rgba(0,0,0,0.85); display: flex; flex-direction: column; overflow: hidden; }',
    '.tm-um-head { padding: 12px 16px; background: #101014; border-bottom: 1px solid rgba(255,255,255,0.1); display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; }',
    '.tm-um-tabs { display: flex; gap: 6px; padding: 8px 16px; background: #121216; border-bottom: 1px solid rgba(255,255,255,0.08); flex-wrap: wrap; align-items: center; justify-content: space-between; }',
    '.tm-um-tab { padding: 5px 10px; border-radius: 7px; border: 1px solid rgba(255,255,255,0.14); background: #1e1e24; color: #d4d4d8; font-size: 11.5px; font-weight: 600; cursor: pointer; }',
    '.tm-um-tab.active { background: rgba(16,185,129,0.22); border-color: rgba(52,211,153,0.6); color: #a7f3d0; }',
    '.tm-um-body { flex: 1 1 auto; overflow-y: auto; padding: 14px 16px; display: flex; flex-direction: column; gap: 12px; }',
    '.tm-um-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(175px, 1fr)); gap: 9px; }',
    '.tm-um-card { background: #1a1a21; border: 1px solid rgba(255,255,255,0.1); border-radius: 9px; padding: 10px 12px; display: flex; flex-direction: column; gap: 4px; }',
    '.tm-um-card-lbl { font-size: 10.5px; color: #a1a1aa; font-weight: 600; text-transform: uppercase; letter-spacing: 0.04em; }',
    '.tm-um-card-val { font-size: 19px; font-weight: 800; color: #f4f4f5; font-variant-numeric: tabular-nums; }',
    '.tm-um-card-sub { font-size: 10.5px; color: #a1a1aa; }',
    '.tm-um-bar-bg { height: 7px; border-radius: 999px; background: rgba(255,255,255,0.08); overflow: hidden; margin-top: 3px; }',
    '.tm-um-bar-fill { height: 100%; border-radius: 999px; background: linear-gradient(90deg, #34d399, #38bdf8); }',
    '.tm-um-bar-fill.amber { background: #fbbf24; }',
    '.tm-um-bar-fill.red { background: #f87171; }',
    '.tm-um-advisor { background: rgba(56,189,248,0.1); border: 1px solid rgba(56,189,248,0.35); border-radius: 9px; padding: 10px 12px; font-size: 12px; color: #e0f2fe; line-height: 1.45; }',
    '.tm-um-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 7px 9px; border-radius: 7px; background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.07); font-size: 11.5px; flex-wrap: wrap; }',
    '.tm-um-input { background: #0e0e12; color: #f4f4f5; border: 1px solid rgba(255,255,255,0.2); border-radius: 6px; padding: 5px 8px; font-size: 11.5px; width: 100%; box-sizing: border-box; }',
    '.tm-um-set-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap: 8px; }'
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
      btn.title = 'API Usage, Costs & Cache Monitor';
      btn.setAttribute('aria-label', 'API Usage, Costs & Cache Monitor');
      btn.innerHTML =
        '<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">' +
        '<circle cx="12" cy="12" r="9"/><path d="M14.8 9.2c-.4-.9-1.4-1.5-2.8-1.5-1.6 0-2.7.8-2.7 2 0 2.5 5.6 1.2 5.6 4.1 0 1.3-1.2 2.2-2.9 2.2-1.5 0-2.6-.7-3-1.6"/><path d="M12 6v12"/>' +
        '</svg><span class="tm-um-status-dot"></span>';
      markUI(btn);
      btn.onclick = function (e) {
        e.stopPropagation();
        openDashboardModal();
      };
    }

    var settingsBtn = wsBar.querySelector('[data-element-id="workspace-tab-settings"], [data-element-id="workspace-tab-models"]');
    if (settingsBtn && settingsBtn.parentElement) {
      if (btn.parentElement !== settingsBtn.parentElement) {
        settingsBtn.parentElement.insertBefore(btn, settingsBtn.nextSibling);
      }
    } else if (btn.parentElement !== wsBar) {
      wsBar.appendChild(btn);
    }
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
    viewBtn.textContent = 'Usage';
    viewBtn.onclick = function () { openDashboardModal(); };
    actions.appendChild(contBtn);
    actions.appendChild(viewBtn);
    existing.appendChild(txt);
    existing.appendChild(actions);
  }

  function updateCachePillAndWarnings() {
    if (!moduleEnabled || !Core || typeof Core.registerComposerButton !== 'function') return;
    ensureStyle();
    var bareId = extractBareChatId();

    var pill = document.getElementById(CACHE_PILL_ID);
    if (!pill) {
      pill = document.createElement('button');
      pill.id = CACHE_PILL_ID;
      pill.type = 'button';
      pill.className = 'cold';
      pill.textContent = '❄️ Cold';
      pill.onclick = function (e) { e.stopPropagation(); openDashboardModal(); };
      Core.registerComposerButton('usage-cache-pill', pill, 5);
    }

    var warnBadge = document.getElementById(WARN_BADGE_ID);
    if (!warnBadge) {
      warnBadge = document.createElement('button');
      warnBadge.id = WARN_BADGE_ID;
      warnBadge.type = 'button';
      warnBadge.onclick = function (e) { e.stopPropagation(); openDashboardModal(); };
      Core.registerComposerButton('usage-cold-warn', warnBadge, 6);
    }

    var info = (activeChatCacheInfo.chatId === bareId && activeChatCacheInfo.lastTurnTs > 0) ? activeChatCacheInfo : null;
    if (!info) {
      pill.style.display = 'none';
      warnBadge.classList.remove('show');
      return;
    }

    pill.style.display = 'inline-flex';
    var remMs = (info.lastTurnTs + info.ttlMs) - Date.now();
    var isCold = remMs <= 0;

    if (isCold) {
      pill.className = 'cold';
      pill.textContent = '❄️ Cold';
      pill.title = 'Prompt cache expired for this chat (~' + fmtTokens(info.estContextTokens) + ' context tok). Click to view Usage & Cache Advisor.';
    } else {
      var secs = Math.ceil(remMs / 1000);
      var mins = Math.floor(secs / 60);
      var remS = secs % 60;
      var timeStr = mins >= 10 ? (mins + 'm') : (mins + 'm ' + (remS < 10 ? '0' : '') + remS + 's');
      pill.className = secs <= 60 ? 'expiring' : '';
      pill.textContent = (info.isExtended ? '🔥 1h ' : '🔥 ') + timeStr;
      pill.title = (info.isExtended ? 'Extended 1h' : 'Standard 5m') + ' prompt cache warm (~' + fmtTokens(info.estContextTokens) + ' context tok). Click for Usage Dashboard.';
    }

    /* Pre-send Cold-Write or Mid-Thread Edit-Prefix Warning */
    var p = getPricingForModel(info.model);
    var writeMult = info.isExtended ? p.cw1h : p.cw5;
    if (midThreadEditRisk.active && (Date.now() - midThreadEditRisk.ts) < 25000) {
      warnBadge.className = 'show';
      warnBadge.textContent = '⚠️ Edit busts cache ~' + fmtMoneyPrimary(midThreadEditRisk.estUsd);
      warnBadge.title = 'Editing/regenerating ' + midThreadEditRisk.turnsBack + ' turns back rewrites ~' + fmtTokens(info.estContextTokens) + ' tokens (~' + fmtMoneyWithSub(midThreadEditRisk.estUsd) + ')';
    } else if (isCold && info.estContextTokens >= 40000) {
      var estColdUsd = (info.estContextTokens / 1e6) * (p.inp * writeMult);
      warnBadge.className = 'show';
      warnBadge.textContent = '❄️ Cold write ~' + fmtMoneyPrimary(estColdUsd);
      warnBadge.title = 'Chat cache is Cold with ~' + fmtTokens(info.estContextTokens) + ' context tokens. Next send will rewrite cache (~' + fmtMoneyWithSub(estColdUsd) + ').';
    } else {
      warnBadge.classList.remove('show');
    }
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
      btn.title = 'API Usage • Rolling 24h: ' + fmtMoneyWithSub(s24.usd);
    }
    updateSoftConfirmBanner(s24.usd);
  }

  /* Track Regenerate / Mid-thread Edit clicks for Rerun tagging & Edit-Prefix Warning */
  document.addEventListener('click', function (e) {
    if (!moduleEnabled) return;
    var btn = e.target && e.target.closest ? e.target.closest('button') : null;
    if (!btn || btn.closest('[data-tm-ui="1"]')) return;
    var label = ((btn.getAttribute('aria-label') || '') + ' ' + (btn.title || '') + ' ' + (btn.textContent || '')).toLowerCase();
    var did = (btn.getAttribute('data-element-id') || '').toLowerCase();
    var isRegen = did.indexOf('regenerate') !== -1 || /\b(?:regenerate|retry)\b/.test(label);
    var isEdit = did.indexOf('edit') !== -1 || /\bedit\b/.test(label);

    if (isRegen) lastRegenClickAt = Date.now();

    if ((isRegen || isEdit) && activeChatCacheInfo.estContextTokens >= 30000 && Core) {
      var blocks = Core.getAssistantBlocks();
      var rb = btn.closest('[data-element-id="response-block"], [class*="message-index-"]');
      if (rb && blocks.length > 2) {
        var idx = -1;
        for (var i = 0; i < blocks.length; i++) {
          if (blocks[i] === rb || blocks[i].contains(rb) || rb.contains(blocks[i])) { idx = i; break; }
        }
        var turnsBack = idx >= 0 ? (blocks.length - 1 - idx) : 0;
        if (turnsBack >= 2) {
          var p = getPricingForModel(activeChatCacheInfo.model);
          var mult = activeChatCacheInfo.isExtended ? p.cw1h : p.cw5;
          midThreadEditRisk = {
            active: true,
            turnsBack: turnsBack,
            estUsd: (activeChatCacheInfo.estContextTokens / 1e6) * p.inp * mult,
            ts: Date.now()
          };
          updateCachePillAndWarnings();
        }
      }
    }
  }, true);

  /* =====================================================================
     FULL USAGE & COST DASHBOARD MODAL
     ===================================================================== */
  function openDashboardModal(initialTab) {
    if (initialTab) activeDashboardTab = initialTab;
    ensureStyle();
    syncAllChatsFromIDB(false, function () {
      if (document.getElementById(MODAL_ID)) renderDashboardModal();
    });
    if (cfg.orSyncEnabled && cfg.orApiKey) {
      fetchOpenRouterLiveStats(false, function () {
        if (document.getElementById(MODAL_ID)) renderDashboardModal();
      });
    }
    renderDashboardModal();
  }

  function renderDashboardModal() {
    var bg = document.getElementById(MODAL_ID);
    if (!bg) {
      bg = document.createElement('div');
      bg.id = MODAL_ID;
      markUI(bg);
      bg.onclick = function (e) { if (e.target === bg) bg.remove(); };
      document.body.appendChild(bg);
    }

    var rangeMsMap = { '15m': 15 * 60000, '24h': 24 * 3600000, '7d': 7 * 86400000, '30d': 30 * 86400000, 'all': 0 };
    var summary = computeRollingSummary(rangeMsMap[activeRange] || 0);
    var s15 = computeRollingSummary(15 * 60000);
    var s24 = computeRollingSummary(24 * 3600000);
    var s7d = computeRollingSummary(7 * 86400000);
    var s30d = computeRollingSummary(30 * 86400000);
    var advisor = computeCacheAdvisor7d();

    var shell = document.createElement('div');
    shell.className = 'tm-um-shell';

    /* Header */
    var head = document.createElement('div');
    head.className = 'tm-um-head';
    var hLeft = document.createElement('div');
    hLeft.innerHTML =
      '<strong style="font-size:14.5px;">💰 API Usage, Costs &amp; Prompt Cache Monitor</strong>' +
      '<div style="font-size:11px;color:#a1a1aa;">Display: ' +
      (cfg.currencyMode === 'AUD'
        ? (cfg.currencyCode + ' Landed (FX ' + cfg.fxRate + ' · GST ' + cfg.gstPct + '% · Fee ' + cfg.cardFeePct + '%)')
        : 'USD Raw') + '</div>';

    var hRight = document.createElement('div');
    hRight.style.cssText = 'display:flex;gap:6px;align-items:center;flex-wrap:wrap;';

    var currToggle = document.createElement('button');
    currToggle.type = 'button';
    currToggle.className = 'tm-um-mini-btn primary';
    currToggle.textContent = cfg.currencyMode === 'AUD' ? '🇦🇺 AUD (Landed)' : '🇺🇸 USD';
    currToggle.onclick = function () {
      cfg.currencyMode = cfg.currencyMode === 'AUD' ? 'USD' : 'AUD';
      saveCfg();
      updateCachePillAndWarnings();
      updateRailBadgeAndHub();
      renderDashboardModal();
    };

    var syncBtn = document.createElement('button');
    syncBtn.type = 'button';
    syncBtn.className = 'tm-um-mini-btn';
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
    closeB.className = 'tm-um-mini-btn';
    closeB.textContent = '✕ Close';
    closeB.onclick = function () { bg.remove(); };

    hRight.appendChild(currToggle);
    hRight.appendChild(syncBtn);
    hRight.appendChild(closeB);
    head.appendChild(hLeft);
    head.appendChild(hRight);
    shell.appendChild(head);

    /* Nav Tabs + Rolling Range Selector */
    var tabsBar = document.createElement('div');
    tabsBar.className = 'tm-um-tabs';
    var leftTabs = document.createElement('div');
    leftTabs.style.cssText = 'display:flex;gap:5px;flex-wrap:wrap;';
    [
      { id: 'overview', label: '📊 Overview' },
      { id: 'threads', label: '🔥 Top Threads' },
      { id: 'log', label: '🧾 Recent Log' },
      { id: 'settings', label: '⚙️ Caps, Currency & Sync' }
    ].forEach(function (tb) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'tm-um-tab' + (activeDashboardTab === tb.id ? ' active' : '');
      b.textContent = tb.label;
      b.onclick = function () { activeDashboardTab = tb.id; renderDashboardModal(); };
      leftTabs.appendChild(b);
    });
    tabsBar.appendChild(leftTabs);

    if (activeDashboardTab !== 'settings') {
      var rightRanges = document.createElement('div');
      rightRanges.style.cssText = 'display:flex;gap:4px;flex-wrap:wrap;';
      [
        { id: '15m', label: '15m' },
        { id: '24h', label: 'Rolling 24h' },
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
      tabsBar.appendChild(rightRanges);
    }
    shell.appendChild(tabsBar);

    /* Body */
    var body = document.createElement('div');
    body.className = 'tm-um-body';

    if (activeDashboardTab === 'overview') {
      var rerunPct = summary.usd > 0 ? Math.round((summary.rerunUsd / summary.usd) * 100) : 0;
      var cacheTotalPrompt = summary.inputTokens + summary.cacheReadTokens + summary.cacheWrite5mTokens + summary.cacheWrite1hTokens;
      var cacheHitPct = cacheTotalPrompt > 0 ? Math.round((summary.cacheReadTokens / cacheTotalPrompt) * 100) : 0;

      /* Top KPI Cards */
      var kpiGrid = document.createElement('div');
      kpiGrid.className = 'tm-um-grid';
      kpiGrid.innerHTML =
        '<div class="tm-um-card"><div class="tm-um-card-lbl">Spend (' + activeRange.toUpperCase() + ')</div><div class="tm-um-card-val">' + fmtMoneyPrimary(summary.usd) + '</div><div class="tm-um-card-sub">' + fmtUsd(summary.usd) + ' USD · ' + summary.count + ' replies</div></div>' +
        '<div class="tm-um-card"><div class="tm-um-card-lbl">15-Min Burn Rate</div><div class="tm-um-card-val">' + fmtMoneyPrimary(s15.usd) + '</div><div class="tm-um-card-sub">' + fmtTokens(s15.nonCachedTokens) + ' non-cached · Cap ' + fmtMoneyPrimary(cfg.burn15mUsd) + '</div></div>' +
        '<div class="tm-um-card"><div class="tm-um-card-lbl">Rerun / Branch Spend</div><div class="tm-um-card-val">' + rerunPct + '%</div><div class="tm-um-card-sub">' + fmtMoneyPrimary(summary.rerunUsd) + ' (' + summary.rerunCount + ' reruns)</div></div>' +
        '<div class="tm-um-card"><div class="tm-um-card-lbl">Cache Hit &amp; Savings</div><div class="tm-um-card-val">' + cacheHitPct + '%</div><div class="tm-um-card-sub">Saved ~' + fmtMoneyPrimary(summary.cacheSavingsUsd) + ' via cache reads</div></div>';
      body.appendChild(kpiGrid);

      /* Rolling Budget Pace Bars */
      var paceCard = document.createElement('div');
      paceCard.className = 'tm-um-card';
      paceCard.innerHTML = '<div class="tm-um-card-lbl" style="margin-bottom:4px;">Rolling Budget Caps</div>';
      [
        { lbl: 'Rolling 24h', cur: s24.usd, warn: cfg.cap24hAmberUsd, max: cfg.cap24hRedUsd },
        { lbl: 'Rolling 7d', cur: s7d.usd, warn: cfg.cap7dUsd * 0.75, max: cfg.cap7dUsd },
        { lbl: 'Rolling 30d', cur: s30d.usd, warn: cfg.cap30dUsd * 0.8, max: cfg.cap30dUsd }
      ].forEach(function (bar) {
        var pct = bar.max > 0 ? Math.min(100, Math.round((bar.cur / bar.max) * 100)) : 0;
        var cls = bar.cur >= bar.max ? 'red' : (bar.cur >= bar.warn ? 'amber' : '');
        var r = document.createElement('div');
        r.style.marginBottom = '6px';
        r.innerHTML =
          '<div style="display:flex;justify-content:space-between;font-size:11.5px;"><span><strong>' + bar.lbl + '</strong></span><span>' + fmtMoneyWithSub(bar.cur) + ' / ' + fmtMoneyPrimary(bar.max) + ' (' + pct + '%)</span></div>' +
          '<div class="tm-um-bar-bg"><div class="tm-um-bar-fill ' + cls + '" style="width:' + pct + '%;"></div></div>';
        paceCard.appendChild(r);
      });
      body.appendChild(paceCard);

      /* OpenRouter Live Balance Card (if configured) */
      if (cfg.orSyncEnabled && cfg.orApiKey && orLiveData) {
        var orCard = document.createElement('div');
        orCard.className = 'tm-um-card';
        orCard.style.borderColor = 'rgba(200,255,0,0.35)';
        if (orLiveData.error) {
          orCard.innerHTML = '<div class="tm-um-card-lbl" style="color:#c8ff00;">OpenRouter Live Key Sync</div><div class="tm-um-card-sub" style="color:#fca5a5;">Error: ' + orLiveData.error + '</div>';
        } else {
          orCard.innerHTML =
            '<div class="tm-um-card-lbl" style="color:#c8ff00;">OpenRouter Live Account Sync (Desktop + Mobile Combined)</div>' +
            '<div style="display:flex;gap:14px;flex-wrap:wrap;font-size:12px;margin-top:3px;">' +
            '<span>Today: <strong>' + fmtMoneyPrimary(orLiveData.usageDaily) + '</strong></span>' +
            '<span>Weekly: <strong>' + fmtMoneyPrimary(orLiveData.usageWeekly) + '</strong></span>' +
            '<span>Monthly: <strong>' + fmtMoneyPrimary(orLiveData.usageMonthly) + '</strong></span>' +
            (orLiveData.limitRemaining !== null ? ('<span>Remaining: <strong style="color:#6ee7b7;">' + fmtMoneyPrimary(orLiveData.limitRemaining) + '</strong></span>') : '') +
            '</div>';
        }
        body.appendChild(orCard);
      }

      /* Standard (5m) vs Extended (1h) Cache Advisor */
      var advDiv = document.createElement('div');
      advDiv.className = 'tm-um-advisor';
      if (advisor.misses > 0) {
        advDiv.innerHTML =
          '<strong>💡 Standard (5m) vs. Extended (1h) Cache Advisor (Last 7 Days):</strong><br/>' +
          advisor.misses + ' cache miss(es) occurred in the 5–60 minute gap between story turns, costing ~<strong>' + fmtMoneyWithSub(advisor.extraCostUsd) + '</strong> extra. ' +
          (advisor.netSavingsWith1hUsd > 0.01
            ? ('Switching to <strong>Extended (1h)</strong> caching would have saved ~<strong style="color:#6ee7b7;">' + fmtMoneyWithSub(advisor.netSavingsWith1hUsd) + '</strong> net!')
            : 'Standard 5m caching is currently still cheaper than 1h Extended for your pacing.');
      } else {
        advDiv.innerHTML =
          '<strong>💡 Standard (5m) vs. Extended (1h) Cache Advisor (Last 7 Days):</strong> No large (>10K tok) cache misses detected in the 5–60 minute gap window this week.';
      }
      body.appendChild(advDiv);

      /* Token Breakdown + By Model */
      var tokCard = document.createElement('div');
      tokCard.className = 'tm-um-card';
      tokCard.innerHTML =
        '<div class="tm-um-card-lbl">Token Split (' + activeRange.toUpperCase() + ')</div>' +
        '<div style="display:flex;gap:12px;flex-wrap:wrap;font-size:11.5px;margin-top:2px;">' +
        '<span>Input: <strong>' + fmtTokens(summary.inputTokens) + '</strong></span>' +
        '<span>Output: <strong>' + fmtTokens(summary.outputTokens) + '</strong></span>' +
        '<span style="color:#6ee7b7;">Cache Read: <strong>' + fmtTokens(summary.cacheReadTokens) + '</strong></span>' +
        '<span style="color:#fcd34d;">Cache Write (5m): <strong>' + fmtTokens(summary.cacheWrite5mTokens) + '</strong></span>' +
        '<span style="color:#c4b5fd;">Cache Write (1h): <strong>' + fmtTokens(summary.cacheWrite1hTokens) + '</strong></span>' +
        '</div>';
      body.appendChild(tokCard);

      var modelsArr = Object.values(summary.byModel).sort(function (a, b) { return b.usd - a.usd; });
      var mdlCard = document.createElement('div');
      mdlCard.className = 'tm-um-card';
      mdlCard.innerHTML = '<div class="tm-um-card-lbl" style="margin-bottom:4px;">Breakdown By Model</div>';
      if (!modelsArr.length) {
        mdlCard.appendChild(document.createTextNode('No usage recorded in this window yet.'));
      } else {
        var maxM = modelsArr[0].usd || 1;
        modelsArr.slice(0, 12).forEach(function (m) {
          var pct = Math.max(3, Math.round((m.usd / maxM) * 100));
          var row = document.createElement('div');
          row.style.marginBottom = '6px';
          row.innerHTML =
            '<div style="display:flex;justify-content:space-between;font-size:11.5px;"><strong>' + m.model + '</strong><span>' + fmtMoneyPrimary(m.usd) + ' (' + fmtUsd(m.usd) + ') · ' + fmtTokens(m.tokens) + ' tok · ' + m.count + 'x</span></div>' +
            '<div class="tm-um-bar-bg"><div class="tm-um-bar-fill" style="width:' + pct + '%;"></div></div>';
          mdlCard.appendChild(row);
        });
      }
      body.appendChild(mdlCard);
    } else if (activeDashboardTab === 'threads') {
      var chatsArr = Object.values(summary.byChat).sort(function (a, b) { return b.usd - a.usd; });
      if (!chatsArr.length) {
        body.textContent = 'No thread usage found in this window.';
      } else {
        chatsArr.slice(0, 20).forEach(function (c, idx) {
          var row = document.createElement('div');
          row.className = 'tm-um-row';
          var left = document.createElement('div');
          left.innerHTML =
            '<strong>#' + (idx + 1) + ' ' + c.title + '</strong>' +
            '<div style="font-size:10.5px;color:#a1a1aa;">' + c.count + ' replies · ' + fmtTokens(c.tokens) + ' tok' + (c.rerunUsd > 0 ? (' · Reruns: ' + fmtMoneyPrimary(c.rerunUsd)) : '') + '</div>';
          var right = document.createElement('div');
          right.style.cssText = 'display:flex;align-items:center;gap:8px;';
          var costSpan = document.createElement('strong');
          costSpan.style.color = '#6ee7b7';
          costSpan.textContent = fmtMoneyWithSub(c.usd);
          right.appendChild(costSpan);
          if (c.chatId && c.chatId !== 'unknown') {
            var openBtn = document.createElement('button');
            openBtn.type = 'button';
            openBtn.className = 'tm-um-mini-btn primary';
            openBtn.textContent = '↗ Open';
            openBtn.onclick = function () {
              bg.remove();
              window.location.hash = '#chat=' + c.chatId;
            };
            right.appendChild(openBtn);
          }
          row.appendChild(left);
          row.appendChild(right);
          body.appendChild(row);
        });
      }
    } else if (activeDashboardTab === 'log') {
      var list = summary.matchedEvents.slice(0, 40);
      if (!list.length) {
        body.textContent = 'No replies logged in this timeframe.';
      } else {
        list.forEach(function (ev) {
          var dt = new Date(ev.ts || Date.now());
          var timeStr = dt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) + ' ' + dt.toLocaleDateString([], { month: 'short', day: 'numeric' });
          var cw = (ev.cacheWrite5mTokens || 0) + (ev.cacheWrite1hTokens || 0);
          var badge = ev.cacheReadTokens > 5000 ? '🔥 Cache Hit' : (cw > 10000 ? '❄️ Cache Write' : '');
          var row = document.createElement('div');
          row.className = 'tm-um-row';
          row.innerHTML =
            '<div><strong>' + ev.chatTitle + '</strong> ' + (ev.isRerun ? '<span style="color:#fcd34d;font-size:10px;">[Rerun]</span> ' : '') +
            '<div style="font-size:10.5px;color:#a1a1aa;">' + timeStr + ' · ' + ev.model + ' · ' + fmtTokens(ev.totalTokens) + ' tok' + (badge ? (' · ' + badge) : '') + '</div></div>' +
            '<div style="text-align:right;"><strong>' + fmtMoneyPrimary(ev.usd) + '</strong><div style="font-size:10px;color:#a1a1aa;">' + fmtUsd(ev.usd) + ' USD</div></div>';
          body.appendChild(row);
        });
      }
    } else if (activeDashboardTab === 'settings') {
      function mkField(label, key, type, step) {
        var wrap = document.createElement('label');
        wrap.style.cssText = 'display:flex;flex-direction:column;gap:3px;font-size:11px;color:#d4d4d8;';
        wrap.textContent = label;
        var inp = document.createElement('input');
        inp.className = 'tm-um-input';
        inp.type = type || 'number';
        if (step) inp.step = step;
        inp.value = cfg[key] !== undefined ? cfg[key] : '';
        inp.onchange = function () {
          cfg[key] = (type === 'text' || type === 'password') ? inp.value.trim() : (parseFloat(inp.value) || 0);
          saveCfg();
          updateCachePillAndWarnings();
          updateRailBadgeAndHub();
        };
        wrap.appendChild(inp);
        return wrap;
      }

      /* 1. Landed Currency Card */
      var curCard = document.createElement('div');
      curCard.className = 'tm-um-card';
      curCard.innerHTML = '<div class="tm-um-card-lbl">Landed Currency Settings</div>';
      var curGrid = document.createElement('div');
      curGrid.className = 'tm-um-set-grid';
      curGrid.appendChild(mkField('FX Rate (USD → AUD)', 'fxRate', 'number', '0.01'));
      curGrid.appendChild(mkField('Tax / GST (%)', 'gstPct', 'number', '0.5'));
      curGrid.appendChild(mkField('Card FX Fee (%)', 'cardFeePct', 'number', '0.1'));
      curCard.appendChild(curGrid);
      body.appendChild(curCard);

      /* 2. Rolling Alert Thresholds Card */
      var capCard = document.createElement('div');
      capCard.className = 'tm-um-card';
      capCard.innerHTML = '<div class="tm-um-card-lbl">Rolling Burn Caps (USD Base) &amp; Behavior</div>';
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
      togglesRow.style.cssText = 'display:flex;gap:14px;flex-wrap:wrap;margin-top:8px;font-size:11.5px;';
      function mkChk(lbl, k) {
        var l = document.createElement('label');
        l.style.cssText = 'display:inline-flex;align-items:center;gap:5px;cursor:pointer;';
        var c = document.createElement('input');
        c.type = 'checkbox';
        c.checked = !!cfg[k];
        c.onchange = function () { cfg[k] = c.checked; saveCfg(); updateRailBadgeAndHub(); };
        l.appendChild(c);
        l.appendChild(document.createTextNode(lbl));
        return l;
      }
      togglesRow.appendChild(mkChk('Enable fading in-chat burn alerts', 'alertsEnabled'));
      togglesRow.appendChild(mkChk('Soft-confirm banner when Rolling 24h hits 100%', 'softConfirm24h'));
      capCard.appendChild(togglesRow);

      var ttlRow = document.createElement('div');
      ttlRow.style.cssText = 'display:flex;align-items:center;gap:8px;margin-top:6px;font-size:11.5px;';
      ttlRow.innerHTML = '<span>Cache TTL Countdown Mode:</span>';
      var ttlSel = document.createElement('select');
      ttlSel.className = 'tm-um-input';
      ttlSel.style.width = 'auto';
      [
        { v: 'auto', t: 'Auto (5m Standard / 1h if Extended detected)' },
        { v: '5m', t: 'Always 5m Standard' },
        { v: '1h', t: 'Always 1h Extended' }
      ].forEach(function (o) {
        var opt = document.createElement('option');
        opt.value = o.v;
        opt.textContent = o.t;
        if (cfg.cacheTtlPref === o.v) opt.selected = true;
        ttlSel.appendChild(opt);
      });
      ttlSel.onchange = function () { cfg.cacheTtlPref = ttlSel.value; saveCfg(); syncActiveChatFromIDB(); };
      ttlRow.appendChild(ttlSel);
      capCard.appendChild(ttlRow);
      body.appendChild(capCard);

      /* 3. OpenRouter Live Sync Card */
      var orSetCard = document.createElement('div');
      orSetCard.className = 'tm-um-card';
      orSetCard.innerHTML = '<div class="tm-um-card-lbl">Optional OpenRouter Live Key Sync (PC + Mobile Sync)</div><div class="tm-um-card-sub">Stored locally in this browser only; calls GET openrouter.ai/api/v1/key to display exact account spend &amp; remaining credits.</div>';
      var orGrid = document.createElement('div');
      orGrid.style.cssText = 'display:flex;gap:8px;align-items:flex-end;flex-wrap:wrap;margin-top:6px;';
      var keyField = mkField('OpenRouter API Key (sk-or-...)', 'orApiKey', 'password');
      keyField.style.flex = '1 1 240px';
      orGrid.appendChild(keyField);
      orGrid.appendChild(mkChk('Enable Live Sync', 'orSyncEnabled'));
      var testOrBtn = document.createElement('button');
      testOrBtn.type = 'button';
      testOrBtn.className = 'tm-um-mini-btn primary';
      testOrBtn.textContent = '↻ Sync Now';
      testOrBtn.onclick = function () {
        testOrBtn.textContent = '⏳ Syncing...';
        fetchOpenRouterLiveStats(true, function () { renderDashboardModal(); });
      };
      orGrid.appendChild(testOrBtn);
      orSetCard.appendChild(orGrid);
      body.appendChild(orSetCard);

      /* 4. Cross-Device Export / Import JSON (Deduplicated Merge) */
      var ioCard = document.createElement('div');
      ioCard.className = 'tm-um-card';
      ioCard.innerHTML = '<div class="tm-um-card-lbl">Cross-Device Log Sync (Export / Import JSON)</div><div class="tm-um-card-sub">Merge desktop &amp; phone usage logs cleanly with automatic deduplication by message timestamp + chat ID.</div>';
      var ioBtns = document.createElement('div');
      ioBtns.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap;margin-top:6px;';

      var expBtn = document.createElement('button');
      expBtn.type = 'button';
      expBtn.className = 'tm-um-mini-btn primary';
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
      impBtn.className = 'tm-um-mini-btn';
      impBtn.textContent = '⬆ Import & Merge JSON';
      impBtn.onclick = function () { impFile.click(); };

      ioBtns.appendChild(expBtn);
      ioBtns.appendChild(impBtn);
      ioBtns.appendChild(impFile);
      ioCard.appendChild(ioBtns);
      body.appendChild(ioCard);
    }

    shell.appendChild(body);
    bg.innerHTML = '';
    bg.appendChild(shell);
  }

  /* =====================================================================
     PUBLIC API (Used by Hub Mobile Summary Strip + Direct Opening)
     ===================================================================== */
  window.TMUsageMonitor = {
    open: openDashboardModal,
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

  function startCountdownLoop() {
    if (countdownTimer) return;
    countdownTimer = setInterval(function () {
      if (moduleEnabled) updateCachePillAndWarnings();
    }, 1000);
  }

  function stopCountdownLoop() {
    if (countdownTimer) { clearInterval(countdownTimer); countdownTimer = null; }
  }

  function teardown() {
    stopCountdownLoop();
    [RAIL_BTN_ID, CACHE_PILL_ID, WARN_BADGE_ID, SOFT_CONFIRM_ID, TOAST_ID, MODAL_ID].forEach(function (id) {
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
      startCountdownLoop();
      syncActiveChatFromIDB();
      /* Light background historical hydrate once on boot so Rolling 24h / 7d is immediately populated */
      setTimeout(function () { syncAllChatsFromIDB(false); }, 1200);
      if (cfg.orSyncEnabled && cfg.orApiKey) {
        setTimeout(function () { fetchOpenRouterLiveStats(false); }, 2000);
      }
      if (Core) {
        Core.onDomChange('tm-usage-monitor', function () {
          mountLeftSidebarButton();
          updateCachePillAndWarnings();
        }, { debounce: 350, pauseDuringStream: true });
        Core.onChatChange('tm-usage-monitor', function () {
          midThreadEditRisk = { active: false, turnsBack: 0, estUsd: 0, ts: 0 };
          setTimeout(function () { syncActiveChatFromIDB(); }, 250);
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
