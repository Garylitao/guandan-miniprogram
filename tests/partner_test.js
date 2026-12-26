/**
 * tests/partner_test.js — 「送对家走 / 带牌」的决策断言
 *
 * 用户要求：「比如送对家走或者是对家要先走的时候能不能够带动一下，
 * 就是自己像这种技巧要再多学习一下。」
 *
 * 这块的核心不是"我出什么好"，而是"对家要走，他需要什么牌型"：
 *   对家剩 1 张 → 只有单张能走
 *   对家剩 2 张 → 多半是对子
 *   对家剩 3 张 → 单张或对子
 * 我拿发牌权时就应该出那种牌型给他搭桥；出了他接不上的牌型 = 白发牌权。
 *
 * 用法： node tests/partner_test.js
 */
'use strict';
const path = require('path');
const base = path.join(__dirname, '..', 'miniprogram', 'core');
const AI = require(path.join(base, 'ai.js'));
const R = require(path.join(base, 'rules.js'));

let pass = 0, fail = 0;
const failures = [];
function ok(cond, label, extra) {
  if (cond) { pass++; return true; }
  fail++;
  failures.push(label + (extra !== undefined ? '　→ 实际: ' + JSON.stringify(extra) : ''));
  return false;
}
function section(t) { console.log('\n=== ' + t + ' ==='); }

let uid = 0;
function mk(s, r) { return { s: s, r: r, id: 9000 + (uid++) }; }
/** "1-3" 这种写法批量造牌（1=方块 2=梅花 3=红桃 4=黑桃） */
function hand(list) { return list.map(function (x) { return mk(x[0], x[1]); }); }

/** 造一副 13 张的对手手牌（不参与断言，只保证牌数真实） */
function filler(seed) {
  const out = [];
  const ranks = [6, 7, 8, 9, 10, 11, 12, 13, 14, 2, 3, 4, 5];
  for (let i = 0; i < 13; i++) out.push(mk(((seed + i) % 4) + 1, ranks[(i + seed) % 13]));
  return out;
}

function state(hands, table, finished, played) {
  return {
    level: 2, hands: hands, seat: 0, turn: 0,
    table: table || { bestSeat: -1, bestMove: null, passed: [] },
    finished: finished || [], played: played || [], roundLog: []
  };
}

/** 从 suggest(...).all 里取某牌型里分最高的那个方案 */
function bestOfType(res, type) {
  let best = null;
  res.all.forEach(function (it) {
    const o = it.option;
    if (!o || o.pass || !o.info) return;
    if (o.info.type !== type) return;
    const sc = it.eval ? it.eval.score : 0;
    if (!best || sc > best.score) {
      best = { score: sc, info: o.info, cards: o.cards, reasons: (it.eval && it.eval.reasons) || [] };
    }
  });
  return best;
}
function hasReason(res, re) {
  return res.all.some(function (it) {
    return (it.eval && it.eval.reasons || []).some(function (r) { return re.test(r); });
  });
}

// ================================================================
section('① 对家报单（剩 1 张）+ 我拿发牌权 → 该送单张');
{
  // 我手上有对子(3)、也有一堆单张。对家只剩 1 张。
  const hands = [
    hand([[1, 3], [2, 3], [1, 5], [1, 7], [1, 9], [1, 11], [1, 13], [1, 14]]),  // 我
    filler(1),                                                                  // 下家①
    hand([[1, 4]]),                                                             // 对家② 只剩 1 张
    filler(3)                                                                   // 上家③
  ];
  const st = state(hands);
  const res = AI.suggest(st, 99);
  const single = bestOfType(res, 'single');
  const pair = bestOfType(res, 'pair');
  ok(!!single, '应该能找出单张方案');
  ok(!!pair, '应该能找出对子方案');
  if (single && pair) {
    ok(single.score > pair.score,
      '队友报单时，出单张（送他走）的分必须高于出对子',
      { 单张: single.score, 对子: pair.score });
  }
  ok(hasReason(res, /送对家走/), '理由里应出现「送对家走」');
  ok(single && single.reasons.some(r => /只剩 1 张.*靠单张/.test(r)),
    '单张方案的理由要点明"队友只剩 1 张、要靠单张才能走"', single && single.reasons);
}

// ================================================================
section('② 对家剩 2 张 + 我拿发牌权 → 该送对子');
{
  const hands = [
    hand([[1, 3], [2, 3], [1, 5], [1, 7], [1, 9], [1, 11], [1, 13], [1, 14]]),
    filler(1),
    hand([[1, 4], [2, 4]]),                    // 对家② 剩 2 张，多半是对子
    filler(3)
  ];
  const st = state(hands);
  const res = AI.suggest(st, 99);
  const pair = bestOfType(res, 'pair');
  ok(!!pair, '应该能找出对子方案');
  ok(hasReason(res, /剩 2 张|对子/), '理由里应说明队友需要的是对子');
  const hit = res.all.some(function (it) {
    const o = it.option;
    return o && o.info && o.info.type === 'pair' &&
      (it.eval.reasons || []).some(r => /送对家走：队友.*只剩 2 张/.test(r));
  });
  ok(hit, '对子方案要带上"队友只剩 2 张、要走就得靠对子"的理由');
}

// ================================================================
section('③ 对家报单，我却准备甩对子 → 必须被扣分并提醒拆牌');
{
  const hands = [
    hand([[1, 3], [2, 3], [1, 5], [1, 7], [1, 9], [1, 11], [1, 13], [1, 14]]),
    filler(1),
    hand([[1, 4]]),                            // 对家② 剩 1 张
    filler(3)
  ];
  const st = state(hands);
  const res = AI.suggest(st, 99);
  const pairEval = res.all.find(function (it) {
    return it.option && it.option.info && it.option.info.type === 'pair';
  });
  ok(!!pairEval, '应该能找到对子方案');
  if (pairEval) {
    const rs = pairEval.eval.reasons || [];
    ok(rs.some(r => /该拆对子\/拆三张出一个单张|他永远接不上/.test(r)),
      '对子方案必须提醒"队友接不上、该拆单送"', rs);
    ok((pairEval.eval.tags || []).some(t => /没送到点上|该拆单送对家/.test(t)),
      '对子方案应打上"没送到点上 / 该拆单送对家"标签', pairEval.eval.tags);
  }
  const single = bestOfType(res, 'single');
  ok(single && pairEval && single.score > pairEval.eval.score,
    '此时单张的分必须高于对子', single && pairEval ? { 单张: single.score, 对子: pairEval.eval.score } : null);
}

// ================================================================
section('④ 分工：对家明显比我少、这墩在跟牌 → 提示"让队友走、我守门"');
{
  const hands = [
    // 我 15 张（含一对 A，能压过场上的对 K），对家只剩 5 张
    hand([[1, 14], [2, 14], [1, 3], [1, 5], [1, 7], [1, 9], [1, 11], [1, 13],
      [3, 6], [3, 8], [3, 10], [3, 12], [2, 9], [2, 11], [2, 13]]),
    filler(1),
    hand([[1, 4], [2, 4], [3, 4], [1, 6], [1, 8]]),      // 对家② 只剩 5 张
    filler(3)
  ];
  // 场上：上家③ 出了一对 K，轮到我压。
  // 注意 info 必须用引擎自己算 —— info.value 是 0 基排序值（对K=11、对A=12），
  // 不是牌面点数，手写 value 会得到"压不过"的假结果。
  const kPair = hand([[1, 13], [2, 13]]);
  const table = {
    bestSeat: 3, passed: [],
    bestMove: { cards: kPair, info: R.bestAnalyze(kPair, 2) }
  };
  const st = state(hands, table);
  // 先确认这手确实有能压过对 K 的牌（否则根本没有出牌方案可评）
  const cands = AI.candidates(hands[0], 2, { info: table.bestMove.info });
  ok(cands.length > 0, '构造前提：我手上得有能压过对 K 的牌', cands.length);
  const res = AI.suggest(st, 99);
  // 理由层只有 2 个名额，且 2026-10 起「名次」优先级高于「分工」：
  // 队友牌最少时，edPlan 会给出"目标双上"这条更有用的读数，把「分工」挤出去。
  // 所以这里两种都算通过 —— 真正要守的是下面的 tag（行为），不是某句话的面子。
  ok(hasReason(res, /分工：队友.*让队友走|让他走|名次：.*队友最快.*双上/),
    '应出现"分工/名次·目标双上"这类让队友走的理由');
  const tagged = res.all.some(it => (it.eval.tags || []).some(t => t === '让队友走'));
  ok(tagged, '应有方案被打上「让队友走」标签');
}

// ================================================================
section('⑤ 对家已经走完（已头游）→ 不该再出"送对家走"');
{
  const hands = [
    hand([[1, 3], [2, 3], [1, 5], [1, 7], [1, 9], [1, 11], [1, 13], [1, 14]]),
    filler(1),
    [],                                        // 对家② 已走完
    filler(3)
  ];
  const st = state(hands, null, [2]);          // finished 里有 2
  const res = AI.suggest(st, 99);
  ok(!hasReason(res, /送对家走/), '队友已走完时不应再有"送对家走"的理由');
}

// ================================================================
section('⑥ 名次意识：对家已头游 → 必须全力保二游（双上升 3 级）');
{
  // 对家② 已经头游（finished[0] === 2）。场上还剩 4 人里 3 人。
  // 对手只剩 3 张，我必须抢二游 = 双上。
  const hands = [
    hand([[1, 14], [2, 14], [1, 3], [1, 5], [1, 7], [1, 9], [1, 11], [1, 13],
      [3, 6], [3, 8], [3, 10], [3, 12], [2, 9]]),
    hand([[1, 4], [2, 4], [3, 4]]),                        // 下家① 只剩 3 张，正在冲刺
    [],                                                     // 对家② 已头游
    filler(3)
  ];
  const kPair = hand([[1, 13], [2, 13]]);
  const table = { bestSeat: 3, passed: [], bestMove: { cards: kPair, info: R.bestAnalyze(kPair, 2) } };
  const st = state(hands, table, [2]);                      // finished = [2] → 对家已头游
  const res = AI.suggest(st, 99);
  ok(hasReason(res, /队友已经头游|保二游|双上/), '应出现"队友已头游、保二游冲双上"的理由');
  const tagged = res.all.some(it => (it.eval.tags || []).some(t => /保二游/.test(t)));
  ok(tagged, '应有方案被打上「保二游」标签');
}

// ================================================================
section('⑦ 名次意识：对手已头游 → 争二游（一三名升 2 级），不能躺平');
{
  const hands = [
    hand([[1, 14], [2, 14], [1, 3], [1, 5], [1, 7], [1, 9], [1, 11], [1, 13],
      [3, 6], [3, 8], [3, 10], [3, 12], [2, 9]]),
    [],                                                     // 下家① 已头游
    hand([[1, 4], [2, 4], [3, 4], [1, 6]]),                 // 对家② 剩 4 张
    filler(3)
  ];
  const kPair = hand([[1, 13], [2, 13]]);
  const table = { bestSeat: 3, passed: [], bestMove: { cards: kPair, info: R.bestAnalyze(kPair, 2) } };
  const st = state(hands, table, [1]);                      // finished = [1] → 对手头游
  const res = AI.suggest(st, 99);
  ok(hasReason(res, /对手已经头游|争二游|一三名/), '应出现"对手已头游、争二游 → 一三名"的理由');
}

// ================================================================
section('⑧ 名次：没人走完时，不该出现"保二游/争二游"的话');
{
  const hands = [
    hand([[1, 3], [2, 3], [1, 5], [1, 7], [1, 9], [1, 11], [1, 13], [1, 14]]),
    filler(1), hand([[1, 4], [2, 4]]), filler(3)
  ];
  const res = AI.suggest(state(hands), 99);
  ok(!hasReason(res, /保二游|争二游|已经头游/),
    '开局没人走完时不应出现名次相关的话');
}

// ================================================================
console.log('\n' + '='.repeat(56));
if (fail === 0) {
  console.log('送对家走 / 带牌：' + pass + '/' + pass + ' 全部通过 ✅');
} else {
  console.log('送对家走 / 带牌：' + pass + ' 通过 / ' + fail + ' 失败 ❌');
  failures.forEach(f => console.log('  ✗ ' + f));
}
process.exit(fail === 0 ? 0 : 1);
