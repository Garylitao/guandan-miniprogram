/**
 * 逢人配（红心级牌）用法探针 —— 检验"配牌的分配是否真的在减少手数"
 *
 * 用户观点：掼蛋首先是减少手数；现在红心配的用法不科学。
 *
 * 怎么量化：配牌（万能牌）可以当**任何**非王点数用。
 * 那就穷举它当 2~14 的每一种可能，各自做一次 decompose（拆牌），
 * 取手数最少的那个 —— 这就是"配牌用得最好的情况"。
 * 再和引擎当前 decompose 的结果比：
 *   engine 手数 > optimal 手数  →  引擎把配牌用亏了，白白多出几手。
 *
 * 另统计实战里配牌被当什么打掉了（单张/对子=亏，炸弹/连续型=值）。
 *
 * 跑：node tests/wild_usage_probe.js [局数]
 */
'use strict';
var path = require('path');
var MP = path.join(__dirname, '..', 'miniprogram');
var E = require(path.join(MP, 'core', 'engine.js'));
var AI = require(path.join(MP, 'core', 'ai.js'));
var C = require(path.join(MP, 'core', 'cards.js'));

function mkRand(seed) { var n = seed; return function () { n = (n * 1103515245 + 12345) % 2147483648; return n / 2147483648; }; }

var GAMES = Number(process.argv[2] || 200);

// 引擎的拆牌（内部会自己安排配牌）
var decompose = AI.decompose || AI._decompose;
if (!decompose) {
  // 从导出里找
  Object.keys(AI).forEach(function (k) { if (/decomp/i.test(k)) decompose = AI[k]; });
}
if (!decompose) { console.log('拿不到 decompose，无法测量'); process.exit(1); }

var handsWithWild = 0, gapTotal = 0, gapHands = 0, worst = [];
var usedAsSingle = 0, usedAsPair = 0, usedAsBomb = 0, usedAsChain = 0, playedWild = 0;

for (var g = 0; g < GAMES; g++) {
  var rand = mkRand(31000 + g * 17);
  var game = new E.Game({ level: 2 + (g % 5), rand: rand, tribute: false });
  var level = game.level;

  for (var seat = 0; seat < 4; seat++) {
    var hand = game.hands[seat].slice();
    var wilds = hand.filter(function (c) { return C.isWild(c, level); });
    if (!wilds.length || hand.length < 6) continue;
    handsWithWild++;

    var base = decompose(hand, level);
    var engineTurns = base.turns;

    // 穷举：把每张配牌换成某个点数 + 非红桃花色（这样它不再被当万能牌）
    var best = engineTurns;
    var RANKS = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14];
    function materialize(assign) {
      var out = hand.filter(function (c) { return !C.isWild(c, level); });
      for (var i = 0; i < assign.length; i++) out.push({ r: assign[i], s: 2, id: 'fake' + i });
      return out;
    }
    if (wilds.length === 1) {
      for (var r1 = 0; r1 < RANKS.length; r1++) {
        var t1 = decompose(materialize([RANKS[r1]]), level).turns;
        if (t1 < best) best = t1;
      }
    } else {
      for (var a = 0; a < RANKS.length; a++) {
        for (var b = 0; b < RANKS.length; b++) {
          var t2 = decompose(materialize([RANKS[a], RANKS[b]]), level).turns;
          if (t2 < best) best = t2;
        }
      }
    }
    var gap = engineTurns - best;
    if (gap > 0) {
      gapHands++; gapTotal += gap;
      if (worst.length < 5) worst.push({ level: level, 张数: hand.length, 配牌: wilds.length, 引擎手数: engineTurns, 最优手数: best, 亏: gap });
    }
  }

  // 实战里配牌被当什么打掉
  var guard = 0;
  while (!game.over && guard++ < 400) {
    var s = game.turn;
    var mv;
    try { mv = AI.aiMove(game.snapshot(s), 'hard', rand, { mc: false }); } catch (e) { break; }
    if (mv && mv.cards && mv.cards.length) {
      var hasWild = mv.cards.some(function (c) { return C.isWild(c, game.level); });
      if (hasWild) {
        playedWild++;
        var n = mv.cards.length, t = (mv.info && mv.info.type) || '';
        if (t === 'single') usedAsSingle++;
        else if (t === 'pair') usedAsPair++;
        else if (/bomb|flush/.test(t)) usedAsBomb++;
        else usedAsChain++;
      }
    }
    var r = (!mv || mv.pass) ? game.pass(s) : game.play(s, mv.cards);
    if (!r || r.ok === false) { r = game.pass(s); if (!r || r.ok === false) break; }
  }
}

console.log('=== 逢人配用法探针（' + GAMES + ' 局）===\n');
console.log('带配牌的手牌样本：' + handsWithWild + ' 个');
console.log('【手数账】引擎用配牌 vs 最优用配牌');
if (gapHands === 0) {
  console.log('  ✅ ' + handsWithWild + ' 个样本全部达到最优手数，配牌没被用亏');
} else {
  console.log('  ❌ 有 ' + gapHands + ' / ' + handsWithWild + ' 个样本（' +
    (gapHands / handsWithWild * 100).toFixed(1) + '%）比最优多出手数，平均多 ' +
    (gapTotal / gapHands).toFixed(2) + ' 手，累计白多 ' + gapTotal + ' 手');
  console.log('  最差的几个：');
  worst.forEach(function (w) {
    console.log('     持 ' + w.张数 + ' 张 / ' + w.配牌 + ' 张配牌 → 引擎 ' + w.引擎手数 +
      ' 手，最优 ' + w.最优手数 + ' 手（白多 ' + w.亏 + ' 手）');
  });
}
console.log('\n【实战用法】配牌被打出 ' + playedWild + ' 次');
if (playedWild) {
  var pct = function (x) { return (x / playedWild * 100).toFixed(1) + '%'; };
  console.log('  当单张甩掉（最亏）：' + usedAsSingle + ' 次  ' + pct(usedAsSingle));
  console.log('  当对子用掉：' + usedAsPair + ' 次  ' + pct(usedAsPair));
  console.log('  补成炸弹/同花顺（最值）：' + usedAsBomb + ' 次  ' + pct(usedAsBomb));
  console.log('  补成三张/顺子/连对/钢板：' + usedAsChain + ' 次  ' + pct(usedAsChain));
}
