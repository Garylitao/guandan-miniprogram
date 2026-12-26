
/** 结构审计 v2：每条判定都带局面上下文（首出/跟牌、手牌数、对手最近张数） */
'use strict';
var path = require('path'); var MP = path.join(__dirname, '..', 'miniprogram');
var C = require(path.join(MP,'core/cards.js'));
var E = require(path.join(MP,'core/engine.js'));
var R = require(path.join(MP,'core/rules.js'));
var AI = require(path.join(MP,'core/ai.js'));

var N = Number(process.argv[2] || 100);
var BOMBCLASS = { bomb: 1, flush_straight: 1, joker_bomb: 1 };
var bad = { splitBomb: 0, splitPairLead: 0, bombEarly: 0, missFinish: 0, total: 0, leads: 0, follows: 0 };
var S = { splitBomb: [], splitPairLead: [], bombEarly: [], missFinish: [] };

function cnt(hand, r, level) { var n = 0; for (var i = 0; i < hand.length; i++) if (hand[i].r === r && !C.isWild(hand[i], level)) n++; return n; }

function mkRand(x) { var n = x | 0; return function () { n = (n * 1103515245 + 12345) % 2147483648; return n / 2147483648; }; }
for (var g = 0; g < N; g++) {
  var drand = mkRand(10000 + g * 7919 + 13);
  var game = new E.Game({ level: 2, tribute: (g % 3 === 2), rand: drand });
  var guard = 0;
  while (!game.over && guard++ < 900) {
    var seat = game.turn, hand = game.hands[seat];
    if (!hand.length) break;
    var st = game.snapshot(seat);
    var sug = AI.suggest(st, 3, { mc: false });
    var top = sug.options && sug.options[0];
    var req = game.table && game.table.bestMove ? game.table.bestMove.info : null;
    if (top && !top.isPass && top.option && top.option.cards) {
      bad.total++;
      if (req) bad.follows++; else bad.leads++;
      var cards = top.option.cards, info = top.option.info, level = game.level;
      var minOpp = 99;
      for (var i2 = 0; i2 < 4; i2++) if (i2 !== seat && i2 !== (seat + 2) % 4) minOpp = Math.min(minOpp, game.hands[i2].length);
      var ctx = (req ? '跟' + req.type + req.len + '值' + req.value : '首出') + ' 手牌' + hand.length + ' 张 对手最少' + minOpp + '张';
      var byR = {};
      cards.forEach(function (c) { if (!C.isWild(c, level)) byR[c.r] = (byR[c.r] || 0) + 1; });
      // ① 拆炸弹（炸弹类牌型本身不算）
      if (!BOMBCLASS[info.type]) {
        var hit = null;
        Object.keys(byR).forEach(function (r) {
          var inH = cnt(hand, Number(r), level);
          if (inH >= 4 && byR[r] < inH && !hit) hit = { r: Number(r), inH: inH, used: byR[r] };
        });
        if (hit) { bad.splitBomb++; if (S.splitBomb.length < 5) S.splitBomb.push(ctx + ' 推荐[' + info.type + ']' + C.cardsText(cards, level) + ' ← ' + hit.inH + ' 张 ' + hit.r + ' 只用了 ' + hit.used); }
      }
      // ② 首出拆对子出单张 —— 只有"存在一张更小或等值的真单张"才算被支配
      //    （否则拆对子可能是最小的出法，不算毛病）
      if (!req && info.type === 'single') {
        var playedV = C.singleValue(cards[0], level);
        var sk = null;
        Object.keys(byR).forEach(function (r) {
          if (cnt(hand, Number(r), level) >= 2 && !sk) sk = Number(r);
        });
        if (sk) {
          var loneBetter = -1;
          var playedRank = cards[0].r;
          for (var lr = 2; lr <= 16; lr++) {
            if (lr === playedRank) continue;                       // 不能把"被打出的那张"当成替代项
            if (cnt(hand, lr, level) === 1 && C.singleValue({ s: 0, r: lr }, level) < playedV) loneBetter = lr;
          }
          if (loneBetter > 0) {
            bad.splitPairLead++;
            if (S.splitPairLead.length < 8) S.splitPairLead.push(ctx + ' 推荐单张' + C.cardsText(cards, level) + ' ← 手上有更小/等值的真单张 ' + loneBetter + '，却去拆 ' + cnt(hand, sk, level) + ' 张的 ' + sk);
          }
        }
      }
      // ③ 中前期乱炸 —— 排除两类合法情形：手里根本没有非炸弹出法；队友已头游（保二游）
      var nonBombAlt = false;
      for (var q1 = 0; q1 < sug.options.length; q1++) {
        var oo = sug.options[q1];
        if (!oo.isPass && oo.option && oo.option.info && !BOMBCLASS[oo.option.info.type]) nonBombAlt = true;
      }
      var mateHome = game.finished.indexOf((seat + 2) % 4) >= 0;
      if (info.type === 'bomb' && hand.length > 10 && minOpp > 5 && nonBombAlt && !mateHome) {
        bad.bombEarly++;
        if (S.bombEarly.length < 5) S.bombEarly.push(ctx + (req ? '' : ' ← 首出就开炸') + ' 炸' + C.cardsText(cards, level));
      }
      // ④ 该走完没走完（必须当前局面合法）
      if (hand.length <= 8) {
        var whole = R.bestAnalyze(hand, level);
        var legal = !!whole && (!req || (whole.type === req.type && whole.len === req.len && whole.value > req.value));
        if (legal && cards.length !== hand.length) {
          bad.missFinish++; if (S.missFinish.length < 5) S.missFinish.push(ctx + ' 手牌' + C.cardsText(hand, level) + ' 可整套出，却出 ' + C.cardsText(cards, level));
        }
      }
    }
    var mv = AI.aiMove(st, 'normal', drand, { mc: false });
    var r1 = (!mv || mv.pass) ? game.pass(seat) : game.play(seat, mv.cards, mv.info);
    if (!r1 || r1.ok === false) { r1 = game.pass(seat); if (!r1 || r1.ok === false) break; }
  }
}
var p = function (x) { return (x / Math.max(1, bad.total) * 100).toFixed(2) + '%'; };
console.log('\n=== 结构审计 v2（' + N + ' 局 · ' + bad.total + ' 次推荐 · 首出 ' + bad.leads + ' / 跟牌 ' + bad.follows + '） ===');
console.log('  拆炸弹（非炸弹牌型）: ' + bad.splitBomb + ' (' + p(bad.splitBomb) + ')');
console.log('  首出拆对子出单张    : ' + bad.splitPairLead + ' (' + (bad.splitPairLead / Math.max(1, bad.leads) * 100).toFixed(2) + '% of 首出)');
console.log('  中前期乱炸          : ' + bad.bombEarly + ' (' + p(bad.bombEarly) + ')');
console.log('  该走完没走完        : ' + bad.missFinish + ' (' + p(bad.missFinish) + ')');
Object.keys(S).forEach(function (k) {
  if (!S[k].length) return;
  console.log('\n  【' + k + '】');
  S[k].forEach(function (x) { console.log('    ' + x); });
});
