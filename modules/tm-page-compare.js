(function () {
  'use strict';

  if (
    window.location.search.indexOf('tm_safe=1') !== -1 ||
    localStorage.getItem('tm_ext_disable') === '1'
  ) {
    return;
  }

  var Core = window.TMCore;
  var STYLE_ID = 'tm-pc-style';
  var WORKSPACE_ID = 'tm-pc-workspace';
  var BACKUP_KEY = 'tm_pc_last_delete_backup_v1';

  function isDeleteEnabled() {
    return !Core || typeof Core.isExperimentalDeleteEnabled !== 'function' || Core.isExperimentalDeleteEnabled();
  }

  function getTypographySettings() {
    var def = { enabled: true, fontSize: 15, lineHeight: 1.65, paraSpacing: 0.95, letterSpacing: 0, fontFamily: 'inherit' };
    try {
      var saved = JSON.parse(localStorage.getItem('tm_reader_typography_v2') || '{}');
      return Object.assign(def, saved);
    } catch (e) { return def; }
  }

  function normSpaces(s) {
    return String(s || '').replace(/\s+/g, ' ').trim().toLowerCase();
  }

  function getMsgPlainContent(msg) {
    if (!msg) return '';
    var c = msg.content !== undefined ? msg.content : (msg.text !== undefined ? msg.text : '');
    if (typeof c === 'string') return c;
    if (Array.isArray(c)) {
      return c.map(function (part) {
        if (typeof part === 'string') return part;
        if (part && typeof part.text === 'string') return part.text;
        return '';
      }).filter(Boolean).join('\n');
    }
    return '';
  }

  function countWords(text) {
    var s = String(text || '').trim();
    return s ? s.split(/\s+/).length : 0;
  }

  function getActiveChatIdCandidatesFromUrl() {
    var ids = [];
    var h = window.location.hash || '';
    var p = window.location.pathname || '';
    var q = window.location.search || '';
    var m1 = h.match(/#chat=([^&]+)/i);
    if (m1 && m1[1]) ids.push(decodeURIComponent(m1[1]));
    var m2 = q.match(/[?&]chat=([^&]+)/i);
    if (m2 && m2[1]) ids.push(decodeURIComponent(m2[1]));
    var m3 = p.match(/\/chat\/([^/?#]+)/i);
    if (m3 && m3[1]) ids.push(decodeURIComponent(m3[1]));
    var out = [];
    ids.forEach(function (id) {
      if (!id) return;
      if (out.indexOf(id) === -1) out.push(id);
      if (id.indexOf('CHAT_') !== 0 && out.indexOf('CHAT_' + id) === -1) out.push('CHAT_' + id);
      if (id.indexOf('CHAT_') === 0 && out.indexOf(id.slice(5)) === -1) out.push(id.slice(5));
    });
    return out;
  }

  function extractProseNeedles(blockEl) {
    var needles = [];
    if (!blockEl) return needles;
    var paras = blockEl.querySelectorAll('p, li');
    for (var i = 0; i < paras.length; i++) {
      if (paras[i].closest('[data-tm-ui="1"], details, summary, button')) continue;
      var t = normSpaces(paras[i].textContent || '');
      if (t.length >= 24 && !/^thought for\b/i.test(t)) {
        needles.push(t.slice(0, 64));
        if (needles.length >= 3) break;
      }
    }
    if (!needles.length) {
      var full = normSpaces(Core ? Core.getCleanText(blockEl) : (blockEl.textContent || ''));
      full = full.replace(/^thought for [^.\n]{1,40}/i, '').trim();
      if (full.length >= 16) needles.push(full.slice(0, 64));
    }
    return needles;
  }

  /* Measure TypingMind's chat workspace left edge (right beside left sidebar) so we fill 100% of chat width cleanly */
  function detectWorkspaceBounds(fullWidthMode) {
    if (fullWidthMode || window.innerWidth < 900) {
      return { left: 0, top: 48 };
    }
    var chatWrap = document.querySelector('[data-element-id="chat-space-wrapper"]') || document.querySelector('main');
    if (chatWrap) {
      var r = chatWrap.getBoundingClientRect();
      if (r.width > 300) {
        return { left: Math.max(0, Math.round(r.left)), top: 48 };
      }
    }
    return { left: 0, top: 48 };
  }

  /* --- Fast IndexedDB (keyval-store) Sibling Page + Full Downstream Thread Reader --- */
  function loadSiblingPagesFromIDB(turnIdx, blockEl, callback) {
    var needles = extractProseNeedles(blockEl);
    var urlChatIds = getActiveChatIdCandidatesFromUrl();

    if (!window.indexedDB) {
      callback({ error: 'Browser database unavailable.', pages: [], chatKeyInDB: null });
      return;
    }

    var req = window.indexedDB.open('keyval-store');
    req.onerror = function () { callback({ error: 'Could not open TypingMind storage.', pages: [], chatKeyInDB: null }); };
    req.onsuccess = function (e) {
      try {
        var db = e.target.result;
        if (!db.objectStoreNames.contains('keyval')) {
          callback({ error: 'TypingMind chat store not found.', pages: [], chatKeyInDB: null });
          return;
        }
        var tx = db.transaction('keyval', 'readonly');
        var store = tx.objectStore('keyval');
        var directHits = [];
        urlChatIds.forEach(function (cid) {
          var g = store.get(cid);
          g.onsuccess = function () {
            if (g.result && typeof g.result === 'object') directHits.push({ key: cid, val: g.result });
          };
        });

        tx.oncomplete = function () {
          var validDirect = directHits.find(function (h) {
            return Array.isArray(h.val.messages) || !!h.val.messageMap;
          });
          if (validDirect) {
            extractPagesFromChatRecord(validDirect.key, validDirect.val, turnIdx, needles, callback);
            return;
          }

          var tx2 = db.transaction('keyval', 'readonly');
          var st2 = tx2.objectStore('keyval');
          var keysReq = st2.getAllKeys();
          var valsReq = st2.getAll();
          tx2.oncomplete = function () {
            var keys = keysReq.result || [];
            var vals = valsReq.result || [];
            var bestIdx = -1;
            var bestScore = 0;

            for (var i = 0; i < vals.length; i++) {
              var v = vals[i];
              if (!v || typeof v !== 'object') continue;
              var msgList = Array.isArray(v.messages) ? v.messages : (v.messageMap ? Object.values(v.messageMap) : null);
              if (!msgList || !msgList.length) continue;

              var score = 0;
              var keyStr = String(keys[i] || '');
              for (var u = 0; u < urlChatIds.length; u++) {
                if (urlChatIds[u] && keyStr.indexOf(urlChatIds[u]) !== -1) score += 10;
              }
              for (var j = 0; j < msgList.length; j++) {
                var low = normSpaces(getMsgPlainContent(msgList[j]));
                if (!low) continue;
                for (var n = 0; n < needles.length; n++) {
                  if (low.indexOf(needles[n]) !== -1) score += 3;
                }
              }
              if (score > bestScore) { bestScore = score; bestIdx = i; }
            }

            if (bestIdx === -1) {
              callback({ error: 'Could not locate this chat in TypingMind storage.', pages: [], chatKeyInDB: null });
              return;
            }
            extractPagesFromChatRecord(keys[bestIdx], vals[bestIdx], turnIdx, needles, callback);
          };
          tx2.onerror = function () { callback({ error: 'Failed reading TypingMind storage.', pages: [], chatKeyInDB: null }); };
        };
      } catch (err) {
        callback({ error: 'Storage read error: ' + err.message, pages: [], chatKeyInDB: null });
      }
    };
  }

  function extractPagesFromChatRecord(chatKeyInDB, chatObj, turnIdx, needles, callback) {
    try {
      var isMapFormat = !Array.isArray(chatObj.messages) && !!chatObj.messageMap;
      var rawMsgs = isMapFormat ? Object.values(chatObj.messageMap) : (chatObj.messages || []);
      var allMsgs = rawMsgs.filter(function (m) { return m && typeof m === 'object'; });

      var msgById = {};
      var childrenByParent = {};

      function parentKeyOf(m) {
        if (!m) return '__ROOT__';
        if (m.parentId !== undefined && m.parentId !== null && m.parentId !== '') return String(m.parentId);
        if (m.parentMessageId !== undefined && m.parentMessageId !== null && m.parentMessageId !== '') return String(m.parentMessageId);
        if (m.parent !== undefined && m.parent !== null && m.parent !== '') return String(m.parent);
        return '__ROOT__';
      }

      allMsgs.forEach(function (m) {
        if (m.id !== undefined && m.id !== null) msgById[String(m.id)] = m;
        var pid = parentKeyOf(m);
        if (!childrenByParent[pid]) childrenByParent[pid] = [];
        childrenByParent[pid].push(m);
      });

      /* Collect linear downstream thread (user -> assistant -> user -> assistant...) for full-thread column display */
      function collectDownstreamTurns(startAiId) {
        var turns = [];
        if (startAiId === undefined || startAiId === null) return turns;
        var curId = String(startAiId);
        var guard = 0;
        var seen = {};
        while (curId && ++guard < 80) {
          if (seen[curId]) break;
          seen[curId] = true;
          var kids = childrenByParent[curId] || [];
          if (!kids.length) break;
          /* Pick latest child along the branch */
          var nextUser = kids.filter(function (k) { return k && k.role === 'user'; });
          var chosen = nextUser.length ? nextUser[nextUser.length - 1] : kids[kids.length - 1];
          if (!chosen) break;
          turns.push({
            role: chosen.role || 'user',
            text: getMsgPlainContent(chosen),
            model: chosen.model || '',
            id: chosen.id,
            siblingCount: nextUser.length > 1 ? nextUser.length : 1
          });
          if (chosen.role === 'user' && chosen.id !== undefined) {
            var aiKids = (childrenByParent[String(chosen.id)] || []).filter(function (k) { return k && k.role === 'assistant'; });
            if (aiKids.length) {
              var chosenAi = aiKids[aiKids.length - 1];
              turns.push({
                role: 'assistant',
                text: getMsgPlainContent(chosenAi),
                model: chosenAi.model || '',
                id: chosenAi.id,
                siblingCount: aiKids.length > 1 ? aiKids.length : 1
              });
              curId = chosenAi.id !== undefined ? String(chosenAi.id) : null;
              continue;
            }
          }
          curId = chosen.id !== undefined ? String(chosen.id) : null;
        }
        return turns;
      }

      function countDescendants(startId) {
        if (startId === undefined || startId === null) return 0;
        var count = 0;
        var stack = (childrenByParent[String(startId)] || []).slice();
        var seen = {};
        while (stack.length && count < 500) {
          var cur = stack.pop();
          if (!cur || cur.id === undefined || seen[String(cur.id)]) continue;
          seen[String(cur.id)] = true;
          count++;
          var kids = childrenByParent[String(cur.id)] || [];
          for (var k = 0; k < kids.length; k++) stack.push(kids[k]);
        }
        return count;
      }

      var activeAiMsg = null;
      var bestAiScore = 0;
      allMsgs.forEach(function (m) {
        if (m.role !== 'assistant') return;
        var low = normSpaces(getMsgPlainContent(m));
        if (!low) return;
        var sc = 0;
        needles.forEach(function (nd) {
          if (nd && low.indexOf(nd) !== -1) sc += 2;
          else if (nd && nd.length > 24 && low.indexOf(nd.slice(0, 24)) !== -1) sc += 1;
        });
        if (sc > bestAiScore) { bestAiScore = sc; activeAiMsg = m; }
      });

      if (!activeAiMsg) {
        var aiOnly = allMsgs.filter(function (m) { return m.role === 'assistant'; });
        activeAiMsg = aiOnly[Math.min(Math.max(0, turnIdx - 1), aiOnly.length - 1)] || null;
      }

      if (!activeAiMsg) {
        callback({ error: 'Could not find assistant replies inside this chat record.', pages: [], chatKeyInDB: chatKeyInDB });
        return;
      }

      var aiParentId = parentKeyOf(activeAiMsg);
      var pages = [];
      var aiSiblings = (childrenByParent[aiParentId] || []).filter(function (m) { return m.role === 'assistant'; });

      if (aiSiblings.length > 1) {
        var sharedPrompt = msgById[aiParentId] || null;
        var sharedPromptText = getMsgPlainContent(sharedPrompt);
        aiSiblings.forEach(function (aiM, idx) {
          var aText = getMsgPlainContent(aiM);
          var pgNum = idx + 1;
          pages.push({
            pageNumber: pgNum,
            isActive: String(aiM.id) === String(activeAiMsg.id),
            branchKind: 'assistant_siblings',
            promptMsgId: sharedPrompt ? sharedPrompt.id : null,
            assistantMsgId: aiM.id,
            deleteIds: [aiM.id],
            promptText: sharedPromptText,
            assistantText: aText,
            downstreamTurns: collectDownstreamTurns(aiM.id),
            wordCount: countWords(aText),
            downstreamCount: countDescendants(aiM.id),
            modelName: (Core && Core.getModelForTurn(turnIdx, pgNum)) || (aiM.model || '')
          });
        });
      }

      if (!pages.length) {
        var parentUserMsg = msgById[aiParentId] || null;
        if (!parentUserMsg) {
          var activeIdx = allMsgs.indexOf(activeAiMsg);
          for (var back = activeIdx - 1; back >= 0; back--) {
            if (allMsgs[back] && allMsgs[back].role === 'user') { parentUserMsg = allMsgs[back]; break; }
          }
        }
        var grandParentId = parentUserMsg ? parentKeyOf(parentUserMsg) : '__ROOT__';
        var userSiblings = (childrenByParent[grandParentId] || []).filter(function (m) { return m.role === 'user'; });

        if (userSiblings.length <= 1 && parentUserMsg) {
          if (Array.isArray(parentUserMsg.branches) && parentUserMsg.branches.length > 1) userSiblings = parentUserMsg.branches;
          else if (Array.isArray(parentUserMsg.versions) && parentUserMsg.versions.length > 1) userSiblings = parentUserMsg.versions;
        }

        if (userSiblings.length > 1) {
          userSiblings.forEach(function (uM, idx) {
            var uKids = uM.id !== undefined ? (childrenByParent[String(uM.id)] || []) : [];
            var pairedAi = uKids.find(function (k) { return k && k.role === 'assistant'; }) || null;
            if (!pairedAi && uM === parentUserMsg) pairedAi = activeAiMsg;
            var aText = getMsgPlainContent(pairedAi);
            var pgNum = idx + 1;
            var delIds = [];
            if (uM.id !== undefined && uM.id !== null) delIds.push(uM.id);
            if (pairedAi && pairedAi.id !== undefined && pairedAi.id !== null) delIds.push(pairedAi.id);

            pages.push({
              pageNumber: pgNum,
              isActive: !!(parentUserMsg && String(uM.id) === String(parentUserMsg.id)),
              branchKind: 'user_siblings',
              promptMsgId: uM.id,
              assistantMsgId: pairedAi ? pairedAi.id : null,
              deleteIds: delIds,
              promptText: getMsgPlainContent(uM),
              assistantText: aText,
              downstreamTurns: pairedAi ? collectDownstreamTurns(pairedAi.id) : [],
              wordCount: countWords(aText),
              downstreamCount: pairedAi ? countDescendants(pairedAi.id) : 0,
              modelName: (Core && Core.getModelForTurn(turnIdx, pgNum)) || (pairedAi && pairedAi.model ? pairedAi.model : '')
            });
          });
        }
      }

      if (!pages.length) {
        var altList = Array.isArray(activeAiMsg.versions) ? activeAiMsg.versions
          : (Array.isArray(activeAiMsg.branches) ? activeAiMsg.branches
            : (Array.isArray(activeAiMsg.alternatives) ? activeAiMsg.alternatives : null));
        if (altList && altList.length > 1) {
          altList.forEach(function (alt, idx) {
            var aText = typeof alt === 'string' ? alt : getMsgPlainContent(alt);
            var pgNum = idx + 1;
            pages.push({
              pageNumber: pgNum,
              isActive: aText === getMsgPlainContent(activeAiMsg),
              branchKind: 'inline_versions',
              promptMsgId: null,
              assistantMsgId: alt && alt.id ? alt.id : null,
              deleteIds: alt && alt.id ? [alt.id] : [],
              promptText: '',
              assistantText: aText,
              downstreamTurns: [],
              wordCount: countWords(aText),
              downstreamCount: 0,
              modelName: (Core && Core.getModelForTurn(turnIdx, pgNum)) || (alt && alt.model ? alt.model : '')
            });
          });
        }
      }

      if (!pages.length) {
        var singleText = getMsgPlainContent(activeAiMsg);
        pages.push({
          pageNumber: 1,
          isActive: true,
          branchKind: 'single',
          promptMsgId: null,
          assistantMsgId: activeAiMsg.id,
          deleteIds: [],
          promptText: '',
          assistantText: singleText,
          downstreamTurns: collectDownstreamTurns(activeAiMsg.id),
          wordCount: countWords(singleText),
          downstreamCount: countDescendants(activeAiMsg.id),
          modelName: (Core && Core.getModelForTurn(turnIdx, 1)) || (activeAiMsg.model || ''),
          debugKeys: Object.keys(chatObj || {}).slice(0, 14).join(', ')
        });
      }

      callback({
        error: '',
        pages: pages,
        chatKeyInDB: chatKeyInDB,
        chatObj: chatObj,
        isMapFormat: isMapFormat
      });
    } catch (err) {
      callback({ error: 'Error reading chat branches: ' + err.message, pages: [], chatKeyInDB: chatKeyInDB });
    }
  }

  /* --- Fast Word-Level LCS Diff Helper --- */
  function computeWordDiff(baseText, compareText) {
    var a = String(baseText || '').split(/(\s+)/);
    var b = String(compareText || '').split(/(\s+)/);

    if (a.length > 1600 || b.length > 1600) {
      a = String(baseText || '').split(/(?<=[.!?])\s+|\n+/);
      b = String(compareText || '').split(/(?<=[.!?])\s+|\n+/);
      var bSet = {};
      b.forEach(function (s) { bSet[s.trim().toLowerCase()] = true; });
      var aSet = {};
      a.forEach(function (s) { aSet[s.trim().toLowerCase()] = true; });
      return {
        baseSegments: a.map(function (s) { return { text: s + ' ', changed: !bSet[s.trim().toLowerCase()] }; }),
        compareSegments: b.map(function (s) { return { text: s + ' ', changed: !aSet[s.trim().toLowerCase()] }; })
      };
    }

    var m = a.length;
    var n = b.length;
    var dp = new Array(m + 1);
    for (var i = 0; i <= m; i++) dp[i] = new Uint16Array(n + 1);
    for (var ii = m - 1; ii >= 0; ii--) {
      for (var jj = n - 1; jj >= 0; jj--) {
        if (a[ii] === b[jj]) dp[ii][jj] = dp[ii + 1][jj + 1] + 1;
        else dp[ii][jj] = dp[ii + 1][jj] >= dp[ii][jj + 1] ? dp[ii + 1][jj] : dp[ii][jj + 1];
      }
    }

    var baseSegs = [];
    var cmpSegs = [];
    var x = 0;
    var y = 0;
    while (x < m && y < n) {
      if (a[x] === b[y]) {
        baseSegs.push({ text: a[x], changed: false });
        cmpSegs.push({ text: b[y], changed: false });
        x++; y++;
      } else if (dp[x + 1][y] >= dp[x][y + 1]) {
        baseSegs.push({ text: a[x++], changed: true });
      } else {
        cmpSegs.push({ text: b[y++], changed: true });
      }
    }
    while (x < m) baseSegs.push({ text: a[x++], changed: true });
    while (y < n) cmpSegs.push({ text: b[y++], changed: true });
    return { baseSegments: baseSegs, compareSegments: cmpSegs };
  }

  /* --- Live Style Linter Scanner for Each Column --- */
  function scanTextWithStyleEngine(text) {
    var eng = window.TMStyleEngine;
    if (!eng || !text) return { count: 0, spans: [] };
    var spans = [];
    var st = eng.state || {};
    var lowerText = text.toLowerCase();

    (st.watchlist || []).forEach(function (w) {
      var needle = (w.phrase || '').trim();
      if (needle.length < 2) return;
      var ln = needle.toLowerCase();
      var pos = 0;
      var found;
      while ((found = lowerText.indexOf(ln, pos)) !== -1) {
        spans.push({ start: found, end: found + needle.length, label: (w.rules && w.rules[0]) || w.rule || 'Watchlist' });
        pos = found + needle.length;
      }
    });

    if (typeof eng.getAllMonitoredRuleList === 'function') {
      eng.getAllMonitoredRuleList().forEach(function (rule) {
        if (typeof eng.isRuleEnabled === 'function' && !eng.isRuleEnabled(rule)) return;
        var rx = typeof eng.getCompiledRegex === 'function' ? eng.getCompiledRegex(rule) : null;
        if (!rx) return;
        try {
          var cloneRx = new RegExp(rx.source, rx.flags.indexOf('g') !== -1 ? rx.flags : (rx.flags + 'g'));
          var m;
          var guard = 0;
          while ((m = cloneRx.exec(text)) !== null && ++guard < 300) {
            if (!m[0]) { cloneRx.lastIndex++; continue; }
            spans.push({ start: m.index, end: m.index + m[0].length, label: rule.name || rule.category || 'Style Rule' });
          }
        } catch (e) {}
      });
    }

    spans.sort(function (a, b) { return a.start - b.start; });
    var merged = [];
    spans.forEach(function (sp) {
      if (!merged.length || sp.start >= merged[merged.length - 1].end) merged.push(sp);
    });
    return { count: merged.length, spans: merged };
  }

  /* --- Clean Markdown Prose Renderer (Headings, Bold, Italics, Lists, Blockquotes) --- */
  function appendInlineMarkdown(parentEl, lineText) {
    var rx = /(\*\*[^*]+\*\*|\*[^*]+\*|_[^_]+_)/g;
    var parts = String(lineText || '').split(rx);
    parts.forEach(function (part) {
      if (!part) return;
      if (/^\*\*[^*]+\*\*$/.test(part)) {
        var b = document.createElement('strong');
        b.textContent = part.slice(2, -2);
        parentEl.appendChild(b);
      } else if (/^\*[^*]+\*$/.test(part) || /^_[^_]+_$/.test(part)) {
        var em = document.createElement('em');
        em.textContent = part.slice(1, -1);
        parentEl.appendChild(em);
      } else {
        parentEl.appendChild(document.createTextNode(part));
      }
    });
  }

  function renderRichMarkdownProse(containerEl, mdText, paraSpacingEm) {
    var lines = String(mdText || '').split(/\r?\n/);
    var frag = document.createDocumentFragment();
    var marginStyle = (paraSpacingEm || 0.95) + 'em';

    lines.forEach(function (rawLine) {
      var trimmed = rawLine.trim();
      if (!trimmed) return;
      if (/^[-*_]{3,}$/.test(trimmed)) {
        var hr = document.createElement('hr');
        hr.style.cssText = 'border:none;border-top:1px solid rgba(255,255,255,0.14);margin:12px 0;';
        frag.appendChild(hr);
        return;
      }
      var hMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
      if (hMatch) {
        var lvl = hMatch[1].length;
        var h = document.createElement('h' + Math.min(4, Math.max(2, lvl)));
        h.style.cssText = 'font-weight:700;color:#f4f4f5;margin:0 0 ' + marginStyle + ' 0;font-size:' + (lvl === 1 ? '1.22em' : (lvl === 2 ? '1.12em' : '1.04em')) + ';';
        appendInlineMarkdown(h, hMatch[2]);
        frag.appendChild(h);
        return;
      }
      if (/^>\s*/.test(trimmed)) {
        var bq = document.createElement('blockquote');
        bq.style.cssText = 'border-left:3px solid rgba(56,189,248,0.45);padding-left:10px;margin:0 0 ' + marginStyle + ' 0;color:#cbd5e1;';
        appendInlineMarkdown(bq, trimmed.replace(/^>\s*/, ''));
        frag.appendChild(bq);
        return;
      }
      var p = document.createElement('p');
      p.style.cssText = 'margin:0 0 ' + marginStyle + ' 0;';
      if (/^[-*•]\s+/.test(trimmed)) {
        p.style.paddingLeft = '12px';
        p.appendChild(document.createTextNode('• '));
        appendInlineMarkdown(p, trimmed.replace(/^[-*•]\s+/, ''));
      } else {
        appendInlineMarkdown(p, trimmed);
      }
      frag.appendChild(p);
    });

    containerEl.appendChild(frag);
  }

  /* --- Switch TypingMind's Native Pager to Target Page --- */
  function findTurnPagerControls(blockEl) {
    var scope = blockEl;
    for (var up = 0; up < 5 && scope; up++) {
      var txt = (scope.textContent || '');
      var m = txt.match(/\b(\d+)\s*\/\s*(\d+)\b/);
      if (m && parseInt(m[2], 10) > 1) {
        var curPage = parseInt(m[1], 10);
        var totalPages = parseInt(m[2], 10);
        var nodes = scope.querySelectorAll('span, div, p');
        for (var s = 0; s < nodes.length; s++) {
          if (nodes[s].closest('[data-tm-ui="1"]')) continue;
          if (nodes[s].children.length <= 2 && /^\s*\d+\s*\/\s*\d+\s*$/.test((nodes[s].textContent || '').trim())) {
            var parent = nodes[s].parentElement;
            if (parent) {
              var pBtns = parent.querySelectorAll('button');
              if (pBtns.length >= 2) {
                return { prevBtn: pBtns[0], nextBtn: pBtns[pBtns.length - 1], curPage: curPage, totalPages: totalPages };
              }
            }
          }
        }
      }
      scope = scope.parentElement;
    }
    return null;
  }

  function switchTypingMindToPage(turnIdx, targetPageNum, onDone) {
    var steps = 0;
    function step() {
      if (++steps > 35) { if (onDone) onDone(false); return; }
      var blocks = Core ? Core.getAssistantBlocks() : [];
      var blk = blocks[turnIdx - 1];
      if (!blk) { if (onDone) onDone(false); return; }
      var ctrl = findTurnPagerControls(blk);
      if (!ctrl) { if (onDone) onDone(false); return; }
      if (ctrl.curPage === targetPageNum) { if (onDone) onDone(true); return; }
      var btn = targetPageNum > ctrl.curPage ? ctrl.nextBtn : ctrl.prevBtn;
      if (!btn || btn.disabled) { if (onDone) onDone(false); return; }
      btn.click();
      setTimeout(step, 140);
    }
    step();
  }

  /* --- Guarded Single-Page Delete (Prompt + Paired Answer) & Undo Backup --- */
  function confirmAndDeletePage(turnIdx, pageNum, blockEl) {
    if (!isDeleteEnabled()) {
      if (Core) Core.showToast('Enable Single-Page Delete inside 🧩 Hub → Settings first.', 3000);
      return;
    }

    loadSiblingPagesFromIDB(turnIdx, blockEl, function (res) {
      if (res.error || !res.pages.length) {
        alert('Could not inspect pages in browser storage: ' + (res.error || 'Unknown error'));
        return;
      }
      if (res.pages.length <= 1) {
        alert(
          'Could not find multiple sibling pages in local storage for Turn #' + turnIdx + '.' +
          (res.pages[0] && res.pages[0].debugKeys ? ('\n(Chat keys found: ' + res.pages[0].debugKeys + ')') : '')
        );
        return;
      }

      var target = res.pages.find(function (p) { return p.pageNumber === parseInt(pageNum, 10); });
      if (!target || !target.deleteIds || !target.deleteIds.length) {
        alert('Could not locate Page ' + pageNum + ' in browser storage.');
        return;
      }
      if (target.downstreamCount > 0) {
        alert(
          '⚠️ Safety Lock: Page ' + target.pageNumber + ' has ' + target.downstreamCount +
          ' later reply/turn(s) branching below it.\n\n' +
          'Single-Page Delete is blocked on branches with downstream chapters so you never lose later story turns.'
        );
        return;
      }

      var previewPrompt = (target.promptText || '').replace(/\s+/g, ' ').slice(0, 110);
      var previewAns = (target.assistantText || '').replace(/\s+/g, ' ').slice(0, 140);
      var scopeNote = target.branchKind === 'user_siblings'
        ? 'BOTH this page\'s prompt AND its paired AI reply'
        : 'this regenerated AI reply (keeping the shared prompt for the other pages)';

      var confirmed = window.confirm(
        '🗑️ Delete Page ' + target.pageNumber + ' of ' + res.pages.length + '?\n\n' +
        '• Model: ' + (target.modelName || 'Unknown') + '\n' +
        '• Status: 🍂 Dead-end leaf (0 replies below)\n' +
        '• Action: Removes ' + scopeNote + '.\n\n' +
        (previewPrompt ? ('Prompt: "' + previewPrompt + '…"\n') : '') +
        'Answer: "' + previewAns + '…"\n\n' +
        'An automatic Undo Backup is saved in 🧩 Hub → Settings before deleting, and the page will reload.'
      );
      if (!confirmed) return;

      try {
        localStorage.setItem(BACKUP_KEY, JSON.stringify({
          savedAt: Date.now(),
          chatKeyInDB: res.chatKeyInDB,
          deletedPage: target.pageNumber,
          chatSnapshot: res.chatObj
        }));
      } catch (e) {}

      var delSet = {};
      target.deleteIds.forEach(function (id) { delSet[String(id)] = true; });

      var updatedChat = JSON.parse(JSON.stringify(res.chatObj));
      if (res.isMapFormat && updatedChat.messageMap) {
        Object.keys(updatedChat.messageMap).forEach(function (k) {
          var m = updatedChat.messageMap[k];
          if (delSet[String(k)] || (m && delSet[String(m.id)])) delete updatedChat.messageMap[k];
        });
      } else if (Array.isArray(updatedChat.messages)) {
        updatedChat.messages = updatedChat.messages.filter(function (m) {
          return !(m && delSet[String(m.id)]);
        });
      }

      var surviving = res.pages.find(function (p) { return p.pageNumber !== target.pageNumber; });
      if (surviving && surviving.assistantMsgId) {
        if (updatedChat.currentMessageId && delSet[String(updatedChat.currentMessageId)]) {
          updatedChat.currentMessageId = surviving.assistantMsgId;
        }
        if (updatedChat.activeMessageId && delSet[String(updatedChat.activeMessageId)]) {
          updatedChat.activeMessageId = surviving.assistantMsgId;
        }
      }
      if (typeof updatedChat.updatedAt === 'number') updatedChat.updatedAt = Date.now();
      else if (typeof updatedChat.updatedAt === 'string') updatedChat.updatedAt = new Date().toISOString();

      var writeReq = window.indexedDB.open('keyval-store');
      writeReq.onerror = function () { alert('Failed to open storage for deletion.'); };
      writeReq.onsuccess = function (ev) {
        try {
          var db = ev.target.result;
          var tx = db.transaction('keyval', 'readwrite');
          tx.objectStore('keyval').put(updatedChat, res.chatKeyInDB);
          tx.oncomplete = function () {
            if (Core) Core.showToast('🗑️ Deleted Page ' + target.pageNumber + ' — reloading chat...', 2000);
            setTimeout(function () { window.location.reload(); }, 350);
          };
          tx.onerror = function () { alert('Could not write updated chat to storage.'); };
        } catch (err) {
          alert('Delete failed: ' + err.message);
        }
      };
    });
  }

  function restoreLastDeleteBackup() {
    var raw = null;
    try { raw = localStorage.getItem(BACKUP_KEY); } catch (e) {}
    if (!raw) { alert('No recent page-delete backup found.'); return; }
    var bak;
    try { bak = JSON.parse(raw); } catch (e) { alert('Backup data is unreadable.'); return; }
    if (!bak || !bak.chatKeyInDB || !bak.chatSnapshot) { alert('No valid page-delete backup found.'); return; }
    var when = new Date(bak.savedAt || Date.now()).toLocaleString();
    if (!window.confirm('↩️ Restore chat snapshot from before deleting Page ' + bak.deletedPage + ' (' + when + ')?\n\nThe page will reload immediately.')) return;

    var writeReq = window.indexedDB.open('keyval-store');
    writeReq.onsuccess = function (ev) {
      try {
        var db = ev.target.result;
        var tx = db.transaction('keyval', 'readwrite');
        tx.objectStore('keyval').put(bak.chatSnapshot, bak.chatKeyInDB);
        tx.oncomplete = function () {
          try { localStorage.removeItem(BACKUP_KEY); } catch (e) {}
          if (Core) Core.showToast('↩️ Restored deleted page — reloading...', 2000);
          setTimeout(function () { window.location.reload(); }, 350);
        };
      } catch (err) { alert('Restore failed: ' + err.message); }
    };
  }

  /* --- Full-Width / Full-Height Edge-to-Edge Thread Columns Stylesheet --- */
  var CSS = [
    '#' + WORKSPACE_ID + ' { position: fixed; top: 48px; right: 0; bottom: 0; left: 0; z-index: 9400; background: #141418; display: flex; flex-direction: column; overflow: hidden; box-sizing: border-box; font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; color: #f4f4f5; border-top: 1px solid rgba(255,255,255,0.12); }',
    '.tm-pc-topbar { display: flex; align-items: center; justify-content: space-between; gap: 6px; flex-wrap: wrap; padding: 7px 12px; background: #18181b; border-bottom: 1px solid rgba(255,255,255,0.12); flex-shrink: 0; }',
    '.tm-pc-group { display: inline-flex; align-items: center; gap: 5px; flex-wrap: wrap; }',
    '.tm-pc-btn { padding: 4px 8px; border-radius: 6px; border: 1px solid rgba(255,255,255,0.16); background: #27272a; color: #e4e4e7; font-size: 11px; font-weight: 600; cursor: pointer; display: inline-flex; align-items: center; gap: 4px; white-space: nowrap; }',
    '.tm-pc-btn:hover { background: #3f3f46; color: #fff; }',
    '.tm-pc-btn.active { background: rgba(56,189,248,0.22); border-color: rgba(56,189,248,0.6); color: #7dd3fc; }',
    '.tm-pc-btn.emerald { background: rgba(16,185,129,0.16); border-color: rgba(52,211,153,0.5); color: #6ee7b7; }',
    '.tm-pc-btn.danger { background: rgba(239,68,68,0.14); border-color: rgba(248,113,113,0.45); color: #fca5a5; }',
    '.tm-pc-grid { flex: 1 1 auto; display: grid; gap: 8px; padding: 8px; overflow: hidden; min-height: 0; box-sizing: border-box; }',
    '.tm-pc-grid.cols-2 { grid-template-columns: repeat(2, minmax(0, 1fr)); }',
    '.tm-pc-grid.cols-3 { grid-template-columns: repeat(3, minmax(0, 1fr)); }',
    '@media (max-width: 720px) { .tm-pc-grid.cols-2, .tm-pc-grid.cols-3 { grid-template-columns: 1fr; overflow-y: auto; } }',
    '.tm-pc-col { display: flex; flex-direction: column; min-width: 0; min-height: 0; background: #18181b; border: 1px solid rgba(255,255,255,0.14); border-radius: 8px; overflow: hidden; }',
    '.tm-pc-col.is-baseline { border-color: rgba(56,189,248,0.6); }',
    '.tm-pc-col-head { display: flex; flex-direction: column; gap: 5px; padding: 7px 10px; background: rgba(255,255,255,0.03); border-bottom: 1px solid rgba(255,255,255,0.1); flex-shrink: 0; }',
    '.tm-pc-col-row { display: flex; align-items: center; justify-content: space-between; gap: 5px; flex-wrap: wrap; }',
    '.tm-pc-select { background: #111113; color: #f4f4f5; border: 1px solid rgba(255,255,255,0.2); border-radius: 5px; padding: 2px 6px; font-size: 11px; font-weight: 600; max-width: 145px; }',
    '.tm-pc-badge { display: inline-flex; align-items: center; gap: 3px; padding: 1px 6px; border-radius: 4px; font-size: 10px; font-weight: 600; background: rgba(255,255,255,0.07); color: #d4d4d8; border: 1px solid rgba(255,255,255,0.12); }',
    '.tm-pc-badge.model { background: rgba(129,140,248,0.15); border-color: rgba(129,140,248,0.4); color: #c7d2fe; }',
    '.tm-pc-badge.leaf { background: rgba(52,211,153,0.14); border-color: rgba(52,211,153,0.35); color: #6ee7b7; }',
    '.tm-pc-badge.branch { background: rgba(245,158,11,0.14); border-color: rgba(251,191,36,0.4); color: #fcd34d; }',
    '.tm-pc-badge.offence { background: rgba(239,68,68,0.14); border-color: rgba(248,113,113,0.4); color: #fca5a5; }',
    '.tm-pc-col-scroll { flex: 1 1 auto; overflow-y: auto; padding: 12px 14px 36px 14px; display: flex; flex-direction: column; gap: 12px; min-height: 0; }',
    '.tm-pc-user-bubble { background: rgba(45, 134, 114, 0.34); border: 1px solid rgba(52, 211, 153, 0.36); border-radius: 10px; padding: 9px 11px; color: #ecfdf5; font-size: 12.5px; line-height: 1.5; }',
    '.tm-pc-user-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 4px; font-size: 10.5px; color: #a7f3d0; font-weight: 700; }',
    '.tm-pc-user-body { white-space: pre-wrap; word-break: break-word; }',
    '.tm-pc-user-body.folded { display: none; }',
    '.tm-pc-col-body { color: #e4e4e7; word-break: break-word; user-select: text; }',
    '.tm-pc-col-body.raw-mode { white-space: pre-wrap; }',
    '.tm-pc-turn-divider { border-top: 1px dashed rgba(255,255,255,0.14); padding-top: 10px; margin-top: 4px; }',
    '.tm-pc-diff-add { background: rgba(52,211,153,0.22); border-bottom: 1px solid rgba(52,211,153,0.65); border-radius: 3px; padding: 0 1px; }',
    '.tm-pc-diff-rem { background: rgba(251,191,36,0.2); border-bottom: 1px solid rgba(251,191,36,0.65); border-radius: 3px; padding: 0 1px; }',
    '.tm-pc-sl-mark { background: rgba(248,113,113,0.26); border-bottom: 1.5px wavy #f87171; border-radius: 3px; padding: 0 1px; }'
  ].join('\n');

  function ensureStyle() {
    if (!document.head || document.getElementById(STYLE_ID)) return;
    var s = document.createElement('style');
    s.id = STYLE_ID;
    s.textContent = CSS;
    if (Core) Core.markUI(s);
    document.head.appendChild(s);
  }

  function renderAiProseBlock(bodyEl, text, mode, diffSegments, styleScan) {
    bodyEl.innerHTML = '';
    var typo = getTypographySettings();
    if (typo.enabled) {
      bodyEl.style.fontFamily = typo.fontFamily || 'inherit';
      bodyEl.style.fontSize = (typo.fontSize || 15) + 'px';
      bodyEl.style.lineHeight = String(typo.lineHeight || 1.65);
      bodyEl.style.letterSpacing = (typo.letterSpacing || 0) + 'em';
    }

    var safeText = text || '(Empty response)';
    if (mode === 'diff' && Array.isArray(diffSegments)) {
      bodyEl.classList.add('raw-mode');
      var frag = document.createDocumentFragment();
      diffSegments.forEach(function (seg) {
        if (!seg.changed) frag.appendChild(document.createTextNode(seg.text));
        else {
          var sp = document.createElement('span');
          sp.className = seg.isBase ? 'tm-pc-diff-rem' : 'tm-pc-diff-add';
          sp.textContent = seg.text;
          frag.appendChild(sp);
        }
      });
      bodyEl.appendChild(frag);
      return;
    }

    if (mode === 'linter' && styleScan && styleScan.spans.length) {
      bodyEl.classList.add('raw-mode');
      var frag2 = document.createDocumentFragment();
      var cursor = 0;
      styleScan.spans.forEach(function (sp) {
        if (sp.start > cursor) frag2.appendChild(document.createTextNode(safeText.slice(cursor, sp.start)));
        var mk = document.createElement('span');
        mk.className = 'tm-pc-sl-mark';
        mk.title = 'Style Offence: ' + sp.label;
        mk.textContent = safeText.slice(sp.start, sp.end);
        frag2.appendChild(mk);
        cursor = sp.end;
      });
      if (cursor < safeText.length) frag2.appendChild(document.createTextNode(safeText.slice(cursor)));
      bodyEl.appendChild(frag2);
      return;
    }

    bodyEl.classList.remove('raw-mode');
    renderRichMarkdownProse(bodyEl, safeText, typo.enabled ? typo.paraSpacing : 0.95);
  }

  function closeCompareWorkspace() {
    var ws = document.getElementById(WORKSPACE_ID);
    if (ws) ws.remove();
  }

  /* --- Open Full-Width, Full-Thread 2/3-Column Workspace --- */
  function openCompareWorkspace(turnIdx, blockEl) {
    ensureStyle();
    if (document.getElementById(WORKSPACE_ID)) {
      closeCompareWorkspace();
      return;
    }

    var fullWidthMode = true; /* Default to edge-to-edge full width (like 3 side-by-side windows!) */
    var ws = document.createElement('div');
    ws.id = WORKSPACE_ID;

    function syncWorkspacePosition() {
      var b = detectWorkspaceBounds(fullWidthMode);
      ws.style.left = b.left + 'px';
      ws.style.top = b.top + 'px';
    }
    syncWorkspacePosition();

    ws.innerHTML = '<div class="tm-pc-topbar"><strong>⫴ Loading full branch threads for Turn #' + turnIdx + '...</strong></div>';
    document.body.appendChild(ws);

    loadSiblingPagesFromIDB(turnIdx, blockEl, function (res) {
      if (res.error || !res.pages.length) {
        ws.innerHTML =
          '<div class="tm-pc-topbar"><strong>⫴ Page Compare — Turn #' + turnIdx + '</strong>' +
          '<button type="button" class="tm-pc-btn" id="tm-pc-ws-err-close">✕ Exit Columns</button></div>' +
          '<div style="padding:18px;color:#fca5a5;font-size:13px;">' + (res.error || 'No pages found for this turn.') + '</div>';
        var cb = document.getElementById('tm-pc-ws-err-close');
        if (cb) cb.onclick = closeCompareWorkspace;
        return;
      }

      var allPages = res.pages;
      var numCols = (window.innerWidth >= 1180 && allPages.length >= 3) ? 3 : 2;
      var highlightMode = 'normal'; // 'normal' | 'diff' | 'linter'
      var baselineColIdx = 0;
      var pinCol1 = false;
      var syncScroll = true;
      var promptsFoldedDefault = false;
      var promptFoldOverrides = {};
      var isSyncingScroll = false;

      var styleScansByPage = {};
      allPages.forEach(function (p) {
        styleScansByPage[p.pageNumber] = scanTextWithStyleEngine(p.assistantText);
      });

      var activeIdx = allPages.findIndex(function (p) { return p.isActive; });
      if (activeIdx === -1) activeIdx = allPages.length - 1;
      var startIdx = Math.max(0, Math.min(activeIdx - (numCols - 1), allPages.length - numCols));
      var colPageNums = [];
      for (var c = 0; c < numCols; c++) {
        colPageNums.push(allPages[Math.min(startIdx + c, allPages.length - 1)].pageNumber);
      }

      function normalizeColCount() {
        while (colPageNums.length < numCols) {
          var unused = allPages.find(function (p) { return colPageNums.indexOf(p.pageNumber) === -1; }) || allPages[allPages.length - 1];
          colPageNums.push(unused.pageNumber);
        }
        if (colPageNums.length > numCols) colPageNums.length = numCols;
        if (baselineColIdx >= numCols) baselineColIdx = 0;
      }

      function stepSingleCol(colIdx, dir) {
        var curPos = allPages.findIndex(function (p) { return p.pageNumber === colPageNums[colIdx]; });
        if (curPos === -1) curPos = 0;
        colPageNums[colIdx] = allPages[(curPos + dir + allPages.length) % allPages.length].pageNumber;
        renderWorkspace();
      }

      function shiftAllCols(dir) {
        if (allPages.length <= 1) return;
        for (var i = 0; i < colPageNums.length; i++) {
          if (i === 0 && pinCol1) continue;
          var pos = allPages.findIndex(function (p) { return p.pageNumber === colPageNums[i]; });
          if (pos === -1) pos = i % allPages.length;
          colPageNums[i] = allPages[(pos + dir + allPages.length) % allPages.length].pageNumber;
        }
        renderWorkspace();
      }

      function makePromptBubble(label, promptText, foldKey) {
        var folded = Object.prototype.hasOwnProperty.call(promptFoldOverrides, foldKey)
          ? promptFoldOverrides[foldKey]
          : promptsFoldedDefault;

        var box = document.createElement('div');
        box.className = 'tm-pc-user-bubble';
        var head = document.createElement('div');
        head.className = 'tm-pc-user-head';
        var lbl = document.createElement('span');
        lbl.textContent = label + (folded ? (' — ' + promptText.replace(/\s+/g, ' ').slice(0, 58) + '…') : '');
        var fBtn = document.createElement('button');
        fBtn.type = 'button';
        fBtn.className = 'tm-pc-btn';
        fBtn.style.padding = '1px 6px';
        fBtn.textContent = folded ? '▸ Unfold' : '▾ Fold';
        fBtn.onclick = function () {
          promptFoldOverrides[foldKey] = !folded;
          renderWorkspace();
        };
        head.appendChild(lbl);
        head.appendChild(fBtn);

        var body = document.createElement('div');
        body.className = 'tm-pc-user-body' + (folded ? ' folded' : '');
        body.textContent = promptText;

        box.appendChild(head);
        box.appendChild(body);
        return box;
      }

      function renderWorkspace() {
        syncWorkspacePosition();
        normalizeColCount();
        ws.innerHTML = '';

        var topbar = document.createElement('div');
        topbar.className = 'tm-pc-topbar';

        var leftGrp = document.createElement('div');
        leftGrp.className = 'tm-pc-group';
        var titleEl = document.createElement('strong');
        titleEl.style.fontSize = '12.5px';
        titleEl.textContent = '⫴ Full-Thread Compare — Turn #' + turnIdx + ' (' + allPages.length + ' pages)';
        leftGrp.appendChild(titleEl);

        var btn2 = document.createElement('button');
        btn2.type = 'button';
        btn2.className = 'tm-pc-btn' + (numCols === 2 ? ' active' : '');
        btn2.textContent = '2 Cols';
        btn2.onclick = function () { numCols = 2; renderWorkspace(); };

        var btn3 = document.createElement('button');
        btn3.type = 'button';
        btn3.className = 'tm-pc-btn' + (numCols === 3 ? ' active' : '');
        btn3.textContent = '3 Cols';
        btn3.onclick = function () { numCols = 3; renderWorkspace(); };

        leftGrp.appendChild(btn2);
        leftGrp.appendChild(btn3);

        if (allPages.length > numCols) {
          var prevAll = document.createElement('button');
          prevAll.type = 'button';
          prevAll.className = 'tm-pc-btn';
          prevAll.textContent = '◀ Prev Set';
          prevAll.onclick = function () { shiftAllCols(-1); };

          var nextAll = document.createElement('button');
          nextAll.type = 'button';
          nextAll.className = 'tm-pc-btn';
          nextAll.textContent = 'Next Set ▶';
          nextAll.onclick = function () { shiftAllCols(1); };

          var pinBtn = document.createElement('button');
          pinBtn.type = 'button';
          pinBtn.className = 'tm-pc-btn' + (pinCol1 ? ' active' : '');
          pinBtn.textContent = pinCol1 ? '📌 Col 1 Pinned' : '📌 Pin Col 1';
          pinBtn.onclick = function () { pinCol1 = !pinCol1; renderWorkspace(); };

          leftGrp.appendChild(prevAll);
          leftGrp.appendChild(nextAll);
          leftGrp.appendChild(pinBtn);
        }

        var rightGrp = document.createElement('div');
        rightGrp.className = 'tm-pc-group';

        var diffBtn = document.createElement('button');
        diffBtn.type = 'button';
        diffBtn.className = 'tm-pc-btn' + (highlightMode === 'diff' ? ' active' : '');
        diffBtn.textContent = '🔍 Highlight Diffs';
        diffBtn.onclick = function () { highlightMode = (highlightMode === 'diff' ? 'normal' : 'diff'); renderWorkspace(); };

        var lintBtn = document.createElement('button');
        lintBtn.type = 'button';
        lintBtn.className = 'tm-pc-btn' + (highlightMode === 'linter' ? ' active' : '');
        lintBtn.textContent = '🧹 Style Offences';
        lintBtn.onclick = function () { highlightMode = (highlightMode === 'linter' ? 'normal' : 'linter'); renderWorkspace(); };

        var foldPromptsBtn = document.createElement('button');
        foldPromptsBtn.type = 'button';
        foldPromptsBtn.className = 'tm-pc-btn' + (promptsFoldedDefault ? ' active' : '');
        foldPromptsBtn.textContent = promptsFoldedDefault ? '💬 Unfold Prompts' : '💬 Fold Prompts';
        foldPromptsBtn.onclick = function () {
          promptsFoldedDefault = !promptsFoldedDefault;
          promptFoldOverrides = {};
          renderWorkspace();
        };

        var syncBtn = document.createElement('button');
        syncBtn.type = 'button';
        syncBtn.className = 'tm-pc-btn' + (syncScroll ? ' active' : '');
        syncBtn.textContent = syncScroll ? '🔗 Sync Scroll' : '🔗 Free Scroll';
        syncBtn.onclick = function () { syncScroll = !syncScroll; renderWorkspace(); };

        var fullBtn = document.createElement('button');
        fullBtn.type = 'button';
        fullBtn.className = 'tm-pc-btn' + (fullWidthMode ? ' active' : '');
        fullBtn.title = 'Toggle full monitor width vs showing TypingMind left sidebar';
        fullBtn.textContent = fullWidthMode ? '⤡ Show Sidebar' : '⤢ Full Width';
        fullBtn.onclick = function () { fullWidthMode = !fullWidthMode; renderWorkspace(); };

        var closeBtn = document.createElement('button');
        closeBtn.type = 'button';
        closeBtn.className = 'tm-pc-btn';
        closeBtn.textContent = '✕ Exit Columns';
        closeBtn.onclick = closeCompareWorkspace;

        rightGrp.appendChild(diffBtn);
        rightGrp.appendChild(lintBtn);
        rightGrp.appendChild(foldPromptsBtn);
        rightGrp.appendChild(syncBtn);
        rightGrp.appendChild(fullBtn);
        rightGrp.appendChild(closeBtn);

        topbar.appendChild(leftGrp);
        topbar.appendChild(rightGrp);
        ws.appendChild(topbar);

        var grid = document.createElement('div');
        grid.className = 'tm-pc-grid cols-' + numCols;

        var basePageObj = allPages.find(function (p) { return p.pageNumber === colPageNums[baselineColIdx]; }) || allPages[0];
        var colScrollNodes = [];

        colPageNums.forEach(function (pgNum, colIdx) {
          var pageObj = allPages.find(function (p) { return p.pageNumber === pgNum; }) || allPages[0];
          var isBase = (colIdx === baselineColIdx);
          var scanInfo = styleScansByPage[pageObj.pageNumber] || { count: 0, spans: [] };

          var col = document.createElement('div');
          col.className = 'tm-pc-col' + (isBase && highlightMode === 'diff' ? ' is-baseline' : '');

          /* Column Header */
          var head = document.createElement('div');
          head.className = 'tm-pc-col-head';

          var row1 = document.createElement('div');
          row1.className = 'tm-pc-col-row';

          var navWrap = document.createElement('div');
          navWrap.className = 'tm-pc-group';
          var pPrev = document.createElement('button');
          pPrev.type = 'button';
          pPrev.className = 'tm-pc-btn';
          pPrev.textContent = '◀';
          pPrev.onclick = function () { stepSingleCol(colIdx, -1); };

          var sel = document.createElement('select');
          sel.className = 'tm-pc-select';
          allPages.forEach(function (p) {
            var opt = document.createElement('option');
            opt.value = String(p.pageNumber);
            opt.textContent = 'Page ' + p.pageNumber + '/' + allPages.length + (p.isActive ? ' ★' : '');
            if (p.pageNumber === pageObj.pageNumber) opt.selected = true;
            sel.appendChild(opt);
          });
          sel.onchange = function () { colPageNums[colIdx] = parseInt(sel.value, 10); renderWorkspace(); };

          var pNext = document.createElement('button');
          pNext.type = 'button';
          pNext.className = 'tm-pc-btn';
          pNext.textContent = '▶';
          pNext.onclick = function () { stepSingleCol(colIdx, 1); };

          navWrap.appendChild(pPrev);
          navWrap.appendChild(sel);
          navWrap.appendChild(pNext);

          var actWrap = document.createElement('div');
          actWrap.className = 'tm-pc-group';

          if (highlightMode === 'diff') {
            var baseBtn = document.createElement('button');
            baseBtn.type = 'button';
            baseBtn.className = 'tm-pc-btn' + (isBase ? ' active' : '');
            baseBtn.textContent = isBase ? '★ Base' : 'Set Base';
            baseBtn.onclick = function () { baselineColIdx = colIdx; renderWorkspace(); };
            actWrap.appendChild(baseBtn);
          }

          var switchBtn = document.createElement('button');
          switchBtn.type = 'button';
          switchBtn.className = 'tm-pc-btn emerald';
          switchBtn.textContent = pageObj.isActive ? '✓ Active' : '✓ Switch Here';
          switchBtn.onclick = function () {
            switchTypingMindToPage(turnIdx, pageObj.pageNumber, function () {
              closeCompareWorkspace();
            });
          };
          actWrap.appendChild(switchBtn);

          if (isDeleteEnabled() && allPages.length > 1) {
            var delBtn = document.createElement('button');
            delBtn.type = 'button';
            delBtn.className = 'tm-pc-btn danger';
            delBtn.title = 'Delete Page ' + pageObj.pageNumber + '/' + allPages.length + ' (prompt + paired answer, requires confirmation)';
            delBtn.textContent = '🗑️';
            delBtn.onclick = function () { confirmAndDeletePage(turnIdx, pageObj.pageNumber, blockEl); };
            actWrap.appendChild(delBtn);
          }

          row1.appendChild(navWrap);
          row1.appendChild(actWrap);

          var row2 = document.createElement('div');
          row2.className = 'tm-pc-group';

          var modelBadge = document.createElement('span');
          modelBadge.className = 'tm-pc-badge model';
          modelBadge.textContent = '🤖 ' + (pageObj.modelName || 'Unknown');
          row2.appendChild(modelBadge);

          var wcBadge = document.createElement('span');
          wcBadge.className = 'tm-pc-badge';
          wcBadge.textContent = pageObj.wordCount + ' words';
          row2.appendChild(wcBadge);

          var offBadge = document.createElement('span');
          offBadge.className = 'tm-pc-badge' + (scanInfo.count > 0 ? ' offence' : ' leaf');
          offBadge.textContent = '🧹 ' + scanInfo.count + (scanInfo.count === 1 ? ' offence' : ' offences');
          row2.appendChild(offBadge);

          var brBadge = document.createElement('span');
          brBadge.className = 'tm-pc-badge ' + (pageObj.downstreamCount > 0 ? 'branch' : 'leaf');
          brBadge.textContent = pageObj.downstreamCount > 0
            ? ('🌿 ' + pageObj.downstreamCount + ' below')
            : '🍂 Dead-end';
          row2.appendChild(brBadge);

          head.appendChild(row1);
          head.appendChild(row2);
          col.appendChild(head);

          /* Full-Thread Scroll Area: Prompt Bubble -> Formatted AI Reply -> All Downstream Turns */
          var scrollArea = document.createElement('div');
          scrollArea.className = 'tm-pc-col-scroll';

          if (pageObj.promptText) {
            scrollArea.appendChild(makePromptBubble(
              'Prompt (Page ' + pageObj.pageNumber + '/' + allPages.length + ')',
              pageObj.promptText,
              'p-' + pageObj.pageNumber + '-root'
            ));
          }

          var bodyEl = document.createElement('div');
          bodyEl.className = 'tm-pc-col-body';
          var diffSegs = null;
          if (highlightMode === 'diff') {
            if (isBase) {
              var otherColIdx = colIdx === 0 ? 1 : 0;
              var otherPg = allPages.find(function (p) { return p.pageNumber === colPageNums[otherColIdx]; }) || pageObj;
              var d0 = computeWordDiff(pageObj.assistantText, otherPg.assistantText);
              diffSegs = d0.baseSegments.map(function (s) { return { text: s.text, changed: s.changed, isBase: true }; });
            } else {
              var d1 = computeWordDiff(basePageObj.assistantText, pageObj.assistantText);
              diffSegs = d1.compareSegments.map(function (s) { return { text: s.text, changed: s.changed, isBase: false }; });
            }
          }
          renderAiProseBlock(bodyEl, pageObj.assistantText, highlightMode, diffSegs, scanInfo);
          scrollArea.appendChild(bodyEl);

          /* Render every downstream follow-up turn along this branch */
          if (Array.isArray(pageObj.downstreamTurns) && pageObj.downstreamTurns.length > 0) {
            pageObj.downstreamTurns.forEach(function (dt, dtIdx) {
              var div = document.createElement('div');
              div.className = 'tm-pc-turn-divider';
              if (dt.role === 'user') {
                div.appendChild(makePromptBubble(
                  'Follow-up Prompt #' + (Math.floor(dtIdx / 2) + 1) + (dt.siblingCount > 1 ? ' (' + dt.siblingCount + ' pages)' : ''),
                  dt.text,
                  'p-' + pageObj.pageNumber + '-dt-' + dtIdx
                ));
              } else {
                if (dt.model) {
                  var mTag = document.createElement('div');
                  mTag.style.marginBottom = '6px';
                  mTag.innerHTML = '<span class="tm-pc-badge model">🤖 ' + dt.model + '</span>';
                  div.appendChild(mTag);
                }
                var dtBody = document.createElement('div');
                dtBody.className = 'tm-pc-col-body';
                var dtScan = highlightMode === 'linter' ? scanTextWithStyleEngine(dt.text) : null;
                renderAiProseBlock(dtBody, dt.text, highlightMode === 'linter' ? 'linter' : 'normal', null, dtScan);
                div.appendChild(dtBody);
              }
              scrollArea.appendChild(div);
            });
          }

          scrollArea.addEventListener('scroll', function () {
            if (!syncScroll || isSyncingScroll) return;
            var maxScroll = scrollArea.scrollHeight - scrollArea.clientHeight;
            if (maxScroll <= 0) return;
            var ratio = scrollArea.scrollTop / maxScroll;
            isSyncingScroll = true;
            colScrollNodes.forEach(function (other) {
              if (other === scrollArea) return;
              var oMax = other.scrollHeight - other.clientHeight;
              if (oMax > 0) other.scrollTop = Math.round(ratio * oMax);
            });
            setTimeout(function () { isSyncingScroll = false; }, 20);
          });

          colScrollNodes.push(scrollArea);
          col.appendChild(scrollArea);
          grid.appendChild(col);
        });

        ws.appendChild(grid);
      }

      var onEsc = function (e) {
        if (e.key === 'Escape' && document.body.contains(ws)) {
          closeCompareWorkspace();
          document.removeEventListener('keydown', onEsc);
        }
      };
      document.addEventListener('keydown', onEsc);
      window.addEventListener('resize', syncWorkspacePosition);

      renderWorkspace();
    });
  }

  window.TMPageCompare = {
    open: openCompareWorkspace,
    close: closeCompareWorkspace,
    confirmAndDeletePage: confirmAndDeletePage,
    restoreLastDeleteBackup: restoreLastDeleteBackup
  };
})();
