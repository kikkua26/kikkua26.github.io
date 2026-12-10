// kikkua · 趣味数独 — 图案代替数字，4×4 与 6×6 两种盘面
//
// 玩法：每行 / 每列 / 每个小宫各出现一次即胜。4×4 用 2×2 宫、4 种图案；
//       6×6 用 2×3 宫、6 种图案。
// 交互（只有拖拽，不做点击放置）：
//   1 按住底部图案拖到格子：图案跟着手指，经过的格子亮绿框，松手才放入
//   2 点自己填过的格子 = 回收（图案飞回去），点题目给定的格子只提示不能改
//   3 「提示」只推唯一候选格并说明依据，「重来」只清自己填的，「换一题」同难度新题
// 出题：模板随机变换 + 挖空后回溯校验唯一解，每题都有确定答案。
//
// 视觉复用站点设计系统，私有类统一 sd- 前缀。

import { ICONS } from '../icons.js';

// 四档难度：尺寸 + 宫形状 + 空格数
const LEVELS = [
    { id: 'e4', name: '入门', size: 4, boxR: 2, boxC: 2, holes: 6, emoji: 42 },
    { id: 'h4', name: '熟练', size: 4, boxR: 2, boxC: 2, holes: 10, emoji: 42 },
    { id: 'e6', name: '进阶', size: 6, boxR: 2, boxC: 3, holes: 10, emoji: 30 },
    { id: 'h6', name: '挑战', size: 6, boxR: 2, boxC: 3, holes: 16, emoji: 30 },
];

const THEMES = [
    { name: '小动物', items: ['🐱', '🐶', '🐰', '🐼', '🦊', '🐷'] },
    { name: '水果', items: ['🍎', '🍊', '🍇', '🍓', '🍌', '🍑'] },
    { name: '小车', items: ['🚗', '🚕', '🚌', '🚓', '🚑', '🚒'] },
    { name: '海洋', items: ['🐟', '🐙', '🐳', '🦀', '🐠', '🦈'] },
    { name: '恐龙', items: ['🦕', '🦖', '🐊', '🐢', '🦎', '🐍'] },
];

const IC = {
    soundOn: `<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 5 6 9H2v6h4l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M19 5a9 9 0 0 1 0 14"/></svg>`,
    soundOff: `<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 5 6 9H2v6h4l5 4z"/><path d="m16 9 5 6M21 9l-5 6"/></svg>`,
    help: `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 1 1 3.6 2.2c-.7.4-1.1 1-1.1 1.8"/><path d="M12 17h.01"/></svg>`,
    bulb: `<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 18h6"/><path d="M10 22h4"/><path d="M12 2a7 7 0 0 0-4 12.7V18h8v-3.3A7 7 0 0 0 12 2z"/></svg>`,
    undo: `<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 4v5h5"/></svg>`,
    swap: `<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 8h13l-3-3"/><path d="M20 16H7l3 3"/></svg>`,
    eraser: `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m7 20-4-4 10-10 6 6-8 8z"/><path d="M11 20h9"/></svg>`,
};

// 模板满盘（4×4 与 6×6 各一套，合法拉丁方 + 宫约束）
const BASE = {
    4: [
        [1, 2, 3, 4],
        [3, 4, 1, 2],
        [2, 1, 4, 3],
        [4, 3, 2, 1],
    ],
    6: [
        [1, 2, 3, 4, 5, 6],
        [4, 5, 6, 1, 2, 3],
        [2, 3, 4, 5, 6, 1],
        [5, 6, 1, 2, 3, 4],
        [3, 4, 5, 6, 1, 2],
        [6, 1, 2, 3, 4, 5],
    ],
};

// ══════════════════════════════════════════
//  状态
// ══════════════════════════════════════════

const S = {
    levelId: 'e4',
    round: 0,
    solution: null,
    puzzle: null,
    given: null,
    hinted: null,
    done: false,
    sound: true,
    drag: null,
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
    take() { if (S.sound) { tone(700, 0, 0.06, 0.05); tone(480, 0.05, 0.09, 0.05); } },
    drop() { if (S.sound) tone(400, 0, 0.09, 0.06, 'triangle'); },
    wrong() { if (S.sound) { tone(300, 0, 0.14, 0.07, 'triangle'); tone(238, 0.11, 0.18, 0.06, 'triangle'); } },
    hint() { if (S.sound) { tone(880, 0, 0.08, 0.06); tone(1174, 0.06, 0.12, 0.05); } },
    win() { if (S.sound) [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, i) => tone(f, i * 0.1, 0.28, 0.08)); },
};

// ══════════════════════════════════════════
//  出题
// ══════════════════════════════════════════

function makeSolved(size, boxR, boxC) {
    let g = BASE[size].map((r) => r.slice());
    const perBoxRows = size / boxR;   // 行方向有几个宫

    // 图案置换
    const perm = shuffle(Array.from({ length: size }, (_, i) => i + 1));
    g = g.map((r) => r.map((v) => perm[v - 1]));

    const swapRows = (a, b) => { const t = g[a]; g[a] = g[b]; g[b] = t; };
    const swapCols = (a, b) => g.forEach((r) => { const t = r[a]; r[a] = r[b]; r[b] = t; });

    // 宫内换行
    for (let b = 0; b < perBoxRows; b++) {
        const base = b * boxR;
        if (Math.random() < 0.5) swapRows(base, base + 1);
        if (size === 6 && boxR === 2 && Math.random() < 0.4) {
            const rows = shuffle([0, 1]);
            if (rows[0] !== 0) swapRows(base, base + 1);
        }
    }

    // 宫内换列（3 列时做完整排列）
    const colBoxes = size / boxC;
    for (let b = 0; b < colBoxes; b++) {
        const idx = Array.from({ length: boxC }, (_, i) => b * boxC + i);
        const order = shuffle(idx);
        // 按 order 重排这几列
        const snapshot = order.map((c) => g.map((row) => row[c]));
        idx.forEach((c, k) => { g.forEach((row, r) => { row[c] = snapshot[k][r]; }); });
    }

    // 行宫 / 列宫整体交换
    const rowBoxes = Array.from({ length: perBoxRows }, (_, i) => i);
    const rowOrder = shuffle(rowBoxes);
    const rowsSnap = g.slice();
    rowOrder.forEach((b, k) => {
        for (let i = 0; i < boxR; i++) g[k * boxR + i] = rowsSnap[b * boxR + i].slice();
    });

    const colOrder = shuffle(Array.from({ length: colBoxes }, (_, i) => i));
    const colsSnap = g.map((r) => r.slice());
    colOrder.forEach((b, k) => {
        for (let i = 0; i < boxC; i++) {
            g.forEach((row, r) => { row[k * boxC + i] = colsSnap[r][b * boxC + i]; });
        }
    });

    return g;
}

function canPlace(g, r, c, v, size, boxR, boxC) {
    for (let i = 0; i < size; i++) {
        if (g[r][i] === v) return false;
        if (g[i][c] === v) return false;
    }
    const br = Math.floor(r / boxR) * boxR;
    const bc = Math.floor(c / boxC) * boxC;
    for (let i = 0; i < boxR; i++) {
        for (let j = 0; j < boxC; j++) {
            if (g[br + i][bc + j] === v) return false;
        }
    }
    return true;
}

function countSolutions(grid, size, boxR, boxC, limit = 2) {
    const g = grid.map((r) => r.slice());
    let found = 0;

    function solve() {
        if (found >= limit) return;
        let br = -1;
        let bc = -1;
        for (let r = 0; r < size && br < 0; r++) {
            for (let c = 0; c < size; c++) {
                if (!g[r][c]) { br = r; bc = c; break; }
            }
        }
        if (br < 0) { found += 1; return; }
        for (let v = 1; v <= size; v++) {
            if (!canPlace(g, br, bc, v, size, boxR, boxC)) continue;
            g[br][bc] = v;
            solve();
            g[br][bc] = 0;
            if (found >= limit) return;
        }
    }

    solve();
    return found;
}

function carve(solution, holes, size, boxR, boxC) {
    const puzzle = solution.map((r) => r.slice());
    const cells = [];
    for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) cells.push([r, c]);

    let removed = 0;
    for (const [r, c] of shuffle(cells)) {
        if (removed >= holes) break;
        const backup = puzzle[r][c];
        puzzle[r][c] = 0;
        if (countSolutions(puzzle, size, boxR, boxC) === 1) removed += 1;
        else puzzle[r][c] = backup;
    }
    return puzzle;
}

// ══════════════════════════════════════════
//  推理
// ══════════════════════════════════════════

function candidates(g, r, c) {
    const { size, boxR, boxC } = level();
    const out = [];
    for (let v = 1; v <= size; v++) if (canPlace(g, r, c, v, size, boxR, boxC)) out.push(v);
    return out;
}

function conflictWith(g, r, c) {
    const { size, boxR, boxC } = level();
    const v = g[r][c];
    if (!v) return null;
    for (let i = 0; i < size; i++) if (i !== c && g[r][i] === v) return { kind: 'row' };
    for (let i = 0; i < size; i++) if (i !== r && g[i][c] === v) return { kind: 'col' };
    const br = Math.floor(r / boxR) * boxR;
    const bc = Math.floor(c / boxC) * boxC;
    for (let i = 0; i < boxR; i++) {
        for (let j = 0; j < boxC; j++) {
            const rr = br + i;
            const cc = bc + j;
            if ((rr !== r || cc !== c) && g[rr][cc] === v) return { kind: 'box' };
        }
    }
    return null;
}

function findHint() {
    const { size } = level();
    for (let r = 0; r < size; r++) {
        for (let c = 0; c < size; c++) {
            if (S.puzzle[r][c]) continue;
            const cands = candidates(S.puzzle, r, c);
            if (cands.length === 1) return { r, c, v: cands[0], reason: hintReason(r, c) };
        }
    }
    return null;
}

function hintReason(r, c) {
    const { size } = level();
    const full = Array.from({ length: size }, (_, i) => i + 1);

    const rowHave = new Set(S.puzzle[r]);
    const rowMissing = full.filter((v) => !rowHave.has(v));
    if (rowMissing.length === 1) return `第 ${r + 1} 行只差 ${emojiOf(rowMissing[0])}`;

    const colHave = new Set(S.puzzle.map((row) => row[c]));
    const colMissing = full.filter((v) => !colHave.has(v));
    if (colMissing.length === 1) return `第 ${c + 1} 列只差 ${emojiOf(colMissing[0])}`;

    return '这一格只剩一种可能了';
}

// ══════════════════════════════════════════
//  渲染
// ══════════════════════════════════════════

function cellHTML(r, c) {
    const { size, boxR, boxC } = level();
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
        (c + 1) % boxC === 0 && c < size - 1 ? 'sd-br' : '',
        (r + 1) % boxR === 0 && r < size - 1 ? 'sd-bb' : '',
    ].filter(Boolean).join(' ');

    return `<button class="${cls}" type="button" data-r="${r}" data-c="${c}"
        aria-label="第 ${r + 1} 行第 ${c + 1} 列${v ? ' ' + emojiOf(v) : ' 空'}">
        <span class="sd-emoji" aria-hidden="true">${v ? emojiOf(v) : ''}</span>
    </button>`;
}

function boardHTML() {
    const { size } = level();
    let cells = '';
    for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) cells += cellHTML(r, c);
    return `<div class="sd-board" data-size="${size}">
        <div class="sd-grid" style="grid-template-columns:repeat(${size},1fr)">${cells}</div>
    </div>`;
}

function trayHTML() {
    const { size } = level();
    const items = theme().items.slice(0, size).map((e, i) => `
        <button class="sd-pick" type="button" data-pick="${i + 1}" aria-label="把 ${e} 拖到格子里">
            <span class="sd-pick-emoji" aria-hidden="true">${e}</span>
        </button>`).join('');
    return `<div class="sd-tray" data-count="${size + 1}" style="--cols:${size === 6 ? 4 : size + 1}">
        ${items}
        <button class="sd-pick sd-pick--eraser" type="button" data-pick="0" aria-label="橡皮，拖到格子上擦掉">${IC.eraser}</button>
    </div>`;
}

function levelsHTML() {
    return `<div class="sd-levels">${LEVELS.map((l) => `
        <button class="sd-level${S.levelId === l.id ? ' is-on' : ''}" type="button" data-level="${l.id}"
            aria-pressed="${S.levelId === l.id}">${l.name}</button>`).join('')}</div>`;
}

function leftCount() {
    const { size } = level();
    let n = 0;
    for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) if (!S.puzzle[r][c]) n += 1;
    return n;
}

function renderAll() {
    const board = $('#sdBoard');
    if (board) board.innerHTML = boardHTML();
    const tray = $('#sdTray');
    if (tray) tray.innerHTML = trayHTML();
    const lv = $('#sdLevels');
    if (lv) lv.innerHTML = levelsHTML();
    updateLeft();
    // 布局完成后再量容器，并持续跟随容器尺寸（首帧可能还没算好，补两次）
    requestAnimationFrame(fitBoard);
    setTimeout(fitBoard, 120);
    setTimeout(fitBoard, 400);
    observeBoard();
}

function renderBoardOnly() {
    const board = $('#sdBoard');
    if (board) board.innerHTML = boardHTML();
    updateLeft();
}

// 棋盘是正方形：按容器能给的最大宽高定尺寸，横屏矮屏也不会溢出
let boardRO = null;

function fitBoard() {
    const host = $('.sd-board-host');
    const board = $('.sd-board');
    if (!host || !board) return;
    const w = host.clientWidth;
    const h = host.clientHeight;
    if (!w || !h) return;
    const size = Math.floor(Math.min(w, h, 460));
    if (size > 0 && board.style.width !== size + 'px') {
        board.style.width = size + 'px';
    }
}

// 容器尺寸一变就重新量（转屏、切难度、弹层开关都会变）
function observeBoard() {
    const host = $('.sd-board-host');
    if (!host || !window.ResizeObserver) return;
    if (boardRO) boardRO.disconnect();
    boardRO = new ResizeObserver(() => requestAnimationFrame(fitBoard));
    boardRO.observe(host);
}

function updateLeft() {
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
    const lv = level();
    if (advance) S.round += 1;

    S.solution = makeSolved(lv.size, lv.boxR, lv.boxC);
    S.puzzle = carve(S.solution, lv.holes, lv.size, lv.boxR, lv.boxC);
    S.given = S.puzzle.map((row) => row.map((v) => v !== 0));
    S.hinted = null;
    S.done = false;

    const tip = $('#sdTip');
    if (tip) {
        tip.textContent = `${lv.size}×${lv.size} · 每行、每列、每块里，${lv.size} 个图案各出现一次`;
    }

    renderAll();
    setHint('把下面的图案拖到格子里');
}

function place(r, c, value) {
    if (S.done) return;
    const lv = level();

    if (S.given[r][c]) {
        setHint('这一格是题目给的，不能改');
        sfx.drop();
        return;
    }

    if (value === 0) {
        if (!S.puzzle[r][c]) return;
        S.puzzle[r][c] = 0;
        sfx.take();
        renderBoardOnly();
        setHint('擦掉了');
        return;
    }

    if (S.puzzle[r][c] === value) {
        S.puzzle[r][c] = 0;
        sfx.take();
        renderBoardOnly();
        setHint('这一格收回来了');
        return;
    }

    S.puzzle[r][c] = value;
    S.hinted = null;
    sfx.place();
    renderBoardOnly();

    const conflict = conflictWith(S.puzzle, r, c);
    if (conflict) {
        sfx.wrong();
        const word = conflict.kind === 'row' ? '这一行' : conflict.kind === 'col' ? '这一列' : '这个小方块里';
        const msg = `${word}已经有 ${emojiOf(value)} 了`;
        setHint(msg);
        return;
    }

    const left = leftCount();
    if (left === 0) { finish(); return; }
    setHint(`放好了，还剩 ${left} 格`);
}

// 点击自己填过的格子 = 回收
function takeBack(r, c) {
    const cell = root.querySelector(`.sd-cell[data-r="${r}"][data-c="${c}"]`);
    if (!cell) return;
    if (!S.puzzle[r][c]) {
        setHint('这一格是空的，从下面拖一个过来');
        sfx.drop();
        return;
    }
    cell.classList.add('is-taking');
    sfx.take();
    setTimeout(() => {
        S.puzzle[r][c] = 0;
        S.hinted = null;
        renderBoardOnly();
        setHint('收回来啦，再拖一个试试');
    }, 180);
}

function finish() {
    S.done = true;
    sfx.win();
    renderBoardOnly();

    const done = $('#sdDone');
    if (!done) return;
    done.hidden = false;
    done.innerHTML = `
<div class="sd-done-card">
    <div class="sd-done-emoji" aria-hidden="true">🎉</div>
    <h2 class="sd-done-title">全部填对啦</h2>
    <p class="sd-done-sub">${level().name} · ${level().size}×${level().size} · ${theme().name}</p>
    <div class="sd-done-actions">
        <button class="sd-btn sd-btn--primary" type="button" data-action="next">下一题</button>
        <button class="sd-btn" type="button" data-action="harder">换个难度</button>
    </div>
</div>
<div class="sd-confetti" aria-hidden="true">
    ${Array.from({ length: 22 }, () => {
        const e = theme().items[rand(0, level().size - 1)];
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
}

function clearUserFills() {
    const { size } = level();
    for (let r = 0; r < size; r++) {
        for (let c = 0; c < size; c++) {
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
    const lv = level();
    setHint(`${lv.name}：${lv.size}×${lv.size}，${lv.holes} 个空格`);
}

function showRules() {
    const modal = $('#sdRules');
    if (!modal) return;
    modal.hidden = false;
    const lv = level();
    modal.innerHTML = `
<div class="sd-modal-card">
    <h2 class="sd-modal-title">怎么玩</h2>
    <p class="sd-modal-text">把下面的图案拖到空格里。三个规则，一个都不能破：</p>
    <ul class="sd-modal-list">
        <li><b>每一行</b>：每行里每个图案只出现一次</li>
        <li><b>每一列</b>：每列里每个图案只出现一次</li>
        <li><b>每个小方块</b>（粗线围起来的那块）：每个图案只出现一次</li>
    </ul>
    <p class="sd-modal-text">放错了？点一下那个格子就能收回来。</p>
    <p class="sd-modal-text">现在是 ${lv.name}：${lv.size}×${lv.size}，留了 ${lv.holes} 个空格。</p>
    <button class="sd-btn sd-btn--primary" type="button" data-action="close-rules">知道啦</button>
</div>`;
}

// ══════════════════════════════════════════
//  拖拽（唯一的放置方式）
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
    S.drag = {
        value: Number(pick.dataset.pick),
        startX: e.clientX,
        startY: e.clientY,
        moved: false,
        ghost: null,
        hover: null,
        origin: pick,
    };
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
        d.origin.classList.add('is-dragging');
        sfx.pick();
    }
    if (!d.moved) return;

    e.preventDefault();
    d.ghost.style.left = e.clientX + 'px';
    d.ghost.style.top = e.clientY + 'px';

    const cell = cellAt(e.clientX, e.clientY);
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
    if (d.origin) d.origin.classList.remove('is-dragging');

    // 没拖动：不做任何放置（已取消点击放置）
    if (!d.moved) return;

    const cell = cellAt(e.clientX, e.clientY);
    if (!cell) { sfx.drop(); return; }
    place(Number(cell.dataset.r), Number(cell.dataset.c), d.value);
}

function onPointerCancel() {
    const d = S.drag;
    if (!d) return;
    S.drag = null;
    if (d.ghost) d.ghost.remove();
    if (d.hover) d.hover.classList.remove('is-over');
    if (d.origin) d.origin.classList.remove('is-dragging');
}

// ══════════════════════════════════════════
//  事件
// ══════════════════════════════════════════

function onClick(e) {
    const levelBtn = e.target.closest('[data-level]');
    if (levelBtn) {
        setLevel(levelBtn.dataset.level);
        return;
    }

    const cell = e.target.closest('.sd-cell');
    if (cell) {
        const r = Number(cell.dataset.r);
        const c = Number(cell.dataset.c);
        if (S.given[r][c]) {
            setHint('这一格是题目给的，不能改');
            sfx.drop();
            return;
        }
        takeBack(r, c);
        return;
    }

    const act = e.target.closest('[data-action]');
    if (!act) return;

    switch (act.dataset.action) {
        case 'hint': showHint(); break;
        case 'reset': clearUserFills(); break;
        case 'new':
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
    S.levelId = 'e4';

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
        <div class="sd-tools">
            <button class="sd-btn sd-btn--hint" type="button" data-action="hint">${IC.bulb}<span>提示</span></button>
            <button class="sd-btn" type="button" data-action="reset">${IC.undo}<span>重来</span></button>
            <button class="sd-btn" type="button" data-action="new">${IC.swap}<span>换一题</span></button>
        </div>
        <span class="sd-left" id="sdLeft"></span>
    </div>

    <div class="sd-board-host" id="sdBoard"></div>

    <div class="sd-side">
        <p class="sd-tip" id="sdTip"></p>
        <p class="sd-hint" id="sdHint" aria-live="polite"></p>
        <div class="sd-tray-host" id="sdTray"></div>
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
    window.addEventListener('resize', () => requestAnimationFrame(fitBoard));

    newRound({ advance: true });
    // 规则不自动弹，需要时点顶栏「怎么玩」
}
