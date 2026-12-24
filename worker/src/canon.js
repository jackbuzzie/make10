// Answer rarity: turn an answer into a key where rearrangements of the same sum or
// product match, e.g. 2+8 = 8+2, (1+9)×1 = 1×(9+1), 9−(3−4) = 9+4−3.
// Answers arrive as tile indices and operators ('0+1*(2-3)'); digits are joined into
// numbers the same way the game does.

export function tokensFrom(answer, digits) {
  if (typeof answer !== 'string' || answer.length > 40 || !/^[0-3+\-*/^r!()]+$/.test(answer)) return null;
  return [...answer].map(c => /[0-3]/.test(c) ? {t: 'd', i: +c, v: digits[+c]} : {t: 'o', v: c});
}

function parse(tokens) {
  const items = [];
  for (const tk of tokens) {
    const last = items[items.length - 1];
    if (tk.t === 'd' && last && last.t === 'n') { last.s += tk.v; continue; }
    if (last && ((tk.t === 'd' && last.v === ')') || ((tk.v === '(' || tk.v === 'r') && (last.t === 'n' || last.v === ')' || last.v === '!')))) items.push({t: 'o', v: '*'}); // like a calculator: 3(6), 3√4 multiply
    items.push(tk.t === 'd' ? {t: 'n', s: String(tk.v)} : tk);
  }
  let pos = 0;
  const peek = () => items[pos], is = v => peek() && peek().t === 'o' && peek().v === v;
  function expr() {
    let n = term();
    while (is('+') || is('-')) { const o = items[pos++].v; n = {op: o, a: n, b: term()}; }
    return n;
  }
  function term() {
    let n = neg();
    while (is('*') || is('/')) { const o = items[pos++].v; n = {op: o, a: n, b: neg()}; }
    return n;
  }
  function neg() { if (is('-')) { pos++; return {op: 'neg', a: neg()}; } return power(); }
  function power() {
    const b = root();
    if (is('^')) { pos++; return {op: '^', a: b, b: power()}; }
    return b;
  }
  function root() {
    if (is('r')) { pos++; return {op: 'r', a: root()}; }
    let n = primary();
    while (is('!')) { pos++; n = {op: '!', a: n}; }
    return n;
  }
  function primary() {
    const x = items[pos++];
    if (!x) throw new Error('bad');
    if (x.t === 'n') return {num: String(Number(x.s))};
    if (x.v === '(') { const n = expr(); if (!is(')')) throw new Error('bad'); pos++; return n; }
    throw new Error('bad');
  }
  const n = expr();
  if (pos !== items.length) throw new Error('bad');
  return n;
}

// flatten a chain of + and − (or × and ÷) into signed parts, then sort them
// × 1, ÷ 1 and ^ 1 change nothing, as in the answer list: (2 − 1) × 3 + 7 is the same answer as (2 − 1) × (3 + 7)
function val(n) {
  if (n.num != null) return Number(n.num);
  const a = n.a && val(n.a), b = n.b && val(n.b);
  switch (n.op) {
    case '+': return a + b; case '-': return a - b; case '*': return a * b; case '/': return a / b; case 'neg': return -a;
    case '^': return Math.pow(a, b); case 'r': return Math.sqrt(a);
    default: { const r = Math.round(a); if (r > 170) return Infinity; let f = 1; for (let k = 2; k <= r; k++) f *= k; return f; }
  }
}
const isOne = n => Math.abs(val(n) - 1) < 1e-9;
function factors(n) { // a product's parts (÷ parts with sign false), leaving out any that are 1
  const out = [];
  (function walk(x, sign) { if (x.op === '*') { walk(x.a, sign); walk(x.b, sign); } else if (x.op === '/') { walk(x.a, sign); walk(x.b, !sign); } else out.push({n: x, sign}); })(n, true);
  const rest = out.filter(p => !isOne(p.n));
  return rest.length ? rest : out;
}
function plain(n) { // drop ^ 1, and a product that's one part times 1s
  for (;;) {
    if (n.op === '^' && isOne(n.b)) { n = n.a; continue; }
    if (n.op === '*' || n.op === '/') { const f = factors(n); if (f.length === 1 && f[0].sign) { n = f[0].n; continue; } }
    return n;
  }
}
function chain(n, ops, sign, out) {
  n = plain(n);
  if (n.op === 'neg' && ops === '+-') chain(n.a, ops, !sign, out); // −x + 4 is the same answer as 4 − x
  else if (n.op === ops[0]) { chain(n.a, ops, sign, out); chain(n.b, ops, sign, out); }
  else if (n.op === ops[1]) { chain(n.a, ops, sign, out); chain(n.b, ops, !sign, out); }
  else if (ops === '+-' && (n.op === '*' || n.op === '/')) { const p = prodKey(n); out.push((sign !== p.neg ? '' : '~') + p.k); } // a − b × (c − d) = a + b × (d − c)
  else out.push((sign ? '' : '~') + key(n));
  return out;
}
function prodKey(n) {
  // a product or quotient; √a × √b and √a ÷ √b count as √(a × b) and √(a ÷ b) (the same answer by the rules of roots)
  const parts = []; let neg = false;
  // a bracketed sum in a product is written whichever way round sorts first; the sign that carries is handed to the sum around it
  parts.push(...factors(n));
  const roots = parts.filter(p => p.n.op === 'r'), out = parts.filter(p => p.n.op !== 'r').map(p => {
    if (!['+', '-', 'neg'].includes(p.n.op)) return (p.sign ? '' : '~') + key(p.n);
    const a = '[' + chain(p.n, '+-', true, []).sort().join(',') + ']', b = '[' + chain(p.n, '+-', false, []).sort().join(',') + ']';
    if (b < a) neg = !neg;
    return (p.sign ? '' : '~') + (b < a ? b : a);
  });
  if (roots.length > 1) { const inner = []; roots.forEach(p => chain(p.n.a, '*/', p.sign, inner)); out.push('r(' + (inner.length === 1 && inner[0][0] !== '~' ? inner[0] : '{' + inner.sort().join(',') + '}') + ')'); }
  else roots.forEach(p => out.push((p.sign ? '' : '~') + key(p.n)));
  return {k: out.length === 1 && out[0][0] !== '~' ? out[0] : '{' + out.sort().join(',') + '}', neg};
}
function key(n) {
  n = plain(n);
  if (n.num != null) return n.num;
  if (n.op === '+' || n.op === '-' || n.op === 'neg') return '[' + chain(n, '+-', true, []).sort().join(',') + ']';
  if (n.op === '*' || n.op === '/') { const p = prodKey(n); return p.neg ? '[~' + p.k + ']' : p.k; }
  if (n.op === '^') return 'p(' + key(n.a) + ',' + key(n.b) + ')';
  if (n.op === 'r') return 'r(' + key(n.a) + ')';
  return 'f(' + key(n.a) + ')';
}

export function canonical(tokens) {
  try { return key(parse(tokens)); } catch { return null; }
}
