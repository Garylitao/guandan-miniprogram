/**
 * 合法牌型识别全覆盖测试 —— 复现「我自选牌，点出牌出不了，提示不是合法牌型」
 *
 * 用户是**自己手动选牌**被拒的，所以问题只可能在牌型识别这一层：
 * 某种合法牌型 bestAnalyze 认不出来（bestAnalyze 就是 engine.play 判合法性的那个）。
 *
 * 用真牌堆（两副 108 张）构造，不靠手写牌面，避免自己构造错。
 */
'use strict';
var path = require('path');
var MP = path.join(__dirname, '..', 'miniprogram');
var R = require(path.join(MP, 'core', 'rules.js'));
var C = require(path.join(MP, 'core', 'cards.js'));

var passN = 0, failN = 0;
function ok(c, m) { if (c) { passN++; console.log('  ✅ ' + m); } else { failN++; console.log('  ❌ ' + m); } }

var DECK = C.makeDeck(2);          // 两副牌，id 唯一
var LV = 2;                        // 级牌 2（顺子里 A 是最大、级牌按原值）

// 按点数取牌：take(点数, 张数)
function take(rank, n) {
  var out = DECK.filter(function (c) { return c.r === rank; }).slice(0, n);
  if (out.length < n) throw new Error('点数 ' + rank + ' 只有 ' + out.length + ' 张，取不到 ' + n);
  return out;
}
// 按花色取同花顺
var SUIT_NAMES = { 0: '♠', 1: '♥', 2: '♣', 3: '♦' };
function sameSuit(suit, ranks) {
  return ranks.map(function (r) {
    var c = DECK.filter(function (x) { return x.r === r && x.s === suit; })[0];
    if (!c) throw new Error('找不到 ' + suit + r);
    return c;
  });
}

// 混花顺子：每个点数取不同花色，避免误成同花顺
function mixedRun(from, n) {
  var out = [];
  for (var i = 0; i < n; i++) {
    var r = from + i;
    var c = DECK.filter(function (x) { return x.r === r && x.s === (i % 4); })[0]
         || DECK.filter(function (x) { return x.r === r; })[0];
    out.push(c);
  }
  return out;
}

var cases = [
  ['单张', take(5, 1)],
  ['对子', take(5, 2)],
  ['三张', take(5, 3)],
  ['三带二（三+对）', take(5, 3).concat(take(6, 2))],
  ['三带二（带对子不同点数）', take(9, 3).concat(take(12, 2))],
  ['顺子 5 张混花（3-7）', mixedRun(3, 5)],
  ['顺子含 A（10-J-Q-K-A）', take(10, 1).concat(take(11, 1), take(12, 1), take(13, 1), take(14, 1))],
  ['连对 3 对（6 张）', take(5, 2).concat(take(6, 2), take(7, 2))],
  ['钢板（三张相邻 555666）', take(5, 3).concat(take(6, 3))],
  ['钢板（777888）', take(7, 3).concat(take(8, 3))],
  ['钢板（10-J）', take(10, 3).concat(take(11, 3))],
  ['炸弹 4 张', take(5, 4)],
  ['炸弹 5 张', take(5, 5)],
  ['同花顺 ♠3-7', sameSuit(0, [3, 4, 5, 6, 7])],
  ['同花顺 ♥10-A', sameSuit(1, [10, 11, 12, 13, 14])],
  ['天王炸（四张王）', DECK.filter(function (c) { return c.r >= 15; }).slice(0, 4)]
];

console.log('=== 合法牌型识别覆盖测试 ===\n');
cases.forEach(function (cs) {
  var name = cs[0], cards = cs[1];
  var info = null, err = '';
  try { info = R.bestAnalyze(cards, LV); } catch (e) { err = e.message; }
  var txt = C.cardsText(cards, LV);
  if (info) ok(true, name + '（' + txt + '）→ 识别为 ' + info.type);
  else ok(false, name + '（' + txt + '）→ ❌ bestAnalyze 返回 ' + (err ? ('抛异常 ' + err) : 'null'));
});

// ---- 逢人配（红桃级牌 = 万能牌）用例 ----
console.log('\n--- 逢人配（红桃级牌作万能牌）---');
var WILD = DECK.filter(function (c) { return c.r === LV && c.s === 1; })[0];   // 红桃级牌
if (WILD) {
  var wildCases = [
    ['王配成三张（♠5♥5+配）', take(5, 2).concat([WILD])],
    ['配成三带二（555+配6,6）', take(5, 3).concat([DECK.filter(function (c) { return c.r === 6; })[0], WILD])],
    ['配成钢板（555+6,6+配）', take(5, 3).concat(take(6, 2), [WILD])],
    ['配成顺子（3,4,5,6+配）', mixedRun(3, 4).concat([WILD])],
    ['配成炸弹（♠5♥5♣5+配）', take(5, 3).concat([WILD])],
    ['配成连对（55,66+配）', take(5, 2).concat(take(6, 2), [WILD])]
  ];
  wildCases.forEach(function (cs) {
    var info = null, err = '';
    try { info = R.bestAnalyze(cs[1], LV); } catch (e) { err = e.message; }
    if (info) ok(true, cs[0] + ' → ' + info.type);
    else ok(false, cs[0] + ' → ❌ ' + (err ? '抛异常 ' + err : 'bestAnalyze 返回 null'));
  });
} else {
  console.log('  （牌堆里没找到红桃' + LV + '，跳过）');
}

// ---- 不成型时的诊断（用户自选牌出不了，必须说清差在哪）----
console.log('\n--- 诊断文案（不成型时给用户看的话）---');
function oneRank(r, i) { var a = DECK.filter(function (c) { return c.r === r; }); return a[i || 0]; }
function mixed(ranks) { return ranks.map(function (r, i) { return oneRank(r, i % 2); }); }
var diagCases = [
  ['2-3-4-5-6（顺子含 2，最常踩）', mixed([2, 3, 4, 5, 6]), /不能包含 2/],
  ['A-2-3-4-5（含 2）', mixed([14, 2, 3, 4, 5]), /不能包含 2/],
  ['5-5-6-6-7（看不出差在哪）', oneRank(5).r ? [oneRank(5, 0), oneRank(5, 1), oneRank(6, 0), oneRank(6, 1), oneRank(7, 0)] : [], /连对/],
  ['4 张 3-4-5-6（想凑顺子）', mixed([3, 4, 5, 6]), /顺子/]
];
diagCases.forEach(function (x) {
  var d = R.diagnose(x[1], LV);
  ok(x[2].test(d), x[0] + ' → ' + d);
});
// 合法的一手不该被判成不成型
ok(!!R.bestAnalyze(mixed([3, 4, 5, 6, 7]), LV), '3-4-5-6-7 合法（不该走诊断）');

console.log('\n' + '='.repeat(58));
console.log(failN === 0 ? ('通过 ' + passN + ' / ' + (passN + failN) + '  ✅ 全过') : ('通过 ' + passN + '，失败 ' + failN));
process.exit(failN === 0 ? 0 : 1);
