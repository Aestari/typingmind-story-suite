(function () {
  'use strict';

  if (window.location.search.indexOf('tm_safe=1') !== -1 || localStorage.getItem('tm_ext_disable') === '1') {
    return;
  }

  var MODAL_ID = 'tm-training-lab-modal';
  var STYLE_ID = 'tm-training-lab-style';

  function initTrainingLab(engine) {
    if (!engine || engine._trainingLabAttached) return;
    engine._trainingLabAttached = true;

    var el = engine.el;
    var state = engine.state;
    var KEYS = engine.KEYS;

    var labState = {
      isOpen: false,
      viewMode: 'popup', // 'popup' | 'sidebar'
      activeTab: 'rulebook', // 'rulebook' | 'miner' | 'distill'
      rulebookTier: '1', // '1' | '2' | '3' | 'allowed'
      showDocPreview: false,
      showAllAgentsT1: false,
      editingWatchlistId: '',
      /* Miner state */
      minerLoading: false,
      minerStatus: '',
      minerFolders: [],
      minerSelectedFolder: '__ALL__',
      minerClusters: [],
      minerChecked: {},
      minerExpanded: {},
      /* Distillation state */
      distillT1: true,
      distillT2: true,
      distillT3: true,
      distillExceptions: true,
      distillIncludeBaseline: true,
      distillModel: '__ALL__'
    };
    var labPopoutWin = null;
    var docInspectorWin = null;

    var LAB_CSS = [
      '#' + MODAL_ID + ' { position: fixed; inset: 0; z-index: 10040; background: rgba(0, 0, 0, 0.74); display: flex; align-items: center; justify-content: center; padding: 14px; box-sizing: border-box; font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; color: #f4f4f5; }',
      '#' + MODAL_ID + '.sidebar-dock { inset: 0 0 0 auto; width: var(--tm-sl-sidebar-w, 460px); max-width: 94vw; background: transparent; padding: 0; justify-content: flex-end; pointer-events: auto; }',
      '.tm-lab-resize-grip { position: absolute; left: 0; top: 0; bottom: 0; width: 7px; cursor: ew-resize; z-index: 10; background: transparent; transition: background-color 0.15s; }',
      '.tm-lab-resize-grip:hover, .tm-lab-resize-grip.dragging { background: rgba(167, 139, 250, 0.55); }',
      '.tm-lab-mark { background: rgba(245, 158, 11, 0.28); color: #fef08a; border-bottom: 1.5px solid rgba(251, 191, 36, 0.75); border-radius: 3px; padding: 0 2px; font-weight: 600; }',
      '.tm-lab-exc-row { display: flex; flex-wrap: wrap; gap: 4px; align-items: center; }',
      '.tm-lab-exc-chip { display: inline-flex; align-items: center; gap: 4px; padding: 1px 6px; border-radius: 4px; background: rgba(16, 185, 129, 0.16); border: 1px solid rgba(52, 211, 153, 0.45); color: #6ee7b7; font-size: 10px; font-weight: 600; }',
      '.tm-lab-exc-x { background: transparent; border: none; color: #a7f3d0; cursor: pointer; padding: 0 2px; font-size: 11px; line-height: 1; }',
      '.tm-lab-exc-x:hover { color: #fff; }',
      '.tm-lab-doc-split { display: grid; grid-template-columns: 1.65fr 1fr; gap: 12px; flex: 1 1 auto; min-height: 0; overflow: hidden; padding: 12px 14px; }',
      '.tm-lab-doc-pane { overflow-y: auto; background: #0d0d11; border: 1px solid rgba(255,255,255,0.12); border-radius: 9px; padding: 12px 14px; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12px; line-height: 1.6; white-space: pre-wrap; }',
      '.tm-lab-doc-line { padding: 1px 6px; border-radius: 4px; border-left: 3px solid transparent; }',
      '.tm-lab-doc-line.matched-t1 { background: rgba(167, 139, 250, 0.16); border-left-color: #a78bfa; }',
      '.tm-lab-doc-line.matched-guide { background: rgba(56, 189, 248, 0.16); border-left-color: #38bdf8; }',
      '.tm-lab-shell { width: min(1060px, 96vw); height: min(88vh, 860px); background: #141418; border: 1px solid rgba(167, 139, 250, 0.45); border-radius: 13px; box-shadow: 0 24px 60px rgba(0,0,0,0.82); display: flex; flex-direction: column; overflow: hidden; }',
      '#' + MODAL_ID + '.sidebar-dock .tm-lab-shell { width: 100%; height: 100vh; border-radius: 0; border-right: none; border-top: none; border-bottom: none; border-left: 2px solid rgba(167, 139, 250, 0.5); }',
      '.tm-lab-win-shell { width: 100vw; height: 100vh; background: #141418; display: flex; flex-direction: column; overflow: hidden; font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; color: #f4f4f5; }',
      '.tm-lab-head { padding: 11px 16px; background: #101014; border-bottom: 1px solid rgba(255,255,255,0.1); display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; }',
      '.tm-lab-title { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }',
      '.tm-lab-agent-pill { font-size: 11px; padding: 2px 8px; border-radius: 999px; background: rgba(56,189,248,0.14); border: 1px solid rgba(56,189,248,0.38); color: #7dd3fc; font-weight: 600; }',
      '.tm-lab-tabs { display: flex; gap: 6px; padding: 8px 16px; background: #121216; border-bottom: 1px solid rgba(255,255,255,0.1); flex-wrap: wrap; }',
      '.tm-lab-tab { padding: 6px 12px; border-radius: 7px; border: 1px solid rgba(255,255,255,0.14); background: #1e1e24; color: #d4d4d8; font-size: 12px; font-weight: 600; cursor: pointer; }',
      '.tm-lab-tab:hover { background: #2c2c34; color: #fff; }',
      '.tm-lab-tab.active { background: rgba(139, 92, 246, 0.24); border-color: rgba(167, 139, 250, 0.65); color: #ede9fe; }',
      '.tm-lab-body { flex: 1 1 auto; overflow-y: auto; padding: 14px 16px; display: flex; flex-direction: column; gap: 12px; }',
      '.tm-lab-foot { padding: 10px 16px; background: #101014; border-top: 1px solid rgba(255,255,255,0.1); display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }',
      '.tm-lab-subbar { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }',
      '.tm-lab-pill { padding: 5px 10px; border-radius: 7px; border: 1px solid rgba(255,255,255,0.15); background: #222228; color: #d4d4d8; font-size: 11.5px; font-weight: 600; cursor: pointer; }',
      '.tm-lab-pill:hover { background: #2f2f38; color: #fff; }',
      '.tm-lab-pill.active { background: rgba(56,189,248,0.2); border-color: rgba(56,189,248,0.62); color: #bae6fd; }',
      '.tm-lab-btn { padding: 6px 11px; border-radius: 7px; border: 1px solid rgba(255,255,255,0.18); background: #27272a; color: #f4f4f5; font-size: 11.5px; font-weight: 600; cursor: pointer; display: inline-flex; align-items: center; gap: 5px; }',
      '.tm-lab-btn:hover { background: #3f3f46; }',
      '.tm-lab-btn.primary { background: rgba(56,189,248,0.22); border-color: rgba(56,189,248,0.6); color: #bae6fd; }',
      '.tm-lab-btn.primary:hover { background: rgba(56,189,248,0.34); color: #fff; }',
      '.tm-lab-btn.violet { background: rgba(139,92,246,0.25); border-color: rgba(167,139,250,0.65); color: #ede9fe; }',
      '.tm-lab-btn.violet:hover { background: rgba(139,92,246,0.4); color: #fff; }',
      '.tm-lab-btn.emerald { background: rgba(16,185,129,0.2); border-color: rgba(52,211,153,0.55); color: #a7f3d0; }',
      '.tm-lab-btn.danger { background: rgba(239,68,68,0.16); border-color: rgba(248,113,113,0.45); color: #fca5a5; }',
      '.tm-lab-btn.sm { padding: 3px 7px; font-size: 10.5px; border-radius: 5px; }',
      '.tm-lab-card { background: #1a1a20; border: 1px solid rgba(255,255,255,0.1); border-radius: 9px; padding: 10px 12px; display: flex; flex-direction: column; gap: 8px; }',
      '.tm-lab-card.t1 { border-left: 3px solid #f87171; }',
      '.tm-lab-card.t2 { border-left: 3px solid #f59e0b; }',
      '.tm-lab-card.t3 { border-left: 3px solid #eab308; }',
      '.tm-lab-card.ok { border-left: 3px solid #34d399; }',
      '.tm-lab-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }',
      '.tm-lab-muted { font-size: 11px; color: #a1a1aa; line-height: 1.45; }',
      '.tm-lab-input, .tm-lab-select, .tm-lab-textarea { width: 100%; box-sizing: border-box; background: #0e0e12; color: #e4e4e7; border: 1px solid rgba(255,255,255,0.18); border-radius: 6px; padding: 6px 9px; font-size: 11.5px; font-family: inherit; }',
      '.tm-lab-textarea { resize: vertical; line-height: 1.5; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }',
      '.tm-lab-grid-2 { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 8px; }',
      '.tm-lab-badge { display: inline-flex; align-items: center; gap: 3px; padding: 2px 6px; border-radius: 5px; font-size: 10px; font-weight: 700; background: rgba(255,255,255,0.08); color: #e4e4e7; }',
      '.tm-lab-badge.amber { background: rgba(245,158,11,0.2); color: #fcd34d; border: 1px solid rgba(251,191,36,0.45); }',
      '.tm-lab-badge.sky { background: rgba(56,189,248,0.16); color: #7dd3fc; border: 1px solid rgba(56,189,248,0.4); }',
      '.tm-lab-badge.red { background: rgba(239,68,68,0.2); color: #fca5a5; border: 1px solid rgba(248,113,113,0.45); }',
      '.tm-lab-badge.emerald { background: rgba(16,185,129,0.18); color: #6ee7b7; border: 1px solid rgba(52,211,153,0.45); }',
      '.tm-lab-doc-banner { background: #101015; border: 1px solid rgba(255,255,255,0.12); border-radius: 7px; padding: 7px 10px; display: flex; flex-direction: column; gap: 5px; font-size: 11.5px; }',
      '.tm-lab-doc-row { display: flex; align-items: baseline; gap: 6px; flex-wrap: wrap; line-height: 1.4; }',
      '.tm-lab-doc-label { font-weight: 700; color: #a1a1aa; white-space: nowrap; flex-shrink: 0; }',
      '.tm-lab-doc-title { font-weight: 600; color: #f4f4f5; word-break: break-word; }'
    ].join('\n');

    function ensureLabStyle() {
      if (!document.head || document.getElementById(STYLE_ID)) return;
      var s = document.createElement('style');
      s.id = STYLE_ID;
      s.textContent = LAB_CSS;
      if (window.TMCore) window.TMCore.markUI(s);
      document.head.appendChild(s);
    }

    /* =====================================================================
       GUIDELINES LIBRARY & DEDUPLICATED TIER-1 EXTRACTOR
       ===================================================================== */
    function upsertGuidelineIntoLibrary(name, content, associatedAgentName) {
      var cleanName = (name || 'Uploaded Guidelines.txt').trim();
      var cleanContent = (content || '').trim();
      if (!cleanContent) return null;
      if (!Array.isArray(state.savedGuidelinesLibrary)) state.savedGuidelinesLibrary = [];

      var existing = state.savedGuidelinesLibrary.find(function (g) {
        return g && (g.name || '').toLowerCase() === cleanName.toLowerCase();
      });
      if (existing) {
        existing.content = cleanContent;
        existing.updatedAt = Date.now();
        if (associatedAgentName) existing.agentName = associatedAgentName;
        state.activeGuidelineId = existing.id;
      } else {
        var newEntry = {
          id: 'guide-' + Date.now(),
          name: cleanName,
          content: cleanContent,
          agentName: associatedAgentName || state.detectedAgentLabel || '',
          updatedAt: Date.now()
        };
        state.savedGuidelinesLibrary.unshift(newEntry);
        state.activeGuidelineId = newEntry.id;
      }
      state.savedGuidelinesText = cleanContent;
      state.detectedGuidelineDocName = cleanName;
      var agKey = (associatedAgentName || state.detectedAgentLabel || '').toLowerCase().trim();
      if (agKey) {
        state.agentToGuidelineMap[agKey] = state.activeGuidelineId;
      }
      engine.saveJSON(KEYS.activeGuideId, state.activeGuidelineId);
      engine.saveJSON(KEYS.agentGuideMap, state.agentToGuidelineMap);
      engine.saveAllState();
      return state.activeGuidelineId;
    }

    function escapeRx(s) {
      return String(s || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    }

    function cleanQuotedToken(raw) {
      return String(raw || '').replace(/^[\s"'“”‘’.,;:!?—-]+|[\s"'“”‘’.,;:!?—-]+$/g, '').trim();
    }

    function parseLineFrequencyCap(line) {
      var low = (line || '').toLowerCase();
      if (/\b(?:three|3)\s*(?:times|x)?\s*(?:per|in a|in one)\s*paragraph\b/.test(low)) return { mode: 'cap', minPerParagraph: 3, minPerReply: 0 };
      if (/\b(?:two|twice|2)\s*(?:times|x)?\s*(?:per|in a|in one)\s*paragraph\b/.test(low)) return { mode: 'cap', minPerParagraph: 2, minPerReply: 0 };
      if (/\b(?:four|4)\s*(?:times|x)?\s*(?:per|in a|in one)\s*paragraph\b/.test(low)) return { mode: 'cap', minPerParagraph: 4, minPerReply: 0 };
      if (/\b(?:excessive repetition|repeatedly|overus(?:e|ing)|crutch|vary\b.*\brepetition)\b/.test(low)) return { mode: 'cap', minPerParagraph: 0, minPerReply: 4 };
      return null;
    }

    function extractExceptionPhrasesFromLine(line) {
      var out = [];
      var excPart = '';
      var excMatch = (line || '').match(/\b(?:reserve for|except(?:\s+for|\s+when)?|allow(?:ed)?(?:\s+only)?|only\s+(?:in|for|when))\b([\s\S]+)$/i);
      if (excMatch && excMatch[1]) excPart = excMatch[1];
      if (!excPart) return out;
      var qRx = /["“]([^"”\n]{2,55})["”]/g;
      var qm;
      while ((qm = qRx.exec(excPart)) !== null) {
        var cleaned = cleanQuotedToken(qm[1]);
        if (cleaned.length >= 2 && out.indexOf(cleaned) === -1) out.push(cleaned);
      }
      return out;
    }

    function expandSlashPhraseVariants(phrase) {
      var p = cleanQuotedToken(phrase);
      if (!p) return [];
      /* Skip template placeholders like "Not X, it was Y", "kept [verb]ing", "still X, still Y" */
      if (/\[[^\]]+\]|\b[XYZAB]\b(?:\s|,|\.)|\.\.\.|…/.test(p)) return [];
      /* Split clean word/word variants like "obscene/obscenely" or "despite himself/herself" */
      var slashMatch = p.match(/^([^/]*?)([A-Za-z']+)[/]([A-Za-z']+)([^/]*)$/);
      if (slashMatch) {
        var pre = slashMatch[1] || '';
        var a = slashMatch[2] || '';
        var b = slashMatch[3] || '';
        var post = slashMatch[4] || '';
        if (a.length >= 2 && b.length >= 2) {
          return [cleanQuotedToken(pre + a + post), cleanQuotedToken(pre + b + post)].filter(Boolean);
        }
      }
      return [p];
    }

    function extractTier1RulesFromDocs(sysText, guideText) {
      var sources = [];
      if (guideText && guideText.trim()) sources.push({ type: 'guideline', text: guideText });
      if (sysText && sysText.trim()) sources.push({ type: 'system', text: sysText });
      if (!sources.length) return { added: 0, total: 0 };

      var activeAgKey = (typeof engine.getActiveAgentKey === 'function') ? engine.getActiveAgentKey() : '';
      var activeAgLabel = state.detectedAgentLabel || '';

      /* Auto-clean known false positives from older "cut-off" bug ("Urgh", "Ngh") */
      state.sysExtractedRules = (state.sysExtractedRules || []).filter(function (r) {
        if (!r) return false;
        if (/^Avoid "(?:Urgh|Ngh)"$/i.test(r.name || '') && /cut-off sounds/i.test(r.guidance || '')) return false;
        return true;
      });

      var existingNorms = {};
      (state.sysExtractedRules || []).forEach(function (r) {
        if (!r || !r.regexSource) return;
        if (r.agentKey && activeAgKey && r.agentKey !== activeAgKey) return;
        existingNorms[r.regexSource.toLowerCase()] = true;
      });

      var added = 0;
      /* Careful negative-directive matcher: NEVER triggers on "cut-off", includes "minimize", ignores "not only/merely/just" */
      var negRx = /\b(?:never|avoid|do not|don't|forbid|forbidden|ban|banned|prohibited|must not|shall not|eliminate|minimize|cut\s+(?:out|all|these|generic)|not)\b([^.\n;]{2,220})/gi;
      var quotedRx = /["“]([^"”\n]{2,65})["”]/g;
      var STOP_WORDS_RX = /^(?:the|and|for|with|that|this|from|into|not|yes|no|use|or|as|in|on|to|of|a|an|it|is|was|be|are|lesser|more|less)$/i;

      function pushExtractedPhrase(rawPhrase, srcType, lineIdx, trimmedLine, capInfo, excludePhrases, isContextualLine) {
        var variants = expandSlashPhraseVariants(rawPhrase);
        variants.forEach(function (phrase) {
          if (added >= 120) return;
          if (!phrase || phrase.length < 2 || phrase.length > 60) return;
          if (STOP_WORDS_RX.test(phrase)) return;
          /* Skip ultra-generic 2-letter tokens unless explicitly meaningful */
          if (phrase.length === 2 && !/^(?:ok|oh)$/i.test(phrase)) return;

          var rxSrc = '\\b' + escapeRx(phrase).replace(/\s+/g, '\\s+') + '\\b';
          var normKey = rxSrc.toLowerCase();
          if (existingNorms[normKey]) return;
          existingNorms[normKey] = true;

          var rxObj = null;
          try { rxObj = new RegExp(rxSrc, 'gi'); } catch (e) { rxObj = null; }
          if (!rxObj) return;

          var ruleMode = capInfo ? 'cap' : (isContextualLine ? 'contextual' : 'hard');
          var ruleId = (srcType === 'guideline' ? 'guidedont-' : 'sysdont-') + Date.now() + '-' + lineIdx + '-' + added;
          state.sysExtractedRules.push({
            id: ruleId,
            name: (capInfo ? 'Overuse: "' : 'Avoid "') + phrase + '"',
            category: 'System / Guidelines',
            origin: srcType === 'guideline' ? 'guideline' : 'system',
            docSource: srcType,
            agentKey: activeAgKey,
            agentLabel: activeAgLabel,
            tier: 1,
            mode: ruleMode,
            minPerParagraph: capInfo ? (capInfo.minPerParagraph || 0) : 0,
            minPerReply: capInfo ? (capInfo.minPerReply || 0) : 0,
            excludePhrases: (excludePhrases || []).slice(),
            regexSource: rxSrc,
            regexFlags: 'gi',
            regex: rxObj,
            guidance: trimmedLine.slice(0, 220)
          });
          added++;
        });
      }

      sources.forEach(function (src) {
        var lines = src.text.split(/\r?\n/);
        var sectionProhibition = null; /* { contextual: bool, capInfo: obj|null, heading: string } */

        lines.forEach(function (line, lineIdx) {
          if (added >= 120) return;
          var trimmed = line.trim();
          if (!trimmed) {
            /* Keep sectionProhibition across single blank lines only if it was an ALL-CAPS / heading block, otherwise clear on non-bullet later */
            return;
          }
          if (/^[=\-_]{4,}$/.test(trimmed)) {
            sectionProhibition = null;
            return;
          }

          /* Skip positive example / vocabulary palette lines so we NEVER ban good terms or valid character sounds */
          if (/^(?:correct|strong|good|example\s*structure|implementation|rotate\s+between|for\s+flesh|for\s+arousal|for\s+transformation|clinical\s+precision|crude\s+directness|literary\s+elevation|playful\/sensual|dialogue\s+naturalism|when\s+to\s+use|mandatory\s+constraints|word\s+choice\s+tests|rhythm\s+patterns)\s*[:—-]?/i.test(trimmed)) {
            sectionProhibition = null;
            return;
          }
          if (/\b(?:characters\s+produce|accepting\s+characters|resistant\s+characters)\b/i.test(trimmed) && !/\b(?:never|avoid|prohibited|forbid|ban)\b/i.test(trimmed)) {
            return;
          }

          /* Detect Major Headings & Prohibition Section Headers */
          var isMarkdownHeading = /^#{1,4}\s+/.test(trimmed);
          var isProhibitionHeader =
            /^(?:\*\*|#{1,4}\s*)?(?:prohibited|avoid|never\s+use|restricted\s+intensity|empty\s+abstractions|rhetorical\s+timing|identity\s+commentary|action\s+telegraphing|redundant\s+state-listing|non-resistant\s+implementation)[^.\n]{0,110}(?:\*\*)?:?$/i.test(trimmed) ||
            /\((?:prohibited|ai\s+crutches|ai\s+failure\s+patterns[^)]*)\)\s*:?$/i.test(trimmed) ||
            /\b(?:following\s+are\s+prohibited|prohibited\s+constructions|prohibited\s+formulas|prohibited\s+metaphor\s+defaults|prohibited\s+narrative\s+interruptions|avoid\s+any\s+phrasing\s+that)\b[^.\n]{0,80}:$/i.test(trimmed);

          if (isProhibitionHeader) {
            var hCap = parseLineFrequencyCap(trimmed);
            var hCtx = /\b(?:non-resistant|when\s+prompt|contextual|unless|metaphor\s+defaults|once\s+per\s+500)\b/i.test(trimmed);
            sectionProhibition = { heading: trimmed, capInfo: hCap, contextual: hCtx };
            /* Fall through in case the heading line itself also contains inline quoted phrases */
          } else if (isMarkdownHeading || (/^[A-Z][A-Z0-9\s\-\/()]{6,}:?$/.test(trimmed) && !/prohibit|avoid|never|ban|forbid/i.test(trimmed))) {
            sectionProhibition = null;
          }

          if (trimmed.length < 6) return;

          var capInfo = parseLineFrequencyCap(trimmed) || (sectionProhibition ? sectionProhibition.capInfo : null);
          var excludePhrases = extractExceptionPhrasesFromLine(trimmed);
          var isContextualLine = excludePhrases.length > 0 ||
            (sectionProhibition && sectionProhibition.contextual) ||
            /\b(?:while\s+change\s+is\s+ongoing|as\s+thoughtful\s+retrospection|when\s+narrator|reserve\s+for|contextual|unless\s+literal|unless\s+setting|unless\s+water|unless\s+fire)\b/i.test(trimmed);

          /* 1. Catch explicit unquoted name bans: "Do not use the name Marcus" / "Never use the name Elena" */
          var nameBanMatch = trimmed.match(/\b(?:do not|don't|never|avoid)\s+use\s+(?:the\s+)?names?\s+([A-Z][a-z]{2,20})\b/);
          if (nameBanMatch && nameBanMatch[1]) {
            pushExtractedPhrase(nameBanMatch[1], src.type, lineIdx, trimmed, null, [], false);
          }

          /* 2. If inside a Prohibition Section and this is a bullet / "Wrong:" / "Prohibited:" line, extract ALL banned quoted phrases BEFORE any replacement arrow! */
          var isBulletLine = /^[-*•]\s+/.test(trimmed);
          var isWrongLine = /^(?:wrong|weak|prohibited)\s*:/i.test(trimmed);
          var matchedBySection = false;
          if ((sectionProhibition && isBulletLine) || isWrongLine) {
            var stopIdxSec = trimmed.search(/(?:→|->|(?:—|--|\s-\s)\s*use\b|\b(?:use\s+["“]|replace\s+with|instead\s*[:,]|prefer\b|reserve\s+for\b|except\b|correct\s*:|strong\s*:))/i);
            var bannedSide = stopIdxSec !== -1 ? trimmed.slice(0, stopIdxSec) : trimmed;
            /* For "Wrong:" / "Weak:" only extract short specific phrases (<= 45 chars), not full multi-sentence story examples */
            var maxLenHere = isWrongLine ? 42 : 60;
            quotedRx.lastIndex = 0;
            var qSec;
            while ((qSec = quotedRx.exec(bannedSide)) !== null) {
              var candSec = cleanQuotedToken(qSec[1]);
              if (candSec.length >= 2 && candSec.length <= maxLenHere) {
                pushExtractedPhrase(candSec, src.type, lineIdx, trimmed, capInfo, excludePhrases, isContextualLine);
                matchedBySection = true;
              }
            }
          }

          /* 3. Standard inline negative-directive extraction ("Avoid ...", "Never ...", "Minimize ...", "Not '...' — use ...") */
          if (!matchedBySection) {
            negRx.lastIndex = 0;
            var nm;
            while ((nm = negRx.exec(trimmed)) !== null) {
              var triggerWord = (nm[0] || '').toLowerCase();
              var rawClause = (nm[1] || '').trim();
              if (!rawClause) continue;
              /* Guard against non-prohibition "not" idioms ("not only", "not merely", "not just", "not compete", "not cause") */
              if (triggerWord.indexOf('not ') === 0 && /^(?:only|merely|just|compete|cause|necessarily|assume|require|replace|better|worse|the\s+same)\b/i.test(rawClause)) {
                continue;
              }

              /* CRITICAL: Cut clause BEFORE approved-replacement / exception markers so "—use 'pulsed'" or "Reserve for 'Oh God'" is NEVER banned! */
              var stopIdx = rawClause.search(/(?:→|->|(?:—|--|\s-\s)\s*use\b|\b(?:use\s+["“]|replace\s+with|instead\s+of\b|instead\s*[:,]|prefer\b|reserve\s+for\b|except\b|e\.g\.\s+good|correct\s*:|strong\s*:))/i);
              var bannedClause = stopIdx !== -1 ? rawClause.slice(0, stopIdx) : rawClause;
              if (!bannedClause.trim()) continue;

              quotedRx.lastIndex = 0;
              var qm;
              while ((qm = quotedRx.exec(bannedClause)) !== null) {
                pushExtractedPhrase(qm[1], src.type, lineIdx, trimmed, capInfo, excludePhrases, isContextualLine);
              }
            }
          }
        });
      });

      if (added > 0 || state.sysExtractedRules) {
        engine.invalidateScanCache();
        engine.saveAllState();
        engine.renderAllTargets(true);
        engine.updateToolbarBadge();
      }
      return { added: added, total: (state.sysExtractedRules || []).length };
    }

    /* =====================================================================
       THREAD MINER (Scrapes Older Pre-Patch Prompts & Clusters Recurring Issues)
       ===================================================================== */
    var CLUSTER_DEFS = [
      {
        id: 'cluster-negation',
        category: 'Negation & Scaffolding',
        label: 'Negation & Scaffolding ("Not X, but Y" / over-elaboration / circling)',
        rx: /\b(?:not x|not-x|negation|scaffolding|over-?elaborat|circling|padding|redundant|wordy|verbose|repetitive|staccato|fragment)\b/i
      },
      {
        id: 'cluster-meta',
        category: 'Meta & Distancing Tells',
        label: 'Meta-Commentary, Author Tells & POV Distancing',
        rx: /\b(?:meta|editorial|narrator|distancing|filter verb|found himself|found herself|somehow|for some reason|self-commentary|author tell|break(?:ing)? (?:pov|perspective|immersion)|telling instead of showing|show don'?t tell)\b/i
      },
      {
        id: 'cluster-clinical',
        category: 'Clinical / Vague Language',
        label: 'Clinical / Euphemistic / Vague Language (instead of explicit concrete prose)',
        rx: /\b(?:clinical|euphemis|vague|abstract|anatomical structure|gland|wetness|explicit|vulgar|concrete|medical|sterile|sanitiz)\b/i
      },
      {
        id: 'cluster-playbyplay',
        category: 'Play-by-Play Tracking',
        label: 'Play-by-Play Measurements / Incremental Stage Lists',
        rx: /\b(?:play-?by-?play|measurement|numerical|inch by inch|incremental|countdown|checklist|stage by stage|pacing|too fast|rushing|rushed)\b/i
      },
      {
        id: 'cluster-obvious',
        category: 'Declarative Obviousness',
        label: 'Declarative Obviousness / Stating What Is Clear',
        rx: /\b(?:obvious|declarative|it transforms|body part.{0,12}learn|announc|stage direction|explaining|explanation|summary|summariz)\b/i
      },
      {
        id: 'cluster-dialogue',
        category: 'Dialogue & Voice',
        label: 'Dialogue Polish / Out-of-Character Voice / Clustered Beats',
        rx: /\b(?:dialogue|too polished|literary|out of character|ooc|voice|tone|speak|speech|sound(?:s|ed)? (?:too |unnatural|robotic|formal)|vocal)\b/i
      },
      {
        id: 'cluster-xray',
        category: 'Observer / X-Ray POV',
        label: 'Observer / X-Ray POV Violations (Internal Anatomy)',
        rx: /\b(?:x-?ray|internal anatomy|observer|pov violation|couldn'?t see|can'?t see|inside (?:his|her|their) body|perspective)\b/i
      },
      {
        id: 'cluster-continuity',
        category: 'Physical Continuity',
        label: 'Physical Continuity / Arousal Jumps / Distribution Imbalance',
        rx: /\b(?:continuity|clothing|clothes|magical|arousal|activat|imbalance|dominat|focus too much|overcorrect|under-?correct|forgot|inconsistent)\b/i
      }
    ];

    var REWRITE_PROMPT_SIGNAL_RX = /\b(?:rewrite|revise|redo|try again|fix|instead|do not|don't|never|avoid|stop|too much|too clinical|too polished|less|more|cut|remove|replace|change|patch|wrong|out of character|overcorrect|pacing|tone|pov|perspective|keep it|stay in)\b/i;

    function extractPlainText(c) {
      if (!c) return '';
      if (typeof c === 'string') return c;
      if (Array.isArray(c)) {
        return c.map(function (p) {
          if (typeof p === 'string') return p;
          if (p && typeof p.text === 'string') return p.text;
          return '';
        }).filter(Boolean).join('\n');
      }
      return '';
    }

    function loadFoldersAndChatsFromIDB(callback) {
      if (!window.indexedDB) { callback({ folders: [], folderDescendants: {}, chats: [] }); return; }
      var req = window.indexedDB.open('keyval-store');
      req.onerror = function () { callback({ folders: [], folderDescendants: {}, chats: [] }); };
      req.onsuccess = function (e) {
        try {
          var db = e.target.result;
          if (!db.objectStoreNames.contains('keyval')) { callback({ folders: [], folderDescendants: {}, chats: [] }); return; }
          var tx = db.transaction('keyval', 'readonly');
          var st = tx.objectStore('keyval');
          var kReq = st.getAllKeys();
          var vReq = st.getAll();
          tx.oncomplete = function () {
            var keys = kReq.result || [];
            var vals = vReq.result || [];
            var folderMetaById = {};
            var chats = [];

            function registerFolderMeta(f) {
              if (!f || typeof f !== 'object') return;
              var id = f.id || f.folderID || f.folderId;
              if (!id) return;
              var sid = String(id);
              var title = (f.title || f.name || f.label || '').trim();
              var parentId = f.parentID || f.parentId || f.parentFolderID || f.parentFolderId || f.parent || '';
              if (!folderMetaById[sid]) folderMetaById[sid] = { id: sid, title: '', parentId: '' };
              if (title) folderMetaById[sid].title = title;
              if (parentId) folderMetaById[sid].parentId = String(parentId);
            }

            /* 1. Read TypingMind folder tree from localStorage */
            try {
              for (var i = 0; i < localStorage.length; i++) {
                var lk = localStorage.key(i) || '';
                if (/folder/i.test(lk) && lk.indexOf('tm_') !== 0) {
                  var parsed = JSON.parse(localStorage.getItem(lk) || 'null');
                  if (Array.isArray(parsed)) parsed.forEach(registerFolderMeta);
                  else if (parsed && typeof parsed === 'object') {
                    registerFolderMeta(parsed);
                    Object.keys(parsed).forEach(function (pk) { registerFolderMeta(parsed[pk]); });
                  }
                }
              }
            } catch (err) {}

            /* 2. Read TypingMind folder tree & chats from IndexedDB keyval-store (TM_useFolders, FOLDER_*, CHAT_*) */
            var directCounts = {};
            for (var j = 0; j < keys.length; j++) {
              var k = String(keys[j] || '');
              var v = vals[j];
              if (!v) continue;

              if (k === 'TM_useFolders' || k.indexOf('FOLDER_') === 0 || /folders/i.test(k)) {
                if (Array.isArray(v)) v.forEach(registerFolderMeta);
                else if (typeof v === 'object') {
                  registerFolderMeta(v);
                  Object.keys(v).forEach(function (vk) { registerFolderMeta(v[vk]); });
                }
                continue;
              }

              if (k.indexOf('CHAT_') !== 0 || typeof v !== 'object' || v.deletedAt) continue;
              var fid = v.folderID ? String(v.folderID) : '__UNFILED__';
              directCounts[fid] = (directCounts[fid] || 0) + 1;
              if (fid !== '__UNFILED__' && !folderMetaById[fid]) {
                folderMetaById[fid] = { id: fid, title: (state.folderAliases && state.folderAliases[fid]) || ('Folder ' + fid.slice(0, 8)), parentId: '' };
              }
              chats.push({
                id: v.chatID || v.id || k.slice(5),
                title: v.chatTitle || 'Untitled Chat',
                folderId: fid,
                agentName: (v.character && (v.character.title || v.character.name)) || '',
                messages: Array.isArray(v.messages) ? v.messages : []
              });
            }

            /* 3. Build true nested parent -> child folder hierarchy & recursive chat counts */
            var childrenByParent = {};
            Object.keys(folderMetaById).forEach(function (fid) {
              var m = folderMetaById[fid];
              var pid = (m.parentId && folderMetaById[m.parentId] && m.parentId !== fid) ? m.parentId : '__ROOT__';
              if (!childrenByParent[pid]) childrenByParent[pid] = [];
              childrenByParent[pid].push(fid);
            });

            var folderDescendants = {};
            function computeDescendants(fid, seen) {
              if (folderDescendants[fid]) return folderDescendants[fid];
              var set = {};
              set[fid] = true;
              seen[fid] = true;
              (childrenByParent[fid] || []).forEach(function (cid) {
                if (seen[cid]) return;
                var sub = computeDescendants(cid, seen);
                Object.keys(sub).forEach(function (sk) { set[sk] = true; });
              });
              folderDescendants[fid] = set;
              return set;
            }
            Object.keys(folderMetaById).forEach(function (fid) { computeDescendants(fid, {}); });

            function recursiveCount(fid) {
              var desc = folderDescendants[fid] || {};
              var total = 0;
              Object.keys(desc).forEach(function (did) { total += (directCounts[did] || 0); });
              return total;
            }

            var flatFolders = [];
            function walkTree(parentKey, depth) {
              var kids = (childrenByParent[parentKey] || []).slice().sort(function (a, b) {
                return (folderMetaById[a].title || '').localeCompare(folderMetaById[b].title || '');
              });
              kids.forEach(function (fid) {
                var rc = recursiveCount(fid);
                var m = folderMetaById[fid];
                var indent = depth > 0 ? (new Array(depth + 1).join('\u00A0\u00A0\u00A0') + '└ ') : '';
                flatFolders.push({
                  id: fid,
                  label: m.title || ('Folder ' + fid.slice(0, 8)),
                  displayLabel: indent + '📁 ' + (m.title || ('Folder ' + fid.slice(0, 8))) + ' (' + rc + ')',
                  depth: depth,
                  count: rc
                });
                walkTree(fid, depth + 1);
              });
            }
            walkTree('__ROOT__', 0);

            if (directCounts.__UNFILED__) {
              flatFolders.push({
                id: '__UNFILED__',
                label: 'Unfiled Chats',
                displayLabel: '📄 Unfiled Chats (' + directCounts.__UNFILED__ + ')',
                depth: 0,
                count: directCounts.__UNFILED__
              });
            }

            callback({ folders: flatFolders, folderDescendants: folderDescendants, chats: chats });
          };
        } catch (err) {
          callback({ folders: [], folderDescendants: {}, chats: [] });
        }
      };
    }

    function extractActionableHighlightSpan(text, clusterRx) {
      var str = String(text || '');
      /* Try to capture the full actionable clause around a correction directive */
      var clauseRx = /(?:(?:don't|do not|never|avoid|stop|cut|remove|replace|change|fix|too much|too clinical|too polished|less|instead of|rather than|overcorrect|stay in|keep it|make sure|try again)[^.!?\n]{4,110})/i;
      var cm = str.match(clauseRx);
      if (cm && cm[0]) return { start: cm.index, end: cm.index + cm[0].length, snippet: cm[0].trim() };
      if (clusterRx) {
        var rm = str.match(clusterRx);
        if (rm && rm[0]) {
          var s = Math.max(0, rm.index - 24);
          var e = Math.min(str.length, rm.index + rm[0].length + 48);
          return { start: s, end: e, snippet: str.slice(s, e).trim() };
        }
      }
      return null;
    }

    function buildHighlightedSampleNodes(doc, text, span) {
      if (!span || span.start < 0 || span.end <= span.start || span.end > text.length) {
        return ['"' + text + '"'];
      }
      return [
        '"' + text.slice(0, span.start),
        el(doc, 'mark', { class: 'tm-lab-mark', text: text.slice(span.start, span.end) }),
        text.slice(span.end) + '"'
      ];
    }

    function jumpToMinedChat(chatId, openNewTab) {
      if (!chatId) return;
      var bare = String(chatId).replace(/^CHAT_/, '');
      var targetUrl = window.location.origin + window.location.pathname + '#chat=' + encodeURIComponent(bare);
      if (openNewTab) {
        window.open(targetUrl, '_blank');
        return;
      }
      window.location.hash = '#chat=' + encodeURIComponent(bare);
      if (labState.viewMode === 'popup' && !(labPopoutWin && !labPopoutWin.closed)) {
        closeLab();
      }
      if (window.TMCore) window.TMCore.showToast('↗ Jumped to chat #' + bare.slice(0, 8), 2000);
    }

    function buildMinedAuditPromptText() {
      var chosen = labState.minerClusters.filter(function (c) { return !!labState.minerChecked[c.id]; });
      if (!chosen.length) chosen = labState.minerClusters.slice();
      if (!chosen.length) return '';

      var lines = [
        'You are an expert fiction-writing prompt diagnostician.',
        'Below are recurring correction & rewrite complaints mined directly from my past TypingMind story chats (grouped by theme with frequency counts and exact prompt excerpts).',
        '',
        'Your task:',
        '1. **Executive Summary:** Summarize the top 5 recurring AI failure patterns across these mined chats in plain, sharp bullets.',
        '2. **Root Cause Diagnosis:** Explain *why* AI models keep triggering these specific complaints.',
        '3. **Actionable Guidelines Upgrades:** Draft 5–8 ultra-concise, non-redundant rules I can add to (or sharpen inside) my Agent System Instructions so I stop having to manually fix these issues.',
        '',
        '---',
        '### MINED CORRECTION CLUSTERS (' + chosen.length + ' themes):',
        ''
      ];

      chosen.forEach(function (cl, idx) {
        lines.push((idx + 1) + '. **' + cl.label + '** (' + cl.chatCount + ' chats • ' + cl.totalHits + ' prompts)');
        cl.samples.slice(0, 6).forEach(function (s) {
          var core = s.actionSpan ? s.actionSpan.snippet : s.text;
          lines.push('   - *[' + s.chatTitle + ']* "' + core + '"');
        });
        lines.push('');
      });

      return lines.join('\n').trim();
    }

    function runThreadMinerScan() {
      labState.minerLoading = true;
      labState.minerStatus = 'Scanning TypingMind chat history & clustering recurring issues...';
      renderLabModal();

      loadFoldersAndChatsFromIDB(function (data) {
        labState.minerFolders = data.folders;
        var descMap = data.folderDescendants || {};
        var activeChatKey = window.TMCore ? window.TMCore.getChatKey() : '';
        var activeBareId = activeChatKey.replace(/^chat=/i, '');

        var targetChats = data.chats.filter(function (c) {
          if (labState.minerSelectedFolder === '__ALL__') return true;
          if (labState.minerSelectedFolder === '__CURRENT__') {
            return activeBareId && String(c.id).indexOf(activeBareId) !== -1;
          }
          if (labState.minerSelectedFolder === '__UNFILED__') return c.folderId === '__UNFILED__';
          /* Selecting a parent folder automatically includes ALL nested subfolders! */
          var allowedSet = descMap[labState.minerSelectedFolder];
          if (allowedSet) return !!allowedSet[c.folderId];
          return c.folderId === labState.minerSelectedFolder;
        });

        var clusterMap = {};
        CLUSTER_DEFS.forEach(function (def) {
          clusterMap[def.id] = {
            id: def.id,
            category: def.category,
            label: def.label,
            chatSet: {},
            samples: [],
            totalHits: 0
          };
        });
        var uncategorized = {
          id: 'cluster-other',
          category: 'Other Recurring Fixes',
          label: 'Other Recurring Correction Prompts (Review & Extract)',
          chatSet: {},
          samples: [],
          totalHits: 0
        };

        var scannedPrompts = 0;

        function inspectUserPromptText(text, chatTitle, chatId, isFirstTurn) {
          var clean = (text || '').replace(/\s+/g, ' ').trim();
          if (!clean || clean.length < 12) return;
          if (isFirstTurn && clean.length > 900) return;
          if (!REWRITE_PROMPT_SIGNAL_RX.test(clean)) return;
          scannedPrompts++;

          var clipped = clean.slice(0, 280);
          var matchedAny = false;
          CLUSTER_DEFS.forEach(function (def) {
            if (def.rx.test(clean)) {
              matchedAny = true;
              var cl = clusterMap[def.id];
              cl.totalHits++;
              cl.chatSet[chatId] = true;
              if (cl.samples.length < 12) {
                cl.samples.push({
                  chatId: chatId,
                  chatTitle: chatTitle,
                  text: clipped,
                  actionSpan: extractActionableHighlightSpan(clipped, def.rx)
                });
              }
            }
          });

          if (!matchedAny && !isFirstTurn && clean.length <= 420) {
            uncategorized.totalHits++;
            uncategorized.chatSet[chatId] = true;
            if (uncategorized.samples.length < 12) {
              uncategorized.samples.push({
                chatId: chatId,
                chatTitle: chatTitle,
                text: clipped,
                actionSpan: extractActionableHighlightSpan(clipped, null)
              });
            }
          }
        }

        targetChats.forEach(function (ch) {
          (ch.messages || []).forEach(function (m, idx) {
            if (!m || m.role !== 'user') return;
            inspectUserPromptText(extractPlainText(m.content), ch.title, ch.id, idx === 0);
            if (Array.isArray(m.threads)) {
              m.threads.forEach(function (th) {
                if (th && th.userMessageContent) {
                  inspectUserPromptText(extractPlainText(th.userMessageContent), ch.title, ch.id, idx === 0);
                }
              });
            }
          });
        });

        var clusters = Object.keys(clusterMap).map(function (k) {
          var c = clusterMap[k];
          c.chatCount = Object.keys(c.chatSet).length;
          return c;
        }).filter(function (c) { return c.totalHits > 0; });

        if (uncategorized.totalHits > 0) {
          uncategorized.chatCount = Object.keys(uncategorized.chatSet).length;
          clusters.push(uncategorized);
        }

        clusters.sort(function (a, b) {
          if (b.chatCount !== a.chatCount) return b.chatCount - a.chatCount;
          return b.totalHits - a.totalHits;
        });

        labState.minerClusters = clusters;
        labState.minerChecked = {};
        clusters.forEach(function (c) {
          if (c.id !== 'cluster-other' && c.totalHits >= 2) labState.minerChecked[c.id] = true;
        });
        labState.minerLoading = false;
        labState.minerStatus = 'Scanned ' + targetChats.length + ' chat(s) (' + scannedPrompts + ' correction prompts) → found ' + clusters.length + ' recurring issue cluster(s).';
        renderLabModal();
      });
    }

    function importSelectedClustersToTier2() {
      var chosen = labState.minerClusters.filter(function (c) { return !!labState.minerChecked[c.id]; });
      if (!chosen.length) { alert('Tick at least one mined issue cluster first.'); return; }

      var addedCount = 0;
      chosen.forEach(function (cl) {
        var sampleQuotes = cl.samples.slice(0, 3).map(function (s) { return '"' + s.text.slice(0, 110) + '"'; }).join(' | ');
        var rationale = 'Mined across ' + cl.chatCount + ' chat(s) (' + cl.totalHits + ' correction prompts). Examples: ' + sampleQuotes;

        /* Attach rationale into minedRationalesMap (feeds AI Distillation!) */
        if (!state.minedRationalesMap) state.minedRationalesMap = {};
        state.minedRationalesMap[cl.category] = rationale;

        /* Ensure matching Tier 2 built-in Editorial Principle rule is enabled if one exists */
        var matchingBuiltin = (engine.BUILTIN_RULES || []).find(function (r) { return r.category === cl.category; });
        if (matchingBuiltin) {
          state.ruleStates[matchingBuiltin.id] = true;
        }

        /* Add/update a concise Tier 2 Watchlist summary entry (deduplicated by cluster id) */
        var existing = (state.watchlist || []).find(function (w) { return w && w.id === 'mined-' + cl.id; });
        if (existing) {
          existing.strikes = Math.max(existing.strikes || 1, cl.totalHits);
          existing.tier = 2;
          existing.source = 'miner';
          existing.note = rationale;
          existing.lastSeen = Date.now();
        } else {
          state.watchlist.unshift({
            id: 'mined-' + cl.id,
            phrase: cl.samples[0] ? cl.samples[0].text.slice(0, 140) : cl.label,
            rules: [cl.category],
            tier: 2,
            source: 'miner',
            note: rationale,
            strikes: cl.totalHits,
            tokens: engine.tokenize(cl.label),
            pattern: '',
            lastSeen: Date.now()
          });
        }
        addedCount++;
      });

      engine.invalidateScanCache();
      engine.saveAllState();
      engine.renderAllTargets(true);
      engine.updateToolbarBadge();
      if (window.TMCore) window.TMCore.showToast('🟠 Imported ' + addedCount + ' recurring cluster(s) into Tier 2!', 2600);
      renderLabModal();
    }

    /* =====================================================================
       AI DISTILLATION PACK BUILDER
       ===================================================================== */
    function buildDistillationText(sysText, guideText) {
      var agentName = state.detectedAgentLabel || 'Active Agent';
      var offences = engine.getCachedThreadScan(false) || [];
      var modelFilter = labState.distillModel;

      var lines = [];
      lines.push('# Writing Guidelines Distillation Pack');
      lines.push('- **Agent:** ' + agentName);
      if (modelFilter && modelFilter !== '__ALL__') lines.push('- **Model Filter:** ' + modelFilter);
      lines.push('- **Generated:** ' + new Date().toLocaleDateString());
      lines.push('');

      if (labState.distillIncludeBaseline) {
        lines.push('## 1. Current Agent System Instructions & Guidelines (Baseline)');
        var baseline = [sysText || '', guideText || ''].filter(Boolean).join('\n\n---\n\n').trim();
        if (baseline) {
          lines.push(baseline.length > 7500 ? (baseline.slice(0, 7500) + '\n\n[...truncated for prompt budget...]') : baseline);
        } else {
          lines.push('*(No Guidelines file uploaded or System Instructions detected yet — paste them above or upload in Rulebook → Tier 1.)*');
        }
        lines.push('');
      }

      if (labState.distillT1) {
        lines.push('## 2. Tier 1 — Ignored System Instructions & Guidelines');
        lines.push('*Rules already present in the baseline that the AI still broke (signals weak wording, buried placement, or conflicting rules):*');
        var t1Offs = offences.filter(function (o) {
          if (engine.getOffenceTier(o) !== 1) return false;
          if (modelFilter !== '__ALL__') {
            return (o.occurrences || []).some(function (occ) { return occ.modelName === modelFilter; });
          }
          return true;
        });
        if (t1Offs.length) {
          t1Offs.forEach(function (o) {
            lines.push('- **' + o.title + '** (x' + o.count + '): ' + (o.guidance || '') + (o.snippet ? (' — e.g. `"' + o.snippet.slice(0, 120) + '"`') : ''));
          });
        } else {
          lines.push('- *(No Tier 1 breaches currently flagged in this thread.)*');
        }
        lines.push('');
      }

      if (labState.distillT2) {
        lines.push('## 3. Tier 2 — Frequent / Mined AI Habits & Core Editorial Principles');
        lines.push('*Recurring problems observed across threads (from Thread Miner, custom Tier 2 rules, and active Consolidated Editorial Principles):*');

        /* Custom rules + Tier 2 Watchlist items */
        var t2Items = [];
        (state.customRules || []).forEach(function (r) {
          if (!r || !engine.isRuleEnabled(r)) return;
          t2Items.push('- **' + (r.category || r.name) + ':** ' + (r.guidance || r.name));
        });
        (state.watchlist || []).forEach(function (w) {
          if (!w || engine.getWatchlistTier(w) !== 2) return;
          var rName = (w.rules && w.rules.length) ? w.rules.join(' + ') : 'Frequent Habit';
          t2Items.push('- **' + rName + '** (x' + (w.strikes || 2) + '): ' + (w.note || ('Avoid "' + w.phrase + '"')) + (w.phrase ? (' — e.g. `"' + w.phrase.slice(0, 120) + '"`') : ''));
        });

        /* Active thread Tier 2 hits */
        offences.forEach(function (o) {
          if (engine.getOffenceTier(o) !== 2) return;
          if (modelFilter !== '__ALL__' && !(o.occurrences || []).some(function (occ) { return occ.modelName === modelFilter; })) return;
          t2Items.push('- **[Live Thread x' + o.count + '] ' + o.title + ':** ' + (o.guidance || '') + (o.snippet ? (' — e.g. `"' + o.snippet.slice(0, 120) + '"`') : ''));
        });

        /* Mined cluster rationales */
        Object.keys(state.minedRationalesMap || {}).forEach(function (k) {
          var v = state.minedRationalesMap[k];
          if (v) t2Items.push('- **[Mined Theme] ' + k + ':** ' + v);
        });

        if (t2Items.length) {
          lines = lines.concat(t2Items.slice(0, 40));
        } else {
          lines.push('- *(No Tier 2 habits saved yet — run ⛏️ Thread Miner to scrape recurring issues from past chats.)*');
        }

        lines.push('');
        lines.push('### Consolidated Editorial Principles Mandate');
        (engine.EDITORIAL_PRINCIPLES || []).forEach(function (p) {
          lines.push('- **' + p.name + ':** ' + p.summary);
        });
        lines.push('- **Unbroken Character Perspective:** Write what characters experience directly, not narrator observations about them experiencing it; avoid author tells that insert the writer between character and reader.');
        lines.push('- **Native Story Execution:** Execute all modifications as native story elements—no editorial phrases, parenthetical annotations, or constraint announcements embedded in prose.');
        lines.push('');
      }

      if (labState.distillT3) {
        lines.push('## 4. Tier 3 — Explicit Personal Flags (`🚫 Not This` & Catcher Flags)');
        var t3Items = (state.watchlist || []).filter(function (w) { return w && engine.getWatchlistTier(w) === 3; });
        if (t3Items.length) {
          t3Items.slice(0, 25).forEach(function (w) {
            var cat = (w.rules && w.rules.length) ? w.rules.join(' + ') : 'Flagged';
            lines.push('- **[' + cat + ']** `"' + (w.phrase || '').slice(0, 160) + '"`' + (w.note ? (' → ' + w.note) : ''));
          });
        } else {
          lines.push('- *(No Tier 3 personal flags logged yet.)*');
        }
        lines.push('');
      }

      if (labState.distillExceptions) {
        var allowedLines = [];
        Object.keys(state.ruleAllowedMap || {}).forEach(function (k) {
          (state.ruleAllowedMap[k] || []).forEach(function (item) {
            var txt = typeof item === 'string' ? item : (item && item.text ? item.text : '');
            if (txt) allowedLines.push('- **[' + k + ' OK]:** `"' + txt.slice(0, 140) + '"`');
          });
        });
        if (allowedLines.length) {
          lines.push('## 5. Approved Exceptions (Do NOT Over-Correct These!)');
          lines = lines.concat(allowedLines.slice(0, 20));
          lines.push('');
        }
      }

      return lines.join('\n').trim();
    }

    function buildFullAIAuditPrompt(distillPack) {
      return [
        'You are an expert prompt engineer and fiction-editing diagnostician.',
        'Below is a structured Distillation Pack containing my Agent\'s current System Instructions / Writing Guidelines alongside real, tiered AI writing offences (Tier 1 = ignored existing rules, Tier 2 = chronic mined habits across chats, Tier 3 = specific flagged phrases, plus Approved Exceptions so you do not over-correct).',
        '',
        'Your task:',
        '1. **Diagnose failures:** Identify WHY existing Tier 1 rules were ignored (buried placement, vague wording, competing instructions, or prompt bloat).',
        '2. **Merge & deduplicate:** Fold Tier 2 recurring habits and Tier 3 concrete patterns into concise, high-signal rules—do NOT add bloated lists of redundant prohibitions.',
        '3. **Protect natural prose:** Respect all Approved Exceptions and enforce unbroken character perspective & native story execution.',
        '4. **Deliver surgical edits:** Output (a) a short Diagnosis summary, (b) specific Cut/Rewrite/Add diffs to tighten my existing System Instructions, and (c) a clean, ready-to-paste updated Guidelines section.',
        '',
        '---',
        '',
        distillPack
      ].join('\n');
    }

    /* =====================================================================
       INTERACTIVE FULL-PAGE SYSTEM & GUIDELINES DOC INSPECTOR (PER-AGENT)
       ===================================================================== */
    function openInteractiveDocInspector(initialDocTab) {
      if (docInspectorWin && !docInspectorWin.closed) {
        docInspectorWin.focus();
        docInspectorWin._docTab = initialDocTab || docInspectorWin._docTab || 'system';
        renderInteractiveDocInspector();
        return;
      }
      var w = window.open('', 'TMInteractiveDocInspector', 'width=1140,height=860,resizable=yes,scrollbars=yes');
      if (!w) {
        if (window.TMCore) window.TMCore.showToast('Pop-up blocked — allow pop-ups for TypingMind to open the full Doc Inspector.', 3400);
        return;
      }
      docInspectorWin = w;
      w._docTab = initialDocTab || 'system';
      w._ruleMode = 'hard';
      w.document.open();
      w.document.write('<!doctype html><html><head><title>🔍 System &amp; Guidelines Doc Inspector</title><style>body{margin:0;background:#141418;color:#f4f4f5;}' + LAB_CSS + '</style></head><body><div id="tm-doc-insp-root"></div></body></html>');
      w.document.close();
      w.addEventListener('beforeunload', function () { docInspectorWin = null; });
      renderInteractiveDocInspector();
    }

    function renderInteractiveDocInspector() {
      if (!docInspectorWin || docInspectorWin.closed) return;
      var root = docInspectorWin.document.getElementById('tm-doc-insp-root');
      if (!root) return;

      engine.inspectTypingMindStore(function (info) {
        engine.getEffectiveSystemAndGuidelines(function (sysT, guideT) {
          if (!docInspectorWin || docInspectorWin.closed) return;
          var docTab = docInspectorWin._docTab || 'system';
          var agKey = (typeof engine.getActiveAgentKey === 'function') ? engine.getActiveAgentKey() : '';
          var agName = (info && info.agentName) || state.detectedAgentLabel || 'Active Agent';
          var curText = docTab === 'guideline' ? (guideT || '') : (sysT || '');

          var agentRules = (state.sysExtractedRules || []).filter(function (r) {
            if (!r) return false;
            var matchAgent = !r.agentKey || !agKey || r.agentKey === agKey;
            var matchSrc = docTab === 'guideline' ? r.docSource === 'guideline' : r.docSource !== 'guideline';
            return matchAgent && matchSrc;
          });

          var selHint = el(document, 'span', { class: 'tm-lab-muted', text: 'Highlight any text in the document on the left to save it as a Tier 1 rule for ' + agName + ':' });
          var modeSel = el(document, 'select', {
            class: 'tm-lab-select',
            style: { width: 'auto', padding: '3px 6px', fontSize: '11px' },
            onchange: function () { docInspectorWin._ruleMode = modeSel.value; }
          }, [
            el(document, 'option', { value: 'hard', text: '🚫 Hard Ban' }),
            el(document, 'option', { value: 'cap_p3', text: '📊 Cap: 3+/para' }),
            el(document, 'option', { value: 'cap_r4', text: '📊 Cap: 4+/reply' }),
            el(document, 'option', { value: 'contextual', text: '🎭 Contextual' })
          ]);
          modeSel.value = docInspectorWin._ruleMode || 'hard';

          function getWinSel() {
            var s = docInspectorWin.getSelection ? docInspectorWin.getSelection() : null;
            return s ? s.toString().trim() : '';
          }

          var head = el(document, 'div', { class: 'tm-lab-head' }, [
            el(document, 'div', { class: 'tm-lab-title' }, [
              el(document, 'strong', { style: { fontSize: '14px' }, text: '🔍 System Instructions & Guidelines Inspector' }),
              el(document, 'span', { class: 'tm-lab-agent-pill', text: agName })
            ]),
            el(document, 'button', {
              type: 'button',
              class: 'tm-lab-btn sm primary',
              text: '⚡ Auto-Extract T1 for This Agent',
              onclick: function () {
                extractTier1RulesFromDocs(sysT, guideT);
                renderInteractiveDocInspector();
                renderLabModal();
              }
            })
          ]);

          var sysFullTitle = state.detectedSystemTitle || (engine.extractDocTitleFromText ? engine.extractDocTitleFromText(sysT, 'System Instructions') : 'System Instructions');
          var guideFullTitle = state.detectedGuidelineDocName || (guideT && engine.extractDocTitleFromText ? engine.extractDocTitleFromText(guideT, 'Guidelines Doc') : 'Not detected locally');
          var tabs = el(document, 'div', { class: 'tm-lab-tabs' }, [
            el(document, 'button', {
              type: 'button',
              class: 'tm-lab-tab' + (docTab === 'system' ? ' active' : ''),
              text: '📜 System: ' + sysFullTitle + ' (' + (sysT ? sysT.length.toLocaleString() : 0) + ' chars)',
              onclick: function () { docInspectorWin._docTab = 'system'; renderInteractiveDocInspector(); }
            }),
            el(document, 'button', {
              type: 'button',
              class: 'tm-lab-tab' + (docTab === 'guideline' ? ' active' : ''),
              text: '📄 Guidelines: ' + guideFullTitle + ' (' + (guideT ? guideT.length.toLocaleString() : 0) + ' chars)',
              onclick: function () { docInspectorWin._docTab = 'guideline'; renderInteractiveDocInspector(); }
            })
          ]);

          var bar = el(document, 'div', { style: { padding: '8px 14px', background: '#101014', borderBottom: '1px solid rgba(255,255,255,0.1)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' } }, [
            selHint,
            el(document, 'div', { style: { display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' } }, [
              el(document, 'button', {
                type: 'button',
                class: 'tm-lab-btn sm',
                text: '↔ Expand to Full Line',
                onclick: function () {
                  var s = docInspectorWin.getSelection ? docInspectorWin.getSelection() : null;
                  if (!s || s.rangeCount === 0) return;
                  var n = s.anchorNode;
                  var elN = n && (n.nodeType === 1 ? n : n.parentElement);
                  var lineDiv = elN && elN.closest ? elN.closest('.tm-lab-doc-line') : null;
                  if (lineDiv) {
                    var rng = docInspectorWin.document.createRange();
                    rng.selectNodeContents(lineDiv);
                    s.removeAllRanges();
                    s.addRange(rng);
                  }
                }
              }),
              modeSel,
              el(document, 'button', {
                type: 'button',
                class: 'tm-lab-btn sm violet',
                text: '+ Save Highlight as 🔴 Tier 1 Rule',
                onclick: function () {
                  var picked = getWinSel();
                  if (!picked || picked.length < 2) { docInspectorWin.alert('Highlight a word, phrase, or line in the document first.'); return; }
                  var triggerTerm = picked;
                  if (picked.length > 45) {
                    var qMatch = picked.match(/["“]([^"”\n]{2,55})["”]/);
                    triggerTerm = qMatch ? cleanQuotedToken(qMatch[1]) : (docInspectorWin.prompt('Enter the exact word or phrase to match for this highlighted rule:', picked.slice(0, 40)) || '').trim();
                    if (!triggerTerm) return;
                  }
                  var rxSrc = '\\b' + escapeRx(triggerTerm).replace(/\s+/g, '\\s+') + '\\b';
                  var rxObj = null;
                  try { rxObj = new RegExp(rxSrc, 'gi'); } catch (err) { rxObj = null; }
                  var mv = modeSel.value;
                  state.sysExtractedRules.unshift({
                    id: (docTab === 'guideline' ? 'guidedont-' : 'sysdont-') + Date.now(),
                    name: (mv.indexOf('cap_') === 0 ? 'Overuse: "' : 'Avoid "') + triggerTerm + '"',
                    category: 'System / Guidelines',
                    origin: docTab === 'guideline' ? 'guideline' : 'system',
                    docSource: docTab,
                    agentKey: agKey,
                    agentLabel: agName,
                    tier: 1,
                    mode: mv.indexOf('cap_') === 0 ? 'cap' : (mv === 'contextual' ? 'contextual' : 'hard'),
                    minPerParagraph: mv === 'cap_p3' ? 3 : 0,
                    minPerReply: mv === 'cap_r4' ? 4 : 0,
                    excludePhrases: extractExceptionPhrasesFromLine(picked),
                    regexSource: rxSrc,
                    regexFlags: 'gi',
                    regex: rxObj,
                    guidance: picked.slice(0, 220)
                  });
                  engine.invalidateScanCache();
                  engine.saveAllState();
                  engine.renderAllTargets(true);
                  engine.updateToolbarBadge();
                  renderInteractiveDocInspector();
                  renderLabModal();
                }
              })
            ])
          ]);

          var docPane = el(document, 'div', { class: 'tm-lab-doc-pane' });
          if (!curText.trim()) {
            docPane.textContent = docTab === 'guideline'
              ? 'No Guidelines document auto-detected for this Agent yet. If TypingMind keeps this Knowledge attachment cloud-only, open "⚙️ Manual Override Guidelines" in the Training Lab to link your .txt file once.'
              : 'No System Instructions detected for this Agent.';
          } else {
            curText.split(/\r?\n/).forEach(function (lineStr) {
              var lineDiv = el(document, 'div', { class: 'tm-lab-doc-line', text: lineStr || ' ' });
              var cleanLine = lineStr.replace(/^[-*•\d.)\s]+/, '').replace(/\*\*/g, '').trim();
              if (cleanLine.length >= 10) {
                var hit = agentRules.find(function (r) {
                  return r.guidance && (r.guidance.indexOf(cleanLine.slice(0, 42)) !== -1 || cleanLine.indexOf(r.guidance.slice(0, 42)) !== -1);
                });
                if (hit) {
                  lineDiv.classList.add(docTab === 'guideline' ? 'matched-guide' : 'matched-t1');
                  lineDiv.title = 'Tracked by Tier 1 Rule: ' + hit.name;
                }
              }
              docPane.appendChild(lineDiv);
            });
          }

          var sidePane = el(document, 'div', { style: { overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '8px' } }, [
            el(document, 'strong', { style: { fontSize: '12px', color: '#fca5a5' }, text: 'Active Tier 1 Rules for This Doc (' + agentRules.length + ')' })
          ]);
          if (!agentRules.length) {
            sidePane.appendChild(el(document, 'div', { class: 'tm-lab-muted', text: 'Highlight any rule line on the left and click "+ Save Highlight as 🔴 Tier 1 Rule", or click "⚡ Auto-Extract T1".' }));
          } else {
            agentRules.forEach(function (r) {
              sidePane.appendChild(el(document, 'div', { class: 'tm-lab-card t1' }, [
                el(document, 'div', { class: 'tm-lab-row' }, [
                  el(document, 'strong', { style: { fontSize: '11.5px' }, text: r.name }),
                  el(document, 'button', {
                    type: 'button',
                    class: 'tm-lab-btn sm danger',
                    text: '✕',
                    onclick: function () {
                      state.sysExtractedRules = state.sysExtractedRules.filter(function (x) { return x && x.id !== r.id; });
                      engine.invalidateScanCache();
                      engine.saveAllState();
                      engine.renderAllTargets(true);
                      renderInteractiveDocInspector();
                      renderLabModal();
                    }
                  })
                ]),
                el(document, 'div', { class: 'tm-lab-muted', text: r.guidance || '' })
              ]));
            });
          }

          var split = el(document, 'div', { class: 'tm-lab-doc-split' }, [docPane, sidePane]);
          var shell = el(document, 'div', { class: 'tm-lab-win-shell' }, [head, tabs, bar, split]);
          root.innerHTML = '';
          root.appendChild(docInspectorWin.document.adoptNode(shell));
        });
      }, true);
    }

    /* =====================================================================
       RENDERING THE 3 CLEAN LAB TABS
       ===================================================================== */
    function renderRulebookTab(body, foot) {
      var activeAgKey = (typeof engine.getActiveAgentKey === 'function') ? engine.getActiveAgentKey() : '';
      var visibleT1Rules = (state.sysExtractedRules || []).filter(function (r) {
        if (!r) return false;
        if (labState.showAllAgentsT1 || !activeAgKey || !r.agentKey) return true;
        return r.agentKey === activeAgKey;
      });
      var t1Count = visibleT1Rules.length;
      var t2BuiltinCount = (engine.BUILTIN_RULES || []).length;
      var t2CustomCount = (state.customRules || []).length + (state.watchlist || []).filter(function (w) { return engine.getWatchlistTier(w) === 2; }).length;
      var t3Count = (state.watchlist || []).filter(function (w) { return engine.getWatchlistTier(w) === 3; }).length;
      var okCount = engine.getTotalUniqueAllowedCount ? engine.getTotalUniqueAllowedCount() : 0;

      var subbar = el(document, 'div', { class: 'tm-lab-subbar' }, [
        el(document, 'button', {
          type: 'button',
          class: 'tm-lab-pill' + (labState.rulebookTier === '1' ? ' active' : ''),
          text: '🔴 Tier 1: System & Guidelines (' + t1Count + ')',
          onclick: function () { labState.rulebookTier = '1'; renderLabModal(); }
        }),
        el(document, 'button', {
          type: 'button',
          class: 'tm-lab-pill' + (labState.rulebookTier === '2' ? ' active' : ''),
          text: '🟠 Tier 2: Frequent / Editorial (' + (t2BuiltinCount + t2CustomCount) + ')',
          onclick: function () { labState.rulebookTier = '2'; renderLabModal(); }
        }),
        el(document, 'button', {
          type: 'button',
          class: 'tm-lab-pill' + (labState.rulebookTier === '3' ? ' active' : ''),
          text: '🟡 Tier 3: Personal Flags (' + t3Count + ')',
          onclick: function () { labState.rulebookTier = '3'; renderLabModal(); }
        }),
        el(document, 'button', {
          type: 'button',
          class: 'tm-lab-pill' + (labState.rulebookTier === 'allowed' ? ' active' : ''),
          text: '✅ Exceptions (' + okCount + ')',
          onclick: function () { labState.rulebookTier = 'allowed'; renderLabModal(); }
        })
      ]);
      body.appendChild(subbar);

      /* --- TIER 1 VIEW --- */
      if (labState.rulebookTier === '1') {
        var guideCard = el(document, 'div', { class: 'tm-lab-card t1' });
        guideCard.appendChild(el(document, 'div', { class: 'tm-lab-row' }, [
          el(document, 'strong', { style: { fontSize: '12.5px' }, text: '🔴 Agent Baseline: System Instructions & Guidelines' })
        ]));

        /* Full, untruncated 2-line baseline banner showing BOTH System Instructions & Guidelines titles at a glance */
        var sysTitleEl = el(document, 'span', { class: 'tm-lab-doc-title', text: state.detectedSystemTitle || 'Detecting Agent System Instructions...' });
        var sysMetaEl = el(document, 'span', { class: 'tm-lab-badge', text: state.savedSystemText ? (state.savedSystemText.length.toLocaleString() + ' chars') : 'Checking...' });
        var guideTitleEl = el(document, 'span', { class: 'tm-lab-doc-title', text: state.detectedGuidelineDocName || 'Checking Agent Knowledge...' });
        var guideSrcBadge = el(document, 'span', {
          class: 'tm-lab-badge ' + (state.detectedGuidelineSource === 'agent' ? 'emerald' : (state.detectedGuidelineSource === 'manual' ? 'amber' : '')),
          text: state.detectedGuidelineSource === 'agent'
            ? 'Agent Knowledge'
            : (state.detectedGuidelineSource === 'manual' ? 'Manual Override' : 'Checking...')
        });

        var docBanner = el(document, 'div', { class: 'tm-lab-doc-banner' }, [
          el(document, 'div', { class: 'tm-lab-doc-row' }, [
            el(document, 'span', { class: 'tm-lab-doc-label', text: '📜 System Instructions:' }),
            sysTitleEl,
            sysMetaEl
          ]),
          el(document, 'div', { class: 'tm-lab-doc-row' }, [
            el(document, 'span', { class: 'tm-lab-doc-label', text: '📄 Guidelines Document:' }),
            guideTitleEl,
            guideSrcBadge
          ])
        ]);
        guideCard.appendChild(docBanner);

        /* Refresh banner live from TypingMind store */
        engine.getEffectiveSystemAndGuidelines(function (sysT, guideT) {
          var sysFull = state.detectedSystemTitle || (engine.extractDocTitleFromText ? engine.extractDocTitleFromText(sysT, 'None detected') : 'None detected');
          sysTitleEl.textContent = sysT ? sysFull : '(No System Instructions detected for this chat)';
          sysMetaEl.textContent = sysT ? (sysT.length.toLocaleString() + ' chars • Agent') : '0 chars';

          if (guideT && guideT.trim()) {
            guideTitleEl.textContent = state.detectedGuidelineDocName || (engine.extractDocTitleFromText ? engine.extractDocTitleFromText(guideT, 'Guidelines Doc') : 'Guidelines Doc');
            var kbStr = (guideT.length / 1024).toFixed(1) + ' KB • ';
            guideSrcBadge.className = 'tm-lab-badge ' + (state.detectedGuidelineSource === 'agent' ? 'emerald' : 'amber');
            guideSrcBadge.textContent = kbStr + (state.detectedGuidelineSource === 'agent' ? 'Agent Knowledge' : 'Manual Override');
          } else {
            guideTitleEl.textContent = '(Not found locally — TypingMind may store Agent Knowledge cloud-only)';
            guideSrcBadge.className = 'tm-lab-badge';
            guideSrcBadge.textContent = 'Not local';
          }
        });

        guideCard.appendChild(el(document, 'div', {
          class: 'tm-lab-muted',
          text: 'Tier 1 rules stay locked per Agent across model switches. Use the Interactive Doc Inspector to inspect highlighted lines or hand-pick new rules.'
        }));

        var t1Btns = el(document, 'div', { style: { display: 'flex', gap: '6px', flexWrap: 'wrap' } }, [
          el(document, 'button', {
            type: 'button',
            class: 'tm-lab-btn violet',
            title: 'Open full-size 2-pane interactive document view where you can see highlighted T1 rules and highlight text to pick/expand new rules',
            text: '🔍 Open Interactive Doc Inspector',
            onclick: function () { openInteractiveDocInspector('system'); }
          }),
          el(document, 'button', {
            type: 'button',
            class: 'tm-lab-btn',
            text: labState.showDocPreview ? '🙈 Hide Quick Preview' : '👁️ Quick Doc Status',
            onclick: function () { labState.showDocPreview = !labState.showDocPreview; renderLabModal(); }
          }),
          el(document, 'button', {
            type: 'button',
            class: 'tm-lab-btn primary',
            text: '⚡ Extract Tier 1 Rules',
            onclick: function () {
              engine.inspectTypingMindStore(function () {
                engine.getEffectiveSystemAndGuidelines(function (sysT, guideT) {
                  var res = extractTier1RulesFromDocs(sysT, guideT);
                  if (window.TMCore) {
                    window.TMCore.showToast(
                      res.added > 0
                        ? ('🔴 Extracted ' + res.added + ' new smart Tier 1 rule(s) (' + res.total + ' total)')
                        : ('Tier 1 rules up to date (' + res.total + ' total)'),
                      2600
                    );
                  }
                  renderLabModal();
                });
              }, true);
            }
          }),
          el(document, 'button', {
            type: 'button',
            class: 'tm-lab-btn danger',
            text: '🗑️ Clear Extracted T1',
            onclick: function () {
              if (!visibleT1Rules.length) return;
              if (!window.confirm('Clear ' + visibleT1Rules.length + ' Tier 1 rule(s) for this view?')) return;
              var visibleSet = {};
              visibleT1Rules.forEach(function (r) { visibleSet[r.id] = true; });
              state.sysExtractedRules = (state.sysExtractedRules || []).filter(function (r) { return r && !visibleSet[r.id]; });
              engine.invalidateScanCache();
              engine.saveAllState();
              engine.renderAllTargets(true);
              engine.updateToolbarBadge();
              renderLabModal();
            }
          })
        ]);
        if ((state.sysExtractedRules || []).length > visibleT1Rules.length || labState.showAllAgentsT1) {
          t1Btns.appendChild(el(document, 'button', {
            type: 'button',
            class: 'tm-lab-btn' + (labState.showAllAgentsT1 ? ' primary' : ''),
            text: labState.showAllAgentsT1 ? 'Showing All Agents' : ('Show All Agents (' + state.sysExtractedRules.length + ')'),
            onclick: function () { labState.showAllAgentsT1 = !labState.showAllAgentsT1; renderLabModal(); }
          }));
        }
        guideCard.appendChild(t1Btns);

        /* Deprioritized Manual Override Upload (collapsed cleanly unless needed!) */
        var manualDetails = document.createElement('details');
        manualDetails.style.cssText = 'margin-top:4px;border-top:1px solid rgba(255,255,255,0.08);padding-top:6px;';
        var manualSum = document.createElement('summary');
        manualSum.style.cssText = 'cursor:pointer;font-size:11px;color:#a1a1aa;font-weight:600;';
        manualSum.textContent = '⚙️ Manual Override Guidelines (only needed if TypingMind stores your Agent\'s doc cloud-only)';
        manualDetails.appendChild(manualSum);

        var manualBox = el(document, 'div', { style: { display: 'flex', flexDirection: 'column', gap: '6px', marginTop: '6px' } });
        var lib = Array.isArray(state.savedGuidelinesLibrary) ? state.savedGuidelinesLibrary : [];
        if (lib.length) {
          var libSel = el(document, 'select', {
            class: 'tm-lab-select',
            onchange: function () {
              var picked = lib.find(function (g) { return g && g.id === libSel.value; });
              if (picked) {
                state.activeGuidelineId = picked.id;
                state.savedGuidelinesText = picked.content || '';
                state.detectedGuidelineDocName = picked.name || '';
                if (state.detectedAgentLabel) state.agentToGuidelineMap[state.detectedAgentLabel.toLowerCase()] = picked.id;
                engine.saveJSON(KEYS.activeGuideId, state.activeGuidelineId);
                engine.saveJSON(KEYS.agentGuideMap, state.agentToGuidelineMap);
                engine.saveAllState();
                renderLabModal();
              }
            }
          });
          lib.forEach(function (g) {
            var opt = el(document, 'option', { value: g.id, text: (g.name || 'Guidelines') + ' (' + (g.content ? g.content.length.toLocaleString() : 0) + ' chars)' });
            if (g.id === state.activeGuidelineId) opt.selected = true;
            libSel.appendChild(opt);
          });
          manualBox.appendChild(libSel);
        }

        var fileInput = el(document, 'input', {
          type: 'file',
          accept: '.txt,.md,.markdown,.json',
          style: { display: 'none' },
          onchange: function () {
            var f = fileInput.files && fileInput.files[0];
            if (!f) return;
            var reader = new FileReader();
            reader.onload = function () {
              upsertGuidelineIntoLibrary(f.name, String(reader.result || ''), state.detectedAgentLabel);
              if (window.TMCore) window.TMCore.showToast('📄 Linked Manual Guidelines: ' + f.name, 2400);
              renderLabModal();
            };
            reader.readAsText(f);
          }
        });
        manualBox.appendChild(fileInput);
        manualBox.appendChild(el(document, 'div', { style: { display: 'flex', gap: '6px', flexWrap: 'wrap' } }, [
          el(document, 'button', {
            type: 'button',
            class: 'tm-lab-btn sm',
            text: '📁 Upload Override (.txt/.md)',
            onclick: function () { fileInput.click(); }
          }),
          state.savedGuidelinesText ? el(document, 'button', {
            type: 'button',
            class: 'tm-lab-btn sm danger',
            text: '✕ Clear Manual Override',
            onclick: function () {
              state.savedGuidelinesText = '';
              state.activeGuidelineId = '';
              state.detectedGuidelineDocName = '';
              engine.saveJSON(KEYS.activeGuideId, '');
              engine.saveAllState();
              renderLabModal();
            }
          }) : null
        ]));
        manualDetails.appendChild(manualBox);
        guideCard.appendChild(manualDetails);

        if (labState.showDocPreview) {
          var prevWrap = el(document, 'div', { style: { display: 'flex', flexDirection: 'column', gap: '6px', marginTop: '4px' } });
          var statusLine = el(document, 'div', { class: 'tm-lab-muted', text: 'Inspecting TypingMind System Instructions & Knowledge Base...' });
          var sysPre = el(document, 'textarea', { class: 'tm-lab-textarea', rows: 4, readOnly: true, value: '' });
          var guidePre = el(document, 'textarea', { class: 'tm-lab-textarea', rows: 4, readOnly: true, value: '' });
          var diagBox = el(document, 'textarea', { class: 'tm-lab-textarea', rows: 5, readOnly: true, style: { display: 'none', fontSize: '10.5px' }, value: '' });
          var diagCopyBtn = el(document, 'button', {
            type: 'button',
            class: 'tm-lab-btn sm primary',
            style: { display: 'none' },
            text: '📋 Copy Metadata',
            onclick: function () {
              if (navigator.clipboard && navigator.clipboard.writeText) {
                navigator.clipboard.writeText(diagBox.value).then(function () {
                  diagCopyBtn.textContent = '✅ Copied!';
                  setTimeout(function () { diagCopyBtn.textContent = '📋 Copy Metadata'; }, 1600);
                }).catch(function () { diagBox.select(); document.execCommand('copy'); });
              } else { diagBox.select(); document.execCommand('copy'); }
            }
          });
          var diagBtn = el(document, 'button', {
            type: 'button',
            class: 'tm-lab-btn sm',
            title: 'Read-only metadata check (zero story text) — shows where TypingMind stores your Agent Knowledge Documents',
            text: '🔍 Check Agent Storage',
            onclick: function () {
              diagBox.style.display = 'block';
              diagCopyBtn.style.display = 'inline-flex';
              diagBox.value = 'Inspecting Agent metadata (read-only, zero story text)...';
              engine.inspectTypingMindStore(function (info) {
                diagBox.value = JSON.stringify((info && info.storageDiagnostic) || state.lastStorageDiagnostic || { note: 'No agent metadata found' }, null, 2);
              }, true);
            }
          });
          prevWrap.appendChild(el(document, 'div', { class: 'tm-lab-row' }, [
            statusLine,
            el(document, 'div', { style: { display: 'flex', gap: '5px' } }, [diagBtn, diagCopyBtn])
          ]));
          prevWrap.appendChild(diagBox);
          prevWrap.appendChild(el(document, 'strong', { style: { fontSize: '11px', color: '#c4b5fd' }, text: 'Detected Agent System Instructions:' }));
          prevWrap.appendChild(sysPre);
          prevWrap.appendChild(el(document, 'strong', { style: { fontSize: '11px', color: '#7dd3fc' }, text: 'Detected Guidelines / Knowledge Base Doc:' }));
          prevWrap.appendChild(guidePre);
          guideCard.appendChild(prevWrap);

          engine.inspectTypingMindStore(function (info) {
            engine.getEffectiveSystemAndGuidelines(function (sysT, guideT) {
              statusLine.textContent =
                'Agent: ' + (info.agentName || state.detectedAgentLabel || 'Unknown') +
                ' • System: ' + (sysT ? sysT.length.toLocaleString() + ' chars' : 'none') +
                ' • Guidelines: ' + (guideT ? guideT.length.toLocaleString() + ' chars' + (info.knowledgeDocName || state.detectedGuidelineDocName ? (' (' + (info.knowledgeDocName || state.detectedGuidelineDocName) + ')') : '') : 'not found locally — click "🔍 Check Agent Storage" or use Manual Override');
              sysPre.value = sysT || '(No System Instructions detected for this chat)';
              guidePre.value = guideT || '(No local Guidelines document found in browser storage — click "🔍 Check Agent Storage" to check where TypingMind stores Agent Documents, or open "⚙️ Manual Override Guidelines" above to link your .txt file once!)';
            });
          }, true);
        }

        body.appendChild(guideCard);

        if (!visibleT1Rules.length) {
          body.appendChild(el(document, 'div', {
            class: 'tm-lab-muted',
            text: 'No Tier 1 rules saved for this Agent yet. Click "🔍 Open Interactive Doc Inspector" to hand-pick rules from your docs, or click "⚡ Extract Tier 1 Rules".'
          }));
        } else {
          var list = el(document, 'div', { class: 'tm-lab-grid-2' });
          visibleT1Rules.forEach(function (r) {
            var enabled = engine.isRuleEnabled(r);
            var cb = el(document, 'input', {
              type: 'checkbox',
              checked: enabled,
              onchange: function () {
                state.ruleStates[r.id] = cb.checked;
                engine.invalidateScanCache();
                engine.saveAllState();
                engine.renderAllTargets(true);
                engine.updateToolbarBadge();
              }
            });

            var curModeVal = r.minPerParagraph >= 3 ? 'cap_p3'
              : (r.minPerParagraph === 2 ? 'cap_p2'
              : (r.minPerReply >= 3 ? 'cap_r4'
              : (r.mode === 'contextual' ? 'contextual' : 'hard')));
            var modeSel = el(document, 'select', {
              class: 'tm-lab-select',
              style: { width: 'auto', padding: '2px 5px', fontSize: '10.5px' },
              title: 'Choose whether this rule is a Hard Ban, Overuse Cap, or Contextual',
              onchange: function () {
                var mv = modeSel.value;
                if (mv === 'hard') { r.mode = 'hard'; r.minPerParagraph = 0; r.minPerReply = 0; }
                else if (mv === 'cap_p2') { r.mode = 'cap'; r.minPerParagraph = 2; r.minPerReply = 0; }
                else if (mv === 'cap_p3') { r.mode = 'cap'; r.minPerParagraph = 3; r.minPerReply = 0; }
                else if (mv === 'cap_r4') { r.mode = 'cap'; r.minPerParagraph = 0; r.minPerReply = 4; }
                else { r.mode = 'contextual'; r.minPerParagraph = 0; r.minPerReply = 0; }
                engine.invalidateScanCache();
                engine.saveAllState();
                engine.renderAllTargets(true);
                engine.updateToolbarBadge();
              }
            }, [
              el(document, 'option', { value: 'hard', text: '🚫 Hard Ban' }),
              el(document, 'option', { value: 'cap_p2', text: '📊 Cap: 2+/para' }),
              el(document, 'option', { value: 'cap_p3', text: '📊 Cap: 3+/para' }),
              el(document, 'option', { value: 'cap_r4', text: '📊 Cap: 4+/reply' }),
              el(document, 'option', { value: 'contextual', text: '🎭 Contextual' })
            ]);
            modeSel.value = curModeVal;

            /* Interactive Contextual Exclusions Chips + "+ Exclude" button */
            if (!Array.isArray(r.excludePhrases)) r.excludePhrases = [];
            var excRowChildren = r.excludePhrases.map(function (exStr, exIdx) {
              return el(document, 'span', { class: 'tm-lab-exc-chip' }, [
                '✅ "' + exStr + '"',
                el(document, 'button', {
                  type: 'button',
                  class: 'tm-lab-exc-x',
                  title: 'Remove exclusion',
                  text: '×',
                  onclick: function () {
                    r.excludePhrases.splice(exIdx, 1);
                    engine.invalidateScanCache();
                    engine.saveAllState();
                    engine.renderAllTargets(true);
                    renderLabModal();
                  }
                })
              ]);
            });
            excRowChildren.push(el(document, 'button', {
              type: 'button',
              class: 'tm-lab-btn sm',
              style: { padding: '1px 6px', fontSize: '10px' },
              title: 'Add a contextual phrase that should NOT trigger this rule (e.g. "Oh Jesus", "goddamn")',
              text: '+ Exclude',
              onclick: function () {
                var hostWin = (labPopoutWin && !labPopoutWin.closed) ? labPopoutWin : window;
                var addedExc = hostWin.prompt('Add an allowed contextual phrase to exclude from "' + r.name + '" (e.g. Oh God, goddamn):');
                if (addedExc && addedExc.trim()) {
                  var cleanExc = addedExc.trim();
                  if (r.excludePhrases.indexOf(cleanExc) === -1) {
                    r.excludePhrases.push(cleanExc);
                    if (r.mode === 'hard') r.mode = 'contextual';
                    engine.invalidateScanCache();
                    engine.saveAllState();
                    engine.renderAllTargets(true);
                    renderLabModal();
                  }
                }
              }
            }));

            list.appendChild(el(document, 'div', { class: 'tm-lab-card t1' }, [
              el(document, 'div', { class: 'tm-lab-row' }, [
                el(document, 'label', { style: { display: 'inline-flex', alignItems: 'center', gap: '6px', cursor: 'pointer', fontWeight: '600', fontSize: '12px' } }, [cb, r.name || 'Tier 1 Rule']),
                el(document, 'div', { style: { display: 'flex', gap: '4px', alignItems: 'center' } }, [
                  modeSel,
                  el(document, 'button', {
                    type: 'button',
                    class: 'tm-lab-btn sm danger',
                    text: '✕',
                    onclick: function () {
                      state.sysExtractedRules = state.sysExtractedRules.filter(function (x) { return x && x.id !== r.id; });
                      engine.invalidateScanCache();
                      engine.saveAllState();
                      engine.renderAllTargets(true);
                      renderLabModal();
                    }
                  })
                ])
              ]),
              el(document, 'div', { class: 'tm-lab-exc-row' }, excRowChildren),
              el(document, 'div', { class: 'tm-lab-muted', text: r.guidance || '' })
            ]));
          });
          body.appendChild(list);
        }
        return;
      }

      /* --- TIER 2 VIEW --- */
      if (labState.rulebookTier === '2') {
        /* 1. Consolidated Editorial Principles (7 clean toggleable detectors) */
        body.appendChild(el(document, 'strong', { style: { fontSize: '12px', color: '#fcd34d' }, text: 'Consolidated Editorial Principles (Clean Core Detectors)' }));
        var edGrid = el(document, 'div', { class: 'tm-lab-grid-2' });
        (engine.BUILTIN_RULES || []).forEach(function (rule) {
          var on = engine.isRuleEnabled(rule);
          var cb = el(document, 'input', {
            type: 'checkbox',
            checked: on,
            onchange: function () {
              state.ruleStates[rule.id] = cb.checked;
              engine.invalidateScanCache();
              engine.saveAllState();
              engine.renderAllTargets(true);
              engine.updateToolbarBadge();
            }
          });
          edGrid.appendChild(el(document, 'div', { class: 'tm-lab-card t2' }, [
            el(document, 'label', { style: { display: 'inline-flex', alignItems: 'center', gap: '6px', cursor: 'pointer', fontWeight: '700', fontSize: '12px' } }, [cb, rule.name]),
            el(document, 'div', { class: 'tm-lab-muted', text: rule.guidance || '' })
          ]));
        });
        body.appendChild(edGrid);

        /* 2. Custom & Mined Tier 2 Habits (Preserves "wetness" & all user items!) */
        var oldJunkCount = (state.watchlist || []).filter(function (w) {
          if (!w) return false;
          var isAutoId = /^wl-(?:sys|term|doc)-/.test(w.id || '');
          var isAutoNote = /^\[(?:System Instruction|Prohibited Constructions|Mandatory)/i.test((w.note || '').trim());
          return isAutoId || isAutoNote;
        }).length;

        body.appendChild(el(document, 'div', { class: 'tm-lab-row', style: { marginTop: '6px' } }, [
          el(document, 'strong', { style: { fontSize: '12px', color: '#fcd34d' }, text: 'Custom, Promoted & Mined Tier 2 Habits' }),
          oldJunkCount > 0 ? el(document, 'button', {
            type: 'button',
            class: 'tm-lab-btn sm danger',
            title: 'Removes old broken auto-extracted System Instruction watch items while keeping all your manual rules (like "wetness") untouched',
            text: '🧹 Clean ' + oldJunkCount + ' Old Auto-Extracted Junk',
            onclick: function () {
              if (!window.confirm('Clean ' + oldJunkCount + ' leftover auto-extracted watch items (like "pulsed", "Ngh-", "Oh God—")? Your manual rules like "wetness" stay 100% untouched.')) return;
              state.watchlist = (state.watchlist || []).filter(function (w) {
                if (!w) return false;
                var isAutoId = /^wl-(?:sys|term|doc)-/.test(w.id || '');
                var isAutoNote = /^\[(?:System Instruction|Prohibited Constructions|Mandatory)/i.test((w.note || '').trim());
                return !(isAutoId || isAutoNote);
              });
              engine.invalidateScanCache();
              engine.saveAllState();
              engine.renderAllTargets(true);
              engine.updateToolbarBadge();
              if (window.TMCore) window.TMCore.showToast('🧹 Cleaned ' + oldJunkCount + ' old auto-extracted items!', 2400);
              renderLabModal();
            }
          }) : null
        ]));

        /* Compact Add Custom Tier 2 Phrase Form */
        var phraseInp = el(document, 'input', { class: 'tm-lab-input', placeholder: 'Banned phrase or word (e.g. wetness)...' });
        var noteInp = el(document, 'input', { class: 'tm-lab-input', placeholder: 'Replacement / fix direction (e.g. Replace with concrete explicit alternatives)...' });
        var catSel = el(document, 'select', { class: 'tm-lab-select' });
        (engine.DEFAULT_CATEGORIES || []).forEach(function (c) {
          catSel.appendChild(el(document, 'option', { value: c, text: c }));
        });
        body.appendChild(el(document, 'div', { class: 'tm-lab-card t2' }, [
          el(document, 'div', { class: 'tm-lab-grid-2' }, [phraseInp, catSel]),
          noteInp,
          el(document, 'div', { style: { display: 'flex', justifyContent: 'flex-end' } }, [
            el(document, 'button', {
              type: 'button',
              class: 'tm-lab-btn primary',
              text: '+ Add to Tier 2',
              onclick: function () {
                var ph = phraseInp.value.trim();
                if (!ph) { alert('Enter a phrase or word first.'); return; }
                state.watchlist.unshift({
                  id: 'wl-t2-' + Date.now(),
                  phrase: ph.slice(0, 260),
                  rules: [catSel.value || 'Clinical / Vague Language'],
                  tier: 2,
                  source: 'promoted',
                  note: noteInp.value.trim(),
                  strikes: 2,
                  tokens: engine.tokenize(ph),
                  pattern: engine.detectStructuralPattern(ph),
                  lastSeen: Date.now()
                });
                engine.invalidateScanCache();
                engine.saveAllState();
                engine.renderAllTargets(true);
                engine.updateToolbarBadge();
                renderLabModal();
              }
            })
          ])
        ]));

        var t2List = el(document, 'div', { class: 'tm-lab-grid-2' });
        var hasAnyT2 = false;

        (state.customRules || []).forEach(function (r, idx) {
          hasAnyT2 = true;
          var cb = el(document, 'input', {
            type: 'checkbox',
            checked: engine.isRuleEnabled(r),
            onchange: function () {
              state.ruleStates[r.id] = cb.checked;
              engine.invalidateScanCache();
              engine.saveAllState();
              engine.renderAllTargets(true);
            }
          });
          t2List.appendChild(el(document, 'div', { class: 'tm-lab-card t2' }, [
            el(document, 'div', { class: 'tm-lab-row' }, [
              el(document, 'label', { style: { display: 'inline-flex', alignItems: 'center', gap: '6px', cursor: 'pointer', fontWeight: '700', fontSize: '12px' } }, [cb, r.name || r.category]),
              el(document, 'button', {
                type: 'button',
                class: 'tm-lab-btn sm danger',
                text: '✕',
                onclick: function () {
                  state.customRules.splice(idx, 1);
                  engine.invalidateScanCache();
                  engine.saveAllState();
                  engine.renderAllTargets(true);
                  renderLabModal();
                }
              })
            ]),
            el(document, 'div', { class: 'tm-lab-muted', text: r.guidance || r.regexSource || '' })
          ]));
        });

        function buildWatchlistCard(w, tierClass) {
          var isEditing = labState.editingWatchlistId === w.id;
          var rLabel = (w.rules && w.rules.length) ? w.rules.join(' + ') : (tierClass === 't2' ? 'Frequent Habit' : 'Personal Flag');

          if (isEditing) {
            var phEd = el(document, 'input', { class: 'tm-lab-input', value: w.phrase || '', placeholder: 'Flagged word or phrase...' });
            var catEd = el(document, 'input', { class: 'tm-lab-input', value: rLabel, placeholder: 'Category / rule name...' });
            var noteEd = el(document, 'textarea', { class: 'tm-lab-textarea', rows: 2, value: w.note || '', placeholder: 'Desired fix / replacement guidance...' });
            return el(document, 'div', { class: 'tm-lab-card ' + tierClass }, [
              el(document, 'strong', { style: { fontSize: '11.5px', color: '#7dd3fc' }, text: '✏️ Editing Flag' }),
              phEd,
              catEd,
              noteEd,
              el(document, 'div', { style: { display: 'flex', gap: '6px', justifyContent: 'flex-end' } }, [
                el(document, 'button', {
                  type: 'button',
                  class: 'tm-lab-btn sm primary',
                  text: '💾 Save',
                  onclick: function () {
                    var np = phEd.value.trim();
                    if (!np) return;
                    w.phrase = np.slice(0, 260);
                    w.rules = catEd.value.split('+').map(function (s) { return s.trim(); }).filter(Boolean);
                    if (!w.rules.length) w.rules = ['Personal Flag'];
                    w.note = noteEd.value.trim();
                    w.tokens = engine.tokenize(w.phrase);
                    labState.editingWatchlistId = '';
                    engine.invalidateScanCache();
                    engine.saveAllState();
                    engine.renderAllTargets(true);
                    renderLabModal();
                  }
                }),
                el(document, 'button', {
                  type: 'button',
                  class: 'tm-lab-btn sm',
                  text: 'Cancel',
                  onclick: function () { labState.editingWatchlistId = ''; renderLabModal(); }
                })
              ])
            ]);
          }

          var btns = [];
          if (tierClass === 't2') {
            btns.push(el(document, 'span', { class: 'tm-lab-badge amber', text: 'x' + (w.strikes || 2) }));
            btns.push(el(document, 'button', {
              type: 'button',
              class: 'tm-lab-btn sm',
              title: 'Edit phrase, category, or fix note',
              text: '✏️',
              onclick: function () { labState.editingWatchlistId = w.id; renderLabModal(); }
            }));
            btns.push(el(document, 'button', {
              type: 'button',
              class: 'tm-lab-btn sm',
              title: 'Demote back to Tier 3 Personal Flags',
              text: '⬇️ T3',
              onclick: function () { engine.setWatchlistItemTier(w.id, 3); renderLabModal(); }
            }));
          } else {
            btns.push(el(document, 'button', {
              type: 'button',
              class: 'tm-lab-btn sm',
              title: 'Edit phrase, category, or fix note',
              text: '✏️ Edit',
              onclick: function () { labState.editingWatchlistId = w.id; renderLabModal(); }
            }));
            btns.push(el(document, 'button', {
              type: 'button',
              class: 'tm-lab-btn sm primary',
              text: '⬆️ Promote to T2',
              onclick: function () { engine.setWatchlistItemTier(w.id, 2); renderLabModal(); }
            }));
          }
          btns.push(el(document, 'button', {
            type: 'button',
            class: 'tm-lab-btn sm danger',
            text: '✕',
            onclick: function () {
              state.watchlist = state.watchlist.filter(function (x) { return x && x.id !== w.id; });
              engine.invalidateScanCache();
              engine.saveAllState();
              engine.renderAllTargets(true);
              renderLabModal();
            }
          }));

          return el(document, 'div', { class: 'tm-lab-card ' + tierClass }, [
            el(document, 'div', { class: 'tm-lab-row' }, [
              el(document, 'strong', { style: { fontSize: '12px' }, text: rLabel }),
              el(document, 'div', { style: { display: 'flex', gap: '4px', alignItems: 'center' } }, btns)
            ]),
            el(document, 'div', { style: { fontSize: '11.5px', fontStyle: 'italic', color: tierClass === 't2' ? '#fde68a' : '#fef08a' }, text: '"' + (w.phrase || '') + '"' }),
            w.note ? el(document, 'div', { class: 'tm-lab-muted', text: w.note }) : null
          ]);
        }

        (state.watchlist || []).forEach(function (w) {
          if (!w || engine.getWatchlistTier(w) !== 2) return;
          hasAnyT2 = true;
          t2List.appendChild(buildWatchlistCard(w, 't2'));
        });

        if (hasAnyT2) body.appendChild(t2List);
        else body.appendChild(el(document, 'div', { class: 'tm-lab-muted', text: 'No custom/mined Tier 2 items yet. Use the form above or run ⛏️ Thread Miner.' }));
        return;
      }

      /* --- TIER 3 VIEW --- */
      if (labState.rulebookTier === '3') {
        var t3Items = (state.watchlist || []).filter(function (w) { return w && engine.getWatchlistTier(w) === 3; });
        body.appendChild(el(document, 'div', {
          class: 'tm-lab-muted',
          text: 'Tier 3 holds personal flags you explicitly logged via "🚫 Not This". Click ✏️ Edit to refine any flag, or ⬆️ Promote to T2 when an annoyance keeps repeating.'
        }));
        if (!t3Items.length) {
          body.appendChild(el(document, 'div', { class: 'tm-lab-muted', text: 'No Tier 3 personal flags logged yet.' }));
          return;
        }
        var t3Grid = el(document, 'div', { class: 'tm-lab-grid-2' });
        t3Items.forEach(function (w) {
          var isEditing3 = labState.editingWatchlistId === w.id;
          var rLabel3 = (w.rules && w.rules.length) ? w.rules.join(' + ') : 'Flagged';
          if (isEditing3) {
            var phEd3 = el(document, 'input', { class: 'tm-lab-input', value: w.phrase || '', placeholder: 'Flagged word or phrase...' });
            var catEd3 = el(document, 'input', { class: 'tm-lab-input', value: rLabel3, placeholder: 'Category / rule name...' });
            var noteEd3 = el(document, 'textarea', { class: 'tm-lab-textarea', rows: 2, value: w.note || '', placeholder: 'Desired fix / replacement guidance...' });
            t3Grid.appendChild(el(document, 'div', { class: 'tm-lab-card t3' }, [
              el(document, 'strong', { style: { fontSize: '11.5px', color: '#7dd3fc' }, text: '✏️ Editing Personal Flag' }),
              phEd3,
              catEd3,
              noteEd3,
              el(document, 'div', { style: { display: 'flex', gap: '6px', justifyContent: 'flex-end' } }, [
                el(document, 'button', {
                  type: 'button',
                  class: 'tm-lab-btn sm primary',
                  text: '💾 Save',
                  onclick: function () {
                    var np3 = phEd3.value.trim();
                    if (!np3) return;
                    w.phrase = np3.slice(0, 260);
                    w.rules = catEd3.value.split('+').map(function (s) { return s.trim(); }).filter(Boolean);
                    if (!w.rules.length) w.rules = ['Personal Flag'];
                    w.note = noteEd3.value.trim();
                    w.tokens = engine.tokenize(w.phrase);
                    labState.editingWatchlistId = '';
                    engine.invalidateScanCache();
                    engine.saveAllState();
                    engine.renderAllTargets(true);
                    renderLabModal();
                  }
                }),
                el(document, 'button', {
                  type: 'button',
                  class: 'tm-lab-btn sm',
                  text: 'Cancel',
                  onclick: function () { labState.editingWatchlistId = ''; renderLabModal(); }
                })
              ])
            ]));
            return;
          }
          t3Grid.appendChild(el(document, 'div', { class: 'tm-lab-card t3' }, [
            el(document, 'div', { class: 'tm-lab-row' }, [
              el(document, 'strong', { style: { fontSize: '12px' }, text: rLabel3 }),
              el(document, 'div', { style: { display: 'flex', gap: '4px' } }, [
                el(document, 'button', {
                  type: 'button',
                  class: 'tm-lab-btn sm',
                  text: '✏️ Edit',
                  onclick: function () { labState.editingWatchlistId = w.id; renderLabModal(); }
                }),
                el(document, 'button', {
                  type: 'button',
                  class: 'tm-lab-btn sm primary',
                  text: '⬆️ Promote to T2',
                  onclick: function () {
                    engine.setWatchlistItemTier(w.id, 2);
                    renderLabModal();
                  }
                }),
                el(document, 'button', {
                  type: 'button',
                  class: 'tm-lab-btn sm danger',
                  text: '✕',
                  onclick: function () {
                    state.watchlist = state.watchlist.filter(function (x) { return x && x.id !== w.id; });
                    engine.invalidateScanCache();
                    engine.saveAllState();
                    engine.renderAllTargets(true);
                    renderLabModal();
                  }
                })
              ])
            ]),
            el(document, 'div', { style: { fontSize: '11.5px', fontStyle: 'italic', color: '#fef08a' }, text: '"' + (w.phrase || '') + '"' }),
            w.note ? el(document, 'div', { class: 'tm-lab-muted', text: w.note }) : null
          ]));
        });
        body.appendChild(t3Grid);
        return;
      }

      /* --- APPROVED EXCEPTIONS VIEW --- */
      body.appendChild(el(document, 'div', {
        class: 'tm-lab-muted',
        text: 'Phrases you marked ✅ OK so the Linter suppresses false alarms and AI Distillation knows NOT to over-correct good prose.'
      }));
      var allAllowed = [];
      Object.keys(state.ruleAllowedMap || {}).forEach(function (k) {
        (state.ruleAllowedMap[k] || []).forEach(function (item, idx) {
          var txt = typeof item === 'string' ? item : (item && item.text ? item.text : '');
          if (txt) allAllowed.push({ key: k, idx: idx, text: txt });
        });
      });
      if (!allAllowed.length) {
        body.appendChild(el(document, 'div', { class: 'tm-lab-muted', text: 'No approved exceptions yet. Click ✅ on any false alarm inside the Catcher to save one.' }));
        return;
      }
      var okGrid = el(document, 'div', { class: 'tm-lab-grid-2' });
      allAllowed.forEach(function (entry) {
        okGrid.appendChild(el(document, 'div', { class: 'tm-lab-card ok' }, [
          el(document, 'div', { class: 'tm-lab-row' }, [
            el(document, 'strong', { style: { fontSize: '11.5px', color: '#6ee7b7' }, text: entry.key }),
            el(document, 'button', {
              type: 'button',
              class: 'tm-lab-btn sm danger',
              text: '✕',
              onclick: function () {
                if (Array.isArray(state.ruleAllowedMap[entry.key])) {
                  state.ruleAllowedMap[entry.key].splice(entry.idx, 1);
                  if (!state.ruleAllowedMap[entry.key].length) delete state.ruleAllowedMap[entry.key];
                  engine.invalidateScanCache();
                  engine.saveAllState();
                  engine.renderAllTargets(true);
                  renderLabModal();
                }
              }
            })
          ]),
          el(document, 'div', { style: { fontSize: '11.5px', fontStyle: 'italic', color: '#d4d4d8' }, text: '"' + entry.text + '"' })
        ]));
      });
      body.appendChild(okGrid);
    }

    function renderMinerTab(body, foot) {
      if (!labState.minerFolders.length && !labState.minerLoading) {
        loadFoldersAndChatsFromIDB(function (data) {
          if (data && data.folders && data.folders.length) {
            labState.minerFolders = data.folders;
            if (labState.isOpen && labState.activeTab === 'miner') renderLabModal();
          }
        });
      }

      var topCard = el(document, 'div', { class: 'tm-lab-card t2' });
      topCard.appendChild(el(document, 'strong', { style: { fontSize: '12.5px' }, text: '⛏️ Thread Miner — Scrape Past Prompts Into Tier 2 Clusters' }));
      topCard.appendChild(el(document, 'div', {
        class: 'tm-lab-muted',
        text: 'Filter by folder (preserving your nested TypingMind hierarchy — selecting a parent folder includes all subfolders!), highlight actionable complaints, jump directly to any example chat, or send all mined findings to AI for an executive summary.'
      }));

      var scopeSel = el(document, 'select', {
        class: 'tm-lab-select',
        style: { maxWidth: '360px' },
        onchange: function () { labState.minerSelectedFolder = scopeSel.value; }
      });
      scopeSel.appendChild(el(document, 'option', { value: '__ALL__', text: '🌐 All Chats in TypingMind' }));
      scopeSel.appendChild(el(document, 'option', { value: '__CURRENT__', text: '💬 Current Open Chat Only' }));
      (labState.minerFolders || []).forEach(function (f) {
        scopeSel.appendChild(el(document, 'option', { value: f.id, text: f.displayLabel || ('📁 ' + f.label + ' (' + f.count + ')') }));
      });
      scopeSel.value = labState.minerSelectedFolder;

      topCard.appendChild(el(document, 'div', { style: { display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' } }, [
        scopeSel,
        el(document, 'button', {
          type: 'button',
          class: 'tm-lab-btn primary',
          disabled: labState.minerLoading,
          text: labState.minerLoading ? '⏳ Scanning...' : '⛏️ Scan & Cluster Issues',
          onclick: runThreadMinerScan
        })
      ]));
      if (labState.minerStatus) {
        topCard.appendChild(el(document, 'div', { style: { fontSize: '11.5px', color: '#7dd3fc', fontWeight: '600' }, text: labState.minerStatus }));
      }
      body.appendChild(topCard);

      if (labState.minerClusters.length) {
        labState.minerClusters.forEach(function (cl) {
          var isChecked = !!labState.minerChecked[cl.id];
          var isExp = !!labState.minerExpanded[cl.id];
          var cb = el(document, 'input', {
            type: 'checkbox',
            checked: isChecked,
            onchange: function () { labState.minerChecked[cl.id] = cb.checked; }
          });

          var card = el(document, 'div', { class: 'tm-lab-card t2' }, [
            el(document, 'div', { class: 'tm-lab-row' }, [
              el(document, 'label', { style: { display: 'inline-flex', alignItems: 'center', gap: '7px', cursor: 'pointer', fontWeight: '700', fontSize: '12px' } }, [cb, cl.label]),
              el(document, 'div', { style: { display: 'flex', gap: '5px', alignItems: 'center' } }, [
                el(document, 'span', { class: 'tm-lab-badge amber', text: cl.chatCount + ' chat(s) • ' + cl.totalHits + ' hits' }),
                el(document, 'button', {
                  type: 'button',
                  class: 'tm-lab-btn sm',
                  text: isExp ? 'Hide Samples' : ('View ' + cl.samples.length + ' Samples'),
                  onclick: function () { labState.minerExpanded[cl.id] = !isExp; renderLabModal(); }
                })
              ])
            ])
          ]);

          if (isExp) {
            var sampBox = el(document, 'div', { style: { display: 'flex', flexDirection: 'column', gap: '6px', paddingTop: '6px', borderTop: '1px solid rgba(255,255,255,0.08)' } });
            cl.samples.forEach(function (s) {
              var jumpBtn = el(document, 'button', {
                type: 'button',
                class: 'tm-lab-btn sm primary',
                style: { flexShrink: '0' },
                title: 'Jump directly to this chat (Shift+Click to open in a new tab)',
                text: '↗ Open Chat',
                onclick: function (ev) {
                  ev.stopPropagation();
                  jumpToMinedChat(s.chatId, ev.shiftKey || ev.ctrlKey || ev.metaKey);
                }
              });

              var textNodes = [el(document, 'strong', { style: { color: '#e4e4e7' }, text: '[' + s.chatTitle + '] ' })]
                .concat(buildHighlightedSampleNodes(document, s.text, s.actionSpan));

              sampBox.appendChild(el(document, 'div', {
                style: { display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '8px', background: 'rgba(255,255,255,0.025)', padding: '5px 7px', borderRadius: '6px' }
              }, [
                el(document, 'div', { class: 'tm-lab-muted', style: { flex: '1', minWidth: '0' } }, textNodes),
                jumpBtn
              ]));
            });
            card.appendChild(sampBox);
          }
          body.appendChild(card);
        });

        var copyMinedBtn = el(document, 'button', {
          type: 'button',
          class: 'tm-lab-btn',
          text: '📋 Copy Mined Audit',
          onclick: function () {
            var txt = buildMinedAuditPromptText();
            if (!txt) return;
            if (navigator.clipboard && navigator.clipboard.writeText) {
              navigator.clipboard.writeText(txt).then(function () {
                copyMinedBtn.textContent = '✅ Copied!';
                setTimeout(function () { copyMinedBtn.textContent = '📋 Copy Mined Audit'; }, 1800);
              }).catch(function () {});
            }
          }
        });

        var aiAuditMinedBtn = el(document, 'button', {
          type: 'button',
          class: 'tm-lab-btn violet',
          title: 'Loads all checked mined complaints into TypingMind composer so an AI model summarizes recurring failures and suggests Guidelines updates',
          text: '🤖 Audit Mined Items with AI',
          onclick: function () {
            var txt = buildMinedAuditPromptText();
            if (!txt) { alert('Run a scan first.'); return; }
            engine.insertIntoPrompt(txt);
            closeLab();
            if (window.TMCore) window.TMCore.showToast('🤖 Loaded Mined Complaints Audit prompt into composer!', 2800);
          }
        });

        foot.appendChild(el(document, 'span', { class: 'tm-lab-muted', text: 'Amber highlights show detected actionable complaints. Shift+Click Open Chat for a new tab.' }));
        foot.appendChild(el(document, 'div', { style: { display: 'flex', gap: '6px', flexWrap: 'wrap' } }, [
          copyMinedBtn,
          aiAuditMinedBtn,
          el(document, 'button', {
            type: 'button',
            class: 'tm-lab-btn primary',
            text: '➕ Import to 🟠 Tier 2',
            onclick: importSelectedClustersToTier2
          })
        ]));
      }
    }

    function renderDistillTab(body, foot) {
      /* Gather known models from current thread scan + Model Ledger */
      var modelSet = {};
      (engine.getCachedThreadScan(false) || []).forEach(function (o) {
        (o.occurrences || []).forEach(function (occ) { if (occ.modelName) modelSet[occ.modelName] = true; });
      });
      if (window.TMPageModelLedger && typeof window.TMPageModelLedger.getModels === 'function') {
        (window.TMPageModelLedger.getModels() || []).forEach(function (m) { if (m) modelSet[m] = true; });
      }
      var modelNames = Object.keys(modelSet);

      var filterCard = el(document, 'div', { class: 'tm-lab-card' });
      var mkCheck = function (label, prop) {
        var cb = el(document, 'input', {
          type: 'checkbox',
          checked: !!labState[prop],
          onchange: function () { labState[prop] = cb.checked; renderLabModal(); }
        });
        return el(document, 'label', { style: { display: 'inline-flex', alignItems: 'center', gap: '5px', fontSize: '11.5px', cursor: 'pointer', fontWeight: '600' } }, [cb, label]);
      };

      var modelSel = el(document, 'select', {
        class: 'tm-lab-select',
        style: { maxWidth: '240px' },
        onchange: function () { labState.distillModel = modelSel.value; renderLabModal(); }
      });
      modelSel.appendChild(el(document, 'option', { value: '__ALL__', text: 'All Models Combined' }));
      modelNames.forEach(function (m) {
        modelSel.appendChild(el(document, 'option', { value: m, text: '🤖 ' + m }));
      });
      modelSel.value = labState.distillModel;

      filterCard.appendChild(el(document, 'div', { class: 'tm-lab-row' }, [
        el(document, 'div', { style: { display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center' } }, [
          mkCheck('📄 Baseline Guidelines', 'distillIncludeBaseline'),
          mkCheck('🔴 T1 Breaches', 'distillT1'),
          mkCheck('🟠 T2 Frequent', 'distillT2'),
          mkCheck('🟡 T3 Flags', 'distillT3'),
          mkCheck('✅ Exceptions', 'distillExceptions')
        ]),
        modelSel
      ]));
      body.appendChild(filterCard);

      var previewArea = el(document, 'textarea', {
        class: 'tm-lab-textarea',
        rows: 18,
        value: 'Building distillation pack...'
      });
      body.appendChild(previewArea);

      engine.getEffectiveSystemAndGuidelines(function (sysT, guideT) {
        previewArea.value = buildDistillationText(sysT, guideT);
      });

      var copyBtn = el(document, 'button', {
        type: 'button',
        class: 'tm-lab-btn',
        text: '📋 Copy Distillation Pack',
        onclick: function () {
          var txt = previewArea.value.trim();
          if (!txt) return;
          if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(txt).then(function () {
              copyBtn.textContent = '✅ Copied!';
              setTimeout(function () { copyBtn.textContent = '📋 Copy Distillation Pack'; }, 1800);
            }).catch(function () { previewArea.select(); document.execCommand('copy'); });
          } else {
            previewArea.select();
            document.execCommand('copy');
          }
        }
      });

      var sendAuditBtn = el(document, 'button', {
        type: 'button',
        class: 'tm-lab-btn violet',
        title: 'Loads a structured AI System-Instruction Auditor prompt into TypingMind so your chosen model diagnoses failures and drafts surgical edits',
        text: '🤖 Send AI Audit Prompt to Chat',
        onclick: function () {
          var pack = previewArea.value.trim();
          if (!pack) return;
          engine.insertIntoPrompt(buildFullAIAuditPrompt(pack));
          closeLab();
          if (window.TMCore) window.TMCore.showToast('🤖 Loaded AI Audit Prompt into chat composer!', 2800);
        }
      });

      foot.appendChild(el(document, 'span', { class: 'tm-lab-muted', text: 'Ready to paste into any AI or run directly inside a fresh TypingMind chat.' }));
      foot.appendChild(el(document, 'div', { style: { display: 'flex', gap: '8px', flexWrap: 'wrap' } }, [copyBtn, sendAuditBtn]));
    }

    function buildLabShellIntoDoc(doc, isSeparateWindow) {
      var headControls = el(doc, 'div', { style: { display: 'flex', gap: '5px', alignItems: 'center', flexWrap: 'wrap' } });
      if (!isSeparateWindow) {
        headControls.appendChild(el(doc, 'button', {
          type: 'button',
          class: 'tm-lab-btn sm' + (labState.viewMode === 'popup' ? ' primary' : ''),
          title: 'Large centered popup studio',
          text: '⬜ Popup',
          onclick: function () { labState.viewMode = 'popup'; renderLabModal(); }
        }));
        headControls.appendChild(el(doc, 'button', {
          type: 'button',
          class: 'tm-lab-btn sm' + (labState.viewMode === 'sidebar' ? ' primary' : ''),
          title: 'Dock Training Lab to right sidebar beside your story',
          text: '▤ Sidebar',
          onclick: function () { labState.viewMode = 'sidebar'; renderLabModal(); }
        }));
        headControls.appendChild(el(doc, 'button', {
          type: 'button',
          class: 'tm-lab-btn sm',
          title: 'Open Guidelines Training Lab in a separate full browser window',
          text: '↗ Window',
          onclick: openLabPopoutWindow
        }));
        headControls.appendChild(el(doc, 'button', {
          type: 'button',
          class: 'tm-lab-btn sm',
          text: '✕ Close',
          onclick: closeLab
        }));
      }

      var head = el(doc, 'div', { class: 'tm-lab-head' }, [
        el(doc, 'div', { class: 'tm-lab-title' }, [
          el(doc, 'strong', { style: { fontSize: '14.5px' }, text: '🧪 Guidelines Training Lab' }),
          el(doc, 'span', { class: 'tm-lab-agent-pill', text: 'Agent: ' + (state.detectedAgentLabel || 'Current Thread') })
        ]),
        headControls
      ]);

      var tabDefs = [
        { id: 'rulebook', label: '📚 Rulebook (By Tier)' },
        { id: 'miner', label: '⛏️ Thread Miner (Tier 2)' },
        { id: 'distill', label: '🧠 AI Distillation & Audit' }
      ];

      var tabs = el(doc, 'div', { class: 'tm-lab-tabs' }, tabDefs.map(function (t) {
        return el(doc, 'button', {
          type: 'button',
          class: 'tm-lab-tab' + (labState.activeTab === t.id ? ' active' : ''),
          text: t.label,
          onclick: function () { labState.activeTab = t.id; renderLabModal(); }
        });
      }));

      var body = el(doc, 'div', { class: 'tm-lab-body' });
      var foot = el(doc, 'div', { class: 'tm-lab-foot' });

      if (labState.activeTab === 'rulebook') renderRulebookTab(body, foot);
      else if (labState.activeTab === 'miner') renderMinerTab(body, foot);
      else renderDistillTab(body, foot);

      if (!foot.childNodes.length) {
        foot.style.display = 'none';
      }

      return el(doc, 'div', { class: isSeparateWindow ? 'tm-lab-win-shell' : 'tm-lab-shell' }, [head, tabs, body, foot]);
    }

    function openLabPopoutWindow() {
      if (labPopoutWin && !labPopoutWin.closed) {
        labPopoutWin.focus();
        renderLabPopout();
        return;
      }
      var w = window.open('', 'tm_training_lab_win', 'width=1060,height=840,resizable=yes,scrollbars=yes');
      if (!w) {
        if (window.TMCore) window.TMCore.showToast('Pop-up blocked — allow pop-ups or use ⬜ Popup / ▤ Sidebar mode.', 3200);
        return;
      }
      labPopoutWin = w;
      w.document.open();
      w.document.write('<!doctype html><html><head><title>🧪 Guidelines Training Lab</title><style>body{margin:0;background:#141418;color:#f4f4f5;}' + LAB_CSS + '</style></head><body><div id="tm-lab-win-root"></div></body></html>');
      w.document.close();
      /* Close in-page modal cleanly once separate window opens */
      var existingModal = document.getElementById(MODAL_ID);
      if (existingModal) existingModal.remove();
      labState.isOpen = true;
      renderLabPopout();
      w.addEventListener('beforeunload', function () {
        labPopoutWin = null;
        labState.isOpen = false;
      });
    }

    function renderLabPopout() {
      if (!labPopoutWin || labPopoutWin.closed) return;
      var root = labPopoutWin.document.getElementById('tm-lab-win-root');
      if (!root) return;
      var prevBody = root.querySelector('.tm-lab-body');
      var savedScroll = prevBody ? prevBody.scrollTop : 0;
      root.innerHTML = '';
      var built = buildLabShellIntoDoc(document, true);
      /* Adopt clean live interactive tree into popout window (listeners stay attached to host engine!) */
      root.appendChild(labPopoutWin.document.adoptNode(built));
      var nextBody = root.querySelector('.tm-lab-body');
      if (nextBody && savedScroll > 0) nextBody.scrollTop = savedScroll;
    }

    function renderLabModal() {
      if (labPopoutWin && !labPopoutWin.closed) {
        renderLabPopout();
        return;
      }
      if (!labState.isOpen) return;
      ensureLabStyle();
      if (typeof engine.syncSidebarWidthVar === 'function') engine.syncSidebarWidthVar();
      var modal = document.getElementById(MODAL_ID);
      if (!modal) {
        modal = document.createElement('div');
        modal.id = MODAL_ID;
        if (window.TMCore) window.TMCore.markUI(modal);
        modal.onclick = function (e) { if (e.target === modal && labState.viewMode === 'popup') closeLab(); };
        document.body.appendChild(modal);
      }
      var isDockedSidebar = labState.viewMode === 'sidebar';
      modal.classList.toggle('sidebar-dock', isDockedSidebar);

      var prevBody = modal.querySelector('.tm-lab-body');
      var savedScroll = prevBody ? prevBody.scrollTop : 0;
      modal.innerHTML = '';

      if (isDockedSidebar) {
        var grip = document.createElement('div');
        grip.className = 'tm-lab-resize-grip';
        grip.title = 'Drag to resize Training Lab Sidebar (shared with Offence Catcher)';
        grip.addEventListener('mousedown', function (ev) {
          ev.preventDefault();
          grip.classList.add('dragging');
          var onMove = function (mv) {
            var nextW = window.innerWidth - mv.clientX;
            if (typeof engine.clampSidebarWidth === 'function') nextW = engine.clampSidebarWidth(nextW);
            else nextW = Math.min(Math.max(nextW, 300), Math.floor(window.innerWidth * 0.65));
            state.sidebarWidth = nextW;
            document.documentElement.style.setProperty('--tm-sl-sidebar-w', nextW + 'px');
          };
          var onUp = function () {
            grip.classList.remove('dragging');
            window.removeEventListener('mousemove', onMove);
            window.removeEventListener('mouseup', onUp);
            engine.saveJSON(KEYS.sidebarWidth, state.sidebarWidth);
          };
          window.addEventListener('mousemove', onMove);
          window.addEventListener('mouseup', onUp);
        });
        modal.appendChild(grip);
      }

      modal.appendChild(buildLabShellIntoDoc(document, false));
      var nextBody = modal.querySelector('.tm-lab-body');
      if (nextBody && savedScroll > 0) nextBody.scrollTop = savedScroll;
    }

    function openLab(initialTab) {
      if (initialTab && (initialTab === 'rulebook' || initialTab === 'miner' || initialTab === 'distill')) {
        labState.activeTab = initialTab;
      }
      labState.isOpen = true;
      renderLabModal();
      if (labState.activeTab === 'miner' && !labState.minerFolders.length) {
        loadFoldersAndChatsFromIDB(function (data) {
          labState.minerFolders = data.folders;
          if (labState.isOpen) renderLabModal();
        });
      }
    }

    function closeLab() {
      labState.isOpen = false;
      var modal = document.getElementById(MODAL_ID);
      if (modal) modal.remove();
    }

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && labState.isOpen) closeLab();
    });

    if (typeof engine.onSync === 'function') {
      engine.onSync(function () {
        if (labState.isOpen) renderLabModal();
        if (labPopoutWin && !labPopoutWin.closed) renderLabIntoWindow();
        if (docInspectorWin && !docInspectorWin.closed) renderInteractiveDocInspector();
      });
    }

    window.TMTrainingLab = {
      open: openLab,
      close: closeLab,
      refresh: renderLabModal
    };
  }

  if (window.TMStyleEngine) {
    initTrainingLab(window.TMStyleEngine);
  } else {
    var pollCount = 0;
    var pollTimer = setInterval(function () {
      if (window.TMStyleEngine) {
        clearInterval(pollTimer);
        initTrainingLab(window.TMStyleEngine);
      } else if (++pollCount > 80) {
        clearInterval(pollTimer);
      }
    }, 100);
  }
})();
