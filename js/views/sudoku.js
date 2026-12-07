// kikkua · 趣味数独 — 用卡通图案代替数字的 4×4 数独
//
// 玩法：4×4 棋盘、2×2 小宫，一行 / 一列 / 一宫各出现一次即胜。
// 交互：把底部的图案**拖**到格子里（也支持点图案选中后点格子），放下即校验。
//   1 拖拽：按下拖动出现跟随手指的图案，经过的格子会亮起，松手即放入
//   2 难度：轻松 / 进阶 / 挑战 三档，分别留 6 / 8 / 10 个空格
//   3 三个功能分开：提示（只推唯一候选并说理由）、重来（只清自己填的）、换一题（同难度新题）
//   4 填错当场说原因：「这一行已经有 🐱 了」，把规则讲出来
//
// 视觉复用站点设计系统，私有类统一 sd- 前缀。

import { ICONS } from '../icons.js';

const SIZE = 4;
const BOX = 2;

const LEVELS = [
    { id: 'easy', name: '轻松', holes: 6 },
    { id: 'mid', name: '进阶', holes: 8 },
    { id: 'hard', name: '挑战', holes: 10 },
];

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
    bulb: `<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 18h6"/><path d="M10 22h4"/><path d="M12 2a7 7 0 0 0-4 12.7V18h8v-3.3A7 7 0 0 0 12 2z"/></svg>`,
    undo: `<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 4v5h5"/></svg>`,
    swap: `<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 8h13l-3-3"/><path d="M20 16H7l3 3"/></svg>`,
    eraser: `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m7 20-4-4 10-10 6 6-8 8z"/><path d="M11 20h9"/></svg>`,
};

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
    levelId: 'easy',
    round: 0,
    solution: null,
    puzzle: null,
    given: null,
    brush: 1,          // 当前手里的图案（点击模式用）
    hinted: null,
    done: false,
    sound: true,
    drag: null,        // { value, startX, startY, moved, ghost, hover }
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

function level() {
    return LEVELS.find((l) => l.id === S.levelId) || LEVELS[0];
}

function theme() {
    return THEMES[(S.round - 1 + THEMES.length) % THEMES.length];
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
    pick() { if (S.sound) tone(760, 0, 0.05, 0.045, 'triangle'); },
    place() { if (S.sound) { tone(560, 0, 0.07, 0.07); tone(780, 0.04, 0.09, 0.05); } },
    drop() { if (S.sound) tone(420, 0, 0.09, 0.06, 'triangle'); },
    wrong() { if (S.sound) { tone(300, 0, 0.14, 0.07, 'triangle'); tone(238, 0.11, 0.18, 0.06, 'triangle'); } },
    hint() { if (S.sound) { tone(880, 0, 0.08, 0.06); tone(1174, 0.06, 0.12, 0.05); } },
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
//  出题（保证唯一解）
// ══════════════════════════════════════════

function makeSolved() {
    let g = BASE.map((r) => r.slice());
    const perm = shuffle([1, 2, 3, 4]);
    g = g.map((r) => r.map((v) => perm[v - 1]));

    const swapRows = (a, b) => { const t = g[a]; g[a] = g[b]; g[b] = t; };
    const swapCols = (a, b) => g.forEach((r) => { const t = r[a]; r[a] = r[b]; r[b] = t; });

    if (Math.random() < 0.5) swapRows(0, 1);
    if (Math.random() < 0.5) swapRows(2, 3);
    if (Math.random() < 0.5) swapCols(0, 1);
    if (Math.random() < 0.5) swapCols(2, 3);
    if (Math.random() < 0.5) g = g[0].map((_, c) => g.map((row) => row[c]));
    return g;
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
//  推理
// ══════════════════════════════════════════

function candidates(g, r, c) {
    const out = [];
    for (let v = 1; v <= SIZE; v++) if (canPlace(g, r, c, v)) out.push(v);
    return out;
}

function conflictWith(g, r, c) {
    const v = g[r][c];
    if (!v) return null;
    for (let i = 0; i < SIZE; i++) if (i !== c && g[r][i] === v) return { kind: 'row' };
    for (let i = 0; i < SIZE; i++) if (i !== r && g[i][c] === v) return { kind: 'col' };
    const br = Math.floor(r / BOX) * BOX;
    const bc = Math.floor(c / BOX) * BOX;
    for (let i = 0; i < BOX; i++) {
        for (let j = 0; j < BOX; j++) {
            const rr = br + i;
            const cc = bc + j;
            if ((rr !== r || cc !== c) && g[rr][cc] === v) return { kind: 'box' };
        }
    }
    return null;
}

function findHint() {
    for (let r = 0; r < SIZE; r++) {
        for (let c = 0; c < SIZE; c++) {
            if (S.puzzle[r][c]) continue;
            const cands = candidates(S.puzzle, r, c);
            if (cands.length === 1) return { r, c, v: cands[0], reason: hintReason(r, c) };
        }
    }
    return null;
}

function hintReason(r, c) {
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

function cellHTML(r, c) {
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

    return `<button class="${cls}" type="button" data-r="${r}" data-c="${c}"
        aria-label="第 ${r + 1} 行第 ${c + 1} 列${v ? ' ' + emojiOf(v) : ' 空'}">
        <span class="sd-emoji" aria-hidden="true">${v ? emojiOf(v) : ''}</span>
    </button>`;
}

function boardHTML() {
    let cells = '';
    for (let r = 0; r < SIZE; r++) for (let c = 0; c < SIZE; c++) cells += cellHTML(r, c);
    return `<div class="sd-board"><div class="sd-grid">${cells}</div></div>`;
}

function trayHTML() {
    const items = theme().items.map((e, i) => `
        <button class="sd-pick${S.brush === i + 1 ? ' is-on' : ''}" type="button" data-pick="${i + 1}"
            aria-pressed="${S.brush === i + 1}" aria-label="拖到格子里">
            <span class="sd-pick-emoji" aria-hidden="true">${e}</span>
        </button>`).join('');
    return `<div class="sd-tray">
        ${items}
        <button class="sd-pick sd-pick--eraser${S.brush === 0 ? ' is-on' : ''}" type="button" data-pick="0"
            aria-pressed="${S.brush === 0}" aria-label="橡皮">${IC.eraser}</button>
    </div>`;
}

function levelsHTML() {
    return `<div class="sd-levels">${LEVELS.map((l) => `
        <button class="sd-level${S.levelId === l.id ? ' is-on' : ''}" type="button" data-level="${l.id}"
            aria-pressed="${S.levelId === l.id}">${l.name}</button>`).join('')}</div>`;
}

function leftCount() {
    let n = 0;
    for (let r = 0; r < SIZE; r++) for (let c = 0; c < SIZE; c++) if (!S.puzzle[r][c]) n += 1;
    return n;
}

function renderAll() {
    const board = $('#sdBoard');
    if (board) board.innerHTML = boardHTML();
    const tray = $('#sdTray');
    if (tray) tray.innerHTML = trayHTML();
    const lv = $('#sdLevels');
    if (lv) lv.innerHTML = levelsHTML();
    const left = $('#sdLeft');
    if (left) left.textContent = S.done ? '完成啦' : `还剩 ${leftCount()} 格`;
}

function renderBoardOnly() {
    const board = $('#sdBoard');
    if (board) board.innerHTML = boardHTML();
    const left = $('#sdLeft');
    if (left) left.textContent = S.done ? '完成啦' : `还剩 ${leftCount()} 格`;
}

function setHint(text) {
    const el = $('#sdHint');
    if (el) el.textContent = text || '';
}

// ══════════════════════════════════════════
//  玩法
// ══════════════════════════════════════════

function newRound({ advance = true } = {}) {
    if (advance) S.round += 1;
    const holes = level().holes;
    S.solution = makeSolved();
    S.puzzle = carve(S.solution, holes);
    S.given = S.puzzle.map((row) => row.map((v) => v !== 0));
    S.hinted = null;
    S.done = false;
    S.brush = 1;

    const tip = $('#sdTip');
    if (tip) tip.textContent = `每行、每列、每个小方块里，${theme().items.join(' ')} 各出现一次`;

    renderAll();
    setHint('把下面的图案拖到格子里');
}

function place(r, c, value) {
    if (S.done) return;
    if (S.given[r][c]) {
        setHint('这一格是题目给的，不能改');
        sfx.drop();
        return;
    }

    const v = value === undefined ? S.brush : value;
    if (v === 0) {
        if (!S.puzzle[r][c]) return;
        S.puzzle[r][c] = 0;
        sfx.drop();
        renderBoardOnly();
        setHint('擦掉了');
        return;
    }

    S.puzzle[r][c] = v;
    S.hinted = null;
    sfx.place();
    renderBoardOnly();

    const conflict = conflictWith(S.puzzle, r, c);
    if (conflict) {
        sfx.wrong();
        const word = conflict.kind === 'row' ? '这一行' : conflict.kind === 'col' ? '这一列' : '这个小方块里';
        const msg = `${word}已经有 ${emojiOf(v)} 了`;
        setHint(msg);
        say(msg);
        return;
    }

    const left = leftCount();
    if (left === 0) { finish(); return; }
    setHint(`放好了，还剩 ${left} 格`);
}

function finish() {
    S.done = true;
    sfx.win();
    say('全部填对啦，你真棒');
    renderBoardOnly();

    const done = $('#sdDone');
    if (!done) return;
    done.hidden = false;
    done.innerHTML = `
<div class="sd-done-card">
    <div class="sd-done-emoji" aria-hidden="true">🎉</div>
    <h2 class="sd-done-title">全部填对啦</h2>
    <p class="sd-done-sub">${level().name} · ${theme().name} · ${level().holes} 个空格</p>
    <div class="sd-done-actions">
        <button class="sd-btn sd-btn--primary" type="button" data-action="next">下一题</button>
        <button class="sd-btn" type="button" data-action="harder">换个难度</button>
    </div>
</div>
<div class="sd-confetti" aria-hidden="true">
    ${Array.from({ length: 22 }, () => {
        const e = theme().items[rand(0, 3)];
        return `<span style="left:${rand(2, 96)}%;animation-delay:${(Math.random() * 1.2).toFixed(2)}s;animation-duration:${(1.8 + Math.random() * 1.4).toFixed(2)}s">${e}</span>`;
    }).join('')}
</div>`;
}

function showHint() {
    if (S.done) return;
    const h = findHint();
    if (!h) {
        setHint('先找找哪一行只剩一个空');
        sfx.drop();
        return;
    }
    S.hinted = { r: h.r, c: h.c };
    sfx.hint();
    renderBoardOnly();
    const msg = `${h.reason}，拖 ${emojiOf(h.v)} 过去`;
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
    setHint('清空啦，重新来');
}

function setLevel(id) {
    if (S.levelId === id) return;
    S.levelId = id;
    S.hinted = null;
    const done = $('#sdDone');
    if (done) done.hidden = true;
    newRound({ advance: false });
    setHint(`${level().name}：${level().holes} 个空格`);
}

function showRules() {
    const modal = $('#sdRules');
    if (!modal) return;
    modal.hidden = false;
    modal.innerHTML = `
<div class="sd-modal-card">
    <h2 class="sd-modal-title">怎么玩</h2>
    <p class="sd-modal-text">把下面的图案拖到空格里，直到每个图案在每一行、每一列、每个小方块里都只出现一次。</p>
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
//  拖拽
// ══════════════════════════════════════════

function ghostEl(value) {
    const el = document.createElement('div');
    el.className = 'sd-ghost';
    el.textContent = value === 0 ? '🧽' : emojiOf(value);
    document.body.appendChild(el);
    return el;
}

function cellAt(x, y) {
    const el = document.elementFromPoint(x, y);
    return el ? el.closest('.sd-cell') : null;
}

function onPointerDown(e) {
    const pick = e.target.closest('[data-pick]');
    if (!pick) return;
    const v = Number(pick.dataset.pick);
    S.drag = { value: v, startX: e.clientX, startY: e.clientY, moved: false, ghost: null, hover: null };
    try { pick.setPointerCapture(e.pointerId); } catch { /* ignore */ }
}

function onPointerMove(e) {
    const d = S.drag;
    if (!d) return;
    const dx = e.clientX - d.startX;
    const dy = e.clientY - d.startY;
    if (!d.moved && Math.hypot(dx, dy) > 7) {
        d.moved = true;
        d.ghost = ghostEl(d.value);
        sfx.pick();
    }
    if (!d.moved) return;

    e.preventDefault();
    d.ghost.style.left = e.clientX + 'px';
    d.ghost.style.top = e.clientY + 'px';

    const cell = cellAt(e.clientX, e.clientY);
    // 题目给定的格子不能改，悬停时也不给高亮，避免误导
    const droppable = cell && !cell.classList.contains('is-given');
    if (d.hover && d.hover !== cell) d.hover.classList.remove('is-over');
    if (droppable) {
        cell.classList.add('is-over');
        d.hover = cell;
    } else {
        d.hover = null;
    }
}

function onPointerUp(e) {
    const d = S.drag;
    if (!d) return;
    S.drag = null;

    if (d.hover) d.hover.classList.remove('is-over');
    if (d.ghost) d.ghost.remove();

    if (!d.moved) {
        // 没拖动 = 点选这个图案当「笔」
        S.brush = d.value;
        const tray = $('#sdTray');
        if (tray) tray.innerHTML = trayHTML();
        sfx.pick();
        setHint(d.value ? `手里拿着 ${emojiOf(d.value)}，点格子放进去` : '橡皮：点格子擦掉');
        return;
    }

    const cell = cellAt(e.clientX, e.clientY);
    if (!cell) {
        sfx.drop();
        return;
    }
    place(Number(cell.dataset.r), Number(cell.dataset.c), d.value);
}

function onPointerCancel() {
    const d = S.drag;
    if (!d) return;
    S.drag = null;
    if (d.ghost) d.ghost.remove();
    if (d.hover) d.hover.classList.remove('is-over');
}

// ══════════════════════════════════════════
//  事件
// ══════════════════════════════════════════

function onClick(e) {
    // 拖拽已经在 pointerup 里处理过，这里只处理点击类操作
    const levelBtn = e.target.closest('[data-level]');
    if (levelBtn) { setLevel(levelBtn.dataset.level); return; }

    const cell = e.target.closest('.sd-cell');
    if (cell) {
        const r = Number(cell.dataset.r);
        const c = Number(cell.dataset.c);
        if (S.given[r][c]) {
            setHint('这一格是题目给的，不能改');
            sfx.drop();
            return;
        }
        place(r, c);
        return;
    }

    const act = e.target.closest('[data-action]');
    if (!act) return;

    switch (act.dataset.action) {
        case 'hint': showHint(); break;
        case 'reset': clearUserFills(); break;
        case 'new': {
            const done = $('#sdDone');
            if (done) done.hidden = true;
            newRound();
            break;
        }
        case 'next': {
            const done = $('#sdDone');
            if (done) done.hidden = true;
            newRound();
            break;
        }
        case 'harder': {
            const done = $('#sdDone');
            if (done) done.hidden = true;
            const i = LEVELS.findIndex((l) => l.id === S.levelId);
            setLevel(LEVELS[Math.min(LEVELS.length - 1, i + 1)].id);
            break;
        }
        case 'help': showRules(); break;
        case 'close-rules': {
            const modal = $('#sdRules');
            if (modal) modal.hidden = true;
            break;
        }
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
        default: break;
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
    <div class="sd-top">
        <div id="sdLevels"></div>
        <span class="sd-left" id="sdLeft"></span>
    </div>

    <div class="sd-board-host" id="sdBoard"></div>

    <p class="sd-tip" id="sdTip"></p>

    <p class="sd-hint" id="sdHint" aria-live="polite"></p>

    <div class="sd-tray-host" id="sdTray"></div>

    <div class="sd-actions">
        <button class="sd-btn sd-btn--hint" type="button" data-action="hint">${IC.bulb}<span>提示</span></button>
        <button class="sd-btn" type="button" data-action="reset">${IC.undo}<span>重来</span></button>
        <button class="sd-btn" type="button" data-action="new">${IC.swap}<span>换一题</span></button>
    </div>

    <div class="sd-done" id="sdDone" hidden></div>
    <div class="sd-modal" id="sdRules" hidden></div>
</main>`;

    app.replaceChildren(root);
    root.addEventListener('click', onClick);
    root.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove, { passive: false });
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerCancel);

    newRound({ advance: true });
    showRules();
}
