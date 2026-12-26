/**
 * tests/solver_test.js — 蒙特卡洛推演求解器自测
 * 覆盖：抽样按座位正确 / 收益视角互斥 / 推演完成率 / 快策略合法性 / 结算奖金表 / MC 决策
 */
'use strict';
var path = require('path'); var MP = path.join(__dirname, '..', 'miniprogram');
var C = require(path.join(MP, 'core', 'cards.js'));
var E = require(path.join(MP, 'core', 'engine.js'));
var R = require(path.join(MP, 'core', 'rules.js'));
var MIND = require(path.join(MP, 'core', 'mind.js'));
var S = require(path.join(MP, 'core', 'solver.js'));
var AI = require(path.join(MP, 'core', 'ai.js'));

var pass = 0, fail = 0;
function ok(c, name, extra) {
  if (c) { pass++; console.log('  ✓ ' + name + (extra ? '  ' + extra : '')); }
  else { fail++; console.log('  ✗ ' + name + (extra ? '  ' + extra : '')); }
}
function mkRand(seed) { var n = seed; return function () { n = (n * 1103515245 + 12345) % 2147483648; return n / 2147483648; }; }

console.log('\n=== 求解器测试：结算奖金表（队伍视角） ===');
(function () {
  // 我方（0 队）双上：0、2 名 → 升 3 级
  var a = S.payoffOf([0, 2, 1, 3], 0);
  ok(a.step === 3 && a.double && a.head, '双上 = 升 3 级', 'step=' + a.step);
  var b = S.payoffOf([0, 1, 2, 3], 0);
  ok(b.step === 2, '头游+三游 = 升 2 级', 'step=' + b.step);
  var c = S.payoffOf([0, 1, 3, 2], 0);
  ok(c.step === 1, '头游+末游 = 升 1 级', 'step=' + c.step);
  var d = S.payoffOf([1, 3, 0, 2], 0);
  ok(d.step === 0 && d.head === false, '对手头游 = 升 0 级', 'step=' + d.step);
  // 同一名次，换个视角必须互补
  var e = S.payoffOf([0, 2, 1, 3], 1);
  ok(e.step === 0, '同一名次从 1 队视角看 = 0 级（视角不能写死）', 'step=' + e.step);
  var f = S.payoffOf([1, 3, 0, 2], 1);
  ok(f.step === 3 && f.double, '1 队视角双上 = 升 3 级', 'step=' + f.step);
})();

console.log('\n=== 求解器测试：隐藏手牌抽样（按座位，4 个视角） ===');
(function () {
  var rand = mkRand(2024);
  var g = new E.Game({ level: 2, rand: rand, tribute: false });
  var mixed = false, allOk = true, conserve = true, mineOk = true;
  for (var seat = 0; seat < 4; seat++) {
    var st = g.snapshot(seat);
    var M = MIND.build(st);
    for (var t = 0; t < 25; t++) {
      var h = S.sampleHands(M, rand);
      for (var s = 0; s < 4; s++) {
        if (h[s].length !== (st.hands[s] || []).length) { allOk = false; break; }
      }
      var tot = h.reduce(function (x, y) { return x + y.length; }, 0);
      var want = st.hands.reduce(function (x, y) { return x + y.length; }, 0);
      if (tot !== want) conserve = false;
      var mr = h[seat].map(function (x) { return x.r + ':' + x.s; }).sort().join(',');
      var rr = st.hands[seat].map(function (x) { return x.r + ':' + x.s; }).sort().join(',');
      if (mr !== rr) mineOk = false;
    }
  }
  ok(allOk, '三家张数与真实局面一致（0/1/2/3 四个视角各 25 次）');
  ok(conserve, '张数守恒：四家之和 = 场上剩余总张数');
  ok(mineOk, '决策者本人手牌原样保留，不被抽样改写');
  // 未见牌不能出现在别人手里
  var st0 = g.snapshot(0), M0 = MIND.build(st0), bad = 0;
  var seen = {};
  for (var i = 0; i < 4; i++) (st0.hands[i] || []).forEach(function (c) { seen[c.id] = 1; });
  for (var q = 0; q < 40; q++) {
    var hh = S.sampleHands(M0, rand);
    for (var s2 = 1; s2 < 4; s2++) hh[s2].forEach(function (c) { if (seen[c.id]) bad++; });
  }
  ok(bad === 0, '已出的牌绝不会被抽样回任意一家手里', 'bad=' + bad);
})();

console.log('\n=== 求解器测试：推演可打完 & 快策略合法 ===');
(function () {
  // 直接构造一个"中局、轮到我首出"的局面，不靠随机自对局去撞（撞不到就会 flaky）
  var g = new E.Game({ level: 2, tribute: false });
  g.hands = [g.hands[0].slice(0, 11), g.hands[1].slice(0, 9), g.hands[2].slice(0, 8), g.hands[3].slice(0, 6)];
  g.turn = 0; g.leader = 0;
  g.table = { bestSeat: -1, bestMove: null, passed: [] };
  var st = g.snapshot(0), M = MIND.build(st);
  var sug = AI.suggest(st, 6, { mc: false });
  var opts = sug.options.filter(function (x) { return !x.isPass; }).map(function (x) { return x.option; });
  ok(opts.length >= 2, '中局首出拿到至少 2 个可出方案用于推演对照', opts.length + ' 个（我方 ' + g.hands[0].length + ' 张，三家 ' + g.hands[1].length + '/' + g.hands[2].length + '/' + g.hands[3].length + ' 张）');
  var before = { r: S.STATS.rollouts, f: S.STATS.finished, i: S.STATS.illegal, s: S.STATS.stuck };
  var opts = [];
  var sug = AI.suggest(st, 6, { mc: false });
  for (var k = 0; k < sug.options.length; k++) if (!sug.options[k].isPass) opts.push(sug.options[k].option);
  ok(opts.length >= 2, '拿到至少 2 个可出方案用于推演对照', opts.length + ' 个');
  var st2 = S.evaluate(st, M, opts, { trials: 60, moveFn: S.quickMove, seed: 31 });
  var dR = S.STATS.rollouts - before.r, dF = S.STATS.finished - before.f;
  var dI = S.STATS.illegal - before.i, dS = S.STATS.stuck - before.s;
  ok(dR > 0, '推演真的跑了', dR + ' 次');
  ok(dS === 0, '没有一次推演卡死', 'stuck=' + dS);
  ok(dF / Math.max(1, dR) >= 0.95, '推演完成率 ≥ 95%', (dF / dR * 100).toFixed(1) + '%');
  ok(dI / Math.max(1, dR) <= 0.05, '快策略非法出牌率 ≤ 5%', (dI / dR * 100).toFixed(2) + '%');
  var inRange = true;
  for (var z = 0; z < st2.length; z++) {
    if (!(st2[z].step >= 0 && st2[z].step <= 3)) inRange = false;
    if (st2[z].trials <= 0) inRange = false;
  }
  ok(inRange, '各方案推演收益都在 0~3 级且都有有效抽样');
})();

console.log('\n=== 求解器测试：MC 决策能选中"一步走完" ===');
(function () {
  // 构造：我手上是一手能打完的牌，其他家各 1 张 → 推演必须让"一把走完"收益最高
  function mk(s, r, id) { return { s: s, r: r, id: id }; }
  var myHand = [mk(3, 3, 'z1'), mk(0, 3, 'z2'), mk(2, 3, 'z3')];      // 三张 3（均非逢人配）
  var hands = [myHand, [mk(0, 4, 'y1')], [mk(0, 5, 'y2')], [mk(0, 6, 'y3')]];
  var pos = {
    level: 2, hands: hands, turn: 0,
    finished: [], played: [], roundLog: [], trickNo: 1,
    table: { bestMove: null, bestSeat: -1, passed: [] }
  };
  var M = MIND.build(E.fromPosition(pos).snapshot(0));
  var cands = [{ cards: myHand.slice(), info: null, tag: '一把走完' },
               { cards: [myHand[0]], info: null, tag: '先出一张' }];
  var res = S.evaluate(E.fromPosition(pos).snapshot(0), M, cands, { trials: 40, moveFn: S.quickMove, seed: 5 });
  ok(res[0].step >= res[1].step, '推演判定：一把走完 ≥ 先出一张',
     '一把走完 ' + res[0].step.toFixed(2) + ' 级 vs 先出一张 ' + res[1].step.toFixed(2) + ' 级');
  ok(res[0].headRate >= res[1].headRate, '一把走完的拿头游概率更高',
     (res[0].headRate * 100).toFixed(0) + '% vs ' + (res[1].headRate * 100).toFixed(0) + '%');
})();

console.log('\n=== 求解器测试：视角守卫 ===');
(function () {
  var rand = mkRand(909);
  var g = new E.Game({ level: 2, rand: rand, tribute: false });
  var mv = AI.aiMove(g.snapshot(0), 'normal', rand, { mc: false });
  if (mv && !mv.pass) g.play(0, mv.cards, mv.info);
  if (g.turn === 0) g.pass(0);                       // 让当前出牌方不是 0 号位
  var st = g.snapshot(0), M = MIND.build(st);
  var opts = [{ cards: [st.hands[0][0]] }];
  var res = S.evaluate(st, M, opts, { trials: 20, moveFn: S.quickMove });
  ok(res.length === 1 && res[0].trials === 0,
     '旁观视角（seat≠turn）不产出推演抽样，调用方自然回落启发式',
     'turn=' + st.turn + ' seat=' + st.seat + ' trials=' + res[0].trials);
})();

console.log('\n=== 求解器测试：性能 ===');
(function () {
  var g = new E.Game({ level: 2, tribute: false });
  g.hands = [g.hands[0].slice(0, 10), g.hands[1].slice(0, 8), g.hands[2].slice(0, 7), g.hands[3].slice(0, 5)];
  g.turn = 0; g.leader = 0;
  g.table = { bestSeat: -1, bestMove: null, passed: [] };
  var st = g.snapshot(0), M = MIND.build(st);
  ok(st.seat === st.turn, '性能测试局面取自当前出牌方视角', 'turn=' + st.turn + ' 我方剩 ' + g.hands[0].length + ' 张');
  var sug = AI.suggest(st, 5, { mc: false });
  var t = Date.now();
  for (var i = 0; i < 50; i++) S.evaluate(st, M, sug.options, { trials: 140, moveFn: S.quickMove, budgetMs: 420 });
  var dt = (Date.now() - t) / 50;
  ok(dt < 300, '残局单次推演（5 方案 × 140 抽样）< 300ms', dt.toFixed(1) + 'ms');
})();

console.log('\n========== 求解器结果 ==========');
console.log('通过 ' + pass + ' 项，失败 ' + fail + ' 项');
process.exitCode = fail ? 1 : 0;
