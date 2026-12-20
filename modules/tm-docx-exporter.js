(function () {
  'use strict';

  /* Desktop-only restriction */
  var isMobileUA = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent || '');
  if (isMobileUA || window.innerWidth < 900 || window.location.search.indexOf('tm_safe=1') !== -1 || localStorage.getItem('tm_ext_disable') === '1') {
    return;
  }

  var STYLE_ID = 'tm-ext-docx-exporter-style';
  var BTN_ID = 'tm-ext-docx-toolbar-btn';
  var MODAL_ID = 'tm-ext-docx-manager-modal';
  var PATCH_LEDGER_KEY = 'tm_branch_patched_spans_v1';
  var NATURE_OVERRIDES_KEY = 'tm_turn_nature_overrides_v1';

  function stripLeadingTimestamp(txt) {
    return String(txt || '')
      .replace(/^\s*(?:Prompt\s*#\d+\s*[:\-–—]?\s*)?/i, '')
      .replace(/^\s*(?:\d{1,2}:\d{2}(?:\s*[AP]M)?\s*)+/i, '')
      .trim();
  }

  function makePromptFingerprint(txt) {
    return stripLeadingTimestamp(txt).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().slice(0, 56);
  }

  function getExportChatKey() {
    if (window.TMCore && typeof window.TMCore.getChatKey === 'function') return window.TMCore.getChatKey();
    var h = (window.location.hash || '').replace(/^#/, '');
    var p = window.location.pathname || '';
    return (h || p || 'default-chat').slice(0, 120) || 'default-chat';
  }

  function getManualNatureOverride(promptTxt) {
    var fp = makePromptFingerprint(promptTxt);
    if (!fp) return '';
    try {
      var all = JSON.parse(localStorage.getItem(NATURE_OVERRIDES_KEY) || '{}');
      var ck = getExportChatKey();
      return (all && all[ck] && all[ck][fp]) ? String(all[ck][fp]) : '';
    } catch (e) { return ''; }
  }

  function saveManualNatureOverride(promptTxt, kind) {
    var fp = makePromptFingerprint(promptTxt);
    if (!fp) return;
    try {
      var all = JSON.parse(localStorage.getItem(NATURE_OVERRIDES_KEY) || '{}');
      var ck = getExportChatKey();
      if (!all[ck] || typeof all[ck] !== 'object') all[ck] = {};
      if (!kind) delete all[ck][fp];
      else all[ck][fp] = kind;
      localStorage.setItem(NATURE_OVERRIDES_KEY, JSON.stringify(all));
    } catch (e) {}
  }

  function mapNatureKindToExportMode(kind) {
    if (kind === 'retry_fix' || kind === 'self_audit_retry') return 'retry_fix';
    if (kind === 'back_patch') return 'back_patch';
    return 'followup';
  }

  function isSameStoryRewrite(prevAiText, curAiText) {
    var prevClean = stripLeadingTimestamp(prevAiText || '');
    var curClean = stripLeadingTimestamp(curAiText || '');
    if (prevClean.length < 120 || curClean.length < 120) return false;
    var pFirst = (prevClean.split(/\r?\n+/)[0] || '').replace(/^[#*_>\s]+|[#*_:\s]+$/g, '').trim().toLowerCase();
    var cFirst = (curClean.split(/\r?\n+/)[0] || '').replace(/^[#*_>\s]+|[#*_:\s]+$/g, '').trim().toLowerCase();
    if (pFirst.length >= 6 && pFirst.length <= 90 && pFirst === cFirst) return true;
    var stop = { that: 1, this: 1, with: 1, from: 1, have: 1, were: 1, been: 1, into: 1, over: 1, back: 1, down: 1, your: 1, their: 1, there: 1, they: 1, them: 1, what: 1, when: 1, where: 1, while: 1, would: 1, could: 1, should: 1, about: 1, through: 1, around: 1, against: 1, before: 1, after: 1, still: 1, just: 1, like: 1, more: 1, some: 1, then: 1, than: 1, very: 1, even: 1, only: 1, felt: 1, feel: 1, body: 1, hand: 1, hands: 1 };
    function openingWordSet(str) {
      var words = str.slice(0, 1500).toLowerCase().match(/[a-z]{4,}/g) || [];
      var set = {};
      var count = 0;
      for (var i = 0; i < words.length && count < 120; i++) {
        var w = words[i];
        if (!stop[w] && !set[w]) { set[w] = 1; count++; }
      }
      return { set: set, count: count };
    }
    var s1 = openingWordSet(prevClean);
    var s2 = openingWordSet(curClean);
    var denom = Math.min(s1.count, s2.count);
    if (denom < 20) return false;
    var shared = 0;
    Object.keys(s1.set).forEach(function (w) { if (s2.set[w]) shared++; });
    return shared >= 14 && (shared / denom) >= 0.32;
  }

  var PAGE_W_TWIPS = 8504;
  var PAGE_H_TWIPS = 23811;
  var MARGIN_TWIPS = 284;
  var CONTENT_W_EMU = 5040000;

  function el(tag, attrs, children) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        var v = attrs[k];
        if (k === 'className') node.className = v;
        else if (k === 'text') node.textContent = v;
        else if (k === 'html') node.innerHTML = v;
        else if (k === 'style' && typeof v === 'object') Object.assign(node.style, v);
        else if (k.indexOf('on') === 0 && typeof v === 'function') node.addEventListener(k.slice(2).toLowerCase(), v);
        else if (v !== undefined && v !== null) node.setAttribute(k, v);
      });
    }
    if (Array.isArray(children)) {
      children.forEach(function (c) {
        if (!c) return;
        node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
      });
    }
    return node;
  }

  /* --- Back-Patch Turn Detection (Skips Itself, Never Skips Preceding Answer) --- */
  function isBackPatchPromptText(promptText) {
    if (window.TMCore && typeof window.TMCore.isPatchPromptText === 'function') {
      return window.TMCore.isPatchPromptText(promptText);
    }
    var t = String(promptText || '').trim();
    if (!t) return false;
    return (
      /^Surgical Line-Patch Request\b/i.test(t) ||
      /^Fuzzy Context Revision\b/i.test(t) ||
      /^Revise ONLY (?:this passage|the highlighted target)\b/i.test(t) ||
      /^Patch this passage\b/i.test(t) ||
      /^Strict Rewrite \/ Cut:/i.test(t) ||
      /^Regarding the passage around\s+/i.test(t) ||
      /^Replace with:\s*$/im.test(t) ||
      /\bTarget\s*#\d+\s*\[Assistant Turn\s*#\d+/i.test(t)
    );
  }

  function getActiveChatKey() {
    var h = (window.location.hash || '').replace(/^#/, '');
    var p = window.location.pathname || '';
    return (h || p || 'default-chat').slice(0, 120) || 'default-chat';
  }

  function loadPatchedLedgerForChat() {
    try {
      var raw = localStorage.getItem(PATCH_LEDGER_KEY);
      if (!raw) return [];
      var list = JSON.parse(raw);
      if (!Array.isArray(list)) return [];
      var chatKey = getActiveChatKey();
      return list.filter(function (item) { return item && item.chatKey === chatKey; });
    } catch (e) {
      return [];
    }
  }

  function isAlreadyPatchedQuoteTurn(promptText, assistantText, blk, patchedRecords) {
    if (!isBackPatchPromptText(promptText)) return false;
    var pStr = String(promptText || '').trim();
    var aStr = String(assistantText || '').trim();

    if (Array.isArray(patchedRecords) && patchedRecords.length > 0) {
      var combinedLower = (pStr + '\n' + aStr).toLowerCase();
      var matchedLedger = patchedRecords.some(function (rec) {
        var origAnchor = (rec.originalQuote || '').trim().slice(0, 36).toLowerCase();
        var repAnchor = (rec.patchedSnippet || rec.anchor || '').trim().slice(0, 36).toLowerCase();
        return (origAnchor.length >= 12 && combinedLower.indexOf(origAnchor) !== -1) ||
               (repAnchor.length >= 12 && combinedLower.indexOf(repAnchor) !== -1);
      });
      if (matchedLedger) return true;
    }

    if (blk && blk.querySelector('.tm-bp-patched-pill, .tm-bp-patched-block')) {
      return true;
    }

    return false;
  }

  /* --- Minimal Pure-JS ZIP & Unzip --- */
  var CRC_TABLE = (function () {
    var t = new Uint32Array(256);
    for (var n = 0; n < 256; n++) {
      var c = n;
      for (var k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
      t[n] = c >>> 0;
    }
    return t;
  })();

  function crc32(bytes) {
    var crc = 0xffffffff;
    for (var i = 0; i < bytes.length; i++) crc = (crc >>> 8) ^ CRC_TABLE[(crc ^ bytes[i]) & 0xff];
    return (crc ^ 0xffffffff) >>> 0;
  }

  function strToUtf8Bytes(str) { return new TextEncoder().encode(str); }
  function utf8BytesToStr(bytes) { return new TextDecoder('utf-8').decode(bytes); }

  function buildZipBlob(filesMap) {
    var names = Object.keys(filesMap);
    var localParts = [];
    var centralParts = [];
    var offset = 0;

    names.forEach(function (name) {
      var data = filesMap[name];
      if (!(data instanceof Uint8Array)) data = strToUtf8Bytes(String(data));
      var nameBytes = strToUtf8Bytes(name);
      var checksum = crc32(data);

      var localHeader = new Uint8Array(30 + nameBytes.length);
      var dv = new DataView(localHeader.buffer);
      dv.setUint32(0, 0x04034b50, true);
      dv.setUint16(4, 20, true);
      dv.setUint16(6, 0x0800, true);
      dv.setUint16(8, 0, true);
      dv.setUint32(14, checksum, true);
      dv.setUint32(18, data.length, true);
      dv.setUint32(22, data.length, true);
      dv.setUint16(26, nameBytes.length, true);
      localHeader.set(nameBytes, 30);
      localParts.push(localHeader, data);

      var centralHeader = new Uint8Array(46 + nameBytes.length);
      var cdv = new DataView(centralHeader.buffer);
      cdv.setUint32(0, 0x02014b50, true);
      cdv.setUint16(4, 20, true);
      cdv.setUint16(6, 20, true);
      cdv.setUint16(8, 0x0800, true);
      cdv.setUint32(16, checksum, true);
      cdv.setUint32(20, data.length, true);
      cdv.setUint32(24, data.length, true);
      cdv.setUint16(28, nameBytes.length, true);
      cdv.setUint32(42, offset, true);
      centralHeader.set(nameBytes, 46);
      centralParts.push(centralHeader);

      offset += localHeader.length + data.length;
    });

    var centralSize = centralParts.reduce(function (acc, p) { return acc + p.length; }, 0);
    var eocd = new Uint8Array(22);
    var edv = new DataView(eocd.buffer);
    edv.setUint32(0, 0x06054b50, true);
    edv.setUint16(8, names.length, true);
    edv.setUint16(10, names.length, true);
    edv.setUint32(12, centralSize, true);
    edv.setUint32(16, offset, true);

    return new Blob(localParts.concat(centralParts, [eocd]), { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
  }

  function inflateRawBytes(compressedBytes) {
    if (typeof DecompressionStream === 'undefined') {
      return Promise.reject(new Error('Browser lacks DecompressionStream for reading compressed .docx files.'));
    }
    var ds = new DecompressionStream('deflate-raw');
    var writer = ds.writable.getWriter();
    writer.write(compressedBytes);
    writer.close();
    return new Response(ds.readable).arrayBuffer().then(function (buf) { return new Uint8Array(buf); });
  }

  function readZipFiles(arrayBuffer) {
    var bytes = new Uint8Array(arrayBuffer);
    var dv = new DataView(arrayBuffer);
    var files = {};
    var tasks = [];
    var pos = 0;

    while (pos + 30 <= bytes.length) {
      var sig = dv.getUint32(pos, true);
      if (sig !== 0x04034b50) break;
      var flags = dv.getUint16(pos + 6, true);
      var method = dv.getUint16(pos + 8, true);
      var compSize = dv.getUint32(pos + 18, true);
      var nameLen = dv.getUint16(pos + 26, true);
      var extraLen = dv.getUint16(pos + 28, true);
      var name = utf8BytesToStr(bytes.slice(pos + 30, pos + 30 + nameLen));
      var dataStart = pos + 30 + nameLen + extraLen;
      var dataEnd = dataStart + compSize;

      if ((flags & 0x0008) && compSize === 0) {
        var scan = dataStart;
        while (scan + 4 <= bytes.length) {
          if (dv.getUint32(scan, true) === 0x08074b50) {
            compSize = dv.getUint32(scan + 8, true);
            dataEnd = dataStart + compSize;
            pos = scan + 16;
            break;
          }
          scan++;
        }
      } else {
        pos = dataEnd;
      }

      var rawSlice = bytes.slice(dataStart, dataEnd);
      if (method === 0) files[name] = rawSlice;
      else if (method === 8) {
        (function (entryName, slice) {
          tasks.push(inflateRawBytes(slice).then(function (inflated) { files[entryName] = inflated; }));
        })(name, rawSlice);
      }
    }
    return Promise.all(tasks).then(function () { return files; });
  }

  /* --- Unconditional PNG Conversion via Same-Origin Blob -> Canvas --- */
  function blobToPngAsset(blob) {
    return new Promise(function (resolve) {
      if (!blob || blob.size < 80) { resolve(null); return; }
      var objUrl = URL.createObjectURL(blob);
      var img = new Image();
      img.onload = function () {
        var w = img.naturalWidth || 0;
        var h = img.naturalHeight || 0;
        if (w < 220 || h < 220) {
          URL.revokeObjectURL(objUrl);
          resolve(null);
          return;
        }
        try {
          var canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          var ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0);
          URL.revokeObjectURL(objUrl);
          canvas.toBlob(function (pngBlob) {
            if (!pngBlob || pngBlob.size < 80) { resolve(null); return; }
            pngBlob.arrayBuffer().then(function (buf) {
              var arr = new Uint8Array(buf);
              resolve(arr.length > 80 ? { bytes: arr, ext: 'png', width: w, height: h } : null);
            }).catch(function () { resolve(null); });
          }, 'image/png');
        } catch (err) {
          URL.revokeObjectURL(objUrl);
          resolve(null);
        }
      };
      img.onerror = function () { URL.revokeObjectURL(objUrl); resolve(null); };
      img.src = objUrl;
    });
  }

  function dataUrlToBlob(dataUrl) {
    try {
      var parts = dataUrl.split(',');
      var mimeMatch = parts[0].match(/:(.*?);/);
      var mime = mimeMatch ? mimeMatch[1] : 'image/png';
      var bin = atob(parts[1]);
      var len = bin.length;
      var u8 = new Uint8Array(len);
      for (var i = 0; i < len; i++) u8[i] = bin.charCodeAt(i);
      return new Blob([u8], { type: mime });
    } catch (e) {
      return null;
    }
  }

  function resolveImageAsset(srcUrl) {
    if (!srcUrl) return Promise.resolve(null);

    if (srcUrl.indexOf('data:') === 0) {
      var b = dataUrlToBlob(srcUrl);
      return b ? blobToPngAsset(b) : Promise.resolve(null);
    }

    return fetch(srcUrl)
      .then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.blob();
      })
      .then(function (blob) { return blobToPngAsset(blob); })
      .catch(function () {
        return new Promise(function (resolve) {
          var img = new Image();
          img.crossOrigin = 'anonymous';
          img.onload = function () {
            var w = img.naturalWidth || 0;
            var h = img.naturalHeight || 0;
            if (w < 220 || h < 220) { resolve(null); return; }
            try {
              var canvas = document.createElement('canvas');
              canvas.width = w;
              canvas.height = h;
              canvas.getContext('2d').drawImage(img, 0, 0);
              canvas.toBlob(function (pngBlob) {
                if (!pngBlob) { resolve(null); return; }
                pngBlob.arrayBuffer().then(function (buf) {
                  var arr = new Uint8Array(buf);
                  resolve(arr.length > 80 ? { bytes: arr, ext: 'png', width: w, height: h } : null);
                }).catch(function () { resolve(null); });
              }, 'image/png');
            } catch (e) {
              resolve(null);
            }
          };
          img.onerror = function () { resolve(null); };
          img.src = srcUrl;
        });
      });
  }

  function isValidAttachmentImgElement(im) {
    if (!im) return false;
    if (im.closest('[data-element-id*="avatar"], [data-element-id*="character"], [class*="rounded-full"]')) return false;
    var rect = im.getBoundingClientRect();
    if (rect.width > 0 && rect.width <= 64 && rect.height <= 64) return false;
    var s = im.src || '';
    if (!s || /avatar|icon|logo/i.test(im.className + ' ' + im.alt)) return false;
    if (im.complete && im.naturalWidth > 0 && (im.naturalWidth < 220 || im.naturalHeight < 220)) return false;
    return s.indexOf('data:image') === 0 || s.indexOf('blob:') === 0 || s.indexOf('http') === 0;
  }

  /* --- Clean Export Filtering: Strip Hidden Original Text, Unpatched/Superseded Blocks & Patch Pills/Markers --- */
  function isPatchMarkerText(str) {
    var s = String(str || '').trim();
    if (!s) return false;
    if (/^🩹\s*Patched(?:\s*(?:·\s*Updated|\(Orphaned\)))?$/i.test(s) || /^See original$/i.test(s) || /^Hide original$/i.test(s)) return true;
    if (/^(?:Surgical Line-Patch Request|Style Constraints for Next Continuation|Fuzzy Context Revision)\b/i.test(s)) return true;
    if (/^🤖\s+/.test(s) && s.length <= 105) return true;
    return false;
  }

  function stripExtensionOverlayNodes(clonedEl) {
    clonedEl.querySelectorAll([
      '[data-tm-ui="1"]',
      '.tm-pml-v7-row',
      '.tm-pml-v7-picker',
      '.tm-tf-header-strip',
      '[class*="tm-cn"]',
      '[id*="tm-cn"]',
      '[class*="tm-bp"]',
      '[data-tm-original-text]',
      '[class*="tm-sl"]',
      'mark.tm-sl-persistent-mark',
      'mark.tm-sl-exact-mark',
      '[data-tm-fold-header]',
      '[aria-hidden="true"]',
      '[hidden]',
      'summary',
      'button',
      'script',
      'style',
      'svg'
    ].join(', ')).forEach(function (n) { n.remove(); });

    Array.from(clonedEl.querySelectorAll('*')).forEach(function (node) {
      var st = (node.getAttribute && node.getAttribute('style')) || '';
      if (/display\s*:\s*none|visibility\s*:\s*hidden|opacity\s*:\s*0(?:\s*;|\s*$)/i.test(st)) {
        node.remove();
      }
    });
  }

  function parseMarkdownToRichParagraphs(mdText) {
    var lines = String(mdText || '').split(/\r?\n+/);
    var paragraphs = [];

    lines.forEach(function (rawLine, lIdx) {
      var trimmed = rawLine.trim();
      if (!trimmed || isPatchMarkerText(trimmed)) return;

      var isHeading = /^#{1,4}\s+/.test(trimmed) || (lIdx === 0 && trimmed.length <= 54 && !/[.!?]$/.test(trimmed));
      var cleanLine = trimmed.replace(/^#{1,4}\s+/, '');

      var runs = [];
      var tokenRx = /(\*\*[^*]+\*\*|\*[^*]+\*|_[^_]+_)/g;
      var parts = cleanLine.split(tokenRx);
      parts.forEach(function (part) {
        if (!part || isPatchMarkerText(part)) return;
        var b = isHeading;
        var it = false;
        var txt = part;
        if (/^\*\*[^*]+\*\*$/.test(part)) { b = true; txt = part.slice(2, -2); }
        else if (/^\*[^*]+\*$/.test(part) || /^_[^_]+_$/.test(part)) { it = true; txt = part.slice(1, -1); }
        runs.push({ text: txt, bold: b, italic: it, underline: false });
      });

      if (runs.length > 0) paragraphs.push({ runs: runs, isHeading: isHeading });
    });

    return paragraphs;
  }

  function extractRichParagraphsFromElement(rootEl) {
    var clone = rootEl.cloneNode(true);
    stripExtensionOverlayNodes(clone);

    var paragraphs = [];
    var currentRuns = [];

    function flushParagraph(extraStyle) {
      var joined = currentRuns.map(function (r) { return r.text; }).join('').trim();
      if (
        joined.length > 0 &&
        !isPatchMarkerText(joined) &&
        !/^(?:Prompt|Reply)\s*#\d+/i.test(joined) &&
        !/^<?\s*\d+\s*\/\s*\d+\s*>?$/.test(joined)
      ) {
        var filteredRuns = currentRuns.filter(function (r) { return !isPatchMarkerText(r.text); });
        if (filteredRuns.length > 0) {
          paragraphs.push({ runs: filteredRuns, isHeading: !!(extraStyle && extraStyle.isHeading) });
        }
      }
      currentRuns = [];
    }

    function walkNode(node, fmt) {
      if (!node) return;
      if (node.nodeType === 3) {
        var txt = (node.nodeValue || '').replace(/\r?\n+/g, ' ');
        if (txt && !isPatchMarkerText(txt)) {
          currentRuns.push({ text: txt, bold: !!fmt.bold, italic: !!fmt.italic, underline: !!fmt.underline });
        }
        return;
      }
      if (node.nodeType !== 1) return;

      var tag = node.tagName.toUpperCase();
      if (tag === 'BR') { flushParagraph(fmt); return; }

      var nextFmt = {
        bold: fmt.bold || tag === 'STRONG' || tag === 'B' || /^H[1-4]$/.test(tag),
        italic: fmt.italic || tag === 'EM' || tag === 'I',
        underline: fmt.underline || tag === 'U',
        isHeading: fmt.isHeading || /^H[1-4]$/.test(tag)
      };

      var styleAttr = (node.getAttribute && node.getAttribute('style')) || '';
      if (/font-style:\s*italic/i.test(styleAttr)) nextFmt.italic = true;
      if (/font-weight:\s*(?:bold|[6-9]00)/i.test(styleAttr)) nextFmt.bold = true;

      var isBlock = /^(?:P|DIV|LI|BLOCKQUOTE|H1|H2|H3|H4|H5|H6|PRE|TR)$/.test(tag);
      if (isBlock && currentRuns.length > 0) flushParagraph(fmt);
      if (tag === 'LI') currentRuns.push({ text: '• ', bold: false, italic: false, underline: false });

      for (var i = 0; i < node.childNodes.length; i++) walkNode(node.childNodes[i], nextFmt);
      if (isBlock) flushParagraph(nextFmt);
    }

    walkNode(clone, { bold: false, italic: false, underline: false, isHeading: false });
    flushParagraph({});

    if (paragraphs.length > 0) {
      var firstPlain = paragraphs[0].runs.map(function (r) { return r.text; }).join('').trim();
      if (firstPlain.length > 0 && firstPlain.length <= 54 && !/[.!?]$/.test(firstPlain)) {
        paragraphs[0].isHeading = true;
        paragraphs[0].runs.forEach(function (r) { r.bold = true; });
      }
    }

    return paragraphs;
  }

  /* --- Smart Retry, Self-Audit, Alternate Plot & Back-Patch Classifier --- */
  function isSelfAuditPromptText(t) {
    var head = stripLeadingTimestamp(t).slice(0, 420);
    return /\*{0,2}\s*Self-Audit\s+Prompt\s*:?\*{0,2}/i.test(head) ||
      /\bScan\s+your\s+response\s+against\s+the\s+Consolidated\s+Editorial\s+Principles\b/i.test(head) ||
      (/\bConsolidated\s+Editorial\s+Principles\b/i.test(head) && /\bRevise\s+any\s+violations\s+found\b/i.test(String(t || '')));
  }

  function classifyUserTurn(promptText, prevAiText, curAiText) {
    var t = stripLeadingTimestamp(promptText);

    if (isSelfAuditPromptText(t)) {
      return {
        mode: 'retry_fix',
        kind: 'self_audit_retry',
        isSelfAudit: true,
        isAlternatePlot: false,
        uncertain: false,
        badge: '🔍 Self-Audit Retry',
        reason: 'Self-Audit Prompt rewrite (Appended Retry — keeps polished rewrite, skips pre-audit draft above)'
      };
    }

    if (isBackPatchPromptText(t)) {
      return { mode: 'back_patch', kind: 'back_patch', isSelfAudit: false, isAlternatePlot: false, uncertain: false, badge: '↩️ Back-Patch Turn (Skipped Self)', reason: 'Back-patch correction (skips itself, keeps preceding answer)' };
    }

    /* Check Plot Changes / Alternate Branches FIRST (even if phrased as "Try again, but...") */
    if (/\b(?:change\s+(?:the\s+)?plot|different\s+plot|alternate\s+plot|alt\s+plot|new\s+direction|different\s+direction|plot\s+twist|different\s+ending|different\s+outcome|alternate\s+version|change\s+what\s+happens|go\s+a\s+different\s+way|try\s+a\s+different|instead\s+have\s+(?:him|her|them|us)|this\s+time\s+(?:have|she|he|they|make\s+(?:him|her|them))|instead\s+(?:she|he|they)\b|branch\s+where|what\s+if\b|change\s+the\s+scene\s+so)\b/i.test(t)) {
      return {
        mode: 'followup',
        kind: 'plot_change',
        isSelfAudit: false,
        isAlternatePlot: true,
        uncertain: true,
        badge: '🔀 Alternate Plot (Confirm?)',
        reason: 'Alternate plot branch detected — included as New Entry by default; confirm above if you want Appended Retry instead'
      };
    }

    if (/^(?:try\s+again|regenerate|rewrite|redo|fix\s+|style\s+auto-patch|style\s+patch|small\s+things?|minor\s+change|quick\s+fix|clarification|tone\s+down|less\s+clinical|more\s+descriptive|more\s+sensory|make\s+it\s+(?:less|more|longer)|the\s+answer\s+should\s+be|your\s+pacing|pacing\s+is|i\s+would\s+like\s+it\s+if|can\s+you\s+(?:make|expand|lengthen|slow|adjust|tweak|shift))/i.test(t) ||
        /\b(?:keep\s+it\s+mostly\s+the\s+same|make\s+the\s+dialogue|avoid\s+example|do\s+not\s+list\s+all\s+of\s+the\s+details|like\s+a\s+checklist|rather\s+than\s+"[^"]+"|instead\s+of\s+"[^"]+"|it\s+would\s+be\s+then|not\s+really\s+a?\s*[a-z]+|tone\s+down\s+the|less\s+meta|too\s+clinical|answer\s+should\s+be\s+longer|doubl(?:e|ing)\s+(?:of\s+)?the\s+(?:length|size|word)|pacing\s+is\s+too\s+rushed|too\s+rushed|word\s+(?:count|padding)|extra\s+word\s+padding|scenes?\s+to\s+breath|pace\s+naturally|expand(?:ing)?\s+with\s+more\s+detail|happens\s+(?:around|earlier|later|before|after)\s+the\s+time|remember\s+this\s+is\s+all|again\s+(?:he|she|they)\s+won'?t)\b/i.test(t)) {
      return { mode: 'retry_fix', kind: 'retry_fix', isSelfAudit: false, isAlternatePlot: false, uncertain: false, badge: '🔀 Appended Retry', reason: 'Description / pacing / story-element rewrite' };
    }

    if (/^(?:actually|wait|instead|make\s+it|change\s+the|revise)\b/i.test(t) || (/"[^"]{10,}"/.test(t) && t.length < 480)) {
      return { mode: 'retry_fix', kind: 'retry_fix', isSelfAudit: false, isAlternatePlot: false, uncertain: true, badge: '⚠️ Possible Appended Retry', reason: 'Possible inline description tweak — verify if retry or plot continuation' };
    }

    if (prevAiText && curAiText && isSameStoryRewrite(prevAiText, curAiText)) {
      return { mode: 'retry_fix', kind: 'retry_fix', isSelfAudit: false, isAlternatePlot: false, uncertain: false, badge: '🔀 Same-Story Rewrite', reason: 'Detected same-story rewrite/expansion based on matching opening scene/title' };
    }

    return { mode: 'followup', kind: 'followup', isSelfAudit: false, isAlternatePlot: false, uncertain: false, badge: '', reason: 'Story continuation' };
  }

  function applyTurnNatureAndOverrides(turnsList) {
    var lastStoryAnsText = '';
    var kindLabelMap = {
      followup: '📑 New Entry',
      plot_change: '🔀 Alternate Plot (New Entry)',
      retry_fix: '🔁 Appended Retry',
      self_audit_retry: '🔍 Self-Audit Retry',
      back_patch: '↩️ Skip Back-Patch'
    };

    turnsList.forEach(function (turn, idx) {
      var pg = turn.pages[turn.activePageIdx] || turn.pages[0];
      if (!pg) return;
      if (idx === 0) {
        if (pg.assistantPreviewText) lastStoryAnsText = pg.assistantPreviewText;
        return;
      }

      var autoCls = classifyUserTurn(pg.promptText || '', lastStoryAnsText, pg.assistantPreviewText || '');
      var manualKind = getManualNatureOverride(pg.promptText || '');
      turn.autoSuggestion = null;

      if (manualKind) {
        var manualMode = mapNatureKindToExportMode(manualKind);
        turn.mode = manualMode;
        turn.userLocked = true;
        turn.uncertain = false;
        turn.skippedAsPatched = (manualMode === 'back_patch');
        pg.included = !turn.skippedAsPatched;
        turn.scanFlaggedBadge = '🏷️ Manual: ' + (kindLabelMap[manualKind] || manualMode);
        if (autoCls.mode !== manualMode) {
          turn.autoSuggestion = {
            mode: autoCls.mode,
            kind: autoCls.kind,
            label: kindLabelMap[autoCls.kind] || autoCls.mode,
            badge: autoCls.badge || '',
            reason: autoCls.reason || ''
          };
        }
      } else if (!turn.userLocked) {
        turn.mode = turn.skippedAsPatched ? 'back_patch' : autoCls.mode;
        turn.uncertain = autoCls.uncertain;
        turn.reason = autoCls.reason;
        turn.skippedAsPatched = (turn.mode === 'back_patch');
        if (turn.skippedAsPatched) pg.included = false;
        turn.scanFlaggedBadge = autoCls.badge || (turn.skippedAsPatched ? '↩️ Back-Patch Turn (Skipped Self)' : '');
      }

      if (turn.mode !== 'back_patch' && pg.assistantPreviewText) {
        lastStoryAnsText = pg.assistantPreviewText;
      }
    });
  }

  function extractCleanUserPromptText(userNode) {
    var clone = userNode.cloneNode(true);
    stripExtensionOverlayNodes(clone);
    var lines = (clone.innerText || '').split(/\r?\n/).map(function (ln) {
      return ln.trim();
    }).filter(function (ln) {
      if (!ln || isPatchMarkerText(ln)) return false;
      if (/^Prompt\s*#\d+/i.test(ln)) return false;
      if (/^<?\s*\d+\s*\/\s*\d+\s*>?$/.test(ln)) return false;
      return true;
    });
    return lines.join('\n').trim();
  }

  function findPaginationInfoForBlock(blk, userNode) {
    var scopes = [
      userNode,
      userNode && userNode.parentElement,
      blk,
      blk && blk.parentElement,
      blk && blk.parentElement && blk.parentElement.parentElement
    ];

    for (var s = 0; s < scopes.length; s++) {
      var scope = scopes[s];
      if (!scope || scope === document.body || scope.getAttribute('data-element-id') === 'chat-space-wrapper') continue;
      if (scope.querySelectorAll('[data-element-id="response-block"]').length > 1) continue;

      var allNodes = scope.querySelectorAll('span, div, p, button');
      for (var i = 0; i < allNodes.length; i++) {
        var elItem = allNodes[i];
        if (elItem.closest('.prose, .markdown-body')) continue;
        var txt = (elItem.innerText || '').replace(/[<>‹›«»]/g, '').trim();
        var m = txt.match(/^(\d+)\s*\/\s*(\d+)$/);
        if (m && Number(m[2]) > 1) {
          var prevBtn = null;
          var nextBtn = null;
          var bar = elItem.parentElement;
          if (bar) {
            var btns = Array.from(bar.querySelectorAll('button')).filter(function (b) {
              var r = b.getBoundingClientRect();
              return r.width > 0 && r.height > 0;
            });
            if (btns.length >= 2) {
              prevBtn = btns[0];
              nextBtn = btns[btns.length - 1];
            }
          }
          return { current: Number(m[1]), total: Number(m[2]), prevBtn: prevBtn, nextBtn: nextBtn };
        }
      }
    }
    return null;
  }

  function extractMessageImagesFromData(msgObj) {
    var urls = [];
    if (!msgObj || typeof msgObj !== 'object') return urls;
    [msgObj.images, msgObj.attachments, msgObj.files].forEach(function (arr) {
      if (!Array.isArray(arr)) return;
      arr.forEach(function (item) {
        var u = typeof item === 'string' ? item : (item && (item.url || item.data || item.src));
        if (u && typeof u === 'string' && (u.indexOf('data:image') === 0 || u.indexOf('http') === 0 || u.indexOf('blob:') === 0)) {
          urls.push(u);
        }
      });
    });
    if (Array.isArray(msgObj.content)) {
      msgObj.content.forEach(function (part) {
        if (part && part.type === 'image_url' && part.image_url && part.image_url.url) urls.push(part.image_url.url);
      });
    }
    return urls;
  }

  function getMsgPlainContent(msgObj) {
    if (!msgObj) return '';
    if (typeof msgObj.content === 'string') return msgObj.content.trim();
    if (Array.isArray(msgObj.content)) {
      return msgObj.content.map(function (p) { return (p && p.type === 'text' && p.text) ? p.text : ''; }).join('\n').trim();
    }
    if (typeof msgObj.text === 'string') return msgObj.text.trim();
    return '';
  }

  /* --- Parse Active DOM Turns Only --- */
  function parseCurrentDOMTurns() {
    var root = document.querySelector('[data-element-id="chat-space-wrapper"]') || document.querySelector('main') || document.body;
    var titleEl = document.querySelector('[data-element-id="chat-title"], h1');
    var sidebarTitle = titleEl ? (titleEl.innerText || '').trim() : document.title.replace(/\s*-\s*TypingMind.*$/i, '').trim();
    sidebarTitle = sidebarTitle.replace(/^\[AI\]\s*/i, '').replace(/^Prompt\s*#\d+\s*[:\-–—]?\s*/i, '').trim() || 'Exported Story';

    var patchedRecords = loadPatchedLedgerForChat();

    var blocks = Array.from(root.querySelectorAll('[data-element-id="response-block"]')).filter(function (blk) {
      if (blk.closest('#' + MODAL_ID + ', #tm-ext-stylelinter-drawer, #tm-ext-threadminer-drawer, #tm-ext-sidedock-panel')) return false;
      var r = blk.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    });

    var domTurns = [];
    var currentTurn = null;

    blocks.forEach(function (blk) {
      var userCandidates = Array.from(blk.querySelectorAll('[data-element-id="user-message"], [data-message-role="user"]'));
      var userNode = userCandidates[userCandidates.length - 1] || null;

      var aiCandidates = Array.from(blk.querySelectorAll('[data-element-id="ai-response"], [data-message-role="assistant"], .prose, .markdown-body')).filter(function (elItem) {
        if (userNode && (userNode === elItem || userNode.contains(elItem) || elItem.contains(userNode))) return false;
        return (elItem.innerText || '').trim().length > 0;
      });
      var aiProseNode = aiCandidates.find(function (elItem) { return elItem.classList.contains('prose') || elItem.classList.contains('markdown-body'); }) || aiCandidates[0] || null;

      var blkImgs = [];
      Array.from(blk.querySelectorAll('img')).forEach(function (im) {
        if (isValidAttachmentImgElement(im) && blkImgs.indexOf(im.src) === -1) blkImgs.push(im.src);
      });

      if (userNode && !aiProseNode) {
        var cleanPrompt = extractCleanUserPromptText(userNode);
        if (!cleanPrompt && !blkImgs.length) return;

        var cls = domTurns.length === 0 ? { mode: 'initial', uncertain: false, reason: 'Opening prompt' } : classifyUserTurn(cleanPrompt);
        var pag = findPaginationInfoForBlock(blk, userNode);
        var activePageNum = pag ? pag.current : 1;
        var totalPages = pag ? pag.total : 1;
        var isBackPatch = cls.mode === 'back_patch' || isAlreadyPatchedQuoteTurn(cleanPrompt, '', blk, patchedRecords);

        var initialPages = [];
        for (var p = 1; p <= totalPages; p++) {
          initialPages.push({
            pageNumber: p,
            totalPages: totalPages,
            loaded: p === activePageNum,
            msgId: '',
            promptText: p === activePageNum ? cleanPrompt : '',
            userImages: p === activePageNum ? blkImgs : [],
            assistantParagraphs: [],
            assistantPreviewText: '',
            assistantImages: [],
            downstreamChain: [],
            included: (p === activePageNum) && !isBackPatch
          });
        }

        currentTurn = {
          id: 'turn-' + domTurns.length,
          activePageIdx: activePageNum - 1,
          domPrevBtn: pag ? pag.prevBtn : null,
          domNextBtn: pag ? pag.nextBtn : null,
          pages: initialPages,
          mode: isBackPatch ? 'back_patch' : cls.mode,
          uncertain: cls.uncertain,
          reason: cls.reason,
          skippedAsPatched: isBackPatch,
          userLocked: false,
          scanFlaggedBadge: isBackPatch ? '↩️ Back-Patch Turn (Skipped Self)' : '',
          branchSourceBadge: '',
          promptExpanded: false,
          promptFolded: false,
          answerExpanded: false,
          answerFolded: false
        };
        domTurns.push(currentTurn);
      } else if (aiProseNode) {
        var richParas = extractRichParagraphsFromElement(aiProseNode);
        var plainPreview = richParas.map(function (p) { return p.runs.map(function (r) { return r.text; }).join(''); }).join('\n');

        if (userNode) {
          var cleanPrompt2 = extractCleanUserPromptText(userNode);
          var cls2 = domTurns.length === 0 ? { mode: 'initial', uncertain: false, reason: 'Opening prompt' } : classifyUserTurn(cleanPrompt2);
          var pag2 = findPaginationInfoForBlock(blk, userNode);
          var activePageNum2 = pag2 ? pag2.current : 1;
          var totalPages2 = pag2 ? pag2.total : 1;
          var isBackPatch2 = cls2.mode === 'back_patch' || isAlreadyPatchedQuoteTurn(cleanPrompt2, plainPreview, blk, patchedRecords);

          var initialPages2 = [];
          for (var p2 = 1; p2 <= totalPages2; p2++) {
            initialPages2.push({
              pageNumber: p2,
              totalPages: totalPages2,
              loaded: p2 === activePageNum2,
              msgId: '',
              promptText: p2 === activePageNum2 ? cleanPrompt2 : '',
              userImages: p2 === activePageNum2 ? blkImgs : [],
              assistantParagraphs: p2 === activePageNum2 ? richParas : [],
              assistantPreviewText: p2 === activePageNum2 ? plainPreview : '',
              assistantImages: [],
              downstreamChain: [],
              included: (p2 === activePageNum2) && !isBackPatch2
            });
          }

          currentTurn = {
            id: 'turn-' + domTurns.length,
            activePageIdx: activePageNum2 - 1,
            domPrevBtn: pag2 ? pag2.prevBtn : null,
            domNextBtn: pag2 ? pag2.nextBtn : null,
            pages: initialPages2,
            mode: isBackPatch2 ? 'back_patch' : cls2.mode,
            uncertain: cls2.uncertain,
            reason: cls2.reason,
            skippedAsPatched: isBackPatch2,
            userLocked: false,
            scanFlaggedBadge: isBackPatch2 ? '↩️ Back-Patch Turn (Skipped Self)' : '',
            branchSourceBadge: '',
            promptExpanded: false,
            promptFolded: false,
            answerExpanded: false,
            answerFolded: false
          };
          domTurns.push(currentTurn);
        } else if (currentTurn) {
          var pg = currentTurn.pages[currentTurn.activePageIdx];
          if (pg) {
            pg.assistantParagraphs = pg.assistantParagraphs.concat(richParas);
            pg.assistantPreviewText = pg.assistantPreviewText ? (pg.assistantPreviewText + '\n' + plainPreview) : plainPreview;
            pg.assistantImages = pg.assistantImages.concat(blkImgs);
            if (!currentTurn.skippedAsPatched && (currentTurn.mode === 'back_patch' || isAlreadyPatchedQuoteTurn(pg.promptText, pg.assistantPreviewText, blk, patchedRecords))) {
              currentTurn.mode = 'back_patch';
              currentTurn.skippedAsPatched = true;
              currentTurn.scanFlaggedBadge = '↩️ Back-Patch Turn (Skipped Self)';
              pg.included = false;
            }
          }
        }
      }
    });

    /* Reconcile same-story rewrites AND saved manual tags from live 🏷️ Tags Mode */
    applyTurnNatureAndOverrides(domTurns);

    var extractedTitle = sidebarTitle;
    if (domTurns.length > 0) {
      var p0 = domTurns[0].pages[domTurns[0].activePageIdx];
      if (p0 && p0.promptText) {
        var lines = p0.promptText.split(/\r?\n+/);
        var firstLn = (lines[0] || '').trim();
        if (firstLn.length > 0 && firstLn.length <= 75 && lines.length > 1) {
          extractedTitle = firstLn;
          p0.promptText = lines.slice(1).join('\n').trim();
        }
      }
    }

    return { title: extractedTitle, turns: domTurns };
  }

  function buildDownstreamTurnsFromMsgId(startUserMsgId, msgList, childrenByParent) {
    if (!startUserMsgId) return [];
    var chain = [];
    var curUserId = startUserMsgId;
    var guard = 0;

    while (curUserId && guard++ < 60) {
      var kidsOfUser = childrenByParent[curUserId] || [];
      var aiMsg = kidsOfUser.find(function (m) { return m && m.role === 'assistant'; }) || kidsOfUser[0];
      if (!aiMsg || !aiMsg.id) break;

      var kidsOfAi = childrenByParent[aiMsg.id] || [];
      var nextUserMsgs = kidsOfAi.filter(function (m) { return m && m.role === 'user'; });
      if (!nextUserMsgs.length) break;

      var primaryNextUser = nextUserMsgs[nextUserMsgs.length - 1];
      var subPages = [];

      nextUserMsgs.forEach(function (uBranch, bIdx) {
        var uText = getMsgPlainContent(uBranch);
        var uKids = childrenByParent[uBranch.id] || [];
        var bAi = uKids.find(function (m) { return m && m.role === 'assistant'; });
        var bAiText = getMsgPlainContent(bAi);
        subPages.push({
          pageNumber: bIdx + 1,
          totalPages: nextUserMsgs.length,
          loaded: true,
          msgId: uBranch.id || '',
          promptText: uText,
          userImages: extractMessageImagesFromData(uBranch),
          assistantParagraphs: parseMarkdownToRichParagraphs(bAiText),
          assistantPreviewText: bAiText,
          assistantImages: extractMessageImagesFromData(bAi),
          downstreamChain: [],
          included: false
        });
      });

      var cls = classifyUserTurn(getMsgPlainContent(primaryNextUser));
      var isBp = cls.mode === 'back_patch';
      chain.push({
        id: 'branch-turn-' + primaryNextUser.id + '-' + guard,
        activePageIdx: subPages.length - 1,
        domPrevBtn: null,
        domNextBtn: null,
        pages: subPages,
        mode: cls.mode,
        uncertain: cls.uncertain,
        reason: cls.reason,
        skippedAsPatched: isBp,
        userLocked: false,
        scanFlaggedBadge: isBp ? '↩️ Back-Patch Turn (Skipped Self)' : '',
        branchSourceBadge: '',
        promptExpanded: false,
        promptFolded: false,
        answerExpanded: false,
        answerFolded: false
      });

      curUserId = primaryNextUser.id;
    }

    return chain;
  }

  function loadThreadWithBranches(callback) {
    var parsed = parseCurrentDOMTurns();
    var domTurns = parsed.turns;

    if (!window.indexedDB || !domTurns.length) {
      callback(parsed);
      return;
    }

    var req = window.indexedDB.open('keyval-store');
    req.onerror = function () { callback(parsed); };
    req.onsuccess = function (e) {
      try {
        var db = e.target.result;
        if (!db.objectStoreNames.contains('keyval')) { callback(parsed); return; }
        var tx = db.transaction('keyval', 'readonly');
        var store = tx.objectStore('keyval');
        var vReq = store.getAll();
        tx.oncomplete = function () {
          var vals = vReq.result || [];
          var firstActivePg = domTurns[0].pages[domTurns[0].activePageIdx] || domTurns[0].pages[0];
          var anchorNeedle = (firstActivePg && firstActivePg.promptText ? firstActivePg.promptText : '').slice(0, 44).toLowerCase();

          var matchedChat = vals.find(function (v) {
            if (!v || typeof v !== 'object') return false;
            var msgList = Array.isArray(v.messages) ? v.messages : (v.messageMap ? Object.values(v.messageMap) : []);
            return msgList.some(function (m) {
              var c = getMsgPlainContent(m);
              return anchorNeedle && c.toLowerCase().indexOf(anchorNeedle) !== -1;
            });
          });

          if (matchedChat) {
            var msgList = Array.isArray(matchedChat.messages)
              ? matchedChat.messages
              : (matchedChat.messageMap ? Object.values(matchedChat.messageMap) : []);

            var childrenByParent = {};
            msgList.forEach(function (m) {
              if (!m || typeof m !== 'object') return;
              var pid = m.parentId || m.parentMessageId || m.parent;
              if (pid) {
                if (!childrenByParent[pid]) childrenByParent[pid] = [];
                childrenByParent[pid].push(m);
              }
            });

            var userMsgs = msgList.filter(function (m) { return m && m.role === 'user'; });
            var byParent = {};
            userMsgs.forEach(function (um, idx) {
              var pid = um.parentId || um.parentMessageId || um.parent || ('root-' + idx);
              if (!byParent[pid]) byParent[pid] = [];
              byParent[pid].push(um);
            });

            domTurns.forEach(function (turn, tIdx) {
              var activePage = turn.pages[turn.activePageIdx] || turn.pages[0];
              var activeNeedle = (activePage.promptText || '').slice(0, 42).toLowerCase();
              if (!activeNeedle) return;

              var siblingGroup = null;
              Object.keys(byParent).forEach(function (pid) {
                if (siblingGroup || byParent[pid].length < 2) return;
                if (byParent[pid].some(function (m) { return getMsgPlainContent(m).toLowerCase().indexOf(activeNeedle) !== -1; })) {
                  siblingGroup = byParent[pid];
                }
              });

              if (!siblingGroup) {
                var hostMsg = userMsgs.find(function (m) { return getMsgPlainContent(m).toLowerCase().indexOf(activeNeedle) !== -1; });
                if (hostMsg && Array.isArray(hostMsg.branches) && hostMsg.branches.length > 1) siblingGroup = hostMsg.branches;
                else if (hostMsg && Array.isArray(hostMsg.versions) && hostMsg.versions.length > 1) siblingGroup = hostMsg.versions;
              }

              if (siblingGroup && siblingGroup.length > 1) {
                var rebuiltPages = [];
                siblingGroup.forEach(function (sibUser, sIdx) {
                  var rawSibPrompt = getMsgPlainContent(sibUser);
                  if (tIdx === 0) {
                    var sLines = rawSibPrompt.split(/\r?\n+/);
                    if (sLines.length > 1 && sLines[0].trim().length <= 75) rawSibPrompt = sLines.slice(1).join('\n').trim();
                  }

                  var downChain = buildDownstreamTurnsFromMsgId(sibUser.id, msgList, childrenByParent);
                  var isCurrentActive = rawSibPrompt.toLowerCase().indexOf(activeNeedle) !== -1;

                  if (isCurrentActive) {
                    activePage.pageNumber = sIdx + 1;
                    activePage.totalPages = siblingGroup.length;
                    activePage.loaded = true;
                    activePage.msgId = sibUser.id || '';
                    if (!activePage.userImages.length) activePage.userImages = extractMessageImagesFromData(sibUser);
                    activePage.downstreamChain = domTurns.slice(tIdx + 1);
                    turn.activePageIdx = sIdx;
                    rebuiltPages.push(activePage);
                  } else {
                    var sibAi = msgList.find(function (m) {
                      return m && m.role === 'assistant' && sibUser.id && (m.parentId === sibUser.id || m.parentMessageId === sibUser.id || m.parent === sibUser.id);
                    });
                    var sibAiText = getMsgPlainContent(sibAi);
                    var sibParas = parseMarkdownToRichParagraphs(sibAiText);
                    rebuiltPages.push({
                      pageNumber: sIdx + 1,
                      totalPages: siblingGroup.length,
                      loaded: true,
                      msgId: sibUser.id || '',
                      promptText: rawSibPrompt,
                      userImages: extractMessageImagesFromData(sibUser),
                      assistantParagraphs: sibParas,
                      assistantPreviewText: sibAiText,
                      assistantImages: extractMessageImagesFromData(sibAi),
                      downstreamChain: downChain,
                      included: false
                    });
                  }
                });
                turn.pages = rebuiltPages;
              }
            });
          }

          callback(parsed);
        };
        tx.onerror = function () { callback(parsed); };
      } catch (err) {
        callback(parsed);
      }
    };
  }

  /* --- Build Export Entries:
     - back_patch: skips ITSELF (prompt + answer), never skips the answer above it
     - retry_fix: appends into previous prompt bracket and skips the answer above it --- */
  function computeExportPlan(turns, syncPreviewWithActivePage) {
    var entries = [];
    var overriddenTurnMap = {};

    (turns || []).forEach(function (t) {
      if (t.mode === 'back_patch' || (t.skippedAsPatched && !t.userLocked)) return;

      var selectedPages = (t.pages || []).filter(function (p) { return p.included && p.loaded !== false; });

      if (syncPreviewWithActivePage && t.pages.length > 1) {
        var viewedPg = t.pages[t.activePageIdx];
        if (viewedPg && viewedPg.loaded !== false && selectedPages.length <= 1) {
          selectedPages = [viewedPg];
        }
      }

      if (!selectedPages.length) return;

      selectedPages.forEach(function (pg, pIdx) {
        var pageTag = pg.totalPages > 1 ? ('Page ' + pg.pageNumber + ' of ' + pg.totalPages) : '';

        if (t.mode === 'retry_fix' && pIdx === 0 && selectedPages.length === 1 && entries.length > 0) {
          var prev = entries[entries.length - 1];
          if (prev.ownerTurnId) overriddenTurnMap[prev.ownerTurnId] = true;
          prev.ownerTurnId = t.id;

          if (pg.promptText && !isPatchMarkerText(pg.promptText)) {
            prev.retryNotes.push({
              text: pg.promptText,
              pageNote: pageTag
            });
          }
          if (pg.assistantParagraphs && pg.assistantParagraphs.length) {
            prev.assistantParagraphs = pg.assistantParagraphs;
          }
          var retryImgs = (pg.userImages || []).concat(pg.assistantImages || []);
          if (retryImgs.length) {
            prev.belowBracketImages = retryImgs;
          }
        } else {
          var isOpeningEntry = entries.length === 0;
          var allPgImgs = (pg.userImages || []).concat(pg.assistantImages || []);
          var topPageImg = isOpeningEntry && allPgImgs.length > 0 ? allPgImgs[0] : null;
          var belowBracketImgs = isOpeningEntry ? allPgImgs.slice(1) : allPgImgs.slice();

          entries.push({
            ownerTurnId: t.id,
            promptText: isPatchMarkerText(pg.promptText) ? '' : (pg.promptText || ''),
            pageNote: pageTag,
            retryNotes: [],
            topPageImage: topPageImg,
            belowBracketImages: belowBracketImgs,
            assistantParagraphs: pg.assistantParagraphs || []
          });
        }
      });
    });

    return { entries: entries, overriddenTurnMap: overriddenTurnMap };
  }

  /* --- XML Escaping & Valid WordprocessingML Schema --- */
  function xmlEscape(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;');
  }

  function buildParagraphFromRunsXml(runs, opts) {
    opts = opts || {};
    var pPr = '<w:pPr>';
    if (typeof opts.outlineLvl === 'number') pPr += '<w:outlineLvl w:val="' + opts.outlineLvl + '"/>';
    if (opts.borderTop || opts.borderBottomDotted) {
      pPr += '<w:pBdr>';
      if (opts.borderTop) pPr += '<w:top w:val="single" w:sz="6" w:space="4" w:color="888888"/>';
      if (opts.borderBottomDotted) pPr += '<w:bottom w:val="dotted" w:sz="6" w:space="4" w:color="888888"/>';
      pPr += '</w:pBdr>';
    }
    pPr += '<w:spacing w:before="0" w:after="100" w:line="211" w:lineRule="auto"/>';
    pPr += '</w:pPr>';

    var fontSz = opts.fontSizeHalfPts || (opts.isPrompt ? 20 : 22);

    var runsXml = '';
    (runs || []).forEach(function (run) {
      if (!run || !run.text || isPatchMarkerText(run.text)) return;
      var isBold = opts.isPrompt ? !!run.bold : (!!opts.bold || !!run.bold);
      var isItalic = opts.isPrompt ? true : !!run.italic;
      var isUnderline = !!run.underline;

      var rPr = '<w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/>';
      if (isBold) rPr += '<w:b/><w:bCs/>';
      if (isItalic) rPr += '<w:i/><w:iCs/>';
      if (isUnderline) rPr += '<w:u w:val="single"/>';
      rPr += '<w:sz w:val="' + fontSz + '"/><w:szCs w:val="' + fontSz + '"/>';
      rPr += '</w:rPr>';

      runsXml += '<w:r>' + rPr + '<w:t xml:space="preserve">' + xmlEscape(run.text) + '</w:t></w:r>';
    });

    if (!runsXml) {
      runsXml = '<w:r><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/><w:sz w:val="' + fontSz + '"/><w:szCs w:val="' + fontSz + '"/></w:rPr><w:t xml:space="preserve"></w:t></w:r>';
    }

    return '<w:p>' + pPr + runsXml + '</w:p>';
  }

  function buildPlainParagraphXml(text, opts) {
    return buildParagraphFromRunsXml([{ text: String(text || ''), bold: !!(opts && opts.bold), italic: !!(opts && opts.italic) }], opts);
  }

  function buildImageParagraphXml(rId, docPrId, widthEmu, heightEmu) {
    var safeW = Math.max(100000, Math.round(Number(widthEmu) || CONTENT_W_EMU));
    var safeH = Math.max(100000, Math.round(Number(heightEmu) || CONTENT_W_EMU));
    return [
      '<w:p>',
      '<w:pPr><w:spacing w:before="0" w:after="100" w:line="211" w:lineRule="auto"/></w:pPr>',
      '<w:r><w:drawing>',
      '<wp:inline distT="0" distB="0" distL="0" distR="0">',
      '<wp:extent cx="' + safeW + '" cy="' + safeH + '"/>',
      '<wp:effectExtent l="0" t="0" r="0" b="0"/>',
      '<wp:docPr id="' + docPrId + '" name="Picture ' + docPrId + '"/>',
      '<wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr>',
      '<a:graphic>',
      '<a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">',
      '<pic:pic>',
      '<pic:nvPicPr><pic:cNvPr id="' + docPrId + '" name="Image ' + docPrId + '"/><pic:cNvPicPr/></pic:nvPicPr>',
      '<pic:blipFill><a:blip r:embed="' + rId + '"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>',
      '<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="' + safeW + '" cy="' + safeH + '"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>',
      '</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>'
    ].join('');
  }

  function buildBodyInnerXmlFromEntries(docTitle, entries, resolvedImagesMap, startDocPrId, startRelNum, isAppend) {
    var xmlParts = [];
    var relsXmlParts = [];
    var nextDocPr = startDocPrId;
    var nextRel = startRelNum;
    var mediaFiles = {};

    function appendImageXml(srcUrl) {
      var asset = resolvedImagesMap[srcUrl];
      if (!asset || !asset.bytes || asset.bytes.length < 80) return;
      var rId = 'rId' + (nextRel++);
      var mediaPath = 'word/media/image' + nextDocPr + '.png';
      var relTarget = 'media/image' + nextDocPr + '.png';
      var scaledHeightEmu = Math.round(CONTENT_W_EMU * (asset.height / Math.max(1, asset.width)));

      mediaFiles[mediaPath] = asset.bytes;
      relsXmlParts.push('<Relationship Id="' + rId + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="' + relTarget + '"/>');
      xmlParts.push(buildImageParagraphXml(rId, nextDocPr++, CONTENT_W_EMU, scaledHeightEmu));
    }

    if (!isAppend && entries.length > 0 && entries[0].topPageImage) {
      appendImageXml(entries[0].topPageImage);
    }

    if (!isAppend && docTitle) {
      xmlParts.push(buildPlainParagraphXml(docTitle, { bold: true, italic: false, fontSizeHalfPts: 26, outlineLvl: 0 }));
    }

    entries.forEach(function (entry, eIdx) {
      if (isAppend && eIdx === 0 && entry.topPageImage) {
        appendImageXml(entry.topPageImage);
      }

      var promptParas = [];
      if (entry.pageNote) promptParas.push({ text: '[' + entry.pageNote + ']', isFirstLine: true });
      if (entry.promptText) {
        entry.promptText.split(/\r?\n+/).forEach(function (ln) {
          if (ln.trim() && !isPatchMarkerText(ln.trim())) promptParas.push({ text: ln.trim(), isFirstLine: promptParas.length === 0 });
        });
      }
      entry.retryNotes.forEach(function (rn) {
        promptParas.push({ text: '———', isFirstLine: false });
        var prefix = rn.pageNote ? ('[' + rn.pageNote + '] ') : '';
        (prefix + rn.text).split(/\r?\n+/).forEach(function (ln) {
          if (ln.trim() && !isPatchMarkerText(ln.trim())) promptParas.push({ text: ln.trim(), isFirstLine: false });
        });
      });

      promptParas.forEach(function (pp, idx) {
        var isLast = idx === promptParas.length - 1;
        xmlParts.push(buildPlainParagraphXml(pp.text, {
          italic: true,
          bold: false,
          isPrompt: true,
          outlineLvl: pp.isFirstLine ? 1 : undefined,
          borderTop: idx === 0,
          borderBottomDotted: isLast
        }));
      });

      (entry.belowBracketImages || []).forEach(function (srcUrl) {
        appendImageXml(srcUrl);
      });

      (entry.assistantParagraphs || []).forEach(function (paraObj) {
        xmlParts.push(buildParagraphFromRunsXml(paraObj.runs, {
          isPrompt: false,
          bold: !!paraObj.isHeading,
          outlineLvl: paraObj.isHeading ? 1 : undefined
        }));
      });
    });

    return { bodyXml: xmlParts.join(''), relsXml: relsXmlParts.join(''), mediaFiles: mediaFiles };
  }

  function exportToDocx(docTitle, entries, existingFileObj) {
    var allImageUrls = [];
    entries.forEach(function (e) {
      if (e.topPageImage && allImageUrls.indexOf(e.topPageImage) === -1) allImageUrls.push(e.topPageImage);
      (e.belowBracketImages || []).forEach(function (u) { if (allImageUrls.indexOf(u) === -1) allImageUrls.push(u); });
    });

    var resolvedImagesMap = {};
    return Promise.all(allImageUrls.map(function (u) {
      return resolveImageAsset(u).then(function (asset) { if (asset) resolvedImagesMap[u] = asset; });
    })).then(function () {
      if (existingFileObj) {
        return existingFileObj.arrayBuffer().then(readZipFiles).then(function (zipFiles) {
          var docXml = utf8BytesToStr(zipFiles['word/document.xml'] || new Uint8Array());
          var relsXml = utf8BytesToStr(zipFiles['word/_rels/document.xml.rels'] || new Uint8Array());
          var typesXml = utf8BytesToStr(zipFiles['[Content_Types].xml'] || new Uint8Array());

          var maxRel = 10;
          (relsXml.match(/Id="rId(\d+)"/g) || []).forEach(function (m) {
            var n = Number(m.replace(/\D/g, ''));
            if (n >= maxRel) maxRel = n + 1;
          });

          var built = buildBodyInnerXmlFromEntries(docTitle, entries, resolvedImagesMap, Date.now() % 100000, maxRel, true);
          var sectIdx = docXml.lastIndexOf('<w:sectPr');
          var updatedDocXml = sectIdx !== -1 ? (docXml.slice(0, sectIdx) + built.bodyXml + docXml.slice(sectIdx)) : docXml.replace('</w:body>', built.bodyXml + '</w:body>');
          var updatedRelsXml = relsXml.replace('</Relationships>', built.relsXml + '</Relationships>');
          var updatedTypesXml = typesXml;
          if (updatedTypesXml.indexOf('Extension="png"') === -1) updatedTypesXml = updatedTypesXml.replace('</Types>', '<Default Extension="png" ContentType="image/png"/></Types>');

          zipFiles['word/document.xml'] = strToUtf8Bytes(updatedDocXml);
          zipFiles['word/_rels/document.xml.rels'] = strToUtf8Bytes(updatedRelsXml);
          zipFiles['[Content_Types].xml'] = strToUtf8Bytes(updatedTypesXml);
          Object.keys(built.mediaFiles).forEach(function (mp) { zipFiles[mp] = built.mediaFiles[mp]; });
          return buildZipBlob(zipFiles);
        });
      }

      var builtNew = buildBodyInnerXmlFromEntries(docTitle, entries, resolvedImagesMap, 1, 2, false);
      var sectPr = '<w:sectPr><w:pgSz w:w="' + PAGE_W_TWIPS + '" w:h="' + PAGE_H_TWIPS + '"/><w:pgMar w:top="' + MARGIN_TWIPS + '" w:right="' + MARGIN_TWIPS + '" w:bottom="' + MARGIN_TWIPS + '" w:left="' + MARGIN_TWIPS + '" w:header="0" w:footer="0" w:gutter="0"/></w:sectPr>';
      var documentXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">' +
        '<w:body>' + builtNew.bodyXml + sectPr + '</w:body></w:document>';

      var stylesXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
        '<w:docDefaults>' +
        '<w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/><w:sz w:val="22"/><w:szCs w:val="22"/></w:rPr></w:rPrDefault>' +
        '<w:pPrDefault><w:pPr><w:spacing w:before="0" w:after="100" w:line="211" w:lineRule="auto"/></w:pPr></w:pPrDefault>' +
        '</w:docDefaults>' +
        '<w:style w:type="paragraph" w:default="1" w:styleId="Normal">' +
        '<w:name w:val="Normal"/>' +
        '<w:qFormat/>' +
        '</w:style>' +
        '</w:styles>';

      var docRelsXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' + builtNew.relsXml + '</Relationships>';
      var rootRelsXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>';
      var contentTypesXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>';

      var zipMap = { '[Content_Types].xml': strToUtf8Bytes(contentTypesXml), '_rels/.rels': strToUtf8Bytes(rootRelsXml), 'word/document.xml': strToUtf8Bytes(documentXml), 'word/styles.xml': strToUtf8Bytes(stylesXml), 'word/_rels/document.xml.rels': strToUtf8Bytes(docRelsXml) };
      Object.keys(builtNew.mediaFiles).forEach(function (mp) { zipMap[mp] = builtNew.mediaFiles[mp]; });
      return buildZipBlob(zipMap);
    });
  }

  /* --- Stylesheet --- */
  var css = [
    '#' + BTN_ID + ' { position: fixed; top: 10px; right: 170px; height: 32px; padding: 0 10px; border-radius: 8px; background: #18181b; border: 1px solid rgba(56, 189, 248, 0.35); color: #7dd3fc; font-size: 11.5px; font-weight: 600; cursor: pointer; display: inline-flex; align-items: center; gap: 5px; z-index: 62; transition: background-color 0.15s, border-color 0.15s; white-space: nowrap; }',
    '#' + BTN_ID + ':hover { background: #27272a; border-color: rgba(56, 189, 248, 0.65); }',
    '#' + MODAL_ID + ' { position: fixed; inset: 0; z-index: 10005; background: rgba(0,0,0,0.72); display: flex; align-items: center; justify-content: center; padding: 14px; }',
    '.tm-dx-dialog { width: 1380px; max-width: 97vw; height: 90vh; background: #18181b; border: 1px solid rgba(255,255,255,0.2); border-radius: 12px; display: flex; flex-direction: column; overflow: hidden; color: #e4e4e7; box-shadow: 0 16px 44px rgba(0,0,0,0.78); }',
    '.tm-dx-head { display: flex; align-items: center; justify-content: space-between; padding: 10px 16px; background: rgba(255,255,255,0.04); border-bottom: 1px solid rgba(255,255,255,0.1); font-weight: 700; font-size: 13.5px; }',
    '.tm-dx-split { display: grid; grid-template-columns: 1fr 1.25fr; gap: 14px; padding: 12px 16px; flex: 1 1 auto; overflow: hidden; }',
    '.tm-dx-col { display: flex; flex-direction: column; gap: 8px; overflow-y: auto; padding-right: 4px; }',
    '.tm-dx-card { background: #111113; border: 1px solid rgba(255,255,255,0.1); border-radius: 8px; padding: 8px 10px; display: flex; flex-direction: column; gap: 5px; }',
    '.tm-dx-card.uncertain { border-color: rgba(251, 191, 36, 0.65); background: rgba(245, 158, 11, 0.06); }',
    '.tm-dx-card.branch-child { border-left: 3px solid #34d399; }',
    '.tm-dx-pill-group { display: inline-flex; align-items: center; gap: 4px; flex-wrap: wrap; }',
    '.tm-dx-pill { padding: 3px 8px; border-radius: 999px; border: 1px solid rgba(255,255,255,0.16); background: #27272a; color: #a1a1aa; font-size: 10.5px; font-weight: 600; cursor: pointer; user-select: none; transition: all 0.14s; }',
    '.tm-dx-pill:hover { color: #f4f4f5; background: #3f3f46; }',
    '.tm-dx-pill.active-sky { background: rgba(56, 189, 248, 0.18); border-color: rgba(56, 189, 248, 0.55); color: #7dd3fc; }',
    '.tm-dx-pill.active-violet { background: rgba(167, 139, 250, 0.2); border-color: rgba(167, 139, 250, 0.55); color: #c4b5fd; }',
    '.tm-dx-pill.active-emerald { background: rgba(52, 211, 153, 0.18); border-color: rgba(52, 211, 153, 0.5); color: #6ee7b7; }',
    '.tm-dx-pill.active-amber { background: rgba(245, 158, 11, 0.22); border-color: rgba(251, 191, 36, 0.6); color: #fcd34d; }',
    '.tm-dx-skipped-badge { display: inline-flex; align-items: center; gap: 4px; padding: 2px 7px; border-radius: 5px; background: rgba(245, 158, 11, 0.14); border: 1px solid rgba(251, 191, 36, 0.42); color: #fcd34d; font-size: 10px; font-weight: 700; }',
    '.tm-dx-branch-badge { display: inline-flex; align-items: center; gap: 4px; padding: 2px 7px; border-radius: 5px; background: rgba(52, 211, 153, 0.14); border: 1px solid rgba(52, 211, 153, 0.42); color: #6ee7b7; font-size: 10px; font-weight: 700; }',
    '.tm-dx-scan-banner { padding: 6px 9px; border-radius: 7px; background: rgba(167, 139, 250, 0.12); border: 1px solid rgba(167, 139, 250, 0.42); color: #c4b5fd; font-size: 11px; font-weight: 600; }',
    '.tm-dx-page-bar { display: inline-flex; align-items: center; gap: 5px; padding: 2px 8px; border-radius: 6px; background: rgba(56, 189, 248, 0.16); border: 1px solid rgba(56, 189, 248, 0.45); color: #7dd3fc; font-size: 11px; font-weight: 700; }',
    '.tm-dx-page-arrow { background: transparent; border: none; color: #7dd3fc; cursor: pointer; font-weight: 700; padding: 0 5px; font-size: 12px; }',
    '.tm-dx-page-arrow:hover { color: #fff; }',
    '.tm-dx-tree-prompt { background: #18181b; border: 1px solid rgba(255,255,255,0.09); border-radius: 6px; padding: 5px 8px; display: flex; flex-direction: column; gap: 4px; }',
    '.tm-dx-tree-answer-branch { margin-left: 14px; padding-left: 10px; border-left: 2px solid rgba(56, 189, 248, 0.32); display: flex; flex-direction: column; gap: 4px; }',
    '.tm-dx-tree-answer-box { background: #16161a; border: 1px solid rgba(255,255,255,0.08); border-radius: 6px; padding: 5px 8px; display: flex; flex-direction: column; gap: 4px; }',
    '.tm-dx-tree-answer-box.skipped { opacity: 0.55; border-style: dashed; border-color: rgba(251, 191, 36, 0.4); }',
    '.tm-dx-subhead { display: flex; align-items: center; justify-content: space-between; font-size: 10.5px; font-weight: 700; color: #94a3b8; gap: 6px; flex-wrap: wrap; }',
    '.tm-dx-mini-toggle { background: transparent; border: 1px solid rgba(255,255,255,0.14); color: #7dd3fc; border-radius: 4px; padding: 1px 6px; font-size: 10px; font-weight: 600; cursor: pointer; }',
    '.tm-dx-mini-toggle:hover { background: rgba(56, 189, 248, 0.14); }',
    '.tm-dx-4line { display: -webkit-box; -webkit-line-clamp: 4; -webkit-box-orient: vertical; overflow: hidden; }',
    '.tm-dx-7line { display: -webkit-box; -webkit-line-clamp: 7; -webkit-box-orient: vertical; overflow: hidden; }',
    '.tm-dx-thread-prompt { font-style: italic; font-size: 11.5px; line-height: 1.32; color: #d4d4d8; border-top: 1px solid rgba(255,255,255,0.22); border-bottom: 1px dotted rgba(255,255,255,0.22); padding: 3px 5px; }',
    '.tm-dx-thread-resp { font-size: 12px; color: #e4e4e7; line-height: 1.34; }',
    '.tm-dx-input { padding: 5px 8px; border-radius: 6px; border: 1px solid rgba(255,255,255,0.2); background: #111113; color: #e4e4e7; font-size: 11.5px; font-family: inherit; }',
    '.tm-dx-btn { padding: 5px 10px; border-radius: 7px; border: 1px solid rgba(255,255,255,0.18); background: #27272a; color: #f4f4f5; font-size: 11px; font-weight: 600; cursor: pointer; }',
    '.tm-dx-btn:hover { background: #3f3f46; }',
    '.tm-dx-btn.primary { background: rgba(56, 189, 248, 0.2); border-color: rgba(56, 189, 248, 0.55); color: #7dd3fc; }',
    '.tm-dx-btn.primary:hover { background: rgba(56, 189, 248, 0.32); }',
    '.tm-dx-btn.violet { background: rgba(167, 139, 250, 0.16); border-color: rgba(167, 139, 250, 0.5); color: #c4b5fd; }',
    '.tm-dx-btn.violet:hover { background: rgba(167, 139, 250, 0.28); }',
    '.tm-dx-paper { background: #ffffff; color: #111827; font-family: Calibri, "Segoe UI", sans-serif; font-size: 10.5pt; line-height: 1.06; padding: 14px 18px; border-radius: 4px; box-shadow: 0 4px 18px rgba(0,0,0,0.45); max-width: 680px; width: 100%; margin: 0 auto; box-sizing: border-box; }',
    '.tm-dx-paper-prompt { font-style: italic; font-size: 9.5pt; line-height: 1.05; border-top: 1px solid #888; border-bottom: 1px dotted #888; padding: 4px 0; margin: 5px 0 6px 0; }',
    '.tm-dx-paper-p { margin: 0 0 3.5pt 0; white-space: pre-wrap; font-style: normal; font-weight: 400; text-align: left; }',
    '.tm-dx-paper-prompt .tm-dx-paper-p { font-style: italic; }',
    '.tm-dx-paper-img { width: 100%; height: auto; display: block; margin: 5px 0; border-radius: 2px; }'
  ].join('\n');

  function ensureStyle() {
    if (!document.head || document.getElementById(STYLE_ID)) return;
    document.head.appendChild(el('style', { id: STYLE_ID, text: css }));
  }

  function positionTopRightButton() {
    var btn = document.getElementById(BTN_ID);
    if (!btn) return;
    if (window.innerWidth < 900) { btn.style.display = 'none'; return; }
    btn.style.display = 'inline-flex';

    var chapBtn = document.querySelector('#tm-ext-chapter-nav-btn, button[title*="Chapter"], button[aria-label*="Chapter"]');
    if (!chapBtn) {
      var allBtns = document.querySelectorAll('button');
      for (var i = 0; i < allBtns.length; i++) {
        var r = allBtns[i].getBoundingClientRect();
        if (r.top >= 0 && r.top < 54 && r.right > window.innerWidth - 260 && /chapter|toc|outline/i.test(allBtns[i].innerText + ' ' + (allBtns[i].title || ''))) {
          chapBtn = allBtns[i];
          break;
        }
      }
    }

    if (chapBtn) {
      var cr = chapBtn.getBoundingClientRect();
      if (cr.width > 0 && cr.height > 0) {
        var w = btn.offsetWidth || 84;
        btn.style.top = Math.round(cr.top + (cr.height - 32) / 2) + 'px';
        btn.style.left = Math.max(260, Math.round(cr.left - w - 8)) + 'px';
        btn.style.right = 'auto';
        return;
      }
    }
    btn.style.top = '10px';
    btn.style.right = '155px';
    btn.style.left = 'auto';
  }

  function openExportManagerModal() {
    var existing = document.getElementById(MODAL_ID);
    if (existing) existing.remove();

    loadThreadWithBranches(function (extracted) {
      var titleInput = el('input', { className: 'tm-dx-input', style: { flex: '1' }, value: '[AI] ' + extracted.title, onInput: function () { renderPreviewOnly(); } });
      var appendFileObj = null;
      var syncPreviewAndFollowBranch = true;
      var scanStatusMsg = '';

      var fileInput = el('input', { type: 'file', accept: '.docx', style: { display: 'none' }, onChange: function () {
        appendFileObj = (fileInput.files && fileInput.files[0]) || null;
        appendLabel.textContent = appendFileObj ? ('Appending to: ' + appendFileObj.name) : 'Mode: Create New .docx (15cm × 42cm, 0.5cm margins)';
        renderManagerBody();
      } });
      var appendLabel = el('span', { style: { fontSize: '11.5px', color: '#94a3b8' }, text: 'Mode: Create New .docx (15cm × 42cm, 0.5cm margins)' });

      var turnsListCol = el('div', { className: 'tm-dx-col' });
      var previewCol = el('div', { className: 'tm-dx-col' });

      function runRetryMergeScan() {
        var newlyFlaggedCount = 0;
        var backPatchCount = 0;
        var preservedManualCount = 0;

        extracted.turns.forEach(function (turn, idx) {
          if (idx === 0) return;
          var activePg = turn.pages[turn.activePageIdx] || turn.pages[0];
          var cls = classifyUserTurn(activePg ? activePg.promptText : '');

          if (turn.userLocked) {
            preservedManualCount++;
            if (cls.mode === 'retry_fix' && turn.mode === 'followup') {
              turn.scanFlaggedBadge = '💡 Scan: Retry Candidate (Kept as New Entry)';
            } else {
              turn.scanFlaggedBadge = '';
            }
            return;
          }

          turn.mode = cls.mode;
          turn.uncertain = cls.uncertain;
          turn.reason = cls.reason;
          if (cls.mode === 'back_patch') {
            backPatchCount++;
            turn.skippedAsPatched = true;
            if (activePg) activePg.included = false;
            turn.scanFlaggedBadge = '↩️ Back-Patch Turn (Skipped Self)';
          } else if (cls.mode === 'retry_fix') {
            newlyFlaggedCount++;
            turn.skippedAsPatched = false;
            turn.scanFlaggedBadge = cls.isSelfAudit
              ? '🔍 Self-Audit Retry'
              : (cls.uncertain ? '⚠️ Scan: Possible Appended Retry' : '🔀 Scan: Auto-Flagged Appended Retry');
          } else if (cls.isAlternatePlot) {
            turn.skippedAsPatched = false;
            turn.scanFlaggedBadge = '🔀 Alternate Plot (Confirm?)';
          } else {
            turn.skippedAsPatched = false;
            turn.scanFlaggedBadge = '';
          }
        });

        var planAfter = computeExportPlan(extracted.turns, syncPreviewAndFollowBranch);
        var skippedAnswersCount = Object.keys(planAfter.overriddenTurnMap).length;
        scanStatusMsg = '🔍 Scan complete: ' + newlyFlaggedCount + ' appended retry(s) • ' + backPatchCount + ' back-patch turn(s) skipped • ' + skippedAnswersCount + ' superseded answer(s) skipped' + (preservedManualCount ? (' • ' + preservedManualCount + ' manual choice(s) preserved') : '') + '.';
        renderManagerBody();
      }

      function renderPreviewOnly() {
        previewCol.innerHTML = '';
        var plan = computeExportPlan(extracted.turns, syncPreviewAndFollowBranch);
        var compiled = plan.entries;
        var paper = el('div', { className: 'tm-dx-paper' });
        var cleanDocTitle = titleInput.value.replace(/^\[AI\]\s*/i, '').replace(/\.docx$/i, '').trim();

        if (!appendFileObj && compiled.length > 0 && compiled[0].topPageImage) {
          paper.appendChild(el('img', { className: 'tm-dx-paper-img', src: compiled[0].topPageImage }));
        }

        if (!appendFileObj && cleanDocTitle) {
          paper.appendChild(el('p', { className: 'tm-dx-paper-p', style: { fontWeight: '700', fontSize: '12.5pt' }, text: cleanDocTitle }));
        }

        compiled.forEach(function (entry, eIdx) {
          if (appendFileObj && eIdx === 0 && entry.topPageImage) {
            paper.appendChild(el('img', { className: 'tm-dx-paper-img', src: entry.topPageImage }));
          }

          var bracketBox = el('div', { className: 'tm-dx-paper-prompt' });
          if (entry.pageNote) bracketBox.appendChild(el('p', { className: 'tm-dx-paper-p', text: '[' + entry.pageNote + ']' }));
          if (entry.promptText) bracketBox.appendChild(el('p', { className: 'tm-dx-paper-p', text: entry.promptText }));
          entry.retryNotes.forEach(function (rn) {
            bracketBox.appendChild(el('p', { className: 'tm-dx-paper-p', text: '———' }));
            bracketBox.appendChild(el('p', { className: 'tm-dx-paper-p', text: (rn.pageNote ? '[' + rn.pageNote + '] ' : '') + rn.text }));
          });
          if (bracketBox.childNodes.length) paper.appendChild(bracketBox);

          (entry.belowBracketImages || []).forEach(function (srcUrl) {
            paper.appendChild(el('img', { className: 'tm-dx-paper-img', src: srcUrl }));
          });

          (entry.assistantParagraphs || []).forEach(function (paraObj) {
            var pEl = el('p', { className: 'tm-dx-paper-p' });
            paraObj.runs.forEach(function (r) {
              var span = el('span', { text: r.text });
              if (r.bold || paraObj.isHeading) span.style.fontWeight = '700';
              if (r.italic) span.style.fontStyle = 'italic';
              if (r.underline) span.style.textDecoration = 'underline';
              pEl.appendChild(span);
            });
            paper.appendChild(pEl);
          });
        });

        previewCol.appendChild(el('strong', { style: { fontSize: '12px' }, text: 'Live Document Preview' + (syncPreviewAndFollowBranch ? ' (Synced to Active Page View)' : ' (Locked to Checked Pages)') }));
        previewCol.appendChild(paper);
      }

      function applyPageSwitch(turnIdx, nextIdx) {
        var turn = extracted.turns[turnIdx];
        if (!turn) return;
        turn.activePageIdx = nextIdx;
        var viewedPg = turn.pages[nextIdx];

        if (turnIdx > 0 && viewedPg) {
          applyTurnNatureAndOverrides(extracted.turns);
        }

        if (syncPreviewAndFollowBranch && viewedPg && Array.isArray(viewedPg.downstreamChain) && viewedPg.downstreamChain.length > 0) {
          var prefixTurns = extracted.turns.slice(0, turnIdx + 1);
          var taggedDownstream = viewedPg.downstreamChain.map(function (dt) {
            if (!dt.branchSourceBadge) {
              dt.branchSourceBadge = '🌿 Downstream of Page ' + viewedPg.pageNumber;
            }
            return dt;
          });
          extracted.turns = prefixTurns.concat(taggedDownstream);
        }
        renderManagerBody();
      }

      function stepTurnPage(turnIdx, dir) {
        var turn = extracted.turns[turnIdx];
        if (!turn || turn.pages.length <= 1) return;
        var nextIdx = (turn.activePageIdx + dir + turn.pages.length) % turn.pages.length;

        if (turn.pages[nextIdx] && turn.pages[nextIdx].loaded) {
          applyPageSwitch(turnIdx, nextIdx);
          return;
        }

        var nativeBtn = dir < 0 ? turn.domPrevBtn : turn.domNextBtn;
        if (!nativeBtn) {
          applyPageSwitch(turnIdx, nextIdx);
          return;
        }

        nativeBtn.click();
        setTimeout(function () {
          var fresh = parseCurrentDOMTurns();
          var freshTurn = fresh.turns[turnIdx];
          if (freshTurn) {
            var freshActivePg = freshTurn.pages[freshTurn.activePageIdx];
            if (freshActivePg) {
              var targetSlot = turn.pages[freshTurn.activePageIdx] || turn.pages[nextIdx];
              if (targetSlot) {
                targetSlot.promptText = freshActivePg.promptText;
                targetSlot.userImages = freshActivePg.userImages;
                targetSlot.assistantParagraphs = freshActivePg.assistantParagraphs;
                targetSlot.assistantPreviewText = freshActivePg.assistantPreviewText;
                targetSlot.assistantImages = freshActivePg.assistantImages;
                targetSlot.downstreamChain = fresh.turns.slice(turnIdx + 1);
                targetSlot.loaded = true;
              }
              turn.domPrevBtn = freshTurn.domPrevBtn;
              turn.domNextBtn = freshTurn.domNextBtn;
              applyPageSwitch(turnIdx, freshTurn.activePageIdx);
              return;
            }
          }
          applyPageSwitch(turnIdx, nextIdx);
        }, 220);
      }

      function renderManagerBody() {
        var prevScroll = turnsListCol.scrollTop;
        turnsListCol.innerHTML = '';

        var plan = computeExportPlan(extracted.turns, syncPreviewAndFollowBranch);
        var overriddenTurnMap = plan.overriddenTurnMap;

        turnsListCol.appendChild(el('div', { className: 'tm-dx-card' }, [
          el('div', { style: { display: 'flex', gap: '6px', alignItems: 'center' } }, [
            el('strong', { style: { fontSize: '12px' }, text: 'Title / File:' }),
            titleInput
          ]),
          el('div', { style: { display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' } }, [
            appendLabel,
            el('button', { type: 'button', className: 'tm-dx-btn', text: '📂 Append to Existing .docx...', onClick: function () { fileInput.click(); } }),
            appendFileObj ? el('button', { type: 'button', className: 'tm-dx-btn', text: 'Reset to New File', onClick: function () { appendFileObj = null; appendLabel.textContent = 'Mode: Create New .docx (15cm × 42cm, 0.5cm margins)'; renderManagerBody(); } }) : null
          ]),
          fileInput
        ]));

        turnsListCol.appendChild(el('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '4px' } }, [
          el('div', { style: { display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' } }, [
            el('strong', { style: { fontSize: '12px' }, text: 'Thread Tree (' + extracted.turns.length + ')' }),
            el('button', {
              type: 'button',
              className: 'tm-dx-btn violet',
              title: 'Scan for retry/description fixes and flag skipped answers without overriding your manual pill clicks',
              text: '🔍 Scan Retry Merges',
              onClick: function () { runRetryMergeScan(); }
            }),
            el('span', {
              className: 'tm-dx-pill' + (syncPreviewAndFollowBranch ? ' active-emerald' : ''),
              title: 'When ON, switching pages updates the live preview and shows downstream turns attached to that page',
              text: syncPreviewAndFollowBranch ? '🔗 Sync Preview & Follow Branch: ON' : '🔒 Sync Preview & Follow Branch: OFF',
              onClick: function () {
                syncPreviewAndFollowBranch = !syncPreviewAndFollowBranch;
                renderManagerBody();
              }
            })
          ]),
          el('div', { style: { display: 'flex', gap: '4px' } }, [
            el('button', { type: 'button', className: 'tm-dx-btn', text: 'Fold All', onClick: function () { extracted.turns.forEach(function (t) { t.promptFolded = true; t.answerFolded = true; }); renderManagerBody(); } }),
            el('button', { type: 'button', className: 'tm-dx-btn', text: 'Default (4L / 7L)', onClick: function () { extracted.turns.forEach(function (t) { t.promptFolded = false; t.answerFolded = false; t.promptExpanded = false; t.answerExpanded = false; }); renderManagerBody(); } }),
            el('button', { type: 'button', className: 'tm-dx-btn', text: 'Show Full All', onClick: function () { extracted.turns.forEach(function (t) { t.promptFolded = false; t.answerFolded = false; t.promptExpanded = true; t.answerExpanded = true; }); renderManagerBody(); } })
          ])
        ]));

        if (scanStatusMsg) {
          turnsListCol.appendChild(el('div', { className: 'tm-dx-scan-banner', text: scanStatusMsg }));
        }

        extracted.turns.forEach(function (turn, idx) {
          var activePage = turn.pages[turn.activePageIdx] || turn.pages[0];
          var anyPageIncluded = turn.pages.some(function (p) { return p.included; });
          var isAnswerOverridden = !!overriddenTurnMap[turn.id];
          var isTurnSkippedSelf = turn.mode === 'back_patch' || (!!turn.skippedAsPatched && !turn.userLocked);
          var totalImgs = (activePage.userImages.length + activePage.assistantImages.length);

          var pageCb = el('input', { type: 'checkbox', title: 'Include/exclude this page in export', onChange: function () {
            turn.userLocked = true;
            if (pageCb.checked) {
              turn.skippedAsPatched = false;
              if (turn.mode === 'back_patch') turn.mode = 'followup';
            }
            activePage.included = pageCb.checked;
            renderManagerBody();
          } });
          pageCb.checked = !!activePage.included && !isTurnSkippedSelf;

          var headerLeft = [pageCb];

          if (turn.pages.length > 1) {
            var includedPagesCount = turn.pages.filter(function (p) { return p.included; }).length;
            headerLeft.push(el('span', { className: 'tm-dx-page-bar' }, [
              el('button', { type: 'button', className: 'tm-dx-page-arrow', title: 'Previous Page', text: '◀', onClick: function () {
                stepTurnPage(idx, -1);
              } }),
              el('span', { text: 'Page ' + activePage.pageNumber + ' / ' + turn.pages.length + (includedPagesCount > 1 ? ' (' + includedPagesCount + ' selected)' : '') }),
              el('button', { type: 'button', className: 'tm-dx-page-arrow', title: 'Next Page', text: '▶', onClick: function () {
                stepTurnPage(idx, 1);
              } })
            ]));

            if (!activePage.included) {
              headerLeft.push(el('span', {
                className: 'tm-dx-pill active-sky',
                title: 'Switch export selection to Page ' + activePage.pageNumber + ' branch while preserving retry/override rules',
                text: '⇄ Select Page ' + activePage.pageNumber + ' Branch',
                onClick: function () {
                  turn.pages.forEach(function (p, pi) { p.included = (pi === turn.activePageIdx); });
                  if (Array.isArray(activePage.downstreamChain) && activePage.downstreamChain.length > 0) {
                    var prefixTurns = extracted.turns.slice(0, idx + 1);
                    var smartDownstream = activePage.downstreamChain.map(function (dt) {
                      var dp = dt.pages[dt.activePageIdx] || dt.pages[0];
                      if (dp) {
                        var freshCls = classifyUserTurn(dp.promptText);
                        if (!dt.userLocked) dt.mode = freshCls.mode;
                        dp.included = (dt.mode !== 'back_patch') && !dt.skippedAsPatched;
                      }
                      return dt;
                    });
                    extracted.turns = prefixTurns.concat(smartDownstream);
                  }
                  renderManagerBody();
                }
              }));
            }
          }

          var isHiddenPg = !!(window.TMCore && typeof window.TMCore.isPageHidden === 'function' && window.TMCore.isPageHidden(idx + 1, activePage.pageNumber));
          if (isHiddenPg && !turn.userLocked) {
            activePage.included = false;
          }
          var pageModel = (window.TMCore && typeof window.TMCore.getModelForTurn === 'function')
            ? window.TMCore.getModelForTurn(idx + 1, activePage.pageNumber)
            : '';
          if (pageModel) {
            headerLeft.push(el('span', {
              className: 'tm-dx-branch-badge',
              style: { background: 'rgba(129, 140, 248, 0.16)', borderColor: 'rgba(129, 140, 248, 0.4)', color: '#c7d2fe' },
              title: 'Model recorded by Page Model Ledger (shown for selection only; never exported into .docx)',
              text: '🤖 ' + pageModel.replace(/^[^:]+:\s*/, '').slice(0, 26)
            }));
          }
          if (isHiddenPg) {
            headerLeft.push(el('span', { className: 'tm-dx-skipped-badge', text: '🙈 Hidden Page (Skipped)' }));
          }

          if (turn.branchSourceBadge) {
            headerLeft.push(el('span', { className: 'tm-dx-branch-badge', text: turn.branchSourceBadge }));
          }

          if (turn.scanFlaggedBadge) {
            headerLeft.push(el('span', { className: 'tm-dx-skipped-badge', text: turn.scanFlaggedBadge }));
          }

          if (totalImgs > 0) {
            headerLeft.push(el('span', { style: { fontSize: '11px', color: '#7dd3fc', fontWeight: '600' }, text: '🖼️ ' + totalImgs + ' img (PNG)' }));
          }

          var rightControls;
          if (idx === 0) {
            rightControls = el('span', { className: 'tm-dx-pill active-sky', style: { cursor: 'default' }, text: 'Opening Prompt' });
          } else {
            rightControls = el('div', { className: 'tm-dx-pill-group' }, [
              el('span', {
                className: 'tm-dx-pill' + (turn.mode === 'followup' ? ' active-sky' : ''),
                text: '📑 New Entry',
                onClick: function () {
                  turn.mode = 'followup'; turn.skippedAsPatched = false; turn.uncertain = false; turn.userLocked = true; turn.scanFlaggedBadge = ''; activePage.included = true;
                  if (activePage.promptText) saveManualNatureOverride(activePage.promptText, 'followup');
                  applyTurnNatureAndOverrides(extracted.turns);
                  renderManagerBody();
                }
              }),
              el('span', {
                className: 'tm-dx-pill' + (turn.mode === 'retry_fix' ? ' active-violet' : ''),
                text: '🔀 Appended Retry',
                onClick: function () {
                  turn.mode = 'retry_fix'; turn.skippedAsPatched = false; turn.uncertain = false; turn.userLocked = true; turn.scanFlaggedBadge = ''; activePage.included = true;
                  if (activePage.promptText) saveManualNatureOverride(activePage.promptText, 'retry_fix');
                  applyTurnNatureAndOverrides(extracted.turns);
                  renderManagerBody();
                }
              }),
              el('span', {
                className: 'tm-dx-pill' + (turn.mode === 'back_patch' ? ' active-amber' : ''),
                text: '↩️ Skip Back-Patch',
                onClick: function () {
                  turn.mode = 'back_patch'; turn.skippedAsPatched = true; turn.uncertain = false; turn.userLocked = true; turn.scanFlaggedBadge = '↩️ Back-Patch Turn (Skipped Self)'; activePage.included = false;
                  if (activePage.promptText) saveManualNatureOverride(activePage.promptText, 'back_patch');
                  applyTurnNatureAndOverrides(extracted.turns);
                  renderManagerBody();
                }
              }),
              turn.autoSuggestion ? el('span', {
                className: 'tm-dx-pill active-amber',
                title: 'Export auto-detector thinks this is ' + turn.autoSuggestion.label + '. Click to clear your manual tag and revert to Auto.',
                text: '💡 Auto: ' + turn.autoSuggestion.label + ' (Revert)',
                onClick: function () {
                  if (activePage.promptText) saveManualNatureOverride(activePage.promptText, null);
                  turn.userLocked = false;
                  turn.autoSuggestion = null;
                  applyTurnNatureAndOverrides(extracted.turns);
                  renderManagerBody();
                }
              }) : null,
              turn.uncertain ? el('span', { className: 'tm-dx-pill active-amber', title: turn.reason, text: '⚠️ Uncertain' }) : null
            ]);
          }

          var cardChildren = [
            el('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px', flexWrap: 'wrap' } }, [
              el('div', { style: { display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' } }, headerLeft),
              rightControls
            ])
          ];

          if (turn.uncertain && turn.reason) {
            cardChildren.push(el('div', { style: { fontSize: '11px', color: '#fcd34d' }, text: '⚠️ ' + turn.reason + ' — click a pill above to confirm.' }));
          }

          if (activePage.promptText) {
            var pBtns = [];
            if (!turn.promptFolded) {
              pBtns.push(el('button', {
                type: 'button',
                className: 'tm-dx-mini-toggle',
                text: turn.promptExpanded ? '▴ Show Less' : '▾ Show Full',
                onClick: function () { turn.promptExpanded = !turn.promptExpanded; renderManagerBody(); }
              }));
            }
            pBtns.push(el('button', {
              type: 'button',
              className: 'tm-dx-mini-toggle',
              text: turn.promptFolded ? '▸ Unfold' : '▾ Fold',
              onClick: function () { turn.promptFolded = !turn.promptFolded; renderManagerBody(); }
            }));

            var promptHeaderLeft = [
              el('span', { text: 'Prompt' + (turn.pages.length > 1 ? ' (Page ' + activePage.pageNumber + ' of ' + turn.pages.length + ')' : '') })
            ];
            if (turn.mode === 'retry_fix' && idx > 0) {
              promptHeaderLeft.push(el('span', { className: 'tm-dx-branch-badge', style: { background: 'rgba(167, 139, 250, 0.16)', borderColor: 'rgba(167, 139, 250, 0.45)', color: '#c4b5fd' }, text: '↳ Appended into Previous Prompt Bracket' }));
            } else if (isTurnSkippedSelf) {
              promptHeaderLeft.push(el('span', { className: 'tm-dx-skipped-badge', text: '⏭️ Skipped Self (Patched Above)' }));
            }

            var promptNodes = [
              el('div', { className: 'tm-dx-subhead' }, [
                el('div', { style: { display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' } }, promptHeaderLeft),
                el('div', { style: { display: 'flex', gap: '4px' } }, pBtns)
              ])
            ];

            if (!turn.promptFolded) {
              promptNodes.push(el('div', {
                className: 'tm-dx-thread-prompt' + (turn.promptExpanded ? '' : ' tm-dx-4line'),
                text: activePage.promptText
              }));
            }

            cardChildren.push(el('div', { className: 'tm-dx-tree-prompt' }, promptNodes));
          }

          if (activePage.assistantParagraphs && activePage.assistantParagraphs.length) {
            var ansStatusCb = el('input', { type: 'checkbox', disabled: true });
            ansStatusCb.checked = ((!!activePage.included || (syncPreviewAndFollowBranch && turn.pages.length > 1)) && !isAnswerOverridden && !isTurnSkippedSelf);

            var ansHeaderLeft = [
              ansStatusCb,
              el('span', { text: '└─ Answer' + (turn.pages.length > 1 ? ' (Page ' + activePage.pageNumber + ' of ' + turn.pages.length + ')' : '') })
            ];
            if (isTurnSkippedSelf) {
              ansHeaderLeft.push(el('span', { className: 'tm-dx-skipped-badge', text: '⏭️ Skipped Self — Back-Patch Answer' }));
            } else if (isAnswerOverridden) {
              ansHeaderLeft.push(el('span', { className: 'tm-dx-skipped-badge', text: '⏭️ Skipped — Overridden by Appended Retry' }));
            }

            var aBtns = [];
            if (!turn.answerFolded) {
              aBtns.push(el('button', {
                type: 'button',
                className: 'tm-dx-mini-toggle',
                text: turn.answerExpanded ? '▴ Show Less' : '▾ Show Full',
                onClick: function () { turn.answerExpanded = !turn.answerExpanded; renderManagerBody(); }
              }));
            }
            aBtns.push(el('button', {
              type: 'button',
              className: 'tm-dx-mini-toggle',
              text: turn.answerFolded ? '▸ Unfold' : '▾ Fold',
              onClick: function () { turn.answerFolded = !turn.answerFolded; renderManagerBody(); }
            }));

            var answerBoxChildren = [
              el('div', { className: 'tm-dx-subhead' }, [
                el('div', { style: { display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' } }, ansHeaderLeft),
                el('div', { style: { display: 'flex', gap: '4px' } }, aBtns)
              ])
            ];

            if (!turn.answerFolded) {
              var answerBodyEl = el('div', { className: 'tm-dx-thread-resp' + (turn.answerExpanded ? '' : ' tm-dx-7line') });
              activePage.assistantParagraphs.forEach(function (paraObj, pIdx) {
                var pDiv = el('div', { style: { marginBottom: pIdx < activePage.assistantParagraphs.length - 1 ? '3px' : '0' } });
                paraObj.runs.forEach(function (r) {
                  var s = el('span', { text: r.text });
                  if (r.bold || paraObj.isHeading) s.style.fontWeight = '700';
                  if (r.italic) s.style.fontStyle = 'italic';
                  if (r.underline) s.style.textDecoration = 'underline';
                  pDiv.appendChild(s);
                });
                answerBodyEl.appendChild(pDiv);
              });
              answerBoxChildren.push(answerBodyEl);
            }

            cardChildren.push(el('div', { className: 'tm-dx-tree-answer-branch' }, [
              el('div', { className: 'tm-dx-tree-answer-box' + ((isAnswerOverridden || isTurnSkippedSelf) ? ' skipped' : '') }, answerBoxChildren)
            ]));
          }

          var cardActiveOpacity = ((anyPageIncluded || (syncPreviewAndFollowBranch && turn.pages.length > 1)) && !isTurnSkippedSelf) ? '1' : '0.58';
          turnsListCol.appendChild(el('div', { className: 'tm-dx-card' + (turn.uncertain ? ' uncertain' : '') + (turn.branchSourceBadge ? ' branch-child' : ''), style: { opacity: cardActiveOpacity } }, cardChildren));
        });

        turnsListCol.scrollTop = prevScroll;
        renderPreviewOnly();
      }

      var downloadBtn = el('button', { type: 'button', className: 'tm-dx-btn primary', text: '⬇️ Download .docx', onClick: function () {
        var compiled = computeExportPlan(extracted.turns, syncPreviewAndFollowBranch).entries;
        if (!compiled.length) { alert('Select at least one page/turn to export.'); return; }
        downloadBtn.disabled = true;
        downloadBtn.textContent = '⏳ Building .docx...';
        var cleanDocTitle = titleInput.value.replace(/^\[AI\]\s*/i, '').replace(/\.docx$/i, '').trim();
        var outFilename = (titleInput.value.trim().replace(/[\\/:*?"<>|]/g, '_') || 'Story_Export').replace(/\.docx$/i, '') + '.docx';

        exportToDocx(cleanDocTitle, compiled, appendFileObj).then(function (blob) {
          var url = URL.createObjectURL(blob);
          var a = el('a', { href: url, download: outFilename });
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
          setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
          downloadBtn.disabled = false;
          downloadBtn.textContent = '⬇️ Download .docx';
        }).catch(function (err) {
          alert('Export failed: ' + err.message);
          downloadBtn.disabled = false;
          downloadBtn.textContent = '⬇️ Download .docx';
        });
      } });

      var modal = el('div', { id: MODAL_ID, 'data-tm-ui': '1', onClick: function (e) { if (e.target === modal) modal.remove(); } }, [
        el('div', { className: 'tm-dx-dialog' }, [
          el('div', { className: 'tm-dx-head' }, [
            el('span', { text: '📄 Word (.docx) Export Manager & Preview (Desktop)' }),
            el('div', { style: { display: 'flex', gap: '8px' } }, [
              downloadBtn,
              el('button', { type: 'button', className: 'tm-dx-btn', text: '✕ Close', onClick: function () { modal.remove(); } })
            ])
          ]),
          el('div', { className: 'tm-dx-split' }, [turnsListCol, previewCol])
        ])
      ]);

      document.body.appendChild(modal);
      renderManagerBody();
    });
  }

  window.TMDocxExporter = {
    open: openExportManagerModal
  };

  function boot() {
    ensureStyle();
    /* When running under TMCore, the Hub already renders the instant lazy-load 📄 .docx dock button */
    if (window.TMCore) return;
    if (document.body && !document.getElementById(BTN_ID)) {
      document.body.appendChild(el('button', {
        id: BTN_ID,
        'data-tm-ui': '1',
        type: 'button',
        text: '📄 .docx',
        title: 'Open Word (.docx) Export Manager & Preview (Desktop)',
        onClick: function (e) {
          e.stopPropagation();
          openExportManagerModal();
        }
      }));
    }
    positionTopRightButton();
  }

  boot();
  if (!window.TMCore) {
    setTimeout(boot, 800);
    window.addEventListener('resize', positionTopRightButton);
    document.addEventListener('click', function () { setTimeout(positionTopRightButton, 150); }, true);
  }
})();