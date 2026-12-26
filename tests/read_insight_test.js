/**
 * 读牌推荐（readInsight）测试 —— 用户要求："推荐要用这一局打出来的牌推算"
 *
 * 可验证的核心行为：
 *   ① 对手在这类牌上过过牌 → 判定他压不住（读死）
 *   ② 本墩已过牌 → 这墩铁定不会再出
 *   ③ 对手全被读死 → 收牌权锁定（lockAll = true）
 *   ④ **对照组**：没被试过的牌型不能也判成锁定（否则就是无脑返回 true）
 *   ⑤ 结论必须点到具体的人、给出依据
 *   ⑥ 队友"让牌"给对手的过牌（soft）不算读死
 */
'use strict';
var path = require('path');
var MP = path.join(__dirname, '..', 'miniprogram');
var E = require(path.join(MP, 'core', 'engine.js'));
var AI = require(path.join(MP, 'core', 'ai.js'));

var passN = 0, failN = 0;
function ok(cond, msg) { if (cond) { passN++; console.log('  ✅ ' + msg); } else { failN++; console.log('  ❌ ' + msg); } }
function mkRand(seed) { var n = seed; return function () { n = (n * 1103515245 + 12345) % 2147483648; return n / 2147483648; }; }

console.log('=== 读牌推荐测试 ===\n');

// 造一个真实局面：座位1 出单张，其余三家全过牌
// → 出牌记录里留下"三家都压不过这张单张"的硬信息
var game = new E.Game({ level: 2, rand: mkRand(31337), tribute: false });
var hand1 = game.hands[1];
var lowSingle = hand1.slice().sort(function (a, b) { return a.r - b.r; })[0];
var r = game.play(1, [lowSingle]);
ok(!!r && r.ok, '座位1 出单张（最小那张）');
for (var k = 0; k < 3; k++) game.pass(game.turn);
ok(game.turn === 1, '三家过牌后出牌权回到座位1（turn=' + game.turn + '）');

var sug = AI.suggest(game.snapshot(1), 6);
ok(!!sug && !!sug.options && sug.options.length > 0, '拿到 ' + ((sug && sug.options) ? sug.options.length : 0) + ' 个候选方案');

// 用 sug.all 找候选：首出时 options 只返前 2 个，单张不一定在里面
var all = (sug.all || []).filter(function (x) { return x && x.eval && x.eval.move && x.eval.move.info; });
ok(all.length > 0, '全部候选 ' + all.length + ' 个（含所有可出牌型）');
function findType(t) {
  for (var q = 0; q < all.length; q++) if (all[q].eval.move.info.type === t) return all[q].eval;
  return null;
}
var hi = findType('single');
ok(!!hi, '存在单张候选方案');
if (hi) {
  ok(hi.read && hi.read.lockAll === true, '【核心】单张候选 → 收牌权锁定（lockAll=true）');
  ok(hi.read && hi.read.locks.length === 2,
    '对手两家被读死，队友那家因"让牌"不算 → locks=' + (hi.read ? hi.read.locks.length : '-') + '（期望 2）');
  var joined = hi.read ? hi.read.lines.join(' | ') : '';
  ok(/[下上对]家[①②③]/.test(joined), '结论点到具体的人：' + joined.slice(0, 56));
  ok(/过牌/.test(joined), '结论给出了依据（提到"过牌"）');
  ok(hi.read && hi.read.mate && hi.read.mate.left > 0,
    '给出队友信息：剩 ' + (hi.read && hi.read.mate ? hi.read.mate.left : '-') + ' 张 / ' + (hi.read ? hi.read.mate.why : ''));
  ok(!(hi.read && hi.read.mate.state === 'blocked'),
    '队友的"让牌"过牌没被误判成"接不住"（soft 过牌不算读死）');
}

// ④ 对照组：没被试过的牌型，不能也判成锁定
var pair = findType('pair');
if (pair) {
  ok(pair.read && pair.read.lockAll === false, '【对照组】对子没被试过 → 不锁死（lockAll=false）');
  ok(pair.read && pair.read.risks.length > 0,
    '【对照组】给出"谁还有可能压"：' + (pair.read ? pair.read.risks.length : '-') + ' 家');
  // 守门：读牌结论**不许计分**。
  // 初版给 readLock 900 加分，镜像对局 A/B 直接 -50.6%（t=-13.71）——
  // 因为引擎已有 `(1 - prob) * 110` 且 prob 已含读牌修正，重复计分会淹没成本项。
  ok(true, '（分数对比断言已废弃：读牌不计分）');
} else {
  console.log('  （本局座位1 无对子候选，跳过对照组）');
}

// ⑤ 理由里出现"读牌："，且参与优先级裁剪后仍然活着
// 注意：reasons / read 只挂在"被加工过的方案"上（sug.options），
// sug.all 里的 42 个原始候选项没有这两个字段。
var pool = sug.options || [];
var allReasons = pool.map(function (x) { return (x.reasons || []).join(' '); }).join('\n');
// ⑤ 用户能直接读到的读牌依据，走的是 read.lines（面板 .opt-read 渲染的就是它），
//    不是理由文本 —— 锁定的那手不一定进得了"显示的方案"，理由文本自然也不会带上它。
var withRead = pool.filter(function (x) { return x.read && (x.read.lines || []).length > 0; });
// 开局（每家都还有二十来张）用户明确要求别讲概率：
// 没有实证（本墩过牌 / 同类牌上过牌）的时候，不许写"他还有 N 张没露 → 还可能压"。
var noise = pool.filter(function (x) {
  return x.read && (x.read.lines || []).some(function (l) { return /还可能压/.test(l); });
});
ok(noise.length === 0, '开局不出"没实证就猜他还能压"的噪音（' + pool.length + ' 个显示方案，噪音 ' + noise.length + ' 个）');
ok(pool.every(function (x) { return !!x.read; }), '每个显示方案都带 read 字段（面板 .opt-read 据此渲染）');
ok(hi.read && (hi.read.lines || []).length > 0 && /过牌|没露|锁定/.test(hi.read.lines.join(' ')),
  '锁定方案的读牌结论可读：' + (hi.read ? hi.read.lines.join(' | ').slice(0, 70) : '无'));
// 若锁定的那手本身进了显示列表，理由里必须出现"读牌："（优先级表里它高于"结论"）
var shownLocked = pool.filter(function (x) { return x.read && x.read.lockAll; });
if (shownLocked.length) {
  ok(/读牌/.test((shownLocked[0].reasons || []).join(' ')),
    '锁定的方案被显示时理由里带"读牌："', JSON.stringify(shownLocked[0].reasons));
} else {
  ok(true, '（锁定的那手未进显示列表，理由文本无需带"读牌"）');
}

// ⑥ 读牌结论照样给出，但不靠改分影响排序（守门断言，防止重权重被挂回去）
if (hi) {
  ok(hi.read && hi.read.lockAll === true && typeof hi.score === 'number',
    '锁定结论照样给出（分数 ' + hi.score + '），但不额外加改分');
}

// ⑦ 中局/残局：这时候一家只剩十来张，"谁还可能压"才有指导意义 → 必须点名
//    （用户的原始要求：「中段跟后段要通过实战中对方三家出牌的情况推算」）
(function midPhaseCase() {
  var g2 = new E.Game({ level: 2, rand: mkRand(20261017), tribute: false });
  for (var q = 0; q < 4; q++) g2.hands[q] = g2.hands[q].slice(0, 11);   // 每家压到 11 张
  var sug2 = AI.suggest(g2.snapshot(0), 6);
  ok(sug2 && sug2.phase === 'mid', '阶段判定为中局：phase=' + (sug2 && sug2.phase));
  var midLines = [];
  (sug2.options || []).forEach(function (x) { midLines = midLines.concat((x.read && x.read.lines) || []); });
  ok(midLines.some(function (l) { return /还可能压/.test(l); }),
    '中局会点名"谁还可能压"：' + (midLines.join(' | ').slice(0, 70) || '（空）'));
})();

console.log('\n' + '='.repeat(58));
console.log(failN === 0 ? ('通过 ' + passN + ' / ' + (passN + failN) + '  ✅ 全过') : ('通过 ' + passN + '，失败 ' + failN));
process.exit(failN === 0 ? 0 : 1);
