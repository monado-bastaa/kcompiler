(function (global) {
  "use strict";

  const HOST_ID = "kcompiler-ext-host";
  const COPY_CTRL_RE = /^(?:Copy|Copied!?|コピー|コピーしました|クリップボードにコピー)$/i;
  const TIER1_HDR_RE = /^(?:入力例|サンプル入力|テスト入力|出力例|サンプル出力|テスト出力|Sample[ \t]+Input|Sample[ \t]+Output|Example[ \t]+Input|Example[ \t]+Output|Input[ \t]+Sample|Output[ \t]+Sample)[ \t]*#?(\d*)[ \t]*[:：]?$/i;
  const TIER1_IN_RE = /^(?:入力例|サンプル入力|テスト入力|Sample[ \t]+Input|Example[ \t]+Input|Input[ \t]+Sample)[ \t]*#?(\d*)[ \t]*[:：]?$/i;
  const TIER1_OUT_RE = /^(?:出力例|サンプル出力|テスト出力|Sample[ \t]+Output|Example[ \t]+Output|Output[ \t]+Sample)[ \t]*#?(\d*)[ \t]*[:：]?$/i;
  const TIER2_HDR_RE = /^(?:Input|Output|入力|出力)[ \t]*#?(\d*)[ \t]*[:：]?$/i;
  const EXAMPLES_SECTION_RE = /^(?:Examples?|Sample[ \t]+(?:Cases?|Tests?|I\/O)|入出力例|サンプル(?:ケース)?)[ \t]*[:：]?$/i;
  const TEXT_TIER1_LINE_RE = /^[ \t]*(?:#{1,4}[ \t]*)?(入力例|サンプル入力|テスト入力|出力例|サンプル出力|テスト出力|Sample[ \t]+Input|Sample[ \t]+Output|Example[ \t]+Input|Example[ \t]+Output|Input[ \t]+Sample|Output[ \t]+Sample)[ \t]*#?(\d*)[ \t]*[:：]?[ \t]*(?:Copy|Copied!?|コピー|コピーしました)?[ \t]*$/i;
  const TEXT_STOP_RE = /^[ \t]*(?:#{1,4}[ \t]*)?(?:制約|問題文|入力|出力|解説|Note|Notes|Explanation|Constraints|Problem Statement|Submissions?|Submit|言語|ソースコード|提出|利用規約|ルール)[ \t]*[:：]?[ \t]*$/i;
  const HAS_JP_RE = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff]/;
  const EN_FN_WORD_RE = /\b(?:the|is|are|was|were|be|been|of|to|in|for|with|on|at|from|by|that|this|these|those|and|or|if|then|each|every|given|following|output|print|should|must|will|can|cannot|where|such|there|contains?|denotes?|represents?|integer|integers|string|lines?|number|numbers|array|first|second|only|single|answer|test|cases?)\b/i;

  function toHalfWidthDigits(str) {
    return String(str ?? "").replace(/[０-９]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0));
  }

  function normalizeNewlines(str) {
    return String(str ?? "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  }

  function getTag(el) {
    return el && el.tagName ? String(el.tagName).toLowerCase() : "";
  }

  function getClassStr(el) {
    if (!el) return "";
    if (typeof el.className === "string") return el.className;
    if (el.getAttribute) return String(el.getAttribute("class") || "");
    return "";
  }

  function hasClass(el, cls) {
    const cs = getClassStr(el);
    if (!cs) return false;
    return cs.split(/\s+/).includes(cls);
  }

  function isCopyControl(el) {
    if (!el || el.nodeType !== 1) return false;
    const tag = getTag(el);
    if (tag === "button") return true;
    if (el.getAttribute && el.getAttribute("role") === "button") return true;
    if (hasClass(el, "btn-copy") || hasClass(el, "copy-btn") || hasClass(el, "copy-button") || hasClass(el, "sample-copy")) return true;
    return false;
  }

  function isSkippedSubtree(el) {
    let cur = el;
    while (cur && cur.nodeType === 1) {
      if (cur.id === HOST_ID) return true;
      const tag = getTag(cur);
      if (tag === "script" || tag === "style" || tag === "noscript" || tag === "svg") return true;
      cur = cur.parentElement || cur.parentNode;
    }
    return false;
  }

  function isNavChrome(el) {
    let cur = el;
    while (cur && cur.nodeType === 1) {
      const tag = getTag(cur);
      if (tag === "nav" || tag === "header" || tag === "footer") return true;
      cur = cur.parentElement || cur.parentNode;
    }
    return false;
  }

  function isElementVisible(el) {
    if (!el || el.nodeType !== 1) return false;
    let cur = el;
    while (cur && cur.nodeType === 1) {
      if (cur.id === HOST_ID) return false;
      if (cur.hidden) return false;
      if (cur.getAttribute) {
        if (cur.getAttribute("hidden") !== null) return false;
        if (cur.getAttribute("aria-hidden") === "true") return false;
        const stAttr = String(cur.getAttribute("style") || "").replace(/\s+/g, "").toLowerCase();
        if (stAttr.includes("display:none") || stAttr.includes("visibility:hidden")) return false;
      }
      if (cur.style) {
        if (cur.style.display === "none" || cur.style.visibility === "hidden") return false;
      }
      if (typeof global.getComputedStyle === "function" && cur.ownerDocument && cur.ownerDocument.defaultView) {
        try {
          const cs = global.getComputedStyle(cur);
          if (cs && (cs.display === "none" || cs.visibility === "hidden")) return false;
        } catch {}
      }
      cur = cur.parentElement || (cur.parentNode && cur.parentNode.nodeType === 1 ? cur.parentNode : null);
    }
    return true;
  }

  function queryAll(root, selector) {
    if (!root || typeof root.querySelectorAll !== "function") return [];
    try {
      return Array.from(root.querySelectorAll(selector));
    } catch {
      return [];
    }
  }

  function queryFirst(root, selector) {
    if (!root || typeof root.querySelector !== "function") return null;
    try {
      return root.querySelector(selector);
    } catch {
      return null;
    }
  }

  function finalizeSampleText(raw) {
    const lines = normalizeNewlines(raw).split("\n");
    while (lines.length && lines[0].trim() === "") lines.shift();
    while (lines.length && lines[lines.length - 1].trim() === "") lines.pop();
    // Strip lone trailing Copy button line if it leaked in
    while (lines.length && COPY_CTRL_RE.test(lines[lines.length - 1].trim())) lines.pop();
    while (lines.length && COPY_CTRL_RE.test(lines[0].trim())) lines.shift();
    while (lines.length && lines[0].trim() === "") lines.shift();
    while (lines.length && lines[lines.length - 1].trim() === "") lines.pop();
    return lines.length ? lines.join("\n") + "\n" : "";
  }

  function collectTextExcludingControls(node, preserveBlocks = false) {
    if (!node) return "";
    if (node.nodeType === 3) return node.nodeValue || "";
    if (node.nodeType !== 1) return "";
    if (isCopyControl(node)) return "";
    const tag = getTag(node);
    if (tag === "script" || tag === "style" || tag === "noscript") return "";
    if (tag === "br") return "\n";
    let out = "";
    const kids = node.childNodes ? Array.from(node.childNodes) : [];
    for (let i = 0; i < kids.length; i++) {
      out += collectTextExcludingControls(kids[i], preserveBlocks);
    }
    if (preserveBlocks && /^(?:p|div|li|tr|section|h[1-6])$/.test(tag)) {
      out += "\n";
    }
    return out;
  }

  function extractCleanPreText(el) {
    if (!el) return "";
    const tag = getTag(el);
    if (tag === "textarea") {
      return finalizeSampleText(el.value || el.textContent || "");
    }
    // Codeforces multi-line test example divs
    const cfLines = queryAll(el, ".test-example-line");
    if (cfLines.length > 0) {
      const text = cfLines.map((d) => collectTextExcludingControls(d).replace(/\n+$/g, "")).join("\n");
      return finalizeSampleText(text);
    }
    const raw = collectTextExcludingControls(el);
    return finalizeSampleText(raw);
  }

  function getHeaderCleanLabel(el) {
    const raw = collectTextExcludingControls(el);
    return toHalfWidthDigits(raw)
      .replace(/(?:Copy|Copied!?|コピー|コピーしました)\s*$/i, "")
      .replace(/\s+/g, " ")
      .trim();
  }

  function isProseLikeBlock(text) {
    const trimmed = String(text || "").trim();
    if (!trimmed) return true;
    const lines = normalizeNewlines(trimmed).split("\n").map((l) => l.trim()).filter(Boolean);
    if (!lines.length) return true;
    const first = lines[0];
    if (/^(?:The\s+(?:first|only|second|third)\s+line|Each\s+test|For\s+each\s+test|Print\s+|Output\s+a\s+|You\s+(?:must|should)\s+(?:output|print)|There\s+are\s+|A\s+single\s+integer)/i.test(first)) {
      return true;
    }
    if (first.split(/\s+/).filter(Boolean).length >= 6 && /[a-z]/.test(first) && EN_FN_WORD_RE.test(first) && /[.,;]$/.test(first)) {
      return true;
    }
    if (HAS_JP_RE.test(first) && /(?:与えられる|与えられます|出力せよ|出力してください|出力する|含まれる|表す|である|です|ます)[。]?$/.test(first)) {
      return true;
    }
    return false;
  }

  function dedupeAndNormalizePairs(pairs) {
    const out = [];
    const seen = new Set();
    for (let i = 0; i < pairs.length; i++) {
      const p = pairs[i];
      if (!p) continue;
      const input = finalizeSampleText(p.input);
      const expected = finalizeSampleText(p.expected);
      if (!input && !expected) continue;
      const key = `${input}\0${expected}`;
      // Skip exact consecutive duplicate (and duplicate identical pairs when site renders mobile+desktop copies)
      if (seen.has(key) && out.length > 0 && out[out.length - 1].input === input && out[out.length - 1].expected === expected) {
        continue;
      }
      if (seen.has(key) && p.allowDedupe !== false) {
        continue;
      }
      seen.add(key);
      const rawName = String(p.name || "").replace(/\s+/g, " ").trim();
      out.push({
        name: rawName || `Sample ${out.length + 1}`,
        input,
        expected
      });
    }
    return out;
  }

  function computeSignature(samples) {
    const str = samples.map((s) => `${s.name}\x1f${s.input}\x1f${s.expected}`).join("\x1e");
    let h = 2166136261 >>> 0;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    return `${samples.length}:${h.toString(16)}`;
  }

  // ---- Strategy 1a: AtCoder ----
  function extractAtCoder(doc, url) {
    const stmt = queryFirst(doc, "#task-statement");
    const isAtCoderHost = /atcoder\.jp/i.test(url || "");
    if (!stmt && !isAtCoderHost) return [];

    let root = stmt || doc;
    if (stmt) {
      const langJa = queryFirst(stmt, ".lang-ja");
      const langEn = queryFirst(stmt, ".lang-en");
      if (langJa && isElementVisible(langJa)) root = langJa;
      else if (langEn && isElementVisible(langEn)) root = langEn;
    }

    const parts = queryAll(root, "section, .part");
    const inputs = [];
    const outputs = [];
    const seenPres = new Set();

    for (const part of parts) {
      if (!isElementVisible(part)) continue;
      const h3 = queryFirst(part, "h3");
      if (!h3) continue;
      const label = getHeaderCleanLabel(h3);
      const inM = label.match(TIER1_IN_RE);
      const outM = label.match(TIER1_OUT_RE);
      if (!inM && !outM) continue;
      const pre = queryFirst(part, "pre");
      if (!pre || !isElementVisible(pre) || seenPres.has(pre)) continue;
      seenPres.add(pre);
      const text = extractCleanPreText(pre);
      if (inM) inputs.push({ num: inM[1] || String(inputs.length + 1), text });
      else outputs.push({ num: outM[1] || String(outputs.length + 1), text });
    }

    if (!inputs.length) return [];
    const outByNum = new Map();
    for (const o of outputs) outByNum.set(o.num, o.text);

    const pairs = [];
    for (let i = 0; i < inputs.length; i++) {
      const inp = inputs[i];
      const exp = outByNum.has(inp.num)
        ? outByNum.get(inp.num)
        : (outputs[i] ? outputs[i].text : "");
      pairs.push({ name: `Sample ${inp.num}`, input: inp.text, expected: exp });
    }
    return dedupeAndNormalizePairs(pairs);
  }

  // ---- Strategy 1b: Codeforces ----
  function extractCodeforces(doc) {
    const blocks = queryAll(doc, ".sample-test");
    if (!blocks.length) return [];
    const pairs = [];
    for (const block of blocks) {
      if (!isElementVisible(block)) continue;
      const inPres = queryAll(block, ".input pre").filter(isElementVisible);
      const outPres = queryAll(block, ".output pre").filter(isElementVisible);
      const count = Math.max(inPres.length, outPres.length);
      for (let i = 0; i < count; i++) {
        const input = inPres[i] ? extractCleanPreText(inPres[i]) : "";
        const expected = outPres[i] ? extractCleanPreText(outPres[i]) : "";
        if (!input && !expected) continue;
        pairs.push({ name: `Sample ${pairs.length + 1}`, input, expected });
      }
    }
    return dedupeAndNormalizePairs(pairs);
  }

  // ---- Strategy 1c: yukicoder ----
  function extractYukicoder(doc) {
    const blocks = queryAll(doc, ".sample");
    if (!blocks.length) return [];
    const pairs = [];
    for (const block of blocks) {
      if (!isElementVisible(block) || getTag(block) === "table") continue;
      const pres = queryAll(block, "pre").filter(isElementVisible);
      if (pres.length >= 2) {
        const input = extractCleanPreText(pres[0]);
        const expected = extractCleanPreText(pres[1]);
        if (input || expected) {
          pairs.push({ name: `Sample ${pairs.length + 1}`, input, expected });
        }
      }
    }
    return dedupeAndNormalizePairs(pairs);
  }

  // ---- Strategy 1d: LeetCode ----
  function parseLeetCodeExampleText(rawText) {
    const norm = normalizeNewlines(rawText);
    const inIdx = norm.search(/(?:^|\n)[ \t]*Input[ \t]*:/i);
    if (inIdx === -1) return null;
    const afterInLabel = norm.slice(inIdx).replace(/^(?:[\r\n]*)[ \t]*Input[ \t]*:[ \t]*/i, "");
    const outMatch = afterInLabel.match(/\n[ \t]*Output[ \t]*:[ \t]*/i);
    if (!outMatch) return null;
    const inputRaw = afterInLabel.slice(0, outMatch.index);
    let outputRaw = afterInLabel.slice(outMatch.index + outMatch[0].length);
    const stopMatch = outputRaw.match(/\n[ \t]*(?:Explanation|Note|Follow-?up|Constraints)[ \t]*:/i);
    if (stopMatch) outputRaw = outputRaw.slice(0, stopMatch.index);
    return {
      input: finalizeSampleText(inputRaw),
      expected: finalizeSampleText(outputRaw)
    };
  }

  function extractLeetCode(doc, url) {
    const isLc = /leetcode\./i.test(url || "");
    const containers = queryAll(doc, ".example-block, .elfjS pre, [data-track-load='description_content'] pre, pre");
    const pairs = [];
    const seenContainers = new Set();
    for (const el of containers) {
      if (!isElementVisible(el) || isSkippedSubtree(el) || seenContainers.has(el)) continue;
      if (!isLc && !hasClass(el, "example-block") && getTag(el) !== "pre") continue;
      const text = collectTextExcludingControls(el, true);
      if (!/Input[ \t]*:/i.test(text) || !/Output[ \t]*:/i.test(text)) continue;
      const parsed = parseLeetCodeExampleText(text);
      if (!parsed || (!parsed.input && !parsed.expected)) continue;
      if (isProseLikeBlock(parsed.input) && isProseLikeBlock(parsed.expected)) continue;
      seenContainers.add(el);
      pairs.push({ name: `Sample ${pairs.length + 1}`, input: parsed.input, expected: parsed.expected });
    }
    return dedupeAndNormalizePairs(pairs);
  }

  // ---- Strategy 1e: Table-based judges (Kattis, etc.) ----
  function extractTableSamples(doc) {
    const tables = queryAll(doc, "table");
    const pairs = [];
    for (const table of tables) {
      if (!isElementVisible(table) || isSkippedSubtree(table) || isNavChrome(table)) continue;
      const rows = queryAll(table, "tr");
      if (rows.length < 2) continue;
      const headerCells = queryAll(rows[0], "th, td");
      if (headerCells.length < 2) continue;
      let inCol = -1;
      let outCol = -1;
      let hasTier1Header = false;
      for (let c = 0; c < headerCells.length; c++) {
        const lbl = getHeaderCleanLabel(headerCells[c]);
        if (TIER1_IN_RE.test(lbl)) {
          inCol = c;
          hasTier1Header = true;
        } else if (TIER1_OUT_RE.test(lbl)) {
          outCol = c;
          hasTier1Header = true;
        } else if (inCol === -1 && /^(?:Input|入力)$/i.test(lbl)) {
          inCol = c;
        } else if (outCol === -1 && /^(?:Output|出力)$/i.test(lbl)) {
          outCol = c;
        }
      }
      if (inCol === -1 || outCol === -1) continue;
      if (!hasTier1Header && !hasClass(table, "sample") && !hasClass(table.parentElement, "sample")) {
        continue;
      }
      for (let r = 1; r < rows.length; r++) {
        const cells = queryAll(rows[r], "td");
        if (cells.length <= Math.max(inCol, outCol)) continue;
        const inPre = queryFirst(cells[inCol], "pre, code") || cells[inCol];
        const outPre = queryFirst(cells[outCol], "pre, code") || cells[outCol];
        const input = extractCleanPreText(inPre);
        const expected = extractCleanPreText(outPre);
        if (!input && !expected) continue;
        if (isProseLikeBlock(input) && isProseLikeBlock(expected)) continue;
        pairs.push({ name: `Sample ${pairs.length + 1}`, input, expected });
      }
    }
    return dedupeAndNormalizePairs(pairs);
  }

  // ---- Strategy 2: Generic DOM heading + <pre>/<code> pairing ----
  function findAssociatedCodeBlock(headerEl) {
    // 1. If <dt>, check following <dd>
    if (getTag(headerEl) === "dt") {
      let sib = headerEl.nextElementSibling;
      while (sib && getTag(sib) !== "dt") {
        if (getTag(sib) === "dd") {
          const pre = queryFirst(sib, "pre, code, textarea[readonly]") || (getTag(sib) === "pre" ? sib : null);
          if (pre && isElementVisible(pre)) return pre;
        }
        sib = sib.nextElementSibling;
      }
    }

    // 2. Check next siblings directly (up to 3 elements, stopping at another heading)
    let cur = headerEl;
    if (getTag(headerEl) === "strong" || getTag(headerEl) === "b") {
      const p = headerEl.parentElement;
      if (p && (getTag(p) === "p" || getTag(p) === "div")) cur = p;
    }
    let sib = cur.nextElementSibling;
    for (let step = 0; step < 3 && sib; step++, sib = sib.nextElementSibling) {
      if (!isElementVisible(sib)) continue;
      const st = getTag(sib);
      if (/^h[1-6]$/.test(st) || st === "dt") break;
      if (st === "pre" || st === "textarea") {
        if (st === "textarea" && sib.getAttribute && sib.getAttribute("readonly") === null) continue;
        return sib;
      }
      if (st === "code" && normalizeNewlines(sib.textContent || "").includes("\n")) return sib;
      // Avoid diving into huge wrapper containing multiple headings
      const innerPres = queryAll(sib, "pre");
      if (innerPres.length === 1 && isElementVisible(innerPres[0])) return innerPres[0];
      if (st === "div" || st === "section") {
        const innerHeading = queryFirst(sib, "h1, h2, h3, h4, h5, h6");
        if (innerHeading && (TIER1_HDR_RE.test(getHeaderCleanLabel(innerHeading)) || TIER2_HDR_RE.test(getHeaderCleanLabel(innerHeading)))) {
          break;
        }
        const innerCode = queryFirst(sib, "pre, textarea[readonly]");
        if (innerCode && isElementVisible(innerCode)) return innerCode;
      }
    }

    // 3. Check parent container if it holds exactly one <pre> and no conflicting sample headers
    const parent = headerEl.parentElement;
    if (parent && isElementVisible(parent) && !isNavChrome(parent)) {
      const pt = getTag(parent);
      if (pt !== "body" && pt !== "html" && pt !== "main" && pt !== "article") {
        const pres = queryAll(parent, "pre").filter(isElementVisible);
        if (pres.length === 1) return pres[0];
      }
    }

    return null;
  }

  function extractGenericDom(doc) {
    const candidates = queryAll(doc, "h1, h2, h3, h4, h5, h6, dt, th, .title, .sample-header, .io-title, p > strong, p > b, div > strong, div > b");
    const items = [];
    const usedBlocks = new Set();
    let sawExamplesSection = false;

    for (const el of candidates) {
      if (!isElementVisible(el) || isSkippedSubtree(el) || isNavChrome(el)) continue;
      const label = getHeaderCleanLabel(el);
      if (!label || label.length > 64) continue;
      if (EXAMPLES_SECTION_RE.test(label)) {
        sawExamplesSection = true;
        continue;
      }
      const m1 = label.match(TIER1_HDR_RE);
      const m2 = !m1 && sawExamplesSection ? label.match(TIER2_HDR_RE) : null;
      const m = m1 || m2;
      if (!m) continue;

      const block = findAssociatedCodeBlock(el);
      if (!block || usedBlocks.has(block)) continue;
      const text = extractCleanPreText(block);
      if (!text) continue;
      if (!m1 && isProseLikeBlock(text)) continue;

      usedBlocks.add(block);
      const lower = label.toLowerCase();
      const kind = (lower.includes("出力") || lower.includes("output")) ? "out" : "in";
      items.push({ kind, num: m[1] || "", text });
    }

    if (!items.length) return [];
    const pairs = [];
    for (let i = 0; i < items.length; i++) {
      const cur = items[i];
      if (cur.kind !== "in") continue;
      const next = (i + 1 < items.length && items[i + 1].kind === "out") ? items[i + 1] : null;
      if (next && (!cur.num || !next.num || cur.num === next.num)) {
        pairs.push({ name: `Sample ${cur.num || (pairs.length + 1)}`, input: cur.text, expected: next.text });
        i++;
      } else {
        pairs.push({ name: `Sample ${cur.num || (pairs.length + 1)}`, input: cur.text, expected: "" });
      }
    }
    return dedupeAndNormalizePairs(pairs);
  }

  // ---- Strategy 3: Strict Tier-1 text fallback ----
  function cleanFallbackLines(rawLines) {
    const lines = rawLines.slice();
    while (lines.length && (lines[0].trim() === "" || COPY_CTRL_RE.test(lines[0].trim()))) lines.shift();
    const kept = [];
    let sawBlank = false;
    for (let i = 0; i < lines.length; i++) {
      const t = lines[i].trim();
      if (TEXT_STOP_RE.test(t) || COPY_CTRL_RE.test(t)) {
        if (kept.length > 0) break;
        continue;
      }
      if (!t) {
        if (kept.length > 0) sawBlank = true;
        kept.push(lines[i]);
        continue;
      }
      if (kept.length > 0 && sawBlank && isProseLikeBlock(t)) break;
      if (kept.length > 0 && HAS_JP_RE.test(t) && /[。、]|です|ます|ので|とき|場合|である/.test(t)) break;
      if (kept.length > 0 && t.split(/\s+/).length >= 6 && EN_FN_WORD_RE.test(t) && /[.,;]$/.test(t)) break;
      sawBlank = false;
      kept.push(lines[i]);
    }
    return finalizeSampleText(kept.join("\n"));
  }

  function extractStrictTextFallback(doc) {
    const container =
      queryFirst(doc, "#task-statement") ||
      queryFirst(doc, ".problem-statement") ||
      queryFirst(doc, "main") ||
      queryFirst(doc, "article") ||
      queryFirst(doc, "#content") ||
      doc.body;
    if (!container) return [];

    // Avoid cloning the extension host text
    let text = "";
    if (container.innerText && typeof container.innerText === "string" && !queryFirst(container, `#${HOST_ID}`)) {
      text = container.innerText;
    } else {
      const walk = (n) => {
        if (!n) return "";
        if (n.nodeType === 3) return n.nodeValue || "";
        if (n.nodeType !== 1) return "";
        if (n.id === HOST_ID || isCopyControl(n)) return "";
        if (n.hidden) return "";
        if (n.getAttribute) {
          if (n.getAttribute("hidden") !== null) return "";
          if (n.getAttribute("aria-hidden") === "true") return "";
          const stAttr = String(n.getAttribute("style") || "").replace(/\s+/g, "").toLowerCase();
          if (stAttr.includes("display:none") || stAttr.includes("visibility:hidden")) return "";
        }
        if (n.style && (n.style.display === "none" || n.style.visibility === "hidden")) return "";
        const tag = getTag(n);
        if (tag === "script" || tag === "style" || tag === "noscript" || tag === "nav" || tag === "header" || tag === "footer") return "";
        if (tag === "br") return "\n";
        let buf = "";
        const kids = n.childNodes ? Array.from(n.childNodes) : [];
        for (const k of kids) buf += walk(k);
        if (/^(?:p|div|section|li|h[1-6]|pre|tr|dt|dd)$/.test(tag)) buf += "\n";
        return buf;
      };
      text = walk(container);
    }

    const lines = normalizeNewlines(toHalfWidthDigits(text)).split("\n");
    const headers = [];
    for (let i = 0; i < lines.length; i++) {
      const m = lines[i].match(TEXT_TIER1_LINE_RE);
      if (m) {
        const kw = m[1].toLowerCase();
        headers.push({ lineIdx: i, kind: (kw.includes("出力") || kw.includes("output")) ? "out" : "in", num: m[2] || "" });
      }
    }
    if (headers.length < 2) return [];

    const blocks = [];
    for (let h = 0; h < headers.length; h++) {
      const cur = headers[h];
      const nextIdx = h + 1 < headers.length ? headers[h + 1].lineIdx : lines.length;
      let endIdx = nextIdx;
      for (let li = cur.lineIdx + 1; li < nextIdx; li++) {
        if (TEXT_STOP_RE.test(lines[li]) && li > cur.lineIdx + 1) {
          endIdx = li;
          break;
        }
      }
      blocks.push({ kind: cur.kind, num: cur.num, text: cleanFallbackLines(lines.slice(cur.lineIdx + 1, endIdx)) });
    }

    const pairs = [];
    for (let i = 0; i < blocks.length; i++) {
      const b = blocks[i];
      if (b.kind !== "in") continue;
      const nextB = (i + 1 < blocks.length && blocks[i + 1].kind === "out") ? blocks[i + 1] : null;
      if (nextB && (!b.num || !nextB.num || b.num === nextB.num)) {
        if (b.text || nextB.text) {
          pairs.push({ name: `Sample ${b.num || (pairs.length + 1)}`, input: b.text, expected: nextB.text });
        }
        i++;
      } else if (b.text) {
        pairs.push({ name: `Sample ${b.num || (pairs.length + 1)}`, input: b.text, expected: "" });
      }
    }
    return dedupeAndNormalizePairs(pairs);
  }

  function extractFromDocument(doc, url) {
    if (!doc) return { samples: [], source: "", signature: "0:0" };

    const strategies = [
      { source: "AtCoder", run: () => extractAtCoder(doc, url) },
      { source: "Codeforces", run: () => extractCodeforces(doc) },
      { source: "yukicoder", run: () => extractYukicoder(doc) },
      { source: "LeetCode", run: () => extractLeetCode(doc, url) },
      { source: "Table", run: () => extractTableSamples(doc) },
      { source: "DOM", run: () => extractGenericDom(doc) },
      { source: "Text", run: () => extractStrictTextFallback(doc) }
    ];

    for (const st of strategies) {
      let samples = [];
      try {
        samples = st.run() || [];
      } catch {
        samples = [];
      }
      if (samples.length > 0) {
        return { samples, source: st.source, signature: computeSignature(samples) };
      }
    }
    return { samples: [], source: "", signature: "0:0" };
  }

  const api = {
    extractFromDocument,
    extractAtCoder,
    extractCodeforces,
    extractYukicoder,
    extractLeetCode,
    extractTableSamples,
    extractGenericDom,
    extractStrictTextFallback,
    extractCleanPreText,
    finalizeSampleText,
    computeSignature
  };

  global.KCompilerSampleExtractor = api;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : window);
