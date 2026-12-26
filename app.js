/**
 * FocusPrompt — Fixed-Focal-Point Smart Voice Teleprompter Controller
 */
(function () {
  'use strict';

  const { VoiceTracker } = window.TeleprompterTracker;

  const STORAGE_KEY_SETTINGS = 'focusprompt_settings_v1';
  const STORAGE_KEY_SCRIPT = 'focusprompt_script_v1';

  const PRESET_SCRIPTS = {
    assignment: `[微笑] 老师好、同学们好，欢迎观看我的课程期末作业展示。

今天我汇报的主题，是如何用更自然的方式完成线上视频演讲与课程展示。[翻PPT]

平时大家在录期末汇报视频的时候，最容易遇到两个尴尬的问题：一是背稿压力大、容易忘词卡壳；二是看提词器时眼球左右来回扫视，画面里一眼就能看出在念稿。[停顿2秒]

现在你看到的这套 FocusPrompt 提词器，就是专门为单点直视镜头设计的。把窗口缩小贴在摄像头正下方，眼睛只需盯住焦点线自然朗读，它会自动识别你说出的中英文内容，顺滑地把下一句送到眼前。

哪怕像刚刚这些黄色的 [翻PPT] 或 [微笑] 动作标签，它都会自动跳过不会卡住；中间停顿思考或者喝口水，它也会安静等待。[翻PPT]

接下来，我就结合幻灯片，向大家详细介绍本次作业的完整设计与实验结果。`,

    defense: `[微笑] 各位评委老师、各位同学，大家好。

我们小组本次汇报的题目是《面向人机协同的智能辅助工具设计与实现》。[翻PPT]

首先来看研究背景。在 2026 年的日常学习与研发场景中，大家平均每周都要处理大量文档整理与视频汇报任务，传统工具往往需要频繁手动操作，打断思路。[停顿2秒]

针对这一痛点，我们设计了三个核心模块：第一是低延迟实时追踪引擎；第二是零干扰单点聚焦界面；第三是无需安装的跨平台网页端方案。[切换演示]

现在大家在屏幕上看到的，就是我们的实际运行效果。整个过程响应流畅，即使在普通笔记本电脑上也能稳定运行。[翻PPT]

以上就是我们小组的全部汇报内容，[微笑] 感谢各位老师的聆听，欢迎提问指正！`,

    bilingual: `[微笑] Hello everyone, welcome to my final course presentation.

今天非常高兴用中英文双语，向大家展示 FocusPrompt 的核心亮点。[翻PPT]

Whether you are recording a university assignment video, delivering an English oral presentation, or hosting an online seminar, natural eye contact makes all the difference. [停顿2秒]

当你开始朗读时，内置的拼音模糊对齐引擎会实时追踪你的中英文混读内容，比如 AI workflow、real-time tracking 或者 2026 年的新特性，都能做到精准跟读、不慌不忙。[翻PPT]

Thank you so much for watching, and I hope you enjoy this presentation!`,

    video: `大家好，欢迎来到今天的分享。[微笑]

很多人在对着镜头录视频的时候，都会遇到一个很头疼的问题：看提词器时眼球左右扫来扫去，观众一眼就能看出来你在念稿，显得非常不自然。

现在你看到的这个提词器工具，就是为了彻底解决这个问题而设计的。[停顿2秒]

只要你把屏幕顶部的红点对齐到摄像头正下方，眼睛只需要轻轻盯着中间这一条焦点线，然后按照平时聊天的语气自然地说出来。

它会实时识别你的声音，随着你的语速平滑地把接下来的字稳稳送到你眼前。哪怕你中间停下来喘口气、即兴发挥两句，或者偶尔念错了一个字，它都会乖乖等你，不会乱跳。

你也可以试试顶部的「定点短语」模式，把每一小句话固定在同一个点上原地切换，真正做到眼神全程锁定镜头，表达自然又自信。`
  };

  const DEFAULT_SETTINGS = {
    displayMode: 'scroll', // 'scroll' | 'phrase'
    engine: 'asr',         // 'asr' | 'vad' | 'auto'
    fontSize: 40,
    columnWidth: 380,
    focalTop: 26,
    lineHeight: 1.75,
    phraseUnits: 10,
    lang: 'zh-CN',
    lookahead: 2,
    countdown: true,
    allowBacktrack: false,
    showCameraAnchor: true,
    showFocalGuide: true,
    wpm: 220,
    vadThreshold: 4,
    mirror: 'none'         // 'none' | 'h' | 'v' | 'hv'
  };

  // ==================== State ====================
  let settings = loadSettings();
  let rawScript = loadScript();
  let tracker = new VoiceTracker(rawScript, {
    allowBacktrack: settings.allowBacktrack,
    maxPhraseUnits: settings.phraseUnits
  });

  let isRunning = false;
  let isCleanMode = false;

  // Rendering & Smooth Scroll State
  let displayTokenEls = [];
  let currentScrollY = 0;
  let targetScrollY = 0;
  let lastFrameTime = performance.now();
  let lastRenderedPhraseId = -1;

  // Speaking speed stats
  let startTimeMs = 0;
  let startCursor = 0;
  let recentAdvances = []; // { t, cursor }

  // ASR (Web Speech API) State
  let recognition = null;
  let asrRestartTimer = null;
  let asrConsecutiveErrors = 0;
  let sessionCutOffset = 0;       // Characters in current session finalTranscript to ignore (after manual jump)
  let currentSessionFinalLen = 0; // Latest finalTranscript length in current ASR session

  // Web Audio / VAD State
  let audioCtx = null;
  let mediaStream = null;
  let analyser = null;
  let audioData = null;
  let vadSpeaking = false;
  let vadLastVoiceMs = 0;
  let virtualCursorFloat = 0;

  // Simulator & Countdown State
  let simTimer = null;
  let simTranscriptBuffer = '';
  let countdownTimer = null;
  let isCountingDown = false;

  // ==================== DOM References ====================
  const $ = (id) => document.getElementById(id);

  const els = {
    cameraAnchor: $('cameraAnchor'),
    topBar: $('topBar'),
    bottomDock: $('bottomDock'),
    btnExitClean: $('btnExitClean'),
    alertBanner: $('alertBanner'),
    alertText: $('alertText'),
    btnFallbackVad: $('btnFallbackVad'),
    btnDismissAlert: $('btnDismissAlert'),

    stage: $('stage'),
    focalGuide: $('focalGuide'),
    scrollViewport: $('scrollViewport'),
    scrollTrack: $('scrollTrack'),
    scriptContent: $('scriptContent'),

    phraseViewport: $('phraseViewport'),
    phraseCard: $('phraseCard'),
    phrasePrev: $('phrasePrev'),
    phraseCurrent: $('phraseCurrent'),
    phraseProgressFill: $('phraseProgressFill'),
    phraseNext: $('phraseNext'),

    countdownOverlay: $('countdownOverlay'),
    countdownNum: $('countdownNum'),
    finishedBadge: $('finishedBadge'),
    btnRestartFromBadge: $('btnRestartFromBadge'),

    btnStartStop: $('btnStartStop'),
    startStopLabel: $('startStopLabel'),
    btnEdit: $('btnEdit'),
    btnSettings: $('btnSettings'),
    btnCleanMode: $('btnCleanMode'),
    btnFullscreen: $('btnFullscreen'),

    progressBarWrap: $('progressBarWrap'),
    progressBarFill: $('progressBarFill'),
    progressBarThumb: $('progressBarThumb'),
    micMeter: document.querySelector('.mic-meter'),
    micBars: [$('micBar1'), $('micBar2'), $('micBar3'), $('micBar4')],
    statusBadge: $('statusBadge'),
    liveTranscript: $('liveTranscript'),
    statProgress: $('statProgress'),
    statSpeed: $('statSpeed'),
    statEta: $('statEta'),

    btnStepBack: $('btnStepBack'),
    btnStepForward: $('btnStepForward'),
    btnReset: $('btnReset'),
    btnMirror: $('btnMirror'),
    btnSimulator: $('btnSimulator'),

    drawerBackdrop: $('drawerBackdrop'),
    editorDrawer: $('editorDrawer'),
    btnCloseEditor: $('btnCloseEditor'),
    scriptTextarea: $('scriptTextarea'),
    editorStats: $('editorStats'),
    btnClearScript: $('btnClearScript'),
    btnApplyScript: $('btnApplyScript'),
    fileImportInput: $('fileImportInput'),

    settingsDrawer: $('settingsDrawer'),
    btnCloseSettings: $('btnCloseSettings'),
    optFontSize: $('optFontSize'),
    valFontSize: $('valFontSize'),
    optColumnWidth: $('optColumnWidth'),
    valColumnWidth: $('valColumnWidth'),
    optFocalTop: $('optFocalTop'),
    valFocalTop: $('valFocalTop'),
    optLineHeight: $('optLineHeight'),
    valLineHeight: $('valLineHeight'),
    optPhraseUnits: $('optPhraseUnits'),
    valPhraseUnits: $('valPhraseUnits'),
    optLang: $('optLang'),
    optLookahead: $('optLookahead'),
    valLookahead: $('valLookahead'),
    optCountdown: $('optCountdown'),
    optAllowBacktrack: $('optAllowBacktrack'),
    optShowCameraAnchor: $('optShowCameraAnchor'),
    optShowFocalGuide: $('optShowFocalGuide'),
    optWpm: $('optWpm'),
    valWpm: $('valWpm'),
    optVadThreshold: $('optVadThreshold'),
    valVadThreshold: $('valVadThreshold'),

    simulatorPanel: $('simulatorPanel'),
    btnCloseSim: $('btnCloseSim'),
    btnSimAutoPlay: $('btnSimAutoPlay'),
    btnSimWithNoise: $('btnSimWithNoise'),
    btnSimPause: $('btnSimPause'),
    simManualInput: $('simManualInput'),
    btnSimSend: $('btnSimSend')
  };

  // ==================== Persistence ====================
  function loadSettings() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY_SETTINGS);
      if (raw) return Object.assign({}, DEFAULT_SETTINGS, JSON.parse(raw));
    } catch (_) {}
    return Object.assign({}, DEFAULT_SETTINGS);
  }

  function saveSettings() {
    try {
      localStorage.setItem(STORAGE_KEY_SETTINGS, JSON.stringify(settings));
    } catch (_) {}
  }

  function loadScript() {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_SCRIPT);
      if (saved && saved.trim().length > 0) return saved;
    } catch (_) {}
    return PRESET_SCRIPTS.assignment;
  }

  function saveScript() {
    try {
      localStorage.setItem(STORAGE_KEY_SCRIPT, rawScript);
    } catch (_) {}
  }

  // ==================== Styling & Settings Application ====================
  function applyVisualSettings(snapScroll) {
    const root = document.documentElement.style;
    root.setProperty('--font-size', `${settings.fontSize}px`);
    root.setProperty('--column-width', `${settings.columnWidth}px`);
    root.setProperty('--focal-top', `${settings.focalTop}%`);
    root.setProperty('--line-height', String(settings.lineHeight));

    els.cameraAnchor.classList.toggle('hidden', !settings.showCameraAnchor);
    els.focalGuide.classList.toggle('hidden', !settings.showFocalGuide || settings.displayMode === 'phrase');

    // Display mode viewports
    els.scrollViewport.classList.toggle('hidden', settings.displayMode !== 'scroll');
    els.phraseViewport.classList.toggle('hidden', settings.displayMode !== 'phrase');

    document.querySelectorAll('[data-display-mode]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.displayMode === settings.displayMode);
    });
    document.querySelectorAll('[data-engine]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.engine === settings.engine);
    });
    document.querySelectorAll('[data-mirror]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.mirror === settings.mirror);
    });

    // Mirror classes
    els.stage.classList.remove('mirror-h', 'mirror-v', 'mirror-hv');
    if (settings.mirror !== 'none') {
      els.stage.classList.add(`mirror-${settings.mirror}`);
    }
    els.btnMirror.classList.toggle('active', settings.mirror !== 'none');

    // Sync settings inputs
    els.optFontSize.value = settings.fontSize;
    els.valFontSize.textContent = `${settings.fontSize}px`;
    els.optColumnWidth.value = settings.columnWidth;
    els.valColumnWidth.textContent = `${settings.columnWidth}px`;
    els.optFocalTop.value = settings.focalTop;
    els.valFocalTop.textContent = `${settings.focalTop}%`;
    els.optLineHeight.value = settings.lineHeight;
    els.valLineHeight.textContent = settings.lineHeight.toFixed(2);
    els.optPhraseUnits.value = settings.phraseUnits;
    els.valPhraseUnits.textContent = `${settings.phraseUnits} 字`;
    els.optLang.value = settings.lang;
    els.optLookahead.value = settings.lookahead;
    els.valLookahead.textContent = `${settings.lookahead} 字`;
    els.optCountdown.checked = settings.countdown;
    els.optAllowBacktrack.checked = settings.allowBacktrack;
    els.optShowCameraAnchor.checked = settings.showCameraAnchor;
    els.optShowFocalGuide.checked = settings.showFocalGuide;
    els.optWpm.value = settings.wpm;
    els.valWpm.textContent = `${settings.wpm} 字/分`;
    els.optVadThreshold.value = settings.vadThreshold;
    els.valVadThreshold.textContent = vadSensitivityLabel(settings.vadThreshold);

    tracker.options.allowBacktrack = settings.allowBacktrack;

    if (snapScroll) {
      recalculateTargetScroll(true);
    } else {
      recalculateTargetScroll(false);
    }
    renderPhraseView(false);
  }

  function vadSensitivityLabel(val) {
    if (val <= 3) return '低（抗噪）';
    if (val <= 7) return '中（推荐）';
    return '高（灵敏）';
  }

  // ==================== Script Rendering ====================
  function renderScriptDOM() {
    const container = els.scriptContent;
    container.innerHTML = '';
    displayTokenEls = new Array(tracker.script.displayTokens.length);

    let p = document.createElement('p');
    p.className = 'script-paragraph';
    let hasContentInP = false;

    for (const tok of tracker.script.displayTokens) {
      if (tok.type === 'newline') {
        if (hasContentInP) {
          container.appendChild(p);
          p = document.createElement('p');
          p.className = 'script-paragraph';
          hasContentInP = false;
        }
        displayTokenEls[tok.index] = null;
        continue;
      }

      const span = document.createElement('span');
      span.className = tok.type === 'cue' ? 'tok tok-cue' : 'tok';
      span.textContent = tok.text;
      span.dataset.didx = String(tok.index);
      p.appendChild(span);
      displayTokenEls[tok.index] = span;
      hasContentInP = true;
    }

    if (hasContentInP) {
      container.appendChild(p);
    }

    lastRenderedPhraseId = -1;
    updateTokenHighlights();
    recalculateTargetScroll(true);
    renderPhraseView(true);
    updateStatsUI();
  }

  function updateTokenHighlights() {
    const cursor = tracker.cursor;
    const displayTokens = tracker.script.displayTokens;
    const totalMatch = tracker.script.matchTokens.length;
    const currentDIdx = tracker.getCurrentDisplayIndex();

    for (let i = 0; i < displayTokens.length; i++) {
      const el = displayTokenEls[i];
      if (!el) continue;
      const tok = displayTokens[i];

      let isSpoken = false;
      let isCurrent = false;
      let isSoon = false;

      if (tok.matchStart >= 0) {
        if (tok.matchEnd <= cursor) {
          isSpoken = true;
        } else if (cursor < totalMatch && tok.matchStart <= cursor && cursor < tok.matchEnd) {
          isCurrent = true;
        } else if (tok.matchStart > cursor && tok.matchStart <= cursor + 6) {
          isSoon = true;
        }
      } else {
        // Punctuation/space inherits spoken status from surrounding display position
        if (i < currentDIdx || cursor >= totalMatch) {
          isSpoken = true;
        }
      }

      el.classList.toggle('tok-spoken', isSpoken);
      el.classList.toggle('tok-current', isCurrent);
      el.classList.toggle('tok-soon', isSoon);
    }

    const finished = totalMatch > 0 && cursor >= totalMatch;
    els.finishedBadge.classList.toggle('hidden', !finished);
  }

  /**
   * Compute offsetTop of a token span relative to #scrollTrack (immune to CSS mirror transforms).
   */
  function getTokenCenterYInTrack(el) {
    let top = 0;
    let node = el;
    while (node && node !== els.scrollTrack) {
      top += node.offsetTop;
      node = node.offsetParent;
    }
    return top + el.offsetHeight / 2;
  }

  /**
   * Compute target translateY so the active token (+ natural lookahead bias) stays locked
   * right on the single focal point line.
   */
  function recalculateTargetScroll(snapImmediately) {
    const matchTokens = tracker.script.matchTokens;
    if (!matchTokens.length) return;

    // Look slightly ahead of what was just spoken so eyes see the next syllable right at the focal point
    const targetMatchIdx = Math.min(matchTokens.length - 1, tracker.cursor + settings.lookahead);
    const dIdx = matchTokens[targetMatchIdx].displayIndex;
    const el = displayTokenEls[dIdx];
    if (!el) return;

    const stageH = els.stage.clientHeight || window.innerHeight;
    const focalY = stageH * (settings.focalTop / 100);
    const tokenCenterY = getTokenCenterYInTrack(el);

    targetScrollY = focalY - tokenCenterY;
    if (snapImmediately) {
      currentScrollY = targetScrollY;
      els.scrollTrack.style.transform = `translate3d(0, ${currentScrollY.toFixed(1)}px, 0)`;
    }
  }

  /**
   * Render Mode B: Fixed-Point Phrase View (Zero-eye-sweep mode).
   */
  function renderPhraseView(force) {
    const phrases = tracker.script.phrases;
    if (!phrases.length) {
      els.phrasePrev.textContent = '';
      els.phraseCurrent.textContent = '请点击右上角「编辑文稿」输入文字';
      els.phraseNext.textContent = '';
      els.phraseProgressFill.style.width = '0%';
      return;
    }

    const pIdx = tracker.getCurrentPhraseIndex();
    const prevPhrase = pIdx > 0 ? phrases[pIdx - 1] : null;
    const currPhrase = phrases[pIdx];
    const nextPhrase = pIdx + 1 < phrases.length ? phrases[pIdx + 1] : null;

    els.phrasePrev.textContent = prevPhrase ? prevPhrase.tokens.map((t) => t.text).join('') : '';
    els.phraseNext.textContent = nextPhrase ? `下一句：${nextPhrase.tokens.map((t) => t.text).join('')}` : '（最后一句）';

    const changed = pIdx !== lastRenderedPhraseId;
    if (changed || force) {
      lastRenderedPhraseId = pIdx;
      els.phraseCurrent.classList.remove('phrase-swap');
      void els.phraseCurrent.offsetWidth; // trigger reflow for smooth micro-fade
      if (changed) els.phraseCurrent.classList.add('phrase-swap');
    }

    // Build inner spans with per-token spoken dimming inside the stationary focal box
    els.phraseCurrent.innerHTML = '';
    const cursor = tracker.cursor;
    for (const tok of currPhrase.tokens) {
      const span = document.createElement('span');
      span.className = tok.type === 'cue' ? 'tok tok-cue' : 'tok';
      span.textContent = tok.text;
      span.dataset.didx = String(tok.index);
      if (tok.matchStart >= 0) {
        if (tok.matchEnd <= cursor) span.classList.add('tok-spoken');
        else if (tok.matchStart <= cursor && cursor < tok.matchEnd) span.classList.add('tok-current');
        else span.classList.add('tok-soon');
      } else if (tok.index < tracker.getCurrentDisplayIndex()) {
        span.classList.add('tok-spoken');
      }
      els.phraseCurrent.appendChild(span);
    }

    const spanLen = Math.max(1, currPhrase.matchEnd - currPhrase.matchStart);
    const doneInPhrase = Math.max(0, Math.min(spanLen, cursor - currPhrase.matchStart));
    els.phraseProgressFill.style.width = `${(doneInPhrase / spanLen) * 100}%`;
  }

  function updateStatsUI() {
    const total = tracker.script.matchTokens.length;
    const cur = tracker.cursor;
    const pct = total ? (cur / total) * 100 : 0;

    els.progressBarFill.style.width = `${pct.toFixed(2)}%`;
    els.progressBarThumb.style.left = `${pct.toFixed(2)}%`;
    els.statProgress.textContent = `${cur} / ${total} 字`;

    // Estimate real-time speaking speed (tokens/min) over the last 12 seconds
    const now = performance.now();
    recentAdvances = recentAdvances.filter((pt) => now - pt.t <= 12000);
    let measuredWpm = settings.wpm;
    if (recentAdvances.length >= 2) {
      const oldest = recentAdvances[0];
      const newest = recentAdvances[recentAdvances.length - 1];
      const dtMin = (newest.t - oldest.t) / 60000;
      const dWords = newest.cursor - oldest.cursor;
      if (dtMin > 0.04 && dWords > 3) {
        measuredWpm = Math.max(60, Math.min(480, Math.round(dWords / dtMin)));
        els.statSpeed.textContent = `${measuredWpm} 字/分`;
      } else {
        els.statSpeed.textContent = isRunning ? `${settings.wpm} 字/分` : '-- 字/分';
      }
    } else {
      els.statSpeed.textContent = isRunning && settings.engine !== 'asr' ? `${settings.wpm} 字/分` : '-- 字/分';
    }

    const remaining = Math.max(0, total - cur);
    const etaSec = Math.ceil((remaining / Math.max(60, measuredWpm)) * 60);
    els.statEta.textContent = `预计 ${formatDuration(etaSec)}`;
  }

  function formatDuration(sec) {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
  }

  function onCursorChanged(fromVoice) {
    if (fromVoice) {
      recentAdvances.push({ t: performance.now(), cursor: tracker.cursor });
    }
    virtualCursorFloat = tracker.cursor;
    updateTokenHighlights();
    recalculateTargetScroll(false);
    renderPhraseView(false);
    updateStatsUI();
  }

  // ==================== Animation Loop (60/120fps Butter-Smooth Glide + VAD + Auto) ====================
  function animationLoop(now) {
    const dt = Math.min(0.1, (now - lastFrameTime) / 1000);
    lastFrameTime = now;

    // 1. Update mic visualizer & VAD if audio analyser is active
    if (analyser && audioData) {
      analyser.getByteTimeDomainData(audioData);
      let sumSq = 0;
      for (let i = 0; i < audioData.length; i++) {
        const v = (audioData[i] - 128) / 128;
        sumSq += v * v;
      }
      const rms = Math.sqrt(sumSq / audioData.length);
      updateMicMeter(rms);

      if (isRunning && settings.engine === 'vad') {
        // Sensitivity 1..10 -> threshold 0.055 .. 0.008
        const thresh = 0.06 - settings.vadThreshold * 0.0052;
        if (rms >= thresh) {
          vadSpeaking = true;
          vadLastVoiceMs = now;
        } else if (now - vadLastVoiceMs > 420) {
          vadSpeaking = false;
        }

        if (vadSpeaking) {
          setStatus('speaking', '检测到人声 · 跟读中');
          advanceVirtualCursor(dt);
        } else {
          setStatus('listening', '停顿等待中（继续说话即滚动）');
        }
      }
    } else {
      updateMicMeter(0);
    }

    // 2. Smooth auto-scroll engine
    if (isRunning && settings.engine === 'auto') {
      advanceVirtualCursor(dt);
    }

    // 3. Smooth spring-damped vertical glide toward targetScrollY
    if (settings.displayMode === 'scroll') {
      const diff = targetScrollY - currentScrollY;
      if (Math.abs(diff) > 0.25) {
        // Frame-rate independent exponential smoothing
        const factor = 1 - Math.exp(-dt * 10.5);
        currentScrollY += diff * factor;
        els.scrollTrack.style.transform = `translate3d(0, ${currentScrollY.toFixed(2)}px, 0)`;
      } else if (diff !== 0) {
        currentScrollY = targetScrollY;
        els.scrollTrack.style.transform = `translate3d(0, ${currentScrollY.toFixed(2)}px, 0)`;
      }
    }

    requestAnimationFrame(animationLoop);
  }

  function advanceVirtualCursor(dt) {
    const total = tracker.script.matchTokens.length;
    if (!total || tracker.cursor >= total) {
      stopRunning();
      return;
    }
    const tokensPerSec = settings.wpm / 60;
    virtualCursorFloat = Math.min(total, virtualCursorFloat + tokensPerSec * dt);
    const nextIdx = Math.floor(virtualCursorFloat);
    if (nextIdx > tracker.cursor) {
      tracker.cursor = nextIdx;
      onCursorChanged(true);
    }
  }

  function updateMicMeter(rms) {
    const active = rms > 0.012;
    els.micMeter.classList.toggle('active', active);
    const weights = [0.65, 1.0, 0.85, 0.55];
    for (let i = 0; i < els.micBars.length; i++) {
      const h = active ? Math.min(100, Math.max(22, rms * 900 * weights[i])) : 20;
      els.micBars[i].style.height = `${h.toFixed(0)}%`;
    }
  }

  // ==================== Status & Alert Helpers ====================
  function setStatus(kind, label) {
    els.statusBadge.className = 'status-badge';
    if (kind) els.statusBadge.classList.add(kind);
    els.statusBadge.textContent = label;
  }

  function showAlert(message, showVadFallbackBtn) {
    els.alertText.textContent = message;
    els.btnFallbackVad.classList.toggle('hidden', !showVadFallbackBtn);
    els.alertBanner.classList.remove('hidden');
  }

  function hideAlert() {
    els.alertBanner.classList.add('hidden');
  }

  // ==================== Microphone Audio Context (Meter + VAD) ====================
  async function startMicAnalyser() {
    if (mediaStream && analyser) return true;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      return false;
    }
    try {
      mediaStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true
        }
      });
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      audioCtx = new AudioCtx();
      const source = audioCtx.createMediaStreamSource(mediaStream);
      analyser = audioCtx.createAnalyser();
      analyser.fftSize = 512;
      source.connect(analyser);
      audioData = new Uint8Array(analyser.fftSize);
      return true;
    } catch (err) {
      console.warn('Mic analyser unavailable:', err);
      return false;
    }
  }

  function stopMicAnalyser() {
    if (mediaStream) {
      mediaStream.getTracks().forEach((t) => t.stop());
      mediaStream = null;
    }
    if (audioCtx) {
      audioCtx.close().catch(() => {});
      audioCtx = null;
    }
    analyser = null;
    audioData = null;
    vadSpeaking = false;
  }

  // ==================== Engine 1: Web Speech API (ASR) ====================
  function getSpeechRecognitionCtor() {
    return window.SpeechRecognition || window.webkitSpeechRecognition || null;
  }

  function startASR() {
    const SpeechRecognition = getSpeechRecognitionCtor();
    if (!SpeechRecognition) {
      showAlert(
        '当前浏览器不支持 Web Speech 语音识别接口（推荐使用 Microsoft Edge 或 Google Chrome）。你也可以立即切换为 100% 离线的「声控节奏」模式！',
        true
      );
      setStatus('error', '不支持语音识别');
      stopRunning();
      return;
    }

    stopASRInstance();
    clearTimeout(asrRestartTimer);

    const rec = new SpeechRecognition();
    rec.lang = settings.lang;
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 2;

    sessionCutOffset = 0;
    currentSessionFinalLen = 0;

    rec.onstart = () => {
      asrConsecutiveErrors = 0;
      setStatus('listening', '正在聆听 · 自然朗读即可');
      els.liveTranscript.textContent = '麦克风已就绪，开始朗读后将实时跟随你的声音…';
    };

    rec.onresult = (event) => {
      let finalText = '';
      let interimText = '';
      let altInterimText = '';

      for (let i = 0; i < event.results.length; i++) {
        const res = event.results[i];
        const text0 = res[0] ? res[0].transcript : '';
        if (res.isFinal) {
          finalText += text0;
        } else {
          interimText += text0;
          altInterimText += (res[1] ? res[1].transcript : text0);
        }
      }

      currentSessionFinalLen = finalText.length;
      const effectiveFinal = finalText.slice(Math.min(sessionCutOffset, finalText.length));
      const combined = (effectiveFinal + interimText).trim();
      const altCombined = (effectiveFinal + altInterimText).trim();

      if (combined) {
        const tailPreview = combined.length > 36 ? '…' + combined.slice(-36) : combined;
        els.liveTranscript.textContent = `识别到：${tailPreview}`;
        setStatus('speaking', '语音同步中');

        let result = tracker.updateTranscript(combined);
        if (!result.advanced && altCombined && altCombined !== combined) {
          result = tracker.updateTranscript(altCombined);
        }
        if (result.advanced) {
          onCursorChanged(true);
          if (result.finished) {
            stopRunning();
            setStatus('listening', '已读完');
          }
        }
      }
    };

    rec.onerror = (event) => {
      const code = event.error;
      if (code === 'no-speech' || code === 'aborted') {
        // Normal silence or intentional restart
        return;
      }
      asrConsecutiveErrors++;
      if (code === 'not-allowed' || code === 'service-not-allowed') {
        showAlert('麦克风权限被拒绝。请在浏览器地址栏左侧允许使用麦克风，然后重新点击「开始跟读」。', false);
        setStatus('error', '缺少麦克风权限');
        stopRunning();
        return;
      }
      if (code === 'network') {
        showAlert(
          '浏览器在线语音识别服务暂时无法连接（提示：Chrome 的语音接口在国内通常需要代理，Microsoft Edge 可直连，或者直接点击右侧切换 100% 离线的「声控节奏」模式）。',
          true
        );
        setStatus('error', '语音网络受限');
        if (asrConsecutiveErrors >= 2) {
          stopRunning();
        }
        return;
      }
      setStatus('error', `识别提示: ${code}`);
    };

    rec.onend = () => {
      // Seamlessly keep listening as long as user hasn't paused
      if (isRunning && settings.engine === 'asr' && asrConsecutiveErrors < 3) {
        tracker.onSessionBoundary();
        asrRestartTimer = setTimeout(() => {
          if (isRunning && settings.engine === 'asr') {
            startASR();
          }
        }, 120);
      }
    };

    recognition = rec;
    try {
      rec.start();
    } catch (err) {
      console.warn('SpeechRecognition start failed:', err);
    }
  }

  function stopASRInstance() {
    clearTimeout(asrRestartTimer);
    if (recognition) {
      const old = recognition;
      recognition = null;
      old.onend = null;
      old.onerror = null;
      old.onresult = null;
      try {
        old.stop();
      } catch (_) {}
    }
  }

  // ==================== Start / Stop / Jump Controls ====================
  async function startRunning() {
    if (isRunning) return;
    hideAlert();
    stopSimulator();

    // If already at the very end, restart from top automatically
    if (tracker.cursor >= tracker.script.matchTokens.length && tracker.script.matchTokens.length > 0) {
      resetToStart();
    }

    isRunning = true;
    startTimeMs = performance.now();
    startCursor = tracker.cursor;
    recentAdvances = [{ t: startTimeMs, cursor: startCursor }];
    virtualCursorFloat = tracker.cursor;

    els.btnStartStop.classList.add('is-running');
    els.startStopLabel.textContent = '暂停跟读';

    if (settings.engine === 'asr') {
      // Start analyser for mic level bar (non-fatal if blocked, ASR handles its own mic)
      startMicAnalyser().catch(() => {});
      startASR();
    } else if (settings.engine === 'vad') {
      const ok = await startMicAnalyser();
      if (!ok) {
        showAlert('无法访问麦克风，请允许麦克风权限后再使用声控节奏模式，或切换到「匀速提词」模式。', false);
        stopRunning();
        return;
      }
      vadLastVoiceMs = 0;
      vadSpeaking = false;
      setStatus('listening', '声控就绪 · 开口即滚');
      els.liveTranscript.textContent = '离线声控模式：说话时按设定语速平滑滚动，停顿即自动暂停';
    } else {
      setStatus('speaking', `匀速提词 · ${settings.wpm} 字/分`);
      els.liveTranscript.textContent = '匀速提词进行中 · 可按 ↑/↓ 微调位置，空格键暂停';
    }
  }

  function cancelCountdown() {
    if (countdownTimer) {
      clearInterval(countdownTimer);
      countdownTimer = null;
    }
    isCountingDown = false;
    els.countdownOverlay.classList.add('hidden');
  }

  function startWithOptionalCountdown() {
    if (isRunning) return;
    if (isCountingDown) {
      cancelCountdown();
      startRunning();
      return;
    }
    if (!settings.countdown) {
      startRunning();
      return;
    }

    hideAlert();
    stopSimulator();
    if (tracker.cursor >= tracker.script.matchTokens.length && tracker.script.matchTokens.length > 0) {
      resetToStart();
    }

    isCountingDown = true;
    let remaining = 3;
    els.countdownNum.textContent = String(remaining);
    els.countdownOverlay.classList.remove('hidden');
    setStatus('listening', '准备倒计时…');

    countdownTimer = setInterval(() => {
      remaining -= 1;
      if (remaining <= 0) {
        cancelCountdown();
        startRunning();
      } else {
        els.countdownNum.textContent = String(remaining);
      }
    }, 900);
  }

  function stopRunning() {
    cancelCountdown();
    if (!isRunning) return;
    isRunning = false;
    stopASRInstance();
    stopMicAnalyser();

    els.btnStartStop.classList.remove('is-running');
    els.startStopLabel.textContent = '开始跟读';
    setStatus('', '已暂停');
  }

  function toggleRunning() {
    if (isRunning) stopRunning();
    else startWithOptionalCountdown();
  }

  function jumpToCursor(newCursor) {
    tracker.setCursor(newCursor);
    sessionCutOffset = currentSessionFinalLen;
    virtualCursorFloat = tracker.cursor;
    recentAdvances = [{ t: performance.now(), cursor: tracker.cursor }];
    updateTokenHighlights();
    recalculateTargetScroll(false);
    renderPhraseView(true);
    updateStatsUI();
  }

  function resetToStart() {
    jumpToCursor(0);
    recalculateTargetScroll(true);
    if (!isRunning) {
      els.liveTranscript.textContent = '已回到文稿开头，按空格键即可开始跟读';
    }
  }

  function stepByPhrase(delta) {
    const phrases = tracker.script.phrases;
    if (!phrases.length) return;
    const curP = tracker.getCurrentPhraseIndex();
    const targetP = Math.max(0, Math.min(phrases.length - 1, curP + delta));
    jumpToCursor(phrases[targetP].matchStart);
  }

  // ==================== Built-in Speech Simulator ====================
  const SIM_HOMOPHONES = {
    '提': '题', '词': '辞', '器': '气', '自': '字', '然': '燃',
    '的': '地', '地': '得', '在': '再', '做': '作', '识': '实',
    '实': '时', '视': '事', '音': '因', '同': '通', '点': '电',
    '流': '留', '畅': '唱', '工': '公', '具': '句', '进': '近'
  };

  function startSimulator(withNoise) {
    stopRunning();
    stopSimulator();
    if (tracker.cursor >= tracker.script.matchTokens.length) {
      resetToStart();
    }

    let simIdx = tracker.cursor;
    simTranscriptBuffer = '';
    setStatus('speaking', withNoise ? '模拟朗读（含同音错字）' : '模拟朗读测试中');

    simTimer = setInterval(() => {
      const tokens = tracker.script.matchTokens;
      if (simIdx >= tokens.length) {
        stopSimulator();
        setStatus('listening', '模拟朗读完成');
        return;
      }

      // Emit 2-3 tokens per ~550ms (~240 chars/min)
      const step = Math.min(tokens.length - simIdx, 2 + Math.floor(Math.random() * 2));
      let chunk = '';
      for (let i = 0; i < step; i++) {
        let raw = tokens[simIdx + i].raw;
        if (withNoise) {
          if (SIM_HOMOPHONES[raw] && Math.random() < 0.45) {
            raw = SIM_HOMOPHONES[raw];
          }
          if (Math.random() < 0.12) {
            chunk += '嗯';
          }
        }
        chunk += tokens[simIdx + i].kind === 'en' ? ` ${raw} ` : raw;
      }
      simIdx += step;
      simTranscriptBuffer += chunk;

      const preview = simTranscriptBuffer.length > 34 ? '…' + simTranscriptBuffer.slice(-34) : simTranscriptBuffer;
      els.liveTranscript.textContent = `模拟识别：${preview}`;

      const res = tracker.updateTranscript(simTranscriptBuffer);
      if (res.advanced) {
        onCursorChanged(true);
      }
    }, 520);
  }

  function stopSimulator() {
    if (simTimer) {
      clearInterval(simTimer);
      simTimer = null;
    }
  }

  // ==================== Drawers & UI Modes ====================
  function openDrawer(drawerEl) {
    closeAllDrawers();
    drawerEl.classList.remove('hidden');
    els.drawerBackdrop.classList.remove('hidden');
  }

  function closeAllDrawers() {
    els.editorDrawer.classList.add('hidden');
    els.settingsDrawer.classList.add('hidden');
    els.drawerBackdrop.classList.add('hidden');
  }

  function updateEditorStats() {
    const txt = els.scriptTextarea.value.trim();
    const count = txt.replace(/\s+/g, '').length;
    const sec = Math.ceil((count / Math.max(80, settings.wpm)) * 60);
    els.editorStats.textContent = `${count} 字 · 按 ${settings.wpm} 字/分预计 ${formatDuration(sec)}`;
  }

  function applyNewScript(text) {
    const cleaned = String(text || '').trim();
    if (!cleaned) return;
    stopRunning();
    stopSimulator();
    rawScript = cleaned;
    saveScript();
    tracker.loadScript(rawScript, settings.phraseUnits);
    renderScriptDOM();
    closeAllDrawers();
    setStatus('', '待机');
    els.liveTranscript.textContent = '新文稿已就绪！按空格键或点击「开始跟读」即可开始';
  }

  function toggleCleanMode(forceState) {
    isCleanMode = typeof forceState === 'boolean' ? forceState : !isCleanMode;
    document.body.classList.toggle('clean-mode', isCleanMode);
    els.btnExitClean.classList.toggle('hidden', !isCleanMode);
    if (isCleanMode) {
      closeAllDrawers();
      els.simulatorPanel.classList.add('hidden');
    }
  }

  function toggleFullscreen() {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => {});
    } else {
      document.exitFullscreen().catch(() => {});
    }
  }

  // ==================== Event Bindings ====================
  function bindEvents() {
    // Display Mode switcher
    document.querySelectorAll('[data-display-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        settings.displayMode = btn.dataset.displayMode;
        saveSettings();
        applyVisualSettings(true);
      });
    });

    // Engine switcher
    document.querySelectorAll('[data-engine]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const wasRunning = isRunning;
        if (wasRunning) stopRunning();
        settings.engine = btn.dataset.engine;
        saveSettings();
        applyVisualSettings(false);
        hideAlert();
        if (wasRunning) startRunning();
      });
    });

    // Primary toolbar buttons
    els.btnStartStop.addEventListener('click', toggleRunning);
    els.countdownOverlay.addEventListener('click', () => {
      if (isCountingDown) {
        cancelCountdown();
        startRunning();
      }
    });
    els.btnEdit.addEventListener('click', () => {
      els.scriptTextarea.value = rawScript;
      updateEditorStats();
      openDrawer(els.editorDrawer);
      els.scriptTextarea.focus();
    });
    els.btnSettings.addEventListener('click', () => openDrawer(els.settingsDrawer));
    els.btnCleanMode.addEventListener('click', () => toggleCleanMode(true));
    els.btnExitClean.addEventListener('click', () => toggleCleanMode(false));
    els.btnFullscreen.addEventListener('click', toggleFullscreen);

    // Alert banner
    els.btnDismissAlert.addEventListener('click', hideAlert);
    els.btnFallbackVad.addEventListener('click', () => {
      hideAlert();
      stopRunning();
      settings.engine = 'vad';
      saveSettings();
      applyVisualSettings(false);
      startRunning();
    });

    // Click any word in the script (Scroll or Phrase mode) to jump straight there
    function handleTokenClick(e) {
      const span = e.target.closest('.tok');
      if (!span) return;
      const dIdx = Number(span.dataset.didx);
      if (!Number.isNaN(dIdx)) {
        tracker.setCursorByDisplayIndex(dIdx);
        sessionCutOffset = currentSessionFinalLen;
        virtualCursorFloat = tracker.cursor;
        recentAdvances = [{ t: performance.now(), cursor: tracker.cursor }];
        updateTokenHighlights();
        recalculateTargetScroll(false);
        renderPhraseView(true);
        updateStatsUI();
      }
    }
    els.scriptContent.addEventListener('click', handleTokenClick);
    els.phraseCurrent.addEventListener('click', handleTokenClick);

    // Mouse wheel gentle nudge on stage
    els.stage.addEventListener(
      'wheel',
      (e) => {
        if (!els.editorDrawer.classList.contains('hidden') || !els.settingsDrawer.classList.contains('hidden')) {
          return;
        }
        e.preventDefault();
        const step = e.deltaY > 0 ? 4 : -4;
        jumpToCursor(tracker.cursor + step);
      },
      { passive: false }
    );

    // Progress scrub bar
    let scrubbing = false;
    function scrubToClientX(clientX) {
      const rect = els.progressBarWrap.getBoundingClientRect();
      const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      const targetIdx = Math.round(ratio * tracker.script.matchTokens.length);
      jumpToCursor(targetIdx);
    }
    els.progressBarWrap.addEventListener('mousedown', (e) => {
      scrubbing = true;
      scrubToClientX(e.clientX);
    });
    window.addEventListener('mousemove', (e) => {
      if (scrubbing) scrubToClientX(e.clientX);
    });
    window.addEventListener('mouseup', () => {
      scrubbing = false;
    });

    // Dock controls
    els.btnStepBack.addEventListener('click', () => stepByPhrase(-1));
    els.btnStepForward.addEventListener('click', () => stepByPhrase(1));
    els.btnReset.addEventListener('click', resetToStart);
    els.btnRestartFromBadge.addEventListener('click', () => {
      resetToStart();
      startRunning();
    });
    els.btnMirror.addEventListener('click', () => {
      settings.mirror = settings.mirror === 'none' ? 'h' : 'none';
      saveSettings();
      applyVisualSettings(false);
    });
    els.btnSimulator.addEventListener('click', () => {
      els.simulatorPanel.classList.toggle('hidden');
    });

    // Editor drawer
    els.btnCloseEditor.addEventListener('click', closeAllDrawers);
    els.btnCloseSettings.addEventListener('click', closeAllDrawers);
    els.drawerBackdrop.addEventListener('click', closeAllDrawers);
    els.scriptTextarea.addEventListener('input', updateEditorStats);
    els.btnClearScript.addEventListener('click', () => {
      els.scriptTextarea.value = '';
      updateEditorStats();
      els.scriptTextarea.focus();
    });
    els.btnApplyScript.addEventListener('click', () => {
      applyNewScript(els.scriptTextarea.value);
    });

    document.querySelectorAll('[data-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.preset;
        if (PRESET_SCRIPTS[key]) {
          els.scriptTextarea.value = PRESET_SCRIPTS[key];
          updateEditorStats();
        }
      });
    });

    // Insert inline non-spoken stage cue tag at textarea cursor
    document.querySelectorAll('[data-insert-cue]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const cue = btn.dataset.insertCue;
        const ta = els.scriptTextarea;
        const start = ta.selectionStart ?? ta.value.length;
        const end = ta.selectionEnd ?? ta.value.length;
        const before = ta.value.slice(0, start);
        const after = ta.value.slice(end);
        const spacerBefore = before && !/\s$/.test(before) ? ' ' : '';
        const spacerAfter = after && !/^\s/.test(after) ? ' ' : '';
        const inserted = `${spacerBefore}${cue}${spacerAfter}`;
        ta.value = before + inserted + after;
        const nextPos = start + inserted.length;
        ta.focus();
        ta.setSelectionRange(nextPos, nextPos);
        updateEditorStats();
      });
    });

    els.fileImportInput.addEventListener('change', (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        els.scriptTextarea.value = String(reader.result || '');
        updateEditorStats();
      };
      reader.readAsText(file, 'utf-8');
      e.target.value = '';
    });

    // Settings controls
    function bindRange(el, key, parseFn, onAfter) {
      el.addEventListener('input', () => {
        settings[key] = parseFn(el.value);
        saveSettings();
        applyVisualSettings(false);
        if (onAfter) onAfter();
      });
    }
    bindRange(els.optFontSize, 'fontSize', Number);
    bindRange(els.optColumnWidth, 'columnWidth', Number);
    bindRange(els.optFocalTop, 'focalTop', Number);
    bindRange(els.optLineHeight, 'lineHeight', parseFloat);
    bindRange(els.optPhraseUnits, 'phraseUnits', Number, () => {
      const prevCursor = tracker.cursor;
      tracker.loadScript(rawScript, settings.phraseUnits);
      tracker.setCursor(prevCursor);
      renderPhraseView(true);
    });
    bindRange(els.optLookahead, 'lookahead', Number);
    bindRange(els.optWpm, 'wpm', Number, updateStatsUI);
    bindRange(els.optVadThreshold, 'vadThreshold', Number);

    els.optLang.addEventListener('change', () => {
      settings.lang = els.optLang.value;
      saveSettings();
      if (isRunning && settings.engine === 'asr') {
        startASR();
      }
    });
    els.optCountdown.addEventListener('change', () => {
      settings.countdown = els.optCountdown.checked;
      saveSettings();
    });
    els.optAllowBacktrack.addEventListener('change', () => {
      settings.allowBacktrack = els.optAllowBacktrack.checked;
      saveSettings();
      applyVisualSettings(false);
    });
    els.optShowCameraAnchor.addEventListener('change', () => {
      settings.showCameraAnchor = els.optShowCameraAnchor.checked;
      saveSettings();
      applyVisualSettings(false);
    });
    els.optShowFocalGuide.addEventListener('change', () => {
      settings.showFocalGuide = els.optShowFocalGuide.checked;
      saveSettings();
      applyVisualSettings(false);
    });

    document.querySelectorAll('[data-mirror]').forEach((btn) => {
      btn.addEventListener('click', () => {
        settings.mirror = btn.dataset.mirror;
        saveSettings();
        applyVisualSettings(false);
      });
    });

    // Simulator controls
    els.btnCloseSim.addEventListener('click', () => {
      stopSimulator();
      els.simulatorPanel.classList.add('hidden');
    });
    els.btnSimAutoPlay.addEventListener('click', () => startSimulator(false));
    els.btnSimWithNoise.addEventListener('click', () => startSimulator(true));
    els.btnSimPause.addEventListener('click', () => {
      stopSimulator();
      setStatus('', '模拟已暂停');
    });
    function sendManualSim() {
      const txt = els.simManualInput.value.trim();
      if (!txt) return;
      simTranscriptBuffer += (simTranscriptBuffer ? ' ' : '') + txt;
      const res = tracker.updateTranscript(simTranscriptBuffer);
      els.liveTranscript.textContent = `手动模拟：${txt}`;
      if (res.advanced) onCursorChanged(true);
      els.simManualInput.value = '';
    }
    els.btnSimSend.addEventListener('click', sendManualSim);
    els.simManualInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        sendManualSim();
      }
    });

    // Window resize -> keep focal line perfectly aligned
    window.addEventListener('resize', () => {
      recalculateTargetScroll(true);
    });

    // Global Keyboard Shortcuts
    window.addEventListener('keydown', (e) => {
      const tag = document.activeElement && document.activeElement.tagName;
      const isTyping = tag === 'TEXTAREA' || tag === 'INPUT' || tag === 'SELECT';

      if (e.key === 'Escape') {
        if (isCountingDown) {
          cancelCountdown();
          setStatus('', '已取消倒计时');
          return;
        }
        if (!els.editorDrawer.classList.contains('hidden') || !els.settingsDrawer.classList.contains('hidden')) {
          closeAllDrawers();
          return;
        }
        if (isCleanMode) {
          toggleCleanMode(false);
          return;
        }
      }

      if (isTyping) return;

      if (e.code === 'Space') {
        e.preventDefault();
        toggleRunning();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        stepByPhrase(-1);
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        stepByPhrase(1);
      } else if (e.key === 'r' || e.key === 'R') {
        e.preventDefault();
        resetToStart();
      } else if (e.key === 'e' || e.key === 'E') {
        e.preventDefault();
        els.btnEdit.click();
      } else if (e.key === 'h' || e.key === 'H') {
        e.preventDefault();
        toggleCleanMode();
      } else if (e.key === 'm' || e.key === 'M') {
        e.preventDefault();
        els.btnMirror.click();
      } else if (e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        toggleFullscreen();
      }
    });
  }

  // ==================== Init ====================
  function init() {
    applyVisualSettings(false);
    renderScriptDOM();
    bindEvents();
    if (window.location.protocol === 'file:') {
      showAlert(
        '提示：当前以本地文件（file://）方式打开，浏览器可能限制麦克风持续权限。建议访问在线版或双击「启动提词器.bat」通过 localhost 启动。',
        false
      );
    }
    requestAnimationFrame(animationLoop);
  }

  init();
})();
