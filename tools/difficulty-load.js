global.matchMedia=()=>({matches:false});
const fs=require('fs');const src=fs.readFileSync(require('path').join(__dirname, '..', 'index.html'),'utf8');const js=src.slice(src.indexOf('<script>')+8);
module.exports = new Function(js.slice(0,js.indexOf('// ui')) + '; return {allAnswers, solve, trivialOut, dailyDigits, predictedDifficulty, settingDifficulty, difficultyScore, hasFraction};')();
