/**
 * 队友只剩 1 张、能压过当前牌时，**必须**打出来走人。
 *
 * 用户实测（2026-10-18）：
 *   "当我的对家只剩一张的时候，他是一张 6，我的下家过单牌打了一张 5，
 *    那我的对家 6 没有出，我觉得是不合理的。"
 *
 * 一个只剩 1 张的人，接住就跑（头游/二游），这是掼蛋里最不能放过的一手。
 * 引擎里 W.winNow = 100000 就是为了这个 —— 但要钉住它真的生效。
 */
var path = require('path');
var C = require(path.join(__dirname, '../miniprogram/core/cards.js'));
var R = require(path.join(__dirname, '../miniprogram/core/rules.js'));
var E = require(path.join(__dirname, '../miniprogram/core/engine.js'));
var AI = require(path.join(__dirname, '../miniprogram/core/ai.js'));

var LEVEL = 2;
var pass = 0, fail = 0;

function ok(cond, msg, extra) {
  if (cond) { pass++; console.log('  ✓ ' + msg); }
  else { fail++; console.log('  ✗ ' + msg + (extra ? '  → ' + extra : '')); }
}

var deck = C.makeDeck(2);
var used = {};
function pick(r, s) {
  for (var i = 0; i < deck.length; i++) {
    var c = deck[i];
    if (c.r === r && c.s === s && !used[c.id]) { used[c.id] = 1; return c; }
  }
  return null;
}

// 对家② 只剩一张 6♥（花色 1 = ♥）
var six = pick(6, 1);
// 下家① 打出的是一张 5♣（花色 2 = ♣）
var five = pick(5, 2);
// 我 / 上家 手里随便几张，不参与判断
var mine = [pick(3, 0), pick(4, 0), pick(7, 0), pick(8, 0), pick(9, 0), pick(10, 0), pick(11, 0)];
var upper = [pick(13, 0), pick(12, 1), pick(11, 2)];

console.log('=== 对家只剩一张 6，下家打单 5 ===');
ok(!!six && !!five, '测试用牌构造成功', six ? C.cardText(six, LEVEL) : 'null');

var g = new E.Game({ level: LEVEL, seed: 2024 });
g.hands[0] = mine.filter(Boolean);
g.hands[1] = [];                     // 下家① 已经走完（不参与）
g.hands[2] = [six];                  // 对家② 只剩一张 6
g.hands[3] = upper.filter(Boolean);

// 下家① 打出 5♣，现在轮到对家②
g.table = { bestMove: { cards: [five], info: R.bestAnalyze([five], LEVEL) }, bestSeat: 1, passed: [] };
g.roundLog.push({ seat: 1, cards: [five], info: R.bestAnalyze([five], LEVEL), pass: false, trickNo: g.trickNo });
g.turn = 2;

console.log('  下家① 打出：' + C.cardText(five, LEVEL));
console.log('  对家② 手牌：' + g.hands[2].map(function (c) { return C.cardText(c, LEVEL); }).join(' '));

var mv = AI.aiMove(g.snapshot(2), 'hard');
var playedCards = (mv && mv.cards) ? mv.cards : [];

ok(playedCards.length === 1, '对家② 选择了出牌而不是过牌', JSON.stringify(mv && mv.cards ? C.cardsText(mv.cards, LEVEL) : 'pass'));
ok(playedCards.length === 1 && playedCards[0].id === six.id,
   '出的就是那张 6（接住就走人）', playedCards.length ? C.cardsText(playedCards, LEVEL) : 'pass');

// 顺带：用真正的 play() 确认这一手合法且能走完
if (playedCards.length) {
  var r = g.play(2, playedCards);
  ok(r && r.ok !== false, 'play() 接受这一手', r && r.error);
  ok(g.hands[2].length === 0, '对家② 出完牌', '剩 ' + g.hands[2].length + ' 张');
  ok(g.finished.indexOf(2) >= 0, '对家② 记为已出完（能升游）', JSON.stringify(g.finished));
}

// 再验一种：它的 6 压不过（桌上是大王）时应当过牌，而不是硬出
(function () {
  var bigJoker = pick(16, 4);
  if (!bigJoker) return;
  var g2 = new E.Game({ level: LEVEL, seed: 777 });
  g2.hands[0] = [pick(3, 1), pick(4, 1)].filter(Boolean);
  g2.hands[1] = [];
  g2.hands[2] = [six];
  g2.hands[3] = [pick(13, 1), pick(12, 0)].filter(Boolean);
  g2.table = { bestMove: { cards: [bigJoker], info: R.bestAnalyze([bigJoker], LEVEL) }, bestSeat: 3, passed: [] };
  g2.turn = 2;
  var mv2 = AI.aiMove(g2.snapshot(2), 'hard');
  var pc2 = (mv2 && mv2.cards) ? mv2.cards : [];
  console.log('\n=== 反向：桌上是大王，对家只剩一张 6 ===');
  ok(pc2.length === 0, '压不过时应过牌（不硬出）', pc2.length ? C.cardsText(pc2, LEVEL) : 'pass');
})();

console.log('\n[阶段性] 通过 ' + pass + ' / ' + (pass + fail));

// ---------------------------------------------------------------
// easy 难度是"故意犯错"最狠的一档（mistake 0.30）——但要验证
// "走人"这一手已经被豁免：连算 200 次，打 6 的次数必须接近全部。
// ---------------------------------------------------------------
(function () {
  var g3 = new E.Game({ level: LEVEL, seed: 4242 });
  g3.hands[0] = [pick(3, 1), pick(4, 1), pick(7, 1), pick(8, 1), pick(9, 1)].filter(Boolean);
  g3.hands[1] = [];
  g3.hands[2] = [six];
  g3.hands[3] = [pick(13, 1), pick(12, 0), pick(11, 0)].filter(Boolean);
  g3.table = { bestMove: { cards: [five], info: R.bestAnalyze([five], LEVEL) }, bestSeat: 1, passed: [] };
  g3.turn = 2;

  var hit = 0, N = 200;
  for (var i = 0; i < N; i++) {
    var seed2 = i * 7717 + 1;
    var rr = function () { seed2 = (seed2 * 1103515245 + 12345) & 0x7fffffff; return seed2 / 0x7fffffff; };
    var mv3 = AI.aiMove(g3.snapshot(2), 'easy', rr);
    var c3 = (mv3 && mv3.cards) ? mv3.cards : [];
    if (c3.length === 1 && c3[0].id === six.id) hit++;
  }
  console.log('\n=== easy 难度（mistake 0.30）连算 ' + N + ' 次 ===');
  ok(hit === N, '每次都打出那张 6 走人（' + hit + '/' + N + '）',
     '有 ' + (N - hit) + ' 次被"故意犯错"换成了过牌');
})();

console.log('\n总计 通过 ' + pass + ' / ' + (pass + fail));
process.exit(fail ? 1 : 0);
