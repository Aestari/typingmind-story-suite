(function () {
  'use strict';

  if (window.location.search.indexOf('tm_safe=1') !== -1 || localStorage.getItem('tm_ext_disable') === '1') {
    return;
  }

  var KEYS = {
    watchlist: 'tm_style_watchlist_v20',
    customRules: 'tm_style_custom_rules_v20',
    sysExtracted: 'tm_style_sys_extracted_v20',
    ruleExamples: 'tm_style_rule_examples_v20',
    ruleAllowed: 'tm_style_rule_allowed_v21',
    ruleStates: 'tm_style_rule_states_v20',
    typeOverrides: 'tm_style_type_overrides_v20',
    occAssign: 'tm_style_occ_assign_v20',
    offenceCollapsed: 'tm_style_offence_collapsed_v20',
    activeGuideId: 'tm_style_active_guide_id_v20',
    agentGuideMap: 'tm_style_agent_guide_map_v20',
    templates: 'tm_style_templates_v20',
    folderAliases: 'tm_style_folder_aliases_v20',
    minedRationales: 'tm_style_mined_rationales_v20',
    collapsedBoxes: 'tm_style_collapsed_boxes_v20',
    mode: 'tm_style_linter_view_mode_v20',
    sidebarWidth: 'tm_style_sidebar_width_v20',
    scope: 'tm_style_linter_scope_v20',
    patchMode: 'tm_style_patch_mode_v21',
    mineScope: 'tm_style_mine_scope_v20',
    winCols: 'tm_style_win_cols_v20'
  };

  var LEGACY_KEYS = {
    watchlist: ['tm_style_watchlist_v19', 'tm_style_watchlist_v18', 'tm_style_watchlist_v17'],
    customRules: ['tm_style_custom_rules_v19', 'tm_style_custom_rules_v18', 'tm_style_custom_rules_v17'],
    sysExtracted: ['tm_style_sys_extracted_v19', 'tm_style_sys_extracted_v18', 'tm_style_sys_extracted_v17'],
    ruleExamples: ['tm_style_rule_examples_v19', 'tm_style_rule_examples_v18', 'tm_style_rule_examples_v17'],
    ruleStates: ['tm_style_rule_states_v19', 'tm_style_rule_states_v18', 'tm_style_rule_states_v17'],
    typeOverrides: ['tm_style_type_overrides_v19', 'tm_style_type_overrides_v18'],
    occAssign: ['tm_style_occ_assign_v19', 'tm_style_occ_assign_v18'],
    offenceCollapsed: ['tm_style_offence_collapsed_v19', 'tm_style_offence_collapsed_v18'],
    activeGuideId: ['tm_style_active_guide_id_v19', 'tm_style_active_guide_id_v18'],
    agentGuideMap: ['tm_style_agent_guide_map_v19', 'tm_style_agent_guide_map_v18'],
    templates: ['tm_style_templates_v19', 'tm_style_templates_v18'],
    folderAliases: ['tm_style_folder_aliases_v19', 'tm_style_folder_aliases_v18'],
    minedRationales: ['tm_style_mined_rationales_v19', 'tm_style_mined_rationales_v18'],
    collapsedBoxes: ['tm_style_collapsed_boxes_v19'],
    mode: ['tm_style_linter_view_mode_v19'],
    scope: ['tm_style_linter_scope_v19'],
    mineScope: ['tm_style_mine_scope_v19'],
    winCols: ['tm_style_win_cols_v19']
  };

  var CHANNEL_NAME = 'tm_style_linter_sync_v20';
  var IDB_DOC_STORE = 'tm_style_linter_docs_v16';
  var STYLE_ID = 'tm-ext-stylelinter-style';
  var POPOVER_ID = 'tm-ext-stylelinter-popover';
  var PATCH_QUEUE_TRAY_ID = 'tm-sl-patch-queue-tray';
  var DRAWER_ID = 'tm-ext-stylelinter-drawer';
  var TOOLBAR_BTN_ID = 'tm-ext-stylelinter-toolbar-btn';
  var MOBILE_NOTE_BTN_ID = 'tm-ext-stylelinter-mobilenote-btn';
  var MOBILE_PEEK_BTN_ID = 'tm-ext-stylelinter-mobilepeek-btn';

  var MIN_SIDEBAR_WIDTH = 300;
  var DEFAULT_SIDEBAR_WIDTH = 460;

  var DEFAULT_CATEGORIES = [
    'Negation & Scaffolding',
    'Meta & Distancing Tells',
    'Clinical / Vague Language',
    'Play-by-Play Tracking',
    'Declarative Obviousness',
    'Dialogue & Voice',
    'Observer / X-Ray POV',
    'Physical Continuity'
  ];

  var EDITORIAL_PRINCIPLES = [
    {
      name: 'Negation & Scaffolding',
      summary: 'Circling around edits, building scaffolding around changes, writing "not-X" instead of just Y, repeatedly confirming the same mechanism, or adjacent redundant sentences.'
    },
    {
      name: 'Meta & Distancing Tells',
      summary: 'Character self-commentary on identity/confusion, narrator editorializing, false dramatic line breaks, distancing phrases ("somehow," "for some reason," "found himself"), filter verbs, or author tells breaking unbroken character perspective.'
    },
    {
      name: 'Clinical / Vague Language',
      summary: 'Clinical or euphemistic terms ("anatomical structures," "glands activate," generic "wetness") instead of concrete, explicit sensory and anatomical language.'
    },
    {
      name: 'Play-by-Play Tracking',
      summary: 'Numerical tracking during transformation (8→7→6→5, height/size countdowns), listing every incremental stage instead of flowing in scene time.'
    },
    {
      name: 'Declarative Obviousness',
      summary: 'Stating what is already clear, obvious transitions ("it transforms"), body parts "learning," overly meta character awareness, or bracketed stage directions.'
    },
    {
      name: 'Dialogue & Voice',
      summary: 'Dialogue too polished or literary when read aloud, clustering similar vocal beats too close together, or comic-specific vocalizations.'
    },
    {
      name: 'Observer / X-Ray POV',
      summary: 'Describing internal anatomy forming or rearranging when the narrator/POV cannot see it—X-ray vision instead of external or directly felt cues.'
    },
    {
      name: 'Physical Continuity',
      summary: 'Magical unexplained clothing shifts, discrete arousal "activation" instead of continuous physical progression, or distribution imbalance where one detail hijacks the scene.'
    }
  ];

  var BUILTIN_RULES = [
    {
      id: 'rule-ed-intensity',
      name: 'Restricted Intensity Modifiers',
      category: 'Clinical / Vague Language',
      craftTag: 'Mechanical Tripwire',
      origin: 'builtin',
      tier: 2,
      regex: /\b(?:obscene|obscenely|impossibly|absolutely|utterly|unimaginably)\b/gi,
      guidance: 'Replace generic intensity crutches ("obscene," "impossibly," "absolutely," "utterly") with concrete physical escalation.'
    },
    {
      id: 'rule-ed-metaphor',
      name: 'Prohibited Metaphor Crutches',
      category: 'Clinical / Vague Language',
      craftTag: 'Mechanical Tripwire',
      origin: 'builtin',
      tier: 2,
      regex: /\b(?:(?:pulsing|rolling|crashing|endless)\s+waves|waves\s+of\s+(?:pleasure|heat|arousal|growth|sensation|change|euphoria)|symphony\s+of|tapestry\s+of|chorus\s+of\s+sensations?)\b/gi,
      guidance: 'Cut AI default metaphors ("waves of pleasure," "pulsing waves," "symphony/tapestry/chorus of") unless thematically justified.'
    },
    {
      id: 'rule-ed-clinical',
      name: 'Clinical / Empty Abstractions',
      category: 'Clinical / Vague Language',
      craftTag: 'Mechanical Tripwire',
      origin: 'builtin',
      tier: 2,
      regex: /\b(?:anatomical structures?|internal structures?|glands?\s+activat(?:e|ed|ing)|physiological manifestations?|biological restructuring|different configuration|feminine configuration|developed real shape|indescribable sensation|beyond (?:words|description|understanding|measure)|pulsed with transformation|her\s+feminine\s+(?:core|folds|center)|his\s+manhood|ministrations)\b/gi,
      guidance: 'Replace clinical/vague abstractions ("internal structures," "configuration," "pulsed with transformation") with direct explicit sensory language.'
    },
    {
      id: 'rule-ed-negation',
      name: 'Negation, Scaffolding & State Lists',
      category: 'Negation & Scaffolding',
      craftTag: 'Mechanical Tripwire',
      conceptGroup: 'negation_cadence',
      origin: 'builtin',
      tier: 2,
      regex: /(?:\bNot\s+[a-z]+[^.!?]{0,36}[.!?]\s+Not\s+[a-z]+[^.!?]{0,36}[.!?]\s+But\b|\bnot\s+(?:a|an|the|just|merely|quite)\s+[a-z\s]{2,26},\s+but\s+(?:a|an|the|rather)\b|\b(?:it\s+wasn't|not)\s+[a-z]+\s*(?:—|-|,)\s*it\s+was\b|\bstill\s+[a-z]+,\s+still\s+[a-z]+\b|\bremained\s+[a-z]+,\s+remained\s+[a-z]+\b|\b(?:rather than|instead of)\s+(?:fear|horror|panic|pain|resisting|fighting)\b)/gi,
      guidance: 'State what IS directly—avoid "Not X, but Y" scaffolding, "still X, still Y" state-listing, and "rather than [emotion A]" author framing.'
    },
    {
      id: 'rule-ed-meta',
      name: 'Meta, Writerly & Distancing Tells',
      category: 'Meta & Distancing Tells',
      craftTag: 'Mechanical Tripwire',
      origin: 'builtin',
      tier: 2,
      regex: /(?:\b(?:somehow|for some reason|oddly enough|strangely|couldn't help but|impossible to ignore|unmistakably|undeniably|needless to say|born knowing|comes naturally to)\b|\bthe kind of\s+[a-z\s]{2,24}\s+that\s+(?:came|comes|only)\b|\b(?:he|she|they)\s+found\s+(?:himself|herself|themselves)\b|\b(?:he|she|they)\s+couldn't explain why\b|\b(?:or\s+whoever\s+(?:he|she|they)\s+(?:was|were)|what remained of (?:himself|herself)|when had (?:that|those|it)\s+(?:formed|grown|happened))\b|^(?:Now I'll create|Here is (?:the|an) (?:expanded|revised|updated)|I'll (?:read|create|write|expand)\b)[^\n]{0,120})/gim,
      guidance: 'Keep unbroken character perspective & constraint invisibility—cut AI preambles, writerly phrasing ("the kind of X that"), distancing tells ("somehow," "found himself"), and identity commentary.'
    },
    {
      id: 'rule-ed-playbyplay',
      name: 'Play-by-Play Countdowns',
      category: 'Play-by-Play Tracking',
      craftTag: 'Mechanical Tripwire',
      origin: 'builtin',
      tier: 2,
      regex: /(?:\b[A-F]-cup,\s*[A-F]-cup\b|\b\d+\s*(?:→|->|to)\s*\d+\s*(?:→|->|to)\s*\d+\b|\b(?:inch by inch|millimeter by millimeter|centimeter by centimeter|stage (?:one|two|three|1|2|3))\b|\bfrom\s+\d+['’]\d+["”]?\s+to\s+\d+['’]\d+["”]?\s+to\s+\d+['’]\d+)/gi,
      guidance: 'Avoid play-by-play numerical/cup-size countdowns ("A-cup, B-cup", "inch by inch"); let changes flow organically in scene time.'
    },
    {
      id: 'rule-ed-shortpara',
      name: '1–3 Word Dramatic Standalone Lines',
      category: 'Declarative Obviousness',
      craftTag: 'Mechanical Tripwire',
      origin: 'builtin',
      tier: 2,
      regex: /(?:^|\n\n)(?![#>*\-"“'\[])([A-Z][a-z']+(?:\s+[A-Za-z']+){0,2}[.!?])(?=\n\n)/g,
      guidance: 'Avoid 1–3 word standalone paragraphs used for false dramatic emphasis (e.g., "One more thrust.", "A wet pop.")—integrate them into full paragraphs.'
    },
    {
      id: 'rule-ed-pronoun',
      name: 'Pronoun Cascades & Banned Defaults',
      category: 'Meta & Distancing Tells',
      craftTag: 'Mechanical Tripwire',
      origin: 'builtin',
      tier: 2,
      regex: /(?:\b(?:Her|His|He|She|I'm|You're)—(?:his|her|she|he|you're|we're)\??—|\bMarcus\b)/g,
      guidance: 'Mark pronoun shifts cleanly at thresholds (no "Her—his?—" or "I\'m—you\'re—we\'re—" cascades), and never use the banned default name "Marcus".'
    },
    {
      id: 'rule-ed-xray',
      name: 'Observer / X-Ray POV & Continuity',
      category: 'Observer / X-Ray POV',
      craftTag: 'Mechanical Tripwire',
      origin: 'builtin',
      tier: 2,
      regex: /\b(?:fallopian tubes?|ovaries\s+settling|internal\s+(?:organs?|anatomy)\s+(?:shift|shifted|rearrang|form)|bones?\s+(?:rearrang|reshap|reconfigur|dissolv)(?:ed|ing)\s+(?:beneath|inside|within)|pelvis\s+(?:flared|widened|reshaped)\s+internally|vocal\s+cords?\s+(?:thinned|shortened|tightened)|arousal\s+(?:activat(?:ed|ing)|switched\s+on)|(?:clothes?|shirt|pants|jeans|dress|fabric)\s+(?:magically|seamlessly|instantly)\s+(?:shift|shifted|morph|morphed))\b/gi,
      guidance: 'Eliminate X-ray narration of invisible internal organs ("fallopian tubes", "ovaries settling") and discrete arousal activation—render directly felt cues.'
    }
  ];

  var DEFAULT_WATCHLIST = [
    {
      id: 'preset-staccato',
      phrase: 'Not hard. Not violent. But insistent, irresistible',
      rules: ['Negation & Scaffolding'],
      conceptGroup: 'negation_cadence',
      tier: 2,
      source: 'preset',
      note: 'Negation triplet scaffolding ("Not X. Not Y. But Z.") — state what IS directly.',
      strikes: 2,
      tokens: ['not', 'hard', 'violent', 'but', 'insistent', 'irresistible'],
      pattern: 'negation_triplet',
      lastSeen: Date.now()
    }
  ];

  /* --- Compact DOM Builder Helper --- */
  function el(doc, tag, props, children) {
    if (typeof doc === 'string') {
      children = props;
      props = tag;
      tag = doc;
      doc = document;
    }
    var node = doc.createElement(tag);
    if (props) {
      Object.keys(props).forEach(function (k) {
        var v = props[k];
        if (v === undefined || v === null) return;
        if (k === 'class' || k === 'className') node.className = v;
        else if (k === 'text') node.textContent = v;
        else if (k === 'html') node.innerHTML = v;
        else if (k === 'style' && typeof v === 'object') Object.assign(node.style, v);
        else if (k === 'style') node.setAttribute('style', v);
        else if (k === 'dataset' && typeof v === 'object') {
          Object.keys(v).forEach(function (dk) { node.dataset[dk] = v[dk]; });
        } else if (k.indexOf('on') === 0 && typeof v === 'function') {
          node[k] = v;
        } else if (k in node && k !== 'list' && k !== 'form') {
          node[k] = v;
        } else {
          node.setAttribute(k, v);
        }
      });
    }
    if (children !== undefined && children !== null) {
      (Array.isArray(children) ? children : [children]).forEach(function (c) {
        if (c === undefined || c === null || c === false) return;
        node.appendChild(typeof c === 'string' || typeof c === 'number' ? doc.createTextNode(String(c)) : c);
      });
    }
    return node;
  }

  /* --- Persistence & Hydration --- */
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

  function loadState(prop, fallback) {
    var key = KEYS[prop];
    var current = loadJSON(key, null);
    if (current !== null) return current;
    var leg = LEGACY_KEYS[prop] || [];
    for (var i = 0; i < leg.length; i++) {
      var old = loadJSON(leg[i], null);
      if (old !== null) { saveJSON(key, old); return old; }
    }
    return fallback;
  }

  function serializeRules(rules) {
    return (rules || []).map(function (r) {
      var copy = {};
      Object.keys(r).forEach(function (k) {
        if (k === 'regex' || k === '_compiledRx') return;
        copy[k] = r[k];
      });
      if (r.regex instanceof RegExp) {
        copy.regexSource = r.regex.source;
        copy.regexFlags = r.regex.flags;
      } else if (r.regexSource) {
        copy.regexSource = r.regexSource;
        copy.regexFlags = r.regexFlags || 'gi';
      }
      return copy;
    });
  }

  function hydrateRules(rawList) {
    return (rawList || []).map(function (r) {
      if (!r) return r;
      if (r.regexSource && !(r.regex instanceof RegExp)) {
        try { r.regex = new RegExp(r.regexSource, r.regexFlags || 'gi'); } catch (e) {}
      }
      return r;
    });
  }

  function getCompiledRegex(rule) {
    if (!rule) return null;
    if (rule._compiledRx instanceof RegExp) {
      rule._compiledRx.lastIndex = 0;
      return rule._compiledRx;
    }
    if (rule.regex instanceof RegExp) {
      rule._compiledRx = new RegExp(rule.regex.source, rule.regex.flags);
      return rule._compiledRx;
    }
    if (rule.regexSource) {
      try {
        rule._compiledRx = new RegExp(rule.regexSource, rule.regexFlags || 'gi');
        return rule._compiledRx;
      } catch (e) {}
    }
    return null;
  }

  function clampSidebarWidth(w) {
    var maxAllowed = Math.max(MIN_SIDEBAR_WIDTH, Math.floor(window.innerWidth * 0.65));
    return Math.min(Math.max(w || DEFAULT_SIDEBAR_WIDTH, MIN_SIDEBAR_WIDTH), maxAllowed);
  }

  var state = {
    watchlist: loadState('watchlist', DEFAULT_WATCHLIST.slice()),
    customRules: hydrateRules(loadState('customRules', [])),
    sysExtractedRules: hydrateRules(loadState('sysExtracted', [])),
    ruleExamplesMap: loadState('ruleExamples', {}),
    ruleAllowedMap: loadState('ruleAllowed', {}),
    ruleStates: loadState('ruleStates', {}),
    overridesByOffenceType: loadState('typeOverrides', {}),
    occurrenceFixAssignments: loadState('occAssign', {}),
    offenceCollapsedMap: loadState('offenceCollapsed', {}),
    activeGuidelineId: loadState('activeGuideId', ''),
    agentToGuidelineMap: loadState('agentGuideMap', {}),
    savedTemplates: loadState('templates', []),
    folderAliases: loadState('folderAliases', {}),
    minedRationalesMap: loadState('minedRationales', {}),
    collapsedBoxes: loadState('collapsedBoxes', { templates: true, sysguide: false, io: true, combined: false }),
    viewMode: loadState('mode', 'popover'),
    sidebarWidth: clampSidebarWidth(parseInt(loadState('sidebarWidth', DEFAULT_SIDEBAR_WIDTH), 10)),
    scanScope: loadState('scope', 'all'),
    patchMode: loadState('patchMode', 'line'),
    mineScope: loadState('mineScope', 'folders'),
    winCols: loadState('winCols', 'auto'),
    activeTab: 'linter',
    catcherTierFilter: 'all', // 'all' | '1' | '2' | '3'
    catcherSortMode: loadJSON('tm_style_catcher_sort_v1', 'severity'), // 'severity' | 'tier'
    savedSystemText: '',
    savedGuidelinesText: '',
    detectedAgentLabel: '',
    detectedSystemTitle: '',
    detectedGuidelineDocName: '',
    detectedGuidelineSource: 'none', // 'agent' | 'manual' | 'none'
    savedSystemAgentKey: '',
    agentDocCacheMap: {}, // agentKey -> { blobId, name, text, cachedAt }
    lastStorageDiagnostic: null,
    savedGuidelinesLibrary: [],
    idbLoadedReady: false
  };

  var expandedOffenceGroups = {};
  var expandedEarlierDupesByGroup = {};
  var showAllDuplicateTurnsGlobal = false;
  var checkedOccurrences = {};
  var draggedOccState = null;
  var currentSelectionText = '';
  var currentSelectionTurnIdx = -1;
  var currentSelectionParagraphText = '';
  var currentSelectionContextText = '';
  var popoutWin = null;
  var syncChannel = null;
  var registeredTabs = {};
  var extraSyncListeners = [];
  var idbLoadInFlight = false;
  var isPeekHighlightsActive = false;

  var isResizingSidebar = false;
  var sidebarResizeRaf = false;
  var pendingSidebarX = 0;

  var lastScanCache = { dirty: true, scope: null, offences: [], totalTurns: 0, timestamp: 0 };
  var storeCache = { data: null, expiresAt: 0 };

  function syncSidebarWidthVar() {
    var w = clampSidebarWidth(state.sidebarWidth);
    document.documentElement.style.setProperty('--tm-sl-w', w + 'px');
  }

  function invalidateScanCache() {
    lastScanCache.dirty = true;
  }

  function getCachedThreadScan(forceRescan) {
    if (forceRescan || lastScanCache.dirty || lastScanCache.scope !== state.scanScope) {
      var scanRes = scanCurrentThread();
      lastScanCache.offences = scanRes.offences;
      lastScanCache.totalTurns = scanRes.totalTurns;
      lastScanCache.scope = state.scanScope;
      lastScanCache.dirty = false;
      lastScanCache.timestamp = Date.now();
    }
    return lastScanCache.offences;
  }

  function getOverridesForType(offenceKey) {
    if (!Array.isArray(state.overridesByOffenceType[offenceKey]) || state.overridesByOffenceType[offenceKey].length === 0) {
      state.overridesByOffenceType[offenceKey] = [{ id: offenceKey + ':ovr-1', text: '' }];
    }
    return state.overridesByOffenceType[offenceKey];
  }

  /* --- Lazy IndexedDB Document Storage --- */
  function openLinterDB(cb) {
    if (!window.indexedDB) { cb(null); return; }
    try {
      var req = window.indexedDB.open(IDB_DOC_STORE, 1);
      req.onupgradeneeded = function (e) {
        var db = e.target.result;
        if (!db.objectStoreNames.contains('docs')) db.createObjectStore('docs');
      };
      req.onsuccess = function (e) { cb(e.target.result); };
      req.onerror = function () { cb(null); };
    } catch (e) { cb(null); }
  }

  function saveLargeDocsToIDB() {
    if (!state.idbLoadedReady) return;
    openLinterDB(function (db) {
      if (!db) return;
      try {
        var tx = db.transaction('docs', 'readwrite');
        var store = tx.objectStore('docs');
        store.put(state.savedSystemText || '', 'system_instructions');
        store.put(state.savedGuidelinesText || '', 'guidelines_doc');
        store.put(state.detectedGuidelineDocName || '', 'guidelines_doc_name');
        store.put(state.savedGuidelinesLibrary || [], 'guidelines_library');
        store.put(state.agentDocCacheMap || {}, 'agent_doc_cache');
        store.put(serializeRules(state.sysExtractedRules) || [], 'sys_extracted_rules');
      } catch (e) {}
    });
  }

  function loadLargeDocsFromIDB(cb) {
    if (state.idbLoadedReady) { if (cb) cb(); return; }
    if (idbLoadInFlight) { if (cb) setTimeout(function () { loadLargeDocsFromIDB(cb); }, 120); return; }
    idbLoadInFlight = true;

    openLinterDB(function (db) {
      if (!db) { state.idbLoadedReady = true; idbLoadInFlight = false; if (cb) cb(); return; }
      try {
        var tx = db.transaction('docs', 'readonly');
        var store = tx.objectStore('docs');
        var r1 = store.get('system_instructions');
        var r2 = store.get('guidelines_doc');
        var r3 = store.get('guidelines_doc_name');
        var r4 = store.get('sys_extracted_rules');
        var r5 = store.get('guidelines_library');
        var r6 = store.get('agent_doc_cache');
        tx.oncomplete = function () {
          if (typeof r1.result === 'string' && r1.result) state.savedSystemText = r1.result;
          if (Array.isArray(r5.result)) state.savedGuidelinesLibrary = r5.result;
          if (r6.result && typeof r6.result === 'object') state.agentDocCacheMap = r6.result;
          if (state.activeGuidelineId && state.savedGuidelinesLibrary.length) {
            var foundG = state.savedGuidelinesLibrary.find(function (g) { return g.id === state.activeGuidelineId; });
            if (foundG) {
              state.savedGuidelinesText = foundG.content || '';
              state.detectedGuidelineDocName = foundG.name || '';
            }
          }
          if (!state.savedGuidelinesText && typeof r2.result === 'string' && r2.result) state.savedGuidelinesText = r2.result;
          if (!state.detectedGuidelineDocName && typeof r3.result === 'string' && r3.result) state.detectedGuidelineDocName = r3.result;
          if (Array.isArray(r4.result) && r4.result.length) {
            state.sysExtractedRules = hydrateRules(r4.result);
          }
          state.idbLoadedReady = true;
          idbLoadInFlight = false;
          invalidateScanCache();
          if (cb) cb();
        };
        tx.onerror = function () { state.idbLoadedReady = true; idbLoadInFlight = false; if (cb) cb(); };
      } catch (e) { state.idbLoadedReady = true; idbLoadInFlight = false; if (cb) cb(); }
    });
  }

  function saveAllState() {
    saveJSON(KEYS.watchlist, state.watchlist);
    saveJSON(KEYS.customRules, serializeRules(state.customRules));
    saveJSON(KEYS.sysExtracted, serializeRules(state.sysExtractedRules));
    saveJSON(KEYS.ruleExamples, state.ruleExamplesMap);
    saveJSON(KEYS.ruleAllowed, state.ruleAllowedMap);
    saveJSON(KEYS.ruleStates, state.ruleStates);
    saveJSON(KEYS.typeOverrides, state.overridesByOffenceType);
    saveJSON(KEYS.occAssign, state.occurrenceFixAssignments);
    saveJSON(KEYS.offenceCollapsed, state.offenceCollapsedMap);
    saveJSON(KEYS.activeGuideId, state.activeGuidelineId);
    saveJSON(KEYS.agentGuideMap, state.agentToGuidelineMap);
    saveJSON(KEYS.templates, state.savedTemplates);
    saveJSON(KEYS.folderAliases, state.folderAliases);
    saveJSON(KEYS.minedRationales, state.minedRationalesMap);
    saveJSON(KEYS.collapsedBoxes, state.collapsedBoxes);
    saveLargeDocsToIDB();
    broadcastSync('state_updated');
  }

  function reloadFromStorage() {
    state.watchlist = loadJSON(KEYS.watchlist, []);
    state.customRules = hydrateRules(loadJSON(KEYS.customRules, []));
    state.sysExtractedRules = hydrateRules(loadJSON(KEYS.sysExtracted, []));
    state.ruleExamplesMap = loadJSON(KEYS.ruleExamples, {});
    state.ruleAllowedMap = loadJSON(KEYS.ruleAllowed, {});
    state.ruleStates = loadJSON(KEYS.ruleStates, {});
    state.overridesByOffenceType = loadJSON(KEYS.typeOverrides, {});
    state.occurrenceFixAssignments = loadJSON(KEYS.occAssign, {});
    state.offenceCollapsedMap = loadJSON(KEYS.offenceCollapsed, {});
    state.savedTemplates = loadJSON(KEYS.templates, []);
    state.folderAliases = loadJSON(KEYS.folderAliases, {});
    state.minedRationalesMap = loadJSON(KEYS.minedRationales, {});
  }

  try {
    if (window.BroadcastChannel) {
      syncChannel = new BroadcastChannel(CHANNEL_NAME);
      syncChannel.onmessage = function (ev) {
        if (!ev || !ev.data) return;
        if (ev.data.type === 'state_updated') {
          reloadFromStorage();
          invalidateScanCache();
          state.idbLoadedReady = false;
          loadLargeDocsFromIDB(function () {
            renderAllTargets();
            updateToolbarBadge();
            extraSyncListeners.forEach(function (fn) { try { fn(); } catch (e) {} });
          });
        } else if (ev.data.type === 'insert_prompt' && ev.data.text) {
          insertIntoPrompt(ev.data.text);
        } else if (ev.data.type === 'jump_to_occurrence' && ev.data.occUid) {
          jumpToOccurrenceInThread(ev.data.occUid, ev.data.snippet, ev.data.occurrenceIndex || 0);
        }
      };
    }
  } catch (e) {}

  function broadcastSync(type, extra) {
    var payload = { type: type };
    if (extra) Object.keys(extra).forEach(function (k) { payload[k] = extra[k]; });
    try { if (syncChannel) syncChannel.postMessage(payload); } catch (e) {}
    renderPopout();
    extraSyncListeners.forEach(function (fn) { try { fn(); } catch (e) {} });
  }

  function getWatchlistTier(item) {
    if (!item) return 3;
    if (item.tier === 1 || item.tier === 2 || item.tier === 3) return item.tier;
    if (item.source === 'miner' || item.source === 'promoted' || item.source === 'preset') return 2;
    if ((item.id || '').indexOf('mined') === 0 || (item.id || '').indexOf('wl-sys-') === 0 || (item.id || '').indexOf('wl-term-') === 0) return 2;
    if ((item.strikes || 1) >= 2) return 2;
    return 3;
  }

  function getRuleTier(rule) {
    if (!rule) return 2;
    if (rule.docSource === 'guideline' || rule.origin === 'guideline' || rule.origin === 'system') return 1;
    if (rule.tier === 1 || rule.tier === 2 || rule.tier === 3) return rule.tier;
    return 2;
  }

  function getOffenceTier(off) {
    if (!off) return 2;
    if (off.tier === 1 || off.tier === 2 || off.tier === 3) return off.tier;
    if (off.origin === 'guideline' || off.origin === 'system') return 1;
    if (off.origin === 'watchlist') return 3;
    return 2;
  }

  function tierMeta(tier) {
    if (tier === 1) return { num: 1, short: '🔴 T1', label: 'T1: Guidelines', cls: 'tm-sl-tier-1' };
    if (tier === 2) return { num: 2, short: '🟠 T2', label: 'T2: Frequent', cls: 'tm-sl-tier-2' };
    return { num: 3, short: '🟡 T3', label: 'T3: Flagged', cls: 'tm-sl-tier-3' };
  }

  function extractDocTitleFromText(text, fallback) {
    var raw = String(text || '').trim();
    if (!raw) return fallback || '';
    var lines = raw.split(/\r?\n/);
    for (var i = 0; i < Math.min(lines.length, 8); i++) {
      var l = lines[i].trim();
      if (!l || /^[=\-_]{4,}$/.test(l)) continue;
      var cleaned = l.replace(/^#+\s*/, '').replace(/^\*\*|\*\*$/g, '').trim();
      if (cleaned.length >= 4 && cleaned.length <= 130) return cleaned;
    }
    return fallback || '';
  }

  function computeOffenceSeverity(off) {
    if (!off) return { rank: 2, key: 'prohibited', badge: '🚫 Prohibited', cls: 'tm-sl-sev-hard' };
    var tier = getOffenceTier(off);
    var mode = off.ruleMode || '';
    /* 1. Personal Grievances / Custom Explicit Flags (Tier 3 Not This, user custom rules like "wetness", or personal hard watchlist flags) */
    if (off.origin === 'custom' || (off.origin === 'watchlist' && (tier === 3 || (mode !== 'cap' && mode !== 'contextual')))) {
      return { rank: 1, key: 'personal', badge: '⭐ Personal', cls: 'tm-sl-sev-personal' };
    }
    /* 2. Hard Bans / Prohibited Rules / Double Offences */
    if (off.isDoubleOffence || mode === 'hard' || (!mode && off.origin !== 'watchlist' && tier <= 2)) {
      return { rank: 2, key: 'prohibited', badge: '🚫 Prohibited', cls: 'tm-sl-sev-hard' };
    }
    /* 3. Overuse / Frequency Caps */
    if (mode === 'cap') {
      return { rank: 3, key: 'overuse', badge: '📊 Overuse', cls: 'tm-sl-sev-cap' };
    }
    /* 4. Contextual / Lesser "Avoid" Rules */
    if (mode === 'contextual') {
      return { rank: 4, key: 'contextual', badge: '🎭 Contextual', cls: 'tm-sl-sev-ctx' };
    }
    return { rank: 2, key: 'prohibited', badge: '🚫 Prohibited', cls: 'tm-sl-sev-hard' };
  }

  function setWatchlistItemTier(itemId, newTier) {
    var target = state.watchlist.find(function (w) { return w && w.id === itemId; });
    if (!target) return false;
    target.tier = newTier;
    if (newTier === 2) target.source = 'promoted';
    invalidateScanCache();
    saveAllState();
    renderAllTargets(true);
    updateToolbarBadge();
    return true;
  }

  var DISMISSED_CHAT_KEY = 'tm_style_dismissed_chat_v1';

  function getCurrentChatIdForDismiss() {
    if (window.TMCore && typeof window.TMCore.getChatKey === 'function') return window.TMCore.getChatKey();
    return (window.location.hash || window.location.pathname || 'default-chat').slice(0, 120);
  }

  function getDismissedMapForCurrentChat() {
    var all = loadJSON(DISMISSED_CHAT_KEY, {});
    return all[getCurrentChatIdForDismiss()] || {};
  }

  function dismissOffenceInCurrentChat(offKey) {
    if (!offKey) return;
    var all = loadJSON(DISMISSED_CHAT_KEY, {});
    var ck = getCurrentChatIdForDismiss();
    if (!all[ck]) all[ck] = {};
    all[ck][offKey] = true;
    saveJSON(DISMISSED_CHAT_KEY, all);
    removeHighlightForOffence(offKey);
    invalidateScanCache();
    renderAllTargets(true);
    updateToolbarBadge();
  }

  function restoreDismissedInCurrentChat() {
    var all = loadJSON(DISMISSED_CHAT_KEY, {});
    var ck = getCurrentChatIdForDismiss();
    delete all[ck];
    saveJSON(DISMISSED_CHAT_KEY, all);
    invalidateScanCache();
    renderAllTargets(true);
    updateToolbarBadge();
  }

  /* Strict whole-word boundary check so "soft" never matches "softening" and "formed" never matches "transformed"/"half-formed" */
  function hasCleanWordBoundaries(text, start, end) {
    if (!text || start < 0 || end > text.length || end <= start) return false;
    var slice = text.slice(start, end);
    var startsWord = /^[A-Za-z0-9]/.test(slice);
    var endsWord = /[A-Za-z0-9]$/.test(slice);
    if (startsWord && start > 0) {
      var prevCh = text.charAt(start - 1);
      if (/[A-Za-z0-9'-]/.test(prevCh)) return false;
    }
    if (endsWord && end < text.length) {
      var nextCh = text.charAt(end);
      if (/[A-Za-z0-9'-]/.test(nextCh)) return false;
    }
    return true;
  }

  function isExcludedByRuleContext(rule, matchedSlice, sentenceCtx) {
    if (!rule || !Array.isArray(rule.excludePhrases) || !rule.excludePhrases.length) return false;
    var lowCtx = (sentenceCtx || matchedSlice || '').toLowerCase();
    for (var i = 0; i < rule.excludePhrases.length; i++) {
      var ex = String(rule.excludePhrases[i] || '').trim().toLowerCase();
      if (ex && lowCtx.indexOf(ex) !== -1) return true;
    }
    return false;
  }

  function pickExcessOccurrencesForCard(off, visibleOccs) {
    if (!visibleOccs || !visibleOccs.length) return;
    /* Clear existing ticks on this card first */
    (off.occurrences || []).forEach(function (o) { delete checkedOccurrences[o.uid]; });
    if (visibleOccs.length <= 1) return;

    /* Keep 1 well-spaced natural occurrence (or 2 if >= 6 total across multiple turns), tick clustered/excess repeats! */
    var keepCount = visibleOccs.length >= 6 ? 2 : 1;
    var keptIndices = {};
    keptIndices[0] = true;
    if (keepCount >= 2) {
      var midIdx = Math.floor(visibleOccs.length / 2);
      keptIndices[midIdx] = true;
    }
    visibleOccs.forEach(function (occ, idx) {
      if (!keptIndices[idx]) checkedOccurrences[occ.uid] = true;
    });
    renderAllTargets();
  }

  function getActiveAgentKey() {
    return (state.detectedAgentLabel || '').toLowerCase().trim();
  }

  function isRuleEnabled(rule) {
    return Object.prototype.hasOwnProperty.call(state.ruleStates, rule.id)
      ? state.ruleStates[rule.id] !== false
      : rule.enabled !== false;
  }

  function getAllMonitoredRuleList() {
    return BUILTIN_RULES.concat(state.customRules).concat(state.sysExtractedRules);
  }

  function getAllCategories() {
    var set = {};
    DEFAULT_CATEGORIES.forEach(function (c) { set[c] = true; });
    state.customRules.forEach(function (r) { if (r.category) set[r.category] = true; });
    state.sysExtractedRules.forEach(function (r) { if (r.category) set[r.category] = true; });
    state.watchlist.forEach(function (w) {
      (w.rules || [w.rule]).forEach(function (r) { if (r) set[r] = true; });
    });
    return Object.keys(set);
  }

  /* --- Violation Examples & Allowed Non-Examples Helpers --- */
  function getExamplesForRule(ruleOrCategoryKey) {
    return Array.isArray(state.ruleExamplesMap[ruleOrCategoryKey]) ? state.ruleExamplesMap[ruleOrCategoryKey] : [];
  }

  function getAllowedForRule(ruleOrCategoryKey) {
    return Array.isArray(state.ruleAllowedMap[ruleOrCategoryKey]) ? state.ruleAllowedMap[ruleOrCategoryKey] : [];
  }

  function getTotalUniqueExampleCount() {
    var seen = {};
    var count = 0;
    Object.keys(state.ruleExamplesMap).forEach(function (k) {
      (state.ruleExamplesMap[k] || []).forEach(function (ex) {
        if (!ex || !ex.text) return;
        var sig = k + '::' + ex.text.slice(0, 60).toLowerCase();
        if (!seen[sig]) { seen[sig] = true; count++; }
      });
    });
    return count;
  }

  function getTotalUniqueAllowedCount() {
    var seen = {};
    var count = 0;
    Object.keys(state.ruleAllowedMap).forEach(function (k) {
      (state.ruleAllowedMap[k] || []).forEach(function (ex) {
        if (!ex || !ex.text) return;
        var sig = k + '::' + ex.text.slice(0, 60).toLowerCase();
        if (!seen[sig]) { seen[sig] = true; count++; }
      });
    });
    return count;
  }

  function attachExampleToTarget(targetKey, snippetText, sourceLabel) {
    var clean = (snippetText || '').trim();
    if (!clean || !targetKey) return false;
    if (!Array.isArray(state.ruleExamplesMap[targetKey])) state.ruleExamplesMap[targetKey] = [];

    var norm = clean.toLowerCase().slice(0, 80);
    if (state.ruleExamplesMap[targetKey].some(function (ex) { return (ex.text || '').toLowerCase().slice(0, 80) === norm; })) {
      return false;
    }

    state.ruleExamplesMap[targetKey].unshift({
      id: 'ex-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
      text: clean.slice(0, 600),
      addedAt: Date.now(),
      source: sourceLabel || 'Manual Highlight'
    });

    var allRules = state.customRules.concat(state.sysExtractedRules);
    for (var i = 0; i < allRules.length; i++) {
      var r = allRules[i];
      if (r.id === targetKey || r.category === targetKey || r.name === targetKey) {
        var corePhrase = clean.split(/[.!?\n]/)[0].trim().slice(0, 55);
        if (corePhrase.length >= 10) {
          var escaped = corePhrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          var existingRx = getCompiledRegex(r);
          if (!existingRx) {
            try { r.regex = new RegExp(escaped, 'gi'); r._compiledRx = null; } catch (e) {}
          } else if (existingRx.source.indexOf(escaped) === -1 && existingRx.source.length < 400) {
            try { r.regex = new RegExp(existingRx.source + '|' + escaped, 'gi'); r._compiledRx = null; } catch (e2) {}
          }
        }
      }
    }
    return true;
  }

  function attachAllowedNonExampleToTarget(targetKey, snippetText, contextText, sourceLabel) {
    var clean = (snippetText || '').trim();
    var ctx = (contextText || clean).trim();
    if (!clean || !targetKey) return false;
    if (!Array.isArray(state.ruleAllowedMap[targetKey])) state.ruleAllowedMap[targetKey] = [];

    var norm = ctx.toLowerCase().slice(0, 100);
    if (state.ruleAllowedMap[targetKey].some(function (ex) { return (ex.context || ex.text || '').toLowerCase().slice(0, 100) === norm; })) {
      return false;
    }

    state.ruleAllowedMap[targetKey].unshift({
      id: 'allow-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
      text: clean.slice(0, 260),
      context: ctx.slice(0, 400),
      tokens: tokenize(ctx),
      addedAt: Date.now(),
      source: sourceLabel || 'Approved Non-Example'
    });
    return true;
  }

  function addViolationExampleToCategories(categoriesList, snippetText, sourceLabel) {
    var addedCount = 0;
    (categoriesList || []).forEach(function (cat) {
      if (!cat) return;
      if (attachExampleToTarget(cat, snippetText, sourceLabel)) addedCount++;
      getAllMonitoredRuleList().forEach(function (r) {
        if (r.category === cat || r.name === cat) attachExampleToTarget(r.id, snippetText, sourceLabel);
      });
    });

    var existingMatch = findWatchlistMatch(snippetText);
    if (existingMatch) {
      existingMatch.entry.strikes = (existingMatch.entry.strikes || 1) + 1;
      existingMatch.entry.lastSeen = Date.now();
    } else if (categoriesList && categoriesList.length) {
      state.watchlist.unshift({
        id: 'wl-' + Date.now(),
        phrase: snippetText.slice(0, 260),
        rules: categoriesList.slice(),
        note: 'Trained violation example (' + (sourceLabel || 'Highlight') + ')',
        strikes: 1,
        tokens: tokenize(snippetText),
        pattern: detectStructuralPattern(snippetText),
        lastSeen: Date.now()
      });
    }

    invalidateScanCache();
    saveAllState();
    renderAllTargets(true);
    updateToolbarBadge();
    return addedCount;
  }

  function addAllowedNonExampleToCategories(categoriesList, snippetText, contextText, sourceLabel) {
    var addedCount = 0;
    (categoriesList || []).forEach(function (cat) {
      if (!cat) return;
      if (attachAllowedNonExampleToTarget(cat, snippetText, contextText, sourceLabel)) addedCount++;
      getAllMonitoredRuleList().forEach(function (r) {
        if (r.category === cat || r.name === cat || r.id === cat) {
          attachAllowedNonExampleToTarget(r.id, snippetText, contextText, sourceLabel);
        }
      });
    });
    invalidateScanCache();
    saveAllState();
    renderAllTargets(true);
    updateToolbarBadge();
    return addedCount;
  }

  function isMatchSuppressedByAllowedExamples(ruleOrCategoryKeys, matchText, surroundingContext, ruleObj) {
    var ctx = (surroundingContext || matchText || '').trim();
    var ctxLower = ctx.toLowerCase();
    var matchLower = (matchText || '').trim().toLowerCase();

    if (ruleObj && ruleObj.skipDialogueBreaks) {
      if (/["\u201d]—|—["\u201c]/.test(ctx) && !/—[^—"\n]{12,65}—/.test(ctx)) {
        return true;
      }
    }

    var ctxTokens = tokenize(ctx);
    for (var k = 0; k < ruleOrCategoryKeys.length; k++) {
      var key = ruleOrCategoryKeys[k];
      if (!key) continue;
      var list = state.ruleAllowedMap[key];
      if (!Array.isArray(list) || !list.length) continue;

      for (var i = 0; i < list.length; i++) {
        var entry = list[i];
        var allowedCtx = (entry.context || entry.text || '').trim().toLowerCase();
        var allowedText = (entry.text || '').trim().toLowerCase();
        if (!allowedCtx) continue;

        if (ctxLower.indexOf(allowedCtx) !== -1 || allowedCtx.indexOf(ctxLower) !== -1) return true;
        if (allowedText.length >= 12 && matchLower === allowedText && ctxTokens.length > 0) {
          var simSamePhrase = jaccardSimilarity(ctxTokens, entry.tokens || tokenize(allowedCtx));
          if (simSamePhrase >= 0.45) return true;
        }
        if (ctxTokens.length >= 3) {
          var sim = jaccardSimilarity(ctxTokens, entry.tokens || tokenize(allowedCtx));
          if (sim >= 0.55) return true;
        }
      }
    }
    return false;
  }

  /* --- Shared Stylesheet (Wider Drag-Resizable Desktop Popup + Mobile Half-Screen Sheet) --- */
  var sharedCSS = [
    '#' + TOOLBAR_BTN_ID + ', #' + MOBILE_NOTE_BTN_ID + ', #' + MOBILE_PEEK_BTN_ID + ' { position: fixed; height: 32px; padding: 0 8px; border-radius: 8px; background: #18181b; border: 1px solid rgba(255,255,255,0.22); color: #e4e4e7; font-size: 11.5px; font-weight: 600; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; gap: 4px; z-index: 60; box-shadow: 0 2px 8px rgba(0,0,0,0.45); transition: background-color 0.15s, border-color 0.15s; white-space: nowrap; }',
    '#tm-core-composer-dock #' + TOOLBAR_BTN_ID + ', #tm-core-composer-dock #' + MOBILE_NOTE_BTN_ID + ', #tm-core-composer-dock #' + MOBILE_PEEK_BTN_ID + ' { position: static !important; top: auto !important; left: auto !important; right: auto !important; bottom: auto !important; height: 30px; box-shadow: none; display: inline-flex !important; }',
    '#' + TOOLBAR_BTN_ID + ':hover { background: #27272a; border-color: rgba(255,255,255,0.35); }',
    '#' + MOBILE_NOTE_BTN_ID + ' { border-color: rgba(248, 113, 113, 0.55); color: #fca5a5; display: none; }',
    '#' + MOBILE_NOTE_BTN_ID + ':hover, #' + MOBILE_NOTE_BTN_ID + ':active { background: rgba(239, 68, 68, 0.26); }',
    '#' + MOBILE_PEEK_BTN_ID + ' { border-color: rgba(56, 189, 248, 0.45); color: #7dd3fc; display: none; }',
    '#' + MOBILE_PEEK_BTN_ID + '.active { background: rgba(56, 189, 248, 0.24); border-color: #38bdf8; color: #e0f2fe; }',

    '#' + POPOVER_ID + ' { position: fixed; z-index: 10025; display: none; flex-direction: column; gap: 8px; background: #18181b; border: 1px solid rgba(255,255,255,0.24); border-radius: 10px; padding: 10px 12px; box-shadow: 0 12px 32px rgba(0,0,0,0.72); color: #e4e4e7; font-family: inherit; font-size: 12px; width: 640px; min-width: 420px; min-height: 52px; max-width: calc(100vw - 24px); max-height: calc(100vh - 72px); box-sizing: border-box; resize: both; overflow: auto; }',
    '#' + POPOVER_ID + '.mobile-sheet { left: 0 !important; right: 0 !important; bottom: 0 !important; top: auto !important; width: 100vw !important; min-width: 100vw !important; max-width: 100vw !important; height: auto; max-height: 78vh; resize: none; border-radius: 14px 14px 0 0; border-left: none; border-right: none; border-bottom: none; border-top: 1px solid rgba(255,255,255,0.25); padding: 10px 12px 14px 12px; box-shadow: 0 -10px 30px rgba(0,0,0,0.75); }',

    '.tm-sl-pop-row { display: flex; align-items: center; gap: 5px; flex-wrap: wrap; }',
    '.tm-sl-pop-row.between { justify-content: space-between; }',
    '.tm-sl-pop-btn { display: inline-flex; align-items: center; gap: 4px; padding: 5px 8px; border-radius: 7px; border: 1px solid rgba(255,255,255,0.16); background: #27272a; color: #f4f4f5; font-size: 11px; font-weight: 500; cursor: pointer; white-space: nowrap; }',
    '.tm-sl-pop-btn:hover { background: #3f3f46; }',
    '.tm-sl-pop-btn.active { background: #3f3f46; border-color: rgba(255,255,255,0.38); }',
    '.tm-sl-pop-btn.warn { border-color: rgba(248, 113, 113, 0.45); color: #fca5a5; }',
    '.tm-sl-pop-btn.warn:hover { background: rgba(239, 68, 68, 0.22); }',
    '.tm-sl-pop-btn.audit { border-color: rgba(56, 189, 248, 0.45); color: #7dd3fc; }',
    '.tm-sl-pop-btn.audit:hover { background: rgba(56, 189, 248, 0.2); }',
    '.tm-sl-pop-btn.violet { border-color: rgba(167, 139, 250, 0.45); color: #c4b5fd; }',
    '.tm-sl-pop-btn.violet:hover { background: rgba(139, 92, 246, 0.2); }',
    '.tm-sl-pop-btn.emerald { border-color: rgba(52, 211, 153, 0.45); color: #6ee7b7; }',
    '.tm-sl-pop-btn.emerald:hover { background: rgba(16, 185, 129, 0.2); }',
    '.tm-sl-pop-btn.amber { border-color: rgba(251, 191, 36, 0.48); color: #fcd34d; background: rgba(245, 158, 11, 0.12); }',
    '.tm-sl-pop-btn.amber:hover { background: rgba(245, 158, 11, 0.22); }',
    '.tm-sl-mode-btn { padding: 3px 7px; border-radius: 6px; border: 1px solid rgba(255,255,255,0.14); background: #27272a; color: #a1a1aa; font-size: 10.5px; font-weight: 600; cursor: pointer; }',
    '.tm-sl-mode-btn:hover { color: #f4f4f5; background: #3f3f46; }',
    '.tm-sl-mode-btn.active { background: rgba(56, 189, 248, 0.16); border-color: rgba(56, 189, 248, 0.45); color: #7dd3fc; }',
    '.tm-sl-close-x { background: transparent; border: none; color: #a1a1aa; font-size: 15px; line-height: 1; cursor: pointer; padding: 2px 6px; border-radius: 5px; }',
    '.tm-sl-close-x:hover { color: #fff; background: rgba(255,255,255,0.1); }',
    '.tm-sl-pop-panel { display: none; flex-direction: column; gap: 7px; padding-top: 7px; border-top: 1px solid rgba(255,255,255,0.12); flex: 1 1 auto; }',
    '.tm-sl-pop-panel.open { display: flex; }',
    '.tm-sl-select, .tm-sl-input, .tm-sl-textarea { width: 100%; padding: 5px 8px; border-radius: 6px; border: 1px solid rgba(255,255,255,0.2); background: #111113; color: #e4e4e7; font-size: 11.5px; box-sizing: border-box; font-family: inherit; }',
    '.tm-sl-textarea { resize: vertical; line-height: 1.4; }',
    '.tm-sl-rule-pills { display: flex; flex-wrap: wrap; gap: 5px; max-height: 175px; overflow-y: auto; padding: 2px 0; }',
    '.tm-sl-pill { display: inline-flex; align-items: center; gap: 4px; padding: 3px 8px; border-radius: 6px; border: 1px solid rgba(255,255,255,0.16); background: #27272a; color: #d4d4d8; font-size: 11px; cursor: pointer; user-select: none; }',
    '.tm-sl-pill.checked { background: rgba(56, 189, 248, 0.18); border-color: rgba(56, 189, 248, 0.5); color: #7dd3fc; }',
    '.tm-sl-pill.auto { border-color: rgba(248, 113, 113, 0.5); background: rgba(239, 68, 68, 0.18); color: #fca5a5; }',

    '.tm-sl-badge-repeat { display: inline-block; padding: 2px 5px; border-radius: 5px; background: rgba(239, 68, 68, 0.22); border: 1px solid rgba(248, 113, 113, 0.5); color: #fca5a5; font-size: 9.5px; font-weight: 700; letter-spacing: 0.02em; }',
    '.tm-sl-badge-double { display: inline-block; padding: 2px 5px; border-radius: 5px; background: rgba(245, 158, 11, 0.22); border: 1px solid rgba(251, 191, 36, 0.55); color: #fcd34d; font-size: 9.5px; font-weight: 700; letter-spacing: 0.02em; }',
    '.tm-sl-badge-ok { display: inline-block; padding: 2px 5px; border-radius: 5px; background: rgba(56, 189, 248, 0.16); border: 1px solid rgba(56, 189, 248, 0.4); color: #7dd3fc; font-size: 9.5px; font-weight: 600; }',
    '.tm-sl-badge-violet { display: inline-block; padding: 2px 5px; border-radius: 5px; background: rgba(167, 139, 250, 0.18); border: 1px solid rgba(167, 139, 250, 0.45); color: #c4b5fd; font-size: 9.5px; font-weight: 600; }',
    '.tm-sl-badge-emerald { display: inline-block; padding: 2px 5px; border-radius: 5px; background: rgba(52, 211, 153, 0.16); border: 1px solid rgba(52, 211, 153, 0.42); color: #6ee7b7; font-size: 9.5px; font-weight: 600; }',
    '.tm-sl-tag-watchlist { padding: 2px 5px; border-radius: 5px; background: rgba(248, 113, 113, 0.18); border: 1px solid rgba(248, 113, 113, 0.45); color: #fca5a5; font-size: 9.5px; font-weight: 700; }',
    '.tm-sl-tag-system { padding: 2px 5px; border-radius: 5px; background: rgba(167, 139, 250, 0.18); border: 1px solid rgba(167, 139, 250, 0.45); color: #c4b5fd; font-size: 9.5px; font-weight: 700; }',
    '.tm-sl-tag-guideline { padding: 2px 5px; border-radius: 5px; background: rgba(56, 189, 248, 0.18); border: 1px solid rgba(56, 189, 248, 0.48); color: #7dd3fc; font-size: 9.5px; font-weight: 700; }',
    '.tm-sl-tag-custom { padding: 2px 5px; border-radius: 5px; background: rgba(52, 211, 153, 0.18); border: 1px solid rgba(52, 211, 153, 0.45); color: #6ee7b7; font-size: 9.5px; font-weight: 700; }',
    '.tm-sl-tag-builtin { padding: 2px 5px; border-radius: 5px; background: rgba(56, 189, 248, 0.16); border: 1px solid rgba(56, 189, 248, 0.4); color: #7dd3fc; font-size: 9.5px; font-weight: 600; }',

    '.tm-sl-tier-1 { padding: 2px 6px; border-radius: 5px; background: rgba(239, 68, 68, 0.2); border: 1px solid rgba(248, 113, 113, 0.55); color: #fca5a5; font-size: 9.5px; font-weight: 700; }',
    '.tm-sl-tier-2 { padding: 2px 6px; border-radius: 5px; background: rgba(245, 158, 11, 0.2); border: 1px solid rgba(251, 191, 36, 0.55); color: #fcd34d; font-size: 9.5px; font-weight: 700; }',
    '.tm-sl-tier-3 { padding: 2px 6px; border-radius: 5px; background: rgba(234, 179, 8, 0.16); border: 1px solid rgba(250, 204, 21, 0.48); color: #fef08a; font-size: 9.5px; font-weight: 700; }',
    '.tm-sl-sev-personal { padding: 2px 6px; border-radius: 5px; background: rgba(250, 204, 21, 0.22); border: 1px solid rgba(250, 204, 21, 0.55); color: #fef08a; font-size: 9.5px; font-weight: 700; }',
    '.tm-sl-sev-hard { padding: 2px 6px; border-radius: 5px; background: rgba(239, 68, 68, 0.18); border: 1px solid rgba(248, 113, 113, 0.48); color: #fca5a5; font-size: 9.5px; font-weight: 700; }',
    '.tm-sl-sev-cap { padding: 2px 6px; border-radius: 5px; background: rgba(56, 189, 248, 0.16); border: 1px solid rgba(56, 189, 248, 0.45); color: #7dd3fc; font-size: 9.5px; font-weight: 700; }',
    '.tm-sl-sev-ctx { padding: 2px 6px; border-radius: 5px; background: rgba(161, 161, 170, 0.14); border: 1px solid rgba(161, 161, 170, 0.36); color: #d4d4d8; font-size: 9.5px; font-weight: 600; }',
    '.tm-sl-item.tier-1 { border-left: 3px solid #f87171; }',
    '.tm-sl-item.tier-2 { border-left: 3px solid #f59e0b; }',
    '.tm-sl-item.tier-3 { border-left: 3px solid #eab308; }',
    '.tm-sl-tier-bar { display: flex; align-items: center; gap: 4px; padding: 6px 10px; background: #141418; border-bottom: 1px solid rgba(255,255,255,0.1); flex-wrap: wrap; }',
    '.tm-sl-tier-pill { padding: 3px 8px; border-radius: 6px; border: 1px solid rgba(255,255,255,0.14); background: #222227; color: #d4d4d8; font-size: 11px; font-weight: 600; cursor: pointer; }',
    '.tm-sl-tier-pill:hover { background: #303038; color: #fff; }',
    '.tm-sl-tier-pill.active { background: rgba(56, 189, 248, 0.2); border-color: rgba(56, 189, 248, 0.6); color: #bae6fd; }',
    '.tm-sl-lab-btn { padding: 4px 9px; border-radius: 6px; border: 1px solid rgba(167, 139, 250, 0.55); background: rgba(139, 92, 246, 0.22); color: #ddd6fe; font-size: 11px; font-weight: 700; cursor: pointer; display: inline-flex; align-items: center; gap: 4px; }',
    '.tm-sl-lab-btn:hover { background: rgba(139, 92, 246, 0.36); color: #fff; }',

    '.tm-sl-item.origin-watchlist { border-left: 3px solid #f87171; }',
    '.tm-sl-item.origin-system { border-left: 3px solid #a78bfa; }',
    '.tm-sl-item.origin-guideline { border-left: 3px solid #38bdf8; }',
    '.tm-sl-item.origin-custom { border-left: 3px solid #34d399; }',
    '.tm-sl-item.origin-builtin { border-left: 3px solid #38bdf8; }',
    '.tm-sl-item.double-offence { border-color: rgba(251, 191, 36, 0.6); }',

    '.tm-sl-audit-box { background: #111113; border: 1px solid rgba(255,255,255,0.12); border-radius: 7px; padding: 6px 8px; font-size: 11px; line-height: 1.4; color: #d4d4d8; max-height: 110px; overflow-y: auto; }',
    '.tm-sl-status-pill-row { display: flex; flex-wrap: wrap; gap: 4px; align-items: center; font-size: 10.5px; }',
    '.tm-sl-toast-banner { font-size: 10.5px; color: #6ee7b7; background: rgba(52, 211, 153, 0.12); border: 1px solid rgba(52, 211, 153, 0.35); border-radius: 6px; padding: 4px 7px; }',
    '.tm-sl-fix-line { font-size: 10.5px; line-height: 1.38; color: #cbd5e1; background: rgba(255,255,255,0.03); border-radius: 5px; padding: 4px 6px; }',

    '.tm-sl-tag-pool { display: flex; flex-wrap: wrap; gap: 4px; align-items: center; min-height: 22px; padding: 1px 0; border-radius: 6px; transition: background-color 0.14s, outline 0.14s; }',
    '.tm-sl-tag-pool.drag-over { background: rgba(56, 189, 248, 0.1); outline: 1px dashed #38bdf8; }',
    '.tm-sl-occ-tag { display: inline-flex; align-items: center; gap: 4px; padding: 2px 6px; border-radius: 5px; background: #14171f; border: 1px solid rgba(56, 189, 248, 0.36); color: #e4e4e7; font-size: 10.5px; cursor: grab; user-select: none; max-width: 100%; transition: border-color 0.12s, background-color 0.12s, transform 0.1s; }',
    '.tm-sl-occ-tag:hover { border-color: #38bdf8; background: #1b2230; }',
    '.tm-sl-occ-tag:active { cursor: grabbing; }',
    '.tm-sl-occ-tag.checked { border-color: #38bdf8; background: rgba(56, 189, 248, 0.16); }',
    '.tm-sl-occ-tag.assigned { border-color: rgba(52, 211, 153, 0.55); background: rgba(52, 211, 153, 0.12); }',
    '.tm-sl-occ-tag.superseded { opacity: 0.72; border-style: dashed; }',
    '.tm-sl-occ-tag.held { border-color: #fbbf24; background: rgba(251, 191, 36, 0.22); transform: scale(1.03); }',
    '.tm-sl-occ-num { font-style: normal; font-weight: 700; color: #7dd3fc; font-size: 10px; }',
    '.tm-sl-occ-turn { font-style: normal; font-weight: 700; color: #a1a1aa; font-size: 9.5px; background: rgba(255,255,255,0.06); padding: 0 4px; border-radius: 3px; }',
    '.tm-sl-occ-turn.latest { color: #6ee7b7; background: rgba(52, 211, 153, 0.14); }',
    '.tm-sl-occ-snip { font-style: italic; color: #d4d4d8; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 155px; }',
    '.tm-sl-occ-snip:hover { color: #7dd3fc; text-decoration: underline; }',
    '.tm-sl-occ-allow { background: transparent; border: none; color: #6ee7b7; font-size: 10px; cursor: pointer; padding: 0 2px; opacity: 0.75; }',
    '.tm-sl-occ-allow:hover { opacity: 1; }',
    '.tm-sl-dupe-pill { padding: 2px 7px; border-radius: 5px; border: 1px dashed rgba(251, 191, 36, 0.45); background: rgba(245, 158, 11, 0.1); color: #fcd34d; font-size: 10px; font-weight: 600; cursor: pointer; }',
    '.tm-sl-dupe-pill:hover { background: rgba(245, 158, 11, 0.22); }',
    '.tm-sl-ovr-card { background: #141619; border: 1px dashed rgba(52, 211, 153, 0.35); border-radius: 6px; padding: 5px 7px; display: flex; flex-direction: column; gap: 4px; transition: border-color 0.14s, background-color 0.14s; }',
    '.tm-sl-ovr-card.drag-over { border-style: solid; border-color: #34d399; background: rgba(52, 211, 153, 0.14); }',
    '.tm-sl-ovr-card.tap-ready { border-style: solid; border-color: #fbbf24; box-shadow: 0 0 0 1px rgba(251, 191, 36, 0.4); cursor: pointer; }',
    '.tm-sl-drop-hint { font-size: 10px; color: #71717a; font-style: italic; }',

    '.tm-sl-example-dropdown { background: #16161a; border: 1px dashed rgba(52, 211, 153, 0.35); border-radius: 6px; padding: 6px 8px; font-size: 11px; color: #cbd5e1; display: flex; flex-direction: column; gap: 4px; }',
    '.tm-sl-example-clamp { display: -webkit-box; -webkit-line-clamp: 5; -webkit-box-orient: vertical; overflow: hidden; line-height: 1.4; max-height: 7em; font-style: italic; color: #fca5a5; }',

    '.tm-sl-rationale-box { background: #111113; border: 1px solid rgba(167, 139, 250, 0.3); border-radius: 6px; padding: 6px 8px; display: flex; flex-direction: column; gap: 5px; }',
    '.tm-sl-rationale-label { font-size: 10.5px; font-weight: 700; color: #c4b5fd; display: flex; align-items: center; justify-content: space-between; gap: 4px; }',

    '.tm-sl-doc-viewer { white-space: pre-wrap; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12.5px; line-height: 1.65; background: #111113; border: 1px solid rgba(255,255,255,0.14); border-radius: 8px; padding: 14px 16px; color: #e4e4e7; }',
    '.tm-sl-doc-line { padding: 3px 6px; border-radius: 5px; margin-bottom: 2px; border-left: 3px solid transparent; }',
    '.tm-sl-doc-line.matched-sys { background: rgba(167, 139, 250, 0.12); border-left-color: #a78bfa; }',
    '.tm-sl-doc-line.matched-guide { background: rgba(56, 189, 248, 0.12); border-left-color: #38bdf8; }',
    '.tm-sl-doc-line.matched-wl { background: rgba(248, 113, 113, 0.14); border-left-color: #f87171; }',

    '#' + DRAWER_ID + ' { position: fixed; top: 52px; right: 10px; width: 500px; max-width: calc(100vw - 20px); max-height: calc(100vh - 76px); z-index: 9998; display: none; flex-direction: column; background: #18181b; border: 1px solid rgba(255,255,255,0.18); border-radius: 12px; box-shadow: 0 12px 32px rgba(0,0,0,0.68); color: #e4e4e7; overflow: hidden; }',
    '#' + DRAWER_ID + '.open { display: flex; }',
    '#' + DRAWER_ID + '.sidebar-mode { top: 48px; right: 0; bottom: 0; width: var(--tm-sl-w, 460px); max-width: 96vw; max-height: none; border-radius: 0; border-right: none; border-bottom: none; border-top: 1px solid rgba(128,128,128,0.25); border-left: 1px solid rgba(128,128,128,0.25); box-shadow: none; z-index: 65; transition: none !important; will-change: width; }',
    '#' + DRAWER_ID + '.window-root { position: static; width: 100%; height: 100vh; max-width: none; max-height: none; border: none; border-radius: 0; box-shadow: none; display: flex; }',

    '.tm-sl-w-grip { position: fixed; top: 48px; right: calc(var(--tm-sl-w, 460px) - 11px); width: 22px; bottom: 0; cursor: ew-resize; touch-action: none; z-index: 68; display: flex; align-items: center; justify-content: center; }',
    '.tm-sl-w-grip::after { content: ""; width: 3px; height: 48px; border-radius: 2px; background: rgba(255,255,255,0.28); }',
    '.tm-sl-w-grip:hover::after, .tm-sl-w-grip:active::after { background: #38bdf8; }',
    'body.tm-sl-dragging, body.tm-sl-dragging * { user-select: none !important; transition: none !important; }',

    '@media (min-width: 700px) {',
    '  body.tm-linter-sidebar-open [data-element-id="chat-space-wrapper"],',
    '  body.tm-linter-sidebar-open main {',
    '    width: 100% !important;',
    '    max-width: 100% !important;',
    '    padding-right: var(--tm-sl-w, 460px) !important;',
    '    box-sizing: border-box !important;',
    '    transition: none !important;',
    '  }',
    '}',

    '@media (max-width: 639px) {',
    '  #' + DRAWER_ID + ' { top: 46px; right: 6px; left: 6px; width: auto; max-width: none; max-height: calc(100vh - 64px); border-radius: 10px; }',
    '  .tm-sl-view-switchers { display: none !important; }',
    '  .tm-sl-occ-snip { max-width: 115px; }',
    '}',

    '.tm-sl-dw-head { display: flex; align-items: center; justify-content: space-between; padding: 7px 10px; background: rgba(255,255,255,0.04); border-bottom: 1px solid rgba(255,255,255,0.1); font-weight: 600; font-size: 12px; gap: 6px; flex-shrink: 0; flex-wrap: wrap; }',
    '.tm-sl-dw-controls { display: inline-flex; align-items: center; gap: 4px; flex-shrink: 0; flex-wrap: wrap; }',
    '.tm-sl-view-switchers { display: inline-flex; align-items: center; gap: 4px; }',
    '.tm-sl-tabs { display: flex; gap: 4px; padding: 6px 8px; border-bottom: 1px solid rgba(255,255,255,0.08); background: #141417; flex-shrink: 0; overflow-x: auto; }',
    '.tm-sl-tab { flex: 1; padding: 4px 7px; border-radius: 6px; border: 1px solid rgba(255,255,255,0.12); background: #27272a; color: #a1a1aa; font-size: 11px; font-weight: 600; cursor: pointer; text-align: center; white-space: nowrap; }',
    '.tm-sl-tab.active { background: rgba(56, 189, 248, 0.16); border-color: rgba(56, 189, 248, 0.45); color: #7dd3fc; }',
    '.tm-sl-subbar { display: flex; align-items: center; justify-content: space-between; gap: 5px; padding: 5px 8px; background: #141417; border-bottom: 1px solid rgba(255,255,255,0.07); font-size: 10.5px; flex-shrink: 0; flex-wrap: wrap; }',
    '.tm-sl-dw-body { padding: 8px 9px; overflow-y: auto; display: flex; flex-direction: column; gap: 6px; flex: 1 1 auto; }',
    '.tm-sl-dw-foot { padding: 7px 9px; border-top: 1px solid rgba(255,255,255,0.1); display: flex; gap: 6px; justify-content: space-between; align-items: center; background: #141417; flex-shrink: 0; flex-wrap: wrap; }',

    '.tm-sl-cards-grid { display: flex; flex-direction: column; gap: 6px; }',
    '.tm-sl-cards-grid.cols-auto { display: grid; grid-template-columns: repeat(auto-fill, minmax(360px, 1fr)); gap: 8px; align-items: start; }',
    '.tm-sl-cards-grid.cols-2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; align-items: start; }',
    '.tm-sl-cards-grid.cols-3 { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; align-items: start; }',

    '.tm-sl-item { background: #111113; border: 1px solid rgba(255,255,255,0.1); border-radius: 7px; padding: 6px 8px; display: flex; flex-direction: column; gap: 5px; }',
    '.tm-sl-item.repeat { border-color: rgba(248, 113, 113, 0.5); }',
    '.tm-sl-item-top { display: flex; align-items: center; justify-content: space-between; gap: 5px; flex-wrap: wrap; }',
    '.tm-sl-item-body-click { cursor: pointer; border-radius: 5px; padding: 3px 4px; transition: background-color 0.12s; }',
    '.tm-sl-item-body-click:hover { background: rgba(56, 189, 248, 0.09); }',
    '.tm-sl-item-quote { font-size: 11px; color: #a1a1aa; font-style: italic; word-break: break-word; }',
    '.tm-sl-jump-hint { font-size: 10px; color: #7dd3fc; margin-top: 2px; }',
    '.tm-sl-filter-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 5px; }',
    '.tm-sl-tree-children { display: flex; flex-direction: column; gap: 5px; padding-left: 12px; border-left: 2px solid rgba(56, 189, 248, 0.25); margin-top: 4px; }',
    '.tm-sl-tree-prompt { background: #18181b; border: 1px solid rgba(255,255,255,0.08); border-radius: 6px; padding: 6px 8px; display: flex; flex-direction: column; gap: 5px; }',

    'mark.tm-sl-persistent-mark { background: rgba(56, 189, 248, 0.22); color: inherit; border-bottom: 2px solid #38bdf8; border-radius: 3px; padding: 0 2px; transition: background-color 0.25s ease, box-shadow 0.25s ease; }',
    'mark.tm-sl-persistent-mark.origin-watchlist { background: rgba(248, 113, 113, 0.26); border-bottom-color: #f87171; }',
    'mark.tm-sl-persistent-mark.origin-system { background: rgba(167, 139, 250, 0.26); border-bottom-color: #a78bfa; }',
    'mark.tm-sl-persistent-mark.origin-guideline { background: rgba(56, 189, 248, 0.26); border-bottom-color: #38bdf8; }',
    'mark.tm-sl-persistent-mark.origin-custom { background: rgba(52, 211, 153, 0.24); border-bottom-color: #34d399; }',
    'mark.tm-sl-persistent-mark.tm-sl-jump-active { background: rgba(251, 191, 36, 0.45) !important; border-bottom-color: #fbbf24 !important; box-shadow: 0 0 0 2px rgba(251, 191, 36, 0.5); }',

    'mark.tm-sl-exact-mark { background: rgba(248, 113, 113, 0.35); color: #fef2f2; border-bottom: 2px solid #f87171; border-radius: 3px; padding: 0 2px; transition: background-color 0.6s ease; }',
    '@keyframes tmSlPulse { 0% { background-color: rgba(56, 189, 248, 0.32); } 100% { background-color: transparent; } }',
    '.tm-sl-flash-target { animation: tmSlPulse 1.8s ease-out; border-radius: 6px; }',

    /* Compact Multi-Edit Patch Queue Tray (sits cleanly above prompt box — hides verbose patch instructions!) */
    '#' + PATCH_QUEUE_TRAY_ID + ' { display: none; flex-direction: column; gap: 6px; margin: 0 auto 6px auto; width: 100%; max-width: 860px; box-sizing: border-box; background: #14161e; border: 1px solid rgba(56, 189, 248, 0.38); border-radius: 10px; padding: 8px 10px; color: #f4f4f5; font-family: system-ui, -apple-system, sans-serif; font-size: 12px; box-shadow: 0 6px 20px rgba(0,0,0,0.45); }',
    '#' + PATCH_QUEUE_TRAY_ID + '.has-items { display: flex; }',
    '.tm-sl-pq-head { display: flex; align-items: center; justify-content: space-between; gap: 6px; flex-wrap: wrap; }',
    '.tm-sl-pq-title { font-size: 11.5px; font-weight: 700; color: #bae6fd; display: inline-flex; align-items: center; gap: 6px; }',
    '.tm-sl-pq-actions { display: flex; align-items: center; gap: 5px; flex-wrap: wrap; }',
    '.tm-sl-pq-list { display: flex; flex-direction: column; gap: 5px; max-height: 170px; overflow-y: auto; }',
    '.tm-sl-pq-item { background: #0e1016; border: 1px solid rgba(255,255,255,0.1); border-radius: 7px; padding: 6px 8px; display: flex; flex-direction: column; gap: 4px; }',
    '.tm-sl-pq-item-top { display: flex; align-items: flex-start; justify-content: space-between; gap: 6px; }',
    '.tm-sl-pq-quote { font-size: 11.5px; color: #fef3c7; line-height: 1.38; word-break: break-word; flex: 1 1 auto; }',
    '.tm-sl-pq-tag { display: inline-block; font-size: 10px; font-weight: 700; padding: 1px 5px; border-radius: 4px; background: rgba(56, 189, 248, 0.16); color: #7dd3fc; border: 1px solid rgba(56, 189, 248, 0.35); margin-right: 5px; white-space: nowrap; }',
    '.tm-sl-pq-tag.strict { background: rgba(248, 113, 113, 0.16); color: #fca5a5; border-color: rgba(248, 113, 113, 0.38); }',
    '.tm-sl-pq-tag.patch { background: rgba(52, 211, 153, 0.16); color: #6ee7b7; border-color: rgba(52, 211, 153, 0.38); }',
    '.tm-sl-pq-tag.style { background: rgba(251, 191, 36, 0.16); color: #fde68a; border-color: rgba(251, 191, 36, 0.38); }',
    '.tm-sl-pq-note { width: 100%; box-sizing: border-box; background: #161822; color: #e4e4e7; border: 1px solid rgba(255,255,255,0.14); border-radius: 5px; padding: 4px 7px; font-size: 11px; font-family: inherit; }',
    '.tm-sl-pq-note:focus { outline: none; border-color: rgba(56, 189, 248, 0.55); }',
    '.tm-sl-pq-preview { display: none; background: #0a0c10; border: 1px dashed rgba(167, 139, 250, 0.4); border-radius: 7px; padding: 8px 10px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 10.5px; color: #d4d4d8; white-space: pre-wrap; max-height: 170px; overflow-y: auto; line-height: 1.45; }',
    '.tm-sl-pq-preview.open { display: block; }'
  ].join('\n');

  function ensureStyle() {
    if (!document.head || document.getElementById(STYLE_ID)) return;
    document.head.appendChild(el(document, 'style', { id: STYLE_ID, text: sharedCSS }));
    syncSidebarWidthVar();
  }

  /* --- Fingerprinting & Classification --- */
  function tokenize(text) {
    return (text || '').toLowerCase().replace(/[^a-z0-9\s']/g, ' ').split(/\s+/).filter(function (w) { return w.length > 2; });
  }

  function detectStructuralPattern(text) {
    var t = (text || '').trim();
    if (/(?:\bnot\b[^.!?]{1,35}[.!?]\s*){2,}/i.test(t)) return 'negation_triplet';
    if (/(?:[a-z]+\s+){1,3}[.!?]\s+(?:[a-z]+\s+){1,3}[.!?]\s+(?:[a-z]+\s+){1,3}[.!?]/i.test(t)) return 'staccato_burst';
    if (/\[(?:AWKWARD SILENCE|SCENE TRANSITION|PAUSE|TIME JUMP|SHARP INHALE|BREATHLESS EXHALE|BEAT)[^\]]*\]/i.test(t)) return 'artificial_pause';
    if (/\b(?:It was clear|What I mean to say is|clear intentionality|obvious amusement|needless to say)\b/i.test(t)) return 'editorial_meta';
    if (/\b(?:physiological manifestations|aroused beyond measure|beyond anything I could have possibly)\b/i.test(t)) return 'register_padding';
    if (/\b(?:couldn't help but|let out a breath|breath (?:he|she|they|you) didn't know|shiver down (?:his|her|their|your) spine|feline grace|hypnotic movement|ministrations|unbidden|achingly)\b/i.test(t)) {
      return 'stock_slop_phrase';
    }
    return 'custom_phrase';
  }

  function autoDetectCategoriesForSnippet(snippet, combinedRulesText) {
    var detected = {};
    getAllMonitoredRuleList().forEach(function (r) {
      if (!isRuleEnabled(r)) return;
      var rx = getCompiledRegex(r);
      if (rx && rx.test(snippet)) detected[r.category || r.name] = true;
    });

    var pattern = detectStructuralPattern(snippet);
    if (pattern === 'negation_triplet' || pattern === 'staccato_burst') detected['Pacing & Cadence'] = true;
    if (pattern === 'artificial_pause') detected['Artificial Pause / Scene Announcements'] = true;
    if (pattern === 'editorial_meta') detected['Show Don\'t Tell'] = true;
    if (pattern === 'register_padding' || pattern === 'stock_slop_phrase') detected['Concrete Language'] = true;

    if (combinedRulesText) {
      var snippetTokens = tokenize(snippet);
      combinedRulesText.split(/\n+/).forEach(function (line) {
        if (/\b(?:never|avoid|do not|don't|forbid|ban|no\s+)\b/i.test(line)) {
          var rt = tokenize(line);
          if (rt.some(function (w) { return snippetTokens.indexOf(w) !== -1; })) {
            detected['System / Guideline Breach'] = true;
          }
        }
      });
    }

    return Object.keys(detected);
  }

  function jaccardSimilarity(tokensA, tokensB) {
    if (!tokensA.length || !tokensB.length) return 0;
    var setA = new Set(tokensA);
    var setB = new Set(tokensB);
    var inter = 0;
    setB.forEach(function (k) { if (setA.has(k)) inter++; });
    var union = setA.size + setB.size - inter;
    return union === 0 ? 0 : inter / union;
  }

  function findWatchlistMatch(snippet) {
    var norm = (snippet || '').trim().toLowerCase();
    var tokens = tokenize(norm);
    var pattern = detectStructuralPattern(snippet);
    var bestMatch = null;
    var bestScore = 0;

    for (var i = 0; i < state.watchlist.length; i++) {
      var entry = state.watchlist[i];
      var entryNorm = (entry.phrase || '').trim().toLowerCase();
      if (!entryNorm) continue;

      if (norm === entryNorm || norm.indexOf(entryNorm) !== -1 || entryNorm.indexOf(norm) !== -1) {
        return { entry: entry, score: 1.0, reason: 'Exact / substring match' };
      }

      var sim = jaccardSimilarity(tokens, entry.tokens || tokenize(entryNorm));
      if (pattern !== 'custom_phrase' && entry.pattern === pattern) sim = Math.max(sim, 0.65);

      if (sim >= 0.45 && sim > bestScore) {
        bestScore = sim;
        bestMatch = {
          entry: entry,
          score: sim,
          reason: entry.pattern === pattern && pattern !== 'custom_phrase'
            ? 'Same structural pattern (' + pattern.replace(/_/g, ' ') + ')'
            : Math.round(sim * 100) + '% lexical similarity'
        };
      }
    }
    return bestMatch;
  }

  /* --- Store Inspection for System Instructions & Guidelines --- */
  function extractLongestPromptFromObject(obj) {
    if (!obj || typeof obj !== 'object') return '';
    var priorityKeys = ['instruction', 'systemInstruction', 'system_instruction', 'systemPrompt', 'system_prompt', 'basePrompt', 'prompt', 'context', 'description'];
    var best = '';
    priorityKeys.forEach(function (pk) {
      if (typeof obj[pk] === 'string') {
        var val = obj[pk].trim();
        if (val && val !== 'You are a helpful AI assistant.' && val.length > best.length) best = val;
      }
    });
    if (best) return best;

    Object.keys(obj).forEach(function (k) {
      if (/^(?:id|avatar|icon|image|color|createdAt|updatedAt|model|provider)$/i.test(k)) return;
      if (typeof obj[k] === 'string') {
        var v = obj[k].trim();
        if (v.length > 40 && v.indexOf('data:image') !== 0 && v.indexOf('http') !== 0 && v.length > best.length) best = v;
      }
    });
    return best;
  }

  function extractDocTextFromRecord(rec) {
    if (!rec) return '';
    if (typeof rec === 'string') return (rec.indexOf('[File Attachment:') === 0 && rec.length < 180) ? '' : rec;
    if (typeof rec !== 'object') return '';
    var direct = rec.rawText || rec.extractedText || rec.fullText || rec.content || rec.text || rec.body || rec.data || rec.markdown || '';
    if (typeof direct === 'string' && direct.length > 60 && direct.indexOf('[File Attachment:') !== 0) return direct;
    if (rec.value !== undefined && rec.value !== null) {
      var fromVal = extractDocTextFromRecord(rec.value);
      if (fromVal) return fromVal;
    }
    if (rec.file && typeof rec.file === 'object') {
      var fromFile = extractDocTextFromRecord(rec.file);
      if (fromFile) return fromFile;
    }
    if (rec.document && typeof rec.document === 'object') {
      var fromDoc = extractDocTextFromRecord(rec.document);
      if (fromDoc) return fromDoc;
    }
    var listProp = Array.isArray(rec.chunks) ? rec.chunks : (Array.isArray(rec.sections) ? rec.sections : (Array.isArray(rec.pages) ? rec.pages : null));
    if (listProp && listProp.length > 0) {
      return listProp.map(function (ch) {
        return typeof ch === 'string' ? ch : (ch && (ch.text || ch.content || ch.body) ? (ch.text || ch.content || ch.body) : '');
      }).filter(Boolean).join('\n\n');
    }
    return '';
  }

  function inspectTypingMindStore(callback, forceFresh, fastOnly) {
    if (!forceFresh && storeCache.data && Date.now() < storeCache.expiresAt) {
      callback(storeCache.data);
      return;
    }
    var deepScan = !!(forceFresh && !fastOnly);

    var result = {
      agentName: '',
      systemInstruction: '',
      knowledgeText: '',
      knowledgeDocName: '',
      rawFoldersMap: {},
      activeChatId: ''
    };

    var agentBadge = document.querySelector('[data-element-id="selected-character-name"], [data-element-id="agent-name"]');
    var visibleAgentName = agentBadge ? (agentBadge.innerText || '').trim() : '';
    if (!visibleAgentName) {
      /* TypingMind displays the active Agent card banner at the top of chat-space-middle-part */
      var midTop = document.querySelector('[data-element-id="chat-space-middle-part"]');
      if (midTop) {
        var topImgs = midTop.querySelectorAll('img');
        for (var ti = 0; ti < Math.min(topImgs.length, 3); ti++) {
          var card = topImgs[ti].parentElement && topImgs[ti].parentElement.parentElement;
          if (!card || card.closest('[data-element-id="response-block"]')) continue;
          var firstLine = ((card.innerText || '').split(/\r?\n/)[0] || '').trim();
          if (firstLine && firstLine.length >= 3 && firstLine.length <= 80) {
            visibleAgentName = firstLine;
            break;
          }
        }
      }
    }

    var agentsById = {};
    var agentsByName = {};
    var docsById = {};
    var docsByName = {};
    var allLargeDocs = [];
    var chatMetaList = [];
    var activeChatObj = null;
    var pendingBlobReads = [];
    var diagNonChatKeyval = {};
    var diagLocalStorage = {};
    var diagOtherDbs = {};

    function describeShapeQuick(v) {
      if (v === null || v === undefined) return String(v);
      if (typeof v === 'string') return 'str(' + v.length + ')';
      if (typeof Blob !== 'undefined' && v instanceof Blob) return 'Blob(' + v.size + ', ' + (v.type || 'bin') + ')';
      if (Array.isArray(v)) return 'Array(' + v.length + ')';
      if (typeof v === 'object') return 'Obj(' + Object.keys(v).slice(0, 8).join(',') + ')';
      return typeof v;
    }

    function registerFolderObj(f) {
      if (!f || typeof f !== 'object') return;
      var id = f.id || f.folderID || f.folderId;
      var label = f.title || f.name || f.label || f.folderTitle;
      if (id && label && typeof label === 'string') result.rawFoldersMap[id] = label;
    }

    function registerAgentObj(ag) {
      if (!ag || typeof ag !== 'object' || Array.isArray(ag)) return;
      var nm = (ag.title || ag.name || '').trim();
      var hasRichPrompt = !!(ag.instruction || ag.systemInstruction || ag.systemPrompt || ag.prompt || ag.documents || ag.knowledge || ag.files || ag.trainingData || ag.model);
      if (ag.id) {
        var prev = agentsById[ag.id];
        if (!prev || hasRichPrompt || Object.keys(ag).length > Object.keys(prev).length) {
          agentsById[ag.id] = prev ? Object.assign({}, prev, ag) : ag;
        }
      }
      if (nm) {
        var lowNm = nm.toLowerCase();
        var prevN = agentsByName[lowNm];
        if (!prevN || hasRichPrompt || Object.keys(ag).length > Object.keys(prevN).length) {
          agentsByName[lowNm] = prevN ? Object.assign({}, prevN, ag) : ag;
        }
      }
    }

    function registerAgentContainer(val, depth) {
      if (!val || (depth || 0) > 3) return;
      if (Array.isArray(val)) {
        val.forEach(function (item) { registerAgentContainer(item, (depth || 0) + 1); });
        return;
      }
      if (typeof val !== 'object') return;
      if (val.id || val.title || val.name || val.instruction || val.systemInstruction) {
        registerAgentObj(val);
      }
      var nestedKeys = Object.keys(val);
      if (nestedKeys.length <= 200) {
        nestedKeys.forEach(function (nk) {
          var sub = val[nk];
          if (sub && typeof sub === 'object' && (Array.isArray(sub) || sub.id || sub.title || sub.name || sub.instruction)) {
            registerAgentContainer(sub, (depth || 0) + 1);
          }
        });
      }
    }

    function registerDocObj(docItem, fallbackKey) {
      if (!docItem) return;
      /* Decode Blob / File attachments (e.g. TypingMind's typingmind-documents / TM_TrainingData) asynchronously! */
      if (typeof Blob !== 'undefined' && docItem instanceof Blob) {
        if (docItem.size > 40 && docItem.size < 2500000 && (!docItem.type || /text|json|markdown|plain|octet-stream/i.test(docItem.type))) {
          var blobName = (docItem.name || fallbackKey || 'Document').trim();
          pendingBlobReads.push(new Promise(function (resolve) {
            if (typeof docItem.text === 'function') {
              docItem.text().then(function (txt) {
                if (txt && txt.length > 60) registerDocObj({ id: fallbackKey, name: blobName, content: txt }, fallbackKey);
                resolve();
              }).catch(function () { resolve(); });
            } else {
              try {
                var fr = new FileReader();
                fr.onload = function () {
                  var txt = String(fr.result || '');
                  if (txt.length > 60) registerDocObj({ id: fallbackKey, name: blobName, content: txt }, fallbackKey);
                  resolve();
                };
                fr.onerror = function () { resolve(); };
                fr.readAsText(docItem);
              } catch (e) { resolve(); }
            }
          }));
        }
        return;
      }
      if (typeof docItem === 'object') {
        var nestedBlob = docItem.blob || docItem.file || docItem.data || docItem.value;
        if (typeof Blob !== 'undefined' && nestedBlob instanceof Blob) {
          var bNm = (docItem.metadata && (docItem.metadata.name || docItem.metadata.fileName)) || docItem.fileName || docItem.name || docItem.title || nestedBlob.name || fallbackKey || 'Document';
          var bId = docItem.blobID || docItem.id || docItem.docId || docItem.fileId || fallbackKey;
          pendingBlobReads.push(new Promise(function (resolve) {
            if (typeof nestedBlob.text === 'function') {
              nestedBlob.text().then(function (txt) {
                if (txt && txt.length > 60) registerDocObj({ id: bId, name: bNm, content: txt }, bId);
                resolve();
              }).catch(function () { resolve(); });
            } else { resolve(); }
          }));
          return;
        }
      }
      var extracted = extractDocTextFromRecord(docItem);
      if (!extracted) return;
      var id = (typeof docItem === 'object' ? (docItem.blobID || docItem.id || docItem.docId || docItem.fileId || docItem.key) : '') || fallbackKey;
      var nm = (typeof docItem === 'object' ? ((docItem.metadata && (docItem.metadata.name || docItem.metadata.fileName || docItem.metadata.title)) || docItem.title || docItem.fileName || docItem.name) : '') || fallbackKey || 'Document';
      var cleanNm = String(nm).trim();
      var entry = { id: id, name: cleanNm, text: extracted };
      allLargeDocs.push(entry);
      if (id) {
        docsById[id] = entry;
        var bareBlob = String(id).replace(/^CLIENT_CACHE_(?:attachment-)?/i, '');
        if (bareBlob && bareBlob !== id) docsById[bareBlob] = entry;
      }
      if (fallbackKey && fallbackKey !== id) {
        docsById[fallbackKey] = entry;
        var bareFk = String(fallbackKey).replace(/^CLIENT_CACHE_(?:attachment-)?/i, '');
        if (bareFk && bareFk !== fallbackKey) docsById[bareFk] = entry;
      }
      if (cleanNm) {
        docsByName[cleanNm.toLowerCase()] = entry;
        docsByName[cleanNm.replace(/\.[^.]+$/, '').toLowerCase()] = entry;
      }
    }

    try {
      for (var lk = 0; lk < localStorage.length; lk++) {
        var lKey = localStorage.key(lk) || '';
        if (lKey.indexOf('tm_style_') === 0 || lKey.indexOf('tm_pml_') === 0 || lKey.indexOf('tm_branch_') === 0) continue;
        var lRaw = localStorage.getItem(lKey);
        if (!lRaw || (lRaw[0] !== '{' && lRaw[0] !== '[')) continue;
        try {
          var parsed = JSON.parse(lRaw);
          if (/character|agent|document|knowledge|training|file|persona/i.test(lKey)) {
            diagLocalStorage[lKey] = describeShapeQuick(parsed);
          }
          if (/folder/i.test(lKey)) {
            if (Array.isArray(parsed)) parsed.forEach(registerFolderObj);
            else if (typeof parsed === 'object') Object.keys(parsed).forEach(function (k) { registerFolderObj(parsed[k]); });
          }
          if (/character|agent|persona/i.test(lKey)) {
            registerAgentContainer(parsed, 0);
          }
          if (/chatlist/i.test(lKey) && Array.isArray(parsed)) {
            parsed.forEach(function (cm) { if (cm && cm.id) chatMetaList.push(cm); });
          }
          if (/document|knowledge|training|file/i.test(lKey)) {
            if (Array.isArray(parsed)) parsed.forEach(function (d) { registerDocObj(d, lKey); });
            else if (typeof parsed === 'object') {
              registerDocObj(parsed, lKey);
              Object.keys(parsed).forEach(function (subK) { registerDocObj(parsed[subK], subK); });
            }
          }
        } catch (e1) {}
      }
    } catch (e2) {}

    if (!window.indexedDB) { finalizeInspection(); return; }

    function scanDatabase(dbName, doneDb) {
      try {
        var req = window.indexedDB.open(dbName);
        req.onerror = function () { doneDb(); };
        req.onsuccess = function (e) {
          try {
            var db = e.target.result;
            var storeNames = Array.from(db.objectStoreNames || []);
            if (!storeNames.length) { doneDb(); return; }
            var tx = db.transaction(storeNames, 'readonly');

            if (dbName === 'keyval-store' && storeNames.indexOf('keyval') !== -1) {
              var st = tx.objectStore('keyval');
              var rFolders = st.get('TM_useFolders');
              var rChatList = st.get('TM_useChatList');
              var rChars = st.get('TM_useCharacters');
              var rUserChars = st.get('TM_useUserCharacters');
              var rAgents = st.get('TM_useAgents');
              var rAllKeys = st.getAllKeys();

              var explicitKeys = {
                TM_useFolders: 1,
                TM_useChatList: 1,
                TM_useCharacters: 1,
                TM_useUserCharacters: 1,
                TM_useAgents: 1
              };
              rAllKeys.onsuccess = function () {
                var allKs = rAllKeys.result || [];
                var urlText = (window.location.hash || '') + ' ' + (window.location.pathname || '') + ' ' + (window.location.search || '');
                allKs.forEach(function (k) {
                  var ks = String(k || '');
                  if (ks.indexOf('CHAT_') !== 0 && ks.indexOf('SYNC_') !== 0) {
                    /* Fast path during normal background chat switches: skip heavy unrelated keys we already read or never need */
                    var isRelevantDocOrAgent = (
                      (ks.indexOf('CHARACTER_') === 0 && ks.indexOf('CHARACTER_VERSIONS_') !== 0) ||
                      ks.indexOf('CLIENT_CACHE_attachment-') === 0 ||
                      ks.indexOf('DOCUMENT_') === 0 ||
                      ks.indexOf('FILE_') === 0 ||
                      ks.indexOf('KB_') === 0 ||
                      /document|training|knowledge|attachment/i.test(ks)
                    );
                    if (!deepScan && (explicitKeys[ks] || !isRelevantDocOrAgent)) {
                      return;
                    }
                    var gMeta = st.get(k);
                    gMeta.onsuccess = function () {
                      var mv = gMeta.result;
                      if (deepScan && Object.keys(diagNonChatKeyval).length < 40) {
                        diagNonChatKeyval[ks] = describeShapeQuick(mv);
                      }
                      if (ks.indexOf('CHARACTER_') === 0 || /character|agent/i.test(ks)) {
                        registerAgentContainer(mv, 0);
                      } else if (ks.indexOf('CLIENT_CACHE_') === 0 || ks.indexOf('DOCUMENT_') === 0 || ks.indexOf('FILE_') === 0 || ks.indexOf('KB_') === 0 || /document|training|knowledge|file|attachment/i.test(ks)) {
                        if (Array.isArray(mv)) mv.forEach(function (di) { registerDocObj(di, ks); });
                        else if (mv) registerDocObj(mv, ks);
                      } else if (ks.indexOf('TM_') === 0 && mv && typeof mv === 'object') {
                        registerAgentContainer(mv, 0);
                      }
                    };
                  } else if (ks.indexOf('CHAT_') === 0) {
                    var bare = ks.slice(5);
                    if (bare && urlText.indexOf(bare) !== -1) {
                      result.activeChatId = ks;
                      var gAct = st.get(k);
                      gAct.onsuccess = function () { if (gAct.result && typeof gAct.result === 'object') activeChatObj = gAct.result; };
                    }
                  }
                });
              };

              rFolders.onsuccess = function () {
                var v = rFolders.result;
                if (Array.isArray(v)) v.forEach(registerFolderObj);
                else if (v && typeof v === 'object') Object.keys(v).forEach(function (k) { registerFolderObj(v[k]); });
              };
              rChars.onsuccess = function () { if (rChars.result) registerAgentContainer(rChars.result, 0); };
              rUserChars.onsuccess = function () { if (rUserChars.result) registerAgentContainer(rUserChars.result, 0); };
              rAgents.onsuccess = function () { if (rAgents.result) registerAgentContainer(rAgents.result, 0); };
              rChatList.onsuccess = function () {
                var list = Array.isArray(rChatList.result) ? rChatList.result : [];
                list.forEach(function (cm) { if (cm && cm.id) chatMetaList.push(cm); });
                var urlText = (window.location.hash || '') + ' ' + (window.location.pathname || '') + ' ' + (window.location.search || '');
                for (var i = 0; i < chatMetaList.length; i++) {
                  if (chatMetaList[i] && chatMetaList[i].id && urlText.indexOf(chatMetaList[i].id) !== -1) {
                    result.activeChatId = chatMetaList[i].id;
                    break;
                  }
                }
                if (result.activeChatId) {
                  var rActiveChat = st.get(result.activeChatId);
                  rActiveChat.onsuccess = function () {
                    if (rActiveChat.result && typeof rActiveChat.result === 'object') activeChatObj = rActiveChat.result;
                  };
                }
              };
            } else {
              diagOtherDbs[dbName] = {};
              storeNames.forEach(function (sName) {
                var st2 = tx.objectStore(sName);
                var kReq = st2.getAllKeys();
                var vReq = st2.getAll();
                vReq.onsuccess = function () {
                  var keys = kReq.result || [];
                  var vals = vReq.result || [];
                  diagOtherDbs[dbName][sName] = {
                    count: vals.length,
                    sample: keys.slice(0, 6).map(function (sk, si) { return String(sk).slice(0, 48) + ': ' + describeShapeQuick(vals[si]); })
                  };
                  for (var i = 0; i < vals.length; i++) {
                    var k = String(keys[i] || '');
                    var v = vals[i];
                    if (!v) continue;
                    if (typeof Blob !== 'undefined' && v instanceof Blob) registerDocObj(v, k);
                    else if (Array.isArray(v)) v.forEach(function (docItem) { registerDocObj(docItem, k); });
                    else if (typeof v === 'object' && !v.messages) {
                      registerDocObj(v, k);
                      if (/character|agent/i.test(k) || v.instruction || v.systemInstruction) registerAgentContainer(v, 0);
                    } else if (typeof v === 'string' && v.length > 400) registerDocObj({ id: k, name: k, content: v }, k);
                  }
                };
              });
            }

            tx.oncomplete = function () { doneDb(); };
            tx.onerror = function () { doneDb(); };
          } catch (err) { doneDb(); }
        };
      } catch (err2) { doneDb(); }
    }

    var candidateDbs = ['keyval-store', 'TM_TrainingData', 'tm-training-data', 'typingmind-documents', 'localforage'];
    function isOwnExtensionDocDb(name) {
      return !name || name === IDB_DOC_STORE || /^tm_style_linter_docs_/i.test(name);
    }
    function runDbSequence(dbList) {
      var idx = 0;
      function next() {
        if (idx >= dbList.length) {
          if (pendingBlobReads.length > 0 && typeof Promise !== 'undefined') {
            Promise.all(pendingBlobReads).then(finalizeInspection).catch(finalizeInspection);
          } else {
            finalizeInspection();
          }
          return;
        }
        var name = dbList[idx++];
        if (isOwnExtensionDocDb(name)) { next(); return; }
        scanDatabase(name, next);
      }
      next();
    }

    /* On background chat switches (fastOnly or !forceFresh), only read fast keyval-store (<2ms); scan all extra doc DBs ONLY when deepScan is requested (e.g. Check Agent Storage / Training Lab)! */
    if (!deepScan) {
      runDbSequence(['keyval-store']);
    } else if (window.indexedDB.databases) {
      window.indexedDB.databases().then(function (dbs) {
        var names = candidateDbs.slice();
        (dbs || []).forEach(function (d) {
          if (d && d.name && names.indexOf(d.name) === -1 && !isOwnExtensionDocDb(d.name)) names.push(d.name);
        });
        runDbSequence(names);
      }).catch(function () { runDbSequence(candidateDbs); });
    } else {
      runDbSequence(candidateDbs);
    }

    function finalizeInspection() {
      var matchedAgent = null;
      if (activeChatObj) {
        var agId = activeChatObj.characterID || activeChatObj.characterId || activeChatObj.agentID || activeChatObj.agentId || (activeChatObj.character && activeChatObj.character.id) || '';
        if (agId && agentsById[agId]) matchedAgent = agentsById[agId];
        else if (activeChatObj.character && typeof activeChatObj.character === 'object') matchedAgent = activeChatObj.character;
      }
      if (!matchedAgent && visibleAgentName && agentsByName[visibleAgentName.toLowerCase()]) {
        matchedAgent = agentsByName[visibleAgentName.toLowerCase()];
      }
      if (!matchedAgent && visibleAgentName) {
        var cleanVis = visibleAgentName.toLowerCase();
        Object.keys(agentsByName).forEach(function (an) {
          if (!matchedAgent && (cleanVis.indexOf(an) !== -1 || an.indexOf(cleanVis) !== -1)) matchedAgent = agentsByName[an];
        });
      }

      var kChunks = [];
      var docNames = [];
      var trainingFilesDetail = [];
      var pendingCloudPulls = [];
      var matchedAgKey = ((matchedAgent && (matchedAgent.title || matchedAgent.name)) || visibleAgentName || '').toLowerCase().trim();

      function findUrlInObj(obj) {
        if (!obj || typeof obj !== 'object') return '';
        var urlKeys = ['url', 'downloadURL', 'downloadUrl', 'fileURL', 'fileUrl', 'signedUrl', 'signedURL', 'publicUrl', 'publicURL', 'src'];
        for (var ui = 0; ui < urlKeys.length; ui++) {
          var uv = obj[urlKeys[ui]];
          if (typeof uv === 'string' && /^https?:\/\//i.test(uv)) return uv;
        }
        return '';
      }

      function collectDocsArray(rawDocs) {
        if (!Array.isArray(rawDocs)) return;
        rawDocs.forEach(function (d) {
          if (!d) return;
          var cleanFile = '';
          var resolved = null;
          var resolvedFrom = 'none';
          if (typeof d === 'string') {
            var attachMatch = d.match(/\[File Attachment:\s*([^\]]+?)(?:\s*\([^)]+\))?\]/i);
            cleanFile = attachMatch ? attachMatch[1].trim() : d.trim();
            resolved = docsById[d] || docsById['CLIENT_CACHE_attachment-' + d] || docsByName[cleanFile.toLowerCase()] || docsByName[cleanFile.replace(/\.[^.]+$/, '').toLowerCase()];
            if (resolved) resolvedFrom = 'local-idb';
          } else if (typeof d === 'object') {
            var meta = (d.metadata && typeof d.metadata === 'object') ? d.metadata : null;
            var syncObj = (d.sync && typeof d.sync === 'object') ? d.sync : null;
            cleanFile = ((meta && (meta.name || meta.fileName || meta.title || meta.originalName)) || d.title || d.fileName || d.name || '').trim();
            var blobId = String(d.blobID || d.blobId || '').trim();
            var itemId = String(d.id || d.docId || d.fileId || '').trim();
            var directBody = extractDocTextFromRecord(d);
            if (directBody) {
              resolved = { name: cleanFile || 'Document', text: directBody };
              resolvedFrom = 'inline-text';
            } else {
              resolved =
                (blobId && (docsById[blobId] || docsById['CLIENT_CACHE_attachment-' + blobId] || docsById['attachment-' + blobId])) ||
                (itemId && (docsById[itemId] || docsById['CLIENT_CACHE_attachment-' + itemId])) ||
                (cleanFile && docsByName[cleanFile.toLowerCase()]) ||
                (cleanFile && docsByName[cleanFile.replace(/\.[^.]+$/, '').toLowerCase()]) ||
                null;
              if (resolved) resolvedFrom = 'local-idb';
            }

            /* Check our own per-Agent local IndexedDB doc cache (keyed by Agent + blobID) */
            var cachedAgDoc = matchedAgKey && state.agentDocCacheMap && state.agentDocCacheMap[matchedAgKey];
            if (!resolved && cachedAgDoc && cachedAgDoc.text && (!blobId || !cachedAgDoc.blobId || cachedAgDoc.blobId === blobId)) {
              resolved = { name: cleanFile || cachedAgDoc.name || 'Cached Guidelines', text: cachedAgDoc.text };
              resolvedFrom = 'local-agent-cache';
            }

            /* If not cached yet and TypingMind exposes a direct URL on metadata/sync, pull once & cache per Agent! */
            var directUrl = findUrlInObj(d) || findUrlInObj(meta) || findUrlInObj(syncObj);
            if (!resolved && directUrl && typeof fetch === 'function') {
              resolvedFrom = 'cloud-url-pull';
              pendingCloudPulls.push(
                fetch(directUrl).then(function (r) {
                  if (!r.ok) return '';
                  return r.text();
                }).then(function (txt) {
                  if (txt && txt.trim().length > 60) {
                    var finalNm = cleanFile || 'Agent Guidelines.txt';
                    if (docNames.indexOf(finalNm) === -1) docNames.push(finalNm);
                    if (kChunks.indexOf(txt) === -1) kChunks.push(txt);
                    if (matchedAgKey) {
                      state.agentDocCacheMap[matchedAgKey] = { blobId: blobId || itemId, name: finalNm, text: txt, cachedAt: Date.now() };
                      saveLargeDocsToIDB();
                    }
                  }
                }).catch(function () {})
              );
            }

            if (d.blobID !== undefined || d.sync !== undefined || d.metadata !== undefined) {
              trainingFilesDetail.push({
                id: itemId.slice(0, 40),
                blobID: blobId.slice(0, 40),
                type: d.type || '',
                textLen: typeof d.text === 'string' ? d.text.length : 0,
                metaName: cleanFile,
                metaKeys: meta ? Object.keys(meta).slice(0, 12) : [],
                syncKeys: syncObj ? Object.keys(syncObj).slice(0, 12) : (typeof d.sync === 'string' ? d.sync : []),
                hasDirectUrl: !!directUrl,
                resolvedFrom: resolvedFrom
              });
            }

            /* Save freshly resolved Agent Guidelines into per-Agent local cache (only ~50 KB, instant next load!) */
            if (resolved && resolved.text && matchedAgKey && resolvedFrom !== 'local-agent-cache') {
              state.agentDocCacheMap[matchedAgKey] = {
                blobId: blobId || itemId,
                name: cleanFile || resolved.name || 'Agent Guidelines.txt',
                text: resolved.text,
                cachedAt: Date.now()
              };
              saveLargeDocsToIDB();
            }
          }

          if (cleanFile && docNames.indexOf(cleanFile) === -1) docNames.push(cleanFile);
          if (resolved && resolved.text) {
            if (kChunks.indexOf(resolved.text) === -1) kChunks.push(resolved.text);
          } else if (cleanFile && allLargeDocs.length > 0) {
            var needle = cleanFile.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().slice(0, 22);
            for (var di = 0; di < allLargeDocs.length; di++) {
              var normCandidate = allLargeDocs[di].name.toLowerCase().replace(/[^a-z0-9]+/g, ' ');
              if (needle && (normCandidate.indexOf(needle) !== -1 || allLargeDocs[di].text.toLowerCase().indexOf(needle) !== -1)) {
                if (kChunks.indexOf(allLargeDocs[di].text) === -1) kChunks.push(allLargeDocs[di].text);
                break;
              }
            }
          }
        });
      }

      if (matchedAgent) {
        result.agentName = matchedAgent.title || matchedAgent.name || visibleAgentName || 'Assigned Agent';
        result.systemInstruction = extractLongestPromptFromObject(matchedAgent);
        [
          matchedAgent.documents,
          matchedAgent.documentIDs,
          matchedAgent.documentIds,
          matchedAgent.knowledge,
          matchedAgent.knowledgeDocs,
          matchedAgent.knowledgeDocuments,
          matchedAgent.knowledgeFiles,
          matchedAgent.files,
          matchedAgent.contextFiles,
          matchedAgent.attachedFiles,
          matchedAgent.attachments,
          matchedAgent.trainingFiles,
          matchedAgent.trainingData,
          matchedAgent.trainingDataIds,
          matchedAgent.knowledgeBase,
          matchedAgent.knowledgeBaseIds,
          matchedAgent.kbIds,
          matchedAgent.linkedDocuments
        ].forEach(function (arr) { if (arr) collectDocsArray(arr); });
      }

      /* Build read-only metadata diagnostic (zero story text!) so user can inspect where Agent Knowledge docs live */
      var agentFieldShapes = {};
      if (matchedAgent && typeof matchedAgent === 'object') {
        Object.keys(matchedAgent).forEach(function (ak) {
          var av = matchedAgent[ak];
          if (av === null || av === undefined) { agentFieldShapes[ak] = String(av); }
          else if (typeof av === 'string') { agentFieldShapes[ak] = 'str(' + av.length + ')'; }
          else if (Array.isArray(av)) {
            var sampleMeta = av.slice(0, 3).map(function (it) {
              if (it && typeof it === 'object') {
                return { keys: Object.keys(it).slice(0, 12), name: it.name || it.fileName || it.title || it.id || '' };
              }
              return typeof it === 'string' ? it.slice(0, 60) : typeof it;
            });
            agentFieldShapes[ak] = { type: 'Array(' + av.length + ')', sample: sampleMeta };
          } else if (typeof av === 'object') {
            agentFieldShapes[ak] = 'Obj(' + Object.keys(av).slice(0, 10).join(', ') + ')';
          } else {
            agentFieldShapes[ak] = typeof av + ':' + String(av);
          }
        });
      }
      result.storageDiagnostic = {
        agentName: result.agentName || visibleAgentName || '(not matched)',
        activeChatId: result.activeChatId || '(unknown)',
        totalFullAgentsIndexed: Object.keys(agentsById).length,
        trainingFilesDetail: trainingFilesDetail,
        agentFieldShapes: agentFieldShapes,
        nonChatKeyvalKeys: diagNonChatKeyval,
        localStorageAgentKeys: diagLocalStorage,
        otherDbSummaries: diagOtherDbs,
        localIndexedDocsFound: allLargeDocs.map(function (d) {
          return { id: String(d.id || '').slice(0, 48), name: d.name, chars: (d.text || '').length };
        }).slice(0, 30)
      };
      state.lastStorageDiagnostic = result.storageDiagnostic;

      if (activeChatObj) {
        if (!result.systemInstruction) {
          var chatSys = extractLongestPromptFromObject(activeChatObj);
          if (chatSys) result.systemInstruction = chatSys;
        }
        collectDocsArray(activeChatObj.documents || activeChatObj.knowledge || activeChatObj.files || activeChatObj.attachments);
        if (activeChatObj.attachmentRegistry && typeof activeChatObj.attachmentRegistry === 'object') {
          collectDocsArray(Object.values(activeChatObj.attachmentRegistry));
        }
      }

      /* Fallback: if Agent has no explicit doc link yet, check if any KB doc matches Agent name or "Guideline" */
      if (!kChunks.length && allLargeDocs.length > 0) {
        var agLow = (result.agentName || visibleAgentName || '').toLowerCase();
        allLargeDocs.forEach(function (d) {
          var dn = (d.name || '').toLowerCase();
          if ((agLow && dn.indexOf(agLow.slice(0, 12)) !== -1) || /guideline|editorial|style|writing.?rule/i.test(dn)) {
            if (docNames.indexOf(d.name) === -1) docNames.push(d.name);
            if (kChunks.indexOf(d.text) === -1) kChunks.push(d.text);
          }
        });
      }

      function finishResult() {
        if (docNames.length > 0) result.knowledgeDocName = docNames.join(', ');
        if (kChunks.length > 0) result.knowledgeText = kChunks.join('\n\n---\n\n');
        storeCache = { data: result, expiresAt: Date.now() + 12000 };
        callback(result);
      }

      if (pendingCloudPulls.length > 0 && typeof Promise !== 'undefined') {
        Promise.all(pendingCloudPulls).then(finishResult).catch(finishResult);
      } else {
        finishResult();
      }
    }
  }

  function getEffectiveSystemAndGuidelines(callback) {
    loadLargeDocsFromIDB(function () {
      /* ALWAYS inspect the active Agent in TypingMind FIRST so live System Instructions & attached Knowledge Documents take priority over old manual uploads! */
      inspectTypingMindStore(function (info) {
        var nextAgName = (info && info.agentName) ? info.agentName : '';
        var nextAgKey = nextAgName.toLowerCase().trim();
        var prevAgKey = (state.detectedAgentLabel || '').toLowerCase().trim();
        state.detectedAgentLabel = nextAgName;

        /* Switch per-Agent Manual Override automatically when Agent changes! */
        if (nextAgKey !== prevAgKey) {
          var mappedId = (nextAgKey && state.agentToGuidelineMap && state.agentToGuidelineMap[nextAgKey]) || '';
          var lib = Array.isArray(state.savedGuidelinesLibrary) ? state.savedGuidelinesLibrary : [];
          var mappedDoc = mappedId ? lib.find(function (g) { return g && g.id === mappedId; }) : null;
          if (mappedDoc) {
            state.activeGuidelineId = mappedDoc.id;
            state.savedGuidelinesText = mappedDoc.content || '';
            state.detectedGuidelineDocName = mappedDoc.name || '';
          } else {
            state.activeGuidelineId = '';
            state.savedGuidelinesText = '';
            state.detectedGuidelineDocName = '';
          }
        }

        /* Never leak a previous Agent's System Instructions onto a different Agent! */
        var sameSavedSysAgent = !nextAgKey || !state.savedSystemAgentKey || state.savedSystemAgentKey === nextAgKey;
        var effSys = (info && info.systemInstruction)
          ? info.systemInstruction
          : (sameSavedSysAgent ? (state.savedSystemText || '') : '');
        if (info && info.systemInstruction) {
          state.savedSystemText = info.systemInstruction;
          state.savedSystemAgentKey = nextAgKey;
        } else if (!sameSavedSysAgent) {
          state.savedSystemText = '';
          state.savedSystemAgentKey = nextAgKey;
        }

        var hasAgentGuide = !!(info && info.knowledgeText && info.knowledgeText.trim());
        var effGuide = hasAgentGuide ? info.knowledgeText : (state.savedGuidelinesText || '');
        state.detectedSystemTitle = extractDocTitleFromText(effSys, nextAgName ? (nextAgName + ' — System Instructions') : 'System Instructions');
        if (hasAgentGuide) {
          state.detectedGuidelineSource = 'agent';
          state.detectedGuidelineDocName = (info.knowledgeDocName || extractDocTitleFromText(effGuide, 'Agent Guidelines Doc'));
        } else if (effGuide) {
          state.detectedGuidelineSource = 'manual';
          if (!state.detectedGuidelineDocName) {
            state.detectedGuidelineDocName = extractDocTitleFromText(effGuide, 'Manual Override Guidelines');
          } else {
            state.detectedGuidelineDocName = state.detectedGuidelineDocName.replace(/\s*\(Agent Knowledge\)\s*$/i, '').trim();
          }
        } else {
          state.detectedGuidelineSource = 'none';
          state.detectedGuidelineDocName = '';
        }
        callback(effSys, effGuide);
      }, false);
    });
  }

  /* --- Layer 2: 1-Click Deep AI Critic Prompt Generator (Catches True Vibes-Based & Contextual Violations!) --- */
  function openDeepAICriticModal() {
    var existing = document.getElementById('tm-deep-critic-modal');
    if (existing) existing.remove();

    var blocks = getAiMessageContainers();
    if (!blocks.length) {
      if (window.TMCore) window.TMCore.showToast('No AI story reply found in this chat to audit yet.', 2600);
      return;
    }

    var targetBlk = blocks[blocks.length - 1];
    var rawStory = (window.TMCore && typeof window.TMCore.getCleanText === 'function')
      ? window.TMCore.getCleanText(targetBlk)
      : (targetBlk.innerText || '');
    var paras = rawStory.split(/\n{2,}/).map(function (p) { return p.trim(); }).filter(Boolean);
    var numberedStory = paras.map(function (p, i) { return '[P' + (i + 1) + '] ' + p; }).join('\n\n');

    var bg = document.createElement('div');
    bg.id = 'tm-deep-critic-modal';
    bg.style.cssText = 'position:fixed;inset:0;z-index:10055;background:rgba(0,0,0,0.75);display:flex;align-items:center;justify-content:center;padding:14px;box-sizing:border-box;font-family:system-ui,-apple-system,sans-serif;color:#f4f4f5;';
    if (window.TMCore) window.TMCore.markUI(bg);
    bg.onclick = function (e) { if (e.target === bg) bg.remove(); };

    var box = document.createElement('div');
    box.style.cssText = 'width:min(860px,96vw);max-height:86vh;background:#141418;border:1px solid rgba(56,189,248,0.5);border-radius:12px;display:flex;flex-direction:column;overflow:hidden;box-shadow:0 22px 54px rgba(0,0,0,0.82);';

    var head = document.createElement('div');
    head.style.cssText = 'padding:12px 16px;background:#101014;border-bottom:1px solid rgba(255,255,255,0.1);display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;';
    head.innerHTML = '<div><strong style="font-size:14px;">🧠 Deep AI Critic — Contextual &amp; "Vibes-Based" Audit</strong><div style="font-size:11px;color:#a1a1aa;">Checks your actual System Instructions, attached Guidelines, and Tier 2/3 habits against the latest reply (paragraph by paragraph).</div></div>';

    var closeB = document.createElement('button');
    closeB.type = 'button';
    closeB.style.cssText = 'padding:5px 10px;border-radius:6px;border:1px solid rgba(255,255,255,0.2);background:#27272a;color:#e4e4e7;font-size:11.5px;cursor:pointer;';
    closeB.textContent = '✕ Close';
    closeB.onclick = function () { bg.remove(); };
    head.appendChild(closeB);

    var ta = document.createElement('textarea');
    ta.style.cssText = 'flex:1 1 auto;min-height:420px;width:100%;padding:12px 14px;background:#0a0a0d;color:#e4e4e7;border:none;font-family:ui-monospace,Consolas,monospace;font-size:11.5px;line-height:1.5;resize:none;box-sizing:border-box;outline:none;';
    ta.value = 'Building Deep AI Critic prompt from your Agent System Instructions & Guidelines...';

    var foot = document.createElement('div');
    foot.style.cssText = 'padding:10px 16px;background:#101014;border-top:1px solid rgba(255,255,255,0.1);display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;';

    var statusNote = document.createElement('span');
    statusNote.style.cssText = 'font-size:11px;color:#a1a1aa;';
    statusNote.textContent = 'Tip: Paste into a fresh critic chat (or click Send to Composer) to get surgical [P#] fixes without polluting your story thread.';

    var btnRow = document.createElement('div');
    btnRow.style.cssText = 'display:flex;gap:8px;';

    var copyB = document.createElement('button');
    copyB.type = 'button';
    copyB.style.cssText = 'padding:6px 12px;border-radius:7px;border:1px solid rgba(56,189,248,0.55);background:rgba(56,189,248,0.22);color:#bae6fd;font-size:12px;font-weight:600;cursor:pointer;';
    copyB.textContent = '📋 Copy Critic Prompt';
    copyB.onclick = function () {
      var val = ta.value.trim();
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(val).then(function () {
          copyB.textContent = '✅ Copied!';
          setTimeout(function () { copyB.textContent = '📋 Copy Critic Prompt'; }, 1800);
        }).catch(function () { ta.select(); document.execCommand('copy'); });
      } else { ta.select(); document.execCommand('copy'); }
    };

    var sendB = document.createElement('button');
    sendB.type = 'button';
    sendB.style.cssText = 'padding:6px 12px;border-radius:7px;border:1px solid rgba(167,139,250,0.6);background:rgba(139,92,246,0.25);color:#ede9fe;font-size:12px;font-weight:600;cursor:pointer;';
    sendB.textContent = '🤖 Insert into Composer';
    sendB.onclick = function () {
      insertIntoPrompt(ta.value.trim());
      bg.remove();
      if (window.TMCore) window.TMCore.showToast('🧠 Loaded Deep AI Critic prompt into composer!', 2600);
    };

    btnRow.appendChild(copyB);
    btnRow.appendChild(sendB);
    foot.appendChild(statusNote);
    foot.appendChild(btnRow);

    box.appendChild(head);
    box.appendChild(ta);
    box.appendChild(foot);
    bg.appendChild(box);
    document.body.appendChild(bg);

    inspectTypingMindStore(function () {
      getEffectiveSystemAndGuidelines(function (sysT, guideT) {
        var t2Custom = (state.watchlist || []).filter(function (w) { return w && getWatchlistTier(w) === 2 && !/^wl-(?:sys|term|doc)-/.test(w.id || ''); }).slice(0, 12);
        var t3Flags = (state.watchlist || []).filter(function (w) { return w && getWatchlistTier(w) === 3; }).slice(0, 12);
        var lines = [
          'You are a strict, contextual fiction craft critic auditing an AI-generated story reply against my Agent\'s System Instructions, Writing Guidelines, and personal editorial principles.',
          '',
          '### Audit Rules (CRITICAL):',
          '1. **Focus on REAL contextual & craft violations**, NOT pedantic false positives (e.g., ignore genuine in-the-moment "Oh God" reactions or properly used words in context).',
          '2. Specifically check for: **Constraint Invisibility / meta-preambles**, **Unbroken Character Perspective / distancing tells**, **Clinical / vague abstractions** (e.g., "wetness", "internal structures", "configuration"), **Observer / X-Ray POV** (describing invisible internal organs), **Play-by-play countdowns**, **Tone Hierarchy mismatches**, **Dialogue that sounds too polished/literary**, **1–3 word dramatic paragraphs**, **Pronoun cascades**, **Prohibited metaphors ("waves") & intensity crutches ("obscene/impossibly/absolutely")**, and **Pacing (rushing vs. dwelling)**.',
          '3. For EVERY genuine violation, output:',
          '   - **[P#]** Paragraph number + **exact short quote**',
          '   - **Rule Broken** (Tier 1 Guidelines / Tier 2 Habit / Tier 3 Flag)',
          '   - **Why it breaks immersion** (1 crisp sentence)',
          '   - **Surgical drop-in rewrite** for just that sentence/phrase',
          '4. At the end, add a 3-bullet **"Guidelines Blindspot Summary"** noting which System Instruction rules the writer model systematically ignored.',
          '',
          '---',
          '### AGENT SYSTEM INSTRUCTIONS (' + (state.detectedAgentLabel || 'Active Agent') + '):',
          sysT ? (sysT.length > 9000 ? sysT.slice(0, 9000) + '\n[...truncated...]' : sysT) : '(None detected)',
          ''
        ];
        if (guideT) {
          lines.push('### ATTACHED WRITING GUIDELINES (' + (state.detectedGuidelineDocName || 'Guidelines') + '):');
          lines.push(guideT.length > 14000 ? guideT.slice(0, 14000) + '\n[...truncated...]' : guideT);
          lines.push('');
        }
        if (t2Custom.length || t3Flags.length) {
          lines.push('### MY SPECIFIC TIER 2 & TIER 3 WATCH ITEMS:');
          t2Custom.forEach(function (w) { lines.push('- [T2] Avoid "' + w.phrase + '"' + (w.note ? ' → ' + w.note : '')); });
          t3Flags.forEach(function (w) { lines.push('- [T3] Flagged "' + w.phrase + '"' + (w.note ? ' → ' + w.note : '')); });
          lines.push('');
        }
        lines.push('---');
        lines.push('### STORY REPLY TO AUDIT (' + paras.length + ' paragraphs):');
        lines.push(numberedStory);
        ta.value = lines.join('\n');
      });
    }, true);
  }

  /* --- Surrounding Sentence Context Extractor --- */
  function extractSurroundingSentence(fullText, startIdx, endIdx) {
    if (!fullText || startIdx < 0 || endIdx <= startIdx) {
      return (fullText || '').slice(Math.max(0, startIdx - 60), Math.min((fullText || '').length, endIdx + 60)).trim();
    }
    var leftBound = startIdx;
    while (leftBound > 0) {
      var chL = fullText[leftBound - 1];
      if (chL === '\n' || ((chL === '.' || chL === '!' || chL === '?') && /\s/.test(fullText[leftBound] || ''))) {
        break;
      }
      leftBound--;
      if (startIdx - leftBound > 180) break;
    }

    var rightBound = endIdx;
    while (rightBound < fullText.length) {
      var chR = fullText[rightBound];
      if (chR === '\n') break;
      rightBound++;
      if ((chR === '.' || chR === '!' || chR === '?') && (rightBound >= fullText.length || /\s|["'\u201d\u2019]/.test(fullText[rightBound]))) {
        break;
      }
      if (rightBound - endIdx > 180) break;
    }

    return fullText.slice(leftBound, rightBound).trim();
  }

  /* --- Targeted DOM Highlight Diffing --- */
  function clearAllPersistentThreadHighlights() {
    document.querySelectorAll('mark.tm-sl-persistent-mark, mark.tm-sl-exact-mark').forEach(function (mk) {
      var parent = mk.parentNode;
      if (!parent) return;
      parent.replaceChild(document.createTextNode(mk.textContent || ''), mk);
      parent.normalize();
    });
  }

  function removeHighlightForOffence(offenceKey) {
    if (!offenceKey) return;
    document.querySelectorAll('mark.tm-sl-persistent-mark').forEach(function (mk) {
      if (mk.dataset.offenceKey === offenceKey) {
        var parent = mk.parentNode;
        if (!parent) return;
        parent.replaceChild(document.createTextNode(mk.textContent || ''), mk);
        parent.normalize();
      }
    });
  }

  function getAiMessageContainers() {
    var root = document.querySelector('[data-element-id="chat-space-wrapper"]') || document.querySelector('main') || document.body;
    var rawBlocks = Array.from(
      root.querySelectorAll('[data-element-id="ai-response"], [data-element-id="response-block"], [data-message-role="assistant"], .prose, .markdown-body')
    ).filter(function (elNode) {
      if (elNode.closest('[data-element-id="user-message"], [data-message-role="user"], #' + POPOVER_ID + ', #' + DRAWER_ID)) return false;
      if (elNode.offsetParent === null && elNode.getClientRects().length === 0) return false;
      return (elNode.innerText || '').trim().length > 0;
    });

    var topBlocks = rawBlocks.filter(function (elNode) {
      return !rawBlocks.some(function (other) {
        return other !== elNode && other.contains(elNode);
      });
    });

    var seenBlockSigs = {};
    var uniqueBlocks = [];
    topBlocks.forEach(function (blk) {
      var txt = (blk.innerText || '').trim();
      /* Skip Deep Critic AUDIT REPORT replies & Surgical Patch Revision replies so the Offence Catcher only flags real story prose! */
      if (/(?:^|\n)\s*AUDIT\s+REPORT\b/i.test(txt) || (/\bTIER\s+1\s+VIOLATIONS\b/i.test(txt) && /\[P\d+\]/.test(txt))) return;
      if (/(?:^|\n)\s*SURGICAL\s+LINE-PATCH\s+REVISIONS\b/i.test(txt)) return;
      var sig = txt.length + '::' + txt.slice(0, 80) + '::' + txt.slice(-80);
      if (seenBlockSigs[sig]) return;
      seenBlockSigs[sig] = true;
      uniqueBlocks.push(blk);
    });

    if (state.scanScope === 'latest' && uniqueBlocks.length > 0) return [uniqueBlocks[uniqueBlocks.length - 1]];
    return uniqueBlocks;
  }

  function applyHighlightForOffences(offencesToHighlight) {
    if (!offencesToHighlight || !offencesToHighlight.length) return;

    var targets = [];
    offencesToHighlight.forEach(function (off) {
      (off.occurrences || []).forEach(function (occ) {
        if (occ && occ.text && occ.text.trim().length >= 2) {
          targets.push({
            offenceKey: off.key,
            occUid: occ.uid,
            text: occ.text.trim(),
            origin: off.origin || 'builtin',
            title: off.title
          });
        }
      });
    });
    if (!targets.length) return;

    var queuesByPhrase = {};
    targets.forEach(function (t) {
      var k = t.text.toLowerCase();
      if (!queuesByPhrase[k]) queuesByPhrase[k] = [];
      queuesByPhrase[k].push(t);
    });
    var phraseKeys = Object.keys(queuesByPhrase).sort(function (a, b) { return b.length - a.length; });

    var blocks = getAiMessageContainers();
    blocks.forEach(function (blockEl) {
      var walker = document.createTreeWalker(blockEl, NodeFilter.SHOW_TEXT, null, false);
      var textNodes = [];
      var n;
      while ((n = walker.nextNode())) {
        if (n.parentElement && n.parentElement.closest('#' + POPOVER_ID + ', #' + DRAWER_ID + ', mark.tm-sl-persistent-mark, [data-element-id="user-message"]')) {
          continue;
        }
        if ((n.nodeValue || '').trim().length > 0) textNodes.push(n);
      }

      textNodes.forEach(function (node) {
        var currentNode = node;
        var guard = 0;
        while (currentNode && currentNode.nodeValue && guard++ < 40) {
          var valLower = currentNode.nodeValue.toLowerCase();
          var bestIdx = -1;
          var bestPhraseKey = '';

          for (var pi = 0; pi < phraseKeys.length; pi++) {
            var pk = phraseKeys[pi];
            if (!queuesByPhrase[pk] || queuesByPhrase[pk].length === 0) continue;
            var idx = valLower.indexOf(pk);
            if (idx !== -1 && (bestIdx === -1 || idx < bestIdx)) {
              bestIdx = idx;
              bestPhraseKey = pk;
            }
          }

          if (bestIdx === -1) break;

          var item = queuesByPhrase[bestPhraseKey].shift();
          try {
            var range = document.createRange();
            range.setStart(currentNode, bestIdx);
            range.setEnd(currentNode, bestIdx + item.text.length);

            var mark = el(document, 'mark', {
              class: 'tm-sl-persistent-mark origin-' + item.origin,
              title: item.title,
              dataset: { offenceKey: item.offenceKey, occUid: item.occUid }
            });
            range.surroundContents(mark);
            currentNode = mark.nextSibling;
          } catch (e) {
            break;
          }
        }
      });
    });
  }

  function applyHighlightForOffence(offenceObj) {
    if (!offenceObj) return;
    removeHighlightForOffence(offenceObj.key);
    var dw = document.getElementById(DRAWER_ID);
    var isDrawerOpen = dw && dw.classList.contains('open');
    var isWinOpen = popoutWin && !popoutWin.closed;
    if (!isDrawerOpen && !isWinOpen && !isPeekHighlightsActive) return;
    if (!state.offenceCollapsedMap[offenceObj.key] || isPeekHighlightsActive) {
      applyHighlightForOffences([offenceObj]);
    }
  }

  function syncPersistentOffenceHighlights(offencesList, rebuildAll) {
    var dw = document.getElementById(DRAWER_ID);
    var isDrawerOpen = dw && dw.classList.contains('open');
    var isWinOpen = popoutWin && !popoutWin.closed;
    if (!isDrawerOpen && !isWinOpen && !isPeekHighlightsActive) {
      clearAllPersistentThreadHighlights();
      return;
    }

    var list = offencesList || getCachedThreadScan(false);
    if (rebuildAll) {
      clearAllPersistentThreadHighlights();
      var expanded = isPeekHighlightsActive
        ? list
        : list.filter(function (off) { return !state.offenceCollapsedMap[off.key]; });
      applyHighlightForOffences(expanded);
      return;
    }

    var activeKeys = {};
    list.forEach(function (off) { activeKeys[off.key] = true; });

    var existingKeys = {};
    document.querySelectorAll('mark.tm-sl-persistent-mark').forEach(function (mk) {
      var k = mk.dataset.offenceKey || '';
      if (!activeKeys[k] || (!isPeekHighlightsActive && state.offenceCollapsedMap[k])) {
        var parent = mk.parentNode;
        if (parent) {
          parent.replaceChild(document.createTextNode(mk.textContent || ''), mk);
          parent.normalize();
        }
      } else {
        existingKeys[k] = true;
      }
    });

    var missingExpanded = list.filter(function (off) {
      return (isPeekHighlightsActive || !state.offenceCollapsedMap[off.key]) && !existingKeys[off.key];
    });
    if (missingExpanded.length > 0) {
      applyHighlightForOffences(missingExpanded);
    }
  }

  function jumpToOccurrenceInThread(occUid, snippet, occurrenceIndex) {
    if (occUid) {
      document.querySelectorAll('mark.tm-sl-jump-active').forEach(function (m) {
        m.classList.remove('tm-sl-jump-active');
      });
      var existingMark = document.querySelector('mark.tm-sl-persistent-mark[data-occ-uid="' + occUid.replace(/"/g, '\\"') + '"]');
      if (existingMark) {
        existingMark.scrollIntoView({ behavior: 'smooth', block: 'center' });
        existingMark.classList.add('tm-sl-jump-active');
        setTimeout(function () { existingMark.classList.remove('tm-sl-jump-active'); }, 2600);
        return true;
      }
    }

    if (!snippet) return false;
    var rawPhrase = snippet.split('|')[0].trim();
    if (!rawPhrase) return false;

    var root = document.querySelector('[data-element-id="chat-space-wrapper"]') || document.querySelector('main') || document.body;
    var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null, false);
    var node;
    var seenCount = 0;
    var targetIdx = occurrenceIndex || 0;
    while ((node = walker.nextNode())) {
      if (node.parentElement && node.parentElement.closest('#' + POPOVER_ID + ', #' + DRAWER_ID + ', [data-element-id="user-message"]')) continue;
      var val = node.nodeValue || '';
      var pos = 0;
      var found;
      while ((found = val.toLowerCase().indexOf(rawPhrase.toLowerCase(), pos)) !== -1) {
        if (seenCount === targetIdx) {
          try {
            var r = document.createRange();
            r.setStart(node, found);
            r.setEnd(node, found + rawPhrase.length);
            var mk = el(document, 'mark', { class: 'tm-sl-exact-mark' });
            r.surroundContents(mk);
            mk.scrollIntoView({ behavior: 'smooth', block: 'center' });
            setTimeout(function () {
              var p = mk.parentNode;
              if (p) { p.replaceChild(document.createTextNode(mk.textContent || ''), mk); p.normalize(); }
            }, 3500);
            return true;
          } catch (e) {}
        }
        seenCount++;
        pos = found + rawPhrase.length;
      }
    }
    return false;
  }

  /* --- Turn-Aware Scanner with 80-90% Duplicate Turn Folding & Allowed Non-Example Filter --- */
  function doSpansOverlap(aStart, aEnd, bStart, bEnd) {
    if (aStart < 0 || aEnd < 0 || bStart < 0 || bEnd < 0) return false;
    var overlap = Math.min(aEnd, bEnd) - Math.max(aStart, bStart);
    if (overlap <= 0) return false;
    var minLen = Math.min(aEnd - aStart, bEnd - bStart);
    return overlap >= Math.max(4, Math.floor(minLen * 0.5));
  }

  function scanCurrentThread() {
    var blocks = getAiMessageContainers();
    var totalTurns = blocks.length;

    var turnSegments = [];
    var cursor = 0;
    blocks.forEach(function (blk, bIdx) {
      var tText = (window.TMCore && typeof window.TMCore.getCleanText === 'function')
        ? window.TMCore.getCleanText(blk)
        : (blk.innerText || '');
      var turnModel = (window.TMCore && typeof window.TMCore.getModelForTurn === 'function')
        ? window.TMCore.getModelForTurn(bIdx + 1)
        : '';
      turnSegments.push({
        turnIndex: bIdx,
        turnNumber: bIdx + 1,
        modelName: turnModel,
        isLatestTurn: bIdx === totalTurns - 1,
        start: cursor,
        end: cursor + tText.length,
        text: tText
      });
      cursor += tText.length + 2;
    });

    function resolveTurnForOffset(absOffset) {
      for (var ti = 0; ti < turnSegments.length; ti++) {
        if (absOffset >= turnSegments[ti].start && absOffset <= turnSegments[ti].end) {
          return turnSegments[ti];
        }
      }
      return turnSegments[turnSegments.length - 1] || { turnIndex: 0, turnNumber: 1, isLatestTurn: true };
    }

    var fullText = turnSegments.map(function (s) { return s.text; }).join('\n\n');
    var rawResults = [];

    state.watchlist.forEach(function (item) {
      var occs = [];
      var searchNeedle = (item.phrase || '').trim();
      var groupKey = 'wl-' + item.id;
      var ruleCats = (item.rules && item.rules.length) ? item.rules : [item.rule || 'Watchlist Rule'];
      if (searchNeedle) {
        var lowerFull = fullText.toLowerCase();
        var lowerNeedle = searchNeedle.toLowerCase();
        var pos = 0;
        var found;
        while ((found = lowerFull.indexOf(lowerNeedle, pos)) !== -1) {
          var endPos = found + searchNeedle.length;
          /* Strict whole-word boundary check: prevents "soft" matching "softening" and "formed" matching "transformed"/"half-formed" */
          if (hasCleanWordBoundaries(fullText, found, endPos)) {
            var matchedSlice = fullText.slice(found, endPos);
            var sentenceCtx = extractSurroundingSentence(fullText, found, endPos);
            if (!isExcludedByRuleContext(item, matchedSlice, sentenceCtx) && !isMatchSuppressedByAllowedExamples([groupKey].concat(ruleCats), matchedSlice, sentenceCtx, null)) {
              var idx = occs.length;
              var tInfo = resolveTurnForOffset(found);
              occs.push({
                uid: groupKey + '::' + idx,
                text: matchedSlice,
                context: sentenceCtx,
                contextTokens: tokenize(sentenceCtx),
                turnIndex: tInfo.turnIndex,
                turnNumber: tInfo.turnNumber,
                modelName: tInfo.modelName || '',
                totalTurns: totalTurns,
                isLatestTurn: tInfo.isLatestTurn,
                start: found,
                end: endPos,
                occurrenceIndex: idx
              });
            }
          }
          pos = endPos;
        }
      }

      /* Respect Frequency / Overuse Cap mode if configured on a Watchlist item */
      if (item.mode === 'cap') {
        var minCap = parseInt(item.minPerReply || item.minPerParagraph || 3, 10);
        if (occs.length < minCap) occs = [];
      }

      if (occs.length > 0) {
        var ruleLabel = ruleCats.join(' + ');
        var wlTier = getWatchlistTier(item);
        rawResults.push({
          key: groupKey,
          watchlistId: item.id,
          ruleId: ruleCats[0],
          category: ruleCats[0],
          origin: 'watchlist',
          tier: wlTier,
          ruleMode: item.mode || 'hard',
          originLabel: wlTier === 2 ? 'T2: Frequent' : 'T3: Flagged',
          conceptGroup: item.conceptGroup || (detectStructuralPattern(item.phrase) === 'negation_triplet' ? 'negation_cadence' : ''),
          title: ruleLabel,
          snippet: item.phrase,
          occurrences: occs,
          count: occs.length,
          isRepeat: occs.length > 1,
          guidance: item.note || ('Replace or rewrite phrasing matching: "' + item.phrase + '"')
        });
      }
    });

    var activeAgKey = getActiveAgentKey();
    getAllMonitoredRuleList().forEach(function (rule) {
      if (!isRuleEnabled(rule)) return;
      /* Per-Agent Tier 1 scoping: if a Tier 1 rule belongs to a specific Agent, only run it for that Agent! */
      if (getRuleTier(rule) === 1 && rule.agentKey && activeAgKey && rule.agentKey !== activeAgKey) return;
      var rx = getCompiledRegex(rule);
      if (!rx) return;
      try {
        var occs = [];
        var seenCountByNorm = {};
        var allowKeys = [rule.id, rule.category, rule.name];

        if (rule.minPerParagraph && rule.minPerParagraph > 1) {
          var paraCursor = 0;
          /* TypingMind separates paragraphs inside a reply with single \n as well as \n\n — split on ANY line break so Cap: 3+/para checks each individual paragraph! */
          var paraParts = fullText.split(/(\r?\n+)/);
          for (var pIdx = 0; pIdx < paraParts.length; pIdx++) {
            var segment = paraParts[pIdx];
            if (pIdx % 2 === 0 && segment.trim()) {
              var localRx = new RegExp(rx.source, rx.flags.indexOf('g') !== -1 ? rx.flags : (rx.flags + 'g'));
              var pm;
              var validInPara = [];
              while ((pm = localRx.exec(segment)) !== null) {
                if (!pm[0]) { localRx.lastIndex++; continue; }
                var absStart = paraCursor + pm.index;
                var absEnd = absStart + pm[0].length;
                if (!hasCleanWordBoundaries(fullText, absStart, absEnd)) continue;
                var sCtx = extractSurroundingSentence(fullText, absStart, absEnd);
                if (isExcludedByRuleContext(rule, pm[0], sCtx)) continue;
                if (isMatchSuppressedByAllowedExamples(allowKeys, pm[0], sCtx, rule)) continue;
                validInPara.push({ text: pm[0], start: absStart, end: absEnd, ctx: sCtx });
              }
              if (validInPara.length >= rule.minPerParagraph) {
                validInPara.forEach(function (vHit) {
                  var normKey = vHit.text.toLowerCase();
                  var idxInDoc = seenCountByNorm[normKey] || 0;
                  seenCountByNorm[normKey] = idxInDoc + 1;
                  var tInfoP = resolveTurnForOffset(vHit.start);
                  occs.push({
                    uid: rule.id + '::' + occs.length,
                    text: vHit.text,
                    context: vHit.ctx,
                    contextTokens: tokenize(vHit.ctx),
                    turnIndex: tInfoP.turnIndex,
                    turnNumber: tInfoP.turnNumber,
                    modelName: tInfoP.modelName || '',
                    totalTurns: totalTurns,
                    isLatestTurn: tInfoP.isLatestTurn,
                    start: vHit.start,
                    end: vHit.end,
                    occurrenceIndex: idxInDoc
                  });
                });
              }
            }
            paraCursor += segment.length;
          }
        } else {
          var m;
          while ((m = rx.exec(fullText)) !== null) {
            if (!m[0]) { rx.lastIndex++; continue; }
            var absS = m.index;
            var absE = m.index + m[0].length;
            if (!hasCleanWordBoundaries(fullText, absS, absE)) continue;
            var sCtx2 = extractSurroundingSentence(fullText, absS, absE);
            if (isExcludedByRuleContext(rule, m[0], sCtx2)) continue;
            if (!isMatchSuppressedByAllowedExamples(allowKeys, m[0], sCtx2, rule)) {
              var normKey2 = m[0].toLowerCase();
              var idxInDoc2 = seenCountByNorm[normKey2] || 0;
              seenCountByNorm[normKey2] = idxInDoc2 + 1;
              var tInfoM = resolveTurnForOffset(absS);
              occs.push({
                uid: rule.id + '::' + occs.length,
                text: m[0],
                context: sCtx2,
                contextTokens: tokenize(sCtx2),
                turnIndex: tInfoM.turnIndex,
                turnNumber: tInfoM.turnNumber,
                modelName: tInfoM.modelName || '',
                totalTurns: totalTurns,
                isLatestTurn: tInfoM.isLatestTurn,
                start: absS,
                end: absE,
                occurrenceIndex: idxInDoc2
              });
            }
          }
          /* Enforce Overuse Cap per Reply if rule.minPerReply > 1 */
          if (rule.minPerReply && rule.minPerReply > 1 && occs.length > 0) {
            var countByTurn = {};
            occs.forEach(function (o) { countByTurn[o.turnIndex] = (countByTurn[o.turnIndex] || 0) + 1; });
            occs = occs.filter(function (o) { return countByTurn[o.turnIndex] >= rule.minPerReply; });
          }
        }

        if (occs.length > 0) {
          var origin = rule.docSource === 'guideline'
            ? 'guideline'
            : (rule.origin || 'builtin');
          var rTier = getRuleTier(rule);
          var originLabel = rTier === 1
            ? (rule.docSource === 'guideline' ? 'T1: Guidelines' : 'T1: System')
            : (origin === 'custom' ? 'T2: Custom' : 'T2: Editorial Habit');

          var inferredMode = rule.mode || ((rule.minPerParagraph > 1 || rule.minPerReply > 1) ? 'cap' : 'hard');
          rawResults.push({
            key: rule.id,
            ruleId: rule.id,
            category: rule.category || rule.name,
            origin: origin,
            tier: rTier,
            ruleMode: inferredMode,
            originLabel: originLabel,
            conceptGroup: rule.conceptGroup || '',
            title: rule.name || rule.category,
            snippet: occs[0].text,
            occurrences: occs,
            count: occs.length,
            isRepeat: occs.length > 1,
            guidance: rule.guidance || ('Revise pattern to follow: ' + (rule.name || rule.category))
          });
        }
      } catch (e) {}
    });

    /* Priority strictly follows the 3-Tier hierarchy: Tier 1 (Guidelines/System) > Tier 2 (Frequent/Editorial) > Tier 3 (Personal Flag) */
    var originTieBreak = { guideline: 1, system: 2, custom: 3, watchlist: 4, builtin: 5 };
    rawResults.sort(function (a, b) {
      var ta = getOffenceTier(a);
      var tb = getOffenceTier(b);
      if (ta !== tb) return ta - tb;
      return (originTieBreak[a.origin] || 9) - (originTieBreak[b.origin] || 9);
    });

    var mergedResults = [];
    rawResults.forEach(function (cand) {
      var candNormTitle = (cand.title || '').trim().toLowerCase();
      var survivingOccs = [];

      cand.occurrences.forEach(function (cOcc) {
        var cNormText = (cOcc.text || '').trim().toLowerCase();
        var matchedKeeper = null;

        for (var i = 0; i < mergedResults.length; i++) {
          var kept = mergedResults[i];
          var sameConcept = cand.conceptGroup && kept.conceptGroup && cand.conceptGroup === kept.conceptGroup;
          var sameRuleTitle = candNormTitle && (kept.title || '').trim().toLowerCase() === candNormTitle;

          var hasOverlappingOcc = kept.occurrences.some(function (kOcc) {
            if (doSpansOverlap(cOcc.start, cOcc.end, kOcc.start, kOcc.end)) return true;
            var kNormText = (kOcc.text || '').trim().toLowerCase();
            if (cNormText && kNormText && cNormText === kNormText && (sameConcept || sameRuleTitle)) return true;
            return false;
          });

          if (hasOverlappingOcc) {
            matchedKeeper = kept;
            break;
          }
        }

        if (matchedKeeper) {
          if (!matchedKeeper._origins) matchedKeeper._origins = [matchedKeeper.origin];
          if (matchedKeeper._origins.indexOf(cand.origin) === -1) {
            matchedKeeper._origins.push(cand.origin);
            matchedKeeper.isDoubleOffence = true;
            matchedKeeper.doubleOffenceLabel = '⚡ DOUBLE OFFENCE (' + matchedKeeper._origins.map(function (o) {
              return o === 'guideline' ? 'Guidelines' : (o === 'system' ? 'System' : (o === 'watchlist' ? 'Watchlist' : (o === 'custom' ? 'Custom' : 'Detector')));
            }).join(' + ') + ')';
          }
        } else {
          survivingOccs.push(cOcc);
        }
      });

      if (survivingOccs.length > 0) {
        for (var a = 0; a < survivingOccs.length; a++) {
          var earlier = survivingOccs[a];
          earlier.isSupersededDuplicate = false;
          var eCtxNorm = (earlier.context || earlier.text || '').toLowerCase().trim();
          for (var b = a + 1; b < survivingOccs.length; b++) {
            var later = survivingOccs[b];
            if (later.turnIndex <= earlier.turnIndex) continue;
            var lCtxNorm = (later.context || later.text || '').toLowerCase().trim();
            var isDup = (eCtxNorm === lCtxNorm || (eCtxNorm.length >= 18 && (lCtxNorm.indexOf(eCtxNorm) !== -1 || eCtxNorm.indexOf(lCtxNorm) !== -1)));
            if (!isDup && earlier.contextTokens && later.contextTokens && earlier.contextTokens.length >= 3) {
              if (jaccardSimilarity(earlier.contextTokens, later.contextTokens) >= 0.72) isDup = true;
            }
            if (isDup) {
              earlier.isSupersededDuplicate = true;
              later.carriedOverCount = (later.carriedOverCount || 0) + 1;
              break;
            }
          }
        }

        var primaryOccs = survivingOccs.filter(function (o) { return !o.isSupersededDuplicate; });
        var supersededOccs = survivingOccs.filter(function (o) { return o.isSupersededDuplicate; });

        cand.occurrences = survivingOccs;
        cand.primaryOccurrences = primaryOccs;
        cand.supersededOccurrences = supersededOccs;
        cand.snippet = (primaryOccs[0] || survivingOccs[0]).text;
        cand.count = primaryOccs.length;
        cand.totalCount = survivingOccs.length;
        cand.isRepeat = primaryOccs.length > 1;
        cand._origins = [cand.origin];
        mergedResults.push(cand);
      }
    });

    /* Filter out any rules the user marked "🙈 Fine in This Chat" */
    var dismissedMap = getDismissedMapForCurrentChat();
    var visibleResults = mergedResults.filter(function (r) { return !dismissedMap[r.key]; });

    /* Attach computed severity metadata to every visible offence */
    visibleResults.forEach(function (r) {
      r.severity = computeOffenceSeverity(r);
    });

    return { offences: visibleResults, totalTurns: totalTurns };
  }

function stripExistingPatchFromPromptText(text) {
    var raw = String(text || '');
    if (!raw) return '';
    return raw
      .replace(/(?:\n{0,2})(?:Surgical Line-Patch Request|Style Constraints for Next Continuation|Revise this passage:|Strict Rewrite \/ Cut:|Revise ONLY this passage from your previous response|Regarding the passage around|Fuzzy Context Revision|Revise ONLY the highlighted target)[\s\S]*$/i, '')
      .trim();
  }

  function findMainComposerInput() {
    var nodes = document.querySelectorAll('textarea, [contenteditable="true"]');
    for (var i = 0; i < nodes.length; i++) {
      if (nodes[i].closest('#' + POPOVER_ID + ', #' + DRAWER_ID + ', #' + PATCH_QUEUE_TRAY_ID)) continue;
      var r = nodes[i].getBoundingClientRect();
      if (r.width > 140 && r.height > 20) return nodes[i];
    }
    return null;
  }

  function readMainComposerText() {
    var box = findMainComposerInput();
    if (!box) return '';
    return String(box.tagName === 'TEXTAREA' ? (box.value || '') : (box.innerText || '')).trim();
  }

  function writeMainComposerText(nextValue, replaceAll) {
    var inputBox = findMainComposerInput();
    if (!inputBox) return null;
    inputBox.focus();
    if (inputBox.tagName === 'TEXTAREA') {
      var existing = replaceAll ? '' : stripExistingPatchFromPromptText(inputBox.value || '');
      var prefix = existing ? existing + '\n\n' : '';
      var val = prefix + nextValue;
      var nativeSetter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set;
      nativeSetter.call(inputBox, val);
      inputBox.dispatchEvent(new Event('input', { bubbles: true }));
    } else {
      var existingEdit = replaceAll ? '' : stripExistingPatchFromPromptText(inputBox.innerText || '');
      var nextEdit = existingEdit ? existingEdit + '\n\n' + nextValue : nextValue;
      inputBox.innerText = nextEdit;
      inputBox.dispatchEvent(new Event('input', { bubbles: true }));
    }
    return inputBox;
  }

  function insertIntoPrompt(textToInsert) {
    writeMainComposerText(textToInsert, false);
  }

  /* =====================================================================
     MULTI-EDIT PATCH QUEUE TRAY (Keeps mobile/desktop prompt box clean!)
     ===================================================================== */
  var patchQueue = [];
  var patchQueueShowInstructions = false;
  var patchQueueSendingLock = false;

  function buildAltSuffixForItem(item) {
    if (!item || item.altMode !== 'multi') {
      return 'Output ONLY ONE revised version of the highlighted target.';
    }
    var cnt = (item.altCount >= 3 && item.altCount <= 5) ? item.altCount : 3;
    var labels = [];
    for (var i = 1; i <= cnt; i++) labels.push('"Option ' + i + ':"');
    return 'Provide ' + cnt + ' distinct alternative revisions of the highlighted target, each starting on its own line with ' + labels.join(', ') + ' followed by the revised text.';
  }

  function compilePatchQueuePrompt(extraNote) {
    if (!patchQueue.length) return '';
    var globalExtra = String(extraNote || '').trim();

    if (patchQueue.length === 1) {
      var it = patchQueue[0];
      var combinedNote = [it.note || '', globalExtra].filter(Boolean).join(' — ');
      var ctxBlock = 'Paragraph context (for reference only; do NOT edit non-highlighted text):\n> "' + (it.markedContext || it.quote) + '"';
      var altLine = '\n' + buildAltSuffixForItem(it);
      if (it.mode === 'fuzzy') {
        return 'Fuzzy Context Revision (use surrounding paragraph only for tone/flow context; revise ONLY the highlighted target):\nHighlighted target: "' +
          it.quote + '"\n' + ctxBlock + '\nRevision direction: ' + (combinedNote || 'Improve flow and naturalness while preserving intent.') + altLine;
      }
      if (it.mode === 'strict') {
        return 'Strict Rewrite / Cut (use paragraph context only to locate the passage; replace ONLY the highlighted target with zero changes to surrounding text):\nHighlighted target: "' +
          it.quote + '"\n' + ctxBlock + '\nReplace with: ' + (combinedNote || 'Rewrite cleanly and directly.') + altLine;
      }
      if (it.mode === 'style') {
        var repTag = (it.strikesCount || 0) > 1 ? ' [REPEAT OFFENDER x' + it.strikesCount + ']' : '';
        var catsTxt = (it.categories && it.categories.length) ? (' (' + it.categories.join(' + ') + ')') : '';
        return 'Style Patch' + repTag + catsTxt + ': Modify ONLY the highlighted target "' + it.quote + '" inside the paragraph below' +
          (combinedNote ? (' — Fix: ' + combinedNote) : '') + '.\n' + ctxBlock + altLine;
      }
      return 'Revise ONLY the highlighted target within this paragraph (do NOT alter surrounding context or regenerate the whole reply):\nHighlighted target: "' +
        it.quote + '"\n' + ctxBlock + '\nRevision direction: ' + (combinedNote || 'Revise cleanly.') + altLine;
    }

    /* 2+ queued edits -> Exact multi-target format parsed natively by TMBranchPatcher! */
    var lines = [
      'Surgical Line-Patch Request (revise ONLY the highlighted target inside each Target block below; do NOT alter surrounding text or regenerate the whole story):'
    ];
    if (globalExtra) {
      lines.push('Overall note: ' + globalExtra);
    }
    var modeRuleDesc = {
      fuzzy: 'Fuzzy Context Revision — blend with surrounding paragraph tone, revise ONLY the highlighted target',
      patch: 'Targeted Patch — anchor with context, revise ONLY the highlighted target',
      strict: 'Strict Rewrite / Cut — strictly replace/cut ONLY the highlighted target with zero surrounding edits',
      style: 'Style Patch — fix flagged style issue in ONLY the highlighted target'
    };
    patchQueue.forEach(function (item, idx) {
      var turnTag = (typeof item.turnIndex === 'number' && item.turnIndex >= 0) ? (' [Assistant Turn #' + (item.turnIndex + 1) + ']') : '';
      lines.push('');
      lines.push('Target #' + (idx + 1) + turnTag + ' (' + (modeRuleDesc[item.mode] || modeRuleDesc.patch) + '):');
      lines.push('> "' + item.quote + '"');
      if (item.markedContext && item.markedContext !== item.quote) {
        lines.push('Paragraph context (reference only): > "' + item.markedContext + '"');
      }
      if (item.categories && item.categories.length) {
        lines.push('Style Rule(s): ' + item.categories.join(' + '));
      }
      lines.push('Revision direction: ' + (item.note ? item.note : 'Revise cleanly to match story style.'));
    });
    var tLabels = patchQueue.map(function (_x, i) { return '"Target #' + (i + 1) + ':"'; });
    lines.push('');
    lines.push('Output format: Return ONLY the revised replacement text for each target, labeled ' + tLabels.join(', ') + ' in order (one clean replacement per target; do NOT include [Assistant Turn] tags, commentary, or surrounding unchanged paragraphs).');
    return lines.join('\n');
  }

  function findTypingMindSendButton() {
    var endPart = document.querySelector('[data-element-id="chat-space-end-part"]') || document;
    var direct = endPart.querySelector('button[data-element-id="send-button"], button[aria-label="Send"], button[aria-label*="Send message"], button[type="submit"]');
    if (direct && !direct.disabled) return direct;
    var btns = endPart.querySelectorAll('button');
    for (var i = btns.length - 1; i >= 0; i--) {
      var b = btns[i];
      if (b.disabled || b.closest('[data-tm-ui="1"]')) continue;
      var lbl = ((b.getAttribute('aria-label') || '') + ' ' + (b.title || '') + ' ' + (b.textContent || '')).toLowerCase();
      if (/\bsend\b/.test(lbl)) return b;
    }
    return null;
  }

  function clearPatchQueue() {
    patchQueue = [];
    patchQueueShowInstructions = false;
    renderPatchQueueTray();
  }

  function dispatchCompiledPatchQueue(opts) {
    opts = opts || {};
    if (!patchQueue.length) return;
    var extraNote = readMainComposerText();
    var compiled = compilePatchQueuePrompt(extraNote);
    var batchTargets = patchQueue.map(function (it) {
      return { turnIndex: it.turnIndex, originalQuote: it.quote };
    });

    if (window.TMBranchPatcher && typeof window.TMBranchPatcher.setOriginBatch === 'function') {
      window.TMBranchPatcher.setOriginBatch(batchTargets);
    }

    if (opts.loadRawOnly) {
      clearPatchQueue();
      writeMainComposerText(compiled, true);
      return;
    }

    var first = patchQueue[0];
    if (isBranchAppendToggleOn() && window.TMBranchPatcher && typeof window.TMBranchPatcher.appendToLastPrompt === 'function') {
      clearPatchQueue();
      window.TMBranchPatcher.appendToLastPrompt(first.quote, first.turnIndex, compiled, true, { autoSubmit: !!opts.autoSubmit });
      return;
    }

    /* New-prompt send: inject full hidden instructions + queued targets right into composer and submit cleanly */
    patchQueueSendingLock = true;
    clearPatchQueue();
    var box = writeMainComposerText(compiled, true);
    if (opts.autoSubmit && box) {
      setTimeout(function () {
        var sendBtn = findTypingMindSendButton();
        if (sendBtn) {
          sendBtn.click();
        } else {
          box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true }));
        }
        setTimeout(function () { patchQueueSendingLock = false; }, 350);
      }, 45);
    } else {
      setTimeout(function () { patchQueueSendingLock = false; }, 120);
    }
  }

  function enqueuePatchItem(itemDef) {
    var cleanQ = String((itemDef && itemDef.quote) || '').trim();
    if (!cleanQ) return;
    var tIdx = (itemDef && typeof itemDef.turnIndex === 'number') ? itemDef.turnIndex : currentSelectionTurnIdx;
    var existing = null;
    for (var i = 0; i < patchQueue.length; i++) {
      if (patchQueue[i].quote === cleanQ && patchQueue[i].turnIndex === tIdx) {
        existing = patchQueue[i];
        break;
      }
    }
    if (existing) {
      existing.mode = itemDef.mode || existing.mode;
      existing.modeLabel = itemDef.modeLabel || existing.modeLabel;
      if (itemDef.note) existing.note = itemDef.note;
      existing.altMode = itemDef.altMode || existing.altMode;
      existing.altCount = itemDef.altCount || existing.altCount;
      if (itemDef.categories && itemDef.categories.length) existing.categories = itemDef.categories;
    } else {
      patchQueue.push({
        id: 'pq-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
        mode: itemDef.mode || 'patch',
        modeLabel: itemDef.modeLabel || '🩹 Patch',
        quote: cleanQ,
        turnIndex: tIdx,
        markedContext: itemDef.markedContext || currentSelectionContextText || cleanQ,
        note: String(itemDef.note || '').trim(),
        altMode: itemDef.altMode || 'single',
        altCount: itemDef.altCount || 3,
        categories: itemDef.categories || [],
        strikesCount: itemDef.strikesCount || 0
      });
    }
    renderPatchQueueTray();
    if (window.TMCore && typeof window.TMCore.showToast === 'function') {
      window.TMCore.showToast('🩹 Queued edit #' + patchQueue.length + ' (prompt stays clean — tap Send or highlight more!)', 2400);
    }
  }

  function renderPatchQueueTray() {
    var tray = document.getElementById(PATCH_QUEUE_TRAY_ID);
    var endPart = document.querySelector('[data-element-id="chat-space-end-part"]');
    if (!patchQueue.length) {
      if (tray) tray.classList.remove('has-items');
      return;
    }
    ensureStyle();
    if (!tray) {
      tray = document.createElement('div');
      tray.id = PATCH_QUEUE_TRAY_ID;
      tray.setAttribute('data-tm-ui', '1');
    }
    if (endPart && tray.parentElement !== endPart) {
      endPart.insertBefore(tray, endPart.firstChild);
    } else if (!endPart && !tray.parentElement && document.body) {
      tray.style.cssText = 'position:fixed;bottom:78px;left:10px;right:10px;z-index:9990;';
      document.body.appendChild(tray);
    }
    tray.classList.add('has-items');
    tray.innerHTML = '';

    var head = document.createElement('div');
    head.className = 'tm-sl-pq-head';

    var title = document.createElement('div');
    title.className = 'tm-sl-pq-title';
    title.textContent = '🩹 Queued Edits (' + patchQueue.length + ')';
    var modeHint = document.createElement('span');
    modeHint.style.cssText = 'font-size:10px;color:#9ca3af;font-weight:500;';
    modeHint.textContent = isBranchAppendToggleOn() ? '· Branch Append' : '· Instructions hidden';
    title.appendChild(modeHint);

    var acts = document.createElement('div');
    acts.className = 'tm-sl-pq-actions';

    var previewDiv = document.createElement('div');
    previewDiv.className = 'tm-sl-pq-preview' + (patchQueueShowInstructions ? ' open' : '');
    function refreshPreviewText() {
      previewDiv.textContent = compilePatchQueuePrompt(readMainComposerText());
    }

    var instrBtn = document.createElement('button');
    instrBtn.type = 'button';
    instrBtn.className = 'tm-sl-pop-btn' + (patchQueueShowInstructions ? ' audit active' : '');
    instrBtn.textContent = patchQueueShowInstructions ? '🙈 Hide Rules' : '👁 Instructions';
    instrBtn.title = 'Inspect the exact hidden patch instructions that will be sent to the AI';
    instrBtn.onclick = function (e) {
      e.stopPropagation();
      patchQueueShowInstructions = !patchQueueShowInstructions;
      if (patchQueueShowInstructions) refreshPreviewText();
      renderPatchQueueTray();
    };

    var rawBtn = document.createElement('button');
    rawBtn.type = 'button';
    rawBtn.className = 'tm-sl-pop-btn';
    rawBtn.textContent = '📋 Raw';
    rawBtn.title = 'Expand full prompt text into the composer box for manual editing';
    rawBtn.onclick = function (e) {
      e.stopPropagation();
      dispatchCompiledPatchQueue({ loadRawOnly: true });
    };

    var clrBtn = document.createElement('button');
    clrBtn.type = 'button';
    clrBtn.className = 'tm-sl-pop-btn warn';
    clrBtn.textContent = '✕ Clear';
    clrBtn.onclick = function (e) {
      e.stopPropagation();
      clearPatchQueue();
    };

    var sendBtn = document.createElement('button');
    sendBtn.type = 'button';
    sendBtn.className = 'tm-sl-pop-btn emerald active';
    sendBtn.textContent = '📤 Send (' + patchQueue.length + ')';
    sendBtn.title = 'Attach hidden patch instructions and send all queued edits together';
    sendBtn.onclick = function (e) {
      e.stopPropagation();
      dispatchCompiledPatchQueue({ autoSubmit: true });
    };

    acts.appendChild(instrBtn);
    acts.appendChild(rawBtn);
    acts.appendChild(clrBtn);
    acts.appendChild(sendBtn);
    head.appendChild(title);
    head.appendChild(acts);
    tray.appendChild(head);

    var list = document.createElement('div');
    list.className = 'tm-sl-pq-list';
    patchQueue.forEach(function (item, idx) {
      var row = document.createElement('div');
      row.className = 'tm-sl-pq-item';

      var top = document.createElement('div');
      top.className = 'tm-sl-pq-item-top';

      var qDiv = document.createElement('div');
      qDiv.className = 'tm-sl-pq-quote';
      var tag = document.createElement('span');
      tag.className = 'tm-sl-pq-tag ' + (item.mode || 'patch');
      var turnTxt = (typeof item.turnIndex === 'number' && item.turnIndex >= 0) ? (' · T' + (item.turnIndex + 1)) : '';
      tag.textContent = '#' + (idx + 1) + ' ' + item.modeLabel + turnTxt + (item.altMode === 'multi' ? (' · ' + item.altCount + ' alts') : '');
      qDiv.appendChild(tag);
      var qSpan = document.createElement('span');
      qSpan.textContent = '"' + (item.quote.length > 140 ? (item.quote.slice(0, 140) + '…') : item.quote) + '"';
      qDiv.appendChild(qSpan);

      var rmBtn = document.createElement('button');
      rmBtn.type = 'button';
      rmBtn.className = 'tm-sl-close-x';
      rmBtn.textContent = '✕';
      rmBtn.title = 'Remove queued edit #' + (idx + 1);
      rmBtn.onclick = function (e) {
        e.stopPropagation();
        patchQueue.splice(idx, 1);
        renderPatchQueueTray();
      };

      top.appendChild(qDiv);
      top.appendChild(rmBtn);
      row.appendChild(top);

      var noteInp = document.createElement('input');
      noteInp.type = 'text';
      noteInp.className = 'tm-sl-pq-note';
      noteInp.placeholder = 'Optional edit note for #' + (idx + 1) + ' (e.g. make more visceral, cut meta phrasing)...';
      noteInp.value = item.note || '';
      noteInp.oninput = function () {
        item.note = noteInp.value;
        if (patchQueueShowInstructions) refreshPreviewText();
      };
      row.appendChild(noteInp);
      list.appendChild(row);
    });
    tray.appendChild(list);

    if (patchQueueShowInstructions) refreshPreviewText();
    tray.appendChild(previewDiv);
  }

  /* Auto-wrap queued edits seamlessly if user taps TypingMind's own Send button or presses Enter in the main composer */
  document.addEventListener('click', function (e) {
    if (!patchQueue.length || patchQueueSendingLock) return;
    var btn = e.target && e.target.closest ? e.target.closest('button') : null;
    if (!btn || btn.closest('[data-tm-ui="1"]')) return;
    if (!btn.closest('[data-element-id="chat-space-end-part"]')) return;
    var did = (btn.getAttribute('data-element-id') || '').toLowerCase();
    var lbl = ((btn.getAttribute('aria-label') || '') + ' ' + (btn.title || '') + ' ' + (btn.textContent || '')).toLowerCase();
    if (did === 'send-button' || btn.type === 'submit' || /\bsend\b/.test(lbl)) {
      e.preventDefault();
      e.stopPropagation();
      dispatchCompiledPatchQueue({ autoSubmit: true });
    }
  }, true);

  document.addEventListener('keydown', function (e) {
    if (!patchQueue.length || patchQueueSendingLock) return;
    if (e.key !== 'Enter' || e.shiftKey || e.ctrlKey || e.altKey || e.metaKey) return;
    var t = e.target;
    if (!t || t.closest('[data-tm-ui="1"]')) return;
    if (t.tagName === 'TEXTAREA' && t.closest('[data-element-id="chat-space-end-part"]')) {
      e.preventDefault();
      e.stopPropagation();
      dispatchCompiledPatchQueue({ autoSubmit: true });
    }
  }, true);
  /* --- Unified Selection Popover (Wider Resizable Desktop Window + Mobile Half-Screen Sheet) --- */
  function extractSelectionScopes(sourceNode, selectedText) {
    var cleanSel = (selectedText || '').trim();
    var paraText = cleanSel;
    var elNode = sourceNode ? (sourceNode.nodeType === 1 ? sourceNode : sourceNode.parentElement) : null;
    var blockEl = elNode ? elNode.closest('p, li, blockquote') : null;

    if (blockEl) {
      var clone = blockEl.cloneNode(true);
      clone.querySelectorAll('.tm-bp-patched-pill, .tm-bp-original-text, .tm-bp-turn-bar, .tm-tf-header-strip').forEach(function (n) { n.remove(); });
      var fullPara = (clone.innerText || '').trim();
      if (fullPara) paraText = fullPara;
    }

    var markedContext = paraText;
    if (cleanSel && paraText && paraText.toLowerCase().indexOf(cleanSel.toLowerCase()) !== -1) {
      markedContext = paraText.replace(
        new RegExp(cleanSel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'),
        '【HIGHLIGHTED TARGET: ' + cleanSel + '】'
      );
    } else if (cleanSel) {
      markedContext = '【HIGHLIGHTED TARGET: ' + cleanSel + '】';
    }

    return {
      line: cleanSel,
      paragraph: paraText,
      markedContext: markedContext
    };
  }

  function isBranchAppendToggleOn() {
    if (window.TMBranchPatcher && typeof window.TMBranchPatcher.isBranchAppendMode === 'function') {
      return !!window.TMBranchPatcher.isBranchAppendMode();
    }
    return state.patchMode === 'branch';
  }

  function setBranchAppendToggle(nextVal) {
    var enabled = !!nextVal;
    if (window.TMBranchPatcher && typeof window.TMBranchPatcher.setBranchAppendMode === 'function') {
      window.TMBranchPatcher.setBranchAppendMode(enabled);
    }
    state.patchMode = enabled ? 'branch' : 'line';
    saveJSON(KEYS.patchMode, state.patchMode);
  }

  function dispatchPopoverPatchAction(originQuote, directiveBody, fullPromptFallback) {
    var cleanOrigin = (originQuote || currentSelectionText || '').trim();
    if (!cleanOrigin) return;

    if (window.TMBranchPatcher && typeof window.TMBranchPatcher.setOriginBatch === 'function') {
      window.TMBranchPatcher.setOriginBatch([{ turnIndex: currentSelectionTurnIdx, originalQuote: cleanOrigin }]);
    }

    if (isBranchAppendToggleOn() && window.TMBranchPatcher && typeof window.TMBranchPatcher.appendToLastPrompt === 'function') {
      window.TMBranchPatcher.appendToLastPrompt(cleanOrigin, currentSelectionTurnIdx, directiveBody, true, { autoSubmit: false });
    } else {
      insertIntoPrompt(fullPromptFallback);
    }
  }

  function hidePopover() {
    var pop = document.getElementById(POPOVER_ID);
    if (pop) pop.style.display = 'none';
  }

  function openAuditPopoverForText(text, anchorRect, startExpanded, sourceNode) {
    var pop = document.getElementById(POPOVER_ID);
    if (!pop || !text) return;

    currentSelectionText = text;
    currentSelectionTurnIdx = (window.TMBranchPatcher && typeof window.TMBranchPatcher.findAssistantTurnIndexForNode === 'function')
      ? window.TMBranchPatcher.findAssistantTurnIndexForNode(sourceNode)
      : -1;
    var scopes = extractSelectionScopes(sourceNode, text);
    currentSelectionParagraphText = scopes.paragraph;
    currentSelectionContextText = scopes.markedContext;

    var repeatBanner = pop.children[1];
    var match = findWatchlistMatch(text);
    if (repeatBanner) {
      if (match) {
        repeatBanner.style.display = 'block';
        var label = (match.entry.rules && match.entry.rules.length) ? match.entry.rules.join(' + ') : match.entry.rule;
        var stCount = match.entry.strikes || 1;
        repeatBanner.innerHTML = (stCount >= 2
          ? '<span class="tm-sl-badge-repeat">🔥 REPEAT OFFENDER (x' + stCount + ')</span> '
          : '<span class="tm-sl-tier-3">🟡 Existing Flag</span> ') +
          '<span style="font-size:11px;color:#fcd34d;">' + label + '</span>';
      } else {
        repeatBanner.style.display = 'none';
      }
    }

    if (pop._syncBranchButtons) pop._syncBranchButtons();

    pop.style.display = 'flex';
    if (anchorRect) {
      pop.classList.remove('mobile-sheet');
      var popWidth = Math.min(window.innerWidth - 24, Math.max(460, pop.offsetWidth || 640));
      var topPos = Math.min(window.innerHeight - 360, Math.round(anchorRect.bottom + 42));
      var leftPos = Math.max(12, Math.min(window.innerWidth - popWidth - 12, Math.round(anchorRect.left)));
      pop.style.top = Math.max(54, topPos) + 'px';
      pop.style.left = leftPos + 'px';
      pop.style.bottom = 'auto';
      pop.style.right = 'auto';
    } else {
      pop.classList.add('mobile-sheet');
    }

    if (startExpanded && pop._runAutoAudit) {
      pop._runAutoAudit();
    } else if (pop._collapseAutoAudit) {
      pop._collapseAutoAudit();
    }
  }

  function ensurePopover() {
    if (!document.body || document.getElementById(POPOVER_ID)) return;

    var selectedCategories = {};
    var altMode = 'single';
    var altCount = 3;

    var repeatBanner = el(document, 'div', { style: { display: 'none' } });
    var auditSummary = el(document, 'div', { class: 'tm-sl-audit-box' });
    var rulePillsWrap = el(document, 'div', { class: 'tm-sl-rule-pills' });
    var newCatInput = el(document, 'input', { type: 'text', class: 'tm-sl-input', style: { flex: '1' }, placeholder: 'New rule category (optional)...' });
    var noteInput = el(document, 'input', { type: 'text', class: 'tm-sl-input', placeholder: 'Optional note / desired fix (or reason why it is allowed)...' });
    var auditPanel = el(document, 'div', { class: 'tm-sl-pop-panel' });

    var altCountSelect = el(document, 'select', {
      class: 'tm-sl-select',
      style: { width: 'auto', padding: '4px 6px', fontSize: '11px', display: 'none' },
      title: 'Number of alternative patch answers to request (3 to 5)',
      onchange: function (e) {
        e.stopPropagation();
        var parsed = parseInt(altCountSelect.value, 10);
        altCount = (parsed >= 3 && parsed <= 5) ? parsed : 3;
      }
    }, [3, 4, 5].map(function (n) {
      return el(document, 'option', { value: String(n), text: n + ' alts' });
    }));

    function getAlternativeDirectiveSuffix() {
      if (altMode !== 'multi') {
        return '\nOutput ONLY ONE revised version of the highlighted target.';
      }
      var labels = [];
      for (var i = 1; i <= altCount; i++) labels.push('"Option ' + i + ':"');
      return '\nProvide ' + altCount + ' distinct alternative revisions of the highlighted target, each starting on its own line with ' + labels.join(', ') + ' followed by the revised text.';
    }

    function getContextBlockText() {
      return 'Paragraph context (for reference only; do NOT edit non-highlighted text):\n> "' +
        (currentSelectionContextText || currentSelectionText) + '"';
    }

    var altModeBtn = el(document, 'button', {
      type: 'button',
      class: 'tm-sl-pop-btn',
      title: 'Switch between generating a single revision or 3 to 5 alternative patch options',
      onclick: function (e) {
        e.stopPropagation();
        altMode = altMode === 'single' ? 'multi' : 'single';
        syncAltControls();
      }
    });

    function syncAltControls() {
      var isMulti = altMode === 'multi';
      altModeBtn.className = 'tm-sl-pop-btn' + (isMulti ? ' audit active' : '');
      altModeBtn.textContent = isMulti ? '🎲 Multi' : '1️⃣ Single';
      altCountSelect.style.display = isMulti ? 'inline-block' : 'none';
      altCountSelect.value = String(altCount);
    }

    function renderCategoryPills(autoMatchedList) {
      rulePillsWrap.innerHTML = '';
      var allCats = getAllCategories();
      autoMatchedList.forEach(function (c) {
        if (allCats.indexOf(c) === -1) allCats.unshift(c);
        selectedCategories[c] = true;
      });

      allCats.forEach(function (cat) {
        var isAuto = autoMatchedList.indexOf(cat) !== -1;
        var isChecked = !!selectedCategories[cat];
        rulePillsWrap.appendChild(el(document, 'span', {
          class: 'tm-sl-pill' + (isChecked ? (isAuto ? ' auto' : ' checked') : ''),
          text: (isChecked ? '✓ ' : '+ ') + cat,
          onclick: function (e) {
            e.stopPropagation();
            selectedCategories[cat] = !selectedCategories[cat];
            renderCategoryPills([]);
          }
        }));
      });
    }

    function commitWatchlistSave(alsoSendToPrompt) {
      if (!currentSelectionText) return;
      var chosen = Object.keys(selectedCategories).filter(function (k) { return selectedCategories[k]; });
      if (!chosen.length) chosen = ['Custom Rule'];

      chosen.forEach(function (cat) {
        attachExampleToTarget(cat, currentSelectionText, noteInput.value.trim() || 'Watchlist');
        getAllMonitoredRuleList().forEach(function (r) {
          if (r.category === cat || r.name === cat) attachExampleToTarget(r.id, currentSelectionText, noteInput.value.trim() || 'Watchlist');
        });
      });

      var existingMatch = findWatchlistMatch(currentSelectionText);
      var strikesCount = 1;
      if (existingMatch) {
        existingMatch.entry.strikes = (existingMatch.entry.strikes || 1) + 1;
        existingMatch.entry.rules = chosen;
        existingMatch.entry.lastSeen = Date.now();
        if (noteInput.value.trim()) existingMatch.entry.note = noteInput.value.trim();
        strikesCount = existingMatch.entry.strikes;
      } else {
        state.watchlist.unshift({
          id: 'wl-' + Date.now(),
          phrase: currentSelectionText.slice(0, 260),
          rules: chosen,
          tier: 3,
          source: 'not_this',
          note: noteInput.value.trim(),
          strikes: 1,
          tokens: tokenize(currentSelectionText),
          pattern: detectStructuralPattern(currentSelectionText),
          lastSeen: Date.now()
        });
      }

      invalidateScanCache();
      saveAllState();
      renderAllTargets(true);
      updateToolbarBadge();

      if (alsoSendToPrompt) {
        enqueuePatchItem({
          mode: 'style',
          modeLabel: '🟡 Style',
          quote: currentSelectionText,
          turnIndex: currentSelectionTurnIdx,
          markedContext: currentSelectionContextText || currentSelectionText,
          note: noteInput.value.trim(),
          altMode: altMode,
          altCount: altCount,
          categories: chosen,
          strikesCount: strikesCount
        });
      }

      noteInput.value = '';
      hidePopover();
    }

    var notThisBtn = el(document, 'button', {
      type: 'button',
      class: 'tm-sl-pop-btn warn',
      text: '🚫 Not This',
      onclick: function (e) {
        e.stopPropagation();
        if (auditPanel.classList.contains('open')) {
          auditPanel.classList.remove('open');
          notThisBtn.classList.remove('active');
        } else {
          runAutoAuditInPopover();
        }
      }
    });

    /* Fuzzy: queues clean quote with hidden paragraph-blending instructions */
    var fuzzyQuoteBtn = el(document, 'button', {
      type: 'button',
      class: 'tm-sl-pop-btn audit',
      text: '≈ Fuzzy',
      title: 'Queue a Fuzzy Context edit (instructions stay hidden until sent — highlight more to queue multiple edits!)',
      onclick: function (e) {
        e.stopPropagation();
        if (!currentSelectionText) return;
        enqueuePatchItem({
          mode: 'fuzzy',
          modeLabel: '≈ Fuzzy',
          quote: currentSelectionText,
          turnIndex: currentSelectionTurnIdx,
          markedContext: currentSelectionContextText || currentSelectionText,
          note: noteInput.value.trim(),
          altMode: altMode,
          altCount: altCount
        });
        hidePopover();
      }
    });

    /* Patch: queues clean quote with hidden anchored-patch instructions */
    var quickPatchBtn = el(document, 'button', {
      type: 'button',
      class: 'tm-sl-pop-btn emerald',
      text: '🩹 Patch',
      title: 'Queue a Targeted Patch edit (instructions stay hidden until sent — highlight more to queue multiple edits!)',
      onclick: function (e) {
        e.stopPropagation();
        if (!currentSelectionText) return;
        enqueuePatchItem({
          mode: 'patch',
          modeLabel: '🩹 Patch',
          quote: currentSelectionText,
          turnIndex: currentSelectionTurnIdx,
          markedContext: currentSelectionContextText || currentSelectionText,
          note: noteInput.value.trim(),
          altMode: altMode,
          altCount: altCount
        });
        hidePopover();
      }
    });

    /* Merged Hard + Cut / Strict: queues clean quote with hidden strict-replace instructions */
    var strictHardBtn = el(document, 'button', {
      type: 'button',
      class: 'tm-sl-pop-btn warn',
      text: '✂️ Strict / Hard',
      title: 'Queue a Strict Rewrite / Cut edit (instructions stay hidden until sent — highlight more to queue multiple edits!)',
      onclick: function (e) {
        e.stopPropagation();
        if (!currentSelectionText) return;
        enqueuePatchItem({
          mode: 'strict',
          modeLabel: '✂️ Strict',
          quote: currentSelectionText,
          turnIndex: currentSelectionTurnIdx,
          markedContext: currentSelectionContextText || currentSelectionText,
          note: noteInput.value.trim(),
          altMode: altMode,
          altCount: altCount
        });
        hidePopover();
      }
    });

    var branchToggleBtn = el(document, 'button', {
      type: 'button',
      class: 'tm-sl-pop-btn',
      onclick: function (e) {
        e.stopPropagation();
        setBranchAppendToggle(!isBranchAppendToggleOn());
        syncBranchButtons();
      }
    });

    var spliceSelBtn = el(document, 'button', {
      type: 'button',
      class: 'tm-sl-pop-btn amber',
      text: '🩹 Patch Sel',
      title: 'Splice this highlighted revised text back into the recorded origin passage',
      style: { display: 'none' },
      onclick: function (e) {
        e.stopPropagation();
        if (!currentSelectionText) return;
        hidePopover();
        if (window.TMBranchPatcher && typeof window.TMBranchPatcher.patchBackToOrigin === 'function') {
          window.TMBranchPatcher.patchBackToOrigin(currentSelectionText, null);
        }
      }
    });

    function syncBranchButtons() {
      var isAppend = isBranchAppendToggleOn();
      branchToggleBtn.className = 'tm-sl-pop-btn' + (isAppend ? ' emerald active' : '');
      branchToggleBtn.textContent = isAppend ? '🌿 Branch: Append' : '🌿 Branch: New';
      branchToggleBtn.title = isAppend
        ? 'ON: Clears & loads patch into the origin prompt so submitting creates a 1/2 → 2/2 page. Click to switch to New Prompt.'
        : 'OFF: Inserts patch into a new prompt. Click to switch to Append/Edit Latest Prompt (1/2 → 2/2).';

      var originMeta = (window.TMBranchPatcher && typeof window.TMBranchPatcher.getActiveOrigin === 'function')
        ? window.TMBranchPatcher.getActiveOrigin()
        : null;
      var showSplice = originMeta && originMeta.originalQuote && currentSelectionTurnIdx > originMeta.originTurnIndex;
      spliceSelBtn.style.display = showSplice ? 'inline-flex' : 'none';
    }

    function collapseAutoAuditInPopover() {
      auditPanel.classList.remove('open');
      notThisBtn.classList.remove('active');
    }

    function runAutoAuditInPopover() {
      auditPanel.classList.add('open');
      notThisBtn.classList.add('active');
      auditSummary.textContent = 'Auditing against Agent System Instructions, Guidelines & Watchlist...';
      selectedCategories = {};

      var snippet = currentSelectionText;
      var match = findWatchlistMatch(snippet);

      getEffectiveSystemAndGuidelines(function (sysText, guideText) {
        var combined = (sysText || '') + '\n' + (guideText || '');
        var autoCats = autoDetectCategoriesForSnippet(snippet, combined);
        if (match && match.entry) {
          (match.entry.rules || [match.entry.rule]).forEach(function (r) {
            if (r && autoCats.indexOf(r) === -1) autoCats.push(r);
          });
        }
        if (autoCats.length === 0) autoCats.push(DEFAULT_CATEGORIES[0]);

        auditSummary.innerHTML = '';
        if (match) {
          var stC = match.entry.strikes || 1;
          auditSummary.appendChild(el(document, 'div', {
            style: { marginBottom: '4px' },
            html: (stC >= 2
              ? '<span class="tm-sl-badge-repeat">🔥 REPEAT OFFENDER (x' + stC + ')</span> '
              : '<span class="tm-sl-tier-3">🟡 Existing Flag</span> ') +
              '<span style="color:#fcd34d;">' + match.reason + '</span>'
          }));
        }

        var sourcesChecked = [];
        if (state.detectedAgentLabel) sourcesChecked.push('Agent: ' + state.detectedAgentLabel);
        if (sysText) sourcesChecked.push('System (' + sysText.length.toLocaleString() + ' chars)');
        if (guideText) sourcesChecked.push('Guidelines (' + guideText.length.toLocaleString() + ' chars)');

        auditSummary.appendChild(el(document, 'div', {
          text: 'Suggested category: ' + autoCats.join(', ') + (sourcesChecked.length ? ' • ' + sourcesChecked.join(' • ') : '')
        }));

        renderCategoryPills(autoCats);
      });
    }

    auditPanel.appendChild(auditSummary);
    auditPanel.appendChild(el(document, 'div', { style: { fontSize: '11px', color: '#a1a1aa' }, text: 'Craft Categories (click to toggle):' }));
    auditPanel.appendChild(rulePillsWrap);
    auditPanel.appendChild(el(document, 'div', { class: 'tm-sl-pop-row' }, [
      newCatInput,
      el(document, 'button', {
        type: 'button',
        class: 'tm-sl-pop-btn',
        text: '+ Add Category',
        onclick: function (e) {
          e.stopPropagation();
          var val = newCatInput.value.trim();
          if (!val) return;
          selectedCategories[val] = true;
          state.customRules.unshift({
            id: 'custom-' + Date.now(),
            name: val,
            category: val,
            origin: 'custom',
            tier: 2,
            enabled: true,
            createdAt: Date.now(),
            guidance: noteInput.value.trim() || ('Avoid ' + val)
          });
          invalidateScanCache();
          saveAllState();
          newCatInput.value = '';
          renderCategoryPills([val]);
        }
      })
    ]));
    auditPanel.appendChild(noteInput);
    auditPanel.appendChild(el(document, 'div', { class: 'tm-sl-pop-row' }, [
      el(document, 'button', {
        type: 'button',
        class: 'tm-sl-pop-btn warn',
        title: 'Log this highlighted text as a Tier 3 Personal Flag (+ example for AI Distillation)',
        text: '🟡 Save Flag (T3)',
        onclick: function (e) { e.stopPropagation(); commitWatchlistSave(false); }
      }),
      el(document, 'button', {
        type: 'button',
        class: 'tm-sl-pop-btn audit',
        title: 'Save as a Tier 3 Personal Flag AND insert a targeted rewrite patch into the composer',
        text: '🟡 Save & Patch',
        onclick: function (e) { e.stopPropagation(); commitWatchlistSave(true); }
      }),
      el(document, 'button', {
        type: 'button',
        class: 'tm-sl-pop-btn emerald',
        title: 'Whitelist this phrasing/context as an Approved Exception so it is never over-corrected',
        text: '✅ Mark OK (Exception)',
        onclick: function (e) {
          e.stopPropagation();
          if (!currentSelectionText) return;
          var chosen = Object.keys(selectedCategories).filter(function (k) { return selectedCategories[k]; });
          if (!chosen.length) chosen = getAllCategories();
          addAllowedNonExampleToCategories(chosen, currentSelectionText, currentSelectionText, noteInput.value.trim() || 'Allowed Exception');
          noteInput.value = '';
          hidePopover();
        }
      })
    ]));

    var pop = el(document, 'div', { id: POPOVER_ID, 'data-tm-ui': '1' }, [
      el(document, 'div', { class: 'tm-sl-pop-row between' }, [
        el(document, 'div', { class: 'tm-sl-pop-row' }, [
          notThisBtn,
          fuzzyQuoteBtn,
          quickPatchBtn,
          strictHardBtn,
          altModeBtn,
          altCountSelect,
          branchToggleBtn,
          spliceSelBtn
        ]),
        el(document, 'button', {
          type: 'button',
          class: 'tm-sl-close-x',
          title: 'Dismiss',
          text: '✕',
          onclick: function (e) { e.stopPropagation(); hidePopover(); }
        })
      ]),
      repeatBanner,
      auditPanel
    ]);

    pop._runAutoAudit = runAutoAuditInPopover;
    pop._collapseAutoAudit = collapseAutoAuditInPopover;
    pop._syncBranchButtons = syncBranchButtons;
    syncAltControls();
    syncBranchButtons();
    document.body.appendChild(pop);
  }

  /* --- Offences Tab with Duplicate-Turn Folding & Middle-Turn Targeting --- */
  function applyGridColumnsClass(gridEl, isWindow) {
    if (!gridEl) return;
    gridEl.className = 'tm-sl-cards-grid';
    var effectiveWidth = isWindow && popoutWin && !popoutWin.closed ? popoutWin.innerWidth : (state.viewMode === 'popover' ? 500 : clampSidebarWidth(state.sidebarWidth));
    if (!isWindow && effectiveWidth < 760) return;
    if (state.winCols === '2') gridEl.classList.add('cols-2');
    else if (state.winCols === '3') gridEl.classList.add('cols-3');
    else if (state.winCols === 'auto' && isWindow) gridEl.classList.add('cols-auto');
  }

  function assignOccurrenceToTarget(offenceKey, occUid, targetId) {
    if (!offenceKey || !occUid) return;
    if (!targetId || targetId === 'default') {
      delete state.occurrenceFixAssignments[occUid];
    } else {
      state.occurrenceFixAssignments[occUid] = targetId;
    }
    draggedOccState = null;
    saveAllState();
    renderAllTargets();
  }

  function buildContextAwarePatchPayload(mode) {
    var targetItems = [];
    getCachedThreadScan(false).forEach(function (off) {
      var typeOverrides = getOverridesForType(off.key);
      var selectedOccs = (off.occurrences || []).filter(function (occ) {
        return checkedOccurrences[occ.uid] === true;
      });
      if (!selectedOccs.length) return;

      var savedExs = getExamplesForRule(off.ruleId).concat(getExamplesForRule(off.category));
      var exNote = savedExs.length ? ' (Avoid example: "' + savedExs[0].text.slice(0, 90) + '")' : '';

      selectedOccs.forEach(function (occ) {
        var assignedId = state.occurrenceFixAssignments[occ.uid] || 'default';
        var assignedOvr = typeOverrides.find(function (o) { return o.id === assignedId; });
        var fixText = (assignedOvr && assignedOvr.text.trim()) ? assignedOvr.text.trim() : off.guidance;
        var sentenceAnchor = (occ.context && occ.context.trim()) ? occ.context.trim() : occ.text;
        var turnTag = occ.isLatestTurn
          ? ('Latest Reply (Turn #' + occ.turnNumber + ')')
          : ('Assistant Turn #' + occ.turnNumber + ' of ' + occ.totalTurns);

        targetItems.push({
          title: off.title,
          originLabel: off.originLabel,
          flaggedSpan: occ.text,
          sentenceAnchor: sentenceAnchor,
          turnIndex: occ.turnIndex,
          turnNumber: occ.turnNumber,
          turnTag: turnTag,
          fixText: fixText + exNote
        });
      });
    });

    if (!targetItems.length) return null;

    if (mode === 'next') {
      var forwardLines = targetItems.map(function (it, idx) {
        return (idx + 1) + '. [' + it.title + '] Avoid "' + it.flaggedSpan + '" (as seen in: "' + it.sentenceAnchor.slice(0, 110) + '") — Rule: ' + it.fixText;
      });
      return {
        promptText: 'Style Constraints for Next Continuation (do NOT rewrite previous replies; apply forward):\n' + forwardLines.join('\n'),
        items: targetItems
      };
    }

    var groupedBySentence = [];
    var sentenceIndex = {};
    targetItems.forEach(function (it) {
      var key = it.turnIndex + '::' + it.sentenceAnchor.toLowerCase();
      if (Object.prototype.hasOwnProperty.call(sentenceIndex, key)) {
        groupedBySentence[sentenceIndex[key]].fixes.push(it);
      } else {
        sentenceIndex[key] = groupedBySentence.length;
        groupedBySentence.push({
          turnIndex: it.turnIndex,
          turnTag: it.turnTag,
          sentenceAnchor: it.sentenceAnchor,
          fixes: [it]
        });
      }
    });

    var targetBlocks = groupedBySentence.map(function (grp, idx) {
      var fixInstructions = grp.fixes.map(function (f) {
        return '  • Flagged "' + f.flaggedSpan + '" [' + f.title + '] → ' + f.fixText;
      }).join('\n');
      return 'Target #' + (idx + 1) + ' [' + grp.turnTag + '] — Original sentence:\n> "' + grp.sentenceAnchor + '"\nRequired revision:\n' + fixInstructions;
    });

    var directive = 'Surgical Line-Patch Request (Do NOT regenerate the entire response or alter untouched paragraphs. Output ONLY the revised versions of the targeted sentences below, keeping surrounding continuity intact):\n\n' +
      targetBlocks.join('\n\n');

    return {
      promptText: directive,
      items: targetItems,
      grouped: groupedBySentence
    };
  }

  function renderOffencesTab(doc, subbar, body, foot, isWindow, forceRescan) {
    var offences = getCachedThreadScan(!!forceRescan);
    syncPersistentOffenceHighlights(offences, !!forceRescan);

    subbar.style.display = 'flex';
    var anyExpanded = offences.some(function (o) { return !state.offenceCollapsedMap[o.key]; });
    var totalSuperseded = offences.reduce(function (acc, o) { return acc + (o.supersededOccurrences ? o.supersededOccurrences.length : 0); }, 0);

    var leftScopeBtns = [
      el(doc, 'button', {
        type: 'button',
        class: 'tm-sl-mode-btn' + (state.scanScope === 'latest' ? ' active' : ''),
        text: 'Latest Reply',
        onclick: function () { state.scanScope = 'latest'; saveJSON(KEYS.scope, state.scanScope); invalidateScanCache(); renderAllTargets(true); }
      }),
      el(doc, 'button', {
        type: 'button',
        class: 'tm-sl-mode-btn' + (state.scanScope === 'all' ? ' active' : ''),
        text: 'Full Thread',
        onclick: function () { state.scanScope = 'all'; saveJSON(KEYS.scope, state.scanScope); invalidateScanCache(); renderAllTargets(true); }
      }),
      el(doc, 'span', { style: { color: '#52525b', margin: '0 2px' }, text: '|' }),
      el(doc, 'button', {
        type: 'button',
        class: 'tm-sl-mode-btn' + (state.catcherSortMode !== 'tier' ? ' active' : ''),
        title: 'Default sort: Personal Grievances first → Prohibited / Hard Bans → Overuse Caps → Contextual "Avoid" cautions last',
        text: '⚡ Severity',
        onclick: function () {
          state.catcherSortMode = 'severity';
          saveJSON('tm_style_catcher_sort_v1', 'severity');
          renderAllTargets();
        }
      }),
      el(doc, 'button', {
        type: 'button',
        class: 'tm-sl-mode-btn' + (state.catcherSortMode === 'tier' ? ' active' : ''),
        title: 'Group strictly by Tier 1 (Guidelines) → Tier 2 (Frequent) → Tier 3 (Flagged)',
        text: '🏷️ Tier',
        onclick: function () {
          state.catcherSortMode = 'tier';
          saveJSON('tm_style_catcher_sort_v1', 'tier');
          renderAllTargets();
        }
      })
    ];
    if (state.scanScope === 'all' && totalSuperseded > 0) {
      leftScopeBtns.push(el(doc, 'button', {
        type: 'button',
        class: 'tm-sl-mode-btn' + (showAllDuplicateTurnsGlobal ? ' active' : ''),
        title: 'Toggle showing carried-over duplicate hits from earlier drafts',
        text: showAllDuplicateTurnsGlobal ? 'Hide Earlier Dupes' : ('🔁 +' + totalSuperseded + ' Dupes'),
        onclick: function () { showAllDuplicateTurnsGlobal = !showAllDuplicateTurnsGlobal; renderAllTargets(); }
      }));
    }
    var dismissedCount = Object.keys(getDismissedMapForCurrentChat()).length;
    if (dismissedCount > 0) {
      leftScopeBtns.push(el(doc, 'button', {
        type: 'button',
        class: 'tm-sl-mode-btn',
        style: { borderColor: 'rgba(161,161,170,0.45)', color: '#d4d4d8' },
        title: 'Restore rules you marked "Fine in This Chat"',
        text: '🙈 ' + dismissedCount + ' Fine Here (Restore)',
        onclick: function () { restoreDismissedInCurrentChat(); }
      }));
    }

    subbar.appendChild(el(doc, 'div', { style: { display: 'flex', gap: '4px', flexWrap: 'wrap' } }, leftScopeBtns));

    subbar.appendChild(el(doc, 'div', { style: { display: 'flex', gap: '4px' } }, [
      el(doc, 'button', {
        type: 'button',
        class: 'tm-sl-mode-btn',
        title: 'Tick active/latest occurrences',
        text: 'Tick Active',
        onclick: function () {
          offences.forEach(function (o) {
            var pool = showAllDuplicateTurnsGlobal ? (o.occurrences || []) : (o.primaryOccurrences || o.occurrences || []);
            pool.forEach(function (occ) { checkedOccurrences[occ.uid] = true; });
          });
          renderAllTargets();
        }
      }),
      el(doc, 'button', {
        type: 'button',
        class: 'tm-sl-mode-btn',
        text: 'Untick All',
        onclick: function () { checkedOccurrences = {}; renderAllTargets(); }
      }),
      el(doc, 'button', {
        type: 'button',
        class: 'tm-sl-mode-btn',
        text: anyExpanded ? '▸ Min All' : '▾ Exp All',
        onclick: function () {
          offences.forEach(function (o) {
            state.offenceCollapsedMap[o.key] = anyExpanded;
            if (anyExpanded) removeHighlightForOffence(o.key);
            else applyHighlightForOffence(o);
          });
          saveJSON(KEYS.offenceCollapsed, state.offenceCollapsedMap);
          renderAllTargets();
        }
      })
    ]));

    foot.style.display = 'flex';
    foot.appendChild(el(doc, 'div', { style: { display: 'flex', alignItems: 'center', gap: '4px', flexWrap: 'wrap' } }, [
      el(doc, 'button', {
        type: 'button',
        class: 'tm-sl-pop-btn',
        text: '↻ Rescan',
        onclick: function () { invalidateScanCache(); renderAllTargets(true); }
      }),
      el(doc, 'button', {
        type: 'button',
        class: 'tm-sl-mode-btn' + (state.patchMode === 'line' ? ' active' : ''),
        title: 'Insert context-anchored line patch into composer (for manual or Patch-Back-to-Origin workflow)',
        text: '🩹 Line Patch',
        onclick: function () { state.patchMode = 'line'; saveJSON(KEYS.patchMode, state.patchMode); renderAllTargets(); }
      }),
      el(doc, 'button', {
        type: 'button',
        class: 'tm-sl-mode-btn' + (state.patchMode === 'branch' ? ' active' : ''),
        title: 'Append context-anchored patch to your latest sent prompt branch (1/2 → 2/2 history via TMBranchPatcher)',
        text: '🌿 Branch',
        onclick: function () { state.patchMode = 'branch'; saveJSON(KEYS.patchMode, state.patchMode); renderAllTargets(); }
      }),
      el(doc, 'button', {
        type: 'button',
        class: 'tm-sl-mode-btn' + (state.patchMode === 'next' ? ' active' : ''),
        title: 'Apply checked rules forward to the next scene continuation without rewriting previous output',
        text: '➡️ Next Turn',
        onclick: function () { state.patchMode = 'next'; saveJSON(KEYS.patchMode, state.patchMode); renderAllTargets(); }
      })
    ]));

    foot.appendChild(el(doc, 'button', {
      type: 'button',
      class: 'tm-sl-pop-btn audit',
      text: state.patchMode === 'branch' ? '🌿 Append Patch to Last Prompt' : (state.patchMode === 'next' ? 'Insert Next-Turn Rules' : 'Insert Context Patch to Prompt'),
      onclick: function () {
        var payload = buildContextAwarePatchPayload(state.patchMode);
        if (!payload) { alert('Tick one or more individual offence pills first.'); return; }

        if (window.TMBranchPatcher && typeof window.TMBranchPatcher.setOriginBatch === 'function' && payload.grouped) {
          window.TMBranchPatcher.setOriginBatch(payload.grouped.map(function (g) {
            return { turnIndex: g.turnIndex, originalQuote: g.sentenceAnchor };
          }));
        }

        if (state.patchMode === 'branch' && window.TMBranchPatcher && typeof window.TMBranchPatcher.appendToLastPrompt === 'function') {
          var grpList = payload.grouped || [];
          var distinctTurns = {};
          grpList.forEach(function (g) { distinctTurns[g.turnIndex] = true; });
          var multiTurn = Object.keys(distinctTurns).length > 1;
          var firstGrp = grpList[0] ? grpList[0] : payload.items[0];
          var totalStoryTurns = Math.max(1, getAiMessageContainers().length);
          var isEarlierTurn = firstGrp && typeof firstGrp.turnIndex === 'number' && firstGrp.turnIndex < (totalStoryTurns - 1);

          if (multiTurn || isEarlierTurn) {
            /* Multi-turn or earlier-turn patches must go in the bottom composer so we don't edit a mid-thread prompt and branch away later chapters! */
            insertIntoPrompt(payload.promptText);
            if (window.TMCore && typeof window.TMCore.showToast === 'function') {
              window.TMCore.showToast('🩹 Loaded multi-turn patch into composer (protects later turns) — Send, then click "Patch Back to Origin"!', 3600);
            }
          } else {
            window.TMBranchPatcher.appendToLastPrompt(firstGrp.sentenceAnchor, firstGrp.turnIndex, payload.promptText, true);
          }
        } else {
          insertIntoPrompt(payload.promptText);
        }

        if (!isWindow && state.viewMode === 'popover') {
          var mainDw = document.getElementById(DRAWER_ID);
          if (mainDw) {
            mainDw.classList.remove('open');
            applyDrawerLayout();
            clearAllPersistentThreadHighlights();
          }
        }
      }
    }));

    if (!offences.length) {
      body.appendChild(el(doc, 'div', {
        style: { fontSize: '12px', color: '#a1a1aa', lineHeight: '1.5' },
        text: 'Clean! No Tier 1, 2, or 3 offences caught in ' + (state.scanScope === 'latest' ? 'the latest response' : 'this thread') + '. Highlight any phrase and click "🚫 Not This" to log a Tier 3 flag, or open 🧪 Training Lab to manage rules & mine older threads.'
      }));
      return;
    }

    var filteredOffences = offences.filter(function (o) {
      if (state.catcherTierFilter === 'all') return true;
      return String(getOffenceTier(o)) === String(state.catcherTierFilter);
    }).slice();

    filteredOffences.sort(function (a, b) {
      var sa = (a.severity || computeOffenceSeverity(a)).rank;
      var sb = (b.severity || computeOffenceSeverity(b)).rank;
      var ta = getOffenceTier(a);
      var tb = getOffenceTier(b);
      if (state.catcherSortMode === 'tier') {
        if (ta !== tb) return ta - tb;
        if (sa !== sb) return sa - sb;
      } else {
        /* Default: Severity first (⭐ Personal → 🚫 Prohibited → 📊 Overuse → 🎭 Contextual) */
        if (sa !== sb) return sa - sb;
        if (!!a.isDoubleOffence !== !!b.isDoubleOffence) return a.isDoubleOffence ? -1 : 1;
        if (ta !== tb) return ta - tb;
      }
      return (b.count || 0) - (a.count || 0);
    });

    if (!filteredOffences.length) {
      body.appendChild(el(doc, 'div', {
        style: { fontSize: '12px', color: '#a1a1aa' },
        text: 'No offences in this Tier filter (' + offences.length + ' total in other tiers).'
      }));
      return;
    }

    var offGrid = el(doc, 'div');
    applyGridColumnsClass(offGrid, isWindow);

    filteredOffences.forEach(function (off) {
      var isCardMinimized = !!state.offenceCollapsedMap[off.key];
      var allOccs = off.occurrences || [{ uid: off.key + '::0', text: off.snippet, context: off.snippet, turnNumber: 1, totalTurns: 1, isLatestTurn: true, occurrenceIndex: 0 }];
      var showDupesForCard = showAllDuplicateTurnsGlobal || !!expandedEarlierDupesByGroup[off.key];
      var visibleOccs = showDupesForCard ? allOccs : (off.primaryOccurrences || allOccs);
      var hiddenDupesCount = allOccs.length - (off.primaryOccurrences ? off.primaryOccurrences.length : allOccs.length);

      var typeOverrides = getOverridesForType(off.key);
      var validOvrIds = {};
      typeOverrides.forEach(function (ov) { validOvrIds[ov.id] = true; });
      var allowedCount = getAllowedForRule(off.key).length + getAllowedForRule(off.ruleId).length;

      function toggleCardCollapse() {
        var nextMin = !state.offenceCollapsedMap[off.key];
        state.offenceCollapsedMap[off.key] = nextMin;
        saveJSON(KEYS.offenceCollapsed, state.offenceCollapsedMap);
        if (nextMin) removeHighlightForOffence(off.key);
        else applyHighlightForOffence(off);
        renderAllTargets();
      }

      var allOccChecked = visibleOccs.length > 0 && visibleOccs.every(function (occ) { return checkedOccurrences[occ.uid] === true; });
      var someOccChecked = visibleOccs.some(function (occ) { return checkedOccurrences[occ.uid] === true; });

      var groupCb = el(doc, 'input', {
        type: 'checkbox',
        title: 'Tick/untick visible pills in this offence type',
        checked: allOccChecked,
        indeterminate: !allOccChecked && someOccChecked,
        onclick: function (e) { e.stopPropagation(); },
        onchange: function () {
          visibleOccs.forEach(function (occ) { checkedOccurrences[occ.uid] = groupCb.checked; });
          renderAllTargets();
        }
      });

      var offTier = getOffenceTier(off);
      var tMeta = tierMeta(offTier);
      var sevMeta = off.severity || computeOffenceSeverity(off);
      var rightBadges = [
        el(doc, 'span', { class: sevMeta.cls, title: 'Severity rank: ' + sevMeta.badge, text: sevMeta.badge }),
        el(doc, 'span', { class: tMeta.cls, title: off.originLabel || tMeta.label, text: tMeta.short })
      ];
      if (off.isDoubleOffence) {
        rightBadges.push(el(doc, 'span', { class: 'tm-sl-badge-double', text: off.doubleOffenceLabel }));
      }
      if (allowedCount > 0) {
        rightBadges.push(el(doc, 'span', { class: 'tm-sl-badge-emerald', title: 'Approved Non-Examples suppressing false positives', text: '✅ ' + allowedCount }));
      }
      if (!isCardMinimized) {
        if (offTier === 3 && off.watchlistId) {
          rightBadges.push(el(doc, 'button', {
            type: 'button',
            class: 'tm-sl-mode-btn',
            style: { borderColor: 'rgba(245, 158, 11, 0.5)', color: '#fcd34d' },
            text: '⬆️ T2',
            title: 'Promote this recurring Tier 3 flag to Tier 2 (Frequent AI Habit)',
            onclick: function (e) {
              e.stopPropagation();
              setWatchlistItemTier(off.watchlistId, 2);
              if (window.TMCore) window.TMCore.showToast('🟠 Promoted to Tier 2: Frequent Habit', 2000);
            }
          }));
        }
        if (visibleOccs.length >= 3) {
          rightBadges.push(el(doc, 'button', {
            type: 'button',
            class: 'tm-sl-mode-btn',
            style: { borderColor: 'rgba(56, 189, 248, 0.45)', color: '#7dd3fc' },
            text: '🎲 Pick Excess',
            title: 'Keep 1–2 well-spaced natural uses untouched and tick only the excess repeats for variety rewriting',
            onclick: function (e) {
              e.stopPropagation();
              pickExcessOccurrencesForCard(off, visibleOccs);
            }
          }));
        }
        rightBadges.push(el(doc, 'button', {
          type: 'button',
          class: 'tm-sl-mode-btn',
          text: '🙈 Fine Here',
          title: 'Dismiss this rule for THIS chat only (does not delete the rule globally)',
          onclick: function (e) {
            e.stopPropagation();
            dismissOffenceInCurrentChat(off.key);
            if (window.TMCore) window.TMCore.showToast('🙈 Dismissed for this chat only (click Restore anytime)', 2200);
          }
        }));
      }
      rightBadges.push(el(doc, 'span', {
        class: off.isRepeat ? 'tm-sl-badge-repeat' : 'tm-sl-badge-ok',
        title: hiddenDupesCount > 0 ? (off.count + ' active + ' + hiddenDupesCount + ' carried over from earlier turns') : '',
        text: (off.isRepeat ? '🔥 x' + off.count : off.count + 'x') + (hiddenDupesCount > 0 ? ' (+' + hiddenDupesCount + ')' : '')
      }));

      var cardChildren = [
        el(doc, 'div', { class: 'tm-sl-item-top' }, [
          el(doc, 'div', { style: { display: 'flex', alignItems: 'center', gap: '5px', flex: '1', minWidth: '140px' } }, [
            groupCb,
            el(doc, 'button', {
              type: 'button',
              class: 'tm-sl-close-x',
              style: { padding: '0 3px', fontSize: '12px' },
              title: isCardMinimized ? 'Expand (highlights in thread)' : 'Contract (removes thread highlights)',
              text: isCardMinimized ? '▸' : '▾',
              onclick: function (e) { e.stopPropagation(); toggleCardCollapse(); }
            }),
            el(doc, 'strong', {
              style: { fontSize: '11.5px', cursor: 'pointer' },
              text: off.title,
              onclick: toggleCardCollapse
            })
          ]),
          el(doc, 'div', { style: { display: 'flex', alignItems: 'center', gap: '3px', flexWrap: 'wrap' } }, rightBadges)
        ])
      ];

      if (!isCardMinimized) {
        var occNumberMap = {};
        allOccs.forEach(function (o, i) { occNumberMap[o.uid] = i + 1; });

        function makeOccTagPill(occObj, isAssigned) {
          var dispNum = occNumberMap[occObj.uid] || 1;
          var isChecked = checkedOccurrences[occObj.uid] === true;
          var isHeld = draggedOccState && draggedOccState.occUid === occObj.uid;
          var showTurnTag = (occObj.totalTurns || 1) > 1;
          var turnLabel = occObj.isLatestTurn ? 'Latest' : ('T' + occObj.turnNumber);

          var occCb = el(doc, 'input', {
            type: 'checkbox',
            checked: isChecked,
            style: { margin: '0' },
            title: 'Include this occurrence when inserting patches to prompt',
            onclick: function (e) { e.stopPropagation(); },
            onchange: function () { checkedOccurrences[occObj.uid] = occCb.checked; renderAllTargets(); }
          });

          var modelSuffix = occObj.modelName ? (' • 🤖 ' + occObj.modelName) : '';
          var snipEl = el(doc, 'span', {
            class: 'tm-sl-occ-snip',
            title: '[' + (occObj.isLatestTurn ? 'Latest Reply' : ('Assistant Turn #' + occObj.turnNumber)) + modelSuffix + '] Sentence: "' + (occObj.context || occObj.text) + '"\n• Click to jump in thread • Hold & drag onto Override box below to assign',
            text: '"' + occObj.text.slice(0, 24) + (occObj.text.length > 24 ? '…' : '') + '"',
            onclick: function (e) {
              e.stopPropagation();
              jumpToOccurrenceInThread(occObj.uid, occObj.text, occObj.occurrenceIndex || 0);
              try { window.focus(); } catch (err) {}
            }
          });

          var allowOccBtn = el(doc, 'button', {
            type: 'button',
            class: 'tm-sl-occ-allow',
            title: 'Mark this instance & sentence context as an Allowed Non-Example (suppresses future false positives like this)',
            text: '✅',
            onclick: function (e) {
              e.stopPropagation();
              addAllowedNonExampleToCategories([off.key, off.ruleId, off.category], occObj.text, occObj.context || occObj.text, 'Approved from Offence Pill');
            }
          });

          var holdTimer = null;
          var pillChildren = [
            occCb,
            el(doc, 'span', { class: 'tm-sl-occ-num', text: '#' + dispNum })
          ];
          if (showTurnTag) {
            pillChildren.push(el(doc, 'span', {
              class: 'tm-sl-occ-turn' + (occObj.isLatestTurn ? ' latest' : ''),
              text: turnLabel
            }));
          }
          if (occObj.carriedOverCount && !showDupesForCard) {
            pillChildren.push(el(doc, 'span', {
              class: 'tm-sl-occ-turn',
              style: { background: 'rgba(245, 158, 11, 0.18)', color: '#fcd34d' },
              title: 'Also appears in ' + occObj.carriedOverCount + ' earlier draft turn(s) — click "🔁 +earlier turn" to jump to both locations',
              text: (occObj.carriedOverCount + 1) + ' turns'
            }));
          }
          pillChildren.push(snipEl);
          pillChildren.push(allowOccBtn);

          return el(doc, 'span', {
            class: 'tm-sl-occ-tag' +
              (isChecked ? ' checked' : '') +
              (isAssigned ? ' assigned' : '') +
              (occObj.isSupersededDuplicate ? ' superseded' : '') +
              (isHeld ? ' held' : ''),
            draggable: true,
            ondragstart: function (e) {
              draggedOccState = { offenceKey: off.key, occUid: occObj.uid };
              if (e.dataTransfer) {
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData('text/plain', occObj.uid);
              }
            },
            ondragend: function () {
              draggedOccState = null;
              renderAllTargets();
            },
            ontouchstart: function () {
              holdTimer = setTimeout(function () {
                draggedOccState = (draggedOccState && draggedOccState.occUid === occObj.uid)
                  ? null
                  : { offenceKey: off.key, occUid: occObj.uid };
                renderAllTargets();
              }, 260);
            },
            ontouchend: function () {
              if (holdTimer) { clearTimeout(holdTimer); holdTimer = null; }
            }
          }, pillChildren);
        }

        function attachDropzoneHandlers(zoneEl, targetId) {
          var isHeldForThisOffence = draggedOccState && draggedOccState.offenceKey === off.key;
          if (isHeldForThisOffence) zoneEl.classList.add('tap-ready');

          zoneEl.ondragover = function (e) {
            if (!draggedOccState || draggedOccState.offenceKey !== off.key) return;
            e.preventDefault();
            zoneEl.classList.add('drag-over');
          };
          zoneEl.ondragleave = function () {
            zoneEl.classList.remove('drag-over');
          };
          zoneEl.ondrop = function (e) {
            e.preventDefault();
            zoneEl.classList.remove('drag-over');
            if (draggedOccState && draggedOccState.offenceKey === off.key) {
              assignOccurrenceToTarget(off.key, draggedOccState.occUid, targetId);
            }
          };
          zoneEl.onclick = function (e) {
            if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'BUTTON')) return;
            if (draggedOccState && draggedOccState.offenceKey === off.key) {
              e.stopPropagation();
              assignOccurrenceToTarget(off.key, draggedOccState.occUid, targetId);
            }
          };
        }

        var defaultOccs = [];
        var occsByOvrId = {};
        typeOverrides.forEach(function (ov) { occsByOvrId[ov.id] = []; });

        visibleOccs.forEach(function (occObj) {
          var assignedId = state.occurrenceFixAssignments[occObj.uid];
          if (assignedId && validOvrIds[assignedId]) {
            occsByOvrId[assignedId].push(occObj);
          } else {
            defaultOccs.push(occObj);
          }
        });

        var isOccExpanded = !!expandedOffenceGroups[off.key];
        var shownDefaultOccs = isOccExpanded ? defaultOccs : defaultOccs.slice(0, 6);
        var defaultPoolChildren = shownDefaultOccs.map(function (occObj) {
          return makeOccTagPill(occObj, false);
        });
        if (!defaultPoolChildren.length) {
          defaultPoolChildren.push(el(doc, 'span', {
            class: 'tm-sl-drop-hint',
            text: 'All visible pills assigned to overrides (drag pill back here to use Default Fix)'
          }));
        }
        if (defaultOccs.length > 6) {
          defaultPoolChildren.push(el(doc, 'button', {
            type: 'button',
            class: 'tm-sl-mode-btn',
            text: isOccExpanded ? 'Less' : ('+' + (defaultOccs.length - 6)),
            onclick: function (e) {
              e.stopPropagation();
              expandedOffenceGroups[off.key] = !expandedOffenceGroups[off.key];
              renderAllTargets();
            }
          }));
        }
        if (hiddenDupesCount > 0 && !showAllDuplicateTurnsGlobal) {
          defaultPoolChildren.push(el(doc, 'button', {
            type: 'button',
            class: 'tm-sl-dupe-pill',
            title: 'Expand to inspect, jump to, or patch specific middle/earlier turns',
            text: expandedEarlierDupesByGroup[off.key]
              ? '▴ Fold earlier turns'
              : ('🔁 +' + hiddenDupesCount + ' earlier turns'),
            onclick: function (e) {
              e.stopPropagation();
              expandedEarlierDupesByGroup[off.key] = !expandedEarlierDupesByGroup[off.key];
              renderAllTargets();
            }
          }));
        }

        var defaultPoolEl = el(doc, 'div', { class: 'tm-sl-tag-pool' }, defaultPoolChildren);
        attachDropzoneHandlers(defaultPoolEl, 'default');
        cardChildren.push(defaultPoolEl);

        cardChildren.push(el(doc, 'div', { class: 'tm-sl-fix-line', style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '5px' } }, [
          el(doc, 'span', { text: '🔧 Default: ' + off.guidance }),
          el(doc, 'button', {
            type: 'button',
            class: 'tm-sl-mode-btn',
            style: { color: '#6ee7b7', flexShrink: '0' },
            text: '+ Override',
            onclick: function (e) {
              e.stopPropagation();
              typeOverrides.push({ id: off.key + ':ovr-' + Date.now(), text: '' });
              saveAllState();
              renderAllTargets();
            }
          })
        ]));

        typeOverrides.forEach(function (ovrObj, oIdx) {
          var oInp = el(doc, 'input', {
            type: 'text',
            class: 'tm-sl-input',
            style: { flex: '1' },
            placeholder: 'Override #' + (oIdx + 1) + ' fix (drag pills here to assign)...',
            value: ovrObj.text || '',
            onclick: function (e) { e.stopPropagation(); },
            onchange: function () { ovrObj.text = oInp.value.trim(); saveAllState(); renderAllTargets(); }
          });

          var headerItems = [
            el(doc, 'span', { class: 'tm-sl-badge-emerald', text: 'Ovr #' + (oIdx + 1) }),
            oInp
          ];
          if (typeOverrides.length > 1) {
            headerItems.push(el(doc, 'button', {
              type: 'button',
              class: 'tm-sl-close-x',
              title: 'Remove override (returns pills to Default Fix)',
              text: '×',
              onclick: function (e) {
                e.stopPropagation();
                var removedId = ovrObj.id;
                typeOverrides.splice(oIdx, 1);
                Object.keys(state.occurrenceFixAssignments).forEach(function (k) {
                  if (state.occurrenceFixAssignments[k] === removedId) delete state.occurrenceFixAssignments[k];
                });
                saveAllState();
                renderAllTargets();
              }
            }));
          }

          var assignedList = occsByOvrId[ovrObj.id] || [];
          var ovrChildren = [el(doc, 'div', { class: 'tm-sl-pop-row' }, headerItems)];
          if (assignedList.length > 0 || (draggedOccState && draggedOccState.offenceKey === off.key)) {
            ovrChildren.push(el(doc, 'div', { class: 'tm-sl-tag-pool' },
              assignedList.length
                ? assignedList.map(function (occObj) { return makeOccTagPill(occObj, true); })
                : [el(doc, 'span', { class: 'tm-sl-drop-hint', text: '↓ Drop or tap here to assign pill to Override #' + (oIdx + 1) })]
            ));
          }

          var ovrZone = el(doc, 'div', { class: 'tm-sl-ovr-card' }, ovrChildren);
          attachDropzoneHandlers(ovrZone, ovrObj.id);
          cardChildren.push(ovrZone);
        });
      }

      offGrid.appendChild(el(doc, 'div', {
        class: 'tm-sl-item origin-' + (off.origin || 'builtin') + (off.isRepeat ? ' repeat' : '') + (off.isDoubleOffence ? ' double-offence' : '')
      }, cardChildren));
    });

    body.appendChild(offGrid);
  }

  function buildFullInterfaceIntoContainer(containerEl, isWindow, forceRescan) {
    if (!containerEl) return;
    var doc = containerEl.ownerDocument || document;
    var prevBody = containerEl.querySelector('.tm-sl-dw-body');
    var savedScrollTop = prevBody ? prevBody.scrollTop : 0;

    containerEl.innerHTML = '';

    var controls = el(doc, 'div', { class: 'tm-sl-dw-controls' });
    if (isWindow) {
      ['auto', '1', '2', '3'].forEach(function (cVal) {
        controls.appendChild(el(doc, 'button', {
          type: 'button',
          class: 'tm-sl-mode-btn' + (state.winCols === cVal ? ' active' : ''),
          text: cVal === 'auto' ? 'Cols: Auto' : (cVal + ' Col'),
          onclick: function () { state.winCols = cVal; saveJSON(KEYS.winCols, state.winCols); renderAllTargets(); }
        }));
      });
      controls.appendChild(el(doc, 'button', {
        type: 'button',
        class: 'tm-sl-mode-btn',
        text: '↙ Dock Back',
        onclick: function () {
          var mainDw = document.getElementById(DRAWER_ID);
          if (mainDw) { mainDw.classList.add('open'); applyDrawerLayout(); renderDrawer(); }
          if (popoutWin && !popoutWin.closed) popoutWin.close();
        }
      }));
    } else {
      var viewSwitchers = el(doc, 'div', { class: 'tm-sl-view-switchers' }, [
        el(doc, 'button', {
          type: 'button',
          class: 'tm-sl-mode-btn' + (state.viewMode === 'popover' ? ' active' : ''),
          text: 'Popover',
          onclick: function () { state.viewMode = 'popover'; saveJSON(KEYS.mode, state.viewMode); applyDrawerLayout(); renderDrawer(); }
        }),
        el(doc, 'button', {
          type: 'button',
          class: 'tm-sl-mode-btn' + (state.viewMode === 'sidebar' ? ' active' : ''),
          text: 'Sidebar',
          onclick: function () { state.viewMode = 'sidebar'; saveJSON(KEYS.mode, state.viewMode); applyDrawerLayout(); renderDrawer(); }
        }),
        el(doc, 'button', {
          type: 'button',
          class: 'tm-sl-mode-btn',
          title: 'Open full interface in floating window (Shift+Click for new tab)',
          text: '↗ Window',
          onclick: function (e) { openPopoutWindow(e.shiftKey); }
        })
      ]);
      controls.appendChild(viewSwitchers);
      controls.appendChild(el(doc, 'button', {
        type: 'button',
        class: 'tm-sl-close-x',
        title: 'Close',
        text: '✕',
        onclick: function () {
          var mainDw = document.getElementById(DRAWER_ID);
          if (mainDw) {
            mainDw.classList.remove('open');
            applyDrawerLayout();
            if (!isPeekHighlightsActive) clearAllPersistentThreadHighlights();
          }
        }
      }));
    }

    var deepCriticBtn = el(doc, 'button', {
      type: 'button',
      class: 'tm-sl-pop-btn audit',
      style: { padding: '4px 8px', fontWeight: '700' },
      title: 'Generate a contextual AI Deep Critic audit against your real System Instructions & 53 KB Guidelines (catches vibes-based & POV/dialogue/pacing slips)',
      text: '🧠 Deep Critic',
      onclick: function (e) {
        e.stopPropagation();
        openDeepAICriticModal();
      }
    });

    var labBtn = el(doc, 'button', {
      type: 'button',
      class: 'tm-sl-lab-btn',
      title: 'Open the dedicated Guidelines Training Lab (Rulebook by Tier, Thread Miner, & AI Distillation)',
      text: '🧪 Training Lab',
      onclick: function (e) {
        e.stopPropagation();
        openTrainingLabModal('rulebook');
      }
    });

    var headLeft = el(doc, 'div', { style: { display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' } }, [
      el(doc, 'span', { text: isWindow ? '🎯 Offence Catcher (Window)' : '🎯 Offence Catcher' }),
      deepCriticBtn,
      labBtn
    ]);

    var head = el(doc, 'div', { class: 'tm-sl-dw-head' }, [
      headLeft,
      controls
    ]);

    /* Clean single-row 3-Tier Filter Bar (zero overlapping filters!) */
    var liveOffences = getCachedThreadScan(!!forceRescan);
    var tCounts = { 1: 0, 2: 0, 3: 0 };
    liveOffences.forEach(function (o) {
      var tn = getOffenceTier(o);
      tCounts[tn] = (tCounts[tn] || 0) + 1;
    });

    var tierDefs = [
      { id: 'all', label: 'All (' + liveOffences.length + ')' },
      { id: '1', label: '🔴 T1: Guidelines (' + tCounts[1] + ')' },
      { id: '2', label: '🟠 T2: Frequent (' + tCounts[2] + ')' },
      { id: '3', label: '🟡 T3: Flagged (' + tCounts[3] + ')' }
    ];

    var tierBar = el(doc, 'div', { class: 'tm-sl-tier-bar' }, tierDefs.map(function (td) {
      return el(doc, 'button', {
        type: 'button',
        class: 'tm-sl-tier-pill' + (String(state.catcherTierFilter) === td.id ? ' active' : ''),
        text: td.label,
        onclick: function () {
          state.catcherTierFilter = td.id;
          state.activeTab = 'linter';
          renderAllTargets();
        }
      });
    }));

    var subbar = el(doc, 'div', { class: 'tm-sl-subbar', style: { display: 'none' } });
    var body = el(doc, 'div', { class: 'tm-sl-dw-body' });
    var foot = el(doc, 'div', { class: 'tm-sl-dw-foot', style: { display: 'none' } });

    var shell = el(doc, 'div', {
      id: DRAWER_ID,
      class: isWindow ? 'window-root' : ('open' + (state.viewMode === 'sidebar' && window.innerWidth >= 700 ? ' sidebar-mode' : ''))
    }, [head, tierBar, subbar, body, foot]);
    containerEl.appendChild(shell);

    state.activeTab = 'linter';
    renderOffencesTab(doc, subbar, body, foot, isWindow, forceRescan);

    var nextBody = containerEl.querySelector('.tm-sl-dw-body');
    if (nextBody && savedScrollTop > 0) nextBody.scrollTop = savedScrollTop;
  }

  /* --- Render Targets & Resizable Sidebar Layout --- */
  function renderDrawer(forceRescan) {
    var dw = document.getElementById(DRAWER_ID);
    if (!dw || !dw.classList.contains('open')) return;
    var temp = document.createElement('div');
    var prevBody = dw.querySelector('.tm-sl-dw-body');
    var savedScroll = prevBody ? prevBody.scrollTop : 0;

    buildFullInterfaceIntoContainer(temp, false, !!forceRescan);
    var built = temp.firstChild;
    if (built) {
      dw.className = built.className;
      dw.innerHTML = '';
      while (built.firstChild) dw.appendChild(built.firstChild);
      applyDrawerLayout();
      var nextBody = dw.querySelector('.tm-sl-dw-body');
      if (nextBody && savedScroll > 0) nextBody.scrollTop = savedScroll;
    }
  }

  function renderPopout(forceRescan) {
    if (!popoutWin || popoutWin.closed) return;
    var root = popoutWin.document.getElementById('tm-sl-popout-root');
    if (root) buildFullInterfaceIntoContainer(root, true, !!forceRescan);
  }

  function renderAllTargets(forceRescan) {
    renderDrawer(forceRescan);
    renderPopout(forceRescan);
    if (state.activeTab !== 'linter' || isPeekHighlightsActive) {
      syncPersistentOffenceHighlights(null, !!forceRescan);
    }
  }

  function ensureSidebarGrip(showGrip) {
    var existing = document.querySelector('.tm-sl-w-grip');
    if (!showGrip) {
      if (existing) existing.remove();
      return;
    }
    if (!existing && document.body) {
      var grip = el(document, 'div', {
        class: 'tm-sl-w-grip',
        title: 'Drag to resize Style Linter sidebar width'
      });
      var startResize = function (e) {
        if (e && e.cancelable) e.preventDefault();
        isResizingSidebar = true;
        document.body.classList.add('tm-sl-dragging');
      };
      grip.addEventListener('mousedown', startResize);
      grip.addEventListener('touchstart', startResize, { passive: false });
      document.body.appendChild(grip);
    }
  }

  function applyDrawerLayout() {
    var dw = document.getElementById(DRAWER_ID);
    if (!dw) return;
    var isOpen = dw.classList.contains('open');
    var useSidebar = isOpen && state.viewMode === 'sidebar' && window.innerWidth >= 700;
    syncSidebarWidthVar();
    dw.classList.toggle('sidebar-mode', useSidebar);
    document.body.classList.toggle('tm-linter-sidebar-open', useSidebar);
    ensureSidebarGrip(useSidebar);
    if (window.TMCore) {
      if (useSidebar) window.TMCore.claimRightPane('styleLinter');
      else window.TMCore.releaseRightPane('styleLinter');
    }
  }

  if (window.TMCore && typeof window.TMCore.registerRightPane === 'function') {
    window.TMCore.registerRightPane('styleLinter', function () {
      var dw = document.getElementById(DRAWER_ID);
      if (dw && dw.classList.contains('open') && state.viewMode === 'sidebar') {
        state.viewMode = 'popover';
        saveJSON(KEYS.mode, state.viewMode);
        applyDrawerLayout();
        renderDrawer();
      }
    });
  }

  function flushSidebarResize() {
    sidebarResizeRaf = false;
    if (!isResizingSidebar) return;
    state.sidebarWidth = clampSidebarWidth(window.innerWidth - pendingSidebarX);
    syncSidebarWidthVar();
  }

  document.addEventListener('mousemove', function (e) {
    if (!isResizingSidebar) return;
    pendingSidebarX = e.clientX;
    if (!sidebarResizeRaf) {
      sidebarResizeRaf = true;
      requestAnimationFrame(flushSidebarResize);
    }
  });

  document.addEventListener('touchmove', function (e) {
    if (!isResizingSidebar || !e.touches || !e.touches[0]) return;
    if (e.cancelable) e.preventDefault();
    pendingSidebarX = e.touches[0].clientX;
    if (!sidebarResizeRaf) {
      sidebarResizeRaf = true;
      requestAnimationFrame(flushSidebarResize);
    }
  }, { passive: false });

  function stopSidebarResize() {
    if (!isResizingSidebar) return;
    isResizingSidebar = false;
    document.body.classList.remove('tm-sl-dragging');
    saveJSON(KEYS.sidebarWidth, state.sidebarWidth);
    renderDrawer(false);
  }

  document.addEventListener('mouseup', stopSidebarResize);
  document.addEventListener('touchend', stopSidebarResize);
  document.addEventListener('touchcancel', stopSidebarResize);

  function openPopoutWindow(asFullTab) {
    var features = asFullTab ? '' : 'width=980,height=860,menubar=no,toolbar=no,location=no,status=no,resizable=yes,scrollbars=yes';
    popoutWin = window.open('', 'TMStyleLinterPopout', features);
    if (!popoutWin) {
      alert('Pop-up blocked by browser. Allow pop-ups for TypingMind to open the Style Linter in a separate window or tab.');
      return;
    }

    var dw = document.getElementById(DRAWER_ID);
    if (dw) { dw.classList.remove('open'); applyDrawerLayout(); }

    var doc = popoutWin.document;
    doc.open();
    doc.write('<!DOCTYPE html><html><head><meta charset="utf-8"><title>Style Linter & Auto-Patcher</title><style>body{margin:0;background:#18181b;color:#e4e4e7;font-family:system-ui,-apple-system,sans-serif;}</style></head><body><div id="tm-sl-popout-root"></div></body></html>');
    doc.close();

    doc.head.appendChild(el(doc, 'style', { text: sharedCSS }));
    popoutWin.addEventListener('resize', function () { renderPopout(false); });
    popoutWin.addEventListener('beforeunload', function () {
      setTimeout(function () { syncPersistentOffenceHighlights(null, false); }, 60);
    });
    renderPopout(true);
    syncPersistentOffenceHighlights(null, true);
  }

  /* --- Dynamic Toolbar Positioning (Includes Mobile 🚫 Action Sheet & 👁️ Highlight-Peek Toggle) --- */
  var cachedNewChatBtn = null;
  var posTimer = null;
  var lastMeasuredTop = 0;

  function isMobileOrTouch() {
    return window.innerWidth < 1024 || ('ontouchstart' in window) || (navigator.maxTouchPoints > 0);
  }

  function isEditorOpen() {
    var buttons = document.querySelectorAll('button');
    for (var i = 0; i < buttons.length; i++) {
      var txt = (buttons[i].innerText || '').trim();
      if (txt === 'Raw Editor' || txt === 'Done') {
        var r = buttons[i].getBoundingClientRect();
        if (r.width > 0 && r.height > 0 && r.top < 100) return true;
      }
    }
    return false;
  }

  function findNewChatButton() {
    if (cachedNewChatBtn && document.body && document.body.contains(cachedNewChatBtn)) {
      var rc = cachedNewChatBtn.getBoundingClientRect();
      if (rc.width > 0 && rc.height > 0 && rc.top > 60) return cachedNewChatBtn;
    }
    var explicit = document.querySelector('button[data-element-id="new-chat-button-in-chat-space"], button[data-element-id="new-chat-button"]');
    if (explicit) {
      var r0 = explicit.getBoundingClientRect();
      if (r0.width > 0 && r0.height > 0 && r0.top > 60) { cachedNewChatBtn = explicit; return explicit; }
    }
    var buttons = document.querySelectorAll('button');
    for (var i = 0; i < buttons.length; i++) {
      var txt = (buttons[i].innerText || '').trim();
      if (txt === 'New chat' || txt === '+ New chat') {
        var r = buttons[i].getBoundingClientRect();
        if (r.width > 0 && r.height > 0 && r.top > 60) { cachedNewChatBtn = buttons[i]; return buttons[i]; }
      }
    }
    return null;
  }

  function updateToolbarBadgeTextOnly(btn) {
    if (!btn) return;
    var repeats = state.watchlist.filter(function (w) { return (w.strikes || 1) > 1; }).length;
    var isCompact = window.innerWidth < 960;
    if (isCompact) {
      btn.textContent = '🧹' + (state.watchlist.length ? ' ' + state.watchlist.length : '');
    } else {
      btn.textContent = '🧹 Linter' + (state.watchlist.length ? ' (' + state.watchlist.length + (repeats ? ' • 🔥' + repeats : '') + ')' : '');
    }
  }

  function positionToolbarButtonNow() {
    if (!document.body) return;
    var btn = document.getElementById(TOOLBAR_BTN_ID);
    var noteBtn = document.getElementById(MOBILE_NOTE_BTN_ID);
    var peekBtn = document.getElementById(MOBILE_PEEK_BTN_ID);
    if (!btn) return;

    if (isEditorOpen()) {
      btn.style.display = 'none';
      if (noteBtn) noteBtn.style.display = 'none';
      if (peekBtn) peekBtn.style.display = 'none';
      return;
    }

    btn.style.display = 'inline-flex';
    updateToolbarBadgeTextOnly(btn);
    var btnWidth = btn.offsetWidth || 50;
    var dockBtn = document.getElementById('tm-ext-sidedock-toggle-btn');

    var showMobileTools = isMobileOrTouch() && !!noteBtn && !!peekBtn;
    var noteWidth = 0;
    var peekWidth = 0;
    if (noteBtn && peekBtn) {
      if (showMobileTools) {
        noteBtn.style.display = 'inline-flex';
        noteBtn.textContent = window.innerWidth < 960 ? '🚫' : '🚫 Note This';
        noteWidth = noteBtn.offsetWidth || 32;

        peekBtn.style.display = 'inline-flex';
        peekBtn.classList.toggle('active', isPeekHighlightsActive);
        peekWidth = peekBtn.offsetWidth || 32;
      } else {
        noteBtn.style.display = 'none';
        peekBtn.style.display = 'none';
      }
    }

    function placeClusterAt(topPx, rightEdgePx) {
      lastMeasuredTop = topPx;
      var linterLeft = Math.max(8, Math.round(rightEdgePx - btnWidth - 5));
      Object.assign(btn.style, {
        top: topPx + 'px',
        left: linterLeft + 'px',
        right: 'auto',
        bottom: 'auto'
      });
      if (showMobileTools && peekBtn && noteBtn) {
        var peekLeft = Math.max(8, Math.round(linterLeft - peekWidth - 5));
        Object.assign(peekBtn.style, {
          top: topPx + 'px',
          left: peekLeft + 'px',
          right: 'auto',
          bottom: 'auto'
        });
        Object.assign(noteBtn.style, {
          top: topPx + 'px',
          left: Math.max(8, Math.round(peekLeft - noteWidth - 5)) + 'px',
          right: 'auto',
          bottom: 'auto'
        });
      }
    }

    if (dockBtn && dockBtn.style.display !== 'none') {
      var dRect = dockBtn.getBoundingClientRect();
      if (dRect.width > 0 && dRect.height > 0) {
        placeClusterAt(Math.round(dRect.top + (dRect.height - 32) / 2), dRect.left);
        return;
      }
    }

    var newChatBtn = findNewChatButton();
    if (newChatBtn) {
      var ncRect = newChatBtn.getBoundingClientRect();
      if (ncRect.width > 0 && ncRect.height > 0) {
        var leftmostEdge = ncRect.left;
        var parentRow = newChatBtn.parentElement;
        var rowBtns = parentRow ? parentRow.querySelectorAll('button') : [];
        for (var i = 0; i < rowBtns.length; i++) {
          var b = rowBtns[i];
          if (b === btn || b === noteBtn || b === peekBtn || b === dockBtn || b === newChatBtn) continue;
          var r = b.getBoundingClientRect();
          if (r.width > 0 && r.height > 0 && Math.abs(r.top - ncRect.top) <= 18 && r.left > ncRect.left - 220 && r.left < leftmostEdge) {
            leftmostEdge = r.left;
          }
        }
        placeClusterAt(Math.round(ncRect.top + (ncRect.height - 32) / 2), leftmostEdge);
        return;
      }
    }

    var pane = document.querySelector('[data-tm-input-pane="true"]') || document.querySelector('[data-element-id="chat-space-end-part"]');
    if (pane) {
      var pRect = pane.getBoundingClientRect();
      if (pRect.width > 0 && pRect.height > 0) {
        var headerTop = Math.max(54, Math.round(pRect.top + 4));
        var headerPills = pane.querySelectorAll('button');
        for (var j = 0; j < headerPills.length; j++) {
          var hb = headerPills[j];
          if (hb === btn || hb === noteBtn || hb === peekBtn || hb === dockBtn) continue;
          var br = hb.getBoundingClientRect();
          if (br.width > 40 && br.height > 20 && br.top >= pRect.top - 10 && br.top <= pRect.top + 46) {
            headerTop = Math.round(br.top + (br.height - 32) / 2);
            break;
          }
        }
        placeClusterAt(headerTop, pRect.right - 12);
        return;
      }
    }

    placeClusterAt(lastMeasuredTop || Math.max(54, window.innerHeight - 150), window.innerWidth - 16);
  }

  function schedulePositionToolbar(delayMs) {
    if (posTimer) clearTimeout(posTimer);
    posTimer = setTimeout(function () {
      posTimer = null;
      if (window.requestAnimationFrame) window.requestAnimationFrame(positionToolbarButtonNow);
      else positionToolbarButtonNow();
    }, delayMs || 60);
  }

  function updateToolbarBadge() {
    var btn = document.getElementById(TOOLBAR_BTN_ID);
    if (!btn) return;
    updateToolbarBadgeTextOnly(btn);
    if (!window.TMCore) schedulePositionToolbar(20);
  }

  function ensureToolbarAndDrawer() {
    if (!document.body) return false;

    var triggerMobileNote = function (e) {
      if (e && e.cancelable) e.preventDefault();
      if (e) e.stopPropagation();
      var sel = window.getSelection ? window.getSelection() : null;
      var text = sel ? sel.toString().trim() : '';
      if (!text || text.length < 3) {
        alert('Highlight any phrase in an AI message first, then tap "🚫" to quote, patch, cut, branch, or audit it.');
        return;
      }
      var anchorNode = (sel && sel.rangeCount > 0) ? sel.getRangeAt(0).commonAncestorContainer : null;
      openAuditPopoverForText(text, null, false, anchorNode);
    };

    var triggerPeek = function (e) {
      if (e) e.stopPropagation();
      isPeekHighlightsActive = !isPeekHighlightsActive;
      var pBtn = document.getElementById(MOBILE_PEEK_BTN_ID);
      if (pBtn) pBtn.classList.toggle('active', isPeekHighlightsActive);
      if (isPeekHighlightsActive) {
        loadLargeDocsFromIDB(function () {
          var found = getCachedThreadScan(true);
          syncPersistentOffenceHighlights(found, true);
        });
      } else {
        var dw = document.getElementById(DRAWER_ID);
        if (!dw || !dw.classList.contains('open')) {
          clearAllPersistentThreadHighlights();
        }
      }
    };

    function toggleLinterDrawer(e) {
      if (e) e.stopPropagation();
      var dw = document.getElementById(DRAWER_ID);
      if (!dw) return;
      var nextOpen = !dw.classList.contains('open');
      dw.classList.toggle('open', nextOpen);
      applyDrawerLayout();
      if (nextOpen) {
        if (window.TMCore && typeof window.TMCore.ensureStyleStudioLoaded === 'function') {
          window.TMCore.ensureStyleStudioLoaded().then(function () {
            renderAllTargets();
          }).catch(function () {});
        }
        loadLargeDocsFromIDB(function () {
          invalidateScanCache();
          renderDrawer(true);
        });
      } else if (!isPeekHighlightsActive) {
        clearAllPersistentThreadHighlights();
      }
    }

    if (window.TMCore && typeof window.TMCore.registerComposerButton === 'function') {
      /* Smart device/viewport rules:
         - Desktop (>=900px non-mobile): Eye + Linter (NO Note This; highlight popup works automatically)
         - Mobile Unfolded (>=520px): Note This + Eye + Linter
         - Mobile Narrow/Folded (<520px): Note This + Eye (Linter hidden to save space; openable from Hub) */
      var isMobileUA = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent || '');
      var showNoteBtn = isMobileUA || window.innerWidth < 900;
      var hideLinterOnNarrow = window.innerWidth < 520;

      if (showNoteBtn) {
        if (!document.getElementById(MOBILE_NOTE_BTN_ID)) {
          window.TMCore.registerComposerButton(MOBILE_NOTE_BTN_ID, {
            label: window.innerWidth < 960 ? '🚫' : '🚫 Note This',
            title: 'Quote, patch, cut, branch, or audit highlighted text',
            variant: 'warn',
            order: 10,
            onMouseDown: triggerMobileNote,
            onTouchStart: triggerMobileNote
          });
        } else {
          var existingNote = document.getElementById(MOBILE_NOTE_BTN_ID);
          existingNote.textContent = window.innerWidth < 960 ? '🚫' : '🚫 Note This';
        }
      } else {
        window.TMCore.removeComposerButton(MOBILE_NOTE_BTN_ID);
      }

      if (!document.getElementById(MOBILE_PEEK_BTN_ID)) {
        window.TMCore.registerComposerButton(MOBILE_PEEK_BTN_ID, {
          label: '👁️',
          title: 'Toggle inline offence highlights in thread without opening the menu',
          variant: 'icon-only',
          order: 20,
          onClick: triggerPeek
        });
      }

      if (!hideLinterOnNarrow) {
        if (!document.getElementById(TOOLBAR_BTN_ID)) {
          window.TMCore.registerComposerButton(TOOLBAR_BTN_ID, {
            label: '🧹 Linter',
            title: 'Open Style Linter & Auto-Patcher',
            order: 30,
            onClick: toggleLinterDrawer
          });
        }
        updateToolbarBadgeTextOnly(document.getElementById(TOOLBAR_BTN_ID));
      } else {
        window.TMCore.removeComposerButton(TOOLBAR_BTN_ID);
      }
    } else {
      if (!document.getElementById(MOBILE_NOTE_BTN_ID)) {
        document.body.appendChild(el(document, 'button', {
          id: MOBILE_NOTE_BTN_ID,
          'data-tm-ui': '1',
          type: 'button',
          title: 'Quote, patch, cut, branch, or audit highlighted text on mobile',
          text: '🚫',
          onmousedown: triggerMobileNote,
          ontouchstart: triggerMobileNote
        }));
      }
      if (!document.getElementById(MOBILE_PEEK_BTN_ID)) {
        document.body.appendChild(el(document, 'button', {
          id: MOBILE_PEEK_BTN_ID,
          'data-tm-ui': '1',
          type: 'button',
          title: 'Toggle inline offence highlights in thread without opening the menu',
          text: '👁️',
          onclick: triggerPeek
        }));
      }
      if (!document.getElementById(TOOLBAR_BTN_ID)) {
        document.body.appendChild(el(document, 'button', {
          id: TOOLBAR_BTN_ID,
          'data-tm-ui': '1',
          type: 'button',
          title: 'Open Style Linter & Auto-Patcher',
          onclick: toggleLinterDrawer
        }));
        updateToolbarBadge();
      }
    }

    if (!document.getElementById(DRAWER_ID)) {
      document.body.appendChild(el(document, 'div', { id: DRAWER_ID, 'data-tm-ui': '1' }));
      applyDrawerLayout();
    }

    if (!window.TMCore) {
      schedulePositionToolbar(20);
    }
    return true;
  }

  /* --- Desktop Selection Handler --- */
  function handleSelectionChange(e) {
    if (e && e.target && e.target.closest && e.target.closest('#' + POPOVER_ID + ', #' + DRAWER_ID + ', #' + PATCH_QUEUE_TRAY_ID)) return;

    var sel = window.getSelection ? window.getSelection() : null;
    var text = sel ? sel.toString().trim() : '';
    if (!text || text.length < 4 || sel.rangeCount === 0) return;

    var range = sel.getRangeAt(0);
    var container = range.commonAncestorContainer;
    var elNode = container.nodeType === 1 ? container : container.parentElement;
    if (!elNode || elNode.closest('#' + POPOVER_ID + ', #' + DRAWER_ID + ', #' + PATCH_QUEUE_TRAY_ID + ', textarea, input')) return;

    var rect = range.getBoundingClientRect();
    if (!rect || (rect.width === 0 && rect.height === 0)) return;

    openAuditPopoverForText(text, rect, true, container);
  }

  function openTrainingLabModal(initialTab) {
    if (window.TMTrainingLab && typeof window.TMTrainingLab.open === 'function') {
      window.TMTrainingLab.open(initialTab || 'rulebook');
      return;
    }
    if (window.TMCore && typeof window.TMCore.ensureStyleStudioLoaded === 'function') {
      if (window.TMCore.showToast) window.TMCore.showToast('⏳ Opening Guidelines Training Lab...', 1600);
      window.TMCore.ensureStyleStudioLoaded().then(function () {
        if (window.TMTrainingLab && typeof window.TMTrainingLab.open === 'function') {
          window.TMTrainingLab.open(initialTab || 'rulebook');
        } else {
          if (window.TMCore.showToast) window.TMCore.showToast('Enable Style Studio / Training Lab in 🧩 Hub first.', 3000);
        }
      }).catch(function (err) {
        if (window.TMCore.showToast) window.TMCore.showToast('Could not load Training Lab: ' + err.message, 3200);
      });
    }
  }

  /* --- Public Bridge API for Extension 2 (tm-style-studio.js / Guidelines Training Lab) --- */
  var engine = {
    version: 'v23.0',
    KEYS: KEYS,
    BUILTIN_RULES: BUILTIN_RULES,
    DEFAULT_CATEGORIES: DEFAULT_CATEGORIES,
    EDITORIAL_PRINCIPLES: EDITORIAL_PRINCIPLES,
    getActiveAgentKey: getActiveAgentKey,
    getWatchlistTier: getWatchlistTier,
    getRuleTier: getRuleTier,
    getOffenceTier: getOffenceTier,
    extractDocTitleFromText: extractDocTitleFromText,
    computeOffenceSeverity: computeOffenceSeverity,
    setWatchlistItemTier: setWatchlistItemTier,
    dismissOffenceInCurrentChat: dismissOffenceInCurrentChat,
    restoreDismissedInCurrentChat: restoreDismissedInCurrentChat,
    openDeepAICritic: openDeepAICriticModal,
    openTrainingLab: openTrainingLabModal,
    clampSidebarWidth: clampSidebarWidth,
    syncSidebarWidthVar: syncSidebarWidthVar,
    state: state,
    el: el,
    sharedCSS: sharedCSS,
    saveJSON: saveJSON,
    loadJSON: loadJSON,
    serializeRules: serializeRules,
    hydrateRules: hydrateRules,
    getCompiledRegex: getCompiledRegex,
    isRuleEnabled: isRuleEnabled,
    getAllMonitoredRuleList: getAllMonitoredRuleList,
    getAllCategories: getAllCategories,
    getExamplesForRule: getExamplesForRule,
    getAllowedForRule: getAllowedForRule,
    getTotalUniqueExampleCount: getTotalUniqueExampleCount,
    getTotalUniqueAllowedCount: getTotalUniqueAllowedCount,
    attachExampleToTarget: attachExampleToTarget,
    attachAllowedNonExampleToTarget: attachAllowedNonExampleToTarget,
    addAllowedNonExampleToCategories: addAllowedNonExampleToCategories,
    tokenize: tokenize,
    detectStructuralPattern: detectStructuralPattern,
    findWatchlistMatch: findWatchlistMatch,
    inspectTypingMindStore: inspectTypingMindStore,
    getEffectiveSystemAndGuidelines: getEffectiveSystemAndGuidelines,
    getCachedThreadScan: getCachedThreadScan,
    invalidateScanCache: invalidateScanCache,
    jumpToOccurrenceInThread: jumpToOccurrenceInThread,
    insertIntoPrompt: insertIntoPrompt,
    applyGridColumnsClass: applyGridColumnsClass,
    saveAllState: saveAllState,
    renderAllTargets: renderAllTargets,
    updateToolbarBadge: updateToolbarBadge,
    openDrawer: function () {
      ensureToolbarAndDrawer();
      var dw = document.getElementById(DRAWER_ID);
      if (dw && !dw.classList.contains('open')) {
        dw.classList.add('open');
        applyDrawerLayout();
        if (window.TMCore && typeof window.TMCore.ensureStyleStudioLoaded === 'function') {
          window.TMCore.ensureStyleStudioLoaded().then(function () { renderAllTargets(); }).catch(function () {});
        }
        loadLargeDocsFromIDB(function () {
          invalidateScanCache();
          renderDrawer(true);
        });
      }
    },
    onSync: function (fn) { if (typeof fn === 'function') extraSyncListeners.push(fn); },
    registerTab: function (tabDef) {
      if (!tabDef || !tabDef.id) return;
      registeredTabs[tabDef.id] = tabDef;
      renderAllTargets();
    }
  };

  window.TMStyleEngine = engine;
  if (Array.isArray(window.__tmStylePendingTabs)) {
    window.__tmStylePendingTabs.forEach(function (td) { engine.registerTab(td); });
    window.__tmStylePendingTabs = [];
  }

  function boot() {
    ensureStyle();
    ensurePopover();
    return ensureToolbarAndDrawer();
  }

  boot();
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  }
  window.addEventListener('load', boot);

  if (window.TMCore && typeof window.TMCore.onDomChange === 'function') {
    window.TMCore.onDomChange('tm-style-linter-boot', function () {
      var wantLinterBtn = window.innerWidth >= 520;
      if ((wantLinterBtn && !document.getElementById(TOOLBAR_BTN_ID)) || !document.getElementById(MOBILE_PEEK_BTN_ID) || !document.getElementById(DRAWER_ID) || !document.getElementById(STYLE_ID)) {
        boot();
      }
    }, { debounce: 450, pauseDuringStream: true });

    if (typeof window.TMCore.onChatChange === 'function') {
      var lastSyncedAgentForChatSwitch = '';
      var chatSwitchSyncTimer = null;
      window.TMCore.onChatChange('tm-style-linter-agent', function () {
        clearPatchQueue();
        if (chatSwitchSyncTimer) clearTimeout(chatSwitchSyncTimer);
        /* Wait briefly for TypingMind to render the newly selected chat's Agent header */
        chatSwitchSyncTimer = setTimeout(function () {
          chatSwitchSyncTimer = null;
          var dw = document.getElementById(DRAWER_ID);
          var drawerOpen = !!(dw && dw.classList.contains('open'));
          var prevAg = lastSyncedAgentForChatSwitch || (state.detectedAgentLabel || '').toLowerCase().trim();
          /* Bypass short cache so we detect Agent switches immediately, but use fastOnly=true (<2ms keyval-store only!) */
          storeCache = { data: null, expiresAt: 0 };
          inspectTypingMindStore(function (info) {
            var newAg = ((info && info.agentName) || '').toLowerCase().trim();
            lastSyncedAgentForChatSwitch = newAg;
            invalidateScanCache();
            var runBadgeOrRender = function () {
              /* Skip background offence badge scan on narrow folded mobile when drawer is closed (Linter button is hidden there!) */
              if (!drawerOpen && window.innerWidth < 520) return;
              if (drawerOpen) renderAllTargets(true);
              updateToolbarBadge();
            };
            if (newAg !== prevAg) {
              /* Agent changed -> refresh System Instructions, Guidelines, and notify open Training Lab */
              getEffectiveSystemAndGuidelines(function () {
                if (drawerOpen) {
                  renderAllTargets(true);
                  updateToolbarBadge();
                } else if (typeof window.requestIdleCallback === 'function') {
                  window.requestIdleCallback(runBadgeOrRender, { timeout: 900 });
                } else {
                  setTimeout(runBadgeOrRender, 350);
                }
                broadcastSync('agent_changed', { agentName: (info && info.agentName) || '' });
              });
            } else {
              /* Same Agent -> skip heavy doc rescanning; update badge gently when idle */
              if (drawerOpen) {
                renderAllTargets(true);
                updateToolbarBadge();
              } else if (typeof window.requestIdleCallback === 'function') {
                window.requestIdleCallback(runBadgeOrRender, { timeout: 900 });
              } else {
                setTimeout(runBadgeOrRender, 400);
              }
            }
          }, true, true);
        }, 260);
      });
    }
  } else {
    var bootPolls = 0;
    var bootPollInterval = setInterval(function () {
      var ready = boot();
      if (ready && document.getElementById(TOOLBAR_BTN_ID) && ++bootPolls >= 5) {
        clearInterval(bootPollInterval);
      } else if (bootPolls > 30) {
        clearInterval(bootPollInterval);
      }
    }, 600);

    if (window.MutationObserver && document.documentElement) {
      var bootObsTimer = null;
      var bootObs = new MutationObserver(function () {
        if (bootObsTimer) return;
        bootObsTimer = setTimeout(function () {
          bootObsTimer = null;
          if (!document.getElementById(TOOLBAR_BTN_ID) || !document.getElementById(DRAWER_ID) || !document.getElementById(STYLE_ID)) {
            boot();
          } else {
            schedulePositionToolbar(80);
          }
        }, 300);
      });
      bootObs.observe(document.documentElement, { childList: true, subtree: true });
    }
  }

  window.addEventListener('resize', function () {
    boot();
    applyDrawerLayout();
    if (!window.TMCore) schedulePositionToolbar(80);
  });

  document.addEventListener('mouseup', function (e) {
    if (e.target && e.target.closest) {
      if (e.target.closest('#' + POPOVER_ID + ', #' + DRAWER_ID)) return;
      /* Allow text selection inside Page Compare columns (.tm-pc-col-body) to open the Style Linter popover */
      if (!e.target.closest('.tm-pc-col-body') && e.target.closest('[data-tm-ui="1"]')) return;
    }
    setTimeout(function () { handleSelectionChange(e); }, 40);
  }, true);

  document.addEventListener('touchend', function () {
    if (!window.TMCore && isMobileOrTouch()) {
      boot();
      schedulePositionToolbar(120);
    }
  }, true);

  document.addEventListener('mousedown', function (e) {
    var pop = document.getElementById(POPOVER_ID);
    if (!pop || pop.style.display === 'none') return;
    if (e.target && e.target.closest && e.target.closest('#' + POPOVER_ID + ', #' + MOBILE_NOTE_BTN_ID)) return;
    hidePopover();
  }, true);

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') {
      hidePopover();
      var dw = document.getElementById(DRAWER_ID);
      if (dw && dw.classList.contains('open')) {
        dw.classList.remove('open');
        applyDrawerLayout();
        if (!isPeekHighlightsActive) clearAllPersistentThreadHighlights();
      }
      schedulePositionToolbar(150);
    }
  }, true);

  var watchedStorageKeys = {};
  Object.keys(KEYS).forEach(function (k) { watchedStorageKeys[KEYS[k]] = true; });

  window.addEventListener('storage', function (e) {
    if (watchedStorageKeys[e.key]) {
      reloadFromStorage();
      invalidateScanCache();
      renderAllTargets(true);
      updateToolbarBadge();
    }
  });
})();