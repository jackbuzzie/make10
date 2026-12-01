const {score}=require('./difficulty-score.js'); const {solve}=require('./difficulty-load.js');
const [diff,ops,join]=process.argv[2].split(','); const c={diff,ops,join};
const m={adv:ops==='advanced',join:join==='on'}, s=[];
const N=ops==='advanced'?1500:3334; for(let k=0;k<N;k++){const i=ops==='advanced'?(k*6007)%10000:k*3; const d=String(i).padStart(4,'0').split('').map(Number); if(!solve(d,m,diff==='hard'))continue; s.push(+score(d,c).toFixed(4));}
s.sort((a,b)=>a-b); const ranks=[]; for(let p=1;p<100;p++) ranks.push(s[Math.min(s.length-1,Math.floor(p/100*s.length))]);
require('fs').writeFileSync(process.argv[2]+'.json',JSON.stringify({n:s.length,ranks}));
