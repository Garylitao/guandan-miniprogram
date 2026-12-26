/**
 * tests/roundover_probe.js — 验证「局终大按钮」的触发数据
 *
 * 浏览器版把一局结束的提示从右侧窄栏搬到了底部整条操作条
 * （.actionbar.round-over .next-cta）。app.js 的触发就是
 *   over = !!game.over;  actionbar.classList.toggle('round-over', over)
 * 所以只要确认「引擎真的会在局终置 game.over、并给出完整结算」+「一局能走完」，
 * 这条链路的数据侧就成立（CSS 侧单独用浏览器量几何）。
 */
'use strict';
const path = require('path');
const GD = {
  cards: require(path.join(__dirname, '..', 'miniprogram/core/cards.js')),
  rules: require(path.join(__dirname, '..', 'miniprogram/core/rules.js')),
  ai: require(path.join(__dirname, '..', 'miniprogram/core/ai.js')),
  engine: require(path.join(__dirname, '..', 'miniprogram/core/engine.js'))
};
const AI = GD.ai, E = GD.engine;

let pass = 0, fail = 0;
function ok(cond, msg, extra) {
  if (cond) { pass++; console.log('  ✓ ' + msg); }
  else { fail++; console.log('  ✗ ' + msg + (extra ? '  → ' + JSON.stringify(extra) : '')); }
}

function playRound(seed) {
  let n = seed;
  const rand = () => { n = (n * 1103515245 + 12345) & 0x7fffffff; return n / 0x7fffffff; };
  const g = new E.Game({ level: 2, firstSeat: 0, rand });
  let steps = 0, why = null;
  while (!g.over && steps < 4000) {
    steps++;
    const seat = g.turn;
    const res = AI.suggest(g.snapshot(seat), 3);
    if (!res.options.length) { why = '无可选方案'; break; }
    const top = res.options[0];
    const r = top.isPass ? g.pass(seat) : g.play(seat, top.option.cards);
    if (!r || !r.ok) { why = '被拒: ' + ((r && r.error) || '?'); break; }
  }
  return { g, steps, why: why || (g.over ? null : '超过最大步数') };
}

console.log('=== 5 局连打：验证局终真的会置 over 并给结算（大按钮的触发依据）===');
for (let s = 1; s <= 5; s++) {
  const r = playRound(s * 7919);
  const g = r.g;
  const good = g.over && !!g.result && Array.isArray(g.result.order) && g.result.order.length === 4;
  ok(good, '第 ' + s + ' 局：' + r.steps + ' 步走完 → over=' + g.over +
    '、结算=' + (g.result ? '有' : '无') + (r.why ? '（' + r.why + '）' : ''));
  if (s === 1 && g.result) {
    console.log('     结算文案：' + g.result.summary);
    console.log('     名次 order：' + JSON.stringify(g.result.order));
    console.log('     下一局级牌：' + g.nextRoundLevel());
  }
}

console.log('');
console.log('  通过 ' + pass + ' / ' + (pass + fail));
if (fail) { console.log('  失败 ' + fail + ' 项 ❌'); process.exit(1); }
console.log('  局终必置 over 且有完整结算 → 大按钮的触发数据成立 ✅');
