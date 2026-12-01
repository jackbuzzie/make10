const {allAnswers, trivialOut} = require('./difficulty-load.js');
// per-setting score: fewer answers, and answers needing ÷ × ( ) or advanced operators, = harder
function score(ds, c) {
  const m = {adv: c.ops === 'advanced', join: c.join === 'on'}, hard = c.diff === 'hard';
  const ans = allAnswers(ds, m, hard, 99); if (!ans.length) return null;
  const any = hard ? allAnswers(ds, m, false, 99).length : ans.length;
  const best = ans[0], n = ch => best.split(ch).length - 1;
  const work = n('/') + (best.includes('(') ? 0.5 : 0) + 0.3 * n('*') + 0.4 * (n('^') + n('√') + n('!'));
  return -Math.log(1 + ans.length) - 0.5 * Math.log(1 + any) + 0.35 * work - (trivialOut(ds, ans) ? 1.5 : 0);
}
module.exports = {score};
