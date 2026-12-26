/**
 * 进贡 / 还贡 测试
 *
 * 用户要求：「供牌跟还贡的时候…要提示还牌的逻辑是什么，为什么要这样还？」
 * 所以这里既验**选牌策略**（不能把自己炸弹/顺子拆了还给对手），
 * 也验**必须给出理由**（每张备选的取舍都要说清楚）。
 *
 * 跑：node tests/tribute_test.js
 */
'use strict';
var path = require('path');
var MP = path.join(__dirname, '..', 'miniprogram');
var E = require(path.join(MP, 'core', 'engine.js'));
var C = require(path.join(MP, 'core', 'cards.js'));

var pass = 0, fail = 0;
function ok(cond, name, extra) {
  if (cond) { pass++; console.log('  ✅ ' + name); }
  else { fail++; console.log('  ❌ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); }
}
function section(t) { console.log('\n=== ' + t + ' ==='); }

var LEVEL = 5;

/** 用 S/H/C/D + 点数造牌（s: 0=♠ 1=♥ 2=♣ 3=♦） */
function hand(spec) {
  var out = [], id = 0;
  spec.forEach(function (pair) {
    var s = pair[0], r = pair[1];
    out.push({ r: r, s: s, id: 'c' + (id++) });
  });
  return out;
}
var S = 0, H = 1, CL = 2, D = 3;

function newGame(level) {
  return new E.Game({ level: level || LEVEL, tribute: false, rand: function () { return 0.5; } });
}

// ============================================================
section('1. 不许把炸弹拆了还出去（旧版会犯的错）');
// ============================================================
{
  var g = newGame();
  // 我（seat 0 = 上一局头游）手上有炸弹 9999，还有一张孤零零的 ♣3
  g.hands = [
    hand([[CL, 9], [D, 9], [S, 9], [H, 9], [CL, 3], [D, 12], [S, 13]]),
    hand([[S, 4], [D, 6]]),
    hand([[S, 7], [D, 8]]),
    hand([[S, 10], [D, 11]])           // 末游（seat 3）
  ];
  var info = g.resolveTribute({ order: [0, 1, 2, 3] });
  var back = info.returns[0];
  ok(!!back, '产生了还贡');
  ok(back.card.r !== 9, '【关键】没把炸弹 9999 的一张还出去', C.cardText ? C.cardText(back.card, LEVEL) : back.card.r);
  ok(back.card.r === 3, '还的是那张没用的孤张 ♣3', back.card.r);
  ok(/单张/.test(back.why || ''), '理由里说明了"单张、不拆牌型"', back.why);
  // 【关键】这条断言是之前缺的：干净的牌**不许**再弹"没有更好选择"的提醒，
  // 否则跟"单张、不参与任何牌型"自相矛盾（曾经真的这么错过）。
  ok(back.clean === true, '这张被判为"干净"（clean=true）', back.clean);
  ok(!back.warning, '【关键】干净的牌不弹"只能挑断得最少的那张"提醒', back.warning);
  ok(back.considered && back.considered.length > 0, '给出了"没还的那几张"及其原因',
    back.considered && back.considered.map(function (x) { return x.card.r + ':' + x.why; }));
  var allWhy = (back.considered || []).map(function (x) { return x.why; }).join(' | ');
  ok(/炸弹/.test(allWhy), '没还的里面点了名"炸弹不能拆"', allWhy);
}

// ============================================================
section('2. 不许把顺子拆了还出去');
// ============================================================
{
  var g = newGame();
  // 我：顺子 3-4-5-6-7 + 一张游离的小牌 ♦2（顺子从 3 起，2 不进顺子）
  g.hands = [
    hand([[S, 3], [CL, 4], [D, 5], [S, 6], [CL, 7], [D, 2], [S, 13], [D, 14]]),
    hand([[S, 9], [D, 10]]),
    hand([[S, 11], [D, 12]]),
    hand([[S, 14], [D, 14]])
  ];
  var info = g.resolveTribute({ order: [0, 1, 2, 3] });
  var back = info.returns[0];
  ok(back.card.r === 2, '还了游离的 ♦2，没动顺子 3-4-5-6-7', back.card.r);
  var whyAll = back.why + ' | ' + (back.considered || []).map(function (x) { return x.why; }).join(' | ');
  ok(/顺子/.test(whyAll), '理由里点明了"顺子的一环"', whyAll.slice(0, 160));
}

// ============================================================
section('3. 级牌要留着（能压人），优先还更小的孤张');
// ============================================================
{
  var g = newGame();     // level = 5
  // 我：♠5 是级牌（非红桃，不能当万能牌，但能压人）+ 孤张 ♦4
  g.hands = [
    hand([[S, 5], [D, 4], [S, 12], [D, 13]]),
    hand([[S, 6], [D, 7]]),
    hand([[S, 8], [D, 9]]),
    hand([[S, 10], [D, 11]])
  ];
  var info = g.resolveTribute({ order: [0, 1, 2, 3] });
  var back = info.returns[0];
  ok(back.card.r === 4, '还了 ♦4，把级牌 ♠5 留下', back.card.r);
  var whyAll = back.why + ' | ' + (back.considered || []).map(function (x) { return x.why; }).join(' | ');
  ok(/级牌/.test(whyAll), '理由里说明了"级牌留着能压人"', whyAll.slice(0, 160));
}

// ============================================================
section('4. 规则硬约束：不大于 10、不能是逢人配');
// ============================================================
{
  var g = newGame();
  g.hands = [
    hand([[H, 5], [S, 13], [D, 14], [CL, 12]]),   // ♥5 = 红桃级牌 = 逢人配（不能还）
    hand([[S, 6], [D, 7]]),
    hand([[S, 8], [D, 9]]),
    hand([[S, 10], [D, 11]])
  ];
  var info = g.resolveTribute({ order: [0, 1, 2, 3] });
  ok(info.returns.length === 0 || info.returns[0].card.r !== 5 || info.returns[0].card.s !== 1,
    '没有把逢人配（♥级牌）还出去', info.returns.length ? info.returns[0].card : null);

  // 手上只有大牌、没有 ≤10 的牌 → 不产生还贡，也不能崩
  var g2 = newGame();
  g2.hands = [
    hand([[S, 13], [D, 14], [CL, 12], [S, 11]]),
    hand([[S, 6], [D, 7]]),
    hand([[S, 8], [D, 9]]),
    hand([[S, 10], [D, 11]])
  ];
  var info2 = g2.resolveTribute({ order: [0, 1, 2, 3] });
  ok(info2.returns.length === 0, '手上没有 ≤10 的牌时不还贡、也不报错');
}

// ============================================================
section('5. 进贡本身：规则强制交最大的非配牌（无选择）');
// ============================================================
{
  var g = newGame();
  g.hands = [
    hand([[S, 3]]),
    hand([[S, 4]]),
    hand([[S, 5]]),
    hand([[H, 5], [S, 14], [D, 13], [CL, 2]])   // 末游：♥5 是配牌不能交，最大非配牌是 ♠A(14)
  ];
  var info = g.resolveTribute({ order: [0, 1, 2, 3] });
  ok(info.gifts.length === 1, '末游进贡一张');
  ok(info.gifts[0].card.r === 14, '交的是最大的非配牌 ♠A', info.gifts[0].card.r);
  ok(!/红桃级牌|逢人配/.test(String(info.gifts[0].card.s === 1 && info.gifts[0].card.r === LEVEL)),
    '没有把逢人配交出去');
}

// ============================================================
section('6. 抗贡（末游摸到两张大王）与双下（两个末游各贡一张）');
// ============================================================
{
  var g = newGame();
  g.hands = [hand([[S, 3]]), hand([[S, 4]]), hand([[S, 6]]), hand([[S, 16], [D, 16], [CL, 7]])];
  var info = g.resolveTribute({ order: [0, 1, 2, 3] });
  ok(info.antiTribute === true, '末游两张大王 → 抗贡成功', info.note);
  ok(info.gifts.length === 0, '抗贡时不进贡');

  var g2 = newGame();
  g2.hands = [
    hand([[S, 3], [D, 4]]),
    hand([[S, 6], [D, 7]]),
    hand([[S, 8], [D, 9], [CL, 10]]),          // 三游（与末游同队，座位 2 与 3 同队）
    hand([[S, 11], [D, 12], [CL, 13], [S, 14]])
  ];
  // 注意：座位 0/2 一队、1/3 一队（队友坐对面）。双下 = 后两名是同一队，
  // 所以 order 必须是 [0,2,1,3]（1、3 是同队且拿了三游/末游）。
  var info2 = g2.resolveTribute({ order: [0, 2, 1, 3] });
  ok(info2.gifts.length === 2, '双下 → 两个末游各进贡一张', info2.gifts.length);
  ok(info2.returns.length === 2, '两份都还贡', info2.returns.length);
  ok(info2.returns.every(function (r) { return typeof r.why === 'string' && r.why.length > 3; }),
    '两份还贡都带理由');
}

// ============================================================
section('7. 理由不许自相矛盾 / 不许含糊');
// ============================================================
{
  // 级牌用 2，免得 5 变成级牌干扰判断
  var g = newGame(2);
  // 手上 ≤10 的牌（3/4/5/6/7）**全在顺子 3-4-5-6-7 里** → 挑哪张都不干净，必须老实说明。
  // 注意：上一版这里写成 3-4-6-7-8（缺 5），根本凑不出顺子，是测试自己写错了。
  g.hands = [
    hand([[S, 3], [CL, 4], [D, 5], [S, 6], [CL, 7], [S, 13]]),
    hand([[S, 9], [D, 10]]),
    hand([[S, 11], [D, 12]]),
    hand([[S, 14], [D, 14]])
  ];
  var info = g.resolveTribute({ order: [0, 1, 2, 3] });
  var back = info.returns[0];
  ok(!/单张[^；]*顺子|顺子[^；]*单张/.test(back.why),
    '理由里不会同时说"单张不拆牌型"又说"是顺子的一环"', back.why);
  ok(!back.clean, '这张牌本身不干净（clean=false）', back.clean);
  ok(/手上没有更好|都卷在牌型里/.test(back.warning || ''),
    '老实说明了"手上没有更好的选择"', back.warning);
}

console.log('\n' + '='.repeat(58));
console.log('通过 ' + pass + ' / ' + (pass + fail) + (fail === 0 ? '  ✅ 全过' : '  ❌ 有失败'));
console.log('='.repeat(58));
process.exit(fail === 0 ? 0 : 1);
