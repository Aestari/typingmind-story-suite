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
  var MODAL_ID = 'tm-pc-modal';
  var HIDDEN_KEY = 'tm_hidden_pages_v1';
  var BACKUP_KEY = 'tm_pc_last_delete_backup_v1';

  function loadJson(key, fallback) {
    try {
      var raw = localStorage.getItem(key);
      if (!raw) return fallback;
      var parsed = JSON.parse(raw);
      return parsed !== null && typeof parsed === 'object' ? parsed : fallback;
    } catch (e) { return fallback; }
  }

  function saveJson(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) {}
  }

  function getChatKey() {
    if (Core && typeof Core.getChatKey === 'function') return Core.getChatKey();
    var h = (window.location.hash || '').replace(/^#/, '');
    var p = window.location.pathname || '';
    return (h || p || 'default-chat').slice(0, 120) || 'default-chat';
  }

  function isExperimentalDeleteEnabled() {
    return !!(Core && typeof Core.isExperimentalDeleteEnabled === 'function' && Core.isExperimentalDeleteEnabled());
  }

  /* --- Cloud-Sync-Safe Hidden Pages Store --- */
  function getHiddenMap() {
    return loadJson(HIDDEN_KEY, {});
  }

  function isPageHidden(turnIdx, pageNum) {
    var map = getHiddenMap();
    var ck = getChatKey();
    return !!(map[ck] && map[ck][String(turnIdx)] && map[ck][String(turnIdx)][String(pageNum)]);
  }

  function setPageHidden(turnIdx, pageNum, hidden) {
    var map = getHiddenMap();
    var ck = getChatKey();
    if (!map[ck]) map[ck] = {};
    if (!map[ck][String(turnIdx)]) map[ck][String(turnIdx)] = {};
    if (hidden) {
      map[ck][String(turnIdx)][String(pageNum)] = true;
    } else {
      delete map[ck][String(turnIdx)][String(pageNum)];
    }
    saveJson(HIDDEN_KEY, map);
    if (window.TMPageModelLedger && typeof window.TMPageModelLedger.refresh === 'function') {
      window.TMPageModelLedger.refresh();
    }
  }

  /* --- Reader Typography Settings Sync --- */
  function getTypographySettings() {
    var def = { enabled: true, fontSize: 15, lineHeight: 1.65, paraSpacing: 0.9, letterSpacing: 0, fontFamily: 'inherit' };
    try {
      var saved = JSON.parse(localStorage.getItem('tm_reader_typography_v2') || '{}');
      return Object.assign(def, saved);
    } catch (e) { return def; }
  }

  /* --- Extract Plain Text from TypingMind Message Object --- */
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
    if (!s) return 0;
    return s.split(/\s+/).length;
  }

  /* --- IndexedDB (keyval-store) Sibling Page Reader --- */
  function loadSiblingPagesFromIDB(turnIdx, blockEl, callback) {
    var activeClean = Core ? Core.getCleanText(blockEl) : (blockEl ? (blockEl.textContent || '').trim() : '');
    var firstAi = (Core ? Core.getAssistantBlocks()[0] : null) || blockEl;
    var firstUser = (Core ? Core.getUserBlocks()[0] : null);
    var chatAnchor = (firstUser ? (Core ? Core.getCleanText(firstUser) : firstUser.textContent) : (firstAi ? (Core ? Core.getCleanText(firstAi) : firstAi.textContent) : '')).trim().slice(0, 48).toLowerCase();
    var activeNeedle = activeClean.slice(0, 64).toLowerCase();
    var activeTail = activeClean.length > 64 ? activeClean.slice(-48).toLowerCase() : activeNeedle;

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
        var keysReq = store.getAllKeys();
        var valsReq = store.getAll();

        tx.oncomplete = function () {
          var keys = keysReq.result || [];
          var vals = valsReq.result || [];

          var matchedIdx = -1;
          var bestScore = 0;

          for (var i = 0; i < vals.length; i++) {
            var v = vals[i];
            if (!v || typeof v !== 'object') continue;
            var msgList = Array.isArray(v.messages) ? v.messages : (v.messageMap ? Object.values(v.messageMap) : null);
            if (!msgList || !msgList.length) continue;

            var hasChatAnchor = false;
            var hasActiveTurn = false;
            for (var j = 0; j < msgList.length; j++) {
              var txt = getMsgPlainContent(msgList[j]).toLowerCase();
              if (!txt) continue;
              if (chatAnchor && txt.indexOf(chatAnchor) !== -1) hasChatAnchor = true;
              if (activeNeedle && txt.indexOf(activeNeedle) !== -1) hasActiveTurn = true;
            }
            var score = (hasChatAnchor ? 1 : 0) + (hasActiveTurn ? 2 : 0);
            if (score > bestScore) {
              bestScore = score;
              matchedIdx = i;
            }
          }

          if (matchedIdx === -1) {
            callback({ error: 'Could not match this chat in local storage.', pages: [], chatKeyInDB: null });
            return;
          }

          var chatKeyInDB = keys[matchedIdx];
          var chatObj = vals[matchedIdx];
          var isMapFormat = !Array.isArray(chatObj.messages) && !!chatObj.messageMap;
          var allMsgs = isMapFormat ? Object.values(chatObj.messageMap) : chatObj.messages;

          var msgById = {};
          var childrenByParent = {};
          allMsgs.forEach(function (m) {
            if (!m || typeof m !== 'object') return;
            if (m.id !== undefined) msgById[m.id] = m;
            var pid = m.parentId || m.parentMessageId || m.parent || '__ROOT__';
            if (!childrenByParent[pid]) childrenByParent[pid] = [];
            childrenByParent[pid].push(m);
          });

          function countDescendants(startId) {
            var count = 0;
            var stack = (childrenByParent[startId] || []).slice();
            var seen = {};
            while (stack.length && count < 500) {
              var cur = stack.pop();
              if (!cur || !cur.id || seen[cur.id]) continue;
              seen[cur.id] = true;
              count++;
              var kids = childrenByParent[cur.id] || [];
              for (var k = 0; k < kids.length; k++) stack.push(kids[k]);
            }
            return count;
          }

          /* Locate the active assistant message corresponding to blockEl */
          var activeAiMsg = allMsgs.find(function (m) {
            if (!m || m.role !== 'assistant') return false;
            var low = getMsgPlainContent(m).toLowerCase();
            return (activeNeedle && low.indexOf(activeNeedle) !== -1) &&
                   (!activeTail || low.indexOf(activeTail) !== -1);
          }) || allMsgs.find(function (m) {
            if (!m || m.role !== 'assistant') return false;
            return activeNeedle && getMsgPlainContent(m).toLowerCase().indexOf(activeNeedle.slice(0, 32)) !== -1;
          });

          if (!activeAiMsg) {
            callback({ error: 'Could not locate this turn in chat history.', pages: [], chatKeyInDB: chatKeyInDB });
            return;
          }

          var aiParentId = activeAiMsg.parentId || activeAiMsg.parentMessageId || activeAiMsg.parent || '__ROOT__';
          var aiSiblings = (childrenByParent[aiParentId] || []).filter(function (m) { return m && m.role === 'assistant'; });

          var pages = [];
          var branchKind = 'assistant_siblings';

          if (aiSiblings.length > 1) {
            /* Regenerated assistant replies under the same shared user prompt */
            branchKind = 'assistant_siblings';
            var sharedPromptMsg = msgById[aiParentId] || null;
            var sharedPromptText = getMsgPlainContent(sharedPromptMsg);
            aiSiblings.forEach(function (aiM, idx) {
              var aText = getMsgPlainContent(aiM);
              var pgNum = idx + 1;
              pages.push({
                pageNumber: pgNum,
                isActive: aiM.id === activeAiMsg.id,
                branchKind: branchKind,
                promptMsgId: sharedPromptMsg ? sharedPromptMsg.id : null,
                assistantMsgId: aiM.id,
                deleteIds: [aiM.id], /* Prompt is shared by sibling AI replies, so only delete this AI reply */
                promptText: sharedPromptText,
                assistantText: aText,
                wordCount: countWords(aText),
                downstreamCount: countDescendants(aiM.id),
                modelName: (Core && Core.getModelForTurn(turnIdx, pgNum)) || (aiM.model || '')
              });
            });
          } else {
            /* Sibling user prompts (Edit & Resubmit / Branch Append), each paired with its assistant reply */
            var parentUserMsg = msgById[aiParentId];
            var grandParentId = parentUserMsg ? (parentUserMsg.parentId || parentUserMsg.parentMessageId || parentUserMsg.parent || '__ROOT__') : '__ROOT__';
            var userSiblings = (childrenByParent[grandParentId] || []).filter(function (m) { return m && m.role === 'user'; });

            if (userSiblings.length > 1) {
              branchKind = 'user_siblings';
              userSiblings.forEach(function (uM, idx) {
                var uKids = childrenByParent[uM.id] || [];
                var pairedAi = uKids.find(function (k) { return k && k.role === 'assistant'; }) || null;
                var aText = getMsgPlainContent(pairedAi);
                var pgNum = idx + 1;
                var delIds = [uM.id];
                if (pairedAi && pairedAi.id) delIds.push(pairedAi.id);
                pages.push({
                  pageNumber: pgNum,
                  isActive: parentUserMsg && uM.id === parentUserMsg.id,
                  branchKind: branchKind,
                  promptMsgId: uM.id,
                  assistantMsgId: pairedAi ? pairedAi.id : null,
                  deleteIds: delIds, /* Removes BOTH this page's prompt & its paired answer */
                  promptText: getMsgPlainContent(uM),
                  assistantText: aText,
                  wordCount: countWords(aText),
                  downstreamCount: pairedAi ? countDescendants(pairedAi.id) : 0,
                  modelName: (Core && Core.getModelForTurn(turnIdx, pgNum)) || (pairedAi && pairedAi.model ? pairedAi.model : '')
                });
              });
            } else {
              /* Single-page fallback */
              var singleText = getMsgPlainContent(activeAiMsg);
              pages.push({
                pageNumber: 1,
                isActive: true,
                branchKind: 'single',
                promptMsgId: parentUserMsg ? parentUserMsg.id : null,
                assistantMsgId: activeAiMsg.id,
                deleteIds: [],
                promptText: getMsgPlainContent(parentUserMsg),
                assistantText: singleText,
                wordCount: countWords(singleText),
                downstreamCount: countDescendants(activeAiMsg.id),
                modelName: (Core && Core.getModelForTurn(turnIdx, 1)) || (activeAiMsg.model || '')
              });
            }
          }

          callback({
            error: '',
            pages: pages,
            chatKeyInDB: chatKeyInDB,
            chatObj: chatObj,
            isMapFormat: isMapFormat
          });
        };
      } catch (err) {
        callback({ error: 'Storage read error: ' + err.message, pages: [], chatKeyInDB: null });
      }
    };
  }

  /* --- Fast Word-Level LCS Diff Helper --- */
  function computeWordDiff(baseText, compareText) {
    var a = String(baseText || '').split(/(\s+)/);
    var b = String(compareText || '').split(/(\s+)/);

    /* Guard against huge chapters by falling back to sentence/paragraph diff if > 1600 tokens */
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
        baseSegs.push({ text: a[x], changed: true });
        x++;
      } else {
        cmpSegs.push({ text: b[y], changed: true });
        y++;
      }
    }
    while (x < m) { baseSegs.push({ text: a[x++], changed: true }); }
    while (y < n) { cmpSegs.push({ text: b[y++], changed: true }); }

    return { baseSegments: baseSegs, compareSegments: cmpSegs };
  }

  /* --- Live Style Linter Scanner for a Single Column --- */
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

    /* Sort & merge overlapping spans */
    spans.sort(function (a, b) { return a.start - b.start; });
    var merged = [];
    spans.forEach(function (sp) {
      if (!merged.length || sp.start >= merged[merged.length - 1].end) {
        merged.push(sp);
      }
    });
    return { count: merged.length, spans: merged };
  }

  /* --- Switch TypingMind's Live Pager to Target Page (Cloud-Sync-Safe) --- */
  function findTurnPagerControls(blockEl) {
    var scope = blockEl;
    for (var up = 0; up < 4 && scope; up++) {
      var btns = scope.querySelectorAll('button');
      var prevBtn = null;
      var nextBtn = null;
      var curPage = 1;
      var totalPages = 1;
      var txt = (scope.textContent || '');
      var m = txt.match(/\b(\d+)\s*\/\s*(\d+)\b/);
      if (m && parseInt(m[2], 10) > 1) {
        curPage = parseInt(m[1], 10);
        totalPages = parseInt(m[2], 10);
        /* Find buttons adjacent to the fraction label */
        var fracEl = null;
        var spans = scope.querySelectorAll('span, div, p');
        for (var s = 0; s < spans.length; s++) {
          if (spans[s].children.length <= 2 && /^\s*\d+\s*\/\s*\d+\s*$/.test((spans[s].textContent || '').trim())) {
            fracEl = spans[s];
            break;
          }
        }
        if (fracEl && fracEl.parentElement) {
          var pBtns = fracEl.parentElement.querySelectorAll('button');
          if (pBtns.length >= 2) {
            prevBtn = pBtns[0];
            nextBtn = pBtns[pBtns.length - 1];
            return { prevBtn: prevBtn, nextBtn: nextBtn, curPage: curPage, totalPages: totalPages };
          }
        }
        if (btns.length >= 2) {
          for (var b = 0; b < btns.length; b++) {
            var lbl = ((btns[b].getAttribute('aria-label') || '') + ' ' + (btns[b].title || '')).toLowerCase();
            if (/prev|previous/.test(lbl)) prevBtn = btns[b];
            else if (/next/.test(lbl)) nextBtn = btns[b];
          }
          if (prevBtn || nextBtn) return { prevBtn: prevBtn, nextBtn: nextBtn, curPage: curPage, totalPages: totalPages };
        }
      }
      scope = scope.parentElement;
    }
    return null;
  }

  function switchTypingMindToPage(turnIdx, targetPageNum, onDone) {
    var steps = 0;
    function step() {
      if (++steps > 25) {
        if (onDone) onDone(false);
        return;
      }
      var blocks = Core ? Core.getAssistantBlocks() : [];
      var blk = blocks[turnIdx - 1];
      if (!blk) { if (onDone) onDone(false); return; }
      var ctrl = findTurnPagerControls(blk);
      if (!ctrl) { if (onDone) onDone(false); return; }
      if (ctrl.curPage === targetPageNum) {
        if (onDone) onDone(true);
        return;
      }
      var btn = targetPageNum > ctrl.curPage ? ctrl.nextBtn : ctrl.prevBtn;
      if (!btn || btn.disabled) {
        if (onDone) onDone(false);
        return;
      }
      btn.click();
      setTimeout(step, 140);
    }
    step();
  }

  /* --- Guarded Experimental Single-Page Delete (Prompt + Paired Answer in keyval-store) --- */
  function confirmAndDeletePage(turnIdx, pageNum, blockEl) {
    if (!isExperimentalDeleteEnabled()) {
      if (Core) Core.showToast('Enable "Experimental: Single-Page Delete" inside 🧩 Hub → Settings first.', 3200);
      return;
    }

    loadSiblingPagesFromIDB(turnIdx, blockEl, function (res) {
      if (res.error || !res.pages.length) {
        alert('Could not inspect pages in browser storage: ' + (res.error || 'Unknown error'));
        return;
      }
      if (res.pages.length <= 1) {
        alert('Cannot delete the only remaining page (1/1) of this turn.');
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
          'Single-Page Delete is blocked on branches with downstream chapters to prevent accidental story loss. Use "🙈 Hide" instead.'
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
        'An automatic backup snapshot will be saved in your browser first, and the page will reload.\n' +
        '(Cloud Sync note: test on a throwaway chat first to confirm your other devices keep the deletion!)'
      );
      if (!confirmed) return;

      /* Save automatic local undo backup before touching keyval-store */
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
          if (delSet[String(k)] || (m && delSet[String(m.id)])) {
            delete updatedChat.messageMap[k];
          }
        });
      } else if (Array.isArray(updatedChat.messages)) {
        updatedChat.messages = updatedChat.messages.filter(function (m) {
          return !(m && delSet[String(m.id)]);
        });
      }

      /* Point active leaf to a surviving sibling if currentMessageId pointed to the deleted page */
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

  /* --- Stylesheet for 2/3-Column Page Compare Overlay --- */
  var CSS = [
    '#' + MODAL_ID + ' { position: fixed; inset: 0; z-index: 10010; background: rgba(9,9,11,0.86); backdrop-filter: blur(4px); display: flex; align-items: stretch; justify-content: center; padding: 14px; box-sizing: border-box; font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; color: #f4f4f5; }',
    '.tm-pc-shell { width: 100%; max-width: 1720px; background: #141418; border: 1px solid rgba(255,255,255,0.18); border-radius: 12px; display: flex; flex-direction: column; overflow: hidden; box-shadow: 0 24px 60px rgba(0,0,0,0.85); }',
    '.tm-pc-topbar { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; padding: 9px 12px; background: #18181b; border-bottom: 1px solid rgba(255,255,255,0.12); }',
    '.tm-pc-group { display: inline-flex; align-items: center; gap: 6px; flex-wrap: wrap; }',
    '.tm-pc-btn { padding: 4px 9px; border-radius: 6px; border: 1px solid rgba(255,255,255,0.16); background: #27272a; color: #e4e4e7; font-size: 11.5px; font-weight: 600; cursor: pointer; display: inline-flex; align-items: center; gap: 4px; white-space: nowrap; }',
    '.tm-pc-btn:hover { background: #3f3f46; color: #fff; }',
    '.tm-pc-btn.active { background: rgba(56,189,248,0.22); border-color: rgba(56,189,248,0.6); color: #7dd3fc; }',
    '.tm-pc-btn.emerald { background: rgba(16,185,129,0.16); border-color: rgba(52,211,153,0.5); color: #6ee7b7; }',
    '.tm-pc-btn.amber { background: rgba(245,158,11,0.14); border-color: rgba(251,191,36,0.45); color: #fcd34d; }',
    '.tm-pc-btn.danger { background: rgba(239,68,68,0.14); border-color: rgba(248,113,113,0.45); color: #fca5a5; }',
    '.tm-pc-grid { flex: 1 1 auto; display: grid; gap: 10px; padding: 10px; overflow: hidden; min-height: 0; }',
    '.tm-pc-grid.cols-2 { grid-template-columns: repeat(2, minmax(0, 1fr)); }',
    '.tm-pc-grid.cols-3 { grid-template-columns: repeat(3, minmax(0, 1fr)); }',
    '@media (max-width: 720px) { .tm-pc-grid.cols-2, .tm-pc-grid.cols-3 { grid-template-columns: 1fr; overflow-y: auto; } }',
    '.tm-pc-col { display: flex; flex-direction: column; min-height: 0; background: #18181b; border: 1px solid rgba(255,255,255,0.14); border-radius: 10px; overflow: hidden; }',
    '.tm-pc-col.is-baseline { border-color: rgba(56,189,248,0.55); }',
    '.tm-pc-col.is-hidden-pg { opacity: 0.62; border-style: dashed; }',
    '.tm-pc-col-head { display: flex; flex-direction: column; gap: 6px; padding: 8px 10px; background: rgba(255,255,255,0.03); border-bottom: 1px solid rgba(255,255,255,0.1); flex-shrink: 0; }',
    '.tm-pc-col-row { display: flex; align-items: center; justify-content: space-between; gap: 5px; flex-wrap: wrap; }',
    '.tm-pc-select { background: #111113; color: #f4f4f5; border: 1px solid rgba(255,255,255,0.2); border-radius: 5px; padding: 2px 6px; font-size: 11.5px; font-weight: 600; max-width: 170px; }',
    '.tm-pc-badge { display: inline-flex; align-items: center; gap: 3px; padding: 1px 6px; border-radius: 4px; font-size: 10.5px; font-weight: 600; background: rgba(255,255,255,0.07); color: #d4d4d8; border: 1px solid rgba(255,255,255,0.12); }',
    '.tm-pc-badge.model { background: rgba(129,140,248,0.15); border-color: rgba(129,140,248,0.4); color: #c7d2fe; }',
    '.tm-pc-badge.leaf { background: rgba(52,211,153,0.14); border-color: rgba(52,211,153,0.35); color: #6ee7b7; }',
    '.tm-pc-badge.branch { background: rgba(245,158,11,0.14); border-color: rgba(251,191,36,0.4); color: #fcd34d; }',
    '.tm-pc-badge.offence { background: rgba(239,68,68,0.14); border-color: rgba(248,113,113,0.4); color: #fca5a5; }',
    '.tm-pc-prompt-box { padding: 6px 10px; background: rgba(52,211,153,0.06); border-bottom: 1px solid rgba(52,211,153,0.18); font-size: 11.5px; color: #a7f3d0; max-height: 90px; overflow-y: auto; white-space: pre-wrap; flex-shrink: 0; }',
    '.tm-pc-col-body { flex: 1 1 auto; overflow-y: auto; padding: 14px 16px; color: #e4e4e7; white-space: pre-wrap; word-break: break-word; user-select: text; }',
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

  /* --- Render Rich Text with Optional Diff or Style Offence Highlights --- */
  function renderColumnBody(bodyEl, page, mode, diffSegments, styleScan) {
    bodyEl.innerHTML = '';
    var typo = getTypographySettings();
    if (typo.enabled) {
      bodyEl.style.fontFamily = typo.fontFamily || 'inherit';
      bodyEl.style.fontSize = (typo.fontSize || 15) + 'px';
      bodyEl.style.lineHeight = String(typo.lineHeight || 1.65);
      bodyEl.style.letterSpacing = (typo.letterSpacing || 0) + 'em';
    }

    var text = page.assistantText || '(Empty response)';
    if (mode === 'diff' && Array.isArray(diffSegments)) {
      var frag = document.createDocumentFragment();
      diffSegments.forEach(function (seg) {
        if (!seg.changed) {
          frag.appendChild(document.createTextNode(seg.text));
        } else {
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
      var frag2 = document.createDocumentFragment();
      var cursor = 0;
      styleScan.spans.forEach(function (sp) {
        if (sp.start > cursor) {
          frag2.appendChild(document.createTextNode(text.slice(cursor, sp.start)));
        }
        var mk = document.createElement('span');
        mk.className = 'tm-pc-sl-mark';
        mk.title = 'Style Offence: ' + sp.label;
        mk.textContent = text.slice(sp.start, sp.end);
        frag2.appendChild(mk);
        cursor = sp.end;
      });
      if (cursor < text.length) {
        frag2.appendChild(document.createTextNode(text.slice(cursor)));
      }
      bodyEl.appendChild(frag2);
      return;
    }

    bodyEl.textContent = text;
  }

  /* --- Open 2- or 3-Column Page Compare Modal --- */
  function openCompareModal(turnIdx, blockEl) {
    ensureStyle();
    var old = document.getElementById(MODAL_ID);
    if (old) old.remove();

    var modal = document.createElement('div');
    modal.id = MODAL_ID;
    modal.addEventListener('click', function (e) { if (e.target === modal) modal.remove(); });

    var shell = document.createElement('div');
    shell.className = 'tm-pc-shell';
    shell.innerHTML = '<div class="tm-pc-topbar"><strong>⫴ Loading sibling pages for Turn #' + turnIdx + '...</strong></div>';
    modal.appendChild(shell);
    document.body.appendChild(modal);

    loadSiblingPagesFromIDB(turnIdx, blockEl, function (res) {
      if (res.error || !res.pages.length) {
        shell.innerHTML =
          '<div class="tm-pc-topbar"><strong>⫴ Page Compare — Turn #' + turnIdx + '</strong>' +
          '<button type="button" class="tm-pc-btn" id="tm-pc-err-close">✕ Close</button></div>' +
          '<div style="padding:20px;color:#fca5a5;">' + (res.error || 'No pages found for this turn.') + '</div>';
        var cb = document.getElementById('tm-pc-err-close');
        if (cb) cb.onclick = function () { modal.remove(); };
        return;
      }

      var allPages = res.pages;
      var showHidden = false;
      var numCols = (window.innerWidth >= 1120 && allPages.length >= 3) ? 3 : 2;
      var highlightMode = 'normal'; // 'normal' | 'diff' | 'linter'
      var baselineColIdx = 0;
      var pinCol1 = false;
      var syncScroll = true;
      var showPrompts = false;
      var isSyncingScroll = false;

      /* Pre-compute Style Linter offence counts once per page */
      var styleScansByPage = {};
      allPages.forEach(function (p) {
        styleScansByPage[p.pageNumber] = scanTextWithStyleEngine(p.assistantText);
      });

      function getVisiblePages() {
        var list = allPages.filter(function (p) {
          return showHidden || !isPageHidden(turnIdx, p.pageNumber);
        });
        return list.length ? list : allPages;
      }

      /* Initial column page assignments (indexes into visible pages) */
      var visibleInit = getVisiblePages();
      var colPageNums = [];
      for (var c = 0; c < numCols; c++) {
        var pick = visibleInit[Math.min(c, visibleInit.length - 1)];
        colPageNums.push(pick.pageNumber);
      }

      function normalizeColCount() {
        var vis = getVisiblePages();
        while (colPageNums.length < numCols) {
          var unused = vis.find(function (p) { return colPageNums.indexOf(p.pageNumber) === -1; }) || vis[vis.length - 1];
          colPageNums.push(unused.pageNumber);
        }
        if (colPageNums.length > numCols) colPageNums.length = numCols;
        if (baselineColIdx >= numCols) baselineColIdx = 0;
      }

      function stepSingleCol(colIdx, dir) {
        var vis = getVisiblePages();
        var curPos = vis.findIndex(function (p) { return p.pageNumber === colPageNums[colIdx]; });
        if (curPos === -1) curPos = 0;
        var nextPos = (curPos + dir + vis.length) % vis.length;
        colPageNums[colIdx] = vis[nextPos].pageNumber;
        renderModal();
      }

      function shiftAllCols(dir) {
        var vis = getVisiblePages();
        if (vis.length <= 1) return;
        for (var i = 0; i < colPageNums.length; i++) {
          if (i === 0 && pinCol1) continue;
          var pos = vis.findIndex(function (p) { return p.pageNumber === colPageNums[i]; });
          if (pos === -1) pos = i % vis.length;
          colPageNums[i] = vis[(pos + dir + vis.length) % vis.length].pageNumber;
        }
        renderModal();
      }

      function renderModal() {
        normalizeColCount();
        shell.innerHTML = '';

        var vis = getVisiblePages();
        var hiddenCount = allPages.filter(function (p) { return isPageHidden(turnIdx, p.pageNumber); }).length;

        /* Top Bar */
        var topbar = document.createElement('div');
        topbar.className = 'tm-pc-topbar';

        var leftGrp = document.createElement('div');
        leftGrp.className = 'tm-pc-group';
        var titleEl = document.createElement('strong');
        titleEl.style.fontSize = '13px';
        titleEl.textContent = '⫴ Page Compare — Turn #' + turnIdx + ' (' + allPages.length + ' pages)';
        leftGrp.appendChild(titleEl);

        /* 2-Col / 3-Col Toggle */
        var btn2Col = document.createElement('button');
        btn2Col.type = 'button';
        btn2Col.className = 'tm-pc-btn' + (numCols === 2 ? ' active' : '');
        btn2Col.textContent = '2 Cols';
        btn2Col.onclick = function () { numCols = 2; renderModal(); };
        leftGrp.appendChild(btn2Col);

        var btn3Col = document.createElement('button');
        btn3Col.type = 'button';
        btn3Col.className = 'tm-pc-btn' + (numCols === 3 ? ' active' : '');
        btn3Col.textContent = '3 Cols';
        btn3Col.onclick = function () { numCols = 3; renderModal(); };
        leftGrp.appendChild(btn3Col);

        /* Side-to-side shift arrows for 4+ pages (or any time > numCols) */
        if (vis.length > numCols) {
          var prevAll = document.createElement('button');
          prevAll.type = 'button';
          prevAll.className = 'tm-pc-btn';
          prevAll.title = 'Shift visible pages left';
          prevAll.textContent = '◀ Prev Set';
          prevAll.onclick = function () { shiftAllCols(-1); };

          var nextAll = document.createElement('button');
          nextAll.type = 'button';
          nextAll.className = 'tm-pc-btn';
          nextAll.title = 'Shift visible pages right';
          nextAll.textContent = 'Next Set ▶';
          nextAll.onclick = function () { shiftAllCols(1); };

          var pinBtn = document.createElement('button');
          pinBtn.type = 'button';
          pinBtn.className = 'tm-pc-btn' + (pinCol1 ? ' active' : '');
          pinBtn.title = 'Keep Column 1 pinned while shifting other columns';
          pinBtn.textContent = pinCol1 ? '📌 Col 1 Pinned' : '📌 Pin Col 1';
          pinBtn.onclick = function () { pinCol1 = !pinCol1; renderModal(); };

          leftGrp.appendChild(prevAll);
          leftGrp.appendChild(nextAll);
          leftGrp.appendChild(pinBtn);
        }

        var rightGrp = document.createElement('div');
        rightGrp.className = 'tm-pc-group';

        var diffBtn = document.createElement('button');
        diffBtn.type = 'button';
        diffBtn.className = 'tm-pc-btn' + (highlightMode === 'diff' ? ' active' : '');
        diffBtn.title = 'Highlight word/sentence differences compared against the Baseline column';
        diffBtn.textContent = '🔍 Highlight Diffs';
        diffBtn.onclick = function () { highlightMode = (highlightMode === 'diff' ? 'normal' : 'diff'); renderModal(); };

        var lintBtn = document.createElement('button');
        lintBtn.type = 'button';
        lintBtn.className = 'tm-pc-btn' + (highlightMode === 'linter' ? ' active' : '');
        lintBtn.title = 'Highlight Style Linter offences inside every column';
        lintBtn.textContent = '🧹 Style Offences';
        lintBtn.onclick = function () { highlightMode = (highlightMode === 'linter' ? 'normal' : 'linter'); renderModal(); };

        var syncBtn = document.createElement('button');
        syncBtn.type = 'button';
        syncBtn.className = 'tm-pc-btn' + (syncScroll ? ' active' : '');
        syncBtn.textContent = syncScroll ? '🔗 Sync Scroll: ON' : '🔗 Sync Scroll: OFF';
        syncBtn.onclick = function () { syncScroll = !syncScroll; renderModal(); };

        var promptBtn = document.createElement('button');
        promptBtn.type = 'button';
        promptBtn.className = 'tm-pc-btn' + (showPrompts ? ' active' : '');
        promptBtn.textContent = showPrompts ? '💬 Prompts: ON' : '💬 Prompts';
        promptBtn.onclick = function () { showPrompts = !showPrompts; renderModal(); };

        rightGrp.appendChild(diffBtn);
        rightGrp.appendChild(lintBtn);
        rightGrp.appendChild(syncBtn);
        rightGrp.appendChild(promptBtn);

        if (hiddenCount > 0) {
          var hidBtn = document.createElement('button');
          hidBtn.type = 'button';
          hidBtn.className = 'tm-pc-btn' + (showHidden ? ' amber' : '');
          hidBtn.textContent = (showHidden ? '👁️ Showing Hidden (' : '🙈 Hidden (') + hiddenCount + ')';
          hidBtn.onclick = function () { showHidden = !showHidden; renderModal(); };
          rightGrp.appendChild(hidBtn);
        }

        var closeBtn = document.createElement('button');
        closeBtn.type = 'button';
        closeBtn.className = 'tm-pc-btn';
        closeBtn.textContent = '✕ Close';
        closeBtn.onclick = function () { modal.remove(); };
        rightGrp.appendChild(closeBtn);

        topbar.appendChild(leftGrp);
        topbar.appendChild(rightGrp);
        shell.appendChild(topbar);

        /* Columns Grid */
        var grid = document.createElement('div');
        grid.className = 'tm-pc-grid cols-' + numCols;

        var basePageObj = allPages.find(function (p) { return p.pageNumber === colPageNums[baselineColIdx]; }) || allPages[0];
        var colBodyNodes = [];

        colPageNums.forEach(function (pgNum, colIdx) {
          var pageObj = allPages.find(function (p) { return p.pageNumber === pgNum; }) || vis[0];
          var isBase = (colIdx === baselineColIdx);
          var hiddenNow = isPageHidden(turnIdx, pageObj.pageNumber);
          var scanInfo = styleScansByPage[pageObj.pageNumber] || { count: 0, spans: [] };

          var col = document.createElement('div');
          col.className = 'tm-pc-col' + (isBase && highlightMode === 'diff' ? ' is-baseline' : '') + (hiddenNow ? ' is-hidden-pg' : '');

          /* Column Header */
          var head = document.createElement('div');
          head.className = 'tm-pc-col-head';

          var row1 = document.createElement('div');
          row1.className = 'tm-pc-col-row';

          /* Per-Column ◀ [Page Dropdown] ▶ */
          var navWrap = document.createElement('div');
          navWrap.className = 'tm-pc-group';
          var pPrev = document.createElement('button');
          pPrev.type = 'button';
          pPrev.className = 'tm-pc-btn';
          pPrev.textContent = '◀';
          pPrev.title = 'Previous page in this column';
          pPrev.onclick = function () { stepSingleCol(colIdx, -1); };

          var sel = document.createElement('select');
          sel.className = 'tm-pc-select';
          vis.forEach(function (p) {
            var opt = document.createElement('option');
            opt.value = String(p.pageNumber);
            var hMark = isPageHidden(turnIdx, p.pageNumber) ? ' [Hidden]' : '';
            var actMark = p.isActive ? ' ★' : '';
            opt.textContent = 'Page ' + p.pageNumber + '/' + allPages.length + actMark + hMark;
            if (p.pageNumber === pageObj.pageNumber) opt.selected = true;
            sel.appendChild(opt);
          });
          sel.onchange = function () {
            colPageNums[colIdx] = parseInt(sel.value, 10);
            renderModal();
          };

          var pNext = document.createElement('button');
          pNext.type = 'button';
          pNext.className = 'tm-pc-btn';
          pNext.textContent = '▶';
          pNext.title = 'Next page in this column';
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
            baseBtn.textContent = isBase ? '★ Baseline' : 'Set Baseline';
            baseBtn.onclick = function () { baselineColIdx = colIdx; renderModal(); };
            actWrap.appendChild(baseBtn);
          }

          var switchBtn = document.createElement('button');
          switchBtn.type = 'button';
          switchBtn.className = 'tm-pc-btn emerald';
          switchBtn.textContent = pageObj.isActive ? '✓ Active' : '✓ Switch Here';
          switchBtn.onclick = function () {
            switchTypingMindToPage(turnIdx, pageObj.pageNumber, function () {
              modal.remove();
            });
          };
          actWrap.appendChild(switchBtn);

          var hideBtn = document.createElement('button');
          hideBtn.type = 'button';
          hideBtn.className = 'tm-pc-btn' + (hiddenNow ? ' amber' : '');
          hideBtn.title = hiddenNow ? 'Unhide this page' : 'Hide this failed/spam page from Compare & Word Export (Cloud-Sync safe)';
          hideBtn.textContent = hiddenNow ? '👁️ Unhide' : '🙈 Hide';
          hideBtn.onclick = function () {
            setPageHidden(turnIdx, pageObj.pageNumber, !hiddenNow);
            renderModal();
          };
          actWrap.appendChild(hideBtn);

          if (isExperimentalDeleteEnabled() && allPages.length > 1) {
            var delBtn = document.createElement('button');
            delBtn.type = 'button';
            delBtn.className = 'tm-pc-btn danger';
            delBtn.title = 'Experimental: Delete this single page (prompt + paired answer)';
            delBtn.textContent = '🗑️';
            delBtn.onclick = function () {
              confirmAndDeletePage(turnIdx, pageObj.pageNumber, blockEl);
            };
            actWrap.appendChild(delBtn);
          }

          row1.appendChild(navWrap);
          row1.appendChild(actWrap);

          /* Row 2: Badges (Model, Word Count, Style Offences, Branch Status) */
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

          if (showPrompts && pageObj.promptText) {
            var pBox = document.createElement('div');
            pBox.className = 'tm-pc-prompt-box';
            pBox.textContent = 'Prompt: ' + pageObj.promptText;
            col.appendChild(pBox);
          }

          /* Column Body (Selectable — triggers Style Linter highlight popup!) */
          var bodyEl = document.createElement('div');
          bodyEl.className = 'tm-pc-col-body';
          var diffSegs = null;
          if (highlightMode === 'diff') {
            if (isBase) {
              /* Compare baseline against first other column to show removed text */
              var otherColIdx = colIdx === 0 ? 1 : 0;
              var otherPg = allPages.find(function (p) { return p.pageNumber === colPageNums[otherColIdx]; }) || pageObj;
              var d0 = computeWordDiff(pageObj.assistantText, otherPg.assistantText);
              diffSegs = d0.baseSegments.map(function (s) { return { text: s.text, changed: s.changed, isBase: true }; });
            } else {
              var d1 = computeWordDiff(basePageObj.assistantText, pageObj.assistantText);
              diffSegs = d1.compareSegments.map(function (s) { return { text: s.text, changed: s.changed, isBase: false }; });
            }
          }
          renderColumnBody(bodyEl, pageObj, highlightMode, diffSegs, scanInfo);

          bodyEl.addEventListener('scroll', function () {
            if (!syncScroll || isSyncingScroll) return;
            var maxScroll = bodyEl.scrollHeight - bodyEl.clientHeight;
            if (maxScroll <= 0) return;
            var ratio = bodyEl.scrollTop / maxScroll;
            isSyncingScroll = true;
            colBodyNodes.forEach(function (other) {
              if (other === bodyEl) return;
              var oMax = other.scrollHeight - other.clientHeight;
              if (oMax > 0) other.scrollTop = Math.round(ratio * oMax);
            });
            setTimeout(function () { isSyncingScroll = false; }, 20);
          });

          colBodyNodes.push(bodyEl);
          col.appendChild(bodyEl);
          grid.appendChild(col);
        });

        shell.appendChild(grid);
      }

      /* Close on Escape */
      var escHandler = function (e) {
        if (e.key === 'Escape' && document.body.contains(modal)) {
          modal.remove();
          document.removeEventListener('keydown', escHandler);
        }
      };
      document.addEventListener('keydown', escHandler);

      renderModal();
    });
  }

  window.TMPageCompare = {
    open: openCompareModal,
    confirmAndDeletePage: confirmAndDeletePage,
    isPageHidden: isPageHidden,
    setPageHidden: setPageHidden
  };
})();
