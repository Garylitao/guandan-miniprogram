
/** 对局基准测试：推演版(MC) vs 启发式版，同一副牌两边各打一次，看队伍升级收益 */
'use strict';
var path = require('path'); var MP = path.join(__dirname, '..', 'miniprogram');
var E = require(path.join(MP, 'core', 'engine.js'));
var AI = require(path.join(MP, 'core', 'ai.js'));
var S = require(path.join(MP, 'core', 'solver.js'));

function mkRand(seed) { var n = seed; return function () { n = (n * 1103515245 + 12345) % 2147483648; return n / 2147483648; }; }

var GAMES = Number(process.argv[2] || 40);
var mcTeam = 0, mcStep = 0, heurStep = 0, mcHead = 0, heurHead = 0, mcDouble = 0, deals = 0;
var t0 = Date.now();
for (var g = 0; g < GAMES; g++) {
  for (var swap = 0; swap < 2; swap++) {          // 同一副牌，换边各打一次，抵消座位偏差
    var mcSide = swap === 0 ? 0 : 1;
    var rand = mkRand(1000 + g * 7);
    var game = new E.Game({ level: 2, rand: rand, tribute: false });
    var guard = 0;
    while (!game.over && guard++ < 900) {
      var s = game.turn;
      var isMC = (s % 2) === mcSide;
      var mv = AI.aiMove(game.snapshot(s), 'hard', rand, isMC ? { mc: true, trials: 40, budgetMs: 400 } : { mc: false });
      var r = (!mv || mv.pass) ? game.pass(s) : game.play(s, mv.cards, mv.info);
      if (!r || r.ok === false) { r = game.pass(s); if (!r || r.ok === false) break; }
    }
    if (!game.result) continue;
    var res = game.result;
    deals++;
    var stepForMC = (res.headTeam === mcSide) ? res.step : 0;
    var stepForHeur = (res.headTeam === mcSide) ? 0 : (res.step || 0);
    mcStep += stepForMC; heurStep += stepForHeur;
    if (res.headTeam === mcSide) { mcHead++; if (res.step === 3) mcDouble++; } else { heurHead++; }
  }
}
var el = (Date.now() - t0) / 1000;
console.log('\n=== 推演版(MC) vs 启发式版 对局基准 ===');
console.log('  对局副数        : ' + deals + '  (耗时 ' + el.toFixed(1) + 's, ' + (el / deals * 1000).toFixed(0) + 'ms/副)');
console.log('  推演版 队伍升级 : ' + mcStep + ' 级   (平均 ' + (mcStep / deals).toFixed(2) + ' 级/副)');
console.log('  启发式 队伍升级 : ' + heurStep + ' 级   (平均 ' + (heurStep / deals).toFixed(2) + ' 级/副)');
console.log('  推演版 头游率   : ' + (mcHead / deals * 100).toFixed(1) + '%   双上率 ' + (mcDouble / deals * 100).toFixed(1) + '%');
console.log('  启发式 头游率   : ' + (heurHead / deals * 100).toFixed(1) + '%');
console.log('  → 推演版相对提升: ' + ((mcStep - heurStep) / Math.max(1, heurStep) * 100).toFixed(1) + '%');
