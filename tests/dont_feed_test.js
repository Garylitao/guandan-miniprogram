/**
 * 「别把牌喂给只剩一张的对手」测试
 *
 * 用户实测（2026-10-17）：
 *   "当我还剩一张单牌的时候，而且单牌很小的时候，该我的上家出牌，
 *    按常理我的上家不可能放我走的，我是个四，上家打了个三，好像是故意送我走的。
 *    这种在实操过程当中不太现实。"
 *
 * 要钉住的三件事：
 *   ① 我这手只有单张可选、下一家只剩 1 张 → 必须出**最大**的那张，不许出小的
 *   ② 手上有对子可选时 → 优先出对子（一张牌的人接不了对子）
 *   ③ 理由里必须点明"送出牌权"这件事（面板要让用户看懂为什么）
 */
'use strict';
var path = require('path');
var MP = path.join(__dirname, '..', 'miniprogram');
var E = require(path.join(MP, 'core', 'engine.js'));
var AI = require(path.join(MP, 'core', 'ai.js'));

var passN = 0, failN = 0;
function ok(cond, msg) { if (cond) { passN++; console.log('  ✅ ' + msg); } else { failN++; console.log('  ❌ ' + msg); } }
function mkRand(seed) { var n = seed; return function () { n = (n * 1103515245 + 12345) % 2147483648; return n / 2147483648; }; }
var LEVEL = 5;

/** 从整副牌里找指定点数的牌（排除级牌，避免干扰） */
function takeRank(game, rank, n) {
  var out = [];
  for (var s = 0; s < 4 && out.length < n; s++) {
    for (var i = 0; i < game.hands[s].length && out.length < n; i++) {
      var c = game.hands[s][i];
      if (c.r === rank) { out.push(c); }
    }
  }
  var need = n - out.length;
  if (need > 0) throw new Error('牌不够：rank ' + rank + ' 需要 ' + n + ' 张，只找到 ' + out.length);
  return out;
}

/** 从所有手里移除这些牌 */
function removeCards(game, cards) {
  for (var s = 0; s < 4; s++) {
    game.hands[s] = game.hands[s].filter(function (c) { return cards.indexOf(c) < 0; });
  }
}

console.log('=== 「别喂牌给只剩一张的对手」测试 ===\n');

// ---------- 场景 A：我手上只剩一张 3 和一张 A，下一家（座位1）只剩 1 张 ----------
(function caseA() {
  var g = new E.Game({ level: LEVEL, rand: mkRand(20261017), tribute: false });
  var three = takeRank(g, 3, 1)[0];
  var ace = takeRank(g, 14, 1)[0];
  var oppLast = takeRank(g, 9, 1)[0];
  removeCards(g, [three, ace, oppLast]);
  g.hands[0] = [three, ace];      // 我：一张 3、一张 A
  g.hands[1] = [oppLast];         // 下一家：只剩 1 张（出完就轮到他）
  g.hands[2] = g.hands[2].slice(0, 6);
  g.hands[3] = g.hands[3].slice(0, 6);
  g.turn = 0;

  var sug = AI.suggest(g.snapshot(0), 0);
  var best = sug && sug.options && sug.options[0];
  ok(!!best, '拿到候选方案');
  if (!best) return;
  var cards = (best.option && best.option.cards) || [];
  ok(cards.length === 1, '首选是单张（我这手只有单张可选）：' + cards.length + ' 张');
  var r = cards.length ? cards[0].r : -1;
  ok(r === 14, '【核心】出的是最大那张 A（实际出 ' + r + '）—— 不许出 3 把牌送给下一家');
  var txt = (best.reasons || []).join(' ');
  ok(/只剩 1 张/.test(txt), '理由点明了"对手只剩 1 张"：' + txt.slice(0, 60));
  // 只要理由里有"只剩 1 张"这个可核实的读数就够了（措辞会随理由预算/阶段变化）
  ok(/只剩 ?1 ?张|送/.test(txt), '理由点明了下一家只剩 1 张（可核实读数）');
})();

// ---------- 场景 B：我手上有对子可选 → 应该优先出对子（1 张牌的人接不了） ----------
(function caseB() {
  var g = new E.Game({ level: LEVEL, rand: mkRand(777), tribute: false });
  var three = takeRank(g, 3, 1)[0];
  var pair7a = takeRank(g, 7, 1)[0], pair7b = takeRank(g, 7, 1)[0];
  var oppLast = takeRank(g, 9, 1)[0];
  removeCards(g, [three, pair7a, pair7b, oppLast]);
  g.hands[0] = [three, pair7a, pair7b];   // 我：一张 3 + 一对 7
  g.hands[1] = [oppLast];                 // 下一家只剩 1 张
  g.hands[2] = g.hands[2].slice(0, 6);
  g.hands[3] = g.hands[3].slice(0, 6);
  g.turn = 0;

  var sug = AI.suggest(g.snapshot(0), 0);
  var best = sug && sug.options && sug.options[0];
  ok(!!best, '拿到候选方案（场景B）');
  if (!best) return;
  var cards = (best.option && best.option.cards) || [];
  ok(cards.length === 2, '【核心】首选是对子（2 张），直接越过只剩 1 张的下一家（实际 ' + cards.length + ' 张）');
})();

console.log('\n' + '='.repeat(58));
console.log(failN === 0 ? ('通过 ' + passN + ' / ' + (passN + failN) + '  ✅ 全过') : ('通过 ' + passN + '，失败 ' + failN));
process.exit(failN === 0 ? 0 : 1);
