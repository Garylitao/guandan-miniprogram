/**
 * tests/run.js — 掼蛋引擎测试（node tests/run.js）
 * 覆盖：牌堆、牌型识别、大小比较、逢人配、手牌分解、AI 建议与理由、引擎状态机、AI 自对局
 */
'use strict';
var path = require('path');
var C = require(path.join(__dirname, '../miniprogram/core/cards.js'));
var R = require(path.join(__dirname, '../miniprogram/core/rules.js'));
var AI = require(path.join(__dirname, '../miniprogram/core/ai.js'));
var E = require(path.join(__dirname, '../miniprogram/core/engine.js'));

var pass = 0, fail = 0, failures = [];
function ok(cond, name, extra) {
  if (cond) { pass++; }
  else { fail++; failures.push(name + (extra ? '  → ' + extra : '')); }
}
function eq(a, b, name) { ok(a === b, name, 'got=' + a + ' want=' + b); }

// ---------- 造牌工具 ----------
function mk(spec) {
  // 'S10' / 'HA' / 'C2' / 'DK' / 'X' 小王 / 'Y' 大王
  var suitMap = { S: 0, H: 1, C: 2, D: 3 };
  var rankMap = { J: 11, Q: 12, K: 13, A: 14 };
  var s = spec[0];
  if (s === 'X') return { s: 4, r: 15, id: 900 };
  if (s === 'Y') return { s: 4, r: 16, id: 901 };
  var rest = spec.slice(1);
  var r = rankMap[rest] !== undefined ? rankMap[rest] : parseInt(rest, 10);
  return { s: suitMap[s], r: r, id: 0 };
}
var __id = 1;
function cards(str) {
  return str.split(' ').map(function (t) {
    var c = mk(t); c.id = __id++; return c;
  });
}
function ids(cs, base) { return cs.map(function (c, i) { c.id = base + i; return c; }); }

console.log('=== 1. 牌堆 ===');
var deck = C.makeDeck();
eq(deck.length, 108, '两副牌共 108 张');
var byRank = {};
deck.forEach(function (c) { byRank[c.r] = (byRank[c.r] || 0) + 1; });
eq(byRank[15], 2, '小王 2 张');
eq(byRank[16], 2, '大王 2 张');
eq(byRank[14], 8, 'A 共 8 张');
eq(byRank[5], 8, '5 共 8 张');

console.log('=== 2. 单张权重（打 5 时） ===');
var lv = 5;
function v(str) { return C.singleValue(mk(str), lv); }
ok(v('Y') > v('X'), '大王 > 小王');
ok(v('X') > v('H5'), '小王 > 级牌(红桃5)');
ok(v('H5') === v('S5'), '级牌权重与花色无关');
ok(v('S5') > v('HA'), '级牌 > A');
ok(v('HA') > v('HK'), 'A > K');
ok(v('HK') > v('H3'), 'K > 3');
ok(v('H3') > v('H2'), '3 > 2（掼蛋里 2 最小）');
ok(v('HJ') > v('H10'), 'J > 10');

console.log('=== 3. 牌型识别 ===');
function id(str, level) { return R.idRaw(cards(str), level || 5); }
eq(id('S3').type, 'single', '单张');
eq(id('S3 H3').type, 'pair', '对子');
eq(id('S3 H3 C3').type, 'triple', '三张');
eq(id('S3 H3 C3 S4 H4').type, 'fullhouse', '三带二');
eq(id('S3 H4 C5 S6 H7').type, 'straight', '顺子 3-7');
eq(id('S10 HJ CQ SK HA').type, 'straight', '顺子 10-A');
eq(id('S3 H4 C5 S6 H7').value, 7, '顺子点数=最大牌');
eq(id('S3 H3 C4 S4 H5 C5').type, 'tube', '三连对 334455');
eq(id('S3 H3 C3 S4 H4 C4').type, 'plate', '钢板 333444');
eq(id('S3 H3 C3 D3').type, 'bomb', '4 张炸弹');
eq(id('S3 H3 C3 D3 S3 H3 C3 D3').type, 'bomb', '8 张炸弹（两副同点）');
eq(id('S3 H3 C3 D3 S3 H3 C3 D3').len, 8, '8 张炸弹长度');
eq(id('S5 H5 C5 D5 S5 H5').type, 'bomb', '6 张炸弹');
eq(id('S2 H3 C4 S5 H6'), null, '含 2 的组不成顺子（2 最小，不参与顺子）');
eq(id('S3 H4 C5 S6 H7').type, 'straight', '顺子 3-7 合法');
eq(id('S3 H3 C3').type, 'triple', '三张（重复校验）');

console.log('=== 4. 同花顺 / 天王炸 ===');
var fs = id('S3 S4 S5 S6 S7');
eq(fs.type, 'flush_straight', '同花顺识别');
var jb = id('X X Y Y', 5);
eq(jb.type, 'joker_bomb', '天王炸识别');
function jbCards() {
  return [{ s: 4, r: 15, id: 501 }, { s: 4, r: 15, id: 502 }, { s: 4, r: 16, id: 503 }, { s: 4, r: 16, id: 504 }];
}
eq(R.idRaw(jbCards(), 5).type, 'joker_bomb', '天王炸（真实牌面）');

console.log('=== 5. 大小比较 ===');
function cmp(a, b, level) { return R.canBeat(a, b, level); }
var l = 5;
var p3 = id('S3 H3'), p4 = id('S4 H4');
ok(cmp(p4, p3, l), '对4 压 对3');
ok(!cmp(p3, p4, l), '对3 压不过 对4');
ok(cmp(p3, null, l), '首出任意合法牌型可出');
var lvlPair = id('S5 H5');   // 打5 → 级牌对
ok(cmp(lvlPair, id('SA HA', l), l), '级牌对 压 A对');
var b4 = id('S6 H6 C6 D6');
ok(cmp(b4, id('SA HA', l), l), '炸弹压普通牌型');
ok(!cmp(id('SA HA', l), b4, l), '普通牌型压不过炸弹');
ok(cmp(id('S7 H7 C7 D7 S7 H7 C7 D7'), b4, l), '8张炸压4张炸');
var fsMove = fs;
var b5 = id('S9 H9 C9 D9 S10', l);
ok(cmp(fsMove, b5, l), '同花顺 压 5 张炸弹');
var b6 = id('S9 H9 C9 D9 S9 H9', l);
ok(cmp(b6, fsMove, l), '6 张炸弹 压 同花顺');
ok(cmp(R.idRaw(jbCards(), 5), b6, l), '天王炸 压一切');

console.log('=== 6. 逢人配（万能牌） ===');
var lv2 = 2;   // 打 2 时红桃2是配
var w = mk('H2');
var three = cards('S7 C7 D7');
three.forEach(function (c, i) { c.id = 700 + i; });
w.id = 799;
var anal = R.analyze(three.concat([w]), lv2);
ok(anal.some(function (m) { return m.type === 'bomb' && m.len === 4; }), '3 张 + 红桃级牌 = 4 张炸弹');
var straightGap = ids(cards('S3 H4 C6 D7'), 800);   // 缺 5
var w2 = { s: 1, r: 2, id: 899 };
var anal2 = R.analyze(straightGap.concat([w2]), lv2);
ok(anal2.some(function (m) { return m.type === 'straight' && m.value === 7; }), '万能牌补顺子缺口（34567）');
ok(R.bestAnalyze(three.concat([w]), lv2).type === 'bomb', 'bestAnalyze 优先返回炸弹解释');

console.log('=== 7. 手牌分解 ===');
var hand27 = C.sortHand(C.shuffle(C.makeDeck()).slice(0, 13), 5);
var dec = AI.decompose(hand27, 5);
ok(dec.turns === dec.groups.length, 'turns 等于组数');
ok(dec.turns >= 1 && dec.turns <= 13, '手数在合理范围 1..13', 'turns=' + dec.turns);
// 结构测试：固定的 4 对 + 1 单张
var h2 = ids(cards('S3 H3 S4 H4 S5 H5 S6 H6 S9'), 100);
var d2 = AI.decompose(h2, 5);
// 注意：这一手里的 H5 是红桃级牌 = 逢人配。新版让配牌去补连续型，
// 于是拆成「三连对 345（配牌补 5）+ 66 + 9 = 3 手」，比旧的 5 手少 2 手。
ok(d2.turns === 3, '含配牌的 4 对 + 1 单 → 配牌补成三连对，3 手（旧版 5 手）', 'turns=' + d2.turns);
ok(d2.groups.some(function (g) { return g.type === 'tube' && g.wild === 1; }),
  '配牌被用来补三连对（减手数），而不是留着当单张/补对子');
// 不含配牌的 4 对 + 1 单，仍然是 5 手（守住原意）
var h2b = ids(cards('S3 C3 S4 C4 S6 C6 S7 C7 S9'), 200);
var d2b = AI.decompose(h2b, 5);
ok(d2b.groups.filter(function (g) { return g.type === 'pair'; }).length === 4, '识别出 4 个对子（无配牌时）');
ok(d2b.turns === 5, '无配牌的 4 对 + 1 单 = 5 手', 'turns=' + d2b.turns);

console.log('=== 8. 方案建议 + 中文理由 + 排名 ===');
var myHand = ids(cards('Y X S2 H2 C3 D4 S5 H6 C7 D8 S9 H10 CJ DQ SK HA'), 200);  // 16 张
var state = {
  level: 5, seat: 0, turn: 0,
  hands: [myHand, ids(cards('S3 H4 C5 D6'), 300), ids(cards('S3 H4 C5 D6'), 400), ids(cards('S3 H4 C5 D6'), 500)],
  finished: [], played: [],
  table: { bestSeat: -1, bestMove: null, passed: [] }
};
var sug = AI.suggest(state, 3);
ok(sug.options.length >= 2, '至少给出 2 个方案');
ok(sug.options[0].rank === 1 && sug.options[1].rank === 2, '方案有排名 1/2');
ok(sug.options[0].reasons.length > 0, '最优方案带有理由文字');
ok(/[\u4e00-\u9fa5]/.test(sug.options[0].reasons.join('')), '理由是中文');
ok(sug.options[0].normalized >= sug.options[1].normalized, '推荐指数随排名递减');
console.log('  · 最优方案：' + sug.options[0].title + '  推荐指数 ' + sug.options[0].normalized);
sug.options[0].reasons.slice(0, 4).forEach(function (r) { console.log('     - ' + r); });

console.log('=== 9. 能走完时必须走完 ===');
var outHand = ids(cards('S3 H4 C5 D6 S7'), 600);
var st2 = {
  level: 5, seat: 0, turn: 0,
  hands: [outHand, ids(cards('S9 H9 C9 D9 SK HA'), 610), ids(cards('S9 H9 C9 D9 SK HA'), 620), ids(cards('S9 H9 C9 D9 SK HA'), 630)],
  finished: [], played: [],
  table: { bestSeat: -1, bestMove: null, passed: [] }
};
var s2 = AI.suggest(st2, 3);
ok(!s2.options[0].isPass, '首出不能是过牌');
ok(s2.options[0].option.cards.length === 5, '最优方案是直接出完 5 张顺子', 'got ' + s2.options[0].option.cards.length);
ok(/走完/.test(s2.options[0].reasons.join('')), '理由里点明可以走完');

console.log('=== 10. 队友最大时应该让牌 ===');
var myHand2 = ids(cards('S9 H9 C3 D4 S5 H6 C7'), 700);
var partnerMove = { cards: ids(cards('SK HK'), 750), info: R.bestAnalyze(ids(cards('SK HK'), 751), 5) };
var st3 = {
  level: 5, seat: 0, turn: 0,
  hands: [myHand2, ids(cards('S3 H4', 760), 0), ids(cards('S3 H4 C5', 770), 0), ids(cards('S3 H4 C5', 780), 0)],
  finished: [], played: [],
  table: { bestSeat: 2, bestMove: partnerMove, passed: [1] }     // seat2 = 对家队友 已经最大
};
var s3 = AI.suggest(st3, 3);
ok(s3.options[0].isPass, '队友最大时，最优方案是过牌', 'got ' + s3.options[0].title);
console.log('  · ' + s3.options[0].title + ' / ' + s3.options[0].reasons[0]);

console.log('=== 11. 引擎状态机（出牌 / 过牌 / 校验） ===');
var g = new E.Game({ level: 5, rand: function () { return 0.42; }, tribute: false, firstSeat: 0 });
eq(g.hands.length, 4, '4 家手牌');
eq(g.hands[0].length + g.hands[1].length + g.hands[2].length + g.hands[3].length, 108, '手牌总数 108');
var passFirst = g.pass(g.turn);
ok(!passFirst.ok, '首出者不能过牌（本轮无牌可压）');
var bad = g.play(1, [g.hands[1][0]]);
ok(!bad.ok, '不是自己轮次不能出牌');
var notMine = g.play(0, [g.hands[1][0]]);
ok(!notMine.ok, '出别人手里的牌会被拒绝');
var p0 = g.play(0, [g.hands[0][0]]);
ok(p0.ok, '合法出牌成功');
eq(g.hands[0].length, 26, '出牌后手牌 -1');
var cur = g.turn;
var passOk = g.pass(cur);
ok(passOk.ok, '跟牌者可以过牌');
// 三家连过 → 清桌，出牌权回到本轮最大者
var a1 = g.pass(g.turn);
var a2 = g.pass(g.turn);
ok(a2.cleared === true, '三家连过后清桌', JSON.stringify(a2));
eq(g.turn, 0, '清桌后出牌权回到本轮最大者');

console.log('=== 12. AI 自对局（200 局，含进贡/升级） ===');
var stats = { rounds: 0, plays: 0, passes: 0, errors: [] };
for (var n = 0; n < 200; n++) {
  var seed = n * 7919 % 104729;
  var rnd = (function (s) {
    return function () { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; };
  })(seed + 13);
  var gg = new E.Game({
    level: 2 + (n % 13), rand: rnd, tribute: n % 3 !== 0,
    tributeOffer: n % 3 !== 0 ? { order: [0, 1, 2, 3] } : null,
    firstSeat: n % 4
  });
  var guard = 0;
  while (!gg.over && guard < 3000) {
    guard++;
    var seat = gg.turn;
    var mv = AI.aiMove(gg.snapshot(seat), ['easy', 'normal', 'hard', 'master'][n % 4], rnd);
    var res;
    if (mv.pass) { res = gg.pass(seat); stats.passes++; }
    else { res = gg.play(seat, mv.cards); stats.plays++; }
    if (!res.ok && !res.roundOver) {
      stats.errors.push('seed' + n + ' seat' + seat + ' ' + res.error);
      break;
    }
  }
  if (guard >= 3000) stats.errors.push('seed' + n + ' 死循环');
  if (gg.over && gg.result) stats.rounds++;
  if (gg.result) {
    var sum = 0;
    sum = gg.result.step;
    if (sum < 1 || sum > 3) stats.errors.push('seed' + n + ' 升级步数异常 ' + sum);
    if (gg.result.order.length !== 4) stats.errors.push('seed' + n + ' 名次数量异常');
  }
}
ok(stats.errors.length === 0, '200 局自对局无错误', stats.errors.slice(0, 4).join(' | '));
eq(stats.rounds, 200, '200 局全部正常结算');
console.log('  · 出牌次数 ' + stats.plays + '，过牌次数 ' + stats.passes);

console.log('=== 13. 进贡 / 抗贡 ===');
var g2 = new E.Game({ level: 5, rand: function () { return 0.1; }, tribute: true, tributeOffer: { order: [0, 1, 2, 3] } });
ok(g2.tributeInfo !== null, '产生了进贡信息');
if (g2.tributeInfo.gifts.length) {
  var gift = g2.tributeInfo.gifts[0];
  ok(C.singleValue(gift.card, 5) >= 10, '进贡的是最大的牌', JSON.stringify(gift.card));
  ok(g2.tributeInfo.returns.length >= 0, '头游可能有还贡');
  console.log('  · ' + (g2.tributeInfo.note || '' ));
} else {
  ok(g2.tributeInfo.antiTribute, '未进贡时说明是抗贡');
}

console.log('=== 14. 性能 ===');
var perfState = state;

// (a) 启发式路径：AI 对手走这条，必须快
var t1 = Date.now();
for (var pi = 0; pi < 200; pi++) AI.suggest(perfState, 3, { mc: false });
var dt1 = Date.now() - t1;
ok(dt1 < 8000, '200 次启发式建议 < 8s（AI 对手路径）', dt1 + 'ms');

// (b) 界面建议路径：含蒙特卡洛推演
var t0 = Date.now();
for (var pj = 0; pj < 200; pj++) AI.suggest(perfState, 3);
var dt = Date.now() - t0;
ok(dt < 30000, '200 次界面建议 < 30s（含蒙特卡洛推演）', dt + 'ms');

// (c) 强制推演的单次预算
var t2 = Date.now();
var r2 = AI.suggest(perfState, 3, { mc: true, trials: 40 });
var dt2 = Date.now() - t2;
ok(dt2 < 900, '蒙特卡洛推演单次建议 < 900ms', dt2 + 'ms');
var hasMC = false;
for (var oi = 0; oi < (r2.options || []).length; oi++) if (r2.options[oi].mc && r2.options[oi].mc.trials) hasMC = true;
ok(hasMC, '方案数据里带上推演统计（供界面展示胜率）');
console.log('  · 启发式 ' + (dt1 / 200).toFixed(1) + 'ms/次；界面（含推演）平均 ' + (dt / 200).toFixed(1) + 'ms/次');

console.log('\n========== 结果 ==========');
console.log('通过 ' + pass + ' 项，失败 ' + fail + ' 项');
if (failures.length) { failures.forEach(function (f) { console.log('  ✗ ' + f); }); process.exit(1); }
console.log('全部通过 ✅');
