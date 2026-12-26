/**
 * 推荐方案合法性测试
 *
 * 用户实测反馈（截图）：本墩最大是一张【大王】，右栏却推荐「出【三连对】推荐指数 100」，
 * 照着点 → 出牌 → 红字「压不过：单张，你需要同类型更大的牌或炸弹」。
 * 推荐和规则当场打架，这在学习场景里是最伤人的。
 *
 * 这个测试把那类局面直接造出来（含"队友领先"这条触发过 bug 的分支），
 * 断言：suggest() 返回的每一个方案，只要不是过牌，就必须真的压得过当前本墩。
 *
 * 跑：node tests/suggest_legality_test.js
 */
const E = require('../miniprogram/core/engine.js');
const AI = require('../miniprogram/core/ai.js');
const R = require('../miniprogram/core/rules.js');
const C = require('../miniprogram/core/cards.js');

const LEVEL = 2;
const DECK = C.makeDeck();
const RANKS = [...new Set(DECK.map(c => c.r))].sort((a, b) => a - b);
const BIG = RANKS[RANKS.length - 1];      // 大王
const SMALL = RANKS[RANKS.length - 2];    // 小王

/** 取指定 [点数, 花色] 的牌（花色 0-3）；花位传 null 表示只按点数找（大小王不分花色） */
function cards(spec) {
  return spec.map(([r, s]) => {
    const c = (s === null || s === undefined)
      ? DECK.find(x => x.r === r)
      : DECK.find(x => x.r === r && x.s === s);
    if (!c) throw new Error('牌不存在: r=' + r + ' s=' + s);
    return c;
  });
}

/** 造一个"轮到我、本墩是某手牌"的局面，取建议 */
function scenario(handSpec, tableSpec, bestSeat) {
  const game = new E.Game({ level: LEVEL, teamLevels: [LEVEL, LEVEL], tribute: false });
  game.hands[0] = cards(handSpec);
  game.turn = 0;
  const tableCards = tableSpec ? cards(tableSpec) : null;
  game.table = {
    bestSeat: tableCards ? bestSeat : -1,
    bestMove: tableCards ? { cards: tableCards, info: R.bestAnalyze(tableCards, LEVEL) } : null,
    passed: []
  };
  const res = AI.suggest(game.snapshot(0), 3);
  return { req: game.table.bestMove ? game.table.bestMove.info : null, res: res };
}

let pass = 0, fail = 0;
function ok(cond, label, extra) {
  if (cond) { pass++; console.log('  ✅ ' + label); }
  else { fail++; console.log('  ❌ ' + label + (extra ? '  → ' + extra : '')); }
}

/** 通用断言：所有非过牌方案都必须压得过；返回统计 */
function audit(name, handSpec, tableSpec, bestSeat, expect) {
  const r = scenario(handSpec, tableSpec, bestSeat);
  const opts = (r.res && r.res.options) || [];
  const plays = opts.filter(o => !o.isPass);
  const passes = opts.filter(o => o.isPass);
  const illegal = plays.filter(o => !R.canBeat(o.option.info, r.req, LEVEL));

  console.log('\n【' + name + '】本墩=' + (r.req ? R.explainType(r.req) : '无（首出）') +
    ' · 本墩最大是' + (bestSeat === 2 ? '队友' : '对手') + '出的 · 方案 ' + opts.length + ' 个');

  ok(illegal.length === 0, '没有任何方案是"压不过"的',
    illegal.length ? illegal.map(o => o.title + ' / ' + R.explainType(o.option.info)).join(' , ') : '');

  if (expect.onlyPass) {
    ok(plays.length === 0, '一个能压的都没有 → 只给过牌',
      plays.length ? '却给了: ' + plays.map(o => o.title).join(' , ') : '');
    ok(passes.length >= 1, '过牌方案存在', passes.length ? '' : '连过牌都没有');
  }
  if (expect.mustHavePlay) {
    ok(plays.length >= 1, '有合法跟牌方案时不能只给过牌');
  }
  if (expect.forbidTypes && expect.forbidTypes.length) {
    expect.forbidTypes.forEach(t => {
      const hit = plays.filter(o => o.option.info && o.option.info.type === t);
      ok(hit.length === 0, '绝不能出现【' + t + '】这种压不过的牌型',
        hit.length ? hit.map(o => o.title).join(' , ') : '');
    });
  }
  return r;
}

console.log('='.repeat(74));
console.log('大王=' + BIG + ' 小王=' + SMALL + '（点数越大越大）');
console.log('='.repeat(74));

// 手牌 A：一堆单张对子，但**没有任何炸弹**（无四张同点、无同花顺）
const HAND_NO_BOMB = [
  [SMALL, null], [2, 1], [2, 3], [3, 0], [5, 1], [5, 3], [6, 0], [7, 0], [7, 3],
  [8, 2], [9, 1], [10, 2], [11, 0], [11, 1], [13, 0], [14, 0]
];

// 1. 用户截图里的局面：本墩是队友出的一张大王，手上没炸弹 → 只能过牌
audit('① 大王 + 队友领先 + 无炸弹',
  HAND_NO_BOMB, [[BIG, null]], 2,
  { onlyPass: true, forbidTypes: ['tube', 'straight', 'plate', 'pair', 'fullhouse'] });

// 2. 同样局面但是对手出的大王 → 还是只能过牌
audit('② 大王 + 对手领先 + 无炸弹',
  HAND_NO_BOMB, [[BIG, null]], 1, { onlyPass: true });

// 3. 有大王在手上，本墩是队友的小王 → 应该能给"大王单张压过"，也可能过牌
audit('③ 小王 + 队友领先 + 手上有大王',
  [[BIG, null], [2, 1], [5, 1], [7, 3], [9, 1], [11, 0], [13, 0]], [[SMALL, null]], 2,
  { mustHavePlay: true, forbidTypes: ['pair', 'tube', 'plate', 'fullhouse'] });

// 4. 本墩一对 K，手上只有单张和顺子，没有更大的对子也没炸弹 → 只能过牌
audit('④ 一对K + 手上没更大的对子',
  [[3, 0], [4, 0], [5, 0], [6, 0], [8, 1], [9, 2], [10, 3], [SMALL, null]],
  [[13, 0], [13, 1]], 1,
  { onlyPass: true, forbidTypes: ['straight', 'single', 'tube'] });

// 5. 本墩一对 K，手上有 4 张同点炸弹 → 炸弹合法
audit('⑤ 一对K + 手上有炸弹',
  [[3, 0], [3, 1], [3, 2], [3, 3], [8, 1], [9, 2], [10, 3], [SMALL, null]],
  [[13, 0], [13, 1]], 1, { mustHavePlay: true });

// 6. 本墩顺子 34567，手上只有更大的顺子 45678 → 合法
audit('⑥ 顺子 + 手上有更大的顺子',
  [[4, 0], [5, 0], [6, 0], [7, 0], [8, 0], [9, 1], [10, 2], [12, 3]],
  [[3, 0], [4, 1], [5, 2], [6, 3], [7, 1]], 1,
  { mustHavePlay: true, forbidTypes: ['single', 'pair'] });

// 7. 首出（本墩为空）→ 任何成型牌型都合法，不该被护栏误杀
audit('⑦ 首出（本墩为空）',
  HAND_NO_BOMB, null, -1, { mustHavePlay: true });

// 8. 复盘的健壮性：出完最后一手牌直接结束本局时，engine.play() 返回的是 endRound() 的
//    结果（只有 ok/roundOver/result，**没有 info**）。以前复盘代码直接读 info.type，
//    TypeError 又发生在 advance() 之前 → 本局结算画面永远不显示，整局看着卡死。
console.log('\n【⑧ 复盘缺 info 时不许抛异常】');
try {
  const g = new E.Game({ level: LEVEL, teamLevels: [LEVEL, LEVEL], tribute: false });
  const myHand = cards([[5, 1], [5, 3], [9, 0], [9, 1], [9, 2]]);
  g.hands[0] = myHand;
  g.turn = 0;
  const res = AI.suggest(g.snapshot(0), 3);
  AI.review({ cards: myHand }, res, LEVEL);                                     // 故意不传 info
  ok(true, 'AI.review() 缺 info 不抛异常');
  AI.review({ cards: myHand, info: R.bestAnalyze(myHand, LEVEL) }, res, LEVEL);
  ok(true, 'AI.review() 带 info 正常返回');
  AI.review({ pass: true }, res, LEVEL);
  ok(true, 'AI.review() 过牌不抛异常');
  AI.review({ cards: myHand }, null, LEVEL);
  ok(true, 'AI.review() 无建议时返回 null 不抛异常');
} catch (e) {
  ok(false, '复盘抛异常: ' + e.message);
}

console.log('\n' + '='.repeat(74));
console.log('通过 ' + pass + ' / ' + (pass + fail) + (fail ? '  ⚠️ 有 ' + fail + ' 项失败' : '  ✅ 全过'));
process.exit(fail ? 1 : 0);
