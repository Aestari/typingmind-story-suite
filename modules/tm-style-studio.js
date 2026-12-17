(function () {
  'use strict';

  if (window.location.search.indexOf('tm_safe=1') !== -1 || localStorage.getItem('tm_ext_disable') === '1') {
    return;
  }

  function initStudioAndMiner(engine) {
    if (!engine || engine._studioMinerAttached) return;
    engine._studioMinerAttached = true;

    var KEYS = engine.KEYS;
    var state = engine.state;
    var el = engine.el;

    var ruleListView = 'custom_watchlist';
    var sysDontsSearch = '';
    var sysDontsSourceFilter = 'all';
    var lastRescanBanner = '';
    var expandedRuleExamples = {};
    var examplesSubMode = 'violations'; // 'violations' | 'allowed'
    var examplesFilterKey = '__ALL__';
    var examplesSearch = '';
    var selectedExamplesForPrompt = {};
    var selectedRuleKeysForPrompt = {};
    var selectedMinedPromptKeys = {};
    var expandedMinedThreads = {};
    var ruleFilterOrigin = 'all';
    var ruleFilterCategory = '__ALL__';
    var ruleSortBy = 'strikes';
    var activeCalibrationRuleId = '';

    var inspectorWin = null;
    var mineMetaCache = { data: null, expiresAt: 0 };

    /* --- Guidelines Library & Agent Matching --- */
    function upsertGuidelineIntoLibrary(name, content, associatedAgentName) {
      var cleanName = (name || 'Uploaded Guidelines.txt').trim();
      var cleanContent = String(content || '');
      if (!cleanContent.trim()) return null;

      var existing = state.savedGuidelinesLibrary.find(function (g) {
        return g.name.toLowerCase() === cleanName.toLowerCase();
      });

      if (existing) {
        existing.content = cleanContent;
        if (associatedAgentName) existing.agentName = associatedAgentName;
        existing.updatedAt = Date.now();
        state.activeGuidelineId = existing.id;
      } else {
        var newEntry = {
          id: 'guide-' + Date.now(),
          name: cleanName,
          agentName: associatedAgentName || state.detectedAgentLabel || '',
          content: cleanContent,
          updatedAt: Date.now()
        };
        state.savedGuidelinesLibrary.unshift(newEntry);
        state.activeGuidelineId = newEntry.id;
      }

      state.savedGuidelinesText = cleanContent;
      state.detectedGuidelineDocName = cleanName;
      if (associatedAgentName || state.detectedAgentLabel) {
        state.agentToGuidelineMap[(associatedAgentName || state.detectedAgentLabel).toLowerCase()] = state.activeGuidelineId;
      }
      engine.saveJSON(KEYS.activeGuideId, state.activeGuidelineId);
      engine.saveJSON(KEYS.agentGuideMap, state.agentToGuidelineMap);
      return state.activeGuidelineId;
    }

    function tryMatchGuidelineByAgentName(agentName, attachedDocHint) {
      if (!state.savedGuidelinesLibrary.length) return false;
      var normAgent = (agentName || '').toLowerCase().trim();
      var normHint = (attachedDocHint || '').toLowerCase().trim();

      if (normAgent && state.agentToGuidelineMap[normAgent]) {
        var mapped = state.savedGuidelinesLibrary.find(function (g) { return g.id === state.agentToGuidelineMap[normAgent]; });
        if (mapped && mapped.content) {
          state.activeGuidelineId = mapped.id;
          state.savedGuidelinesText = mapped.content;
          state.detectedGuidelineDocName = mapped.name;
          engine.saveJSON(KEYS.activeGuideId, state.activeGuidelineId);
          return true;
        }
      }

      var agentTokens = engine.tokenize(normAgent);
      var candidate = state.savedGuidelinesLibrary.find(function (g) {
        var gName = (g.name || '').toLowerCase();
        var gAgent = (g.agentName || '').toLowerCase();
        if (normHint && (gName.indexOf(normHint) !== -1 || normHint.indexOf(gName.replace(/\.[^.]+$/, '')) !== -1)) return true;
        if (normAgent && gAgent && (gAgent.indexOf(normAgent) !== -1 || normAgent.indexOf(gAgent) !== -1)) return true;
        return agentTokens.some(function (tk) { return tk.length >= 5 && gName.indexOf(tk) !== -1; });
      });

      if (candidate && candidate.content) {
        state.activeGuidelineId = candidate.id;
        state.savedGuidelinesText = candidate.content;
        state.detectedGuidelineDocName = candidate.name;
        engine.saveJSON(KEYS.activeGuideId, state.activeGuidelineId);
        return true;
      }
      return false;
    }

    /* --- Negative-Only Extractor for System Instructions & Guidelines --- */
    function extractQuotedPhrasesFromLine(lineText, requireNegativeCue) {
      var phrases = [];
      var negOnlyHalf = lineText.split(/\b(?:—\s*use|instead\s+use|prefer\s+|replace\s+with)\b/i)[0] || lineText;
      var targetText = negOnlyHalf;

      if (requireNegativeCue) {
        var negSegmentRx = /\b(?:never|avoid|do not|don't|forbid|forbidden|ban|banned|prohibited|must not|shall not|instead of|rather than|eliminate|cut|—\s*not|\bnot\b)\b([^.;\n]+)/gi;
        var segMatch;
        var segs = [];
        while ((segMatch = negSegmentRx.exec(negOnlyHalf)) !== null) segs.push(segMatch[1] || '');
        targetText = segs.join(' ; ');
      }
      var qRx = /"([^"]{3,50})"/g;
      var qm;
      while ((qm = qRx.exec(targetText)) !== null) {
        var term = qm[1].replace(/[,.;:]+$/, '').trim();
        if (term.length >= 3 && !/\b[XYZ]\b/.test(term)) phrases.push(term);
      }
      return phrases;
    }

    function extractDontsFromSingleSource(sourceText, docSourceType) {
      if (!sourceText || !sourceText.trim()) return [];
      var isGuideline = docSourceType === 'guideline';
      var defaultHeading = isGuideline ? 'Guideline Don\'t' : 'System Don\'t';
      var lines = sourceText.split(/\r?\n+/);
      var extracted = [];
      var seen = {};
      var currentHeading = defaultHeading;
      var inProhibitionBlock = false;
      var blockHeaderGuidance = '';

      var strictDontRx = /\b(?:never|avoid|do not|don't|forbid|forbidden|ban|banned|prohibited|must not|shall not|stop|eliminate|cut|scan and eliminate|no\s+(?:staccato|fragments|clich[eé]s|slop|meta|narrator|editorial|padding|lists|summary|em-dash|single-word))\b/i;

      lines.forEach(function (rawLine, idx) {
        var trimmed = rawLine.trim();
        if (!trimmed) return;

        if (/^#{1,4}\s+/.test(trimmed)) {
          var hText = trimmed.replace(/^#{1,4}\s+/, '').trim();
          currentHeading = hText.slice(0, 44);
          inProhibitionBlock = strictDontRx.test(hText);
          blockHeaderGuidance = inProhibitionBlock ? hText : '';
          return;
        }

        var isBullet = /^[-*•\d.)]+\s+/.test(trimmed);
        var clean = trimmed.replace(/^[-*•\d.)\s]+/, '').replace(/\*\*/g, '').trim();

        if (/:$/.test(clean)) {
          currentHeading = clean.replace(/:$/, '').slice(0, 46);
          inProhibitionBlock = strictDontRx.test(clean);
          blockHeaderGuidance = inProhibitionBlock ? clean.replace(/:$/, '') : '';
          return;
        }

        if (!isBullet && !strictDontRx.test(clean)) {
          inProhibitionBlock = false;
          blockHeaderGuidance = '';
          return;
        }

        if (clean.length < 10 || clean.length > 420) return;
        if (!strictDontRx.test(clean) && !inProhibitionBlock) return;

        var normKey = clean.toLowerCase().slice(0, 80);
        if (seen[normKey]) return;
        seen[normKey] = true;

        var conceptGroup = /single-word negation|not\s+x\.\s*y\.|negation formula|staccato/i.test(clean + ' ' + currentHeading)
          ? 'negation_cadence'
          : '';

        var repeatLimitMatch = clean.match(/\bnot\s+"([^"]{2,30})"\s+(?:three|3)\s+times/i);
        var triggerRx = null;
        var minPerParagraph = 1;
        var extractedTermsList = [];

        if (repeatLimitMatch) {
          var repWord = repeatLimitMatch[1].replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          extractedTermsList.push(repeatLimitMatch[1]);
          try { triggerRx = new RegExp('\\b' + repWord + '\\b', 'gi'); minPerParagraph = 3; } catch (e) {}
        } else if (/single-word negation|never\s+"not x\.\s*y\."/i.test(clean)) {
          triggerRx = /\bNot\s+[a-z]{2,16}[.!?]\s+[A-Z][a-z]{2,16}[.!?]/g;
        } else {
          var quotes = extractQuotedPhrasesFromLine(clean, !inProhibitionBlock);
          if (quotes.length > 0) {
            extractedTermsList = quotes.slice();
            var escapedTerms = quotes.map(function (t) { return t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); });
            try { triggerRx = new RegExp('\\b(?:' + escapedTerms.join('|') + ')\\b', 'gi'); } catch (e2) {}
          }
        }

        var fullGuidance = inProhibitionBlock && blockHeaderGuidance && !strictDontRx.test(clean)
          ? ('[' + blockHeaderGuidance + '] Avoid: ' + clean)
          : clean;

        extracted.push({
          id: (isGuideline ? 'guidedont-' : 'sysdont-') + idx + '-' + Math.abs(normKey.split('').reduce(function (a, c) { return ((a << 5) - a) + c.charCodeAt(0); }, 0)),
          name: clean.slice(0, 56) + (clean.length > 56 ? '…' : ''),
          category: currentHeading,
          conceptGroup: conceptGroup,
          origin: 'system',
          docSource: isGuideline ? 'guideline' : 'system',
          docSourceLabel: isGuideline ? 'Guidelines Doc' : 'System Instruction',
          extractedTerms: extractedTermsList,
          enabled: true,
          createdAt: Date.now() - idx,
          regex: triggerRx,
          minPerParagraph: minPerParagraph,
          guidance: fullGuidance
        });
      });

      return extracted;
    }

    function rebuildAllExtractedDonts() {
      var sysList = extractDontsFromSingleSource(state.savedSystemText, 'system');
      var guideList = extractDontsFromSingleSource(state.savedGuidelinesText, 'guideline');
      var seen = {};
      var merged = [];
      sysList.concat(guideList).forEach(function (r) {
        var sig = r.guidance.toLowerCase().slice(0, 75);
        if (seen[sig]) return;
        seen[sig] = true;
        merged.push(r);
      });
      return merged;
    }

    function rescanGuidelinesAndPopulateWatchlist() {
      state.sysExtractedRules = rebuildAllExtractedDonts();
      var sysCount = state.sysExtractedRules.filter(function (r) { return r.docSource !== 'guideline'; }).length;
      var guideCount = state.sysExtractedRules.filter(function (r) { return r.docSource === 'guideline'; }).length;

      var offences = engine.getCachedThreadScan(true);
      var addedWatchCount = 0;

      offences.forEach(function (off) {
        if (off.origin !== 'system' && off.origin !== 'guideline') return;
        var sample = off.snippet || '';
        if (!sample || sample.length < 3) return;
        var existing = engine.findWatchlistMatch(sample);
        if (existing) {
          existing.entry.strikes = Math.max(existing.entry.strikes || 1, off.count);
          existing.entry.lastSeen = Date.now();
        } else {
          state.watchlist.unshift({
            id: 'wl-sys-' + Date.now() + '-' + addedWatchCount,
            phrase: sample.slice(0, 240),
            rules: [off.category || 'System / Guideline Breach'],
            conceptGroup: off.conceptGroup || '',
            note: '[' + off.originLabel + '] ' + off.guidance,
            strikes: off.count || 1,
            tokens: engine.tokenize(sample),
            pattern: engine.detectStructuralPattern(sample),
            lastSeen: Date.now()
          });
          addedWatchCount++;
        }
      });

      state.sysExtractedRules.forEach(function (rule) {
        (rule.extractedTerms || []).forEach(function (term) {
          if (!term || term.length < 4) return;
          var existingTerm = state.watchlist.some(function (w) {
            return (w.phrase || '').toLowerCase() === term.toLowerCase();
          });
          if (!existingTerm) {
            state.watchlist.unshift({
              id: 'wl-term-' + Date.now() + '-' + addedWatchCount,
              phrase: term,
              rules: [rule.category || 'System / Guideline Breach'],
              conceptGroup: rule.conceptGroup || '',
              note: '[' + (rule.docSourceLabel || 'System / Guideline') + '] ' + rule.guidance,
              strikes: 1,
              tokens: engine.tokenize(term),
              pattern: engine.detectStructuralPattern(term),
              lastSeen: Date.now()
            });
            addedWatchCount++;
          }
        });
      });

      lastRescanBanner = '✓ Extracted ' + sysCount + ' System Don\'ts + ' + guideCount + ' Guideline Don\'ts • Added ' + addedWatchCount + ' new Watchlist triggers';
      engine.invalidateScanCache();
      engine.saveAllState();
      engine.renderAllTargets(true);
      engine.updateToolbarBadge();
      return { extractedCount: state.sysExtractedRules.length, addedWatchCount: addedWatchCount };
    }

    function buildCustomAndWatchlistEntries() {
      var list = [];

      state.watchlist.forEach(function (item, idx) {
        var cats = (item.rules && item.rules.length) ? item.rules : [item.rule || 'Watchlist Rule'];
        var strikes = item.strikes || 1;
        list.push({
          uid: 'wl:' + item.id,
          origin: 'watchlist',
          originLabel: strikes > 1 ? 'Watchlist • Repeat' : 'Watchlist',
          colorClass: 'origin-watchlist',
          title: cats.join(' + '),
          category: cats[0],
          allCategories: cats,
          snippet: item.phrase || '',
          guidance: item.note || ('Avoid phrasing/cadence matching: "' + (item.phrase || '') + '"'),
          strikes: strikes,
          isRepeat: strikes > 1,
          enabled: true,
          timestamp: item.lastSeen || (Date.now() - idx),
          watchlistIndex: idx,
          exampleKey: cats[0],
          ruleRef: null
        });
      });

      engine.BUILTIN_RULES.concat(state.customRules).forEach(function (rule, idx) {
        var origin = rule.origin || (String(rule.id || '').indexOf('rule-') === 0 ? 'builtin' : 'custom');
        var originLabel = origin === 'builtin' ? (rule.craftTag || rule.category || 'Craft Detector') : 'Custom / Emphasis';
        var colorClass = origin === 'builtin' ? 'origin-builtin' : 'origin-custom';
        var rx = engine.getCompiledRegex(rule);

        list.push({
          uid: 'rule:' + rule.id,
          origin: origin,
          originLabel: originLabel,
          colorClass: colorClass,
          title: rule.name || rule.category || 'Rule',
          category: rule.category || rule.name || 'Custom Rule',
          allCategories: [rule.category || rule.name || 'Custom Rule'],
          snippet: rx ? ('/' + rx.source + '/') : '',
          guidance: rule.guidance || '',
          strikes: 0,
          isRepeat: false,
          enabled: engine.isRuleEnabled(rule),
          timestamp: rule.createdAt || (100000 - idx),
          ruleId: rule.id,
          exampleKey: rule.id,
          ruleRef: rule
        });
      });

      return list;
    }

    /* --- AI Rule Calibration Prompt & JSON Apply Helper --- */
    function buildRuleCalibrationPrompt(ruleObj) {
      if (!ruleObj) return '';
      var rx = engine.getCompiledRegex(ruleObj);
      var violations = engine.getExamplesForRule(ruleObj.id).concat(engine.getExamplesForRule(ruleObj.category));
      var allowed = engine.getAllowedForRule(ruleObj.id).concat(engine.getAllowedForRule(ruleObj.category));

      var vLines = violations.length
        ? violations.slice(0, 8).map(function (v, i) { return '  ' + (i + 1) + '. "' + v.text + '"'; }).join('\n')
        : '  (None recorded yet)';
      var aLines = allowed.length
        ? allowed.slice(0, 8).map(function (a, i) { return '  ' + (i + 1) + '. "' + (a.context || a.text) + '"'; }).join('\n')
        : '  (None recorded yet)';

      return [
        'Rule Calibration Request — Refine my narrative style linter rule so it catches true stylistic offences while ignoring valid narrative/dialogue uses:',
        '- Rule Name: ' + (ruleObj.name || ruleObj.category),
        '- Current Guidance: ' + (ruleObj.guidance || ''),
        '- Current JS Regex: ' + (rx ? ('/' + rx.source + '/' + rx.flags) : '(none — phrase/example driven)'),
        '',
        'True Violation Examples (SHOULD flag):',
        vLines,
        '',
        'Approved Non-Examples (MUST NOT flag):',
        aLines,
        '',
        'Please analyze the contrast between the violations and non-examples, and return a JSON block in this exact format so I can paste it back into the linter:',
        '```json',
        '{',
        '  "regexSource": "refined_js_regex_pattern_without_slashes",',
        '  "regexFlags": "gi",',
        '  "guidance": "Refined, nuanced fix instruction"',
        '}',
        '```'
      ].join('\n');
    }

    function applyCalibrationJsonToRule(ruleObj, rawText) {
      if (!ruleObj || !rawText) throw new Error('Missing rule or JSON input');
      var cleaned = rawText.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
      var parsed = JSON.parse(cleaned);
      if (!parsed || typeof parsed !== 'object') throw new Error('Invalid JSON object');

      if (typeof parsed.regexSource === 'string') {
        var src = parsed.regexSource.trim();
        var flg = (typeof parsed.regexFlags === 'string' && parsed.regexFlags.trim()) ? parsed.regexFlags.trim() : 'gi';
        if (src) {
          var compiled = new RegExp(src, flg);
          ruleObj.regex = compiled;
          ruleObj.regexSource = src;
          ruleObj.regexFlags = flg;
          ruleObj._compiledRx = null;
        } else {
          ruleObj.regex = null;
          ruleObj.regexSource = '';
          ruleObj._compiledRx = null;
        }
      }
      if (typeof parsed.guidance === 'string' && parsed.guidance.trim()) {
        ruleObj.guidance = parsed.guidance.trim();
      }

      engine.invalidateScanCache();
      engine.saveAllState();
      engine.renderAllTargets(true);
    }

    /* --- Export / Import JSON Helper --- */
    function exportRulesBundle() {
      var bundle = {
        exportedAt: new Date().toISOString(),
        version: 'v21.1',
        watchlist: state.watchlist,
        customRules: engine.serializeRules(state.customRules),
        sysExtractedRules: engine.serializeRules(state.sysExtractedRules),
        ruleExamples: state.ruleExamplesMap,
        ruleAllowed: state.ruleAllowedMap,
        overridesByOffenceType: state.overridesByOffenceType,
        occurrenceFixAssignments: state.occurrenceFixAssignments,
        minedRationales: state.minedRationalesMap,
        ruleStates: state.ruleStates,
        templates: state.savedTemplates,
        folderAliases: state.folderAliases,
        systemInstructions: state.savedSystemText,
        guidelinesDocument: state.savedGuidelinesText,
        guidelineDocName: state.detectedGuidelineDocName,
        guidelinesLibrary: state.savedGuidelinesLibrary
      };
      var blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
      var url = URL.createObjectURL(blob);
      var a = el(document, 'a', {
        href: url,
        download: 'typingmind-style-rules-' + new Date().toISOString().slice(0, 10) + '.json'
      });
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    }

    function importRulesBundleFromText(rawJson) {
      var data = JSON.parse(rawJson);
      if (!data || typeof data !== 'object') throw new Error('Invalid JSON structure');

      if (Array.isArray(data.watchlist)) {
        var existingPhrases = {};
        state.watchlist.forEach(function (w) { existingPhrases[(w.phrase || '').toLowerCase()] = true; });
        data.watchlist.forEach(function (w) {
          if (w && w.phrase && !existingPhrases[w.phrase.toLowerCase()]) state.watchlist.push(w);
        });
      }
      if (Array.isArray(data.customRules)) {
        var existingIds = {};
        state.customRules.forEach(function (r) { existingIds[r.id] = true; });
        engine.hydrateRules(data.customRules).forEach(function (r) {
          if (r && !existingIds[r.id]) state.customRules.push(r);
        });
      }
      if (Array.isArray(data.sysExtractedRules)) state.sysExtractedRules = engine.hydrateRules(data.sysExtractedRules);
      if (data.overridesByOffenceType && typeof data.overridesByOffenceType === 'object') state.overridesByOffenceType = data.overridesByOffenceType;
      if (data.occurrenceFixAssignments && typeof data.occurrenceFixAssignments === 'object') state.occurrenceFixAssignments = data.occurrenceFixAssignments;
      if (Array.isArray(data.guidelinesLibrary)) {
        data.guidelinesLibrary.forEach(function (g) {
          if (g && g.content) upsertGuidelineIntoLibrary(g.name, g.content, g.agentName);
        });
      }
      if (data.ruleExamples && typeof data.ruleExamples === 'object') {
        Object.keys(data.ruleExamples).forEach(function (k) {
          if (!Array.isArray(state.ruleExamplesMap[k])) state.ruleExamplesMap[k] = [];
          (data.ruleExamples[k] || []).forEach(function (ex) { if (ex && ex.text) state.ruleExamplesMap[k].push(ex); });
        });
      }
      if (data.ruleAllowed && typeof data.ruleAllowed === 'object') {
        Object.keys(data.ruleAllowed).forEach(function (k) {
          if (!Array.isArray(state.ruleAllowedMap[k])) state.ruleAllowedMap[k] = [];
          (data.ruleAllowed[k] || []).forEach(function (al) { if (al && al.text) state.ruleAllowedMap[k].push(al); });
        });
      }
      if (data.minedRationales && typeof data.minedRationales === 'object') {
        Object.keys(data.minedRationales).forEach(function (k) { state.minedRationalesMap[k] = data.minedRationales[k]; });
      }
      if (Array.isArray(data.templates)) {
        data.templates.forEach(function (t) { if (t && t.name) state.savedTemplates.push(t); });
      }
      if (data.folderAliases && typeof data.folderAliases === 'object') {
        Object.keys(data.folderAliases).forEach(function (k) { state.folderAliases[k] = data.folderAliases[k]; });
      }
      if (data.ruleStates && typeof data.ruleStates === 'object') {
        Object.keys(data.ruleStates).forEach(function (k) { state.ruleStates[k] = data.ruleStates[k]; });
      }
      if (typeof data.systemInstructions === 'string' && data.systemInstructions.trim()) state.savedSystemText = data.systemInstructions;
      if (typeof data.guidelinesDocument === 'string' && data.guidelinesDocument.trim()) {
        state.savedGuidelinesText = data.guidelinesDocument;
        upsertGuidelineIntoLibrary(data.guidelineDocName || 'Imported Guidelines.txt', data.guidelinesDocument, '');
      }

      state.idbLoadedReady = true;
      engine.invalidateScanCache();
      engine.saveAllState();
      engine.renderAllTargets(true);
      engine.updateToolbarBadge();
    }

    /* --- Detached System & Guidelines Full-Doc Inspector --- */
    function openSysGuidelinesInspectorWindow(initialDocTab) {
      inspectorWin = window.open('', 'TMSysGuidelinesInspector', 'width=1060,height=860,menubar=no,toolbar=no,location=no,status=no,resizable=yes,scrollbars=yes');
      if (!inspectorWin) {
        alert('Pop-up blocked by browser. Allow pop-ups for TypingMind to open the System & Guidelines Inspector.');
        return;
      }

      var doc = inspectorWin.document;
      doc.open();
      doc.write('<!DOCTYPE html><html><head><meta charset="utf-8"><title>System Instructions & Guidelines Inspector</title><style>body{margin:0;background:#18181b;color:#e4e4e7;font-family:system-ui,-apple-system,sans-serif;}</style></head><body><div id="tm-sl-inspector-root"></div></body></html>');
      doc.close();

      doc.head.appendChild(el(doc, 'style', { text: engine.sharedCSS }));
      inspectorWin._inspectorDocTab = initialDocTab || (state.savedGuidelinesText ? 'guideline' : 'system');
      inspectorWin._inspectorEditMode = false;
      renderInspectorWindow();
    }

    function renderInspectorWindow() {
      if (!inspectorWin || inspectorWin.closed) return;
      var doc = inspectorWin.document;
      var root = doc.getElementById('tm-sl-inspector-root');
      if (!root) return;

      var activeDocTab = inspectorWin._inspectorDocTab || 'system';
      var isEditing = !!inspectorWin._inspectorEditMode;
      root.innerHTML = '';

      var head = el(doc, 'div', { class: 'tm-sl-dw-head' }, [
        el(doc, 'span', { text: '🔍 System Instructions & Guidelines Inspector' + (state.detectedAgentLabel ? ' — ' + state.detectedAgentLabel : '') }),
        el(doc, 'div', { class: 'tm-sl-dw-controls' }, [
          el(doc, 'button', {
            type: 'button',
            class: 'tm-sl-mode-btn' + (isEditing ? ' active' : ''),
            text: isEditing ? '👁️ Highlighted View' : '✏️ Edit Full Document',
            onclick: function () { inspectorWin._inspectorEditMode = !isEditing; renderInspectorWindow(); }
          }),
          el(doc, 'button', {
            type: 'button',
            class: 'tm-sl-mode-btn',
            style: { color: '#c4b5fd' },
            text: '⚡ Re-Extract & Sync Rules',
            onclick: function () { rescanGuidelinesAndPopulateWatchlist(); renderInspectorWindow(); }
          })
        ])
      ]);

      var tabBar = el(doc, 'div', { class: 'tm-sl-tabs' }, [
        el(doc, 'button', {
          type: 'button',
          class: 'tm-sl-tab' + (activeDocTab === 'system' ? ' active' : ''),
          text: '📜 System Instructions (' + (state.savedSystemText ? state.savedSystemText.length.toLocaleString() : 0) + ' chars)',
          onclick: function () { inspectorWin._inspectorDocTab = 'system'; renderInspectorWindow(); }
        }),
        el(doc, 'button', {
          type: 'button',
          class: 'tm-sl-tab' + (activeDocTab === 'guideline' ? ' active' : ''),
          text: '📄 Guidelines Document' + (state.detectedGuidelineDocName ? ' (' + state.detectedGuidelineDocName + ')' : '') + ' (' + (state.savedGuidelinesText ? state.savedGuidelinesText.length.toLocaleString() : 0) + ' chars)',
          onclick: function () { inspectorWin._inspectorDocTab = 'guideline'; renderInspectorWindow(); }
        })
      ]);

      var selStatus = el(doc, 'span', { style: { color: '#94a3b8' }, text: 'Highlight any text below to add/expand as a rule or Watchlist trigger:' });

      function getInspectorSelection() {
        var sel = inspectorWin.getSelection ? inspectorWin.getSelection() : null;
        return sel ? sel.toString().trim() : '';
      }

      var actionBar = el(doc, 'div', { class: 'tm-sl-subbar' }, [
        selStatus,
        el(doc, 'div', { style: { display: 'flex', gap: '5px', flexWrap: 'wrap' } }, [
          el(doc, 'button', {
            type: 'button',
            class: 'tm-sl-mode-btn',
            text: '↔ Expand to Full Line',
            onclick: function () {
              var sel = inspectorWin.getSelection ? inspectorWin.getSelection() : null;
              if (!sel || sel.rangeCount === 0) return;
              var node = sel.anchorNode;
              var elNode = node && (node.nodeType === 1 ? node : node.parentElement);
              var lineEl = elNode && elNode.closest ? elNode.closest('.tm-sl-doc-line') : null;
              if (lineEl) {
                var r = doc.createRange();
                r.selectNodeContents(lineEl);
                sel.removeAllRanges();
                sel.addRange(r);
                selStatus.textContent = 'Selected full line (' + lineEl.textContent.trim().length + ' chars)';
              }
            }
          }),
          el(doc, 'button', {
            type: 'button',
            class: 'tm-sl-pop-btn violet',
            text: '+ Save Highlight as Rule',
            onclick: function () {
              var picked = getInspectorSelection();
              if (!picked || picked.length < 4) { alert('Highlight text in the document viewer first.'); return; }
              var isGuide = activeDocTab === 'guideline';
              var quotes = extractQuotedPhrasesFromLine(picked, false);
              var rx = null;
              if (quotes.length > 0) {
                try { rx = new RegExp('\\b(?:' + quotes.map(function (q) { return q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }).join('|') + ')\\b', 'gi'); } catch (e) {}
              }
              state.sysExtractedRules.unshift({
                id: (isGuide ? 'guidedont-' : 'sysdont-') + Date.now(),
                name: picked.slice(0, 56) + (picked.length > 56 ? '…' : ''),
                category: isGuide ? 'Guideline Rule' : 'System Rule',
                origin: 'system',
                docSource: isGuide ? 'guideline' : 'system',
                docSourceLabel: isGuide ? 'Guidelines Doc' : 'System Instruction',
                extractedTerms: quotes,
                enabled: true,
                createdAt: Date.now(),
                regex: rx,
                guidance: picked
              });
              engine.invalidateScanCache();
              engine.saveAllState();
              engine.renderAllTargets(true);
              renderInspectorWindow();
            }
          }),
          el(doc, 'button', {
            type: 'button',
            class: 'tm-sl-pop-btn warn',
            text: '+ Add Highlight to Watchlist',
            onclick: function () {
              var picked = getInspectorSelection();
              if (!picked || picked.length < 3) { alert('Highlight text in the document viewer first.'); return; }
              var srcLabel = activeDocTab === 'guideline' ? 'Guidelines Doc' : 'System Instruction';
              state.watchlist.unshift({
                id: 'wl-doc-' + Date.now(),
                phrase: picked.slice(0, 240),
                rules: [srcLabel + ' Trigger'],
                note: 'Added from ' + srcLabel + ' Inspector',
                strikes: 1,
                tokens: engine.tokenize(picked),
                pattern: engine.detectStructuralPattern(picked),
                lastSeen: Date.now()
              });
              engine.invalidateScanCache();
              engine.saveAllState();
              engine.renderAllTargets(true);
              engine.updateToolbarBadge();
              renderInspectorWindow();
            }
          })
        ])
      ]);

      var leftPane = el(doc, 'div', { style: { overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '8px' } });
      var rightPane = el(doc, 'div', { style: { overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '8px' } });

      var currentDocText = activeDocTab === 'system' ? (state.savedSystemText || '') : (state.savedGuidelinesText || '');
      var docRules = state.sysExtractedRules.filter(function (r) {
        return activeDocTab === 'system' ? r.docSource !== 'guideline' : r.docSource === 'guideline';
      });

      if (isEditing) {
        var editorArea = el(doc, 'textarea', {
          class: 'tm-sl-textarea',
          style: { flex: '1', minHeight: '520px', fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace' },
          value: currentDocText
        });
        leftPane.appendChild(editorArea);
        leftPane.appendChild(el(doc, 'button', {
          type: 'button',
          class: 'tm-sl-pop-btn audit',
          text: '💾 Save Document & Assign to ' + (state.detectedAgentLabel || 'Active Set'),
          onclick: function () {
            if (activeDocTab === 'system') {
              state.savedSystemText = editorArea.value;
            } else {
              state.savedGuidelinesText = editorArea.value;
              upsertGuidelineIntoLibrary(state.detectedGuidelineDocName || 'Edited Guidelines.txt', state.savedGuidelinesText, state.detectedAgentLabel);
            }
            rescanGuidelinesAndPopulateWatchlist();
            inspectorWin._inspectorEditMode = false;
            renderInspectorWindow();
          }
        }));
      } else {
        var viewer = el(doc, 'div', { class: 'tm-sl-doc-viewer' });
        if (!currentDocText.trim()) {
          viewer.textContent = activeDocTab === 'system'
            ? 'No System Instructions loaded yet.'
            : 'No Guidelines Document loaded yet. Upload a .txt file in Rules & Watchlist or click "✏️ Edit Full Document" to paste one.';
        } else {
          currentDocText.split(/\r?\n/).forEach(function (lineStr, lineIdx) {
            var lineDiv = el(doc, 'div', { class: 'tm-sl-doc-line', text: lineStr || ' ', dataset: { lineIdx: String(lineIdx) } });
            var cleanLine = lineStr.replace(/^[-*•\d.)\s]+/, '').replace(/\*\*/g, '').trim();
            var matchedRule = cleanLine.length >= 10
              ? docRules.find(function (r) { return r.guidance.indexOf(cleanLine.slice(0, 48)) !== -1; })
              : null;
            var matchedWl = cleanLine.length >= 6
              ? state.watchlist.find(function (w) { return w.phrase && cleanLine.toLowerCase().indexOf(w.phrase.toLowerCase()) !== -1; })
              : null;

            if (matchedWl) {
              lineDiv.classList.add('matched-wl');
              lineDiv.title = 'Watchlist trigger: ' + matchedWl.phrase;
            } else if (matchedRule) {
              lineDiv.classList.add(activeDocTab === 'system' ? 'matched-sys' : 'matched-guide');
              lineDiv.title = 'Extracted Don\'t [' + matchedRule.category + ']';
            }
            viewer.appendChild(lineDiv);
          });
        }
        leftPane.appendChild(viewer);
      }

      rightPane.appendChild(el(doc, 'div', {
        html: '<strong style="font-size:12px;">Extracted Rules & Triggers (' + docRules.length + ')</strong>'
      }));

      docRules.forEach(function (r) {
        var compiled = engine.getCompiledRegex(r);
        var guideEdit = el(doc, 'textarea', {
          class: 'tm-sl-textarea',
          rows: 2,
          value: r.guidance,
          onchange: function () {
            r.guidance = guideEdit.value.trim();
            r.name = r.guidance.slice(0, 56) + (r.guidance.length > 56 ? '…' : '');
            engine.invalidateScanCache();
            engine.saveAllState();
            engine.renderAllTargets(true);
          }
        });
        var rxInput = el(doc, 'input', {
          class: 'tm-sl-input',
          placeholder: 'Trigger regex or phrase...',
          value: compiled ? compiled.source : '',
          onchange: function () {
            var val = rxInput.value.trim();
            if (!val) { r.regex = null; r.regexSource = ''; r._compiledRx = null; }
            else {
              try { r.regex = new RegExp(val, 'gi'); r.regexSource = val; r.regexFlags = 'gi'; r._compiledRx = null; }
              catch (e) { alert('Invalid regex pattern: ' + e.message); }
            }
            engine.invalidateScanCache();
            engine.saveAllState();
            engine.renderAllTargets(true);
          }
        });

        rightPane.appendChild(el(doc, 'div', {
          class: 'tm-sl-item ' + (activeDocTab === 'system' ? 'origin-system' : 'origin-guideline')
        }, [
          el(doc, 'div', { class: 'tm-sl-item-top' }, [
            el(doc, 'strong', { style: { fontSize: '11.5px' }, text: r.name }),
            el(doc, 'span', { class: activeDocTab === 'system' ? 'tm-sl-tag-system' : 'tm-sl-tag-guideline', text: r.docSourceLabel })
          ]),
          guideEdit,
          rxInput
        ]));
      });

      var splitWrap = el(doc, 'div', {
        style: { display: 'grid', gridTemplateColumns: '1.45fr 1fr', gap: '10px', padding: '10px 12px', flex: '1 1 auto', overflow: 'hidden' }
      }, [leftPane, rightPane]);

      root.appendChild(el(doc, 'div', {
        style: { display: 'flex', flexDirection: 'column', height: '100vh' }
      }, [head, tabBar, actionBar, splitWrap]));
    }

    engine.onSync(renderInspectorWindow);

    /* --- Collapsible Section Helper --- */
    function createCollapsibleSection(doc, boxKey, titleHtml, rightHeaderEl, colorClass, onToggleCallback) {
      var caret = el(doc, 'span', { style: { fontSize: '11px', color: '#94a3b8' }, text: state.collapsedBoxes[boxKey] ? '▸' : '▾' });
      var bodyWrap = el(doc, 'div', {
        style: { display: state.collapsedBoxes[boxKey] ? 'none' : 'flex', flexDirection: 'column', gap: '6px' }
      });

      var leftTitle = el(doc, 'div', {
        style: { display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer' },
        onclick: function () {
          state.collapsedBoxes[boxKey] = !state.collapsedBoxes[boxKey];
          caret.textContent = state.collapsedBoxes[boxKey] ? '▸' : '▾';
          bodyWrap.style.display = state.collapsedBoxes[boxKey] ? 'none' : 'flex';
          engine.saveJSON(KEYS.collapsedBoxes, state.collapsedBoxes);
          if (onToggleCallback) onToggleCallback();
        }
      }, [caret, el(doc, 'span', { html: titleHtml })]);

      var rightWrap = el(doc, 'div', { style: { display: 'flex', alignItems: 'center', gap: '4px' } }, rightHeaderEl ? [rightHeaderEl] : []);
      var card = el(doc, 'div', { class: 'tm-sl-item' + (colorClass ? ' ' + colorClass : '') }, [
        el(doc, 'div', { class: 'tm-sl-item-top' }, [leftTitle, rightWrap]),
        bodyWrap
      ]);

      return { card: card, body: bodyWrap };
    }

    /* =====================================================================
       TAB 2: RULES & WATCHLIST + AI RULE CALIBRATION
       ===================================================================== */
    function renderRulesTab(doc, subbar, body, foot, isWindow) {
      var tplSection = createCollapsibleSection(doc, 'templates', '<strong style="font-size:12px;">0. Rule & Watchlist Templates (' + state.savedTemplates.length + ')</strong>', null, 'origin-custom');

      var tplSelect = el(doc, 'select', { class: 'tm-sl-select', style: { flex: '1' } }, [
        el(doc, 'option', { value: '', text: state.savedTemplates.length ? 'Select a saved template...' : 'No saved templates yet' })
      ].concat(state.savedTemplates.map(function (t, ti) {
        return el(doc, 'option', {
          value: String(ti),
          text: t.name + ' (' + (t.watchlist ? t.watchlist.length : 0) + ' WL, ' + (t.customRules ? t.customRules.length : 0) + ' rules)'
        });
      })));

      var tplNameInput = el(doc, 'input', { class: 'tm-sl-input', style: { flex: '1' }, placeholder: 'Template name (e.g., AuthorialMix v4 Strict)...' });

      tplSection.body.appendChild(el(doc, 'div', { class: 'tm-sl-pop-row' }, [
        tplSelect,
        el(doc, 'button', {
          type: 'button',
          class: 'tm-sl-pop-btn audit',
          text: 'Load',
          onclick: function () {
            if (tplSelect.value === '') return;
            var tpl = state.savedTemplates[Number(tplSelect.value)];
            if (!tpl) return;
            state.watchlist = JSON.parse(JSON.stringify(tpl.watchlist || []));
            state.customRules = engine.hydrateRules(JSON.parse(JSON.stringify(tpl.customRules || [])));
            state.sysExtractedRules = engine.hydrateRules(JSON.parse(JSON.stringify(tpl.sysExtractedRules || [])));
            state.ruleExamplesMap = JSON.parse(JSON.stringify(tpl.ruleExamples || {}));
            state.ruleAllowedMap = JSON.parse(JSON.stringify(tpl.ruleAllowed || {}));
            state.ruleStates = JSON.parse(JSON.stringify(tpl.ruleStates || {}));
            if (typeof tpl.systemInstructions === 'string') state.savedSystemText = tpl.systemInstructions;
            if (typeof tpl.guidelinesDocument === 'string') state.savedGuidelinesText = tpl.guidelinesDocument;
            engine.invalidateScanCache();
            engine.saveAllState();
            engine.renderAllTargets(true);
            engine.updateToolbarBadge();
          }
        }),
        el(doc, 'button', {
          type: 'button',
          class: 'tm-sl-pop-btn warn',
          text: 'Delete',
          onclick: function () {
            if (tplSelect.value === '') return;
            state.savedTemplates.splice(Number(tplSelect.value), 1);
            engine.saveAllState();
            engine.renderAllTargets();
          }
        })
      ]));

      tplSection.body.appendChild(el(doc, 'div', { class: 'tm-sl-pop-row' }, [
        tplNameInput,
        el(doc, 'button', {
          type: 'button',
          class: 'tm-sl-pop-btn',
          text: '+ Save Template',
          onclick: function () {
            var nm = tplNameInput.value.trim();
            if (!nm) return;
            state.savedTemplates.unshift({
              name: nm,
              watchlist: JSON.parse(JSON.stringify(state.watchlist)),
              customRules: engine.serializeRules(state.customRules),
              sysExtractedRules: engine.serializeRules(state.sysExtractedRules),
              ruleExamples: JSON.parse(JSON.stringify(state.ruleExamplesMap)),
              ruleAllowed: JSON.parse(JSON.stringify(state.ruleAllowedMap)),
              ruleStates: JSON.parse(JSON.stringify(state.ruleStates)),
              systemInstructions: state.savedSystemText,
              guidelinesDocument: state.savedGuidelinesText
            });
            engine.saveAllState();
            engine.renderAllTargets();
          }
        })
      ]));
      body.appendChild(tplSection.card);

      /* 1. System Instructions & Saved Guidelines Library */
      var sysTextarea = el(doc, 'textarea', {
        class: 'tm-sl-textarea',
        rows: 2,
        placeholder: 'Assigned Agent System Instructions...',
        value: state.savedSystemText || ''
      });

      var guideFileInput = el(doc, 'input', {
        type: 'file',
        accept: '.txt,.md,text/plain',
        style: { display: 'none' },
        onchange: function () {
          var f = guideFileInput.files && guideFileInput.files[0];
          if (!f) return;
          var reader = new FileReader();
          reader.onload = function () {
            upsertGuidelineIntoLibrary(f.name, String(reader.result || ''), state.detectedAgentLabel);
            rescanGuidelinesAndPopulateWatchlist();
          };
          reader.readAsText(f);
        }
      });

      var sysBtnsWrap = el(doc, 'div', { style: { display: 'flex', gap: '4px', flexWrap: 'wrap' } }, [
        el(doc, 'button', {
          type: 'button',
          class: 'tm-sl-mode-btn',
          style: { color: '#7dd3fc' },
          title: 'Open full System Instructions & Guidelines in a separate window',
          text: '🔍 Full Docs',
          onclick: function (e) {
            e.stopPropagation();
            state.savedSystemText = sysTextarea.value;
            openSysGuidelinesInspectorWindow(state.savedGuidelinesText ? 'guideline' : 'system');
          }
        }),
        el(doc, 'button', {
          type: 'button',
          class: 'tm-sl-mode-btn',
          text: '↻ Detect Agent',
          onclick: function (e) {
            e.stopPropagation();
            engine.inspectTypingMindStore(function (info) {
              if (info.agentName) state.detectedAgentLabel = info.agentName;
              if (info.knowledgeDocName) state.detectedGuidelineDocName = info.knowledgeDocName;
              if (info.systemInstruction) {
                state.savedSystemText = info.systemInstruction;
                sysTextarea.value = state.savedSystemText;
              }
              if (info.knowledgeText) {
                upsertGuidelineIntoLibrary(info.knowledgeDocName || (info.agentName + ' Guidelines.txt'), info.knowledgeText, info.agentName);
              } else if (info.agentName) {
                tryMatchGuidelineByAgentName(info.agentName, info.knowledgeDocName);
              }
              rescanGuidelinesAndPopulateWatchlist();
            }, true);
          }
        }),
        el(doc, 'button', {
          type: 'button',
          class: 'tm-sl-mode-btn',
          text: '📂 .txt',
          onclick: function (e) { e.stopPropagation(); guideFileInput.click(); }
        })
      ]);

      var sysGuideSection = createCollapsibleSection(
        doc,
        'sysguide',
        '<strong style="font-size:12px;">1. System & Guidelines' + (state.detectedAgentLabel ? ' (' + state.detectedAgentLabel + ')' : '') + '</strong>',
        sysBtnsWrap,
        'origin-system'
      );

      sysGuideSection.body.appendChild(el(doc, 'div', { class: 'tm-sl-status-pill-row' }, [
        el(doc, 'span', {
          class: 'tm-sl-badge-violet',
          text: state.savedSystemText ? '✓ Sys: ' + state.savedSystemText.length.toLocaleString() + ' chars' : 'Sys: Empty'
        }),
        el(doc, 'span', {
          class: 'tm-sl-badge-ok',
          text: state.savedGuidelinesText
            ? '✓ Guide' + (state.detectedGuidelineDocName ? ' (' + state.detectedGuidelineDocName + ')' : '') + ': ' + state.savedGuidelinesText.length.toLocaleString() + ' chars'
            : (state.detectedGuidelineDocName ? '📎 ' + state.detectedGuidelineDocName + ' (upload .txt once)' : 'Guide: None')
        })
      ]));

      if (lastRescanBanner) {
        sysGuideSection.body.appendChild(el(doc, 'div', { class: 'tm-sl-toast-banner', text: lastRescanBanner }));
      }

      var guideLibSelect = el(doc, 'select', {
        class: 'tm-sl-select',
        style: { flex: '1' },
        onchange: function () {
          var chosenId = guideLibSelect.value;
          if (!chosenId) {
            state.activeGuidelineId = '';
            state.savedGuidelinesText = '';
            state.detectedGuidelineDocName = '';
          } else {
            var found = state.savedGuidelinesLibrary.find(function (g) { return g.id === chosenId; });
            if (found) {
              state.activeGuidelineId = found.id;
              state.savedGuidelinesText = found.content || '';
              state.detectedGuidelineDocName = found.name || '';
              if (state.detectedAgentLabel) state.agentToGuidelineMap[state.detectedAgentLabel.toLowerCase()] = state.activeGuidelineId;
            }
          }
          rescanGuidelinesAndPopulateWatchlist();
        }
      }, [
        el(doc, 'option', {
          value: '',
          text: state.savedGuidelinesLibrary.length
            ? ('Saved Guidelines (' + state.savedGuidelinesLibrary.length + ') — select...')
            : 'No saved Guidelines .txt files yet'
        })
      ].concat(state.savedGuidelinesLibrary.map(function (gItem) {
        return el(doc, 'option', {
          value: gItem.id,
          text: '📄 ' + gItem.name + ' (' + (gItem.content ? gItem.content.length.toLocaleString() : 0) + ' chars)',
          selected: gItem.id === state.activeGuidelineId
        });
      })));

      var guideLibRowChildren = [guideLibSelect];
      if (state.activeGuidelineId) {
        guideLibRowChildren.push(el(doc, 'button', {
          type: 'button',
          class: 'tm-sl-pop-btn warn',
          text: '×',
          title: 'Remove selected saved Guidelines file',
          onclick: function () {
            state.savedGuidelinesLibrary = state.savedGuidelinesLibrary.filter(function (g) { return g.id !== state.activeGuidelineId; });
            state.activeGuidelineId = '';
            state.savedGuidelinesText = '';
            state.detectedGuidelineDocName = '';
            engine.invalidateScanCache();
            engine.saveAllState();
            engine.renderAllTargets(true);
          }
        }));
      }

      sysGuideSection.body.appendChild(el(doc, 'div', { class: 'tm-sl-pop-row' }, guideLibRowChildren));
      sysGuideSection.body.appendChild(guideFileInput);
      sysGuideSection.body.appendChild(sysTextarea);
      sysGuideSection.body.appendChild(el(doc, 'div', { class: 'tm-sl-item-top' }, [
        el(doc, 'button', {
          type: 'button',
          class: 'tm-sl-pop-btn violet',
          text: '↻ Rescan & Populate (' + state.sysExtractedRules.length + ')',
          onclick: function () { state.savedSystemText = sysTextarea.value; rescanGuidelinesAndPopulateWatchlist(); }
        }),
        el(doc, 'button', {
          type: 'button',
          class: 'tm-sl-mode-btn',
          text: 'View ' + state.sysExtractedRules.length + ' Don\'ts ↓',
          onclick: function () {
            ruleListView = 'sys_donts';
            state.collapsedBoxes.combined = false;
            engine.saveJSON(KEYS.collapsedBoxes, state.collapsedBoxes);
            engine.renderAllTargets();
          }
        })
      ]));
      body.appendChild(sysGuideSection.card);

      if (!state.savedSystemText && !state.savedGuidelinesText) {
        engine.getEffectiveSystemAndGuidelines(function () {
          if (state.savedSystemText || state.savedGuidelinesText) {
            state.sysExtractedRules = rebuildAllExtractedDonts();
            engine.invalidateScanCache();
            engine.saveAllState();
            engine.renderAllTargets(true);
          }
        });
      }

      /* 2. Custom / Emphasis Rules & JSON Backup */
      var importFileInput = el(doc, 'input', {
        type: 'file',
        accept: '.json,application/json',
        style: { display: 'none' },
        onchange: function () {
          var f = importFileInput.files && importFileInput.files[0];
          if (!f) return;
          var reader = new FileReader();
          reader.onload = function () {
            try { importRulesBundleFromText(String(reader.result || '')); }
            catch (err) { alert('Could not import JSON rules: ' + err.message); }
          };
          reader.readAsText(f);
        }
      });

      var ioSection = createCollapsibleSection(
        doc,
        'io',
        '<strong style="font-size:12px;">2. Custom Rules & JSON Backup</strong>',
        el(doc, 'div', { style: { display: 'flex', gap: '4px' } }, [
          el(doc, 'button', { type: 'button', class: 'tm-sl-mode-btn', text: '⬇ Export', onclick: function (e) { e.stopPropagation(); exportRulesBundle(); } }),
          el(doc, 'button', { type: 'button', class: 'tm-sl-mode-btn', text: '⬆ Import', onclick: function (e) { e.stopPropagation(); importFileInput.click(); } })
        ]),
        'origin-custom'
      );

      var rName = el(doc, 'input', { class: 'tm-sl-input', placeholder: 'New rule / emphasis name (e.g., No Narrator Intrusion)' });
      var rRegex = el(doc, 'input', { class: 'tm-sl-input', placeholder: 'Optional regex or phrase trigger (e.g., It was clear|obviously)' });
      var rGuide = el(doc, 'input', { class: 'tm-sl-input', placeholder: 'Rule guidance / nuance definition...' });

      ioSection.body.appendChild(importFileInput);
      ioSection.body.appendChild(rName);
      ioSection.body.appendChild(rRegex);
      ioSection.body.appendChild(rGuide);
      ioSection.body.appendChild(el(doc, 'button', {
        type: 'button',
        class: 'tm-sl-pop-btn audit',
        text: '+ Save Custom / Emphasis Rule',
        onclick: function () {
          if (!rName.value.trim()) return;
          var rxObj = null;
          if (rRegex.value.trim()) {
            try { rxObj = new RegExp(rRegex.value.trim(), 'gi'); } catch (e) { rxObj = null; }
          }
          state.customRules.unshift({
            id: 'custom-' + Date.now(),
            name: rName.value.trim(),
            category: rName.value.trim(),
            origin: 'custom',
            enabled: true,
            createdAt: Date.now(),
            regex: rxObj,
            guidance: rGuide.value.trim() || ('Avoid ' + rName.value.trim())
          });
          engine.invalidateScanCache();
          engine.saveAllState();
          engine.renderAllTargets(true);
        }
      }));
      body.appendChild(ioSection.card);

      /* 3. Monitored Rules & Watchlist + 🧪 AI Calibration */
      var customAndWatchlist = buildCustomAndWatchlistEntries();
      var totalCount = customAndWatchlist.length + state.sysExtractedRules.length;
      var combinedSection = createCollapsibleSection(
        doc,
        'combined',
        '<strong style="font-size:12px;">3. Monitored Rules & Watchlist (' + totalCount + ')</strong>',
        null,
        ''
      );

      combinedSection.body.appendChild(el(doc, 'div', { style: { display: 'flex', gap: '5px' } }, [
        el(doc, 'button', {
          type: 'button',
          class: 'tm-sl-tab' + (ruleListView === 'custom_watchlist' ? ' active' : ''),
          text: '🎯 Custom, Watchlist & Craft (' + customAndWatchlist.length + ')',
          onclick: function () { ruleListView = 'custom_watchlist'; engine.renderAllTargets(); }
        }),
        el(doc, 'button', {
          type: 'button',
          class: 'tm-sl-tab' + (ruleListView === 'sys_donts' ? ' active' : ''),
          text: '📜 Sys & Guide Don\'ts (' + state.sysExtractedRules.length + ')',
          onclick: function () { ruleListView = 'sys_donts'; engine.renderAllTargets(); }
        })
      ]));

      var displayedEntries = [];
      if (ruleListView === 'custom_watchlist') {
        var originSelect = el(doc, 'select', {
          class: 'tm-sl-select',
          onchange: function () { ruleFilterOrigin = originSelect.value; engine.renderAllTargets(); }
        }, [
          { v: 'all', l: 'Type: All Custom & Craft' },
          { v: 'watchlist', l: '🟥 Watchlist Items' },
          { v: 'repeat', l: '🔥 Repeat Offenders Only' },
          { v: 'custom', l: '🟩 Custom / Emphasis Rules' },
          { v: 'builtin', l: '🟦 Craft Detectors' }
        ].map(function (o) { return el(doc, 'option', { value: o.v, text: o.l, selected: ruleFilterOrigin === o.v }); }));

        var sortSelect = el(doc, 'select', {
          class: 'tm-sl-select',
          onchange: function () { ruleSortBy = sortSelect.value; engine.renderAllTargets(); }
        }, [
          { v: 'strikes', l: 'Sort: Repeat Strikes First' },
          { v: 'origin', l: 'Sort: Color / Rule Type' },
          { v: 'alpha', l: 'Sort: Alphabetical (A–Z)' },
          { v: 'newest', l: 'Sort: Recently Added' }
        ].map(function (s) { return el(doc, 'option', { value: s.v, text: s.l, selected: ruleSortBy === s.v }); }));

        var catSelect = el(doc, 'select', {
          class: 'tm-sl-select',
          onchange: function () { ruleFilterCategory = catSelect.value; engine.renderAllTargets(); }
        }, [el(doc, 'option', { value: '__ALL__', text: 'Violation Category: All Types' })].concat(
          engine.getAllCategories().map(function (catName) {
            return el(doc, 'option', { value: catName, text: 'Violation: ' + catName, selected: ruleFilterCategory === catName });
          })
        ));

        combinedSection.body.appendChild(el(doc, 'div', { class: 'tm-sl-filter-grid' }, [originSelect, sortSelect]));
        combinedSection.body.appendChild(catSelect);

        displayedEntries = customAndWatchlist.filter(function (entry) {
          if (ruleFilterOrigin === 'repeat' && !entry.isRepeat) return false;
          if (ruleFilterOrigin !== 'all' && ruleFilterOrigin !== 'repeat' && entry.origin !== ruleFilterOrigin) return false;
          if (ruleFilterCategory !== '__ALL__' && entry.allCategories.indexOf(ruleFilterCategory) === -1 && entry.title !== ruleFilterCategory) return false;
          return true;
        });

        var originRank = { watchlist: 1, custom: 2, builtin: 3 };
        displayedEntries.sort(function (a, b) {
          if (ruleSortBy === 'strikes') {
            if ((b.strikes || 0) !== (a.strikes || 0)) return (b.strikes || 0) - (a.strikes || 0);
            return (originRank[a.origin] || 9) - (originRank[b.origin] || 9);
          }
          if (ruleSortBy === 'origin') {
            if ((originRank[a.origin] || 9) !== (originRank[b.origin] || 9)) return (originRank[a.origin] || 9) - (originRank[b.origin] || 9);
            return a.title.localeCompare(b.title);
          }
          if (ruleSortBy === 'alpha') return a.title.localeCompare(b.title);
          return (b.timestamp || 0) - (a.timestamp || 0);
        });
      } else {
        var srcFilterSel = el(doc, 'select', {
          class: 'tm-sl-select',
          onchange: function () { sysDontsSourceFilter = srcFilterSel.value; engine.renderAllTargets(); }
        }, [
          { v: 'all', l: 'Source: All (' + state.sysExtractedRules.length + ')' },
          { v: 'system', l: '🟪 System Instructions Only' },
          { v: 'guideline', l: '🟦 Guidelines Doc Only' }
        ].map(function (o) { return el(doc, 'option', { value: o.v, text: o.l, selected: sysDontsSourceFilter === o.v }); }));

        var sysSearchInput = el(doc, 'input', {
          class: 'tm-sl-input',
          placeholder: 'Filter Don\'ts text...',
          value: sysDontsSearch,
          oninput: function () { sysDontsSearch = sysSearchInput.value; engine.renderAllTargets(); }
        });

        combinedSection.body.appendChild(el(doc, 'div', { class: 'tm-sl-filter-grid' }, [srcFilterSel, sysSearchInput]));

        displayedEntries = state.sysExtractedRules.filter(function (r) {
          if (sysDontsSourceFilter === 'system' && r.docSource === 'guideline') return false;
          if (sysDontsSourceFilter === 'guideline' && r.docSource !== 'guideline') return false;
          if (sysDontsSearch.trim()) {
            var q = sysDontsSearch.toLowerCase();
            if (r.guidance.toLowerCase().indexOf(q) === -1 && (r.category || '').toLowerCase().indexOf(q) === -1) return false;
          }
          return true;
        }).map(function (r) {
          var rx = engine.getCompiledRegex(r);
          var isGuide = r.docSource === 'guideline';
          return {
            uid: 'rule:' + r.id,
            origin: isGuide ? 'guideline' : 'system',
            originLabel: (isGuide ? 'Guidelines' : 'System') + ' • ' + (r.category || 'Rule'),
            colorClass: isGuide ? 'origin-guideline' : 'origin-system',
            title: r.name,
            category: r.category,
            allCategories: [r.category],
            snippet: rx ? ('/' + rx.source + '/') : '',
            guidance: r.guidance,
            strikes: 0,
            isRepeat: false,
            enabled: engine.isRuleEnabled(r),
            ruleId: r.id,
            exampleKey: r.id,
            ruleRef: r
          };
        });
      }

      combinedSection.body.appendChild(el(doc, 'div', { class: 'tm-sl-pop-row between' }, [
        el(doc, 'button', {
          type: 'button',
          class: 'tm-sl-mode-btn',
          text: '✓ Tick Shown (' + displayedEntries.length + ') for Prompt',
          onclick: function () { displayedEntries.forEach(function (it) { selectedRuleKeysForPrompt[it.uid] = true; }); engine.renderAllTargets(); }
        }),
        el(doc, 'button', {
          type: 'button',
          class: 'tm-sl-mode-btn',
          text: 'Untick All',
          onclick: function () { selectedRuleKeysForPrompt = {}; engine.renderAllTargets(); }
        })
      ]));

      var rulesGrid = el(doc, 'div');
      engine.applyGridColumnsClass(rulesGrid, isWindow);

      displayedEntries.forEach(function (entry) {
        var exList = engine.getExamplesForRule(entry.exampleKey);
        var allowList = engine.getAllowedForRule(entry.exampleKey);
        var rightBadges = [];

        if (exList.length > 0 || allowList.length > 0) {
          rightBadges.push(el(doc, 'button', {
            type: 'button',
            class: 'tm-sl-mode-btn' + (expandedRuleExamples[entry.uid] ? ' active' : ''),
            style: { color: '#6ee7b7', borderColor: 'rgba(52, 211, 153, 0.45)' },
            text: (expandedRuleExamples[entry.uid] ? '▾ ' : '▸ ') + exList.length + ' ex' + (allowList.length ? ' / ✅' + allowList.length : ''),
            onclick: function (e) {
              e.stopPropagation();
              expandedRuleExamples[entry.uid] = !expandedRuleExamples[entry.uid];
              engine.renderAllTargets();
            }
          }));
        }

        if (entry.ruleRef) {
          rightBadges.push(el(doc, 'button', {
            type: 'button',
            class: 'tm-sl-mode-btn' + (activeCalibrationRuleId === entry.ruleId ? ' active' : ''),
            style: { color: '#c4b5fd' },
            title: 'Calibrate this rule using Violation Examples vs. Approved Non-Examples with AI',
            text: '🧪 Calibrate',
            onclick: function (e) {
              e.stopPropagation();
              activeCalibrationRuleId = (activeCalibrationRuleId === entry.ruleId) ? '' : entry.ruleId;
              engine.renderAllTargets();
            }
          }));
        }

        rightBadges.push(el(doc, 'span', {
          class: 'tm-sl-tag-' + entry.origin,
          text: entry.isRepeat ? '🔥 x' + entry.strikes : entry.originLabel
        }));

        if (entry.origin === 'watchlist') {
          rightBadges.push(el(doc, 'button', {
            type: 'button',
            class: 'tm-sl-pop-btn',
            style: { padding: '1px 6px' },
            text: '×',
            onclick: function () {
              state.watchlist.splice(entry.watchlistIndex, 1);
              delete selectedRuleKeysForPrompt[entry.uid];
              engine.invalidateScanCache();
              engine.saveAllState();
              engine.renderAllTargets(true);
              engine.updateToolbarBadge();
            }
          }));
        } else {
          rightBadges.push(el(doc, 'button', {
            type: 'button',
            class: 'tm-sl-mode-btn' + (entry.enabled ? ' active' : ''),
            text: entry.enabled ? 'On' : 'Off',
            onclick: function () {
              state.ruleStates[entry.ruleId] = !entry.enabled;
              engine.invalidateScanCache();
              engine.saveAllState();
              engine.renderAllTargets(true);
            }
          }));
        }

        var cardItems = [
          el(doc, 'div', { class: 'tm-sl-item-top' }, [
            el(doc, 'div', { style: { display: 'flex', alignItems: 'center', gap: '6px', flex: '1' } }, [
              el(doc, 'input', {
                type: 'checkbox',
                checked: !!selectedRuleKeysForPrompt[entry.uid],
                onclick: function (e) { e.stopPropagation(); },
                onchange: function (e) { selectedRuleKeysForPrompt[entry.uid] = e.target.checked; }
              }),
              el(doc, 'strong', { style: { fontSize: '11.5px' }, text: entry.title })
            ]),
            el(doc, 'div', { style: { display: 'flex', alignItems: 'center', gap: '4px', flexWrap: 'wrap' } }, rightBadges)
          ])
        ];

        if (entry.snippet) {
          var jumpChildren = [el(doc, 'div', { class: 'tm-sl-item-quote', text: '"' + entry.snippet + '"' })];
          if (entry.origin === 'watchlist') {
            jumpChildren.push(el(doc, 'div', { class: 'tm-sl-jump-hint', text: '↗ Click to jump & highlight in thread' }));
          }
          cardItems.push(el(doc, 'div', {
            class: 'tm-sl-item-body-click',
            onclick: entry.origin === 'watchlist' ? function () { engine.jumpToOccurrenceInThread('', entry.snippet, 0); } : null
          }, jumpChildren));
        }

        if (entry.guidance) {
          cardItems.push(el(doc, 'div', { style: { fontSize: '11px', color: '#cbd5e1' }, text: entry.guidance }));
        }

        if (entry.ruleRef && activeCalibrationRuleId === entry.ruleId) {
          var calJsonArea = el(doc, 'textarea', {
            class: 'tm-sl-textarea',
            rows: 3,
            placeholder: 'Paste the JSON response from Claude/GPT here to update this rule\'s regex & guidance...'
          });
          cardItems.push(el(doc, 'div', { class: 'tm-sl-rationale-box' }, [
            el(doc, 'div', { class: 'tm-sl-rationale-label' }, [
              el(doc, 'span', { text: '🧪 AI Rule Calibration (' + exList.length + ' violations vs. ' + allowList.length + ' allowed)' }),
              el(doc, 'button', {
                type: 'button',
                class: 'tm-sl-mode-btn',
                style: { color: '#7dd3fc' },
                text: '📋 Send Calibration Prompt',
                onclick: function () {
                  engine.insertIntoPrompt(buildRuleCalibrationPrompt(entry.ruleRef));
                }
              })
            ]),
            calJsonArea,
            el(doc, 'div', { class: 'tm-sl-pop-row' }, [
              el(doc, 'button', {
                type: 'button',
                class: 'tm-sl-pop-btn emerald',
                text: '✓ Apply Calibrated JSON',
                onclick: function () {
                  try {
                    applyCalibrationJsonToRule(entry.ruleRef, calJsonArea.value);
                    activeCalibrationRuleId = '';
                    engine.renderAllTargets(true);
                  } catch (err) {
                    alert('Could not apply calibration JSON: ' + err.message);
                  }
                }
              })
            ])
          ]));
        }

        if ((exList.length > 0 || allowList.length > 0) && expandedRuleExamples[entry.uid]) {
          var dropChildren = [];
          if (exList.length > 0) {
            dropChildren.push(el(doc, 'div', {
              class: 'tm-sl-example-clamp',
              text: 'Violations:\n' + exList.map(function (exItem, i) { return (i + 1) + '. "' + exItem.text + '"'; }).join('\n')
            }));
          }
          if (allowList.length > 0) {
            dropChildren.push(el(doc, 'div', {
              style: { color: '#6ee7b7', fontStyle: 'italic' },
              text: 'Allowed Non-Examples:\n' + allowList.map(function (alItem, i) { return (i + 1) + '. "' + (alItem.context || alItem.text) + '"'; }).join('\n')
            }));
          }
          dropChildren.push(el(doc, 'button', {
            type: 'button',
            class: 'tm-sl-mode-btn',
            style: { alignSelf: 'flex-start', color: '#6ee7b7' },
            text: 'Manage in Examples tab →',
            onclick: function () { examplesFilterKey = entry.exampleKey; state.activeTab = 'examples'; engine.renderAllTargets(); }
          }));
          cardItems.push(el(doc, 'div', { class: 'tm-sl-example-dropdown' }, dropChildren));
        }

        rulesGrid.appendChild(el(doc, 'div', { class: 'tm-sl-item ' + entry.colorClass + (entry.isRepeat ? ' repeat' : '') }, cardItems));
      });

      combinedSection.body.appendChild(rulesGrid);
      body.appendChild(combinedSection.card);

      foot.style.display = 'flex';
      var allSelectablePool = customAndWatchlist.concat(
        state.sysExtractedRules.map(function (r) {
          return {
            uid: 'rule:' + r.id,
            origin: r.docSource === 'guideline' ? 'guideline' : 'system',
            originLabel: r.docSourceLabel || 'Sys/Guideline Don\'t',
            title: r.name,
            guidance: r.guidance,
            strikes: 0,
            isRepeat: false,
            snippet: '',
            exampleKey: r.id
          };
        })
      );

      foot.appendChild(el(doc, 'button', {
        type: 'button',
        class: 'tm-sl-pop-btn audit',
        text: '📋 Load Checked to Prompt',
        onclick: function () {
          var chosen = allSelectablePool.filter(function (it) { return !!selectedRuleKeysForPrompt[it.uid]; });
          if (!chosen.length) { alert('Tick one or more rules in the list first.'); return; }
          var formatted = chosen.map(function (it) {
            var rep = it.isRepeat ? ' [REPEAT OFFENDER x' + it.strikes + ']' : '';
            var trained = engine.getExamplesForRule(it.exampleKey);
            var allowed = engine.getAllowedForRule(it.exampleKey);
            var exStr = trained.length > 0
              ? ' | Violation example: "' + trained[0].text.slice(0, 120) + '"'
              : ((it.origin === 'watchlist' && it.snippet) ? ' | Avoid example: "' + it.snippet.slice(0, 120) + '"' : '');
            var allowStr = allowed.length > 0
              ? ' | Allowed exception example: "' + (allowed[0].context || allowed[0].text).slice(0, 110) + '"'
              : '';
            return '- [' + it.originLabel + '] ' + it.title + rep + ': ' + it.guidance + exStr + allowStr;
          });
          engine.insertIntoPrompt('Active Style Rules & Watchlist Constraints (follow strictly):\n' + formatted.join('\n'));
        }
      }));

      foot.appendChild(el(doc, 'button', {
        type: 'button',
        class: 'tm-sl-pop-btn violet',
        text: '🧠 Refine Rules with AI',
        onclick: function () {
          var chosen = allSelectablePool.filter(function (it) { return !!selectedRuleKeysForPrompt[it.uid]; });
          if (!chosen.length) { alert('Tick one or more rules in the list first.'); return; }
          var formatted = chosen.map(function (it) {
            var trained = engine.getExamplesForRule(it.exampleKey);
            var allowed = engine.getAllowedForRule(it.exampleKey);
            var ex = trained.length
              ? ' (Violation example: "' + trained[0].text.slice(0, 120) + '")'
              : ((it.origin === 'watchlist' && it.snippet) ? ' (Flagged snippet: "' + it.snippet.slice(0, 120) + '")' : '');
            var al = allowed.length
              ? ' (Allowed non-example: "' + (allowed[0].context || allowed[0].text).slice(0, 120) + '")'
              : '';
            return '- [' + it.originLabel + '] ' + it.title + ': ' + it.guidance + ex + al;
          });
          engine.insertIntoPrompt(
            'Before continuing the story, let\'s interrogate and refine these style rules so they handle narrative nuance without false positives:\n' +
            formatted.join('\n') +
            '\n\nPlease analyze:\n1. Where might any of these rules conflict with natural character voice or scene pacing?\n2. What concrete exceptions or nuanced phrasing guidelines should replace blunt bans?\n3. Propose a concise, refined version of each rule.'
          );
        }
      }));
    }

    /* =====================================================================
       TAB 3: EXAMPLES & ALLOWED NON-EXAMPLES MANAGER
       ===================================================================== */
    function renderExamplesTab(doc, subbar, body, foot, isWindow) {
      var isAllowedView = examplesSubMode === 'allowed';
      var activeMap = isAllowedView ? state.ruleAllowedMap : state.ruleExamplesMap;

      subbar.style.display = 'flex';
      subbar.appendChild(el(doc, 'div', { style: { display: 'flex', gap: '4px' } }, [
        el(doc, 'button', {
          type: 'button',
          class: 'tm-sl-mode-btn' + (!isAllowedView ? ' active' : ''),
          text: '📌 Violation Examples (' + engine.getTotalUniqueExampleCount() + ')',
          onclick: function () { examplesSubMode = 'violations'; engine.renderAllTargets(); }
        }),
        el(doc, 'button', {
          type: 'button',
          class: 'tm-sl-mode-btn' + (isAllowedView ? ' active' : ''),
          text: '✅ Allowed Non-Examples (' + engine.getTotalUniqueAllowedCount() + ')',
          onclick: function () { examplesSubMode = 'allowed'; engine.renderAllTargets(); }
        })
      ]));

      var targetSelect = el(doc, 'select', { class: 'tm-sl-select' },
        engine.getAllCategories().map(function (cat) {
          return el(doc, 'option', { value: cat, text: 'Category: ' + cat, selected: examplesFilterKey === cat });
        }).concat(engine.getAllMonitoredRuleList().map(function (r) {
          return el(doc, 'option', { value: r.id, text: 'Rule: ' + (r.name || r.category), selected: examplesFilterKey === r.id });
        }))
      );

      var exTextarea = el(doc, 'textarea', {
        class: 'tm-sl-textarea',
        rows: 3,
        placeholder: isAllowedView
          ? 'Paste an acceptable passage/sentence context (e.g., valid dialogue em-dash cut-off) that should NOT trigger this rule...'
          : 'Paste a passage showing the violation you want the linter and prompt constraints to avoid...'
      });

      var exNoteInput = el(doc, 'input', {
        class: 'tm-sl-input',
        placeholder: isAllowedView
          ? 'Optional note (e.g., Valid dialogue interruption)...'
          : 'Optional note / source label (e.g., Chapter 4 pacing drift)...'
      });

      body.appendChild(el(doc, 'div', { class: 'tm-sl-item ' + (isAllowedView ? 'origin-custom' : 'origin-watchlist') }, [
        el(doc, 'strong', {
          style: { fontSize: '12px' },
          text: isAllowedView
            ? '+ Add Allowed Non-Example (Suppresses False Positives for Rule)'
            : '+ Add Violation Example to Rule / Category'
        }),
        targetSelect,
        exTextarea,
        exNoteInput,
        el(doc, 'button', {
          type: 'button',
          class: 'tm-sl-pop-btn ' + (isAllowedView ? 'audit' : 'emerald'),
          text: isAllowedView ? '✅ Save Allowed Non-Example' : '📌 Save Violation Example',
          onclick: function () {
            if (!exTextarea.value.trim()) return;
            if (isAllowedView) {
              engine.addAllowedNonExampleToCategories([targetSelect.value], exTextarea.value.trim(), exTextarea.value.trim(), exNoteInput.value.trim() || 'Examples Manager');
            } else {
              engine.attachExampleToTarget(targetSelect.value, exTextarea.value.trim(), exNoteInput.value.trim() || 'Examples Manager');
              engine.invalidateScanCache();
              engine.saveAllState();
              engine.renderAllTargets(true);
            }
          }
        })
      ]));

      var ruleLabelMap = {};
      engine.getAllCategories().forEach(function (c) { ruleLabelMap[c] = c; });
      engine.getAllMonitoredRuleList().forEach(function (r) { ruleLabelMap[r.id] = r.name || r.category; });

      var filterRuleSel = el(doc, 'select', {
        class: 'tm-sl-select',
        onchange: function () { examplesFilterKey = filterRuleSel.value; engine.renderAllTargets(); }
      }, [el(doc, 'option', { value: '__ALL__', text: 'Filter: All Rules & Categories' })].concat(
        Object.keys(activeMap).filter(function (k) {
          return Array.isArray(activeMap[k]) && activeMap[k].length > 0;
        }).map(function (k) {
          return el(doc, 'option', {
            value: k,
            text: (ruleLabelMap[k] || k) + ' (' + activeMap[k].length + ')',
            selected: examplesFilterKey === k
          });
        })
      ));

      var searchExInput = el(doc, 'input', {
        class: 'tm-sl-input',
        placeholder: isAllowedView ? 'Search allowed non-examples...' : 'Search violation examples...',
        value: examplesSearch,
        oninput: function () { examplesSearch = searchExInput.value; engine.renderAllTargets(); }
      });

      body.appendChild(el(doc, 'div', { class: 'tm-sl-filter-grid' }, [filterRuleSel, searchExInput]));

      var flatExamples = [];
      Object.keys(activeMap).forEach(function (k) {
        if (examplesFilterKey !== '__ALL__' && k !== examplesFilterKey) return;
        (activeMap[k] || []).forEach(function (exItem, idx) {
          if (!exItem || !exItem.text) return;
          var bodyText = exItem.context || exItem.text;
          if (examplesSearch.trim() && bodyText.toLowerCase().indexOf(examplesSearch.toLowerCase()) === -1) return;
          flatExamples.push({ uid: (isAllowedView ? 'al:' : 'ex:') + k + '::' + idx, key: k, index: idx, ruleTitle: ruleLabelMap[k] || k, item: exItem, displayText: bodyText });
        });
      });

      if (!flatExamples.length) {
        body.appendChild(el(doc, 'div', {
          style: { fontSize: '12px', color: '#a1a1aa' },
          text: isAllowedView
            ? 'No allowed non-examples saved yet. Tap "✅" on any false-positive offence pill (or "✅ + Non-Ex" in the highlight popover) to whitelist acceptable contexts.'
            : 'No violation examples match this filter yet.'
        }));
      } else {
        var exGrid = el(doc, 'div');
        engine.applyGridColumnsClass(exGrid, isWindow);

        flatExamples.forEach(function (fe) {
          exGrid.appendChild(el(doc, 'div', { class: 'tm-sl-item ' + (isAllowedView ? 'origin-custom' : 'origin-watchlist') }, [
            el(doc, 'div', { class: 'tm-sl-item-top' }, [
              el(doc, 'div', { style: { display: 'flex', alignItems: 'center', gap: '6px' } }, [
                el(doc, 'input', {
                  type: 'checkbox',
                  checked: !!selectedExamplesForPrompt[fe.uid],
                  onchange: function (e) { selectedExamplesForPrompt[fe.uid] = e.target.checked; }
                }),
                el(doc, 'strong', { style: { fontSize: '11.5px' }, text: fe.ruleTitle })
              ]),
              el(doc, 'div', { style: { display: 'flex', alignItems: 'center', gap: '4px' } }, [
                el(doc, 'span', { class: 'tm-sl-badge-emerald', text: fe.item.source || (isAllowedView ? 'Allowed' : 'Violation') }),
                el(doc, 'button', {
                  type: 'button',
                  class: 'tm-sl-pop-btn warn',
                  style: { padding: '1px 6px' },
                  text: '×',
                  onclick: function () {
                    activeMap[fe.key].splice(fe.index, 1);
                    delete selectedExamplesForPrompt[fe.uid];
                    engine.invalidateScanCache();
                    engine.saveAllState();
                    engine.renderAllTargets(true);
                  }
                })
              ])
            ]),
            el(doc, 'div', { class: 'tm-sl-item-quote', text: '"' + fe.displayText + '"' })
          ]));
        });
        body.appendChild(exGrid);
      }

      foot.style.display = 'flex';
      foot.appendChild(el(doc, 'button', {
        type: 'button',
        class: 'tm-sl-pop-btn audit',
        text: isAllowedView ? '📋 Send Allowed Examples to Prompt' : '📋 Send Violation Examples to Prompt',
        onclick: function () {
          var picked = flatExamples.filter(function (fe) { return !!selectedExamplesForPrompt[fe.uid]; });
          if (!picked.length) { alert('Tick one or more examples first.'); return; }
          var lines = picked.map(function (fe) {
            return isAllowedView
              ? '- [' + fe.ruleTitle + '] Acceptable usage example: "' + fe.displayText + '"'
              : '- [' + fe.ruleTitle + '] Avoid passages like: "' + fe.displayText + '"';
          });
          engine.insertIntoPrompt(
            (isAllowedView
              ? 'Approved Style Non-Examples (these contexts ARE permitted):\n'
              : 'Negative Violation Examples (do NOT repeat these patterns):\n') +
            lines.join('\n')
          );
        }
      }));
    }

    /* =====================================================================
       TAB 4: MINE THREADS (On-Demand IndexedDB Fetching + Rationale Builder)
       ===================================================================== */
    function resolveFriendlyFolderName(folderId, rawMap) {
      if (!folderId || folderId === 'Unfiled') return 'Unfiled';
      if (state.folderAliases[folderId]) return state.folderAliases[folderId];
      if (rawMap && rawMap[folderId]) return rawMap[folderId];
      if (/^fo-[0-9a-f-]{12,}$/i.test(folderId)) return 'Folder (' + folderId.slice(3, 11) + '…)';
      return folderId;
    }

    function analyzeMinedPromptRationale(userPromptText, prevAiText, extraUserContext) {
      var p = (userPromptText || '').trim();
      var ctx = (extraUserContext || '').trim();
      var combined = p + (ctx ? ' ' + ctx : '');

      var primaryCategory = 'Craft Re-Guidance';
      var primaryKind = 'custom';
      var triggerDesc = 'narrative execution';

      if (/\b(?:staccato|fragment|cut off|line break|m dash|em[- ]?dash|pacing|rhythm)\b/i.test(combined)) {
        primaryCategory = 'Pacing & Cadence'; primaryKind = 'rule'; triggerDesc = 'sentence rhythm, line-break, or em-dash pacing';
      } else if (/\b(?:meta|narrator|editorial|explain|obvious|clear|telling instead|directly|indirectly|without mentioning)\b/i.test(combined)) {
        primaryCategory = 'Show Don\'t Tell'; primaryKind = 'rule'; triggerDesc = 'showing traits/subtext indirectly rather than stating them explicitly';
      } else if (/\b(?:out of character|ooc|voice|tone|register|formal|dialogue|accent|phrases|mannerisms|personality)\b/i.test(combined)) {
        primaryCategory = 'Tone & Voice Control'; primaryKind = 'rule'; triggerDesc = 'character voice, mannerisms, or dialogue register consistency';
      } else if (/\b(?:agency|consent|reluctant|willing|force|unwilling|identity|overriding)\b/i.test(combined)) {
        primaryCategory = 'Perspective / Agency Drift'; primaryKind = 'rule'; triggerDesc = 'preserving character identity, agency, or internal perspective';
      } else if (/\b(?:repeat|repetitive|again|already|too much|padding|bloat)\b/i.test(combined)) {
        primaryCategory = 'Concrete Language'; primaryKind = 'rule'; triggerDesc = 'trimming repetition or over-elaboration';
      } else if (/\b(?:drift|unconscious|gradual|instead|should be|shouldn't|frame|framed|focus on|assume when)\b/i.test(combined)) {
        primaryCategory = 'Scene Framing & Continuity'; primaryKind = 'rule'; triggerDesc = 'correcting scene framing, sequencing, or physical continuity';
      }

      var aiFlawNote = '';
      if (prevAiText) {
        var wlHit = engine.findWatchlistMatch(prevAiText);
        if (wlHit && wlHit.entry) {
          primaryCategory = (wlHit.entry.rules && wlHit.entry.rules[0]) || primaryCategory;
          primaryKind = 'watchlist';
          aiFlawNote = 'Preceding AI turn matched Watchlist pattern ("' + wlHit.entry.phrase.slice(0, 48) + '…"). ';
        } else {
          var rules = engine.getAllMonitoredRuleList();
          for (var i = 0; i < rules.length; i++) {
            var r = rules[i];
            if (!engine.isRuleEnabled(r)) continue;
            var rx = engine.getCompiledRegex(r);
            if (!rx) continue;
            var m = prevAiText.match(rx);
            if (m && m.length > 0) {
              aiFlawNote = 'Preceding AI turn triggered "' + (r.name || r.category) + '" ("' + m[0].slice(0, 36) + '"). ';
              break;
            }
          }
        }
      }

      var constraintClauses = [];
      var clauseRx = /\b(?:without\s+[^.,;]+|instead\s+[^.,;]+|don't\s+[^.,;]+|do not\s+[^.,;]+|never\s+[^.,;]+|should\s+(?:be|not)\s+[^.,;]+)/gi;
      var cm;
      while ((cm = clauseRx.exec(combined)) !== null && constraintClauses.length < 2) {
        constraintClauses.push(cm[0].trim());
      }

      var summary = aiFlawNote +
        'Flagged as a follow-up correction targeting ' + triggerDesc +
        (constraintClauses.length ? ' (specifically: "' + constraintClauses.join('"; "') + '")' : '') +
        (ctx ? '. User context: ' + ctx : '.');

      return { primaryCategory: primaryCategory, primaryKind: primaryKind, summary: summary };
    }

    function detectActiveChatIdFromUrlOrList(chatList) {
      var urlText = (window.location.hash || '') + ' ' + (window.location.pathname || '') + ' ' + (window.location.search || '');
      for (var i = 0; i < chatList.length; i++) {
        if (chatList[i] && chatList[i].id && urlText.indexOf(chatList[i].id) !== -1) {
          return chatList[i].id;
        }
      }
      var m = urlText.match(/#chat=([^&]+)/);
      return m ? decodeURIComponent(m[1]) : '';
    }

    function loadMineMetadata(forceFresh, callback) {
      if (!forceFresh && mineMetaCache.data && Date.now() < mineMetaCache.expiresAt) {
        callback(mineMetaCache.data);
        return;
      }

      var meta = { rawFoldersMap: {}, chatMetaList: [], activeChatId: '' };

      function registerFolderObj(f) {
        if (!f || typeof f !== 'object') return;
        var id = f.id || f.folderID || f.folderId;
        var label = f.title || f.name || f.label || f.folderTitle;
        if (id && label && typeof label === 'string') meta.rawFoldersMap[id] = label;
      }

      try {
        for (var lk = 0; lk < localStorage.length; lk++) {
          var lKey = localStorage.key(lk) || '';
          if (lKey.indexOf('tm_style_') === 0) continue;
          var lRaw = localStorage.getItem(lKey);
          if (!lRaw || (lRaw[0] !== '{' && lRaw[0] !== '[')) continue;
          try {
            var parsed = JSON.parse(lRaw);
            if (/folder/i.test(lKey)) {
              if (Array.isArray(parsed)) parsed.forEach(registerFolderObj);
              else if (typeof parsed === 'object') Object.keys(parsed).forEach(function (k) { registerFolderObj(parsed[k]); });
            }
            if (/chatlist/i.test(lKey) && Array.isArray(parsed)) {
              parsed.forEach(function (cm) {
                if (cm && cm.id) {
                  meta.chatMetaList.push(cm);
                  if (cm.folderID && cm.folderTitle) meta.rawFoldersMap[cm.folderID] = cm.folderTitle;
                }
              });
            }
          } catch (e1) {}
        }
      } catch (e2) {}

      if (!window.indexedDB) {
        meta.activeChatId = detectActiveChatIdFromUrlOrList(meta.chatMetaList);
        mineMetaCache = { data: meta, expiresAt: Date.now() + 15000 };
        callback(meta);
        return;
      }

      try {
        var req = window.indexedDB.open('keyval-store');
        req.onerror = function () { meta.activeChatId = detectActiveChatIdFromUrlOrList(meta.chatMetaList); callback(meta); };
        req.onsuccess = function (e) {
          try {
            var db = e.target.result;
            if (!db.objectStoreNames.contains('keyval')) {
              meta.activeChatId = detectActiveChatIdFromUrlOrList(meta.chatMetaList);
              callback(meta);
              return;
            }
            var tx = db.transaction('keyval', 'readonly');
            var st = tx.objectStore('keyval');
            var rFolders = st.get('TM_useFolders');
            var rChatList = st.get('TM_useChatList');

            rFolders.onsuccess = function () {
              var v = rFolders.result;
              if (Array.isArray(v)) v.forEach(registerFolderObj);
              else if (v && typeof v === 'object') Object.keys(v).forEach(function (k) { registerFolderObj(v[k]); });
            };
            rChatList.onsuccess = function () {
              var list = Array.isArray(rChatList.result) ? rChatList.result : [];
              if (list.length > 0) meta.chatMetaList = [];
              list.forEach(function (cm) {
                if (cm && cm.id) {
                  meta.chatMetaList.push(cm);
                  if (cm.folderID && cm.folderTitle) meta.rawFoldersMap[cm.folderID] = cm.folderTitle;
                }
              });
            };
            tx.oncomplete = function () {
              meta.activeChatId = detectActiveChatIdFromUrlOrList(meta.chatMetaList);
              mineMetaCache = { data: meta, expiresAt: Date.now() + 15000 };
              callback(meta);
            };
            tx.onerror = function () { meta.activeChatId = detectActiveChatIdFromUrlOrList(meta.chatMetaList); callback(meta); };
          } catch (err) { meta.activeChatId = detectActiveChatIdFromUrlOrList(meta.chatMetaList); callback(meta); }
        };
      } catch (err2) { meta.activeChatId = detectActiveChatIdFromUrlOrList(meta.chatMetaList); callback(meta); }
    }

    function fetchChatRecordsByIds(chatIds, callback) {
      var cleanIds = (chatIds || []).filter(Boolean);
      if (!cleanIds.length || !window.indexedDB) { callback([]); return; }
      try {
        var req = window.indexedDB.open('keyval-store');
        req.onerror = function () { callback([]); };
        req.onsuccess = function (e) {
          try {
            var db = e.target.result;
            if (!db.objectStoreNames.contains('keyval')) { callback([]); return; }
            var tx = db.transaction('keyval', 'readonly');
            var st = tx.objectStore('keyval');
            var loaded = [];
            cleanIds.forEach(function (cid) {
              var gReq = st.get(cid);
              gReq.onsuccess = function () {
                if (gReq.result && typeof gReq.result === 'object' && Array.isArray(gReq.result.messages)) {
                  loaded.push(gReq.result);
                }
              };
            });
            tx.oncomplete = function () { callback(loaded); };
            tx.onerror = function () { callback(loaded); };
          } catch (err) { callback([]); }
        };
      } catch (err2) { callback([]); }
    }

    function mineThreadsGrouped(scopeMode, folderIdFilter, keywordFilter, categoryFilter, forceFreshStore, callback) {
      loadMineMetadata(forceFreshStore, function (meta) {
        var folderStats = {};
        var targetChatMeta = [];

        Object.keys(meta.rawFoldersMap).forEach(function (fid) {
          folderStats[fid] = { id: fid, label: resolveFriendlyFolderName(fid, meta.rawFoldersMap), chatCount: 0 };
        });

        meta.chatMetaList.forEach(function (cm) {
          var fid = cm.folderID || cm.folderId || cm.folder || 'Unfiled';
          if (!folderStats[fid]) folderStats[fid] = { id: fid, label: resolveFriendlyFolderName(fid, meta.rawFoldersMap), chatCount: 0 };
          folderStats[fid].chatCount++;

          if (scopeMode === 'current') {
            if (meta.activeChatId && cm.id === meta.activeChatId) targetChatMeta.push(cm);
          } else if (!folderIdFilter || folderIdFilter === '__ALL__' || fid === folderIdFilter) {
            targetChatMeta.push(cm);
          }
        });

        var folderList = Object.keys(folderStats).map(function (k) { return folderStats[k]; }).sort(function (a, b) {
          if (a.id === 'Unfiled') return 1;
          if (b.id === 'Unfiled') return -1;
          return a.label.localeCompare(b.label);
        });

        var metaById = {};
        targetChatMeta.forEach(function (cm) { metaById[cm.id] = cm; });

        var idsToFetch = targetChatMeta.map(function (cm) { return cm.id; });
        if (scopeMode === 'current' && !idsToFetch.length && meta.activeChatId) {
          idsToFetch = [meta.activeChatId];
        }

        fetchChatRecordsByIds(idsToFetch, function (chats) {
          var groupedThreads = [];
          var categoriesSet = {};
          var reGuidanceRx = /\b(?:instead|do not|don't|never|avoid|rewrite|stop|too much|less|more|not this|fix|wrong|out of character|pacing|tone|register|fragment|staccato|amend|focus on|should be|shouldn't|don't need)\b/i;
          var routineEditRx = /^(?:continue|go on|keep going|more|next|proceed)[.!?\s]*$/i;

          chats.forEach(function (chat) {
            var cm = metaById[chat.id] || {};
            var fid = chat.folderID || chat.folderId || chat.folder || cm.folderID || cm.folderId || 'Unfiled';
            var chatTitle = chat.chatTitle || chat.title || cm.chatTitle || cm.title || 'Untitled Chat';
            var promptsInThread = [];
            var threadCategories = {};

            for (var m = 1; m < chat.messages.length; m++) {
              var msg = chat.messages[m];
              if (!msg || msg.role !== 'user' || typeof msg.content !== 'string') continue;
              var txt = msg.content.trim();
              if (txt.length < 15 || txt.length > 900 || routineEditRx.test(txt) || !reGuidanceRx.test(txt)) continue;
              if (keywordFilter && txt.toLowerCase().indexOf(keywordFilter.toLowerCase()) === -1) continue;

              var prevAiText = (m > 0 && chat.messages[m - 1] && chat.messages[m - 1].role === 'assistant' && typeof chat.messages[m - 1].content === 'string')
                ? chat.messages[m - 1].content
                : '';

              var pKey = (chat.id || 'chat') + ':m' + m;
              var savedRat = state.minedRationalesMap[pKey];
              var analysis = analyzeMinedPromptRationale(txt, prevAiText, savedRat ? savedRat.extraContext : '');
              var effectiveSummary = (savedRat && savedRat.summary) ? savedRat.summary : analysis.summary;

              categoriesSet[analysis.primaryCategory] = true;
              if (categoryFilter && categoryFilter !== '__ALL__' && analysis.primaryCategory !== categoryFilter) continue;

              threadCategories[analysis.primaryCategory] = analysis.primaryKind;
              promptsInThread.push({
                promptKey: pKey,
                msgIndex: m,
                text: txt,
                prevAiText: prevAiText,
                primaryCategory: analysis.primaryCategory,
                primaryKind: analysis.primaryKind,
                rationaleSummary: effectiveSummary,
                extraContext: savedRat ? (savedRat.extraContext || '') : ''
              });
            }

            if (promptsInThread.length > 0) {
              groupedThreads.push({
                threadId: chat.id || ('thread-' + groupedThreads.length),
                chatTitle: chatTitle,
                folderId: fid,
                folderLabel: resolveFriendlyFolderName(fid, meta.rawFoldersMap),
                threadCategories: Object.keys(threadCategories).map(function (c) { return { label: c, kind: threadCategories[c] }; }),
                prompts: promptsInThread
              });
            }
          });

          callback({
            folders: folderList,
            detectedCategories: Object.keys(categoriesSet).sort(),
            threads: groupedThreads.slice(0, 60)
          });
        });
      });
    }

    function navigateToMinedPrompt(threadId, promptText) {
      var needle = (promptText || '').trim().slice(0, 56).toLowerCase();
      if (needle) {
        var root = document.querySelector('[data-element-id="chat-space-wrapper"]') || document.querySelector('main') || document.body;
        var userEls = Array.from(root.querySelectorAll('[data-element-id="user-message"], [data-message-role="user"], p')).filter(function (elNode) {
          if (elNode.closest('#tm-ext-stylelinter-popover, #tm-ext-stylelinter-drawer')) return false;
          return (elNode.innerText || '').toLowerCase().indexOf(needle) !== -1;
        });
        if (userEls.length > 0) {
          var target = userEls[userEls.length - 1];
          target.scrollIntoView({ behavior: 'smooth', block: 'center' });
          target.classList.remove('tm-sl-flash-target');
          void target.offsetWidth;
          target.classList.add('tm-sl-flash-target');
          return;
        }
      }

      if (threadId && threadId.indexOf('thread-') !== 0) {
        var sidebarLink = document.querySelector('a[href*="' + threadId + '"], [data-chat-id="' + threadId + '"]');
        if (sidebarLink && sidebarLink.click) sidebarLink.click();
        else window.location.hash = '#chat=' + encodeURIComponent(threadId);
        setTimeout(function () { navigateToMinedPrompt('', promptText); }, 650);
      }
    }

    function renderMineTab(doc, subbar, body, foot, isWindow) {
      var folderSelect = el(doc, 'select', {
        class: 'tm-sl-select',
        style: { display: state.mineScope === 'folders' ? 'block' : 'none' }
      }, [el(doc, 'option', { value: '__ALL__', text: 'All Folders (Loading...)' })]);

      var ruleTagSelect = el(doc, 'select', { class: 'tm-sl-select' }, [
        el(doc, 'option', { value: '__ALL__', text: 'Primary Focus: All' })
      ]);

      var filterInput = el(doc, 'input', {
        class: 'tm-sl-input',
        style: { flex: '1' },
        placeholder: 'Keyword filter (e.g., pacing, dialogue, instead)...'
      });

      var btnScopeFolders = el(doc, 'button', {
        type: 'button',
        class: 'tm-sl-mode-btn' + (state.mineScope === 'folders' ? ' active' : ''),
        text: '📁 Folders / All Threads'
      });
      var btnScopeCurrent = el(doc, 'button', {
        type: 'button',
        class: 'tm-sl-mode-btn' + (state.mineScope === 'current' ? ' active' : ''),
        text: '💬 Current Thread Only'
      });
      var renameFolderBtn = el(doc, 'button', {
        type: 'button',
        class: 'tm-sl-mode-btn',
        style: { display: state.mineScope === 'folders' ? 'inline-block' : 'none' },
        text: '✏️ Name Folder'
      });
      var mineBtn = el(doc, 'button', {
        type: 'button',
        class: 'tm-sl-pop-btn audit',
        text: '⛏️ Refresh & Mine'
      });

      body.appendChild(el(doc, 'div', { class: 'tm-sl-item' }, [
        el(doc, 'div', { class: 'tm-sl-pop-row between' }, [
          el(doc, 'div', { style: { display: 'flex', gap: '4px' } }, [btnScopeFolders, btnScopeCurrent]),
          renameFolderBtn
        ]),
        el(doc, 'div', { class: 'tm-sl-filter-grid' }, [folderSelect, ruleTagSelect]),
        el(doc, 'div', { class: 'tm-sl-pop-row' }, [filterInput, mineBtn])
      ]));

      var resultsWrap = el(doc, 'div', { text: 'Mining follow-up corrections & generating rationales...' });
      engine.applyGridColumnsClass(resultsWrap, isWindow);
      body.appendChild(resultsWrap);

      function renderTreeResults(threads) {
        resultsWrap.innerHTML = '';
        if (!threads.length) {
          resultsWrap.textContent = 'No matching follow-up style corrections found in this scope/filter.';
          return;
        }

        threads.forEach(function (th) {
          var isMulti = th.prompts.length > 1;
          var isExpanded = !!expandedMinedThreads[th.threadId];
          var allChecked = th.prompts.every(function (p) { return !!selectedMinedPromptKeys[p.promptKey]; });
          var someChecked = th.prompts.some(function (p) { return !!selectedMinedPromptKeys[p.promptKey]; });

          var threadCb = el(doc, 'input', {
            type: 'checkbox',
            checked: allChecked,
            indeterminate: !allChecked && someChecked,
            onclick: function (e) { e.stopPropagation(); },
            onchange: function () {
              th.prompts.forEach(function (p) { selectedMinedPromptKeys[p.promptKey] = threadCb.checked; });
              renderTreeResults(threads);
            }
          });

          var rightBadges = (th.threadCategories || []).slice(0, 2).map(function (tg) {
            return el(doc, 'span', {
              class: tg.kind === 'watchlist' ? 'tm-sl-badge-repeat' : 'tm-sl-badge-emerald',
              text: tg.label
            });
          });
          if (isMulti) {
            rightBadges.push(el(doc, 'span', { class: 'tm-sl-badge-repeat', text: th.prompts.length + ' prompts' }));
          }
          rightBadges.push(el(doc, 'span', { class: 'tm-sl-badge-ok', text: '📁 ' + th.folderLabel }));

          var cardChildren = [
            el(doc, 'div', { class: 'tm-sl-item-top' }, [
              el(doc, 'div', { style: { display: 'flex', alignItems: 'center', gap: '6px', flex: '1' } }, [
                threadCb,
                el(doc, 'div', {
                  style: { display: 'flex', alignItems: 'center', gap: '5px', cursor: 'pointer', flex: '1' },
                  onclick: function () { expandedMinedThreads[th.threadId] = !expandedMinedThreads[th.threadId]; renderTreeResults(threads); }
                }, [
                  el(doc, 'span', { style: { fontSize: '11px', color: '#94a3b8' }, text: isExpanded ? '▾' : '▸' }),
                  el(doc, 'strong', { style: { fontSize: '11.5px', color: '#7dd3fc' }, text: th.chatTitle })
                ])
              ]),
              el(doc, 'div', { style: { display: 'flex', alignItems: 'center', gap: '4px' } }, rightBadges)
            ])
          ];

          if (!isExpanded) {
            cardChildren.push(el(doc, 'div', {
              class: 'tm-sl-item-quote',
              style: { cursor: 'pointer' },
              text: th.prompts[0].rationaleSummary + (isMulti ? ' (+' + (th.prompts.length - 1) + ' more — click to expand)' : ''),
              onclick: function () { expandedMinedThreads[th.threadId] = true; renderTreeResults(threads); }
            }));
          } else {
            cardChildren.push(el(doc, 'div', { class: 'tm-sl-tree-children' }, th.prompts.map(function (pr, pIdx) {
              var ratSummaryArea = el(doc, 'textarea', {
                class: 'tm-sl-textarea',
                rows: 2,
                value: pr.rationaleSummary
              });
              var ctxInput = el(doc, 'input', {
                class: 'tm-sl-input',
                placeholder: 'Add extra rationale or story context, then click ↻ Regenerate...',
                value: pr.extraContext || ''
              });

              ratSummaryArea.onchange = function () {
                pr.rationaleSummary = ratSummaryArea.value.trim();
                state.minedRationalesMap[pr.promptKey] = { summary: pr.rationaleSummary, extraContext: ctxInput.value.trim(), updatedAt: Date.now() };
                engine.saveAllState();
              };
              ctxInput.onchange = function () {
                pr.extraContext = ctxInput.value.trim();
                state.minedRationalesMap[pr.promptKey] = { summary: ratSummaryArea.value.trim(), extraContext: pr.extraContext, updatedAt: Date.now() };
                engine.saveAllState();
              };

              var wBtn = el(doc, 'button', {
                type: 'button',
                class: 'tm-sl-mode-btn',
                text: '+ Watchlist',
                onclick: function () {
                  state.watchlist.unshift({
                    id: 'mined-' + Date.now() + '-' + pIdx,
                    phrase: pr.text.slice(0, 220),
                    rules: [pr.primaryCategory],
                    note: pr.rationaleSummary,
                    strikes: 1,
                    tokens: engine.tokenize(pr.text),
                    pattern: engine.detectStructuralPattern(pr.text),
                    lastSeen: Date.now()
                  });
                  engine.invalidateScanCache();
                  engine.saveAllState();
                  engine.updateToolbarBadge();
                  wBtn.textContent = '✓ Saved';
                  wBtn.disabled = true;
                }
              });

              var rBtn = el(doc, 'button', {
                type: 'button',
                class: 'tm-sl-mode-btn',
                text: '+ Rule',
                onclick: function () {
                  state.customRules.unshift({
                    id: 'mined-rule-' + Date.now() + '-' + pIdx,
                    name: pr.text.slice(0, 48) + (pr.text.length > 48 ? '…' : ''),
                    category: pr.primaryCategory,
                    origin: 'custom',
                    enabled: true,
                    createdAt: Date.now(),
                    guidance: pr.rationaleSummary
                  });
                  engine.invalidateScanCache();
                  engine.saveAllState();
                  rBtn.textContent = '✓ Added';
                  rBtn.disabled = true;
                }
              });

              return el(doc, 'div', { class: 'tm-sl-tree-prompt' }, [
                el(doc, 'div', { class: 'tm-sl-item-top' }, [
                  el(doc, 'label', {
                    style: { display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer', fontSize: '11px', color: '#cbd5e1' }
                  }, [
                    el(doc, 'input', {
                      type: 'checkbox',
                      checked: !!selectedMinedPromptKeys[pr.promptKey],
                      onchange: function (e) { selectedMinedPromptKeys[pr.promptKey] = e.target.checked; renderTreeResults(threads); }
                    }),
                    el(doc, 'span', { text: 'Turn #' + pr.msgIndex + ' • ' }),
                    el(doc, 'span', { class: pr.primaryKind === 'watchlist' ? 'tm-sl-badge-repeat' : 'tm-sl-badge-emerald', text: pr.primaryCategory })
                  ]),
                  el(doc, 'div', { style: { display: 'flex', gap: '4px' } }, [wBtn, rBtn])
                ]),
                el(doc, 'div', { class: 'tm-sl-rationale-box' }, [
                  el(doc, 'div', { class: 'tm-sl-rationale-label' }, [
                    el(doc, 'span', { text: '💡 Flagged Rationale & Summary (Saved)' }),
                    el(doc, 'div', { style: { display: 'flex', gap: '4px' } }, [
                      el(doc, 'button', {
                        type: 'button',
                        class: 'tm-sl-mode-btn',
                        text: '↻ Regenerate',
                        onclick: function () {
                          var extra = ctxInput.value.trim();
                          var fresh = analyzeMinedPromptRationale(pr.text, pr.prevAiText, extra);
                          pr.rationaleSummary = fresh.summary;
                          pr.extraContext = extra;
                          ratSummaryArea.value = fresh.summary;
                          state.minedRationalesMap[pr.promptKey] = { summary: fresh.summary, extraContext: extra, updatedAt: Date.now() };
                          engine.saveAllState();
                        }
                      }),
                      el(doc, 'button', {
                        type: 'button',
                        class: 'tm-sl-mode-btn',
                        style: { color: '#7dd3fc' },
                        text: '📋 Send to Prompt',
                        onclick: function () {
                          var extra = ctxInput.value.trim();
                          engine.insertIntoPrompt(
                            'Mined Craft Correction & Rationale [' + pr.primaryCategory + ']:\n' +
                            '- Summary: ' + ratSummaryArea.value.trim() + '\n' +
                            (extra ? '- Additional Context: ' + extra + '\n' : '') +
                            '- Original Correction Prompt: "' + pr.text + '"'
                          );
                        }
                      })
                    ])
                  ]),
                  ratSummaryArea,
                  ctxInput
                ]),
                el(doc, 'div', {
                  class: 'tm-sl-item-body-click',
                  onclick: function () { navigateToMinedPrompt(th.threadId, pr.text); try { window.focus(); } catch (e) {} }
                }, [
                  el(doc, 'div', { class: 'tm-sl-item-quote', text: '"' + pr.text + '"' }),
                  el(doc, 'div', { class: 'tm-sl-jump-hint', text: '↗ Click to go & highlight prompt' })
                ])
              ]);
            })));
          }

          resultsWrap.appendChild(el(doc, 'div', { class: 'tm-sl-item origin-custom' }, cardChildren));
        });

        var selectedPrompts = [];
        threads.forEach(function (th) {
          th.prompts.forEach(function (pr) {
            if (selectedMinedPromptKeys[pr.promptKey]) selectedPrompts.push({ thread: th, prompt: pr });
          });
        });

        if (selectedPrompts.length > 0) {
          foot.style.display = 'flex';
          foot.innerHTML = '';
          foot.appendChild(el(doc, 'button', {
            type: 'button',
            class: 'tm-sl-pop-btn warn',
            text: '+ Watchlist (' + selectedPrompts.length + ')',
            onclick: function () {
              selectedPrompts.forEach(function (sp, idx) {
                state.watchlist.unshift({
                  id: 'mined-' + Date.now() + '-' + idx,
                  phrase: sp.prompt.text.slice(0, 220),
                  rules: [sp.prompt.primaryCategory],
                  note: sp.prompt.rationaleSummary,
                  strikes: 1,
                  tokens: engine.tokenize(sp.prompt.text),
                  pattern: engine.detectStructuralPattern(sp.prompt.text),
                  lastSeen: Date.now()
                });
              });
              selectedMinedPromptKeys = {};
              engine.invalidateScanCache();
              engine.saveAllState();
              engine.updateToolbarBadge();
              renderTreeResults(threads);
            }
          }));
          foot.appendChild(el(doc, 'button', {
            type: 'button',
            class: 'tm-sl-pop-btn audit',
            text: '📋 Load Selected + Rationales (' + selectedPrompts.length + ')',
            onclick: function () {
              var lines = selectedPrompts.map(function (sp) {
                return '- [' + sp.prompt.primaryCategory + '] ' + sp.prompt.rationaleSummary + ' (Prompt: "' + sp.prompt.text.slice(0, 160) + '")';
              });
              engine.insertIntoPrompt('Mined Craft Corrections & Rationales to Apply:\n' + lines.join('\n'));
            }
          }));
        } else {
          foot.style.display = 'none';
        }
      }

      function runMine(populateDropdowns, forceFresh) {
        resultsWrap.textContent = 'Mining follow-up corrections & generating rationales...';
        var selectedFolderId = folderSelect.value || '__ALL__';
        var selectedCat = ruleTagSelect.value || '__ALL__';
        mineThreadsGrouped(state.mineScope, selectedFolderId, filterInput.value.trim(), selectedCat, forceFresh, function (res) {
          if (populateDropdowns) {
            var prevVal = folderSelect.value;
            folderSelect.innerHTML = '';
            folderSelect.appendChild(el(doc, 'option', { value: '__ALL__', text: 'All Folders (' + res.folders.length + ' folders)' }));
            res.folders.forEach(function (fObj) {
              folderSelect.appendChild(el(doc, 'option', { value: fObj.id, text: '📁 ' + fObj.label + ' (' + fObj.chatCount + ' chats)' }));
            });
            if (prevVal) folderSelect.value = prevVal;

            var prevTag = ruleTagSelect.value;
            ruleTagSelect.innerHTML = '';
            ruleTagSelect.appendChild(el(doc, 'option', { value: '__ALL__', text: 'Primary Focus: All (' + res.detectedCategories.length + ')' }));
            res.detectedCategories.forEach(function (tgName) {
              ruleTagSelect.appendChild(el(doc, 'option', { value: tgName, text: tgName }));
            });
            if (prevTag) ruleTagSelect.value = prevTag;
          }
          renderTreeResults(res.threads);
        });
      }

      btnScopeFolders.onclick = function () {
        state.mineScope = 'folders';
        engine.saveJSON(KEYS.mineScope, state.mineScope);
        btnScopeFolders.classList.add('active');
        btnScopeCurrent.classList.remove('active');
        folderSelect.style.display = 'block';
        renameFolderBtn.style.display = 'inline-block';
        runMine(true, false);
      };
      btnScopeCurrent.onclick = function () {
        state.mineScope = 'current';
        engine.saveJSON(KEYS.mineScope, state.mineScope);
        btnScopeCurrent.classList.add('active');
        btnScopeFolders.classList.remove('active');
        folderSelect.style.display = 'none';
        renameFolderBtn.style.display = 'none';
        runMine(false, false);
      };
      renameFolderBtn.onclick = function () {
        var fid = folderSelect.value;
        if (!fid || fid === '__ALL__' || fid === 'Unfiled') {
          alert('Select a specific folder from the dropdown first to set its readable name.');
          return;
        }
        var currentLabel = state.folderAliases[fid] || '';
        var nextName = prompt('Enter a human-readable name for folder ID "' + fid + '":', currentLabel);
        if (nextName !== null) {
          if (nextName.trim()) state.folderAliases[fid] = nextName.trim();
          else delete state.folderAliases[fid];
          engine.saveAllState();
          runMine(true, false);
        }
      };
      mineBtn.onclick = function () { mineMetaCache.expiresAt = 0; runMine(true, true); };
      folderSelect.onchange = function () { runMine(false, false); };
      ruleTagSelect.onchange = function () { runMine(false, false); };
      filterInput.onkeydown = function (e) { if (e.key === 'Enter') runMine(false, false); };

      runMine(true, false);
    }

    /* =====================================================================
       TAB 5: GUIDELINES & SYSTEM INSTRUCTIONS UPDATE BUILDER
       Turns flagged offences, examples & mined rationales into agent training
       ===================================================================== */
    var guideBuilderSelected = {};
    var guideHideCovered = true;
    var guideModelFilter = '__ALL__';

    function renderGuidelinesBuilderTab(doc, subbar, body, foot) {
      subbar.style.display = 'flex';
      subbar.innerHTML = '';
      body.innerHTML = '';
      foot.style.display = 'flex';
      foot.innerHTML = '';

      var liveOffences = engine.getCachedThreadScan(false) || [];
      var modelCountsByRule = {};
      var allDetectedModels = {};
      liveOffences.forEach(function (off) {
        var rKey = off.ruleId || off.category || off.title;
        if (!modelCountsByRule[rKey]) modelCountsByRule[rKey] = {};
        (off.occurrences || []).forEach(function (occ) {
          if (occ.modelName) {
            allDetectedModels[occ.modelName] = true;
            modelCountsByRule[rKey][occ.modelName] = (modelCountsByRule[rKey][occ.modelName] || 0) + 1;
          }
        });
      });

      var hideCoveredBtn = el(doc, 'button', {
        type: 'button',
        class: 'tm-sl-btn' + (guideHideCovered ? ' active' : ''),
        text: guideHideCovered ? '✨ Showing New Only' : '📋 Showing All Rules',
        onclick: function () {
          guideHideCovered = !guideHideCovered;
          engine.renderAllTargets();
        }
      });

      var modelSelect = el(doc, 'select', {
        class: 'tm-sl-select',
        style: { maxWidth: '190px' },
        onchange: function () {
          guideModelFilter = modelSelect.value;
          engine.renderAllTargets();
        }
      }, [el(doc, 'option', { value: '__ALL__', text: 'All Models (All Sources)' })]);

      Object.keys(allDetectedModels).forEach(function (mName) {
        var opt = el(doc, 'option', { value: mName, text: '🤖 ' + mName });
        if (guideModelFilter === mName) opt.selected = true;
        modelSelect.appendChild(opt);
      });

      subbar.appendChild(hideCoveredBtn);
      subbar.appendChild(modelSelect);

      var statusBanner = el(doc, 'div', {
        style: { fontSize: '11px', color: '#a1a1aa', marginBottom: '6px' },
        text: 'Comparing your flagged offences, examples & mined rationales against active Guidelines...'
      });
      body.appendChild(statusBanner);

      var listWrap = el(doc, 'div', { style: { display: 'flex', flexDirection: 'column', gap: '6px' } });
      var previewArea = el(doc, 'textarea', {
        class: 'tm-sl-textarea',
        style: { minHeight: '130px', marginTop: '8px', fontFamily: 'ui-monospace, Consolas, monospace', fontSize: '11px' },
        placeholder: 'Select items above to generate a copy-ready System Instructions / Guidelines update block...'
      });
      body.appendChild(listWrap);
      body.appendChild(el(doc, 'div', {
        style: { fontSize: '11px', fontWeight: '700', color: '#7dd3fc', marginTop: '8px' },
        text: 'Editable System Instructions / Guidelines Update Preview:'
      }));
      body.appendChild(previewArea);

      engine.getEffectiveSystemAndGuidelines(function (sysText, guideText) {
        var existingCombined = ((sysText || '') + '\n' + (guideText || '')).toLowerCase();
        var candidates = [];
        var seenNorm = {};

        function pushCandidate(item) {
          var norm = (item.title + '::' + (item.phrase || item.ruleText || '')).toLowerCase().slice(0, 90);
          if (seenNorm[norm]) return;
          seenNorm[norm] = true;

          var needle = (item.phrase || item.title || '').toLowerCase().trim();
          var alreadyCovered = needle.length >= 4 && existingCombined.indexOf(needle) !== -1;
          item.alreadyCovered = alreadyCovered;

          if (!Object.prototype.hasOwnProperty.call(guideBuilderSelected, item.id)) {
            guideBuilderSelected[item.id] = !alreadyCovered && (item.strikes >= 2 || item.source === 'thread' || item.source === 'mined');
          }
          candidates.push(item);
        }

        /* 1. Repeat & active Watchlist items */
        (state.watchlist || []).slice().sort(function (a, b) {
          return (b.strikes || 1) - (a.strikes || 1);
        }).forEach(function (w) {
          var ruleName = (w.rules && w.rules[0]) || w.rule || 'Style Rule';
          var badExs = engine.getExamplesForRule(ruleName);
          var okExs = engine.getAllowedForRule ? engine.getAllowedForRule(ruleName) : [];
          pushCandidate({
            id: 'wl::' + w.id,
            source: 'watchlist',
            sourceBadge: 'Watchlist' + ((w.strikes || 1) > 1 ? ' (x' + w.strikes + ')' : ''),
            title: ruleName,
            phrase: w.phrase || '',
            ruleText: w.note || ('Avoid phrasing like "' + (w.phrase || '') + '".'),
            badExample: (badExs[0] && badExs[0].text) || w.phrase || '',
            okExample: (okExs[0] && okExs[0].text) || '',
            strikes: w.strikes || 1,
            models: modelCountsByRule[ruleName] || {}
          });
        });

        /* 2. Active offences detected in current thread */
        liveOffences.forEach(function (off) {
          var rKey = off.ruleId || off.category || off.title;
          var badExs = engine.getExamplesForRule(rKey).concat(engine.getExamplesForRule(off.category));
          var okExs = engine.getAllowedForRule ? engine.getAllowedForRule(rKey).concat(engine.getAllowedForRule(off.category)) : [];
          pushCandidate({
            id: 'th::' + off.key,
            source: 'thread',
            sourceBadge: 'Active Thread (' + off.count + 'x)',
            title: off.title,
            phrase: off.snippet || '',
            ruleText: off.guidance || ('Avoid ' + off.title),
            badExample: (badExs[0] && badExs[0].text) || (off.occurrences && off.occurrences[0] && off.occurrences[0].context) || off.snippet || '',
            okExample: (okExs[0] && okExs[0].text) || '',
            strikes: off.count || 1,
            models: modelCountsByRule[rKey] || {}
          });
        });

        /* 3. Saved Mined Correction Rationales */
        var ratMap = state.minedRationalesMap || {};
        Object.keys(ratMap).forEach(function (pk, idx) {
          var rec = ratMap[pk];
          if (!rec || !rec.summary) return;
          pushCandidate({
            id: 'mine::' + idx + '::' + pk.slice(0, 24),
            source: 'mined',
            sourceBadge: 'Mined Rationale',
            title: 'Mined Craft Correction',
            phrase: '',
            ruleText: rec.summary + (rec.extraContext ? (' (' + rec.extraContext + ')') : ''),
            badExample: '',
            okExample: '',
            strikes: 2,
            models: {}
          });
        });

        var filtered = candidates.filter(function (c) {
          if (guideHideCovered && c.alreadyCovered) return false;
          if (guideModelFilter !== '__ALL__') {
            return !!(c.models && c.models[guideModelFilter]);
          }
          return true;
        });

        var newCount = candidates.filter(function (c) { return !c.alreadyCovered; }).length;
        statusBanner.textContent =
          'Found ' + candidates.length + ' candidate rules (' + newCount + ' appear NEW vs. your current System Instructions & Guidelines).';

        function buildMarkdownBlock() {
          var chosen = filtered.filter(function (c) { return guideBuilderSelected[c.id]; });
          if (!chosen.length) return '';
          var headerTitle = guideModelFilter !== '__ALL__'
            ? ('### Story Style & Craft Guardrails (Observed on ' + guideModelFilter + ')')
            : '### Story Style & Craft Guardrails (Updated from Review)';
          var lines = [headerTitle, ''];
          chosen.forEach(function (c, i) {
            lines.push((i + 1) + '. **' + c.title + '**: ' + c.ruleText);
            if (c.badExample) lines.push('   - *Avoid:* "' + String(c.badExample).replace(/\s+/g, ' ').slice(0, 180) + '"');
            if (c.okExample) lines.push('   - *Acceptable exception:* "' + String(c.okExample).replace(/\s+/g, ' ').slice(0, 180) + '"');
          });
          return lines.join('\n');
        }

        function syncPreview() {
          previewArea.value = buildMarkdownBlock();
        }

        listWrap.innerHTML = '';
        if (!filtered.length) {
          listWrap.appendChild(el(doc, 'div', {
            class: 'tm-sl-card',
            style: { color: '#a1a1aa', fontSize: '11.5px' },
            text: 'No matching rules for this filter. Try switching to "Showing All Rules" or flagging a few AI offences first.'
          }));
        } else {
          filtered.forEach(function (c) {
            var modelTags = Object.keys(c.models || {}).map(function (m) {
              return '🤖 ' + m.replace(/^[^:]+:\s*/, '').slice(0, 18) + ' (' + c.models[m] + 'x)';
            });
            var cb = el(doc, 'input', {
              type: 'checkbox',
              checked: !!guideBuilderSelected[c.id],
              onchange: function () {
                guideBuilderSelected[c.id] = cb.checked;
                syncPreview();
              }
            });
            var card = el(doc, 'div', { class: 'tm-sl-card', style: { padding: '7px 9px' } }, [
              el(doc, 'div', { style: { display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' } }, [
                cb,
                el(doc, 'strong', { style: { fontSize: '11.5px' }, text: c.title }),
                el(doc, 'span', {
                  class: c.alreadyCovered ? 'tm-sl-badge' : 'tm-sl-badge-emerald',
                  text: c.alreadyCovered ? '✓ In Guidelines' : '✨ NEW'
                }),
                el(doc, 'span', { class: 'tm-sl-badge', text: c.sourceBadge })
              ].concat(modelTags.map(function (mt) {
                return el(doc, 'span', { class: 'tm-sl-badge', style: { color: '#c7d2fe' }, text: mt });
              }))),
              el(doc, 'div', { style: { fontSize: '11px', color: '#d4d4d8', marginTop: '4px' }, text: c.ruleText }),
              c.badExample ? el(doc, 'div', { style: { fontSize: '10.5px', color: '#fca5a5', marginTop: '2px' }, text: 'Don\'t: "' + String(c.badExample).slice(0, 140) + '"' }) : null,
              c.okExample ? el(doc, 'div', { style: { fontSize: '10.5px', color: '#6ee7b7', marginTop: '2px' }, text: 'Okay: "' + String(c.okExample).slice(0, 140) + '"' }) : null
            ]);
            listWrap.appendChild(card);
          });
        }

        syncPreview();

        foot.innerHTML = '';
        foot.appendChild(el(doc, 'button', {
          type: 'button',
          class: 'tm-sl-btn',
          text: 'Select All',
          onclick: function () {
            filtered.forEach(function (c) { guideBuilderSelected[c.id] = true; });
            engine.renderAllTargets();
          }
        }));
        foot.appendChild(el(doc, 'button', {
          type: 'button',
          class: 'tm-sl-btn emerald',
          text: '📋 Copy Markdown Block',
          onclick: function () {
            var txt = previewArea.value.trim();
            if (!txt) { alert('Select at least one rule first.'); return; }
            if (navigator.clipboard && navigator.clipboard.writeText) {
              navigator.clipboard.writeText(txt).then(function () {
                if (window.TMCore) window.TMCore.showToast('📋 Copied Guidelines Markdown — ready to paste into Agent settings!', 3000);
              }).catch(function () {
                previewArea.select();
                document.execCommand('copy');
              });
            } else {
              previewArea.select();
              document.execCommand('copy');
            }
          }
        }));
        foot.appendChild(el(doc, 'button', {
          type: 'button',
          class: 'tm-sl-btn primary',
          text: '🤖 Draft Merged Update in Chat',
          title: 'Asks the AI to cleanly merge these new guardrails into your existing System Instructions / Guidelines without duplicates',
          onclick: function () {
            var txt = previewArea.value.trim();
            if (!txt) { alert('Select at least one rule first.'); return; }
            var promptText =
              'Please review the new writing guardrails below (compiled from real flagged AI offences and approved exceptions) and draft a clean, concise update to merge into my Agent System Instructions / Writing Guidelines.\n' +
              'Keep rules crisp, avoid duplicating anything already covered, and preserve any "Acceptable exception" notes so the model does not over-correct:\n\n' +
              txt;
            engine.insertIntoPrompt(promptText);
            if (window.TMCore) window.TMCore.showToast('🤖 Loaded Guidelines Update prompt into composer!', 2800);
          }
        }));
      });
    }

    /* --- Register All 4 Studio, Miner & Guidelines Tabs into TMStyleEngine --- */
    engine.registerTab({
      id: 'rules',
      label: 'Rules & Watchlist',
      render: renderRulesTab
    });

    engine.registerTab({
      id: 'examples',
      getLabel: function () {
        var vCount = engine.getTotalUniqueExampleCount();
        var aCount = engine.getTotalUniqueAllowedCount ? engine.getTotalUniqueAllowedCount() : 0;
        return '📌 Examples (' + vCount + (aCount ? ' / ✅' + aCount : '') + ')';
      },
      render: renderExamplesTab
    });

    engine.registerTab({
      id: 'mine',
      label: 'Mine Threads',
      render: renderMineTab
    });

    engine.registerTab({
      id: 'guidelines',
      label: '📤 Guidelines',
      render: renderGuidelinesBuilderTab
    });
  }

  /* --- Load-Order Independent Mounting --- */
  if (window.TMStyleEngine) {
    initStudioAndMiner(window.TMStyleEngine);
  } else {
    var pollCount = 0;
    var pollTimer = setInterval(function () {
      if (window.TMStyleEngine) {
        clearInterval(pollTimer);
        initStudioAndMiner(window.TMStyleEngine);
      } else if (++pollCount > 80) {
        clearInterval(pollTimer);
      }
    }, 100);
  }
})();