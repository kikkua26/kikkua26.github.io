// kikkua · 趣味数独 — 用卡通图案代替数字的 4×4 数独
//
// 设计目标：5-6 岁孩子不认识数字也能玩，靠图案学「不重复」这套逻辑。
//   1 棋盘 4×4，2×2 小宫，粗线分隔；一行 / 一列 / 一宫各出现一次即胜
//   2 先选图案再点格子（像涂色），不用数字、不读数
//   3 填错当场说出原因：「这一行已经有 🐱 了」，把规则讲出来而不是只报错
//   4 「提示」只推唯一候选格，并说明是从哪一行、哪一列推出来的
//   5 每过一关空格 +1（6 → 10），图案主题换一组，难度自然递进
//
// 视觉复用站点设计系统，私有类统一 sd- 前缀。

import { ICONS } from '../icons.js';

const SIZE = 4;              // 4×4
const BOX = 2;               // 2×2 小宫
const MIN_HOLES = 6;
const MAX_HOLES = 10;

const THEMES = [
    { name: '小动物', items: ['🐱', '🐶', '🐰', '🐼'] },
    { name: '水果', items: ['🍎', '🍊', '🍇', '🍓'] },
    { name: '小车', items: ['🚗', '🚕', '🚌', '🚓'] },
    { name: '海洋', items: ['🐟', '🐙', '🐳', '🦀'] },
    { name: '恐龙', items: ['🦕', '🦖', '🐊', '🐢'] },
];

const IC = {
    soundOn: `<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 5 6 9H2v6h4l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M19 5a9 9 0 0 1 0 14"/></svg>`,
    soundOff: `<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 5 6 9H2v6h4l5 4z"/><path d="m16 9 5 6M21 9l-5 6"/></svg>`,
    help: `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 1 1 3.6 2.2c-.7.4-1.1 1-1.1 1.8"/><path d="M12 17h.01"/></svg>`,
    bulb: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 18h6"/><path d="M10 22h4"/><path d="M12 2a7 7 0 0 0-4 12.7V18h8v-3.3A7 7 0 0 0 12 2z"/></svg>`,
    eraser: `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m7 20-4-4 10-10 6 6-8 8z"/><path d="M11 20h9"/></svg>`,
};

// 4×4 的一个合法满盘，用来做随机变换的底
const BASE = [
    [1, 2, 3, 4],
    [3, 4, 1, 2],
    [2, 1, 4, 3],
    [4, 3, 2, 1],
];

// ══════════════════════════════════════════
//  状态
// ══════════════════════════════════════════

const S = {
    theme: 0,
    round: 0,
    holes: MIN_HOLES,
    solution: null,   // 完整解（1-4）
    puzzle: null,     // 当前盘面（0 = 空）
    given: null,      // 是否题目给定
    selected: 1,      // 当前选中的图案值 1-4，0 = 橡皮
    hinted: null,     // { r, c }
    done: false,
    sound: true,
};

let root = null;
let audioCtx = null;

// ══════════════════════════════════════════
//  工具
// ══════════════════════════════════════════

const rand = (min, max) => min + Math.floor(Math.random() * (max - min + 1));

function shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
}

function $(sel) {
    return root && root.querySelector(sel);
}

function theme() {
    return THEMES[S.theme % THEMES.length];
}

function emojiOf(v) {
    return v ? theme().items[v - 1] : '';
}

// ══════════════════════════════════════════
//  音效
// ══════════════════════════════════════════

function ctx() {
    if (!audioCtx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return null;
        try { audioCtx = new AC(); } catch { return null; }
    }
    if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
    return audioCtx;
}

function tone(freq, delay, dur, gain = 0.1, type = 'sine') {
    const ac = ctx();
    if (!ac) return;
    const t0 = ac.currentTime + delay;
    const osc = ac.createOscillator();
    const g = ac.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain, t0 + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g).connect(ac.destination);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
}

const sfx = {
    pick() { if (S.sound) tone(720, 0, 0.06, 0.05, 'triangle'); },
    place() { if (S.sound) { tone(560, 0, 0.08, 0.07); tone(760, 0.04, 0.1, 0.05); } },
    wrong() { if (S.sound) { tone(300, 0, 0.14, 0.07, 'triangle'); tone(238, 0.11, 0.18, 0.06, 'triangle'); } },
    hint() { if (S.sound) { tone(880, 0, 0.09, 0.06); tone(1174, 0.07, 0.12, 0.05); } },
    win() { if (S.sound) [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, i) => tone(f, i * 0.1, 0.28, 0.08)); },
};

// ══════════════════════════════════════════
//  语音
// ══════════════════════════════════════════

let speechVoice = null;

function pickVoice() {
    if (speechVoice) return speechVoice;
    if (!('speechSynthesis' in window)) return null;
    const zh = window.speechSynthesis.getVoices().filter((v) => /^zh/i.test(v.lang || ''));
    if (!zh.length) return null;
    speechVoice = zh[0];
    return speechVoice;
}

function say(text) {
    if (!S.sound) return;
    if (!('speechSynthesis' in window)) return;
    const v = pickVoice();
    if (!v) return;
    try {
        const u = new SpeechSynthesisUtterance(String(text));
        u.lang = v.lang || 'zh-CN';
        u.voice = v;
        u.rate = 0.9;
        u.pitch = 1.06;
        window.speechSynthesis.cancel();
        window.speechSynthesis.speak(u);
    } catch { /* 静默降级 */ }
}

// ══════════════════════════════════════════
//  数独生成
// ══════════════════════════════════════════

function makeSolved() {
    let g = BASE.map((r) => r.slice());

    // 图案置换
    const perm = shuffle([1, 2, 3, 4]);
    g = g.map((r) => r.map((v) => perm[v - 1]));

    const swapRows = (a, b) => { const t = g[a]; g[a] = g[b]; g[b] = t; };
    const swapCols = (a, b) => g.forEach((r) => { const t = r[a]; r[a] = r[b]; r[b] = t; });

    // 宫内换行 / 换列（不破坏合法性）
    if (Math.random() < 0.5) swapRows(0, 1);
    if (Math.random() < 0.5) swapRows(2, 3);
    if (Math.random() < 0.5) swapCols(0, 1);
    if (Math.random() < 0.5) swapCols(2, 3);

    // 转置
    if (Math.random() < 0.5) {
        g = g[0].map((_, c) => g.map((row) => row[c]));
    }
    return g;
}

// 计数求解（只关心是否唯一，找到第 2 个解就停）
function countSolutions(grid, limit = 2) {
    const g = grid.map((r) => r.slice());
    let found = 0;

    function solve() {
        if (found >= limit) return;
        let br = -1;
        let bc = -1;
        for (let r = 0; r < SIZE && br < 0; r++) {
            for (let c = 0; c < SIZE; c++) {
                if (!g[r][c]) { br = r; bc = c; break; }
            }
        }
        if (br < 0) { found += 1; return; }

        for (let v = 1; v <= SIZE; v++) {
            if (!canPlace(g, br, bc, v)) continue;
            g[br][bc] = v;
            solve();
            g[br][bc] = 0;
            if (found >= limit) return;
        }
    }

    solve();
    return found;
}

function canPlace(g, r, c, v) {
    for (let i = 0; i < SIZE; i++) {
        if (g[r][i] === v) return false;
        if (g[i][c] === v) return false;
    }
    const br = Math.floor(r / BOX) * BOX;
    const bc = Math.floor(c / BOX) * BOX;
    for (let i = 0; i < BOX; i++) {
        for (let j = 0; j < BOX; j++) {
            if (g[br + i][bc + j] === v) return false;
        }
    }
    return true;
}

function carve(solution, holes) {
    const puzzle = solution.map((r) => r.slice());
    const cells = [];
    for (let r = 0; r < SIZE; r++) for (let c = 0; c < SIZE; c++) cells.push([r, c]);

    let removed = 0;
    for (const [r, c] of shuffle(cells)) {
        if (removed >= holes) break;
        const backup = puzzle[r][c];
        puzzle[r][c] = 0;
        if (countSolutions(puzzle) === 1) removed += 1;
        else puzzle[r][c] = backup;
    }
    return puzzle;
}

// ══════════════════════════════════════════
//  推理辅助
// ══════════════════════════════════════════

function candidates(g, r, c) {
    const out = [];
    for (let v = 1; v <= SIZE; v++) {
        if (canPlace(g, r, c, v)) out.push(v);
    }
    return out;
}

// 这个格子与哪些格子重复（填错时用来解释）
function conflictWith(g, r, c) {
    const v = g[r][c];
    if (!v) return null;
    for (let i = 0; i < SIZE; i++) {
        if (i !== c && g[r][i] === v) return { kind: 'row', r, c: i };
    }
    for (let i = 0; i < SIZE; i++) {
        if (i !== r && g[i][c] === v) return { kind: 'col', r: i, c };
    }
    const br = Math.floor(r / BOX) * BOX;
    const bc = Math.floor(c / BOX) * BOX;
    for (let i = 0; i < BOX; i++) {
        for (let j = 0; j < BOX; j++) {
            const rr = br + i;
            const cc = bc + j;
            if ((rr !== r || cc !== c) && g[rr][cc] === v) return { kind: 'box', r: rr, c: cc };
        }
    }
    return null;
}

// 找一个「只有一个可能」的格子，并说明是从哪儿推出来的
function findHint() {
    for (let r = 0; r < SIZE; r++) {
        for (let c = 0; c < SIZE; c++) {
            if (S.puzzle[r][c]) continue;
            const cands = candidates(S.puzzle, r, c);
            if (cands.length === 1) {
                return { r, c, v: cands[0], reason: hintReason(r, c) };
            }
        }
    }
    return null;
}

function hintReason(r, c) {
    // 先看行里缺不缺一个：缺的正好是唯一候选
    const rowHave = new Set(S.puzzle[r]);
    const rowMissing = [1, 2, 3, 4].filter((v) => !rowHave.has(v));
    if (rowMissing.length === 1) return `第 ${r + 1} 行只差 ${emojiOf(rowMissing[0])}`;

    const colHave = new Set(S.puzzle.map((row) => row[c]));
    const colMissing = [1, 2, 3, 4].filter((v) => !colHave.has(v));
    if (colMissing.length === 1) return `这一列只差 ${emojiOf(colMissing[0])}`;

    return '这一格只剩一种可能了';
}

// ══════════════════════════════════════════
//  渲染
// ══════════════════════════════════════════

function boardHTML() {
    let cells = '';
    for (let r = 0; r < SIZE; r++) {
        for (let c = 0; c < SIZE; c++) {
            const v = S.puzzle[r][c];
            const given = S.given[r][c];
            const conflict = v && !given ? conflictWith(S.puzzle, r, c) : null;
            const hinted = S.hinted && S.hinted.r === r && S.hinted.c === c;
            const cls = [
                'sd-cell',
                given ? 'is-given' : '',
                v && !given ? 'is-user' : '',
                conflict ? 'is-conflict' : '',
                hinted ? 'is-hint' : '',
            ].filter(Boolean).join(' ');
            cells += `<button class="${cls}" type="button" data-r="${r}" data-c="${c}"
                aria-label="${given ? '题目' : '空格'} 第 ${r + 1} 行第 ${c + 1} 列${v ? ' ' + emojiOf(v) : ''}">
                <span class="sd-emoji" aria-hidden="true">${v ? emojiOf(v) : ''}</span>
            </button>`;
        }
    }
    return `<div class="sd-board"><div class="sd-grid">${cells}</div></div>`;
}

function paletteHTML() {
    const items = theme().items.map((e, i) => `
        <button class="sd-pick${S.selected === i + 1 ? ' is-on' : ''}" type="button" data-pick="${i + 1}" aria-pressed="${S.selected === i + 1}">
            <span aria-hidden="true">${e}</span>
        </button>`).join('');
    return `<div class="sd-palette">
        ${items}
        <button class="sd-pick sd-pick--eraser${S.selected === 0 ? ' is-on' : ''}" type="button" data-pick="0" aria-pressed="${S.selected === 0}" aria-label="橡皮">${IC.eraser}</button>
    </div>`;
}

function statusText() {
    let left = 0;
    for (let r = 0; r < SIZE; r++) for (let c = 0; c < SIZE; c++) if (!S.puzzle[r][c]) left += 1;
    if (S.done) return '全部填对啦';
    return left ? `还剩 ${left} 格` : '检查一下有没有重复';
}

function renderBoard() {
    const host = $('#sdBoard');
    if (!host) return;
    host.innerHTML = boardHTML();
    const status = $('#sdStatus');
    if (status) status.textContent = statusText();
    const progress = $('#sdProgress');
    if (progress) progress.textContent = `第 ${S.round} 局`;
}

function renderAll() {
    const host = $('#sdBoard');
    if (!host) return;
    host.innerHTML = boardHTML();
    const pal = $('#sdPalette');
    if (pal) pal.innerHTML = paletteHTML();
    const status = $('#sdStatus');
    if (status) status.textContent = statusText();
    const progress = $('#sdProgress');
    if (progress) progress.textContent = `第 ${S.round} 局`;
}

// ══════════════════════════════════════════
//  玩法
// ══════════════════════════════════════════

function newRound({ keepRound = false } = {}) {
    if (!keepRound) S.round += 1;
    S.theme = (S.round - 1) % THEMES.length;
    S.holes = Math.min(MAX_HOLES, MIN_HOLES + Math.max(0, S.round - 1));
    S.solution = makeSolved();
    S.puzzle = carve(S.solution, S.holes);
    S.given = S.puzzle.map((row) => row.map((v) => v !== 0));
    S.selected = 1;
    S.hinted = null;
    S.done = false;

    const tip = $('#sdTip');
    if (tip) tip.textContent = `每行、每列、每个小方块里，${theme().items.join(' ')} 各出现一次`;
    renderAll();
    setHint('先点下面的图案，再点格子放进去');
}

function setHint(text) {
    const el = $('#sdHint');
    if (el) el.textContent = text || '';
}

function place(r, c) {
    if (S.done) return;
    if (S.given[r][c]) {
        setHint('这一格是题目给的，不能改哦');
        sfx.pick();
        return;
    }
    const v = S.selected;
    if (S.puzzle[r][c] === v && v !== 0) {
        // 再点同图案 = 擦掉
        S.puzzle[r][c] = 0;
        sfx.pick();
        renderBoard();
        setHint('擦掉了');
        return;
    }
    S.puzzle[r][c] = v;
    S.hinted = null;
    sfx.place();
    renderBoard();

    if (!v) {
        setHint('擦掉了');
        return;
    }

    const conflict = conflictWith(S.puzzle, r, c);
    if (conflict) {
        sfx.wrong();
        const word = conflict.kind === 'row' ? '这一行' : conflict.kind === 'col' ? '这一列' : '这个小方块里';
        const msg = `${word}已经有 ${emojiOf(v)} 了`;
        setHint(msg);
        say(msg);
        return;
    }

    const left = countLeft();
    if (left === 0) {
        finish();
        return;
    }
    setHint(`放好了，还剩 ${left} 格`);
}

function countLeft() {
    let n = 0;
    for (let r = 0; r < SIZE; r++) for (let c = 0; c < SIZE; c++) if (!S.puzzle[r][c]) n += 1;
    return n;
}

function finish() {
    S.done = true;
    sfx.win();
    say('全部填对啦，你真棒');
    const done = $('#sdDone');
    if (done) {
        done.hidden = false;
        done.innerHTML = `
<div class="sd-done-card">
    <div class="sd-done-emoji" aria-hidden="true">🎉</div>
    <h2 class="sd-done-title">全部填对啦</h2>
    <p class="sd-done-sub">第 ${S.round} 局 · ${theme().name} · ${S.holes} 个空格</p>
    <div class="sd-done-actions">
        <button class="sd-btn sd-btn--primary" type="button" data-action="again">再来一局</button>
        <button class="sd-btn" type="button" data-action="help">看怎么玩</button>
    </div>
</div>
<div class="sd-confetti" aria-hidden="true">
    ${Array.from({ length: 22 }, () => {
        const e = theme().items[rand(0, 3)];
        return `<span style="left:${rand(2, 96)}%;animation-delay:${(Math.random() * 1.2).toFixed(2)}s;animation-duration:${(1.8 + Math.random() * 1.4).toFixed(2)}s">${e}</span>`;
    }).join('')}
</div>`;
        done.hidden = false;
    }
}

function showHint() {
    if (S.done) return;
    const h = findHint();
    if (!h) {
        setHint('先看看哪一行、哪一列只剩一个空');
        return;
    }
    S.hinted = { r: h.r, c: h.c };
    sfx.hint();
    renderBoard();
    const msg = `${h.reason}，放 ${emojiOf(h.v)} 试试`;
    setHint(msg);
    say(h.reason);
}

function clearUserFills() {
    for (let r = 0; r < SIZE; r++) {
        for (let c = 0; c < SIZE; c++) {
            if (!S.given[r][c]) S.puzzle[r][c] = 0;
        }
    }
    S.done = false;
    S.hinted = null;
    const done = $('#sdDone');
    if (done) done.hidden = true;
    renderAll();
    setHint('清空啦，重新试试');
}

// 规则说明
function showRules() {
    const modal = $('#sdRules');
    if (!modal) return;
    modal.hidden = false;
    modal.innerHTML = `
<div class="sd-modal-card">
    <h2 class="sd-modal-title">怎么玩</h2>
    <p class="sd-modal-text">用 4 个图案把格子填满。三个规则，一个都不能破：</p>
    <ul class="sd-modal-list">
        <li><b>每一行</b>：4 个图案各出现一次</li>
        <li><b>每一列</b>：4 个图案各出现一次</li>
        <li><b>每个小方块</b>（粗线围起来的 2×2）：4 个图案各出现一次</li>
    </ul>
    <p class="sd-modal-text">先看看哪一行已经有 3 个图案，剩下的那一个就是答案。</p>
    <button class="sd-btn sd-btn--primary" type="button" data-action="close-rules">知道啦</button>
</div>`;
}

// ══════════════════════════════════════════
//  事件
// ══════════════════════════════════════════

function onClick(e) {
    const pick = e.target.closest('[data-pick]');
    if (pick) {
        S.selected = Number(pick.dataset.pick);
        sfx.pick();
        const pal = $('#sdPalette');
        if (pal) pal.innerHTML = paletteHTML();
        setHint(S.selected ? `选好了 ${emojiOf(S.selected)}，点格子放进去` : '橡皮：点格子擦掉');
        return;
    }

    const cell = e.target.closest('.sd-cell');
    if (cell) {
        place(Number(cell.dataset.r), Number(cell.dataset.c));
        return;
    }

    const act = e.target.closest('[data-action]');
    if (!act) return;

    switch (act.dataset.action) {
        case 'hint':
            showHint();
            break;
        case 'reset':
            clearUserFills();
            break;
        case 'again':
            {
                const done = $('#sdDone');
                if (done) done.hidden = true;
                newRound();
            }
            break;
        case 'help':
            showRules();
            break;
        case 'close-rules':
            {
                const modal = $('#sdRules');
                if (modal) modal.hidden = true;
            }
            break;
        case 'sound':
            S.sound = !S.sound;
            {
                const btn = root.querySelector('[data-action="sound"]');
                if (btn) {
                    btn.classList.toggle('is-off', !S.sound);
                    btn.setAttribute('aria-pressed', String(S.sound));
                    btn.innerHTML = (S.sound ? IC.soundOn : IC.soundOff) + '<i>音效</i>';
                }
                if (S.sound) sfx.pick();
            }
            break;
        default:
            break;
    }
}

// ══════════════════════════════════════════
//  入口
// ══════════════════════════════════════════

export function renderSudoku() {
    const app = document.getElementById('app');
    if (!app) return;

    S.round = 0;
    S.sound = true;

    root = document.createElement('div');
    root.className = 'page sd-page';
    root.innerHTML = `
<header class="header sd-header">
    <div class="header-inner sd-header-inner">
        <div class="header-left">
            <a href="/kids" class="back-btn" data-link aria-label="返回儿童导航">${ICONS.back}</a>
            <span class="header-title">趣味数独</span>
        </div>
        <div class="header-right">
            <button class="sd-hbtn" type="button" data-action="help" aria-label="怎么玩">${IC.help}<i>怎么玩</i></button>
            <button class="sd-hbtn" type="button" data-action="sound" aria-pressed="true" aria-label="音效开关">${IC.soundOn}<i>音效</i></button>
        </div>
    </div>
</header>

<main class="sd-main">
    <div class="sd-bar">
        <span class="sd-progress" id="sdProgress">第 1 局</span>
        <button class="sd-reset" type="button" data-action="reset">重来</button>
    </div>

    <p class="sd-tip" id="sdTip"></p>

    <div class="sd-board-host" id="sdBoard"></div>

    <div class="sd-palette-host" id="sdPalette"></div>

    <div class="sd-actions">
        <button class="sd-btn sd-btn--hint" type="button" data-action="hint">${IC.bulb}<span>提示一下</span></button>
        <span class="sd-status" id="sdStatus"></span>
    </div>

    <p class="sd-hint" id="sdHint" aria-live="polite"></p>

    <div class="sd-done" id="sdDone" hidden></div>
    <div class="sd-modal" id="sdRules" hidden></div>
</main>`;

    app.replaceChildren(root);
    root.addEventListener('click', onClick);
    newRound({ keepRound: false });
    showRules();
}
