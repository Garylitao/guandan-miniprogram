/**
 * 理由「算牌含金量」审计。
 *
 * 用户要求（2026-10-18）："推荐出牌里面的理由一定要是通过算剩下的上家/下家/对家
 * 各方的牌型的情况下给出的最佳出牌方案。"
 *
 * 这个探针跑对局，把引擎真正会显示给用户的理由全部收集起来，分成两类：
 *   A. 算牌型 —— 引用了具体可核实的事实（某家剩几张 / 某家过掉了什么牌型 /
 *      某张关键牌已经出光了 / 被读死）
 *   B. 空话型 —— "按上面的信息自己权衡" "胜负手级别" 这类无信息量的句子
 *
 * 顺便统计：每条理由带了几条**可核实读数**（数字 / 座位名 + 张数 / 牌型名）。
 */
var path = require('path');
var C = require(path.join(__dirname, '../miniprogram/core/cards.js'));
var R = require(path.join(__dirname, '../miniprogram/core/rules.js'));
var E = require(path.join(__dirname, '../miniprogram/core/engine.js'));
var AI = require(path.join(__dirname, '../miniprogram/core/ai.js'));

var LEVEL = 2;
var GAMES = parseInt(process.argv[2] || '12', 10);
var DIFF = 'hard';

// 算牌型的标志：座位名 + 张数 / 牌型词 / "过掉了" "没露过" "读死" 等
var COUNTER = /(上家|下家|对家|队友|席位)[①②③④]?|剩\s*\d+\s*张|\d+\s*家|\d+\s*张/;
var TYPE_WORD = /(顺子|钢板|连对|三连对|三带二|对子|三张|单张|炸弹|同花顺|王炸|天王炸)/;
var STATE_WORD = /(过掉|不要|没露|读死|锁定|已经出完|一张不剩|出过|没了|断了)/;

// 空话标志
var FLUFF = /(按上面的|自己权衡|胜负手级别|综合来看|需要注意|保持灵活|视情况)/;

function countFacts(s) {
  var n = 0;
  if (COUNTER.test(s)) n++;
  if (TYPE_WORD.test(s)) n++;
  if (STATE_WORD.test(s)) n++;
  return n;
}

var all = [];
var games = 0, decisions = 0;

for (var gi = 0; gi < GAMES; gi++) {
  var g = new E.Game({ level: LEVEL, seed: gi * 5077 + 91 });
  var seed2 = gi * 7717 + 3;
  function rr() { seed2 = (seed2 * 1103515245 + 12345) & 0x7fffffff; return seed2 / 0x7fffffff; }
  var guard = 0;
  while (!g.over && guard++ < 800) {
    var seat = g.turn;
    if (!g.hands[seat] || !g.hands[seat].length) break;

    // 只看"我会看到的那些理由"：对每个座位算一次建议（真实牌局里人每次都要看）
    try {
      var sug = AI.suggest(g.snapshot(seat), 2);
      decisions++;
      (sug.options || []).forEach(function (o, oi) {
        (o.reasons || []).forEach(function (s) {
          all.push({ seat: seat, trick: g.trickNo, rank: oi + 1, text: String(s), facts: countFacts(s) });
        });
      });
    } catch (e) { /* 忽略单次异常 */ }

    var mv = AI.aiMove(g.snapshot(seat), DIFF, rr);
    if (!mv || !mv.cards || !mv.cards.length) {
      var pr = g.pass(seat);
      if (!pr || pr.ok === false) break;
    } else {
      var res = g.play(seat, mv.cards);
      if (!pr_ok(res)) break;
    }
  }
  games++;
}
function pr_ok(r) { return !(r && r.ok === false); }

// 汇总
var byText = {};
all.forEach(function (r) {
  var key = r.text.replace(/\d+/g, 'N').slice(0, 42);
  byText[key] = byText[key] || { n: 0, facts: r.facts, sample: r.text };
});

var zero = all.filter(function (r) { return r.facts === 0; });
var one = all.filter(function (r) { return r.facts === 1; });
var two = all.filter(function (r) { return r.facts >= 2; });
var fluff = all.filter(function (r) { return FLUFF.test(r.text); });

console.log('=== 理由算牌含金量审计 ===');
console.log('  对局 ' + games + ' 局，决策点 ' + decisions + ' 个，理由样本 ' + all.length + ' 条');
console.log('');
console.log('  A. 完全没引用读数（纯空话）：' + zero.length + ' 条  (' + pct(zero.length, all.length) + '%)');
console.log('  B. 引用 1 类读数        ：' + one.length + ' 条  (' + pct(one.length, all.length) + '%)');
console.log('  C. 引用 ≥2 类读数       ：' + two.length + ' 条  (' + pct(two.length, all.length) + '%)');
console.log('  含套话关键词                ：' + fluff.length + ' 条  (' + pct(fluff.length, all.length) + '%)');
console.log('');
console.log('=== 出现最多的空话模板（这些必须换成具体读数）===');
var zeros = Object.keys(byText).filter(function (k) { return byText[k].facts === 0; })
  .sort(function (a, b) { return byText[b].n - byText[a].n; }).slice(0, 10);
zeros.forEach(function (k) {
  console.log('  ×' + byText[k].n + '  ' + byText[k].sample.slice(0, 78));
});
console.log('');
console.log('=== 出现最多的算牌型模板（保留样式）===');
var wt = Object.keys(byText).filter(function (k) { return byText[k].facts >= 2; })
  .sort(function (a, b) { return byText[b].n - byText[a].n; }).slice(0, 6);
wt.forEach(function (k) {
  console.log('  ×' + byText[k].n + '  ' + byText[k].sample.slice(0, 78));
});

function pct(a, b) { return b ? (100 * a / b).toFixed(1) : '0.0'; }
