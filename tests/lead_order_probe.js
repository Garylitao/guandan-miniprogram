/**
 * 「出牌顺序」探针：先出小的？大牌烂在手里？
 *
 * 用户反馈（2026-10-17）：
 *   "出牌逻辑也是先出小的然后剩大的，我怎么感觉你每次是把最小的放在后面，
 *    这样很被动就烂在手里了。"
 *
 * 量四件事：
 *   ① 每墩"首出"的牌值随墩号怎么变化（升 = 先出小的；降 = 先出大的）
 *   ② 座位 0（AI）打出的牌里，小牌（≤7）占多少
 *   ③ 一局结束时，各家的最大剩牌 / 小牌占比
 *   ④ 末游剩下的牌是"大"还是"小"
 *
 * 用法：node tests/lead_order_probe.js [局数]
 */
'use strict';
var path = require('path');
var MP = path.join(__dirname, '..', 'miniprogram');
var E = require(path.join(MP, 'core', 'engine.js'));
var AI = require(path.join(MP, 'core', 'ai.js'));

var GAMES = parseInt(process.argv[2] || '40', 10);
var LEVEL = 5;
function mkRand(seed) { var n = seed; return function () { n = (n * 1103515245 + 12345) % 2147483648; return n / 2147483648; }; }
function val(c) { return typeof c.v === 'number' ? c.v : c.r; }

var leadsByTrick = [];       // 每局：[第1墩首出值, 第2墩首出值, ...]
var smallRate = [];          // 座位0 打出的牌里 ≤7 的占比
var lastHands = [];          // 末游剩牌里的最大点数
var stuckSmall = 0, stuckBig = 0, games = 0;

for (var g = 0; g < GAMES; g++) {
  var game = new E.Game({ level: LEVEL, rand: mkRand(5000 + g * 6151), tribute: false });
  var leads = [], guard = 0, myPlayed = [], mySmall = 0;
  while (!game.over && guard++ < 4000) {
    var seat = game.turn;
    var leading = !game.table.bestMove;
    var snap = game.snapshot(seat);
    var sug = null;
    try { sug = AI.suggest(snap, seat, { mc: false }); } catch (e) { sug = null; }
    var opt = sug && sug.options && sug.options[0] ? sug.options[0] : null;
    var cards = opt && !opt.isPass ? ((opt.option && opt.option.cards) || []) : [];
    if (leading && cards.length) {
      // 首出的"牌值"取这手最大的那张 —— 一手牌的分量看它
      var mv = 0;
      for (var q = 0; q < cards.length; q++) if (val(cards[q]) > mv) mv = val(cards[q]);
      leads.push(mv);
    }
    if (seat === 0 && cards.length) {
      for (var w = 0; w < cards.length; w++) { myPlayed.push(val(cards[w])); if (val(cards[w]) <= 7) mySmall++; }
    }
    if (cards.length) {
      var r = game.play(seat, cards);
      if (!r || !r.ok) { var h = game.hands[seat].slice().sort(function (a, b) { return a.r - b.r; }); if (h.length) game.play(seat, [h[0]]); else game.pass(seat); }
    } else {
      game.pass(seat);
    }
  }
  if (!game.over) continue;
  games++;
  leadsByTrick.push(leads);
  if (myPlayed.length) smallRate.push(mySmall / myPlayed.length);
  var order = game.finishOrder || [];
  var lastSeat = -1;
  for (var s = 0; s < 4; s++) if (order.indexOf(s) < 0) lastSeat = s;
  if (lastSeat < 0) continue;
  var hh = game.hands[lastSeat] || [];
  if (!hh.length) continue;
  var mx = 0, anySmall = false;
  for (var k = 0; k < hh.length; k++) { if (val(hh[k]) > mx) mx = val(hh[k]); if (val(hh[k]) <= 10) anySmall = true; }
  lastHands.push(mx);
  if (!anySmall) stuckBig++; else stuckSmall++;
}

function avg(a) { if (!a.length) return 0; var t = 0; for (var i = 0; i < a.length; i++) t += a[i]; return t / a.length; }
function pct(n, d) { return d ? (100 * n / d).toFixed(1) + '%' : '-'; }

console.log('=== 「出牌顺序」探针 ===');
console.log('局数 ' + games + '（级牌 ' + LEVEL + '）\n');

// ① 第 1~6 墩的首出值
var byTrick = [];
for (var t = 0; t < 8; t++) {
  var vals = [];
  for (var gi = 0; gi < leadsByTrick.length; gi++) if (leadsByTrick[gi][t] !== undefined) vals.push(leadsByTrick[gi][t]);
  if (vals.length) byTrick.push({ t: t + 1, n: vals.length, avg: avg(vals) });
}
console.log('① 每墩首出的最大牌值（越大越说明"先出大牌"）：');
byTrick.forEach(function (b) {
  var bar = '█'.repeat(Math.max(1, Math.round(b.avg)));
  console.log('   第 ' + String(b.t).padStart(2) + ' 墩  均值 ' + b.avg.toFixed(1).padStart(5) + '  ' + bar);
});
var firstAvg = byTrick.length ? byTrick[0].avg : 0;
var laterAvg = byTrick.length > 3 ? avg(byTrick.slice(3).map(function (b) { return b.avg; })) : 0;
console.log('\n   开局首出均值 ' + firstAvg.toFixed(1) + ' → 第 4 墩以后均值 ' + laterAvg.toFixed(1) +
  (laterAvg < firstAvg - 0.5 ? '   ← 先出大的、后出小的 ✗' : laterAvg > firstAvg + 0.5 ? '   ← 先出小的、后出大的（用户观感）' : '   ← 基本持平'));

console.log('\n② 座位 0 打出的牌里小牌(≤7)占比：' + (avg(smallRate) * 100).toFixed(1) + '%');
console.log('\n③ 末游剩牌里最大点数：平均 ' + avg(lastHands).toFixed(1) + '（王/级牌约 15~17）');
console.log('   末游手上**没有一张小牌**（全是大牌）：' + stuckBig + ' 局 = ' + pct(stuckBig, games) + '  ← "大牌烂在手里"');
console.log('   末游手上还有小牌：' + stuckSmall + ' 局 = ' + pct(stuckSmall, games));
