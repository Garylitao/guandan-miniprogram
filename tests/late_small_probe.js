/**
 * 「大牌冲光、剩一堆小单张走不掉」探针
 *
 * 用户的反馈（2026-10-17）：
 *   "每次很快把自己大牌全部冲完，然后剩一手小牌单张很小的单张。然后走不掉了。"
 *
 * 要量三件事：
 *   ① 末游（最后走的那个人）手里剩的牌是什么构成 —— 小单张占多少
 *   ② 每局前 3 墩里，各家甩掉了多少"控制牌"（王 / 级牌 / A）
 *   ③ 有多少局出现"手上只剩 <=10 的单张、且没有一张能拿回出牌权的牌"
 *
 * 用法：node tests/late_small_probe.js [局数]
 */
'use strict';
var path = require('path');
var MP = path.join(__dirname, '..', 'miniprogram');
var E = require(path.join(MP, 'core', 'engine.js'));
var AI = require(path.join(MP, 'core', 'ai.js'));
var R = require(path.join(MP, 'core', 'rules.js'));

var GAMES = parseInt(process.argv[2] || '80', 10);
var LEVEL = 5;

function mkRand(seed) { var n = seed; return function () { n = (n * 1103515245 + 12345) % 2147483648; return n / 2147483648; }; }

/** 这些牌算"控制牌"：王、级牌、A、2 —— 能直接把出牌权抢回来的东西 */
function isControl(c, level) {
  var v = (typeof c.v === 'number' ? c.v : c.r);
  if (c.r >= 16) return true;              // 大小王
  if (c.r === level) return true;          // 级牌
  if (c.r === 14 || c.r === 15) return true; // A / 2
  return false;
}
function isSmall(c, level) {
  var v = (typeof c.v === 'number' ? c.v : c.r);
  return c.r <= 10 && c.r !== level;
}

var stat = {
  games: 0,
  lastSeatSmallSingles: [],   // 末游手上 ≤10 的孤立单张数
  lastSeatHandSize: [],
  lastSeatNoControl: 0,       // 末游手上一张控制牌都没有的局数
  lastSeatOnlySmall: 0,       // 末游手上全是 ≤10 的小牌（没有任何一张大于 10）
  earlyControl: [],           // 每局前 3 墩甩掉的控制牌数（四家合计）
  totalControl: []
};

for (var g = 0; g < GAMES; g++) {
  var game = new E.Game({ level: LEVEL, rand: mkRand(1000 + g * 7919), tribute: false });
  var controlSpent = 0, trickCount = 0, lastTrick = -1;
  var guard = 0;
  while (!game.over && guard++ < 4000) {
    var seat = game.turn;
    var snap = game.snapshot(seat);
    var sug = null;
    try { sug = AI.suggest(snap, seat, { mc: false }); } catch (e) { sug = null; }
    var opt = sug && sug.options && sug.options.length ? sug.options[0] : null;
    if (opt && !opt.isPass) {
      var cardsToPlay = (opt.option && opt.option.cards) || opt.cards || [];
      // 记控制牌消耗（只看前 3 墩）
      if (trickCount < 3) {
        for (var q = 0; q < cardsToPlay.length; q++) if (isControl(cardsToPlay[q], LEVEL)) controlSpent++;
      }
      var r = game.play(seat, cardsToPlay);
      if (!r || !r.ok) {
        // 合法兜底：随便出一张最小的
        var h = game.hands[seat].slice().sort(function (a, b) { return a.r - b.r; });
        if (h.length) game.play(seat, [h[0]]); else game.pass(seat);
      }
    } else {
      game.pass(seat);
    }
    if (game.trick !== lastTrick) { lastTrick = game.trick; trickCount++; }
  }
  if (!game.over) continue;
  stat.games++;
  stat.earlyControl.push(controlSpent);

  // 末游 = 最后一个走的人，手上还有牌
  var order = game.finishOrder || [];
  var lastSeat = -1;
  for (var s = 0; s < 4; s++) if (order.indexOf(s) < 0) lastSeat = s;
  if (lastSeat < 0) continue;
  var hand = game.hands[lastSeat] || [];
  stat.lastSeatHandSize.push(hand.length);

  // 用小单张的定义：<=10 且拆牌后是孤立的单张
  var dec = null;
  try { dec = AI.decompose ? AI.decompose(hand, LEVEL) : null; } catch (e) { dec = null; }
  var smallSingles = 0, controls = 0, allSmall = true;
  if (dec && dec.groups) {
    for (var i = 0; i < dec.groups.length; i++) {
      var grp = dec.groups[i];
      if (grp.type === 'single' && grp.ranks[0] <= 10 && grp.ranks[0] !== LEVEL) smallSingles++;
      for (var j = 0; j < grp.cards.length; j++) if (isControl(grp.cards[j], LEVEL)) controls++;
    }
  } else {
    for (var k = 0; k < hand.length; k++) if (isSmall(hand[k], LEVEL)) smallSingles++;
  }
  for (var m = 0; m < hand.length; m++) if (!isSmall(hand[m], LEVEL)) allSmall = false;
  stat.lastSeatSmallSingles.push(smallSingles);
  if (controls === 0) stat.lastSeatNoControl++;
  if (allSmall && hand.length > 0) stat.lastSeatOnlySmall++;
  stat.totalControl.push(controls);
}

function avg(a) { if (!a.length) return 0; var s = 0; for (var i = 0; i < a.length; i++) s += a[i]; return s / a.length; }
function sum(a) { var s = 0; for (var i = 0; i < a.length; i++) s += a[i]; return s; }
function pct(n, d) { return d ? (100 * n / d).toFixed(1) + '%' : '-'; }

console.log('=== 「大牌冲光、剩小单张走不掉」探针 ===');
console.log('局数 ' + stat.games + '（级牌 ' + LEVEL + '）\n');
console.log('① 末游手上剩 ' + avg(stat.lastSeatHandSize).toFixed(1) + ' 张（平均）');
console.log('   其中"孤立小单张(≤10)"平均 ' + avg(stat.lastSeatSmallSingles).toFixed(2) + ' 张，累计 ' + sum(stat.lastSeatSmallSingles) + ' 张');
console.log('   末游手上**一张控制牌都没有**（无王/级牌/A/2）：' + stat.lastSeatNoControl + ' 局 = ' + pct(stat.lastSeatNoControl, stat.games));
console.log('   末游手上**全是 ≤10 的小牌**：' + stat.lastSeatOnlySmall + ' 局 = ' + pct(stat.lastSeatOnlySmall, stat.games) + '  ← 这就是"走不掉"');
console.log('\n② 每局前 3 墩甩掉的控制牌（四家合计）：平均 ' + avg(stat.earlyControl).toFixed(2) + ' 张');
console.log('   （一副 108 张里控制牌共约 26 张：8 王 + 8 级牌 + 8 A + 8 张 2，被两家对半分 → 每家约 13 张）');
console.log('\n③ 末游剩牌里控制牌平均 ' + avg(stat.totalControl).toFixed(2) + ' 张');
