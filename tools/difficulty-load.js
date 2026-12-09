global.matchMedia=()=>({matches:false});
// engine.js is plain browser code with a module.exports line at the end
const fs=require('fs');const js=fs.readFileSync(require('path').join(__dirname, '..', 'engine.js'),'utf8');
module.exports = new Function(js + '; return {allAnswers, solve, trivialOut, dailyDigits, predictedDifficulty, settingDifficulty, difficultyScore, hasFraction};')();
