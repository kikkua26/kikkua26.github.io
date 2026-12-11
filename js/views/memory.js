// kikkua · 翻卡记忆 — 用字库里的汉字玩配对记忆
// 玩法：每个汉字在棋盘上出现两张，位置随机打散。孩子一张张点开，
//       连续翻两张不一样的会自己盖回去，两张同字才算配对成功、留在桌上；
//       翻牌时立刻读出这个字，配对成功再读一遍「字 + 组词」。
// 布局：满屏不滚动，画布尺寸按可视区算，三端适配见 memory.css。

import { ICONS } from '../icons.js';

const DATA_URL = '/data/hanzi/chars.json';
const LIBRARIES_URL = '/data/hanzi/libraries.json';
const CFG_KEY = 'kikkua_hz_memory_cfg';
const REC_KEY = 'kikkua_hz_memory_rec';
const UNLOCK_KEY = 'kikkua_hz_unlocked';
const LOCKED_LIBS = new Set(['gaopin', 'quanbu']);
const BACK_MS = 850; // 两张不一样时，留给孩子看清楚的时间

// 可选棋盘：列 × 行，卡片总数必须是偶数
const GRIDS = [
  { id: '3x2', cols: 3, rows: 2, name: '入门', hint: '3×2 · 6 张' },
  { id: '4x3', cols: 4, rows: 3, name: '简单', hint: '4×3 · 12 张' },
  { id: '4x4', cols: 4, rows: 4, name: '中等', hint: '4×4 · 16 张' },
  { id: '5x4', cols: 5, rows: 4, name: '挑战', hint: '5×4 · 20 张' },
];

// 卡背图案：每局统一一个，避免孩子以为图案和字有关系
const COVER_MARKS = ['🌸', '🌟', '🍀', '🎈', '🌈', '🍭'];

// ── 线性图标（lucide 风格，与站内一致） ──
const icon = (path, size = 16) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${path}</svg>`;
const IC = {
  gear: icon('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09a1.65 1.65 0 0 0-1.08-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.6a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9c.14.35.4.64.73.83.3.17.64.26.98.26H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z"/>'),
  help: icon('<circle cx="12" cy="12" r="9"/><path d="M9.6 9.2a2.5 2.5 0 0 1 4.7 1.1c0 1.6-2.1 1.9-2.1 3.4"/><path d="M12 17.2h.01"/>'),
};

// ══════════════════════════════════════════
//  运行时状态
// ══════════════════════════════════════════

const S = { grid: '4x3', lib: 'qimeng', speakOn: true, soundOn: true };

let root = null;
let charsMap = null;      // Map<字, {c,p,w}>
let libs = null;          // 字库注册表
let dataPromise = null;   // 数据只拉一次
let timers = new Set();
let boardRO = null;

let cards = [];           // [{key,char,p,words,el,open,matched}]
let roundChars = [];      // 本局用到的字（「重开一局」沿用）
let openIdx = [];         // 当前翻开的卡片下标（最多两张）
let lock = false;         // 比对中，暂时不接受点击
let matchedCount = 0;
let flipCount = 0;
let startTs = 0;          // 第一次翻牌的时间戳
let endTs = 0;            // 通关时间戳
let tickId = null;

const later = (fn, ms) => {
  const id = setTimeout(fn, ms);
  timers.add(id);
  return id;
};
const live = () => !!root && root.isConnected;
const $id = (id) => (live() ? root.querySelector('#' + id) : null);
const $ = (sel) => (live() ? root.querySelector(sel) : null);

const esc = (s) =>
  String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const shuffle = (arr) => {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

const fmtTime = (sec) => {
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

const gridOf = () => GRIDS.find((g) => g.id === S.grid) || GRIDS[1];

function isUnlocked() {
  try { return localStorage.getItem(UNLOCK_KEY) === '1'; } catch { return false; }
}

// ── 配置 / 纪录 ──
function loadCfg() {
  try {
    const raw = localStorage.getItem(CFG_KEY);
    const o = raw ? JSON.parse(raw) : null;
    if (!o || typeof o !== 'object') return;
    if (GRIDS.some((g) => g.id === o.grid)) S.grid = o.grid;
    if (typeof o.lib === 'string' && o.lib) S.lib = o.lib;
    if (typeof o.speakOn === 'boolean') S.speakOn = o.speakOn;
    if (typeof o.soundOn === 'boolean') S.soundOn = o.soundOn;
  } catch { /* ignore */ }
}

function saveCfg() {
  try { localStorage.setItem(CFG_KEY, JSON.stringify(S)); } catch { /* ignore */ }
}

function loadRecs() {
  try {
    const o = JSON.parse(localStorage.getItem(REC_KEY) || '{}');
    return o && typeof o === 'object' ? o : {};
  } catch { return {}; }
}

function saveRecs(o) {
  try { localStorage.setItem(REC_KEY, JSON.stringify(o)); } catch { /* ignore */ }
}

// ══════════════════════════════════════════
//  音效（Web Audio 本地合成，零网络依赖）
// ══════════════════════════════════════════

let audioCtx = null;

function ensureCtx() {
  if (!audioCtx) {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      audioCtx = new AC();
    } catch { return null; }
  }
  if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
  return audioCtx;
}

function tone(ctx, freq, at, dur, type, vol) {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type || 'triangle';
  osc.frequency.value = freq;
  const v = vol || 0.12;
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(v, at + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  osc.connect(gain).connect(ctx.destination);
  osc.start(at);
  osc.stop(at + dur + 0.05);
}

const sfx = (fn) => {
  if (!S.soundOn) return;
  const ctx = ensureCtx();
  if (!ctx) return;
  fn(ctx, ctx.currentTime + 0.01);
};

// 翻牌：轻轻一声「嗒」
const sfxFlip = () => sfx((ctx, t) => tone(ctx, 720, t, 0.09, 'sine', 0.07));
// 配对成功：上行的三连音
const sfxMatch = () => sfx((ctx, t) => [523.25, 659.25, 783.99].forEach((f, i) => tone(ctx, f, t + i * 0.075, 0.2, 'triangle', 0.14)));
// 没配上：两个低音，温柔一点
const sfxMiss = () => sfx((ctx, t) => {
  tone(ctx, 233.08, t, 0.13, 'sine', 0.055);
  tone(ctx, 196, t + 0.12, 0.18, 'sine', 0.055);
});
// 通关：欢快的琶音 + 长音
const sfxWin = () => sfx((ctx, t) => {
  [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(ctx, f, t + i * 0.09, 0.2, 'triangle', 0.14));
  [523.25, 659.25, 783.99, 1046.5].forEach((f) => tone(ctx, f, t + 0.44, 0.5, 'triangle', 0.06));
});

// ══════════════════════════════════════════
//  朗读（系统 TTS 优先，responsiveVoice 兜底）
// ══════════════════════════════════════════

let speakToken = 0;
let rvPromise = null;
let speakWarned = false;

function speechText(text) {
  return String(text || '')
    .replace(/[^\u4e00-\u9fff，、。！？；：]/g, '')
    .replace(/^[，、。！？；：]+|[，、。！？；：]+$/g, '');
}

function whenResponsiveVoiceReady(timeout = 4000) {
  if (window.responsiveVoice && typeof window.responsiveVoice.speak === 'function') return Promise.resolve(true);
  if (rvPromise) return rvPromise;
  rvPromise = new Promise((resolve) => {
    const start = Date.now();
    const check = () => {
      if (window.responsiveVoice && typeof window.responsiveVoice.speak === 'function') return resolve(true);
      if (Date.now() - start > timeout) return resolve(false);
      setTimeout(check, 150);
    };
    check();
  });
  return rvPromise;
}

// 挑选最佳中文语音：优先高质量女声（晓晓/晓伊等，适合儿童教学）
function pickChineseVoice(voices) {
  const zh = voices.filter((v) => v.lang && /^zh/i.test(v.lang));
  if (!zh.length) return null;
  const prefer = ['xiaoxiao', 'xiaoyi', 'xiaomo', 'huihui', 'yaoyao', 'kangkang', 'tingting', 'female'];
  const scored = zh.map((v) => {
    const n = (v.name || '').toLowerCase();
    let s = 0;
    prefer.forEach((k, i) => { if (n.includes(k)) s = Math.max(s, 100 - i * 5); });
    if (/zh[-_]?cn/i.test(v.lang) || /mainland|mandarin/i.test(n)) s += 20;
    if (v.localService === false) s += 8;
    return { v, s };
  });
  scored.sort((a, b) => b.s - a.s);
  return scored[0].v;
}

function speakNative(text, token) {
  if (!('speechSynthesis' in window)) return Promise.resolve(false);
  return new Promise((resolve) => {
    let settled = false;
    let started = false;
    let timer = null;
    let attemptTimer = null;
    const done = (ok) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      clearTimeout(attemptTimer);
      resolve(ok);
    };
    const attempt = () => {
      try {
        const voice = pickChineseVoice(window.speechSynthesis.getVoices());
        if (!voice) return done(false);
        const u = new SpeechSynthesisUtterance(text);
        u.lang = voice.lang || 'zh-CN';
        u.rate = 0.8;
        u.pitch = 1.05;
        u.voice = voice;
        u.onstart = () => {
          started = true;
          if (token !== speakToken) { window.speechSynthesis.cancel(); return done(false); }
          done(true);
        };
        u.onerror = () => { if (!started) done(false); };
        window.speechSynthesis.cancel();
        window.speechSynthesis.speak(u);
        timer = setTimeout(() => { if (!started) { window.speechSynthesis.cancel(); done(false); } }, 1500);
      } catch { done(false); }
    };
    if (window.speechSynthesis.getVoices().length) attempt();
    else {
      window.speechSynthesis.addEventListener('voiceschanged', attempt, { once: true });
      attemptTimer = setTimeout(attempt, 700);
    }
  });
}

function speakResponsive(text, token) {
  return whenResponsiveVoiceReady().then((ready) => {
    if (!ready || token !== speakToken) return false;
    return new Promise((resolve) => {
      let settled = false;
      const done = (ok) => { if (!settled) { settled = true; resolve(ok); } };
      const timer = setTimeout(() => done(false), 4000);
      try {
        window.responsiveVoice.cancel();
        window.responsiveVoice.speak(speechText(text), 'Chinese Female', {
          rate: 0.85,
          pitch: 1,
          onstart: () => { clearTimeout(timer); done(true); },
          onerror: () => { clearTimeout(timer); done(false); },
        });
      } catch {
        clearTimeout(timer);
        done(false);
      }
    });
  });
}

async function say(text) {
  if (!S.speakOn) return;
  const clean = speechText(text);
  if (!clean) return;
  speakToken += 1;
  const token = speakToken;
  if (await speakNative(clean, token)) return;
  if (token !== speakToken) return;
  if (await speakResponsive(clean, token)) return;
  if (!speakWarned) {
    speakWarned = true;
    toast('这台设备暂时读不出声，可以换个浏览器试试');
  }
}

function stopSpeech() {
  speakToken += 1;
  try { window.speechSynthesis && window.speechSynthesis.cancel(); } catch { /* ignore */ }
  try { window.responsiveVoice && window.responsiveVoice.cancel(); } catch { /* ignore */ }
}

// ── 轻提示 ──
function toast(text) {
  const el = document.createElement('div');
  el.className = 'mm-toast';
  el.textContent = text;
  document.body.appendChild(el);
  requestAnimationFrame(() => el.classList.add('is-on'));
  setTimeout(() => {
    el.classList.remove('is-on');
    setTimeout(() => el.remove(), 320);
  }, 2200);
}

// ══════════════════════════════════════════
//  数据
// ══════════════════════════════════════════

function loadData() {
  if (charsMap && libs) return Promise.resolve();
  if (dataPromise) return dataPromise;
  dataPromise = Promise.all([
    fetch(DATA_URL).then((r) => (r.ok ? r.json() : Promise.reject(new Error('HTTP ' + r.status)))),
    fetch(LIBRARIES_URL).then((r) => (r.ok ? r.json() : Promise.reject(new Error('HTTP ' + r.status)))),
  ])
    .then(([charsJson, libsJson]) => {
      const list = (charsJson && charsJson.chars) || [];
      charsMap = new Map(list.filter((e) => e && e.c).map((e) => [e.c, e]));
      libs = (libsJson && libsJson.libraries) || [];
      dataPromise = null;
    })
    .catch((err) => {
      dataPromise = null;
      throw err;
    });
  return dataPromise;
}

// 某个字库可用的字池（只留单字，且必须能在 chars.json 里找到拼音）
function poolFor(libId) {
  if (!libs || !charsMap) return [];
  const lib = libs.find((l) => l.id === libId) || libs.find((l) => l.id === 'qimeng');
  if (!lib) return [];
  const raw = lib.all ? [...charsMap.keys()] : lib.chars || [];
  return [...new Set(raw)].filter((c) => typeof c === 'string' && c.length === 1 && charsMap.has(c));
}

// ══════════════════════════════════════════
//  发牌 / 布局
// ══════════════════════════════════════════

function buildRound(keepChars) {
  if (!live()) return;
  const grid = gridOf();
  const want = (grid.cols * grid.rows) / 2;
  const pool = poolFor(S.lib);

  if (pool.length < 2) {
    const board = $id('mmBoard');
    if (board) board.innerHTML = '<p class="mm-empty">这个字库里没有可用的字，去设置里换一个吧</p>';
    return;
  }

  let chars;
  if (keepChars && roundChars.length) chars = roundChars.slice();
  else chars = shuffle(pool).slice(0, Math.min(want, pool.length));
  if (chars.length < 2) return;
  roundChars = chars.slice();

  // 清空这一局的状态
  timers.forEach(clearTimeout);
  timers.clear();
  if (tickId) { clearInterval(tickId); tickId = null; }
  cards = [];
  openIdx = [];
  lock = false;
  matchedCount = 0;
  flipCount = 0;
  startTs = 0;
  endTs = 0;
  const win = $id('mmWin');
  if (win) { win.hidden = true; win.innerHTML = ''; }

  const board = $id('mmBoard');
  if (!board) return;
  const hiddenLoading = $id('mmLoading');
  if (hiddenLoading) hiddenLoading.hidden = true;

  const cols = grid.cols;
  const rows = Math.ceil((chars.length * 2) / cols);
  board.style.setProperty('--cols', String(cols));
  board.style.setProperty('--rows', String(rows));
  board.innerHTML = '';

  const mark = COVER_MARKS[Math.floor(Math.random() * COVER_MARKS.length)];
  const deck = shuffle(chars.concat(chars));

  deck.forEach((ch, i) => {
    const entry = charsMap.get(ch) || { c: ch, p: '', w: [] };
    const el = document.createElement('button');
    el.type = 'button';
    el.className = 'mm-card';
    el.dataset.idx = String(i);
    el.style.animationDelay = i * 22 + 'ms';
    el.innerHTML = `
      <span class="mm-card-inner">
        <span class="mm-face mm-cover" aria-hidden="true">
          <span class="mm-cover-mark">${mark}</span>
          <span class="mm-seen-dot"></span>
        </span>
        <span class="mm-face mm-front">
          <span class="mm-glyph">${esc(ch)}</span>
          <span class="mm-py">${esc(entry.p || '')}</span>
        </span>
      </span>`;
    board.appendChild(el);
    const card = { key: ch, char: ch, p: entry.p || '', words: entry.w || [], el, open: false, matched: false, seen: false };
    cards.push(card);
    refreshAria(card);
  });

  board.classList.remove('is-dealing');
  void board.offsetWidth;
  board.classList.add('is-dealing');

  updateHud();
  updateTimeText();
  requestAnimationFrame(fitBoard);
}

// 卡片尺寸按可视区算：格子始终是正方形，整块棋盘居中
function fitBoard() {
  const stage = $id('mmStage');
  const board = $id('mmBoard');
  if (!stage || !board || !cards.length) return;
  const cols = gridOf().cols;
  const rows = Math.ceil(cards.length / cols);
  const W = stage.clientWidth;
  const H = stage.clientHeight;
  if (!W || !H) return;

  const gap = W < 360 ? 6 : W < 520 ? 8 : 10;
  const fit = Math.min((W - gap * (cols - 1)) / cols, (H - gap * (rows - 1)) / rows);
  // 最多 150px 见方：小棋盘不在大屏上变成巨卡
  const cell = Math.max(34, Math.min(150, Math.floor(fit)));

  board.style.width = cell * cols + gap * (cols - 1) + 'px';
  board.style.height = cell * rows + gap * (rows - 1) + 'px';
  board.style.setProperty('--mm-cell', cell + 'px');
  board.style.setProperty('--mm-gap', gap + 'px');
  board.style.setProperty('--cols', String(cols));
  board.style.setProperty('--rows', String(rows));
}

// ══════════════════════════════════════════
//  玩：翻牌 → 比对 → 配对
// ══════════════════════════════════════════

function refreshAria(card) {
  const pos = cards.indexOf(card) + 1;
  const state = card.matched
    ? `已配对，${card.char}`
    : card.open
      ? `已翻开，${card.char}`
      : card.seen
        ? '看过一次，还没翻开'
        : '还没翻开';
  card.el.setAttribute('aria-label', `第 ${pos} 张卡片，${state}`);
  card.el.setAttribute('aria-pressed', String(card.open || card.matched));
}

function tryFlip(idx) {
  const card = cards[idx];
  if (!card || lock) return;

  // 已经配对好的卡片：再点一下重听一遍「字 + 组词」
  if (card.matched) {
    const word = (card.words || []).find((w) => w && w.length >= 2);
    say(word ? `${card.char}，${word}` : card.char);
    card.el.classList.remove('mm-ping');
    void card.el.offsetWidth;
    card.el.classList.add('mm-ping');
    return;
  }
  if (card.open) return;

  if (!startTs) startTimer();
  card.open = true;
  card.el.classList.add('is-open');
  refreshAria(card);
  flipCount += 1;
  updateHud();

  if (S.soundOn) sfxFlip();
  // 翻开的同时把这个字读出来
  say(card.char);

  openIdx.push(idx);
  if (openIdx.length < 2) return;

  const a = cards[openIdx[0]];
  const b = cards[openIdx[1]];

  if (a.key === b.key) {
    openIdx = [];
    a.matched = true;
    b.matched = true;
    a.el.classList.add('is-matched');
    b.el.classList.add('is-matched');
    refreshAria(a);
    refreshAria(b);
    matchedCount += 1;
    updateHud();
    if (S.soundOn) sfxMatch();
    spark(b.el);
    // 第一次配对成功后，把「怎么玩」的提示收起来
    const tip = $id('mmTip');
    if (tip) tip.hidden = true;
    const word = (a.words || []).find((w) => w && w.length >= 2);
    later(() => say(word ? `${a.char}，${word}` : a.char), 280);
    if (matchedCount >= cards.length / 2) later(finishRound, 640);
    return;
  }

  // 没配上：让孩子看清楚，再自己盖回去
  lock = true;
  a.el.classList.add('is-wrong');
  b.el.classList.add('is-wrong');
  if (S.soundOn) sfxMiss();
  later(() => {
    [a, b].forEach((c) => {
      c.open = false;
      // 翻过一次的卡片，卡背留一个小圆点，提醒「这张看过了」
      c.seen = true;
      c.el.classList.add('is-seen');
      c.el.classList.remove('is-open', 'is-wrong');
      refreshAria(c);
    });
    openIdx = [];
    lock = false;
  }, BACK_MS);
}

function updateHud() {
  const pairs = cards.length / 2 || 0;
  const pairsEl = $id('mmPairs');
  if (pairsEl) pairsEl.textContent = `${matchedCount}/${pairs}`;
  const flipsEl = $id('mmFlips');
  if (flipsEl) flipsEl.textContent = String(flipCount);
  const bar = $id('mmBar');
  if (bar) bar.style.width = pairs ? ((matchedCount / pairs) * 100).toFixed(1) + '%' : '0%';
}

function startTimer() {
  if (tickId) return;
  startTs = Date.now();
  tickId = setInterval(updateTimeText, 300);
  updateTimeText();
}

function stopTimer() {
  if (tickId) {
    clearInterval(tickId);
    tickId = null;
  }
}

function elapsedSec() {
  if (!startTs) return 0;
  return Math.max(0, Math.floor(((endTs || Date.now()) - startTs) / 1000));
}

function updateTimeText() {
  const el = $id('mmTime');
  if (el) el.textContent = fmtTime(elapsedSec());
}

function finishRound() {
  if (!live()) return;
  const secs = elapsedSec();
  endTs = Date.now();
  stopTimer();
  updateTimeText();

  const pairs = cards.length / 2;
  const ideal = pairs * 2;
  const ratio = ideal ? flipCount / ideal : 1;
  const stars = ratio <= 1.35 ? 3 : ratio <= 1.9 ? 2 : 1;

  const recs = loadRecs();
  const prev = recs[S.grid];
  const better = !prev || flipCount < prev.flips || (flipCount === prev.flips && secs < prev.secs);
  if (better) {
    recs[S.grid] = { flips: flipCount, secs };
    saveRecs(recs);
  }

  const win = $id('mmWin');
  if (!win) return;
  win.innerHTML = `
    <div class="mm-win-card" role="dialog" aria-modal="true" aria-label="通关">
      <div class="mm-win-emoji">🎉</div>
      <div class="mm-win-stars" aria-label="获得 ${stars} 颗星">${'⭐️'.repeat(stars)}${'☆'.repeat(3 - stars)}</div>
      <h2>全部找到啦！</h2>
      <p class="mm-win-stat">用时 ${fmtTime(secs)} · 翻牌 ${flipCount} 次</p>
      ${better
        ? `<p class="mm-win-rec">🏅 新纪录！</p>`
        : prev
          ? `<p class="mm-win-rec">最好成绩 ${prev.flips} 次 · ${fmtTime(prev.secs)}</p>`
          : ''}
      <div class="mm-win-actions">
        <button class="btn btn-secondary" type="button" data-action="mm-new-chars">换一批字</button>
        <button class="btn btn-primary" type="button" data-action="mm-restart">再玩一次</button>
      </div>
    </div>`;
  win.hidden = false;
  if (S.soundOn) sfxWin();
  confetti();
}

// 配对成功的小星星
function spark(el) {
  const rect = el.getBoundingClientRect();
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  const marks = ['⭐', '✨', '🌟', '💛', '🎈'];
  for (let i = 0; i < 4; i++) {
    const s = document.createElement('span');
    s.className = 'mm-spark';
    s.textContent = marks[Math.floor(Math.random() * marks.length)];
    s.style.left = cx + 'px';
    s.style.top = cy + 'px';
    s.style.fontSize = 13 + Math.random() * 13 + 'px';
    const a = -Math.PI / 2 + (Math.random() - 0.5) * 2.2;
    const d = 34 + Math.random() * 48;
    s.style.setProperty('--dx', (Math.cos(a) * d).toFixed(1) + 'px');
    s.style.setProperty('--dy', (Math.sin(a) * d).toFixed(1) + 'px');
    document.body.appendChild(s);
    setTimeout(() => s.remove(), 1000);
  }
}

// 通关彩纸雨
function confetti() {
  const colors = ['#f0862a', '#f5b301', '#2e9e5b', '#e8578f', '#3b8be8', '#8a5cd6', '#14b8a6'];
  for (let i = 0; i < 42; i++) {
    later(() => {
      if (!live()) return;
      const p = document.createElement('span');
      p.className = 'mm-rain';
      p.style.left = Math.random() * 100 + 'vw';
      p.style.width = 6 + Math.random() * 7 + 'px';
      p.style.height = 9 + Math.random() * 9 + 'px';
      p.style.borderRadius = Math.random() > 0.5 ? '50%' : '2px';
      p.style.background = colors[i % colors.length];
      p.style.animationDuration = (1.6 + Math.random() * 1.4).toFixed(2) + 's';
      p.style.animationDelay = (Math.random() * 0.45).toFixed(2) + 's';
      document.body.appendChild(p);
      setTimeout(() => p.remove(), 3800);
    }, i * 45);
  }
}

// ══════════════════════════════════════════
//  设置面板
// ══════════════════════════════════════════

function renderSettings() {
  const gridBox = $id('mmGridChips');
  if (gridBox) {
    gridBox.innerHTML = GRIDS.map(
      (g) => `<button class="mm-chip${g.id === S.grid ? ' is-on' : ''}" type="button"
        data-act="grid" data-val="${g.id}" aria-pressed="${g.id === S.grid}">
        <b>${g.name}</b><span>${g.hint}</span>
      </button>`
    ).join('');
  }

  const libBox = $id('mmLibChips');
  if (libBox && libs) {
    libBox.innerHTML = libs.map((l) => {
      const locked = LOCKED_LIBS.has(l.id) && !isUnlocked();
      const on = l.id === S.lib;
      return `<button class="mm-chip${on ? ' is-on' : ''}${locked ? ' is-locked' : ''}" type="button"
        data-act="lib" data-val="${esc(l.id)}" aria-pressed="${on}"${locked ? ' aria-disabled="true"' : ''}>
        <b>${esc(l.name)}</b><span>${esc(l.count)} 字${locked ? ' · 需解锁' : ''}</span>
      </button>`;
    }).join('');
  }

  const speakChk = $id('mmSpeakChk');
  if (speakChk) speakChk.checked = S.speakOn;
  const soundChk = $id('mmSoundChk');
  if (soundChk) soundChk.checked = S.soundOn;
}

function openOverlay(id) {
  if (!live()) return;
  if (id === 'mmSheet') renderSettings();
  const el = $id(id);
  if (el) el.hidden = false;
}

function closeOverlay(id) {
  const el = $id(id);
  if (el) el.hidden = true;
}

// ══════════════════════════════════════════
//  交互
// ══════════════════════════════════════════

function onClick(e) {
  const cardEl = e.target.closest('.mm-card');
  if (cardEl) {
    tryFlip(Number(cardEl.dataset.idx));
    return;
  }

  // 设置面板里的选择项
  const chip = e.target.closest('[data-act]');
  if (chip) {
    const val = chip.dataset.val;
    if (chip.dataset.act === 'grid' && GRIDS.some((g) => g.id === val)) {
      if (S.grid !== val) {
        S.grid = val;
        saveCfg();
        closeOverlay('mmSheet');
        buildRound(false);
      } else {
        closeOverlay('mmSheet');
      }
    } else if (chip.dataset.act === 'lib') {
      if (LOCKED_LIBS.has(val) && !isUnlocked()) {
        toast('这个字库要先在「汉字小书房」里解锁');
        return;
      }
      if (S.lib !== val) {
        S.lib = val;
        saveCfg();
        closeOverlay('mmSheet');
        buildRound(false);
      } else {
        closeOverlay('mmSheet');
      }
    }
    return;
  }

  const actionEl = e.target.closest('[data-action]');
  if (!actionEl) return;

  switch (actionEl.dataset.action) {
    case 'mm-settings':
      openOverlay('mmSheet');
      break;
    case 'mm-help':
      openOverlay('mmRules');
      break;
    case 'mm-sheet-close':
      closeOverlay('mmSheet');
      break;
    case 'mm-rules-close':
      closeOverlay('mmRules');
      break;
    case 'mm-restart':
      buildRound(true);
      break;
    case 'mm-new-chars':
      buildRound(false);
      break;
    default:
      break;
  }
}

function onChange(e) {
  if (e.target.id === 'mmSpeakChk') {
    S.speakOn = e.target.checked;
    saveCfg();
    if (!S.speakOn) stopSpeech();
  } else if (e.target.id === 'mmSoundChk') {
    S.soundOn = e.target.checked;
    saveCfg();
  }
}

function onKeyDown(e) {
  if (e.key !== 'Escape') return;
  closeOverlay('mmSheet');
  closeOverlay('mmRules');
}

function onResize() {
  // 已经切到别的页面了：顺手把监听和计时器收干净
  if (!live()) {
    dispose();
    return;
  }
  requestAnimationFrame(fitBoard);
}

function dispose() {
  timers.forEach(clearTimeout);
  timers.clear();
  stopTimer();
  stopSpeech();
  if (boardRO) {
    try { boardRO.disconnect(); } catch { /* ignore */ }
    boardRO = null;
  }
  if (root) {
    root.removeEventListener('click', onClick);
    root.removeEventListener('change', onChange);
  }
  document.removeEventListener('keydown', onKeyDown);
  window.removeEventListener('resize', onResize);
  cards = [];
  openIdx = [];
  roundChars = [];
  root = null;
}

// ══════════════════════════════════════════
//  入口
// ══════════════════════════════════════════

export async function renderMemory(libId, gridId) {
  dispose();
  loadCfg();
  if (libId) S.lib = libId;
  if (gridId && GRIDS.some((g) => g.id === gridId)) S.grid = gridId;

  root = document.createElement('div');
  root.className = 'page mm-page';
  root.innerHTML = `
<header class="header mm-header">
  <div class="header-inner mm-header-inner">
    <div class="header-left">
      <a href="/hanzi" class="back-btn" data-link aria-label="返回汉字小书房">${ICONS.back}</a>
      <span class="header-title">翻卡记忆</span>
    </div>
    <div class="header-right">
      <button class="mm-hbtn" type="button" data-action="mm-help" aria-label="怎么玩">${IC.help}<i>怎么玩</i></button>
      <button class="mm-hbtn" type="button" data-action="mm-settings" aria-label="设置">${IC.gear}<i>设置</i></button>
    </div>
  </div>
</header>

<main class="mm-main">
  <div class="mm-hud">
    <div class="mm-stat"><span>配对</span><b id="mmPairs">0/0</b></div>
    <div class="mm-stat"><span>翻牌</span><b id="mmFlips">0</b></div>
    <div class="mm-stat"><span>用时</span><b id="mmTime">0:00</b></div>
  </div>
  <div class="mm-progress"><i id="mmBar"></i></div>

  <div class="mm-stage" id="mmStage">
    <p class="mm-loading" id="mmLoading">正在洗牌…</p>
    <div class="mm-board" id="mmBoard"></div>
    <p class="mm-tip" id="mmTip">翻开一张，再翻一张；一样的字就配成一对</p>
  </div>

  <div class="mm-actions">
    <button class="btn btn-secondary" type="button" data-action="mm-new-chars">换一批字</button>
    <button class="btn btn-primary" type="button" data-action="mm-restart">重开一局</button>
  </div>
</main>

<div class="mm-overlay mm-win" id="mmWin" hidden></div>

<div class="mm-overlay mm-sheet" id="mmSheet" hidden>
  <div class="mm-sheet-panel" role="dialog" aria-modal="true" aria-label="设置">
    <div class="mm-sheet-head">
      <h2>设置</h2>
      <button class="mm-sheet-done" type="button" data-action="mm-sheet-close">完成</button>
    </div>
    <div class="mm-sheet-body">
      <h3 class="mm-sheet-label">棋盘大小</h3>
      <div class="mm-chips" id="mmGridChips"></div>
      <h3 class="mm-sheet-label">用哪个字库</h3>
      <div class="mm-chips" id="mmLibChips"></div>
      <h3 class="mm-sheet-label">声音</h3>
      <label class="mm-switch">
        <input type="checkbox" id="mmSpeakChk">
        <span class="mm-switch-body"><b>翻牌时读出来</b><i>一翻开就读这个字，配对成功再读一遍词语</i></span>
      </label>
      <label class="mm-switch">
        <input type="checkbox" id="mmSoundChk">
        <span class="mm-switch-body"><b>音效</b><i>翻牌、配对、通关的提示音</i></span>
      </label>
      <p class="mm-sheet-note">换棋盘大小或字库会重新发牌。</p>
    </div>
  </div>
</div>

<div class="mm-overlay mm-sheet" id="mmRules" hidden>
  <div class="mm-sheet-panel" role="dialog" aria-modal="true" aria-label="怎么玩">
    <div class="mm-sheet-head">
      <h2>怎么玩</h2>
      <button class="mm-sheet-done" type="button" data-action="mm-rules-close">知道啦</button>
    </div>
    <div class="mm-sheet-body">
      <ol class="mm-rules">
        <li>每个字都有 <b>两张</b> 卡片，位置是随机打散的。</li>
        <li>点一张翻开，会读出这个字；再点第二张。</li>
        <li>两张是同一个字 → 配对成功，留在桌上。</li>
        <li>两张不一样 → 看清楚记牢，它们会自己盖回去。</li>
        <li>盖回去的卡片右上角会留一个小圆点，说明这张已经看过了。</li>
        <li>配对好的字再点一下，会再读一遍这个字和它的词。</li>
        <li>全部配对成功就通关，翻牌越少越厉害。</li>
      </ol>
      <p class="mm-sheet-note">小提示：翻牌时会读字，跟着念一遍记得更牢。</p>
    </div>
  </div>
</div>
`;

  const app = document.getElementById('app');
  if (!app) return;
  app.replaceChildren(root);

  root.addEventListener('click', onClick);
  root.addEventListener('change', onChange);
  document.addEventListener('keydown', onKeyDown);
  window.addEventListener('resize', onResize);

  const stage = root.querySelector('#mmStage');
  if (stage && 'ResizeObserver' in window) {
    boardRO = new ResizeObserver(() => fitBoard());
    boardRO.observe(stage);
  }
  // 第一次触摸时把音频上下文唤醒（iOS 要求用户手势）
  const unlockAudio = () => ensureCtx();
  root.addEventListener('pointerdown', unlockAudio, { once: true });
  root.addEventListener('touchstart', unlockAudio, { once: true });

  // 点遮罩空白处关闭面板
  ['mmSheet', 'mmRules'].forEach((id) => {
    const el = root.querySelector('#' + id);
    if (el) {
      el.addEventListener('click', (ev) => {
        if (ev.target === el) el.hidden = true;
      });
    }
  });

  try {
    await loadData();
    if (!live()) return;
    if (LOCKED_LIBS.has(S.lib) && !isUnlocked()) S.lib = 'qimeng';
    renderSettings();
    buildRound(false);
  } catch (err) {
    console.error('翻卡记忆数据加载失败:', err);
    const loading = root.querySelector('#mmLoading');
    if (loading) {
      loading.hidden = false;
      loading.textContent = '字库没加载出来，刷新一下再试';
    }
  }
}
