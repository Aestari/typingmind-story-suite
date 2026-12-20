(function () {
  'use strict';
  if (window.__TM_AGENT_AUDITOR_LOADED__) return;
  window.__TM_AGENT_AUDITOR_LOADED__ = true;

  var MODAL_ID = 'tm-agent-auditor-overlay';
  var STYLE_ID = 'tm-agent-auditor-style';
  var LAB_URL_KEY = 'tm_story_lab_url_v1';
  var DEFAULT_LAB_URL = 'http://127.0.0.1:8765';

  function markUI(el) {
    if (window.TMStoryHub && typeof window.TMStoryHub.markUI === 'function') {
      window.TMStoryHub.markUI(el);
    } else if (el && el.setAttribute) {
      el.setAttribute('data-tm-story-ui', '1');
    }
    return el;
  }

  function toast(msg, ms) {
    if (window.TMStoryHub && typeof window.TMStoryHub.showToast === 'function') {
      window.TMStoryHub.showToast(msg, ms || 3200);
    } else {
      try { console.log('[TMAgentAuditor]', msg); } catch (e) {}
    }
  }

  function ensureStyles() {
    if (document.getElementById(STYLE_ID)) return;
    var st = document.createElement('style');
    st.id = STYLE_ID;
    st.textContent = [
      '#' + MODAL_ID + ' { position:fixed; inset:0; z-index:99990; background:rgba(2,6,23,0.78); backdrop-filter:blur(4px); display:flex; align-items:center; justify-content:center; padding:16px; font-family:Inter,system-ui,-apple-system,sans-serif; color:#e2e8f0; }',
      '#' + MODAL_ID + ' * { box-sizing:border-box; }',
      '.tmaa-card { width:min(1080px, 96vw); max-height:90vh; background:#0f172a; border:1px solid rgba(148,163,184,0.28); border-radius:14px; display:flex; flex-direction:column; overflow:hidden; box-shadow:0 24px 70px rgba(0,0,0,0.65); }',
      '.tmaa-head { display:flex; align-items:center; justify-content:space-between; gap:12px; padding:14px 18px; border-bottom:1px solid rgba(148,163,184,0.18); background:#111c33; }',
      '.tmaa-title { font-size:16px; font-weight:700; color:#f8fafc; margin:0; }',
      '.tmaa-sub { font-size:12px; color:#94a3b8; margin-top:2px; }',
      '.tmaa-actions { display:flex; flex-wrap:wrap; align-items:center; gap:8px; padding:12px 18px; border-bottom:1px solid rgba(148,163,184,0.15); background:#0b1324; }',
      '.tmaa-btn { appearance:none; border:1px solid rgba(148,163,184,0.3); background:#1e293b; color:#e2e8f0; border-radius:8px; padding:7px 12px; font-size:12px; font-weight:600; cursor:pointer; transition:all 0.14s ease; }',
      '.tmaa-btn:hover { background:#334155; border-color:rgba(148,163,184,0.55); }',
      '.tmaa-btn:disabled { opacity:0.55; cursor:not-allowed; }',
      '.tmaa-btn-primary { background:#2563eb; border-color:#3b82f6; color:#fff; }',
      '.tmaa-btn-primary:hover { background:#1d4ed8; }',
      '.tmaa-btn-emerald { background:#059669; border-color:#10b981; color:#fff; }',
      '.tmaa-btn-emerald:hover { background:#047857; }',
      '.tmaa-kpis { display:grid; grid-template-columns:repeat(auto-fit, minmax(120px, 1fr)); gap:8px; padding:12px 18px 8px; }',
      '.tmaa-kpi { background:#162036; border:1px solid rgba(148,163,184,0.16); border-radius:10px; padding:9px 11px; }',
      '.tmaa-kpi-val { font-size:19px; font-weight:700; color:#f8fafc; line-height:1.1; }',
      '.tmaa-kpi-lbl { font-size:11px; color:#94a3b8; margin-top:3px; }',
      '.tmaa-filters { display:flex; flex-wrap:wrap; align-items:center; gap:8px; padding:8px 18px 12px; }',
      '.tmaa-pill { border:1px solid rgba(148,163,184,0.25); background:#162036; color:#cbd5e1; border-radius:999px; padding:5px 11px; font-size:11.5px; font-weight:600; cursor:pointer; }',
      '.tmaa-pill.active { background:#2563eb; border-color:#60a5fa; color:#fff; }',
      '.tmaa-input { background:#09101f; border:1px solid rgba(148,163,184,0.28); color:#f1f5f9; border-radius:8px; padding:6px 10px; font-size:12px; outline:none; }',
      '.tmaa-input:focus { border-color:#60a5fa; }',
      '.tmaa-body { overflow:auto; padding:0 18px 18px; flex:1; }',
      '.tmaa-table { width:100%; border-collapse:collapse; font-size:12.5px; }',
      '.tmaa-table th { text-align:left; font-size:11px; text-transform:uppercase; letter-spacing:0.04em; color:#94a3b8; padding:8px 10px; border-bottom:1px solid rgba(148,163,184,0.2); position:sticky; top:0; background:#0f172a; z-index:2; }',
      '.tmaa-table td { padding:10px; border-bottom:1px solid rgba(148,163,184,0.1); vertical-align:top; }',
      '.tmaa-row { cursor:pointer; transition:background 0.12s; }',
      '.tmaa-row:hover { background:rgba(51,65,85,0.35); }',
      '.tmaa-badge { display:inline-block; font-size:10.5px; font-weight:700; padding:2px 7px; border-radius:999px; margin-right:4px; margin-top:3px; }',
      '.tmaa-b-active { background:rgba(16,185,129,0.18); color:#6ee7b7; border:1px solid rgba(16,185,129,0.38); }',
      '.tmaa-b-folder { background:rgba(56,189,248,0.18); color:#7dd3fc; border:1px solid rgba(56,189,248,0.38); }',
      '.tmaa-b-dormant { background:rgba(245,158,11,0.18); color:#fcd34d; border:1px solid rgba(245,158,11,0.38); }',
      '.tmaa-b-unused { background:rgba(239,68,68,0.18); color:#fca5a5; border:1px solid rgba(239,68,68,0.38); }',
      '.tmaa-b-dup { background:rgba(168,85,247,0.2); color:#d8b4fe; border:1px solid rgba(168,85,247,0.4); }',
      '.tmaa-b-lock { background:rgba(99,102,241,0.2); color:#c7d2fe; border:1px solid rgba(99,102,241,0.4); }',
      '.tmaa-detail { background:#0b1222; padding:12px 14px; border-radius:10px; border:1px solid rgba(148,163,184,0.16); margin-top:4px; font-size:12px; color:#cbd5e1; }',
      '.tmaa-pre { background:#060a14; border:1px solid rgba(148,163,184,0.14); border-radius:8px; padding:8px 10px; font-family:ui-monospace,Consolas,monospace; font-size:11.5px; white-space:pre-wrap; max-height:170px; overflow:auto; color:#e2e8f0; margin-top:6px; }'
    ].join('\n');
    document.head.appendChild(st);
  }

  function toTs(val) {
    if (!val) return 0;
    if (typeof val === 'number') return val > 1e12 ? val : (val > 1e9 ? val * 1000 : 0);
    if (typeof val === 'string') {
      var n = Number(val);
      if (!isNaN(n) && n > 1e9) return n > 1e12 ? n : n * 1000;
      var parsed = Date.parse(val);
      return isNaN(parsed) ? 0 : parsed;
    }
    return 0;
  }

  function formatAgo(ts) {
    if (!ts) return 'Never';
    var diff = Math.max(0, Date.now() - ts);
    var mins = Math.floor(diff / 60000);
    if (mins < 2) return 'Just now';
    if (mins < 60) return mins + 'm ago';
    var hrs = Math.floor(mins / 60);
    if (hrs < 48) return hrs + 'h ago';
    var days = Math.floor(hrs / 24);
    if (days < 60) return days + 'd ago';
    var mos = Math.floor(days / 30);
    if (mos < 24) return mos + ' mo ago';
    return Math.floor(days / 365) + ' yr ago';
  }

  function normStr(s) {
    return String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
  }

  function simpleHash(str) {
    var s = normStr(str);
    if (!s) return '';
    var h = 2166136261;
    for (var i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0).toString(16) + ':' + s.length;
  }

  function extractInstruction(ag) {
    if (!ag || typeof ag !== 'object') return '';
    return String(
      ag.instruction || ag.systemInstruction || ag.systemPrompt || ag.prompt || ag.instructions || ''
    ).trim();
  }

  function extractLockedModel(ag) {
    if (!ag || typeof ag !== 'object') return '';
    var locked = !!(ag.enforceModel || ag.overrideModel || ag.lockModel || ag.useAssignedModel || ag.assignedModel);
    var m = ag.assignedModel || ag.model || ag.defaultModel || ag.modelID || ag.modelId || '';
    if (typeof m === 'object' && m) m = m.id || m.name || m.title || '';
    m = String(m || '').trim();
    if (!m) return '';
    return locked ? m : (ag.assignedModel ? m : '');
  }

  function extractTrainingFiles(ag) {
    if (!ag || typeof ag !== 'object') return [];
    var lists = [ag.trainingFiles, ag.files, ag.documents, ag.knowledgeFiles, ag.attachedFiles, ag.contextFiles];
    var out = [];
    lists.forEach(function (arr) {
      if (!Array.isArray(arr)) return;
      arr.forEach(function (f) {
        if (!f) return;
        if (typeof f === 'string') out.push(f);
        else if (typeof f === 'object') out.push(f.name || f.title || f.fileName || f.id || 'Unnamed file');
      });
    });
    return out;
  }

  function looksLikeAgent(obj) {
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return false;
    var hasName = !!(obj.title || obj.name);
    var hasPrompt = typeof obj.instruction === 'string' || typeof obj.systemInstruction === 'string' || typeof obj.prompt === 'string';
    var hasAgentHint = hasPrompt || 'assignedModel' in obj || 'avatarURL' in obj || 'trainingFiles' in obj || 'greetingMessage' in obj || 'isPinned' in obj;
    return hasName && hasAgentHint && !obj.messages && !obj.chatID;
  }

  function scanTypingMindStorage(callback) {
    var agentsById = {};
    var agentsByName = {};
    var foldersById = {};
    var chats = [];

    function registerAgent(obj, sourceKey) {
      if (!looksLikeAgent(obj) || obj.deletedAt) return;
      var id = String(obj.id || obj.characterID || obj.characterId || obj.agentID || ('name:' + normStr(obj.title || obj.name)));
      var title = String(obj.title || obj.name || 'Untitled Agent').trim();
      var prev = agentsById[id];
      var merged = prev ? Object.assign({}, prev.raw, obj) : Object.assign({}, obj);
      var rec = {
        id: id,
        title: title,
        description: String(obj.description || obj.subtitle || (prev && prev.description) || '').trim(),
        instruction: extractInstruction(merged),
        lockedModel: extractLockedModel(merged),
        trainingFiles: extractTrainingFiles(merged),
        pinned: !!(merged.isPinned || merged.pinned),
        createdAt: toTs(merged.createdAt || merged.created_at),
        updatedAt: toTs(merged.updatedAt || merged.updated_at),
        sourceKey: sourceKey || (prev && prev.sourceKey) || '',
        raw: merged
      };
      agentsById[id] = rec;
      agentsByName[normStr(title)] = id;
    }

    function walkAgents(val, sourceKey, depth) {
      if (!val || (depth || 0) > 4) return;
      if (Array.isArray(val)) {
        val.forEach(function (it) { walkAgents(it, sourceKey, (depth || 0) + 1); });
      } else if (typeof val === 'object') {
        if (looksLikeAgent(val)) {
          registerAgent(val, sourceKey);
        } else {
          Object.keys(val).forEach(function (k) {
            walkAgents(val[k], sourceKey, (depth || 0) + 1);
          });
        }
      }
    }

    function registerFolder(f) {
      if (!f || typeof f !== 'object' || Array.isArray(f) || f.deletedAt) return;
      var id = f.id || f.folderID || f.folderId;
      if (!id) return;
      var sid = String(id);
      var title = String(f.title || f.name || f.label || '').trim();
      var charObj = (f.character && typeof f.character === 'object') ? f.character : null;
      var assignedAgentId = String(
        f.characterID || f.characterId || f.agentID || f.agentId ||
        f.defaultCharacterID || f.defaultCharacterId || f.assignedCharacterID ||
        (charObj && (charObj.id || charObj.characterID)) || ''
      ).trim();
      var assignedAgentName = String(
        f.characterTitle || f.characterName || f.agentName ||
        (charObj && (charObj.title || charObj.name)) || ''
      ).trim();
      if (!foldersById[sid]) {
        foldersById[sid] = { id: sid, title: title || ('Folder ' + sid.slice(0, 8)), assignedAgentId: '', assignedAgentName: '' };
      }
      if (title) foldersById[sid].title = title;
      if (assignedAgentId) foldersById[sid].assignedAgentId = assignedAgentId;
      if (assignedAgentName) foldersById[sid].assignedAgentName = assignedAgentName;
    }

    /* 1. Scan localStorage first (skipping our own tm_ extension keys) */
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var lk = localStorage.key(i) || '';
        if (!lk || lk.indexOf('tm_') === 0) continue;
        if (/character|agent|persona/i.test(lk)) {
          try { walkAgents(JSON.parse(localStorage.getItem(lk) || 'null'), 'ls:' + lk, 0); } catch (e) {}
        } else if (/folder/i.test(lk)) {
          try {
            var fp = JSON.parse(localStorage.getItem(lk) || 'null');
            if (Array.isArray(fp)) fp.forEach(registerFolder);
            else if (fp && typeof fp === 'object') {
              registerFolder(fp);
              Object.keys(fp).forEach(function (pk) { registerFolder(fp[pk]); });
            }
          } catch (e) {}
        }
      }
    } catch (e) {}

    function finalize() {
      var statsById = {};
      Object.keys(agentsById).forEach(function (id) {
        statsById[id] = {
          agent: agentsById[id],
          assignedFolders: [],
          chatFolderNames: {},
          chatCount: 0,
          lastUsedTs: 0,
          recentChats: []
        };
      });

      function resolveAgentId(cid, cname) {
        if (cid && statsById[cid]) return cid;
        var nk = normStr(cname);
        if (nk && agentsByName[nk] && statsById[agentsByName[nk]]) return agentsByName[nk];
        return '';
      }

      /* Link folders that have an assigned default agent */
      Object.keys(foldersById).forEach(function (fid) {
        var f = foldersById[fid];
        var aid = resolveAgentId(f.assignedAgentId, f.assignedAgentName);
        if (aid && statsById[aid]) {
          statsById[aid].assignedFolders.push(f.title);
        }
      });

      /* Link all chats to agents + track last-used timestamps & folders */
      var orphanChatAgents = {};
      chats.forEach(function (ch) {
        var aid = resolveAgentId(ch.agentId, ch.agentName);
        if (!aid) {
          if (ch.agentName) {
            var ok = ch.agentName;
            if (!orphanChatAgents[ok]) orphanChatAgents[ok] = { name: ok, count: 0, lastTs: 0 };
            orphanChatAgents[ok].count += 1;
            if (ch.lastTs > orphanChatAgents[ok].lastTs) orphanChatAgents[ok].lastTs = ch.lastTs;
          }
          return;
        }
        var st = statsById[aid];
        st.chatCount += 1;
        if (ch.lastTs > st.lastUsedTs) st.lastUsedTs = ch.lastTs;
        if (ch.folderId && foldersById[ch.folderId]) {
          st.chatFolderNames[foldersById[ch.folderId].title] = true;
        }
        st.recentChats.push({ id: ch.id, title: ch.title, ts: ch.lastTs, folder: (ch.folderId && foldersById[ch.folderId]) ? foldersById[ch.folderId].title : '' });
      });

      /* Detect duplicate prompts across agents */
      var hashCounts = {};
      Object.keys(statsById).forEach(function (id) {
        var h = simpleHash(statsById[id].agent.instruction);
        if (h) hashCounts[h] = (hashCounts[h] || 0) + 1;
      });

      var now = Date.now();
      var DAY = 86400000;
      var rows = Object.keys(statsById).map(function (id) {
        var st = statsById[id];
        st.recentChats.sort(function (a, b) { return b.ts - a.ts; });
        var words = st.agent.instruction ? st.agent.instruction.split(/\s+/).length : 0;
        var hash = simpleHash(st.agent.instruction);
        var isDup = !!(hash && hashCounts[hash] > 1);
        var daysAgo = st.lastUsedTs ? Math.floor((now - st.lastUsedTs) / DAY) : 9999;

        var status = 'unused';
        if (st.assignedFolders.length > 0 && st.chatCount === 0) status = 'folder';
        else if (st.chatCount > 0 && daysAgo <= 30) status = 'active';
        else if (st.chatCount > 0 && daysAgo <= 60) status = 'recent';
        else if (st.chatCount > 0) status = 'dormant';
        if (st.assignedFolders.length > 0 && status === 'dormant') status = 'folder';

        return {
          id: id,
          title: st.agent.title,
          description: st.agent.description,
          instruction: st.agent.instruction,
          promptWords: words,
          promptTokensEst: Math.round(words * 1.35),
          lockedModel: st.agent.lockedModel,
          trainingFiles: st.agent.trainingFiles,
          pinned: st.agent.pinned,
          assignedFolders: st.assignedFolders,
          usedInFolders: Object.keys(st.chatFolderNames),
          chatCount: st.chatCount,
          lastUsedTs: st.lastUsedTs,
          lastUsedLabel: formatAgo(st.lastUsedTs),
          recentChats: st.recentChats.slice(0, 6),
          status: status,
          isDuplicatePrompt: isDup,
          promptHash: hash,
          raw: st.agent.raw
        };
      });

      rows.sort(function (a, b) {
        if (b.lastUsedTs !== a.lastUsedTs) return b.lastUsedTs - a.lastUsedTs;
        if (b.chatCount !== a.chatCount) return b.chatCount - a.chatCount;
        return a.title.localeCompare(b.title);
      });

      callback({
        scannedAt: new Date().toISOString(),
        totalChatsScanned: chats.length,
        totalFoldersScanned: Object.keys(foldersById).length,
        agents: rows,
        deletedOrHistoricalAgentsInChats: Object.keys(orphanChatAgents).map(function (k) { return orphanChatAgents[k]; })
      });
    }

    /* 2. Scan IndexedDB keyval-store (read-only) */
    if (!window.indexedDB) { finalize(); return; }
    var req = window.indexedDB.open('keyval-store');
    req.onerror = function () { finalize(); };
    req.onsuccess = function (e) {
      try {
        var db = e.target.result;
        if (!db.objectStoreNames.contains('keyval')) { finalize(); return; }
        var tx = db.transaction('keyval', 'readonly');
        var st = tx.objectStore('keyval');
        var kReq = st.getAllKeys();
        var vReq = st.getAll();
        tx.oncomplete = function () {
          var keys = kReq.result || [];
          var vals = vReq.result || [];
          for (var j = 0; j < keys.length; j++) {
            var k = String(keys[j] || '');
            var v = vals[j];
            if (!v) continue;

            if (k === 'TM_useCharacters' || k === 'TM_useUserCharacters' || k === 'TM_useAgents' || k.indexOf('CHARACTER_') === 0 || (/character|agent/i.test(k) && k.indexOf('tm_') !== 0 && k.indexOf('CHAT_') !== 0)) {
              walkAgents(v, 'idb:' + k, 0);
              continue;
            }
            if (k === 'TM_useFolders' || k.indexOf('FOLDER_') === 0 || (/folder/i.test(k) && k.indexOf('tm_') !== 0)) {
              if (Array.isArray(v)) v.forEach(registerFolder);
              else if (typeof v === 'object') {
                registerFolder(v);
                Object.keys(v).forEach(function (vk) { registerFolder(v[vk]); });
              }
              continue;
            }
            if (k.indexOf('CHAT_') === 0 && typeof v === 'object' && !v.deletedAt) {
              var emb = (v.character && typeof v.character === 'object') ? v.character : null;
              var cid = String(v.characterID || v.characterId || v.agentID || v.agentId || (emb && (emb.id || emb.characterID)) || '').trim();
              var cname = String((emb && (emb.title || emb.name)) || v.characterTitle || v.characterName || '').trim();
              var lastTs = Math.max(toTs(v.updatedAt), toTs(v.lastUpdatedAt), toTs(v.createdAt));
              if (Array.isArray(v.messages) && v.messages.length) {
                var lastMsg = v.messages[v.messages.length - 1];
                if (lastMsg && typeof lastMsg === 'object') {
                  lastTs = Math.max(lastTs, toTs(lastMsg.createdAt || lastMsg.timestamp || lastMsg.updatedAt));
                }
              }
              chats.push({
                id: String(v.chatID || v.id || k.slice(5)),
                title: String(v.chatTitle || 'Untitled Chat').trim(),
                folderId: v.folderID ? String(v.folderID) : '',
                agentId: cid,
                agentName: cname,
                lastTs: lastTs
              });
            }
          }
          finalize();
        };
        tx.onerror = function () { finalize(); };
      } catch (err) {
        finalize();
      }
    };
  }

  function buildBackupPayload(report) {
    return {
      format: 'tm-story-suite-agent-backup-v1',
      exportedAt: report.scannedAt,
      summary: {
        totalAgents: report.agents.length,
        totalChatsScanned: report.totalChatsScanned,
        totalFoldersScanned: report.totalFoldersScanned
      },
      agents: report.agents.map(function (a) {
        return {
          id: a.id,
          title: a.title,
          description: a.description,
          instruction: a.instruction,
          promptWords: a.promptWords,
          promptTokensEst: a.promptTokensEst,
          lockedModel: a.lockedModel,
          trainingFiles: a.trainingFiles,
          pinned: a.pinned,
          status: a.status,
          isDuplicatePrompt: a.isDuplicatePrompt,
          assignedFolders: a.assignedFolders,
          usedInFolders: a.usedInFolders,
          chatCount: a.chatCount,
          lastUsedTs: a.lastUsedTs,
          lastUsedLabel: a.lastUsedLabel,
          recentChats: a.recentChats,
          rawAgentRecord: a.raw
        };
      }),
      deletedOrHistoricalAgentsInChats: report.deletedOrHistoricalAgentsInChats
    };
  }

  function downloadBackup(report) {
    var payload = buildBackupPayload(report);
    var stamp = new Date().toISOString().slice(0, 10);
    var blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = 'tm-agents-backup-' + stamp + '.json';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () {
      try { document.body.removeChild(a); } catch (e) {}
      URL.revokeObjectURL(url);
    }, 250);
    toast('Downloaded backup for ' + report.agents.length + ' agents!');
  }

  function sendBackupToLab(report, btn) {
    var labUrl = (localStorage.getItem(LAB_URL_KEY) || DEFAULT_LAB_URL).replace(/\/+$/, '');
    var prev = btn.textContent;
    btn.disabled = true;
    btn.textContent = '⏳ Sending to Lab...';
    fetch(labUrl + '/api/import-agents', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(buildBackupPayload(report))
    }).then(function (res) {
      return res.json().then(function (data) { return { ok: res.ok, data: data }; });
    }).then(function (r) {
      btn.disabled = false;
      btn.textContent = prev;
      if (r.ok && r.data && r.data.ok) {
        toast('✅ Backed up ' + r.data.count + ' agents straight into Local Lab (' + r.data.backupFile + ')!', 4500);
      } else {
        toast('Lab returned error: ' + ((r.data && r.data.error) || 'unknown'), 4500);
      }
    }).catch(function () {
      btn.disabled = false;
      btn.textContent = prev;
      toast('Could not reach Local Lab at ' + labUrl + '. Start the Lab on your PC first (or use Download Backup).', 5000);
    });
  }

  function copyMarkdownSummary(report) {
    var lines = ['# TypingMind Agent Audit (' + report.scannedAt.slice(0, 10) + ')', ''];
    report.agents.forEach(function (a) {
      var tags = [a.status.toUpperCase()];
      if (a.assignedFolders.length) tags.push('Folders: ' + a.assignedFolders.join(', '));
      if (a.lockedModel) tags.push('Locked: ' + a.lockedModel);
      if (a.isDuplicatePrompt) tags.push('DUPLICATE PROMPT');
      lines.push('- **' + a.title + '** — ' + a.chatCount + ' chats · Last used: ' + a.lastUsedLabel + ' · ~' + a.promptTokensEst + ' tok · [' + tags.join(' | ') + ']');
    });
    var text = lines.join('\n');
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { toast('Copied agent audit list to clipboard!'); });
    } else {
      toast('Clipboard unavailable — use Download Backup instead.');
    }
  }

  function openModal() {
    ensureStyles();
    var existing = document.getElementById(MODAL_ID);
    if (existing) existing.remove();

    var overlay = document.createElement('div');
    overlay.id = MODAL_ID;
    markUI(overlay);
    overlay.addEventListener('click', function (e) {
      if (e.target === overlay) overlay.remove();
    });

    var card = document.createElement('div');
    card.className = 'tmaa-card';
    overlay.appendChild(card);

    var head = document.createElement('div');
    head.className = 'tmaa-head';
    head.innerHTML = '<div><h2 class="tmaa-title">🤖 TypingMind Agent Auditor & 1-Click Backup</h2><div class="tmaa-sub" id="tmaa-subtitle">Scanning TypingMind local storage (read-only)...</div></div>';
    var closeBtn = document.createElement('button');
    closeBtn.className = 'tmaa-btn';
    closeBtn.textContent = '✕ Close';
    closeBtn.onclick = function () { overlay.remove(); };
    head.appendChild(closeBtn);
    card.appendChild(head);

    var actionsBar = document.createElement('div');
    actionsBar.className = 'tmaa-actions';
    card.appendChild(actionsBar);

    var kpiBar = document.createElement('div');
    kpiBar.className = 'tmaa-kpis';
    card.appendChild(kpiBar);

    var filterBar = document.createElement('div');
    filterBar.className = 'tmaa-filters';
    card.appendChild(filterBar);

    var body = document.createElement('div');
    body.className = 'tmaa-body';
    body.innerHTML = '<div style="padding:28px;text-align:center;color:#94a3b8;">Reading agents, folders &amp; chat history...</div>';
    card.appendChild(body);

    document.body.appendChild(overlay);

    var state = { filter: 'all', search: '', sort: 'lastUsed', expandedId: null, report: null };

    function renderAll() {
      var rep = state.report;
      if (!rep) return;

      var sub = document.getElementById('tmaa-subtitle');
      if (sub) {
        sub.textContent = 'Found ' + rep.agents.length + ' agents across ' + rep.totalChatsScanned + ' chats and ' + rep.totalFoldersScanned + ' folders (100% read-only).';
      }

      /* Actions bar */
      actionsBar.innerHTML = '';
      var dlBtn = document.createElement('button');
      dlBtn.className = 'tmaa-btn tmaa-btn-primary';
      dlBtn.textContent = '💾 Download All Agents Backup (.json)';
      dlBtn.onclick = function () { downloadBackup(rep); };
      actionsBar.appendChild(dlBtn);

      var labBtn = document.createElement('button');
      labBtn.className = 'tmaa-btn tmaa-btn-emerald';
      labBtn.textContent = '📤 Send Backup to Local Lab';
      labBtn.title = 'Sends full agent backup straight to your Local Style Lab on this PC';
      labBtn.onclick = function () { sendBackupToLab(rep, labBtn); };
      actionsBar.appendChild(labBtn);

      var copyBtn = document.createElement('button');
      copyBtn.className = 'tmaa-btn';
      copyBtn.textContent = '📋 Copy Audit List';
      copyBtn.onclick = function () { copyMarkdownSummary(rep); };
      actionsBar.appendChild(copyBtn);

      var labInput = document.createElement('input');
      labInput.className = 'tmaa-input';
      labInput.style.cssText = 'margin-left:auto;width:190px;';
      labInput.value = localStorage.getItem(LAB_URL_KEY) || DEFAULT_LAB_URL;
      labInput.title = 'Local Style Lab address (default http://127.0.0.1:8765)';
      labInput.onchange = function () { localStorage.setItem(LAB_URL_KEY, labInput.value.trim() || DEFAULT_LAB_URL); };
      actionsBar.appendChild(labInput);

      /* KPIs */
      var activeN = 0, folderN = 0, dormantN = 0, unusedN = 0, dupN = 0;
      rep.agents.forEach(function (a) {
        if (a.status === 'active' || a.status === 'recent') activeN++;
        if (a.assignedFolders.length > 0) folderN++;
        if (a.status === 'dormant') dormantN++;
        if (a.status === 'unused') unusedN++;
        if (a.isDuplicatePrompt) dupN++;
      });
      kpiBar.innerHTML = [
        ['Total Agents', rep.agents.length, '#f8fafc'],
        ['Active (≤60d)', activeN, '#6ee7b7'],
        ['Folder-Assigned', folderN, '#7dd3fc'],
        ['Dormant (>60d)', dormantN, '#fcd34d'],
        ['Unused (0 chats)', unusedN, '#fca5a5'],
        ['Duplicate Prompts', dupN, '#d8b4fe']
      ].map(function (k) {
        return '<div class="tmaa-kpi"><div class="tmaa-kpi-val" style="color:' + k[2] + '">' + k[1] + '</div><div class="tmaa-kpi-lbl">' + k[0] + '</div></div>';
      }).join('');

      /* Filters */
      filterBar.innerHTML = '';
      var pills = [
        ['all', 'All (' + rep.agents.length + ')'],
        ['cleanup', '🧹 Safe to Review/Remove (' + (unusedN + dormantN) + ')'],
        ['active', '✅ Active & Folder-Assigned'],
        ['locked', '🔒 Model-Locked'],
        ['dups', '📑 Duplicate Prompts (' + dupN + ')']
      ];
      pills.forEach(function (p) {
        var b = document.createElement('button');
        b.className = 'tmaa-pill' + (state.filter === p[0] ? ' active' : '');
        b.textContent = p[1];
        b.onclick = function () { state.filter = p[0]; renderTable(); updatePills(); };
        filterBar.appendChild(b);
      });

      var searchIn = document.createElement('input');
      searchIn.className = 'tmaa-input';
      searchIn.placeholder = 'Search agent or folder...';
      searchIn.value = state.search;
      searchIn.style.marginLeft = 'auto';
      searchIn.oninput = function () { state.search = searchIn.value; renderTable(); };
      filterBar.appendChild(searchIn);

      var sortSel = document.createElement('select');
      sortSel.className = 'tmaa-input';
      sortSel.innerHTML = '<option value="lastUsed">Sort: Last Used</option><option value="chats">Sort: Most Chats</option><option value="tokens">Sort: Prompt Size</option><option value="name">Sort: Name</option>';
      sortSel.value = state.sort;
      sortSel.onchange = function () { state.sort = sortSel.value; renderTable(); };
      filterBar.appendChild(sortSel);

      function updatePills() {
        var btns = filterBar.querySelectorAll('.tmaa-pill');
        btns.forEach(function (el, idx) {
          el.classList.toggle('active', pills[idx][0] === state.filter);
        });
      }

      renderTable();
    }

    function renderTable() {
      var rep = state.report;
      if (!rep) return;
      var q = normStr(state.search);
      var list = rep.agents.filter(function (a) {
        if (state.filter === 'cleanup' && !(a.status === 'unused' || a.status === 'dormant')) return false;
        if (state.filter === 'active' && !(a.status === 'active' || a.status === 'recent' || a.assignedFolders.length > 0)) return false;
        if (state.filter === 'locked' && !a.lockedModel) return false;
        if (state.filter === 'dups' && !a.isDuplicatePrompt) return false;
        if (q) {
          var hay = normStr(a.title + ' ' + a.description + ' ' + a.assignedFolders.join(' ') + ' ' + a.usedInFolders.join(' ') + ' ' + a.lockedModel);
          if (hay.indexOf(q) === -1) return false;
        }
        return true;
      }).slice();

      list.sort(function (a, b) {
        if (state.sort === 'chats') return b.chatCount - a.chatCount || b.lastUsedTs - a.lastUsedTs;
        if (state.sort === 'tokens') return b.promptTokensEst - a.promptTokensEst;
        if (state.sort === 'name') return a.title.localeCompare(b.title);
        return b.lastUsedTs - a.lastUsedTs || b.chatCount - a.chatCount;
      });

      if (!list.length) {
        body.innerHTML = '<div style="padding:28px;text-align:center;color:#94a3b8;">No agents match this filter.</div>';
        return;
      }

      var table = document.createElement('table');
      table.className = 'tmaa-table';
      table.innerHTML = '<thead><tr><th>Agent</th><th>Status &amp; Flags</th><th>Assigned Folders</th><th>Chats &amp; Last Used</th><th>Prompt &amp; Model</th></tr></thead>';
      var tbody = document.createElement('tbody');

      list.forEach(function (a) {
        var tr = document.createElement('tr');
        tr.className = 'tmaa-row';

        var badges = [];
        if (a.status === 'active') badges.push('<span class="tmaa-badge tmaa-b-active">Active</span>');
        else if (a.status === 'recent') badges.push('<span class="tmaa-badge tmaa-b-active">Recent</span>');
        else if (a.status === 'folder') badges.push('<span class="tmaa-badge tmaa-b-folder">Folder-Assigned</span>');
        else if (a.status === 'dormant') badges.push('<span class="tmaa-badge tmaa-b-dormant">Dormant (&gt;60d)</span>');
        else badges.push('<span class="tmaa-badge tmaa-b-unused">Unused (0 chats)</span>');
        if (a.assignedFolders.length && a.status !== 'folder') badges.push('<span class="tmaa-badge tmaa-b-folder">📁 ' + a.assignedFolders.length + ' Folder</span>');
        if (a.isDuplicatePrompt) badges.push('<span class="tmaa-badge tmaa-b-dup">Duplicate Prompt</span>');
        if (a.lockedModel) badges.push('<span class="tmaa-badge tmaa-b-lock">🔒 ' + escapeHtml(a.lockedModel) + '</span>');

        var foldersCell = a.assignedFolders.length
          ? '<strong style="color:#7dd3fc;">Assigned:</strong> ' + escapeHtml(a.assignedFolders.join(', '))
          : (a.usedInFolders.length ? '<span style="color:#94a3b8;">Used in: ' + escapeHtml(a.usedInFolders.slice(0, 3).join(', ')) + (a.usedInFolders.length > 3 ? ' +' + (a.usedInFolders.length - 3) : '') + '</span>' : '<span style="color:#64748b;">None</span>');

        var filesNote = a.trainingFiles.length ? (' · 📎 ' + a.trainingFiles.length + ' file' + (a.trainingFiles.length > 1 ? 's' : '')) : '';

        tr.innerHTML =
          '<td><div style="font-weight:700;color:#f8fafc;">' + (a.pinned ? '📌 ' : '') + escapeHtml(a.title) + '</div>' +
          (a.description ? '<div style="font-size:11px;color:#94a3b8;margin-top:2px;">' + escapeHtml(a.description.slice(0, 80)) + '</div>' : '') + '</td>' +
          '<td>' + badges.join('') + '</td>' +
          '<td>' + foldersCell + '</td>' +
          '<td><div style="font-weight:600;color:#e2e8f0;">' + a.chatCount + ' chat' + (a.chatCount === 1 ? '' : 's') + '</div><div style="font-size:11px;color:#94a3b8;">' + escapeHtml(a.lastUsedLabel) + '</div></td>' +
          '<td><div style="color:#e2e8f0;">~' + a.promptTokensEst.toLocaleString() + ' tok <span style="color:#94a3b8;font-size:11px;">(' + a.promptWords + 'w' + filesNote + ')</span></div></td>';

        tr.onclick = function () {
          state.expandedId = (state.expandedId === a.id) ? null : a.id;
          renderTable();
        };
        tbody.appendChild(tr);

        if (state.expandedId === a.id) {
          var dtr = document.createElement('tr');
          var dtd = document.createElement('td');
          dtd.colSpan = 5;
          var recentHtml = a.recentChats.length
            ? a.recentChats.map(function (c) {
                return '<li>' + escapeHtml(c.title) + ' <span style="color:#94a3b8;">(' + formatAgo(c.ts) + (c.folder ? ' · 📁 ' + escapeHtml(c.folder) : '') + ')</span></li>';
              }).join('')
            : '<li style="color:#64748b;">No chats currently use this agent.</li>';
          var filesHtml = a.trainingFiles.length ? ('<div style="margin-top:6px;"><strong>Attached Training Files:</strong> ' + escapeHtml(a.trainingFiles.join(', ')) + '</div>') : '';
          dtd.innerHTML =
            '<div class="tmaa-detail">' +
            '<div><strong>Recent Chats:</strong><ul style="margin:4px 0 6px 18px;padding:0;">' + recentHtml + '</ul></div>' +
            filesHtml +
            '<div style="margin-top:6px;"><strong>System Instructions Preview:</strong></div>' +
            '<div class="tmaa-pre">' + escapeHtml(a.instruction ? a.instruction.slice(0, 1200) + (a.instruction.length > 1200 ? '\n... (' + a.instruction.length + ' chars total)' : '') : '(Empty system instructions)') + '</div>' +
            '</div>';
          dtr.appendChild(dtd);
          tbody.appendChild(dtr);
        }
      });

      table.appendChild(tbody);
      body.innerHTML = '';
      body.appendChild(table);
    }

    scanTypingMindStorage(function (rep) {
      state.report = rep;
      renderAll();
    });
  }

  function escapeHtml(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  window.TMAgentAuditor = {
    open: openModal,
    scan: scanTypingMindStorage
  };
})();
