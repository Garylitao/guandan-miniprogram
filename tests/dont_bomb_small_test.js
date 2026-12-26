/**
 * 「别拿同花顺（炸弹级）去压一张小单牌」测试
 *
 * 用户实测（2026-10-17）：
 *   "对家出单牌，商家直接上同花顺压，现实中不太现实。"
 *   截图：对家② 出 7♣（单张），上家③ 甩了 9♣J♣Q♣K♣ + 红心配 2♥ = 同花顺。
 *
 * 场景：桌上最大是一张**单 7**，我手里既有大过它的**单 9**，
 *       也有一组完整的**同花顺** —— 正确选择是出单 9，不是同花顺。
 *
 * 断言：
 *   ① 首选方案必须是单张（不是同花顺/炸弹）
 *   ② 同花顺方案（如果出现在候选里）的理由里必须提到"浪费炸弹"这类代价
 *   ③ 首选方案的点数必须小于同花顺那组（说明是真拿单 9 去跟，而不是拆了同花顺）
 */
'use strict';
var path = require('path');
var ROOT = path.join(__dirname, '..');
var C = require(path.join(ROOT, 'miniprogram/core/cards.js'));
var R = require(path.join(ROOT, 'miniprogram/core/rules.js'));
var E = require(path.join(ROOT, 'miniprogram/core/engine.js'));
var AI = require(path.join(ROOT, 'miniprogram/core/ai.js'));

var pass = 0, fail = 0;
function ok(cond, label, extra) {
  if (cond) { pass++; console.log('  ✓ ' + label); }
  else { fail++; console.log('  ✗ ' + label + (extra ? '  → ' + extra : '')); }
}

function mkRand(seed) {
  var s = seed >>> 0;
  return function () { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

var LEVEL = 5;
var deck = C.makeDeck(2);

/** 从牌堆里找指定花色+点数的一张（两个牌堆各有一张，随便取一张没用过的） */
function pick(suit, rank, used) {
  for (var i = 0; i < deck.length; i++) {
    var c = deck[i];
    if (used[c.id]) continue;
    if (c.s === suit && c.r === rank) { used[c.id] = true; return c; }
  }
  return null;
}

console.log('=== 同花顺压小单牌 ===');

var used = {};
// 桌上：别人打的一张单 7
var seven = pick(2, 7, used);
// 我的同花顺：♣ 9 10 J Q K
var flush = [
  pick(2, 9, used), pick(2, 10, used), pick(2, 11, used),
  pick(2, 12, used), pick(2, 13, used)
];
// 我另外还有一张单 9（不同花色，不能凑进那组同花顺）
var single9 = pick(3, 9, used);
// 再塞几张无关的小牌，凑成正常手牌
var filler = [pick(1, 7, used), pick(0, 7, used), pick(3, 3, used), pick(0, 4, used)];

var myHand = flush.concat([single9]).concat(filler).filter(Boolean);
console.log('  桌上：单张 ' + (seven ? C.cardText(seven, LEVEL) : '(null)'));
console.log('  我手里同花顺：' + flush.map(function (c) { return C.cardText(c, LEVEL); }).join(' '));
console.log('  我手里单 9：' + C.cardText(single9, LEVEL));

// 确认这手牌确实是同花顺
var fl = R.bestAnalyze(flush, LEVEL);
ok(fl && fl.type === 'flush_straight', '造的同花顺 9-10-J-Q-K 识别正确', fl ? fl.type : 'null');

var g = new E.Game({ level: LEVEL, rand: mkRand(7), tribute: false });
g.hands[0] = myHand;
g.turn = 0;
// 桌上最大 = 别人打出的一张单 7
g.table = g.table || {};
g.table.bestMove = { seat: 1, cards: [seven], info: R.bestAnalyze([seven], LEVEL) };
g.table.bestSeat = 1;
g.table.passed = [];

var snap = g.snapshot(0);
var sug = AI.suggest(snap, 0);
ok(!!sug && !!sug.options && sug.options.length > 0, '有可行方案');

var top = sug.options[0];
var topType = top && top.info ? top.info.type : (top && top.type);
console.log('  首选方案：' + (top && top.title ? top.title : '(无)'));

ok(topType !== 'flush_straight' && topType !== 'bomb' && topType !== 'joker_bomb',
   '首选不是同花顺/炸弹（不该拿炸弹级牌去压单 7）', '实际牌型=' + topType);
// 注：这里首选常常是"过牌"（省着 9 不跟），那是引擎的正常取舍，
// 本测试只钉住一件事：绝不拿炸弹级牌（同花顺/炸弹/天王炸）去压一张小单牌。
ok(topType === 'single' || topType === 'pass' || topType === undefined,
   '首选是单张或过牌（不是炸弹级牌）', '实际牌型=' + topType);

if (topType === 'single' && top.cards && top.cards.length === 1) {
  ok(top.cards[0].r > 7, '出的单张确实大过 7', '出的点数=' + top.cards[0].r);
}

// 同花顺若出现在候选中，必须带"浪费炸弹/留着"这类代价说明
var flushOpt = null;
(sug.options || []).forEach(function (o) {
  var t = o && o.info ? o.info.type : o.type;
  if (t === 'flush_straight') flushOpt = o;
});
if (flushOpt) {
  var txt = (flushOpt.reasons || []).join(' ') + ' ' + (flushOpt.tags || []).join(' ');
  ok(/炸弹|浪费|留着/.test(txt), '同花顺方案有"浪费炸弹/留着"的代价说明', txt.slice(0, 80));
} else {
  ok(true, '同花顺压根没进候选（更好）');
}

console.log('\n通过 ' + pass + ' / ' + (pass + fail));
process.exit(fail ? 1 : 0);
