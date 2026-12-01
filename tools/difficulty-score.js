// per-setting score, straight from index.html (fewer answers, more ÷ × ( ) / advanced operators,
// and needing fractions along the way = harder)
const {difficultyScore} = require('./difficulty-load.js');
module.exports = {score: difficultyScore};
