/**
 * tests/pass_decision_test.js — 「该压还是该过」的决策断言
 *
 * 背景：曾出现「能压过却 98% 建议过牌」的结构性 bug —— 出牌要付 after.turns×W.turns
 * 的手数成本，过牌却是 0，于是任何出牌都天然落后约 1200 分。
 * 修复后这里用人工构造的明确局面把关键判断锁住，防止再退化。
 *
 * 用法： node tests/pass_decision_test.js
 */
'use strict';
const path = require('path');
const base = path.join(__dirname, '..', 'miniprogram', 'core');

// 钉死随机数：引擎的蒙特卡洛推演（core/solver.js）用 Math.random 抽样，
// 导致「理由里交代了炸弹的保留价值」这条断言偶发失败（实测 5 次跑 1 次挂：
// 抽样不同 → 理由条目不同 → pruneReasons 按优先级砍掉的条也不同）。
// 决策断言必须是确定性的，否则套件不可信。用固定种子的 LCG 覆盖 Math.random。
(function seedRandom() {
  let s = 20261016;                       // 固定种子，改动它要重跑全部断言
  Math.random = function () {
    s = (s * 1103515245 + 12345) & 0x7fffffff;
    return s / 0x7fffffff;
  };
  // 真正的随机源其实在 ai.js：`seed: opts.seed || (Date.now() % 100000)`
  // —— 推演的种子取自毫秒时钟，所以光钉 Math.random 没用（实测连跑 6 次仍挂 2 次）。
  // 时钟一并冻住即可；唯一的副作用是 solver 里的时间预算 `Date.now()-t0 > budget`
  // 永不超时，推演会跑满设定次数（只是稍慢，结果更稳定）。
  Date.now = function () { return 1758000000000; };
})();

const C = require(path.join(base, 'cards.js'));
const R = require(path.join(base, 'rules.js'));
const AI = require(path.join(base, 'ai.js'));

let pass = 0, fail = 0;
const failures = [];
function ok(cond, label, extra) {
  if (cond) { pass++; return true; }
  fail++;
  failures.push(label + (extra !== undefined ? '　→ 实际: ' + JSON.stringify(extra) : ''));
  return false;
}
function section(t) { console.log('\n=== ' + t + ' ==='); }

// ---------------- 构造工具 ----------------
let uid = 0;
/** mk(3,10) → 方块10 */
function mk(s, r) { return { s: s, r: r, id: 9000 + (uid++) }; }
/** 一串 "s3-10" 形式的简写批量造牌 */
function hand(list) { return list.map(function (x) { return mk(x[0], x[1]); }); }

/** 构造一个完整 state 给 AI.suggest 用 */
function state(level, hands, table, finished, played) {
  return {
    level: level,
    hands: hands,
    seat: 0,
    turn: 0,
    table: table || { bestSeat: -1, bestMove: null, passed: [] },
    finished: finished || [],
    played: played || [],
    roundLog: []
  };
}

function tableOf(seat, cards, level) {
  return { bestSeat: seat, bestMove: { cards: cards, info: R.bestAnalyze(cards, level) }, passed: [] };
}

const L = 2;   // 级牌 2

// ============================================================
section('1. 对手只剩 1 张且已出牌 —— 必须压，绝不能过');
// ============================================================
// 下家① 只剩 1 张，他打出了单张 ♦10（就是他的最后一张）
{
  const oppCard = mk(3, 10);                 // ♦10
  const s = state(L, [
    hand([[2, 14], [0, 5], [1, 6], [3, 7], [0, 9], [1, 11]]),   // 我：有 ♣A 可以压
    [oppCard],                                                  // 下家①：只剩 1 张
    hand([[0, 3], [1, 4], [2, 5], [3, 6], [0, 7]]),             // 队友
    hand([[1, 8], [2, 9], [3, 10], [0, 11]])                    // 上家③
  ], tableOf(1, [oppCard], L), [], [oppCard]);

  const res = AI.suggest(s, 3);
  const top = res.options[0];
  ok(!!top, '给出了方案');
  ok(!top.isPass, '【关键】对手剩 1 张时建议压牌而不是过牌', top.isPass ? top.title : '出牌');
  if (top && !top.isPass) {
    ok(top.option.info.value > R.bestAnalyze([oppCard], L).value,
      '所建议的牌确实大过场上的 ♦10', top.title);
  }
  const joined = (top.reasons || []).join(' | ');
  ok(/剩 1 张|只剩 1 张|走完|收官|拱手让人/.test(joined),
    '理由里交代了「对手只剩 1 张」这个关键事实', joined.slice(0, 160));
}

// ============================================================
section('2. 队友最大 —— 应该让牌（过牌）');
// ============================================================
{
  const partnerCard = mk(0, 13);   // 队友打出 ♠K 拿到本墩最大
  const s = state(L, [
    hand([[2, 14], [1, 5], [0, 6], [3, 7], [0, 9]]),              // 我：有 A 能压
    hand([[3, 3], [1, 4], [2, 8]]),                                // 下家①
    hand([[1, 9], [2, 10], [3, 11]]),                              // 队友打出了 K
    hand([[0, 4], [1, 8], [2, 12]])
  ], tableOf(2, [partnerCard], L), [], [partnerCard]);

  const res = AI.suggest(s, 3);
  const top = res.options[0];
  ok(top.isPass, '【关键】队友是本墩最大时建议过牌（不顶自己人）', top.title);
  ok(/队友/.test((top.reasons || []).join(' ')), '理由里说明了是队友最大');
}

// ============================================================
section('3. 中前期有普通牌可压 —— 不该浪费炸弹');
// ============================================================
{
  const oppCard = mk(3, 10);            // 场上单张 ♦10
  const s = state(L, [
    // 我：能普通压的 ♣A + 一个 4 张炸弹(9) + 若干散牌；各家手上都还十几张（中前期）
    hand([[2, 14], [0, 9], [1, 9], [2, 9], [3, 9], [0, 8], [1, 8],
          [2, 4], [3, 3], [0, 12], [1, 13], [2, 11]]),
    hand([[0, 3], [1, 4], [2, 5], [3, 6], [0, 7], [1, 8], [2, 9], [3, 10], [0, 11], [1, 12], [2, 13], [3, 14], [0, 5], [1, 6]]),
    hand([[1, 5], [2, 6], [3, 7], [0, 8], [1, 9], [2, 10], [3, 11], [0, 12], [1, 13], [2, 14], [3, 3], [0, 4], [1, 7]]),
    hand([[2, 3], [3, 4], [0, 5], [1, 6], [2, 7], [3, 8], [0, 9], [1, 10], [2, 11], [3, 12], [0, 13], [1, 14], [2, 5], [3, 6], [0, 8]])
  ], tableOf(1, [oppCard], L), [], [oppCard]);

  const res = AI.suggest(s, 3);
  const top = res.options[0];
  ok(!top.isPass, '有普通牌能压时应该压，而不是一味过牌', top.title);
  ok(!R.isBombMove(top.option.info),
    '【关键】中前期有普通压制手段时，不浪费炸弹', top.title);
  const bombOpt = res.options.filter(function (o) { return !o.isPass && R.isBombMove(o.option.info); })[0];
  if (bombOpt) {
    ok(bombOpt.score < top.score, '炸弹方案的得分低于普通压制方案（保炸弹的代价被计入了）',
      { 普通: top.score, 炸弹: bombOpt.score });
  }
  const all = (top.reasons || []).join(' ');
  ok(/炸/.test(all), '理由里交代了炸弹的保留价值', all.slice(0, 220));
}

// ============================================================
section('4. 过牌与出牌的手数成本必须同口径（曾经的 98% 过牌 bug）');
// ============================================================
{
  // 场上单张 ♦10，我手上有一张能压的 ♣A，且出掉 A 不拆任何结构
  const oppCard = mk(3, 10);
  const s = state(L, [
    hand([[2, 14], [0, 5], [1, 6], [3, 7], [0, 9], [1, 11], [3, 12], [2, 13]]),
    hand([[0, 3], [1, 4], [2, 8]]),
    hand([[1, 14], [2, 6], [0, 11], [1, 8]]),
    hand([[0, 4], [1, 9], [2, 12], [3, 13]])
  ], tableOf(1, [oppCard], L), [2], [oppCard]);   // 队友已走完 → 不构成「让牌」理由

  const res = AI.suggest(s, 99);
  const passOpt = res.options.filter(function (o) { return o.isPass; })[0];
  const playOpts = res.options.filter(function (o) { return !o.isPass; });
  const best = playOpts[0];

  ok(!!passOpt && !!best, '过牌与出牌都出现在候选里');
  if (passOpt && best) {
    const gap = passOpt.score - best.score;
    ok(Math.abs(gap) < 900,
      '【关键】过牌相对最优出牌没有「上千分」的结构性落差（口径已对齐）',
      { 过牌: passOpt.score, 最佳出牌: best.score, 落差: gap });
  }
}

// ============================================================
section('5. 能一手走完 —— 必须出完，不能过牌');
// ============================================================
{
  const oppCard = mk(3, 4);        // 场上单张 ♦4
  const s = state(L, [
    hand([[2, 14]]),               // 我：只剩一张 ♣A，出掉就走完
    hand([[0, 3], [1, 9]]),
    hand([[1, 8], [2, 12]]),
    hand([[0, 6], [3, 11]])
  ], tableOf(1, [oppCard], L), [], [oppCard]);

  const res = AI.suggest(s, 3);
  const top = res.options[0];
  ok(!top.isPass, '【关键】能一手走完时建议出牌', top.title);
  ok(/走完/.test((top.reasons || []).join(' ')), '理由里点明「出完就走完了」',
    (top.reasons || []).join(' ').slice(0, 160));
}

// ============================================================
section('6. 首出（无人出牌）—— 不存在过牌这个选项');
// ============================================================
{
  const s = state(L, [
    hand([[2, 14], [0, 5], [1, 6], [3, 7]]),
    hand([[0, 3], [1, 4]]),
    hand([[1, 8], [2, 12]]),
    hand([[0, 6], [3, 11]])
  ], { bestSeat: -1, bestMove: null, passed: [] }, [], []);

  const res = AI.suggest(s, 3);
  ok(res.options.every(function (o) { return !o.isPass; }),
    '首出时所有方案都是出牌（过牌非法）',
    res.options.map(function (o) { return o.title; }));
}

// ============================================================
console.log('\n' + '='.repeat(42));
console.log('  通过 ' + pass + ' / ' + (pass + fail));
if (fail) {
  console.log('  失败 ' + fail + ' 项：');
  failures.forEach(function (f) { console.log('    ✗ ' + f); });
} else {
  console.log('  决策判断全部通过 ✅');
}
console.log('='.repeat(42));
process.exit(fail ? 1 : 0);
