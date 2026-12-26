/**
 * tests/mind_test.js — 记牌 / 算牌 / 读牌 引擎的自检
 * 运行：node tests/mind_test.js
 */
'use strict';
var path = require('path');
var MP = path.join(__dirname, '..', 'miniprogram');
var C = require(path.join(MP, 'core', 'cards.js'));
var R = require(path.join(MP, 'core', 'rules.js'));
var E = require(path.join(MP, 'core', 'engine.js'));
var M2 = require(path.join(MP, 'core', 'mind.js'));

var pass = 0, fail = 0;
function ok(cond, msg) {
  if (cond) { pass++; console.log('  \u2713 ' + msg); }
  else { fail++; console.log('  \u2717 ' + msg); }
}
function near(a, b, tol, msg) { ok(Math.abs(a - b) <= tol, msg + '  (' + a.toFixed(3) + ' vs ' + b.toFixed(3) + ')'); }

function newGame(seed) {
  var n = seed || 1;
  var rand = function () { n = (n * 1103515245 + 12345) % 2147483648; return n / 2147483648; };
  return new E.Game({ level: 2, rand: rand, tribute: false });
}

console.log('\n=== 1. 记牌守恒 ===');
var g = newGame(7);
var M = M2.build(g.snapshot(0));
var sumOut = 0;
for (var r in M.outsideAll) sumOut += M.outsideAll[r];
ok(sumOut === 81, '我 27 张手牌 + 外面 81 张 = 108  (' + sumOut + ')');
ok(M.Nn + M.w === 81, '自然池 ' + M.Nn + ' + 逢人配 ' + M.w + ' = 外面 81 张（逢人配不重复计数）');
ok(M.myCount === 27, '我手上 27 张');
var rep = M2.report(M);
var chk = 0;
for (var i = 0; i < rep.length; i++) chk += rep[i].played + rep[i].mine + rep[i].outside;
ok(chk === 108, '报告表每张牌都有去向（已出+我手上+外面=108）  (' + chk + ')');

console.log('\n=== 2. 断张 / 关键牌 ===');
var g2 = newGame(3);
var st = g2.snapshot(0);
// 手工把 8 张 K 全部搬进我的"已出"记录，模拟 K 打完了
var kings = C.makeDeck().filter(function (c) { return c.r === 13; });
st.played = st.played.concat(kings);
st.hands[0] = st.hands[0].filter(function (c) { return c.r !== 13; });
var M3 = M2.build(st);
ok(M3.outsideAll[13] === 0, 'K 已出 8 张 → 外面没有 K 了（断张）');
var keys = M2.keyReport(M3);
var kK = keys.filter(function (k) { return k.r === 13; })[0];
ok(kK && kK.outside === 0 && kK.played === 8, '关键牌记忆里 K 显示 已出8 / 外面0');

console.log('\n=== 3. 概率单调性（单张越大越安全） ===');
var M4 = M2.build(newGame(11).snapshot(0));
var prev = 2;
var mono = true, samples = [];
[3, 5, 8, 10, 12, 14, 2].forEach(function (rr) {
  var info = { type: 'single', len: 1, value: C.singleValue({ s: 0, r: rr }, 2), ranks: [rr] };
  var p = M2.pAnyBeat(M4, info).prob;
  samples.push(C.RANK_CN[rr] + ':' + (p * 100).toFixed(0) + '%');
  if (p > prev + 0.02) mono = false;
  prev = p;
});
ok(mono, '单张出得越大，被压概率越低  [' + samples.join(' ') + ']');

console.log('\n=== 4. 大王单张：只有炸弹能压 ===');
var M5 = M2.build(newGame(5).snapshot(0));
var bigJoker = { type: 'single', len: 1, value: 15, ranks: [16] };
var pb = M2.rawBeat(M5, 20, bigJoker);
var pBombOnly = M2.pAnyBomb(M5, 20);
near(pb, pBombOnly, 1e-9, '大王单张被压概率 == 对方有炸弹的概率');
ok(pb < 0.9, '大王单张不是必被压（只有炸弹能压） ' + (pb * 100).toFixed(1) + '%');

console.log('\n=== 5. 对子 / 炸弹的合理性 ===');
var p3 = M2.rawBeat(M5, 20, { type: 'pair', len: 2, value: C.singleValue({ s: 0, r: 3 }, 2), ranks: [3] });
var pA = M2.rawBeat(M5, 20, { type: 'pair', len: 2, value: 12, ranks: [14] });
ok(p3 > pA, '对 3 比对 A 更容易被压  (' + (p3 * 100).toFixed(0) + '% vs ' + (pA * 100).toFixed(0) + '%)');
var b4 = M2.rawBeat(M5, 20, { type: 'bomb', len: 4, value: C.singleValue({ s: 0, r: 5 }, 2), ranks: [5] });
var b8 = M2.rawBeat(M5, 20, { type: 'bomb', len: 8, value: C.singleValue({ s: 0, r: 14 }, 2), ranks: [14] });
ok(b4 > b8, '小 4 炸比 8 炸更容易被压  (' + (b4 * 100).toFixed(0) + '% vs ' + (b8 * 100).toFixed(0) + '%)');
ok(b8 < 0.05, '8 张炸几乎压不动  ' + (b8 * 100).toFixed(1) + '%');

console.log('\n=== 6. 本墩已过牌 → 铁定压不住（掼蛋规则） ===');
var g6 = newGame(9);
var st6 = g6.snapshot(0);
st6.table = { bestSeat: 0, bestMove: null, passed: [1, 3] };
var M6 = M2.build(st6);
var info6 = { type: 'single', len: 1, value: 5, ranks: [6] };
ok(M2.pBeat(M6, 1, info6) === 0, '下家① 本墩已过牌 → 压不住的硬概率 0%');
ok(M2.pBeat(M6, 3, info6) === 0, '上家③ 本墩已过牌 → 压不住的硬概率 0%');
ok(M2.pBeat(M6, 2, info6) > 0, '对家② 没过牌 → 仍有概率');
var any = M2.pAnyBeat(M6, info6);
ok(any.detail.length === 3, 'pAnyBeat 会列出三家的逐一概率');
ok(Math.abs(any.prob - M2.pBeat(M6, 2, info6)) < 1e-9, '另两家已过牌 → 总概率只剩对家② 一家');

console.log('\n=== 7. 读牌：过掉对 K 之后再出对 A，他被读死 ===');
var g7 = newGame(13);
var st7 = g7.snapshot(0);
st7.table = { bestSeat: 1, bestMove: { cards: [], info: { type: 'pair', len: 2, value: 11, ranks: [13] } }, passed: [] };
st7.roundLog = [
  { seat: 1, cards: [], info: { type: 'pair', len: 2, value: 11, ranks: [13] }, pass: false, trickNo: 1 },
  { seat: 2, pass: true, trickNo: 1 },
  { seat: 3, pass: true, trickNo: 1 }
];
var M7 = M2.build(st7);
var blk = M2.passBlocked(M7, 2, { type: 'pair', len: 2, value: 12, ranks: [14] });
ok(blk !== null, '对家② 过掉对 K 的记录被识别（对 A 的要求 >= 对 K）');
var raw7 = M2.rawBeat(M7, (st7.hands[2] || []).length, { type: 'pair', len: 2, value: 12, ranks: [14] });
var corr7 = M2.pBeat(M7, 2, { type: 'pair', len: 2, value: 12, ranks: [14] });
ok(corr7 < raw7, '读牌修正后概率下降  (' + (raw7 * 100).toFixed(0) + '% → ' + (corr7 * 100).toFixed(0) + '%)');
near(corr7, raw7 * M7.hold, 1e-9, '修正幅度 = 藏牌余量 ' + M7.hold);
ok(M2.passBlocked(M7, 2, { type: 'pair', len: 2, value: 8, ranks: [9] }) === null,
   '出更小的对 9 不适用该约束（他可能藏着比 9 大的对子）');

console.log('\n=== 8. 送牌：队友能接住的概率 ===');
var M8 = M2.build(newGame(21).snapshot(0));
var small = { type: 'single', len: 1, value: C.singleValue({ s: 0, r: 3 }, 2), ranks: [3] };
var big = { type: 'single', len: 1, value: 13, ranks: [2] };
var f1 = M2.pPartnerBeat(M8, small);
var f2 = M2.pPartnerBeat(M8, big);
ok(f1.prob > f2.prob, '队友接小单张的概率 > 接级牌的概率  (' + (f1.prob * 100).toFixed(0) + '% vs ' + (f2.prob * 100).toFixed(0) + '%)');
ok(f1.size === 27, '队友手牌张数正确');

console.log('\n=== 8b. 被压概率拆分 + 最小压制代价 ===');
var M8b = M2.build(newGame(41).snapshot(0));
var bd = M2.beatBreakdown(M8b, { type: 'pair', len: 2, value: C.singleValue({ s: 0, r: 7 }, 2), ranks: [7] });
ok(bd.same + bd.bomb >= bd.total - 1e-9, '同型压 + 炸弹压 ≥ 总被压概率');
ok(bd.total >= bd.same && bd.total >= bd.bomb, '总概率是两条路的不相交并集');
var bdB = M2.beatBreakdown(M8b, { type: 'bomb', len: 4, value: C.singleValue({ s: 0, r: 3 }, 2), ranks: [3] });
ok(bdB.bomb === 0, '出一手炸弹时：不存在"靠炸弹压"这条路（只能靠更大的炸弹，已计入 same）');
var ch = M2.cheapest(M8b, { type: 'pair', len: 2, value: C.singleValue({ s: 0, r: 5 }, 2), ranks: [5] });
ok(ch && ch.level > 1, '能算出外面最小的压制牌  → ' + (ch ? ch.name : 'null'));
var chBig = M2.cheapest(M8b, { type: 'single', len: 1, value: 15, ranks: [16] });
ok(chBig === null, '大王单张：外面没有任何单张能压制（只有炸弹）');

console.log('\n=== 8c. 逢人配变不出王（合成牌池，精确验证） ===');
function synth(w, over) {
  var base = M2.build(newGame(41).snapshot(0));
  var m = Object.assign({}, base);
  m.cnt = {};
  for (var r = 2; r <= 16; r++) m.cnt[r] = (over && over[r]) || 0;
  m.Nn = 0;
  for (var r2 = 2; r2 <= 16; r2++) m.Nn += m.cnt[r2];
  m.w = w; m.N = m.Nn + w;
  return m;
}
ok(M2.pSameRank(synth(2, {}), 2, 13, 1) === 0, '池里只剩 2 张逢人配 → 压不过级牌（变不出比级牌更大的牌）');
ok(M2.pSameRank(synth(2, {}), 2, 12, 1) > 0.99, '池里只剩 2 张逢人配 → 却能压过 A（可以变身成级牌）');
ok(M2.pSameRank(synth(0, { 2: 4 }), 2, 12, 2) > 0.99, '池里 4 张级牌(打2)、无逢人配 → 抽 2 张必成对级牌，压过对 A');
ok(M2.pSameRank(synth(0, { 2: 4 }), 2, 13, 1) === 0, '池里只有级牌 → 压不过比级牌更大的牌（外面无王）');
ok(M2.pBiggerBomb(synth(0, { 2: 4 }), 4, { type: 'bomb', len: 4, value: 3, ranks: [5] }) > 0.99,
   '池里 4 张级牌 → 抓满就是级牌炸弹，能压过小 4 炸');
ok(M2.pBiggerBomb(synth(0, { 2: 3 }), 4, { type: 'bomb', len: 4, value: 3, ranks: [5] }) === 0,
   '池里只有 3 张级牌 → 成不了炸，压不过');
ok(M2.pBiggerBomb(synth(0, { 2: 4 }), 4, { type: 'bomb', len: 4, value: 13, ranks: [2] }) === 0,
   '同样池子，我出级牌炸弹（同级最大）→ 他压不过');
var ch2 = M2.cheapest(synth(0, { 6: 4, 2: 4, 14: 8 }), { type: 'pair', len: 2, value: C.singleValue({ s: 0, r: 5 }, 2), ranks: [5] });
ok(ch2 && ch2.level === C.singleValue({ s: 0, r: 6 }, 2), '最小压制牌按牌力取（对 6，而不是级牌）→ ' + (ch2 ? ch2.name : 'null'));

console.log('\n=== 9. 残局牌型拆解 ===');
var s8 = M2.structGuess(8);
ok(s8.list.some(function (x) { return x.code === '125\u578b'; }), '8 张能识别出 125 型（1单+1对+5张炸）');
ok(s8.list.some(function (x) { return x.code === '44\u578b'; }), '8 张能识别出 44 型（双炸）');
var s4 = M2.structGuess(4);
ok(s4.list.some(function (x) { return x.code === '4\u5934\u70b8'; }), '4 张提示可能是炸弹');
ok(M2.structGuess(1).danger > M2.structGuess(11).danger, '越少张越危险（1 张 > 11 张）');

console.log('\n=== 10. 真实对局中滚动算牌 ===');
var g10 = newGame(31);
var okFlow = true, rounds = 0;
for (var t = 0; t < 400 && !g10.over; t++) {
  var Mx = M2.build(g10.snapshot(g10.turn));
  var hand = g10.hands[g10.turn];
  if (!hand.length) break;
  var req = g10.table.bestMove ? g10.table.bestMove.info : null;
  if (req) {
    var a = M2.pAnyBeat(Mx, req);
    if (!(a.prob >= 0 && a.prob <= 1)) okFlow = false;
    // 出牌权在自己以外的场上：概率必须是"还有牌可出的人"才是正数
  }
  var AI = require(path.join(MP, 'core', 'ai.js'));
  var mv = AI.aiMove(g10.snapshot(g10.turn), 'normal', Math.random);
  var res = mv && mv.pass ? g10.pass(g10.turn) : (mv ? g10.play(g10.turn, mv.cards, mv.info) : g10.pass(g10.turn));
  if (!res || res.ok === false) { okFlow = false; break; }
  rounds++;
}
ok(okFlow, '对局中每一手都能用算牌引擎评估且不抛错（共 ' + rounds + ' 手）');
console.log('  牌局结束? ' + g10.over + '  已出名次: ' + g10.finished.length);

console.log('\n========================================');
console.log('  通过 ' + pass + ' / ' + (pass + fail));
console.log('========================================\n');
process.exit(fail ? 1 : 0);
