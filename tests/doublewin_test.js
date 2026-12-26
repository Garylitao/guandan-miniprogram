/**
 * tests/doublewin_test.js
 *
 * 规则：队友拿下头游+二游（双上）→ 对方自动是三游/四游，本局立刻结束，
 * 不能再让剩下两人继续把牌打完。（用户明确要求）
 */
'use strict';
const path = require('path');
const B = p => require(path.join(__dirname, '..', 'miniprogram/core/', p));
const C = B('cards.js'), R = B('rules.js'), E = B('engine.js');

let pass = 0, fail = 0;
function ok(c, m, extra) {
  if (c) { pass++; console.log('  ✓ ' + m); }
  else { fail++; console.log('  ✗ ' + m + (extra ? '  → ' + JSON.stringify(extra) : '')); }
}
const deck = C.makeDeck();
const pick = (r, s, n) => deck.filter(c => c.r === r && (s === undefined || c.s === s)).slice(0, n || 1);

console.log('=== 双上即刻结束 ===');

// 场景：队友(座位2)已经头游，我(座位0)剩 1 张，打出去 → 双上，应立刻结束
(function () {
  const me = pick(9, 0, 1);                 // 我剩一张 9♠
  const mateHand = [];                      // 队友已走完
  const oppA = pick(5, 0, 3);               // 对手手上还有牌
  const oppB = pick(6, 0, 4);
  const g = new E.Game({
    level: 2, firstSeat: 0,
    inject: { hands: [me, oppA, mateHand, oppB], finished: [2], turn: 0 }
  });
  const res = g.play(0, me);
  ok(res && res.ok, '我出掉最后一张牌：出牌成功', res);
  ok(g.over === true, '双上达成 → 本局立刻结束（over=true）');
  ok(g.result && g.result.label === '双上', '结算标签是「双上」', g.result && g.result.label);
  ok(g.result && g.result.step === 3, '升 3 级', g.result && g.result.step);
  ok(g.result && g.result.order && g.result.order.length === 4,
     '名次仍然是完整的 4 家', g.result && g.result.order);
  ok(g.result && g.result.order[0] === 2 && g.result.order[1] === 0,
     '头游是队友(2)、二游是我(0)', g.result && g.result.order);
  console.log('     结算文案：' + (g.result ? g.result.summary : '-'));
})();

// 反例：只有我一个人走完（队友还在打），不能提前结束
(function () {
  const g = new E.Game({
    level: 2, firstSeat: 0,
    inject: { hands: [pick(9, 0, 1), pick(5, 0, 3), pick(7, 0, 2), pick(6, 0, 4)], finished: [], turn: 0 }
  });
  g.play(0, g.hands[0].slice());
  ok(g.over === false, '只有我走完、队友还有牌 → 不能提前结束（对方可能反超）');
})();

// 反例：两个对手双上（对方跑掉两个）→ 也应立刻结束
(function () {
  const oppA = pick(9, 1, 1);
  const g = new E.Game({
    level: 2, firstSeat: 1,
    inject: { hands: [pick(8, 0, 3), oppA, pick(7, 0, 3), []], finished: [3], turn: 1 }
  });
  g.play(1, oppA);
  ok(g.over === true, '对方两个跑掉（3+1 座位）也是双上 → 立刻结束');
  ok(g.result && g.result.label === '双上' && g.result.headTeam === 1,
     '对方是双上、赢家队伍是对方', g.result && (g.result.label + '/' + g.result.headTeam));
})();

console.log('');
console.log('  通过 ' + pass + ' / ' + (pass + fail));
if (fail) { console.log('  失败 ' + fail + ' 项 ❌'); process.exit(1); }
