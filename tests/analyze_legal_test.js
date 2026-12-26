/**
 * 牌型识别一致性测试 —— 复现「明明合法，却提示这不是合法牌型」
 *
 * 思路：用引擎自己的推荐来验引擎自己。
 * 只要 suggest() 给出了某个方案，那这手牌就**必须**能被 bestAnalyze 识别
 * （engine.play 就是用 bestAnalyze 判合法性的，两者不一致 = 用户看到的那条报错）。
 *
 * 另测：真实手牌里各种合法牌型（钢板/三带二/顺子/连对）都要能被识别。
 */
'use strict';
var path = require('path');
var MP = path.join(__dirname, '..', 'miniprogram');
var E = require(path.join(MP, 'core', 'engine.js'));
var AI = require(path.join(MP, 'core', 'ai.js'));
var R = require(path.join(MP, 'core', 'rules.js'));
var C = require(path.join(MP, 'core', 'cards.js'));

var passN = 0, failN = 0;
function ok(c, m) { if (c) { passN++; if (passN <= 3) console.log('  ✅ ' + m); } else { failN++; console.log('  ❌ ' + m); } }
function mkRand(seed) { var n = seed; return function () { n = (n * 1103515245 + 12345) % 2147483648; return n / 2147483648; }; }

var GAMES = Number(process.argv[2] || 40);
console.log('=== 牌型识别一致性测试（' + GAMES + ' 局随机对局）===\n');

var checked = 0, bad = [];
var steelFound = 0, steelBad = 0, fullFound = 0, fullBad = 0;
var runFound = 0, runBad = 0, pairRunFound = 0, pairRunBad = 0;

for (var g = 0; g < GAMES; g++) {
  var rand = mkRand(90000 + g * 13);
  var game = new E.Game({ level: 2 + (g % 5), rand: rand, tribute: false });
  var guard = 0;
  while (!game.over && guard++ < 400) {
    var s = game.turn;
    var sug;
    try { sug = AI.suggest(game.snapshot(s), 3); } catch (e) { break; }
    if (!sug || !sug.all) break;

    // ① 每个候选都必须能被 bestAnalyze 认出来
    for (var i = 0; i < sug.all.length; i++) {
      var it = sug.all[i];
      if (!it.option || it.option.pass || !it.option.cards || !it.option.cards.length) continue;
      checked++;
      var info = R.bestAnalyze(it.option.cards, game.level);
      if (!info) {
        bad.push({ seat: s, cards: C.cardsText(it.option.cards, game.level), tried: it.option.info && it.option.info.type });
      }
    }

    // ② 顺手统计真实手牌里的各种牌型识别情况（只看座位 0 的首出）
    //
    // 注意规则事实：**2 和大小王不能进顺子/连对/钢板**（含 2 一律非法 ——
    // 这正是用户踩的那一脚），连对最少 3 对、钢板是两个相邻点数的三张。
    // 构造样本时必须守这些，否则测出来的"失败"是测试自己的误报。
    var LEGAL_SEQ_RANK = function (r) { return r >= 3 && r <= 14; };
    if (s === 0 && !game.table.bestMove && game.hands[0].length > 8) {
      var h = game.hands[0], byr = {};
      h.forEach(function (c) { (byr[c.r] = byr[c.r] || []).push(c); });
      var rs = Object.keys(byr).map(Number).sort(function (a, b) { return a - b; });
      for (var a = 0; a < rs.length; a++) {
        for (var b = a + 1; b < rs.length; b++) {
          var ca = byr[rs[a]], cb = byr[rs[b]];
          if (rs[b] === rs[a] + 1 && ca.length >= 3 && cb.length >= 3 &&
              LEGAL_SEQ_RANK(rs[a]) && LEGAL_SEQ_RANK(rs[b])) {
            steelFound++;
            if (!R.bestAnalyze(ca.slice(0, 3).concat(cb.slice(0, 3)), game.level)) steelBad++;
          }
          if (ca.length >= 3 && cb.length >= 2 && rs[b] === rs[a] + 1 &&
              LEGAL_SEQ_RANK(rs[a]) && LEGAL_SEQ_RANK(rs[b])) {
            fullFound++;
            if (!R.bestAnalyze(ca.slice(0, 3).concat(cb.slice(0, 2)), game.level)) fullBad++;
          }
        }
      }
      // 连对：必须 3 对**相邻**（6 张）。2 对（4 张）不合法 —— 这点之前写错过。
      for (var p1 = 0; p1 + 2 < rs.length; p1++) {
        var r0 = rs[p1], r1 = rs[p1 + 1], r2 = rs[p1 + 2];
        if (r1 !== r0 + 1 || r2 !== r0 + 2) continue;
        if (!LEGAL_SEQ_RANK(r0) || !LEGAL_SEQ_RANK(r2)) continue;
        if (byr[r0].length < 2 || byr[r1].length < 2 || byr[r2].length < 2) continue;
        pairRunFound++;
        var pcards = byr[r0].slice(0, 2).concat(byr[r1].slice(0, 2), byr[r2].slice(0, 2));
        if (!R.bestAnalyze(pcards, game.level)) pairRunBad++;
      }

      // 五张顺子
      for (var q = 0; q + 4 < rs.length; q++) {
        var seq = rs.slice(q, q + 5);
        if (seq[4] - seq[0] === 4 && seq[0] < 12 && seq.every(function (r, k) {
              return r === seq[0] + k && LEGAL_SEQ_RANK(r);
            })) {
          runFound++;
          var rc = seq.map(function (r) { return byr[r][0]; });
          if (!R.bestAnalyze(rc, game.level)) runBad++;
        }
      }
    }

    var mv = AI.aiMove(game.snapshot(s), 'hard', rand, { mc: false });
    var r = (!mv || mv.pass) ? game.pass(s) : game.play(s, mv.cards);
    if (!r || r.ok === false) { r = game.pass(s); if (!r || r.ok === false) break; }
  }
}

console.log('① 推荐方案总数校验：' + checked + ' 手');
ok(bad.length === 0, '每一个推荐方案都能被 bestAnalyze 识别' + (bad.length ? ('，有 ' + bad.length + ' 手识别不了！') : ''));
if (bad.length) {
  bad.slice(0, 5).forEach(function (x) {
    console.log('     ✗ 座位' + x.seat + ' 建议出 [' + x.cards + ']（方案自报牌型 ' + x.tried + '）→ bestAnalyze 返回 null');
  });
}
console.log('\n② 真实手牌牌型识别：');
ok(steelBad === 0, '钢板：' + steelFound + ' 个样本，失败 ' + steelBad);
ok(pairRunBad === 0, '连对：' + pairRunFound + ' 个样本，失败 ' + pairRunBad);
ok(fullBad === 0, '三带二：' + fullFound + ' 个样本，失败 ' + fullBad);
ok(runBad === 0, '顺子：' + runFound + ' 个样本，失败 ' + runBad);

console.log('\n' + '='.repeat(58));
console.log(failN === 0 ? ('通过 ' + passN + ' / ' + (passN + failN) + '  ✅ 全过') : ('通过 ' + passN + '，失败 ' + failN));
process.exit(failN === 0 ? 0 : 1);
