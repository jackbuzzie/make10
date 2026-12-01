const L = require('./difficulty-load.js');
// tricks a carriage needs: rearranging 1, joining 1, advanced operators 1.5
const SETTINGS = [];
for (const diff of ['hard','easy']) for (const ops of ['simple','advanced']) for (const join of ['off','on'])
  SETTINGS.push({diff, ops, join, cost: (diff==='easy'?1:0) + (join==='on'?1:0) + (ops==='advanced'?1.5:0)});
SETTINGS.sort((a,b)=>a.cost-b.cost);
function total(ds) {
  let best = null;
  for (const c of SETTINGS) {
    if (best != null && c.cost > Math.floor(best)) break;
    const p = L.settingDifficulty(ds, c); if (p == null) continue;
    const t = c.cost + p / 100;
    if (best == null || t < best) best = t;
  }
  return best;
}
module.exports = {total};
if (require.main === module) {
  const [a, b] = process.argv.slice(2).map(Number), out = [];
  for (let i = a; i < b; i++) { const d = String(i).padStart(4,'0').split('').map(Number); if (!L.solve(d, {adv:true, join:true}, false)) continue; out.push(+total(d).toFixed(4)); }
  require('fs').writeFileSync(`tier_${a}.json`, JSON.stringify(out));
}
