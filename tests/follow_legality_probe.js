/**
 * tests/follow_legality_probe.js
 *
 * 铁律：别人出牌后（table.bestMove 存在），给的任何方案都必须真的压得过。
 * 这是一个属性测试 —— 跑真实对局，逐次校验 canBeat，任何一次违反都是严重 bug
 * （用户实测遇到过：下家出一对，方案里却推荐出顺子）。
 */
'use strict';
const path = require('path');
const B = p => require(path.join(__dirname, '..', 'miniprogram/core/', p));
const C = B('cards.js'), R = B('rules.js'), AI = B('ai.js'), E = B('engine.js');

let checks = 0, bad = [];
function playRound(seed, collect) {
  let n = seed;
  const rand = () => { n = (n * 1103515245 + 12345) & 0x7fffffff; return n / 0x7fffffff; };
  const g = new E.Game({ level: 2, firstSeat: 0, rand });
  let steps = 0;
  while (!g.over && steps < 4000) {
    steps++;
    const seat = g.turn;
    const snap = g.snapshot(seat);
    const res = AI.suggest(snap, 3);
    // 校验：跟牌时每个非过牌方案必须能压过当前最大牌
    const best = snap.table && snap.table.bestMove;
    if (best && res.options) {
      res.options.forEach(o => {
        if (o.isPass || o.pass) return;
        checks++;
        if (!o.option || !o.option.info) return;
        if (!R.canBeat(o.option.info, best.info, snap.level)) {
          bad.push({
            局: seed, 步: steps, 座位: seat,
            要求: R.explainType(best.info),
            要求牌: C.cardsText(best.cards, snap.level),
            给了: o.title,
            给出的牌型: R.explainType(o.option.info),
            牌: C.cardsText(o.option.cards, snap.level),
            序号: o.rank
          });
        }
      });
    }
    const top = res.options && res.options[0];
    const r = (!top || top.isPass) ? g.pass(seat) : g.play(seat, top.option.cards);
    if (!r || !r.ok) break;
  }
  return g;
}

console.log('=== 跟牌合法性属性测试：跑真实对局，逐次校验每个方案能否压过 ===');
for (let s = 1; s <= 6; s++) playRound(s * 7919);
console.log('共校验 ' + checks + ' 个跟牌方案');
if (!bad.length) {
  console.log('全部合法 ✅');
} else {
  console.log('发现 ' + bad.length + ' 个非法方案 ❌ —— 前 10 例：');
  bad.slice(0, 10).forEach(b => console.log('  ' + JSON.stringify(b, null, 0)));
}
