/**
 * 「手里有四个尖（炸弹），不该只出一对尖」—— 用户实测 2026-10-18（第10墩·首出）。
 *
 * 手牌：2♥(逢人配) A♠ A♠ A♣ A♦ 9♠ 9♥ 9♦ 3♥ 3♠ 3♠ 7♦ 6♠ 5♥（级牌 2，首出）
 * 引擎推荐：出【对子】A —— 把一个炸弹拆成对子，而场上我是首出，完全没必要。
 *
 * 这个探针把每个方案的分数构成打出来，看 breakBomb(-900) 到底有没有生效。
 */
var path = require('path');
var C = require(path.join(__dirname, '../miniprogram/core/cards.js'));
var R = require(path.join(__dirname, '../miniprogram/core/rules.js'));
var E = require(path.join(__dirname, '../miniprogram/core/engine.js'));
var AI = require(path.join(__dirname, '../miniprogram/core/ai.js'));

var LEVEL = 2;
var deck = C.makeDeck(2);
var used = {};
function pick(r, s) {
  for (var i = 0; i < deck.length; i++) {
    var c = deck[i];
    if (c.r === r && c.s === s && !used[c.id]) { used[c.id] = 1; return c; }
  }
  return null;
}
function T(c) { return c ? C.cardText(c, LEVEL) : '?'; }

// 2♥ 红心级牌 = 逢人配（两张里取第一张）
var wild = pick(2, 1);
var hand = [
  wild,
  pick(14, 0), pick(14, 0), pick(14, 2), pick(14, 3),   // A♠ A♠ A♣ A♦
  pick(9, 0), pick(9, 1), pick(9, 3),                   // 9♠ 9♥ 9♦
  pick(3, 1), pick(3, 0), pick(3, 0),                   // 3♥ 3♠ 3♠
  pick(7, 3), pick(6, 0), pick(5, 1)                    // 7♦ 6♠ 5♥
].filter(Boolean);

console.log('=== 用户截图那手牌（' + hand.length + ' 张，级牌 ' + LEVEL + '，首出）===');
console.log('  ' + hand.map(T).join(' '));

var g = new E.Game({ level: LEVEL, seed: 8888 });
g.hands[0] = hand;
// 下家 5 张 / 对家 15 张 / 上家 16 张 —— 必须是从牌堆里取的互不相同的牌
function takeN(n, excludeRank) {
  var out = [];
  for (var i = 0; i < deck.length && out.length < n; i++) {
    var c = deck[i];
    if (used[c.id]) continue;
    if (excludeRank && c.r === excludeRank) continue;
    used[c.id] = 1; out.push(c);
  }
  return out;
}
g.hands[1] = takeN(5, 14);
g.hands[2] = takeN(15, 14);
g.hands[3] = takeN(16, 14);
g.table = { bestMove: null, bestSeat: -1, passed: [] };
g.turn = 0;
g.leader = 0;

var snap = g.snapshot(0);
var sug = AI.suggest(snap, 30);   // 拉全部候选来看拆炸弹那一手的分数

console.log('\n=== 方案对象的字段 ===');
if (sug.options[0]) console.log('  ' + Object.keys(sug.options[0]).join(', '));

console.log('\n=== 引擎给出的方案（前 6 个）===');
sug.options.forEach(function (o, i) {
  var oc = o.option && o.option.cards ? o.option.cards : null;
  var oi = oc ? R.bestAnalyze(oc, LEVEL) : null;
  var t = o.isPass ? '过牌' : ('出【' + (oi ? (C.TYPE_CN[oi.type] || oi.type) : '?') + '】' + (oc ? C.cardsText(oc, LEVEL) : '') + '   [title: ' + (o.title || '') + ']');
  console.log('  #' + (i + 1) + '  ' + t);
  console.log('       分数 ' + (o.score !== undefined ? o.score : (o.eval ? o.eval.score : '?')) +
    '   理由：' + ((o.reasons || []).slice(0, 3).join(' ｜ ') || '(无)'));
  console.log('       标签：' + ((o.tags || []).join(' · ') || '(无)'));
});

// 检查：一对 A 是否排在"打 999 三张"前面
var pairA = -1, triple9 = -1, bombA = -1;
sug.options.forEach(function (o, i) {
  if (!o.option || !o.option.cards) return;
  var ids = o.option.cards.map(function (c) { return c.r; });
  var allA = ids.every(function (r) { return r === 14; });
  var all9 = ids.every(function (r) { return r === 9; });
  if (allA && o.option.cards.length === 2 && pairA < 0) pairA = i;
  if (all9 && o.option.cards.length === 3 && triple9 < 0) triple9 = i;
  if (allA && o.option.cards.length === 4 && bombA < 0) bombA = i;
});

console.log('\n=== 判定 ===');
console.log('  对子A 排第 ' + (pairA < 0 ? '不在候选' : (pairA + 1)));
console.log('  三张9 排第 ' + (triple9 < 0 ? '不在候选' : (triple9 + 1)));
console.log('  四张A炸弹 排第 ' + (bombA < 0 ? '不在候选' : (bombA + 1)));

var top = sug.options[0];
var topCards = top && top.option ? top.option.cards : null;
var topIsPairA = topCards && topCards.length === 2 &&
  topCards.every(function (c) { return c.r === 14; });
console.log('\n  ' + (topIsPairA ? '✗ 首选就是拆炸弹出对子A（不合理）' : '✓ 首选不是拆炸弹出对子A'));
