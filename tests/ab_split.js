
/** 配对镜像 A/B：同一副牌换边各打一次，输出每个 seed 的净差（新版 - 旧版） */
'use strict';
var path = require('path');
var MP = path.join(__dirname, '..', 'miniprogram');
var E = require(path.join(MP, 'core/engine.js'));
var NEWAI = require(path.join(MP, 'core/ai.js'));
var OLDAI = require(path.join(__dirname, '_baseline_core2/ai.js'));
var fs = require('fs');

var start = Number(process.argv[2] || 0);
var count = Number(process.argv[3] || 50);
var outPath = process.argv[4] || '/tmp/ab_out.jsonl';

function mkRand(s) { var n = s | 0; return function () { n = (n * 1103515245 + 12345) % 2147483648; return n / 2147483648; }; }

function playDeal(seed, newSide) {
  var rand = mkRand(seed * 7919 + 13);
  var game = new E.Game({ level: 2, rand: rand, tribute: (seed % 3 === 2) });
  var guard = 0;
  while (!game.over && guard++ < 900) {
    var s = game.turn;
    var AI = (s % 2) === newSide ? NEWAI : OLDAI;
    var mv = AI.aiMove(game.snapshot(s), 'hard', rand, { mc: false });
    var r = (!mv || mv.pass) ? game.pass(s) : game.play(s, mv.cards, mv.info);
    if (!r || r.ok === false) { r = game.pass(s); if (!r || r.ok === false) return null; }
  }
  return game.result || null;
}

var rows = [];
for (var i = 0; i < count; i++) {
  var seed = start + i;
  var newT = 0, oldT = 0, okDeal = true;
  for (var side = 0; side < 2; side++) {
    var res = playDeal(seed, side);
    if (!res) { okDeal = false; break; }
    if (res.headTeam === side) newT += res.step; else oldT += res.step;
  }
  if (!okDeal) continue;
  rows.push({ seed: seed, d: newT - oldT, new: newT, old: oldT });
}
fs.appendFileSync(outPath, rows.map(function (r) { return JSON.stringify(r); }).join('\n') + (rows.length ? '\n' : ''));
console.log('shard ' + start + '+' + count + ' → ' + rows.length + ' 对');
