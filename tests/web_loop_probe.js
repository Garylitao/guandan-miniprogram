/**
 * tests/web_loop_probe.js — 复现浏览器版「跟着方案 #1 出牌」的完整一局
 *
 * 网页版 app.js 的循环是：轮到我 → 取 AI.suggest 的第 1 个方案 → 出这手牌。
 * 这里在 node 里用同一策略把整局打完，用来验证：
 *   1) 引擎永远不会拒绝「方案 #1」这手牌（若会拒绝，网页版就会空转）
 *   2) 一局能正常走完并给出结算
 *   3) 墩数会正常推进（清桌逻辑没坏）
 */
'use strict';
const path = require('path');
const GD = {
  cards: require(path.join(__dirname, '..', 'miniprogram/core/cards.js')),
  rules: require(path.join(__dirname, '..', 'miniprogram/core/rules.js')),
  ai: require(path.join(__dirname, '..', 'miniprogram/core/ai.js')),
  engine: require(path.join(__dirname, '..', 'miniprogram/core/engine.js'))
};
const C = GD.cards, R = GD.rules, AI = GD.ai, E = GD.engine;

function sig(cards) { return cards.map((c) => c.s + '-' + c.r).sort().join(','); }

function playRound(seed, verbose) {
  let n = seed;
  const rand = () => { n = (n * 1103515245 + 12345) & 0x7fffffff; return n / 0x7fffffff; };

  const g = new E.Game({ level: 2, firstSeat: 0, rand });
  let steps = 0;
  let myPlays = 0, myPasses = 0;
  const rejects = [];
  const trickSeen = new Set([g.trickNo]);
  const trickOrder = [g.trickNo];

  while (!g.over && steps < 4000) {
    steps++;
    const seat = g.turn;

    if (seat === 0) {
      const res = AI.suggest(g.snapshot(0), 3);
      if (!res.options.length) { rejects.push({ step: steps, why: '无可选方案' }); break; }
      const top = res.options[0];

      if (top.isPass) {
        const p = g.pass(0);
        if (!p.ok) rejects.push({ step: steps, why: '过牌被拒: ' + p.error, trick: g.trickNo });
        myPasses++;
      } else {
        const cards = top.option.cards;
        const r = g.play(0, cards);
        if (!r.ok) {
          rejects.push({
            step: steps, trick: g.trickNo,
            why: r.error, title: top.title,
            cards: C.cardsText(cards, g.level),
            table: g.table.bestMove ? R.explainType(g.table.bestMove.info) : '（首出）',
            best: g.table.bestMove ? C.cardsText(g.table.bestMove.cards, g.level) : ''
          });
          break;
        }
        myPlays++;
      }
    } else {
      const opt = AI.aiMove(g.snapshot(seat), 'normal', rand);
      let r;
      if (opt && opt.pass) r = g.pass(seat);
      else if (opt && opt.cards && opt.cards.length) r = g.play(seat, opt.cards);
      else r = { ok: false, error: 'AI 没有返回可执行动作' };
      if (!r.ok) {
        // 与网页版兜底一致
        if (g.table.bestMove) { const p = g.pass(seat); if (!p.ok) rejects.push({ step: steps, why: 'AI 兜底过牌失败: ' + p.error }); }
        else {
          const sorted = C.sortHand(g.hands[seat], g.level);
          const p = g.play(seat, [sorted[sorted.length - 1]]);
          if (!p.ok) rejects.push({ step: steps, why: 'AI 兜底出牌失败: ' + p.error });
        }
      }
    }

    if (!trickSeen.has(g.trickNo)) { trickSeen.add(g.trickNo); trickOrder.push(g.trickNo); }
    if (verbose) console.log('  step', steps, 'seat', seat, 'trick', g.trickNo, 'hands', g.hands.map((h) => h.length).join('/'));
  }

  return {
    steps, myPlays, myPasses, rejects,
    over: g.over,
    tricks: trickOrder.length,
    maxTrick: Math.max.apply(null, trickOrder),
    result: g.result ? g.result.summary : '（未结束）',
    finished: g.finished.length,
    hands: g.hands.map((h) => h.length)
  };
}

console.log('=== 用网页版的出牌策略跑 20 局 ===');
let bad = 0, totalTricks = 0, maxSteps = 0, done = 0;
for (let i = 0; i < 20; i++) {
  const r = playRound(1000 + i * 977, false);
  totalTricks += r.tricks;
  maxSteps = Math.max(maxSteps, r.steps);
  if (r.over) done++;
  if (r.rejects.length) {
    bad++;
    console.log('\n局 ' + i + ' 出现拒绝：');
    r.rejects.forEach((x) => console.log('   ', JSON.stringify(x, null, 1)));
  }
  if (i < 3) {
    console.log('局 ' + i + ': 步数 ' + r.steps + ' · 我出牌 ' + r.myPlays + ' · 我过牌 ' + r.myPasses +
      ' · 墩数 ' + r.tricks + ' · 结束 ' + r.over + ' · ' + r.result);
  }
}

console.log('\n=== 汇总 ===');
console.log('正常结束局数: ' + done + '/20');
console.log('出现「方案 #1 被引擎拒绝」的局数: ' + bad);
console.log('平均每局墩数: ' + (totalTricks / 20).toFixed(1));
console.log('单局最大步数: ' + maxSteps);
console.log(bad === 0 && done === 20 ? '\n结论：方案 #1 始终可出，网页版循环不会空转 ✅' : '\n结论：存在问题，需修复 ❌');
process.exit(bad === 0 && done === 20 ? 0 : 1);
