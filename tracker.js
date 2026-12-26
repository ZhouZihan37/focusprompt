/**
 * Real-Time Voice Alignment & Phrase Segmentation Engine for Fixed-Focal-Point Teleprompter.
 *
 * Key properties:
 *  - Tokenizes mixed Chinese / English / Numeric scripts while preserving exact display layout.
 *  - Performs suffix-anchored local dynamic programming against a forward-biased sliding window.
 *  - Resilient to ASR homophone errors (via Pinyin + Fuzzy Pinyin), skipped words, filler words,
 *    and off-script pauses/ad-libs.
 *  - Segments scripts into natural eye-fixation phrases for Fixed-Point Phrase Mode (RSVP-lite).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    const Pinyin = require('./pinyin.js');
    module.exports = factory(Pinyin);
  } else {
    root.TeleprompterTracker = factory(root.TeleprompterPinyin);
  }
})(typeof self !== 'undefined' ? self : this, function (Pinyin) {
  'use strict';

  const FILLER_CHARS = new Set(['嗯', '啊', '呃', '哦', '唉', '额', '嘛', '呀']);
  const PUNCT_REGEX = /^[\s\p{P}\p{S}]+$/u;
  const SENTENCE_BREAK_REGEX = /[。！？!?；;…\n]/;
  const CLAUSE_BREAK_REGEX = /[，,、：:——\-]/;

  function makeMatchUnit(rawCharOrWord, displayIndex) {
    if (Pinyin.isHanzi(rawCharOrWord)) {
      const py = Pinyin.getPinyin(rawCharOrWord);
      return {
        raw: rawCharOrWord,
        norm: rawCharOrWord,
        py,
        fuzzy: Pinyin.getFuzzyPinyin(py),
        kind: 'zh',
        displayIndex
      };
    }
    const lower = rawCharOrWord.toLowerCase();
    return {
      raw: rawCharOrWord,
      norm: lower,
      py: lower,
      fuzzy: lower,
      kind: 'en',
      displayIndex
    };
  }

  /**
   * Tokenize a raw text string into display tokens & matchable units.
   */
  function parseScript(text, options) {
    const opts = Object.assign({ maxPhraseUnits: 11 }, options || {});
    const normalizedText = String(text || '').replace(/\r\n/g, '\n');

    // Regex matches: newline | stage cue [翻PPT]/【微笑】 | Hanzi | English word/contraction | number (with optional decimal/comma) | whitespace | single punctuation/other char
    const tokenRegex = /(\n)|(\[[^\]\n]{1,24}\]|【[^】\n]{1,24}】)|([\u4e00-\u9fff\u3007])|([A-Za-z]+(?:['’-][A-Za-z]+)*)|(\d+(?:[.,]\d+)*%?)|([ \t]+)|(.)/gu;

    const displayTokens = [];
    const matchTokens = [];

    let match;
    while ((match = tokenRegex.exec(normalizedText)) !== null) {
      const raw = match[0];
      const displayIndex = displayTokens.length;
      let type = 'punct';
      const linkedMatchIndices = [];

      if (match[1]) {
        type = 'newline';
      } else if (match[2]) {
        // Non-spoken visual stage cue (e.g. [翻PPT], [微笑], 【停顿2秒】) — skipped by speech alignment!
        type = 'cue';
      } else if (match[3]) {
        type = 'zh';
        const mIdx = matchTokens.length;
        matchTokens.push(makeMatchUnit(raw, displayIndex));
        linkedMatchIndices.push(mIdx);
      } else if (match[4]) {
        type = 'en';
        const mIdx = matchTokens.length;
        matchTokens.push(makeMatchUnit(raw, displayIndex));
        linkedMatchIndices.push(mIdx);
      } else if (match[5]) {
        type = 'num';
        const hasPercent = raw.endsWith('%');
        const numPart = hasPercent ? raw.slice(0, -1) : raw;
        const expanded = hasPercent
          ? ['百', '分', '之', ...Pinyin.expandNumberToChinese(numPart)]
          : Pinyin.expandNumberToChinese(numPart);
        for (const ch of expanded) {
          const mIdx = matchTokens.length;
          matchTokens.push(makeMatchUnit(ch, displayIndex));
          linkedMatchIndices.push(mIdx);
        }
      } else if (match[6]) {
        type = 'space';
      } else {
        type = 'punct';
      }

      displayTokens.push({
        index: displayIndex,
        text: raw,
        type,
        matchStart: linkedMatchIndices.length ? linkedMatchIndices[0] : -1,
        matchEnd: linkedMatchIndices.length ? linkedMatchIndices[linkedMatchIndices.length - 1] + 1 : -1
      });
    }

    const phrases = segmentIntoPhrases(displayTokens, opts.maxPhraseUnits);

    return {
      rawText: normalizedText,
      displayTokens,
      matchTokens,
      phrases
    };
  }

  /**
   * Group consecutive displayTokens into word-level atoms using Intl.Segmenter('zh-CN')
   * so Chinese multi-character words (e.g. "视频", "提词器", "摄像头") are never split across phrases.
   */
  function groupIntoWordAtoms(displayTokens) {
    const segmenter =
      typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function'
        ? new Intl.Segmenter('zh-CN', { granularity: 'word' })
        : null;

    const atoms = [];
    let i = 0;
    while (i < displayTokens.length) {
      if (displayTokens[i].type === 'zh' && segmenter) {
        let j = i;
        let runText = '';
        while (j < displayTokens.length && displayTokens[j].type === 'zh') {
          runText += displayTokens[j].text;
          j++;
        }
        let offset = 0;
        for (const seg of segmenter.segment(runText)) {
          const len = seg.segment.length;
          const toks = displayTokens.slice(i + offset, i + offset + len);
          atoms.push({ tokens: toks, weight: len, isNewline: false, isPunct: false });
          offset += len;
        }
        i = j;
      } else {
        const tok = displayTokens[i];
        const weight = tok.type === 'zh' ? 1 : tok.type === 'en' ? 2.2 : tok.type === 'num' ? 1.5 : 0;
        atoms.push({
          tokens: [tok],
          weight,
          isNewline: tok.type === 'newline',
          isPunct: tok.type === 'punct',
          punctText: tok.type === 'punct' ? tok.text : ''
        });
        i++;
      }
    }
    return atoms;
  }

  /**
   * Split displayTokens into short, natural eye-fixation phrases for Fixed-Point Phrase Mode.
   */
  function segmentIntoPhrases(displayTokens, maxUnits) {
    const atoms = groupIntoWordAtoms(displayTokens);
    const rawChunks = [];
    let current = [];
    let currentUnits = 0;

    function flush() {
      // Trim leading/trailing pure whitespace/newlines
      while (current.length && (current[0].type === 'space' || current[0].type === 'newline')) {
        current.shift();
      }
      while (current.length && (current[current.length - 1].type === 'space' || current[current.length - 1].type === 'newline')) {
        current.pop();
      }
      if (!current.length) return;
      let mStart = Infinity;
      let mEnd = -1;
      for (const t of current) {
        if (t.matchStart >= 0) {
          if (t.matchStart < mStart) mStart = t.matchStart;
          if (t.matchEnd > mEnd) mEnd = t.matchEnd;
        }
      }
      if (mEnd > mStart) {
        rawChunks.push({
          tokens: current,
          displayStart: current[0].index,
          displayEnd: current[current.length - 1].index + 1,
          matchStart: mStart,
          matchEnd: mEnd,
          unitCount: currentUnits
        });
      }
      current = [];
      currentUnits = 0;
    }

    for (let i = 0; i < atoms.length; i++) {
      const atom = atoms[i];
      if (atom.isNewline) {
        flush();
        continue;
      }

      // Break cleanly BEFORE a word atom if adding it exceeds maxUnits
      if (currentUnits > 0 && atom.weight > 0 && currentUnits + atom.weight > maxUnits) {
        flush();
      }

      for (const t of atom.tokens) current.push(t);
      currentUnits += atom.weight;

      if (atom.isPunct) {
        if (SENTENCE_BREAK_REGEX.test(atom.punctText)) {
          flush();
        } else if (CLAUSE_BREAK_REGEX.test(atom.punctText) && currentUnits >= Math.max(3, Math.floor(maxUnits * 0.45))) {
          flush();
        }
      }
    }
    flush();

    // Merge tiny orphan chunks (<= 2 units) into previous chunk if combined size fits comfortably
    const merged = [];
    for (const chunk of rawChunks) {
      const prev = merged.length ? merged[merged.length - 1] : null;
      const prevEndsSentence = prev && SENTENCE_BREAK_REGEX.test(prev.tokens[prev.tokens.length - 1].text);
      if (prev && !prevEndsSentence && chunk.unitCount <= 2 && prev.unitCount + chunk.unitCount <= maxUnits + 2) {
        prev.tokens = prev.tokens.concat(chunk.tokens);
        prev.displayEnd = chunk.displayEnd;
        prev.matchEnd = Math.max(prev.matchEnd, chunk.matchEnd);
        prev.unitCount += chunk.unitCount;
      } else {
        merged.push(chunk);
      }
    }

    return merged.map((c, idx) => Object.assign({ id: idx }, c));
  }

  /**
   * Tokenize an incoming ASR transcript into matchable units.
   */
  function tokenizeSpoken(text) {
    const parsed = parseScript(text, { maxPhraseUnits: 999 });
    return parsed.matchTokens;
  }

  function levenshtein(a, b) {
    if (a === b) return 0;
    if (!a.length) return b.length;
    if (!b.length) return a.length;
    const prev = new Array(b.length + 1);
    const curr = new Array(b.length + 1);
    for (let j = 0; j <= b.length; j++) prev[j] = j;
    for (let i = 1; i <= a.length; i++) {
      curr[0] = i;
      for (let j = 1; j <= b.length; j++) {
        const cost = a[i - 1] === b[j - 1] ? 0 : 1;
        curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
      }
      for (let j = 0; j <= b.length; j++) prev[j] = curr[j];
    }
    return prev[b.length];
  }

  /**
   * Pairwise similarity score between a spoken token and a script token.
   */
  function scorePair(qTok, sTok) {
    if (qTok.norm === sTok.norm) return 3.0;
    if (qTok.kind === 'zh' && sTok.kind === 'zh') {
      if (qTok.py === sTok.py) return 2.4;
      if (qTok.fuzzy === sTok.fuzzy) return 1.75;
      return -2.2;
    }
    if (qTok.kind === 'en' && sTok.kind === 'en') {
      const maxLen = Math.max(qTok.norm.length, sTok.norm.length);
      if (maxLen >= 4) {
        const dist = levenshtein(qTok.norm, sTok.norm);
        if (dist === 1) return 2.1;
        if (dist === 2 && maxLen >= 6) return 1.4;
        if (qTok.norm.startsWith(sTok.norm) || sTok.norm.startsWith(qTok.norm)) {
          const minLen = Math.min(qTok.norm.length, sTok.norm.length);
          if (minLen >= 4) return 1.6;
        }
      }
      return -2.2;
    }
    return -2.5;
  }

  class VoiceTracker {
    constructor(scriptText, options) {
      this.options = Object.assign(
        {
          lookaheadWindow: 42,
          backtrackContext: 6,
          allowBacktrack: false,
          maxQueryTail: 18,
          maxPhraseUnits: 11
        },
        options || {}
      );
      this.loadScript(scriptText || '');
    }

    loadScript(scriptText, maxPhraseUnits) {
      if (typeof maxPhraseUnits === 'number') {
        this.options.maxPhraseUnits = maxPhraseUnits;
      }
      this.script = parseScript(scriptText, { maxPhraseUnits: this.options.maxPhraseUnits });
      this.cursor = 0; // Index of next matchToken to be spoken (0 .. matchTokens.length)
      this.sessionCarryover = [];
      this.lastSessionSpokenCount = 0;
      this.lastCombinedText = '';
      this.backtrackCandidate = null;
    }

    reset() {
      this.cursor = 0;
      this.sessionCarryover = [];
      this.lastSessionSpokenCount = 0;
      this.lastCombinedText = '';
      this.backtrackCandidate = null;
    }

    setCursor(matchIndex) {
      const total = this.script.matchTokens.length;
      this.cursor = Math.max(0, Math.min(total, Math.floor(matchIndex)));
      this.sessionCarryover = [];
      this.lastSessionSpokenCount = 0;
      this.lastCombinedText = '';
      this.backtrackCandidate = null;
    }

    setCursorByDisplayIndex(displayIndex) {
      const toks = this.script.displayTokens;
      for (let i = Math.max(0, displayIndex); i < toks.length; i++) {
        if (toks[i].matchStart >= 0) {
          this.setCursor(toks[i].matchStart);
          return this.cursor;
        }
      }
      this.setCursor(this.script.matchTokens.length);
      return this.cursor;
    }

    /**
     * Call when SpeechRecognition restarts a fresh session so we preserve
     * the last few spoken tokens for seamless cross-boundary matching.
     */
    onSessionBoundary() {
      if (this._recentSpoken && this._recentSpoken.length) {
        this.sessionCarryover = this._recentSpoken.slice(-5);
      }
      this.lastSessionSpokenCount = 0;
      this.lastCombinedText = '';
    }

    /**
     * Feed the current session's combined transcript (final + interim).
     * Returns { advanced, cursor, previousCursor, displayIndex, phraseIndex, confidence, progress }.
     */
    updateTranscript(sessionTranscript) {
      const total = this.script.matchTokens.length;
      const prevCursor = this.cursor;
      if (!total || this.cursor >= total) {
        return this.getState(false, prevCursor, 0);
      }

      const cleaned = String(sessionTranscript || '').trim();
      if (!cleaned || cleaned === this.lastCombinedText) {
        return this.getState(false, prevCursor, 0);
      }
      this.lastCombinedText = cleaned;

      const sessionTokens = tokenizeSpoken(cleaned);
      if (!sessionTokens.length) {
        return this.getState(false, prevCursor, 0);
      }

      // Combine carryover from previous ASR session + current session
      const fullSpoken = this.sessionCarryover.concat(sessionTokens);
      this._recentSpoken = fullSpoken.slice(-this.options.maxQueryTail);

      // Build query tail, filtering out pure filler words ONLY if they don't appear in the immediate script window
      const winStart = Math.max(0, this.cursor - this.options.backtrackContext);
      const winEnd = Math.min(total, this.cursor + this.options.lookaheadWindow);
      const scriptWindow = this.script.matchTokens.slice(winStart, winEnd);

      const windowChars = new Set(scriptWindow.map((t) => t.norm));
      const query = this._recentSpoken.filter((t) => !(FILLER_CHARS.has(t.norm) && !windowChars.has(t.norm)));
      if (!query.length || !scriptWindow.length) {
        return this.getState(false, prevCursor, 0);
      }

      const m = query.length;
      const n = scriptWindow.length;

      // Smith-Waterman local alignment DP table
      // dp[i][j] = best local alignment score ending at query[i-1] and scriptWindow[j-1]
      // matched[i][j] = number of matched/similar pairs along that optimal local alignment
      const dp = Array.from({ length: m + 1 }, () => new Float32Array(n + 1));
      const matched = Array.from({ length: m + 1 }, () => new Uint16Array(n + 1));

      const GAP_DEL = -1.65; // script token skipped by speaker
      const GAP_INS = -1.25; // extra spoken token inserted by speaker/ASR

      for (let i = 1; i <= m; i++) {
        const qTok = query[i - 1];
        const prevRow = dp[i - 1];
        const currRow = dp[i];
        const prevM = matched[i - 1];
        const currM = matched[i];

        for (let j = 1; j <= n; j++) {
          const sTok = scriptWindow[j - 1];
          const pair = scorePair(qTok, sTok);
          const diag = prevRow[j - 1] + pair;
          const up = prevRow[j] + GAP_INS;
          const left = currRow[j - 1] + GAP_DEL;

          let best = 0;
          let bestCnt = 0;
          if (diag > best) {
            best = diag;
            bestCnt = prevM[j - 1] + (pair > 0 ? 1 : 0);
          }
          if (up > best) {
            best = up;
            bestCnt = prevM[j];
          }
          if (left > best) {
            best = left;
            bestCnt = currM[j - 1];
          }
          currRow[j] = best;
          currM[j] = bestCnt;
        }
      }

      // Evaluate candidates anchored at the latest spoken token (i = m),
      // and also i = m - 1 (with small recency discount) in case the latest interim char is noisy.
      let bestAdjusted = -Infinity;
      let bestRawScore = 0;
      let bestMatchedCnt = 0;
      let bestEndPos = this.cursor;

      const candidateRows = m >= 2 ? [[m, 0], [m - 1, -1.1]] : [[m, 0]];

      for (const [rowIdx, recencyPenalty] of candidateRows) {
        const row = dp[rowIdx];
        const mRow = matched[rowIdx];

        for (let j = 1; j <= n; j++) {
          const rawScore = row[j];
          if (rawScore <= 0) continue;

          const endPos = winStart + j; // cursor position AFTER matching scriptWindow[j-1]
          const delta = endPos - this.cursor;

          // Distance prior: favor smooth forward progression right near cursor
          let prior = 0;
          if (delta > 0 && delta <= 8) {
            prior = 0.45;
          } else if (delta > 8) {
            prior = -(delta - 8) * 0.22;
          } else if (delta < 0) {
            prior = delta * 0.35; // penalize backward movement
          }

          const adjusted = rawScore + recencyPenalty + prior;
          if (adjusted > bestAdjusted) {
            bestAdjusted = adjusted;
            bestRawScore = rawScore;
            bestMatchedCnt = mRow[j];
            bestEndPos = endPos;
          }
        }
      }

      const delta = bestEndPos - this.cursor;
      let shouldUpdate = false;

      if (delta > 0) {
        if (delta <= 3) {
          // Very close frontier: even 1 exact char right at cursor+1 (rawScore >= 3.0) or 2 phonetic chars advances instantly!
          shouldUpdate = (delta === 1 && bestRawScore >= 2.35) || (delta <= 3 && bestRawScore >= 3.4 && bestMatchedCnt >= 2) || (delta === 2 && bestRawScore >= 4.2);
        } else if (delta <= 8) {
          shouldUpdate = bestRawScore >= 4.6 && bestMatchedCnt >= 2;
        } else if (delta <= 18) {
          shouldUpdate = bestRawScore >= 6.8 && bestMatchedCnt >= 3;
        } else {
          // Larger skip (e.g., speaker intentionally skipped a sentence)
          shouldUpdate = bestRawScore >= 10.5 && bestMatchedCnt >= 4;
        }
      } else if (delta < -3 && this.options.allowBacktrack && bestRawScore >= 9.5 && bestMatchedCnt >= 4) {
        // Require two consecutive agreeing frames before jumping backward
        if (this.backtrackCandidate !== null && Math.abs(this.backtrackCandidate - bestEndPos) <= 2) {
          shouldUpdate = true;
          this.backtrackCandidate = null;
        } else {
          this.backtrackCandidate = bestEndPos;
        }
      }

      if (shouldUpdate) {
        this.cursor = Math.max(0, Math.min(total, bestEndPos));
        this.backtrackCandidate = null;
      }

      return this.getState(this.cursor !== prevCursor, prevCursor, bestRawScore);
    }

    /**
     * Get the current display token index and phrase index for rendering.
     */
    getCurrentDisplayIndex() {
      const totalM = this.script.matchTokens.length;
      if (!totalM) return 0;
      if (this.cursor >= totalM) {
        return this.script.displayTokens.length - 1;
      }
      return this.script.matchTokens[this.cursor].displayIndex;
    }

    getCurrentPhraseIndex() {
      const phrases = this.script.phrases;
      if (!phrases.length) return 0;
      for (let i = 0; i < phrases.length; i++) {
        if (this.cursor < phrases[i].matchEnd) {
          return i;
        }
      }
      return phrases.length - 1;
    }

    getState(advanced, previousCursor, confidence) {
      const total = this.script.matchTokens.length;
      return {
        advanced: Boolean(advanced),
        cursor: this.cursor,
        previousCursor: typeof previousCursor === 'number' ? previousCursor : this.cursor,
        totalMatchTokens: total,
        displayIndex: this.getCurrentDisplayIndex(),
        phraseIndex: this.getCurrentPhraseIndex(),
        confidence: confidence || 0,
        progress: total ? this.cursor / total : 0,
        finished: total > 0 && this.cursor >= total
      };
    }
  }

  return {
    parseScript,
    tokenizeSpoken,
    scorePair,
    VoiceTracker
  };
});
