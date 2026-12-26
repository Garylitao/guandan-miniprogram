/**
 * 合法性硬校验：本墩最大是「小王」时，A♥ 必须被拒绝。
 *
 * 用户截图（2026-10-18 图2）：「本墩最大」挂在下家①（它出的是小王），
 * 而桌面同时显示对家② 出过 A♥、且它已经「不要」—— 看起来像
 * "A♥ 在小王之后被允许打出来"。这个测试直接验证引擎是否放行。
 */
var path = require('path');
var C = require(path.join(__dirname, '../miniprogram/core/cards.js'));
var R = require(path.join(__dirname, '../miniprogram/core/rules.js'));
var E = require(path.join(__dirname, '../miniprogram/core/engine.js'));

var LEVEL = 2;
var deck = C.makeDeck(2);

function find(pred) {
  for (var i = 0; i < deck.length; i++) if (pred(deck[i])) return deck[i];
  return null;
}
// 小王：r=15 或 16（看实现），先打印出来确认
function isJokerSmall(c) { return c.r === 15 && c.s === 4; }
function isJokerBig(c) { return c.r === 16 && c.s === 4; }
function isAH(c) { return c.r === 14 && c.s === 1; }

var js = find(isJokerSmall) || find(function (c) { return c.s === 4; });
var ah = find(isAH);

console.log('小王样本:', js ? C.cardText(js, LEVEL) : '(没找到，牌堆 r/s 可能是别的编码)');
console.log('A♥ 样本:', ah ? C.cardText(ah, LEVEL) : '(没找到)');
if (!js || !ah) {
  // 打印牌堆前几张大牌，方便定位编码
  console.log('大王/小王/A 的原始编码:');
  deck.filter(function (c) { return c.s === 4 || c.r === 14; }).slice(0, 8).forEach(function (c) {
    console.log('   r=' + c.r + ' s=' + c.s + ' → ' + C.cardText(c, LEVEL));
  });
  process.exit(0);
}

var g = new E.Game({ level: LEVEL, seed: 99 });
// 清空四家手牌，只放测试用的两张
for (var s = 0; s < 4; s++) g.hands[s] = [];
g.hands[1] = [js, find(function (c) { return c.r === 3 && c.s === 0; })].filter(Boolean);
g.hands[2] = [ah, find(function (c) { return c.r === 4 && c.s === 0; })].filter(Boolean);
g.hands[0] = [find(function (c) { return c.r === 5 && c.s === 0; })]; 
g.hands[3] = [find(function (c) { return c.r === 6 && c.s === 0; })];
g.table = { bestMove: null, bestSeat: -1, passed: [] };
g.turn = 1;

var results = [];
function step(name, fn) {
  try { fn(); results.push('  ' + name + ' → 通过（没报错）'); }
  catch (e) { results.push('  ' + name + ' → 被拒绝 ✓  ' + (e && e.message ? e.message.slice(0, 60) : '')); }
}

// ① 下家① 领出小王
step('席位1 出小王', function () { g.play(1, [js]); });
console.log('  本墩最大现在是：席位 ' + g.table.bestSeat + '，牌型 ' +
  (g.table.bestMove && g.table.bestMove.info ? g.table.bestMove.info.type : '?') +
  '，值 ' + (g.table.bestMove && g.table.bestMove.info ? g.table.bestMove.info.value : '?'));

// ② 对家② 试图用 A♥ 压
step('席位2 出 A♥ 压小王', function () { g.play(2, [ah]); });

console.log('\n=== 结果 ===');
results.forEach(function (r) { console.log(r); });

var threw = results[1].indexOf('被拒绝') >= 0;
var nowBest = g.table.bestSeat;
console.log('\n小王之后本墩最大仍是席位: ' + nowBest + (nowBest === 1 ? ' ✓ 没被 A♥ 顶掉' : ' ✗✗ A♥ 竟然接管了本墩最大'));
console.log(threw && nowBest === 1 ? '\n✅ 合法性校验正确：小王之后打 A♥ 会被拒' : '\n❌ 有漏洞');
