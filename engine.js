// make10 puzzle engine: solver, evaluator, daily carriage and difficulty.
// Pure (no page needed): also loaded by tools/ and copied into the stats worker by worker/extract.mjs.
'use strict';
const TAP = matchMedia('(hover: hover) and (pointer: fine)').matches ? 'Click' : 'Tap'; // computers with a mouse say Click
// engine (pure; also tested in node)
const EPS = 1e-9;
// 171! is already Infinity to a computer: without the limit, 9!!! would count forever
function factorial(v) { const r = Math.round(v); if (r > 170) return Infinity; let f = 1; for (let k = 2; k <= r; k++) f *= k; return f; }
const LAUNCH = '2026-11-30'; // make10 #0
const MODES = {
  classic:  {name: 'Classic',  adv: false, join: false},
  advanced: {name: 'Advanced', adv: true,  join: false},
  join:     {name: 'Join',     adv: false, join: true},
};
const RAD = '<svg class="rad" viewBox="0 0 12 16" aria-label="square root"><path d="M.8 9.6l2.4-1.1 3 6.6L10 1.2h1.8" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>';
// expression text as HTML, with the drawn square root
const richExpr = s => s.replace(/[&<>]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;'}[c])).replace(/√/g, RAD);
const SYM = {'+': '+', '-': '−', '*': '×', '/': '÷', '^': '^', 'r': '√', '!': '!', '(': '(', ')': ')'};

// solver: one way to make 10 from digits in a fixed order (sub-ranges cached)
const SOLVE_CACHE = new Map();
const keyOf = v => (Math.round(v * 1e9) / 1e9).toString();
const wrapN = (n, need) => n.p < need ? '(' + n.s + ')' : n.s;
function valueSet(ds, mode) {
  const ck = (mode.adv ? 'a' : '') + (mode.join ? 'j' : '') + ':' + ds.join('');
  if (SOLVE_CACHE.has(ck)) return SOLVE_CACHE.get(ck);
  if (SOLVE_CACHE.size > 20000) SOLVE_CACHE.clear();
  const res = new Map();
  const add = n => {
    if (!isFinite(n.v) || Math.abs(n.v) > 1e7) return;
    if (Math.abs(n.v) < 1e-9) n.v = 0;            // rounding noise: treat as exactly 0
    else if (Math.abs(n.v) < 1e-6) return;         // tiny values never help and break the value keys
    const k = keyOf(n.v), cur = res.get(k);
    if (!cur || n.s.length < cur.s.length) res.set(k, n);
  };
  if (ds.length === 1) add({v: ds[0], s: String(ds[0]), p: 4});
  else if (mode.join && ds[0] !== 0) { const s = ds.join(''); add({v: Number(s), s, p: 4}); }
  for (let k = 1; k < ds.length; k++) {
    const L = [...valueSet(ds.slice(0, k), mode).values()], R = [...valueSet(ds.slice(k), mode).values()];
    for (const a of L) for (const b of R) {
      add({v: a.v + b.v, s: wrapN(a, 1) + '+' + wrapN(b, 1), p: 1});
      add({v: a.v - b.v, s: wrapN(a, 1) + '-' + wrapN(b, 2), p: 1});
      add({v: a.v * b.v, s: wrapN(a, 2) + '*' + wrapN(b, 2), p: 2});
      if (Math.abs(b.v) > EPS) add({v: a.v / b.v, s: wrapN(a, 2) + '/' + wrapN(b, 3), p: 2});
      if (mode.adv) { const pw = powNode(a, b); if (pw) add(pw); }
    }
  }
  if (mode.adv) addUnary(res, add);
  SOLVE_CACHE.set(ck, res);
  return res;
}
function powNode(a, b) {
  if (Math.abs(b.v - Math.round(b.v)) > EPS || Math.abs(b.v) > 8 || (Math.abs(a.v) < EPS && b.v <= 0)) return null;
  return {v: Math.pow(a.v, Math.round(b.v)), s: wrapN(a, 4) + '^' + wrapN(b, 3), p: 3};
}
function addUnary(res, add) {
  for (const n of [...res.values()]) { // factorial of a whole number 0–10 (1! and 2! change nothing)
    const r = Math.round(n.v);
    if (!n.f && !n.sq && Math.abs(n.v - r) < EPS && r >= 0 && r <= 10 && r !== 1 && r !== 2) {
      let f = 1; for (let k = 2; k <= r; k++) f *= k;
      add({v: f, s: wrapN(n, 4) + '!', p: 4, f: true});
    }
  }
  for (const n of [...res.values()]) {
    if (n.v > EPS && !n.sq && Math.abs(n.v - 1) > EPS) add({v: Math.sqrt(n.v), s: '√' + wrapN(n, 4), p: 4, sq: true});
  }
}
// top level: look up the matching value directly
// with `out`, collects every match instead of returning the first
function findTarget(ds, mode, T, out) {
  const found = s => { if (out) { out.push(s); return false; } return true; };
  for (let k = 1; k < ds.length; k++) {
    const Lm = valueSet(ds.slice(0, k), mode), Rm = valueSet(ds.slice(k), mode);
    for (const a of Lm.values()) {
      let b, s;
      const hit = (v, f) => (b = Rm.get(keyOf(v))) && Math.abs(f(b.v) - T) < 1e-9;
      if (hit(T - a.v, x => a.v + x) && found(s = wrapN(a, 1) + '+' + wrapN(b, 1))) return s;
      if (hit(a.v - T, x => a.v - x) && found(s = wrapN(a, 1) + '-' + wrapN(b, 2))) return s;
      if (Math.abs(a.v) > EPS && hit(T / a.v, x => a.v * x) && found(s = wrapN(a, 2) + '*' + wrapN(b, 2))) return s;
      if (Math.abs(a.v) > EPS && hit(a.v / T, x => Math.abs(x) > EPS ? a.v / x : NaN) && found(s = wrapN(a, 2) + '/' + wrapN(b, 3))) return s;
      if (mode.adv) for (const e of [1, -1, 2, -2, 3, -3]) { // a^e = T
        if ((b = Rm.get(keyOf(e))) && Math.abs(Math.pow(a.v, e) - T) < 1e-9) { const n = powNode(a, b); if (n && found(n.s)) return n.s; }
      }
    }
  }
  if (mode.join && ds[0] !== 0 && Number(ds.join('')) === T && found(ds.join(''))) return ds.join('');
  return null;
}
// several distinct answers, simplest first; reorderings of the same sum count once
function allAnswers(ds, mode, hard, max = 12) {
  const raw = [];
  for (const p of hard ? [ds] : permutations(ds)) {
    if (raw.length >= 20000) break; // a safety stop only: a lower one cut off later digit orders, so some answers never showed
    findTarget(p, mode, 10, raw);
    if (mode.adv) { const h = []; findTarget(p, mode, 100, h); h.forEach(x => raw.push('√(' + x + ')')); }
  }
  const seen = new Set(), out = [];
  for (const s of raw.sort((a, b) => a.length - b.length)) {
    const shape = answerShape(s); if (!shape) continue; // not a real answer (see answerShape)
    if (seen.has(shape)) continue; // by shape, not characters: (67 − 7) ÷ 6 and (76 − 6) ÷ 7 are two answers
    seen.add(shape); out.push(s);
    if (out.length >= max) break;
  }
  return out;
}
// The answer list (Show answer, counts, "Found them all") keeps answers a person would find:
// null for one that takes the square root of a square (√(x^2), √x × √x), goes through a step that isn't a whole
// number or simple fraction (√3!), or a number over 150 ((3 × √4)! = 720); otherwise a key that's the same for
// answers that only differ by × 1, ÷ 1 or ^ 1 ((3! + 4) × (4 − 3) and (3! + 4) ÷ (4 − 3) are one answer)
function answerShape(s) {
  let i = 0;
  const nice = v => isFinite(v) && Math.abs(v) <= 150 && [1, 2, 3, 4, 5, 6, 8, 9, 10, 12].some(k => Math.abs(v * k - Math.round(v * k)) < 1e-9);
  const node = (v, key, op, l, r) => { if (!nice(v)) throw 0; return {v, key, op, l, r}; };
  // + − chains and × ÷ chains are keyed as a sorted list of signed terms, so regrouping or reordering
  // doesn't make a new answer (4! − 3! − 4! ÷ 3 is the same as 4! − (3! + 4! ÷ 3))
  const terms = (n, kind) => n.kind === kind ? n.terms : [(kind === 'a' ? '+' : '*') + n.key];
  const flip = t => t.map(x => ({'+': '-', '-': '+', '*': '/', '/': '*'})[x[0]] + x.slice(1));
  const chain = (v, kind, ts) => { const n = node(v, kind + '[' + ts.slice().sort().join(',') + ']'); n.kind = kind; n.terms = ts; return n; };
  const one = n => Math.abs(n.v - 1) < 1e-9;
  function expr() { let l = term(); while (s[i] === '+' || s[i] === '-') { const o = s[i++], r = term(); const rt = terms(r, 'a'); l = chain(o === '+' ? l.v + r.v : l.v - r.v, 'a', terms(l, 'a').concat(o === '+' ? rt : flip(rt))); } return l; }
  function term() {
    let l = power();
    while (s[i] === '*' || s[i] === '/') {
      const o = s[i++], r = power();
      if (o === '/' && Math.abs(r.v) < 1e-9) throw 0;
      const v = o === '*' ? l.v * r.v : l.v / r.v;
      if (one(r)) { l = {...l, v}; continue; } // × 1, ÷ 1: same answer
      if (o === '*' && one(l)) { l = r; continue; }
      const rt = terms(r, 'm'), lt = terms(l, 'm');
      const n = chain(v, 'm', lt.concat(o === '*' ? rt : flip(rt))); n.op = o; n.l = l; n.r = r; l = n;
    }
    return l;
  }
  function power() { const b = unary(); if (s[i] !== '^') return b; i++; const e = power(); const v = Math.pow(b.v, e.v); return one(e) ? node(v, b.key) : node(v, '(' + b.key + '^' + e.key + ')', '^', b, e); }
  function unary() {
    if (s[i] === '√') {
      i++; const a = unary(), v = Math.sqrt(a.v);
      if (a.op === '^' && Math.abs(a.r.v - 2) < 1e-9) throw 0; // √(x^2)
      if (a.op === '*' && Math.abs(a.l.v - a.r.v) < 1e-9) throw 0; // √(x × x)
      return node(v, 'r' + a.key);
    }
    let n = prim();
    while (s[i] === '!') { i++; const r = Math.round(n.v); if (Math.abs(n.v - r) > 1e-9 || r < 0) throw 0; let f = 1; for (let k = 2; k <= r; k++) f *= k; n = node(f, 'f' + n.key); }
    return n;
  }
  function prim() {
    if (s[i] === '(') { i++; const v = expr(); i++; return v; }
    let d = ''; while (/[0-9]/.test(s[i] || '')) d += s[i++];
    if (!d) throw 0; return node(Number(d), d);
  }
  try { const r = expr(); return i === s.length ? r.key : null; } catch (e) { return null; }
}
function solveOrdered(ds, mode) {
  const direct = findTarget(ds, mode, 10);
  if (direct) return direct;
  if (mode.adv) { const h = findTarget(ds, mode, 100); if (h) return '√(' + h + ')'; } // √100 = 10
  return null;
}

function permutations(a) {
  if (a.length <= 1) return [a.slice()];
  const out = [], seen = new Set();
  a.forEach((x, i) => {
    if (seen.has(x)) return; seen.add(x);
    for (const p of permutations(a.slice(0, i).concat(a.slice(i + 1)))) out.push([x, ...p]);
  });
  return out;
}

function solve(ds, mode, hard) {
  if (hard) return solveOrdered(ds, mode);
  for (const p of permutations(ds)) { const s = solveOrdered(p, mode); if (s) return s; }
  return null;
}

// tokens: {t:'d', i, v} digit tile, {t:'o', v} operator
// brackets work like a calculator: any left open are closed at the end, and a ")" with no "(" before it
// gets one added at the very start (so "7 − 4)! + 8 − 4" means "(7 − 4)! + 8 − 4")
// a minus in front of a number (start, after "(" or another operator) is a negative sign: shown without spaces
function isNegSign(tokens, k) {
  const t = tokens[k], p = tokens[k - 1];
  return t && t.t === 'o' && t.v === '-' && (!p || (p.t === 'o' && p.v !== ')' && p.v !== '!'));
}
function balanceBrackets(tokens) {
  let depth = 0, lead = 0;
  for (const t of tokens) {
    if (t.t !== 'o') continue;
    if (t.v === '(') depth++;
    else if (t.v === ')') { if (depth) depth--; else lead++; }
  }
  if (!lead && !depth) return tokens;
  return [...Array(lead)].map(() => ({t: 'o', v: '('})).concat(tokens, [...Array(depth)].map(() => ({t: 'o', v: ')'})));
}
function evaluate(tokens, digits, mode, hard) {
  // merge adjacent digits into numbers
  const items = [];
  for (const tk of tokens) {
    if (tk.t === 'd') {
      const last = items[items.length - 1];
      if (last && last.t === 'n') {
        if (!mode.join) throw new Error('Put an operator between digits, or turn on Join');
        if (last.s === '0') throw new Error('Numbers can\'t start with 0');
        last.s += tk.v; last.v = Number(last.s); continue;
      }
      if (last && last.v === ')') items.push({t: 'o', v: '*'}); // (6)3 = (6)×3
      items.push({t: 'n', s: String(tk.v), v: tk.v});
    } else {
      if ((tk.v === '(' || tk.v === 'r') && items.length && (items[items.length - 1].t === 'n' || items[items.length - 1].v === ')' || items[items.length - 1].v === '!')) items.push({t: 'o', v: '*'}); // like a calculator: 3(6) = 3×(6), 3√4 = 3×√4
      const last = items[items.length - 1];
      if (tk.v === '!' && (!last || (last.t === 'o' && last.v !== ')' && last.v !== '!'))) throw new Error('! goes straight after a number or bracket');
      items.push({t: 'o', v: tk.v});
    }
    if (tk.t === 'd') {
      const last = items[items.length - 1], prev = items[items.length - 2];
      if (prev && prev.t === 'o' && prev.v === '!' && last.t === 'n') throw new Error('Put an operator after !');
    }
  }
  if (!mode.adv && items.some(x => x.v === '^' || x.v === 'r' || x.v === '!')) throw new Error('Powers, roots and factorials need Advanced operators');
  let pos = 0;
  const peek = () => items[pos], take = () => items[pos++];
  const isOp = (x, v) => x && x.t === 'o' && x.v === v;
  function expr() {
    let v = term();
    while (isOp(peek(), '+') || isOp(peek(), '-')) { const o = take().v; const r = term(); v = o === '+' ? v + r : v - r; }
    return v;
  }
  function term() {
    let v = neg();
    while (isOp(peek(), '*') || isOp(peek(), '/')) {
      const o = take().v; const r = neg();
      if (o === '/' && Math.abs(r) < EPS) throw new Error('Can\'t divide by zero');
      v = o === '*' ? v * r : v / r;
    }
    return v;
  }
  // a minus sign in front of a number or bracket: −3 + 4, (−3 + 4), 3 × −2 (as usual, −3^2 is −(3^2))
  function neg() {
    if (isOp(peek(), '-')) { take(); return -neg(); }
    return power();
  }
  function power() {
    const b = root();
    if (isOp(peek(), '^')) {
      take(); const e = power();
      if (Math.abs(b) < EPS && e <= 0) throw new Error('0 to that power is undefined');
      const r = Math.pow(b, e);
      if (!isFinite(r) || isNaN(r)) throw new Error('That power doesn\'t give a real number');
      return r;
    }
    return b;
  }
  function root() {
    if (isOp(peek(), 'r')) {
      take(); const v = root();
      if (v < -EPS) throw new Error('Can\'t take the square root of a negative');
      return Math.sqrt(Math.max(0, v));
    }
    return post();
  }
  function post() {
    let v = primary();
    while (isOp(peek(), '!')) {
      take();
      const r = Math.round(v);
      if (Math.abs(v - r) > EPS || r < 0) throw new Error('Factorials only work on whole numbers 0 or more');
      if (r > 20) throw new Error('That factorial is too big');
      let f = 1; for (let k = 2; k <= r; k++) f *= k; v = f;
    }
    return v;
  }
  function primary() {
    const x = take();
    if (!x) throw new Error('Unfinished expression');
    if (x.t === 'n') return x.v;
    if (x.v === '(') {
      const v = expr();
      if (!isOp(take(), ')')) throw new Error('Missing a closing bracket');
      return v;
    }
    throw new Error('Unexpected ' + SYM[x.v]);
  }
  if (!items.length) throw new Error('Unfinished expression');
  const v = expr();
  if (pos < items.length) throw new Error(isOp(peek(), ')') ? 'Too many closing brackets' : 'Unexpected ' + (SYM[peek().v] || peek().v));
  const used = tokens.filter(t => t.t === 'd').map(t => t.i);
  return {value: v, complete: used.length === digits.length, ordered: used.every((x, k) => x === k)};
}

// sydney date + seeded daily carriage
function sydneyDate(d = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {timeZone: 'Australia/Sydney', year: 'numeric', month: '2-digit', day: '2-digit'}).format(d);
}
function dayNumber(dateStr) {
  return Math.round((Date.parse(dateStr + 'T00:00:00Z') - Date.parse(LAUNCH + 'T00:00:00Z')) / 864e5);
}
function mulberry32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
function hashStr(s) { let h = 2166136261; for (const c of s) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }
function randomDigits(rnd) { return Array.from({length: 4}, () => Math.floor(rnd() * 10)); }
// daily carriage: any number solvable in at least one mode
const LOOSEST = {adv: true, join: true};
// hand-picked carriages for particular days (everything else is generated)
const PINNED = {'2026-12-02': [3, 2, 9, 5], '2026-12-03': [3, 4, 3, 4], '2026-12-04': [4, 7, 3, 6], '2026-12-05': [2, 2, 9, 4], '2026-12-06': [2, 7, 3, 9],
  '2026-12-07': [9, 3, 5, 2], '2026-12-08': [4, 6, 3, 4], '2026-12-09': [6, 2, 4, 3], '2026-12-10': [3, 4, 6, 8], '2026-12-11': [5, 7, 2, 3], '2026-12-12': [7, 4, 8, 6], '2026-12-13': [8, 2, 6, 4]};
function dailyDigits(dateStr) {
  if (PINNED[dateStr]) return PINNED[dateStr].slice();
  const rnd = mulberry32(hashStr('make10:' + dateStr));
  const pinned = new Set(Object.values(PINNED).map(d => d.join('')));
  for (;;) { const d = randomDigits(rnd); if (solve(d, LOOSEST, false) && !pinned.has(d.join(''))) return d; }
}
// difficulty within one setting, 1-99: how this carriage ranks against every carriage that can be
// solved on that setting. Harder = fewer answers (and, on Hard, fewer in any order too), and needing ÷, ×,
// brackets or advanced operators, and no obvious answer. DIFF_RANKS holds the score at each 1% step for each
// setting, worked out from all carriages (a 1,500 sample on Advanced), so the number means "harder than about X%".
const DIFF_RANKS = {"easy,advanced,off":[-7.8307,-7.7383,-7.6663,-7.5646,-7.511,-7.433,-7.3977,-7.3377,-7.2752,-7.243,-7.1763,-7.1065,-7.0704,-7.0333,-6.9953,-6.9564,-6.9164,-6.833,-6.7883,-6.7448,-6.6833,-6.5509,-6.4517,-6.3951,-6.3161,-6.2671,-6.2032,-6.1366,-6.1097,-6.0745,-6.0613,-6.0283,-6.0011,-5.9933,-5.957,-5.9213,-5.898,-5.8647,-5.8393,-5.8196,-5.793,-5.7663,-5.7577,-5.728,-5.7018,-5.6702,-5.6589,-5.6335,-5.605,-5.57,-5.548,-5.5363,-5.5004,-5.4654,-5.4586,-5.43,-5.3903,-5.3553,-5.3263,-5.3164,-5.2904,-5.2764,-5.2565,-5.2204,-5.1845,-5.1495,-5.1453,-5.1064,-5.0664,-5.046,-5.0053,-4.9618,-4.9395,-4.9109,-4.8853,-4.8409,-4.7821,-4.7436,-4.6883,-4.6483,-4.6192,-4.5632,-4.4966,-4.3886,-4.3421,-4.2771,-4.2168,-4.0768,-3.9221,-3.8089,-3.7074,-3.4824,-3.2289,-3.0168,-2.7789,-2.4076,-1.1644,-0.8844,-0.4529],"easy,advanced,on":[-7.8727,-7.7845,-7.7383,-7.6907,-7.6415,-7.565,-7.511,-7.478,-7.4345,-7.398,-7.3435,-7.3068,-7.243,-7.21,-7.1763,-7.1418,-7.1065,-7.1065,-7.103,-7.0477,-7.021,-6.9654,-6.9564,-6.9164,-6.893,-6.8753,-6.833,-6.8164,-6.7448,-6.651,-6.6018,-6.5509,-6.4983,-6.4618,-6.3871,-6.3489,-6.3161,-6.2671,-6.2312,-6.202,-6.1733,-6.1445,-6.1366,-6.1271,-6.0857,-6.065,-6.0113,-5.9857,-5.9596,-5.9345,-5.9063,-5.8883,-5.8504,-5.8407,-5.817,-5.7915,-5.7577,-5.7327,-5.7018,-5.688,-5.6668,-5.6515,-5.6352,-5.6054,-5.5769,-5.5368,-5.518,-5.4665,-5.443,-5.4077,-5.3903,-5.3474,-5.308,-5.2565,-5.2114,-5.193,-5.1504,-5.0618,-5.0253,-4.9648,-4.9395,-4.8853,-4.8388,-4.7821,-4.7086,-4.6621,-4.6118,-4.5632,-4.4268,-4.3383,-4.1816,-4.0906,-3.8998,-3.7136,-3.4918,-3.2794,-3.0079,-2.2742,-1.5894],"easy,simple,off":[-5.1374,-4.9539,-4.9539,-4.7958,-4.7958,-4.7958,-4.7958,-4.6908,-4.6192,-4.6192,-4.6039,-4.4189,-4.4189,-4.3192,-4.3139,-4.1876,-4.1876,-4.1876,-4.1876,-4.1876,-4.1876,-4.1189,-3.9639,-3.8876,-3.8876,-3.6142,-3.6142,-3.4744,-3.4744,-3.4744,-3.4744,-3.3489,-3.2794,-3.2794,-3.2794,-3.2794,-3.2794,-3.1908,-3.1039,-3.0774,-3.0489,-3.0142,-2.8939,-2.8908,-2.8408,-2.8139,-2.8139,-2.5826,-2.5826,-2.5689,-2.4692,-2.3092,-2.2826,-2.2826,-2.2689,-2.2689,-2.1776,-2.0642,-2.0642,-2.0642,-2.0376,-2.0092,-2.0092,-2.0092,-1.9744,-1.9744,-1.9744,-1.8076,-1.8076,-1.7642,-1.7642,-1.7642,-1.6744,-1.6744,-1.6592,-1.5542,-1.5342,-1.5342,-1.5342,-1.5342,-1.4294,-1.4292,-1.2429,-1.1994,-1.0944,-0.9979,-0.9979,-0.9544,-0.8494,-0.7679,-0.5229,-0.4179,-0.2847,-0.1597,0.0853,0.0853,0.1903,0.1903,0.1903],"easy,simple,on":[-5.1374,-5.0968,-5.0968,-4.9539,-4.8924,-4.8774,-4.7958,-4.7958,-4.7958,-4.7958,-4.7958,-4.7958,-4.6908,-4.6192,-4.6192,-4.6192,-4.6192,-4.6192,-4.5142,-4.4958,-4.4189,-4.4189,-4.4189,-4.3408,-4.3139,-4.1876,-4.1876,-4.1876,-4.1876,-4.1876,-4.1876,-4.1189,-4.0826,-4.0592,-3.9142,-3.8876,-3.8876,-3.8876,-3.8092,-3.6142,-3.5794,-3.5794,-3.4918,-3.4744,-3.3924,-3.3774,-3.2794,-3.2794,-3.2468,-3.2468,-3.1974,-3.1908,-3.1389,-3.0489,-3.0142,-3.0142,-3.0142,-2.8479,-2.8139,-2.8139,-2.8139,-2.7692,-2.7358,-2.3376,-2.3092,-2.2826,-2.2397,-2.0642,-2.0642,-2.0092,-2.0092,-1.9744,-1.9744,-1.7939,-1.7939,-1.7642,-1.7294,-1.6744,-1.6244,-1.5429,-1.5429,-1.5342,-1.5342,-1.5342,-1.4294,-1.4294,-1.2979,-1.1994,-0.9979,-0.9979,-0.9544,-0.9544,-0.5229,-0.5229,-0.5229,-0.1597,0.0853,0.0853,0.1903],"hard,advanced,off":[-6.7824,-6.6213,-6.4801,-6.3081,-6.1963,-6.1114,-6.0406,-5.9794,-5.9022,-5.8288,-5.777,-5.7277,-5.6631,-5.6094,-5.5544,-5.4828,-5.4311,-5.3627,-5.2785,-5.229,-5.1597,-5.1106,-5.0576,-5.0246,-4.9674,-4.9207,-4.886,-4.8489,-4.7962,-4.764,-4.7363,-4.6803,-4.6451,-4.6116,-4.5851,-4.5442,-4.514,-4.4747,-4.445,-4.4145,-4.3735,-4.3259,-4.2905,-4.2692,-4.2403,-4.2127,-4.1767,-4.143,-4.115,-4.0838,-4.0561,-4.0277,-4.0061,-3.9726,-3.9403,-3.9024,-3.8811,-3.85,-3.8143,-3.7839,-3.7619,-3.7355,-3.6849,-3.6597,-3.6399,-3.6106,-3.5674,-3.5408,-3.5065,-3.4815,-3.4492,-3.4131,-3.379,-3.3383,-3.2781,-3.2229,-3.1785,-3.1398,-3.1082,-3.0555,-2.9962,-2.9399,-2.8823,-2.7464,-2.6818,-2.6223,-2.5507,-2.4437,-2.3381,-2.2685,-2.1452,-2.0022,-1.8386,-1.6698,-1.4956,-1.2161,-0.8872,-0.6318,-0.2263],"hard,advanced,on":[-6.872,-6.7224,-6.5915,-6.4673,-6.3184,-6.2561,-6.1741,-6.1037,-6.0406,-5.9935,-5.9338,-5.8917,-5.8417,-5.7614,-5.7169,-5.6744,-5.6214,-5.5838,-5.5173,-5.4687,-5.4146,-5.345,-5.2582,-5.2152,-5.1688,-5.1424,-5.0972,-5.0475,-4.984,-4.9484,-4.9149,-4.8743,-4.8452,-4.8148,-4.767,-4.7284,-4.6985,-4.6663,-4.6224,-4.5886,-4.5682,-4.5437,-4.5111,-4.4688,-4.442,-4.4204,-4.3644,-4.3283,-4.298,-4.2701,-4.2463,-4.2139,-4.1921,-4.1609,-4.1318,-4.0988,-4.0788,-4.0522,-4.0292,-3.9938,-3.9662,-3.9218,-3.8899,-3.8627,-3.8267,-3.7894,-3.7531,-3.7278,-3.7051,-3.665,-3.6438,-3.5977,-3.561,-3.5315,-3.4896,-3.4555,-3.4046,-3.3414,-3.3017,-3.2336,-3.1849,-3.1252,-3.0737,-3.0326,-2.9764,-2.9232,-2.8034,-2.7442,-2.6514,-2.5017,-2.3955,-2.2167,-2.0952,-1.9296,-1.7337,-1.5545,-1.2854,-0.9883,-0.5829],"hard,simple,off":[-4.4431,-4.3519,-4.2607,-4.2081,-4.0904,-3.9981,-3.9849,-3.926,-3.8492,-3.7822,-3.7499,-3.7053,-3.6492,-3.5716,-3.5411,-3.4822,-3.4499,-3.3972,-3.3383,-3.3383,-3.2716,-3.2716,-3.1945,-3.1945,-3.1945,-3.1945,-3.1945,-3.1868,-3.1356,-3.0207,-2.9918,-2.9918,-2.9918,-2.9918,-2.789,-2.6979,-2.5863,-2.5863,-2.4813,-2.4813,-2.4369,-2.3557,-2.1772,-2.1003,-2.0333,-1.9776,-1.9042,-1.8772,-1.841,-1.7892,-1.7642,-1.6911,-1.6666,-1.5999,-1.5616,-1.541,-1.4983,-1.4883,-1.4422,-1.4216,-1.3868,-1.3868,-1.3868,-1.3172,-1.2611,-1.2533,-1.2533,-1.1929,-1.1483,-1.1145,-1.079,-1.0233,-1.0233,-0.9979,-0.9644,-0.939,-0.9111,-0.8529,-0.8479,-0.7861,-0.7783,-0.7479,-0.709,-0.709,-0.7056,-0.6179,-0.6179,-0.5925,-0.5063,-0.4179,-0.3729,-0.3625,-0.359,-0.2613,-0.1563,-0.0125,0.166,0.1903,0.5125],"hard,simple,on":[-4.4907,-4.3904,-4.3345,-4.2607,-4.2081,-4.1492,-4.0507,-3.9849,-3.9647,-3.9081,-3.8411,-3.7824,-3.7787,-3.7053,-3.6849,-3.626,-3.5592,-3.5333,-3.4822,-3.4322,-3.3972,-3.3972,-3.366,-3.3383,-3.2716,-3.2716,-3.1945,-3.1945,-3.1945,-3.1945,-3.1868,-3.1033,-2.9922,-2.9918,-2.9918,-2.8661,-2.789,-2.7265,-2.684,-2.5863,-2.4869,-2.4813,-2.4326,-2.2992,-2.2442,-2.1802,-2.1326,-2.0333,-2.0188,-1.9666,-1.9042,-1.8449,-1.7922,-1.786,-1.7333,-1.7092,-1.6666,-1.6249,-1.5895,-1.5472,-1.5011,-1.4949,-1.4422,-1.4176,-1.3868,-1.3868,-1.3279,-1.301,-1.2561,-1.2533,-1.184,-1.1418,-1.0929,-1.0433,-1.0233,-1.0133,-0.9979,-0.9644,-0.9183,-0.8763,-0.8529,-0.8479,-0.7861,-0.7861,-0.7749,-0.709,-0.6179,-0.6179,-0.5925,-0.5411,-0.5063,-0.4422,-0.3729,-0.359,-0.2613,-0.1175,-0.0125,0.1903,0.2355]};
function trivialOut(ds, ans) {
  if (ans.some(a => /^[0-9+\-]+$/.test(a))) return true;                // just adding and subtracting in order
  for (let i = 0; i < 3; i++) if (ds[i] + ds[i + 1] === 10) {            // friends of 10 side by side...
    const [x, y] = ds.filter((_, k) => k !== i && k !== i + 1);
    if (x === y || x === 0 || y === 0 || (x === 1 && y === 1)) return true; // ...and the other two cancel out
  }
  return false;
}
// true if working the answer out goes through a fraction or decimal (e.g. 1 ÷ 2 = 0.5)
function hasFraction(a) {
  let i = 0, frac = false;
  const whole = v => { if (Math.abs(v - Math.round(v)) > 1e-9) frac = true; return v; };
  const peek = () => a[i];
  function expr() { let v = term(); while (peek() === '+' || peek() === '-') { const o = a[i++]; const r = term(); v = whole(o === '+' ? v + r : v - r); } return v; }
  function term() { let v = power(); while (peek() === '*' || peek() === '/') { const o = a[i++]; const r = power(); v = whole(o === '*' ? v * r : v / r); } return v; }
  function power() { const b = root(); if (peek() === '^') { i++; return whole(Math.pow(b, power())); } return b; }
  function root() { if (peek() === '√') { i++; return whole(Math.sqrt(root())); } let v = prim(); while (peek() === '!') { i++; v = factorial(v); } return v; }
  function prim() { if (peek() === '(') { i++; const v = expr(); i++; return v; } let s = ''; while (/[0-9]/.test(peek() || '')) s += a[i++]; return Number(s); }
  try { expr(); } catch { return false; }
  return frac;
}
function difficultyScore(ds, c) {
  const m = {adv: c.ops === 'advanced', join: c.join === 'on'}, hard = c.diff === 'hard';
  const ans = allAnswers(ds, m, hard, 99); if (!ans.length) return null;
  const any = hard ? allAnswers(ds, m, false, 99).length : ans.length;
  const best = ans[0], n = ch => best.split(ch).length - 1;
  const work = n('/') + (best.includes('(') ? 0.5 : 0) + 0.3 * n('*') + 0.4 * (n('^') + n('√') + n('!'));
  return -Math.log(1 + ans.length) - 0.5 * Math.log(1 + any) + 0.35 * work - (trivialOut(ds, ans) ? 1.5 : 0)
    + (ans.every(hasFraction) ? 1 : 0) // every answer needs a fraction or decimal along the way
    + ([0.6, 0.3][ans.filter(a => !a.includes('(')).length] || 0); // no answer (or only one) works without brackets
}
function settingDifficulty(ds, c) {
  if (ds.reduce((a, b) => a + b, 0) === 10) return 1; // just add them up: as easy as it gets, on any setting
  const sc = difficultyScore(ds, c); if (sc == null) return null;
  const s = +sc.toFixed(4), R = DIFF_RANKS[[c.diff, c.ops, c.join].join()];
  const below = R.filter(x => x < s).length, upTo = R.filter(x => x <= s).length;
  return Math.max(1, Math.min(99, Math.round((below + upTo) / 2)));
}
// predicted difficulty, 1-99, the same whatever settings you play on. A carriage that needs more tricks is
// always harder: rearranging the digits costs 1, joining 1, advanced operators 1.5. Its score is the fewest
// tricks it needs plus how hard it is on that cheapest setting; TIER_RANKS holds that score at each 1% step
// across all 9,975 carriages that can be a daily.
const SETTING_COSTS = ['hard', 'easy'].flatMap(diff => ['simple', 'advanced'].flatMap(ops => ['off', 'on'].map(join =>
  ({diff, ops, join, cost: (diff === 'easy' ? 1 : 0) + (join === 'on' ? 1 : 0) + (ops === 'advanced' ? 1.5 : 0)})))).sort((a, b) => a.cost - b.cost);
const TIER_RANKS = [0.01,  0.04,  0.05,  0.07,  0.09,  0.1,  0.12,  0.14,  0.16,  0.18,  0.19,  0.21,  0.25,  0.25,  0.25,  0.28,  0.32,  0.32,  0.34,  0.35,  0.37,  0.39,  0.41,  0.43,  0.45,  0.46,  0.48,  0.5,  0.52,  0.54,  0.55,  0.57,  0.6,  0.62,  0.62,  0.64,  0.66,  0.68,  0.7,  0.71,  0.73,  0.75,  0.77,  0.79,  0.81,  0.83,  0.83,  0.86,  0.88,  0.89,  0.91,  0.93,  0.95,  0.98,  0.98,  1.02,  1.15,  1.18,  1.24,  1.28,  1.32,  1.35,  1.42,  1.5,  1.55,  1.59,  1.63,  1.66,  1.66,  1.68,  1.72,  1.73,  1.78,  1.78,  1.81,  1.82,  1.84,  1.86,  1.88,  1.89,  1.91,  1.92,  1.94,  1.95,  1.96,  1.98,  1.99,  2.05,  2.13,  2.21,  2.26,  2.31,  2.35,  2.38,  2.41,  2.43,  2.46,  2.47,  2.48];
function predictedDifficulty(ds) {
  let best = null;
  for (const c of SETTING_COSTS) {
    if (best != null && c.cost > Math.floor(best)) break;
    const p = settingDifficulty(ds, c); if (p == null) continue;
    const t = c.cost + p / 100; if (best == null || t < best) best = t;
  }
  if (best == null) return null;
  const s = +best.toFixed(4), below = TIER_RANKS.filter(x => x < s).length, upTo = TIER_RANKS.filter(x => x <= s).length;
  const pct = Math.max(1, Math.min(99, Math.round((below + upTo) / 2)));
  // shown leaning high (21–97%) until real solve times can rate puzzles: better a puzzle feels easier than it says
  return Math.round(20 + 0.78 * pct);
}
function fmtTime(ms) { const s = Math.floor(ms / 1000); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); }
function prettyExpr(s) { return s.replace(/\*/g, '×').replace(/\//g, '÷').replace(/-/g, '−').replace(/([+−×÷])/g, ' $1 '); }

if (typeof module !== 'undefined') { module.exports = {allAnswers, solve, solveOrdered, evaluate, dailyDigits, dayNumber, sydneyDate, MODES, prettyExpr}; }
