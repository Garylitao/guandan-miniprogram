
/** 团队配合审计：顶队友 / 该送不送 / 对手残张时的出牌类型 */
'use strict';
var path = require('path'); var MP = path.join(__dirname, '..', 'miniprogram');
var C = require(path.join(MP,'core/cards.js')), E = require(path.join(MP,'core/engine.js')), R = require(path.join(MP,'core/rules.js')), AI = require(path.join(MP,'core/ai.js'));
function mkRand(x){var n=x|0;return function(){n=(n*1103515245+12345)%2147483648;return n/2147483648;};}
var N = Number(process.argv[2]||120);
var S = { coverMate: [], opp1Single: [], opp2Pair: [], missFeed1: [], missFeed2: [] };
var T = { coverMate: 0, opp1Single: 0, opp2Pair: 0, missFeed1: 0, missFeed2: 0, decisions: 0, leads: 0, opp1Leads: 0, opp2Leads: 0, mate1Leads: 0, mate2Leads: 0 };

for (var g = 0; g < N; g++) {
  var rand = mkRand(50000 + g * 7919 + 13);
  var game = new E.Game({ level: 2, rand: rand, tribute: (g % 3 === 2) });
  var guard = 0;
  while (!game.over && guard++ < 900) {
    var seat = game.turn, hand = game.hands[seat];
    if (!hand.length) break;
    var st = game.snapshot(seat);
    var req = game.table && game.table.bestMove ? game.table.bestMove.info : null;
    var mate = (seat + 2) % 4;
    var mateN = game.finished.indexOf(mate) >= 0 ? 0 : game.hands[mate].length;
    var opSizes = [];
    for (var i = 0; i < 4; i++) if (i !== seat && i !== mate && game.finished.indexOf(i) < 0) opSizes.push(game.hands[i].length);
    var minOpp = Math.min.apply(null, opSizes.concat([99]));
    var sug = AI.suggest(st, 3, { mc: false });
    var top = sug.options && sug.options[0];
    var allOpts = sug.all || sug.options || [];
    var hasNonSingle = false, hasPair = false, hasMulti = false;
    for (var aq = 0; aq < allOpts.length; aq++) {
      var oq = allOpts[aq];
      if (oq.isPass || !oq.option || !oq.option.info) continue;
      if (oq.option.info.type !== 'single') hasNonSingle = true;
      if (oq.option.info.type === 'pair') hasPair = true;
      if (oq.option.cards.length >= 2) hasMulti = true;
    }
    if (top && !top.isPass && top.option && top.option.cards) {
      T.decisions++;
      var info = top.option.info, cards = top.option.cards;
      var mateBest = req && game.table.bestSeat === mate;
      // ① 顶队友：队友本墩最大，我还压（不是一把走完）
      if (mateBest && mateN > 0 && cards.length !== hand.length && hand.length > 4) {
        T.coverMate++;
        if (S.coverMate.length < 5) S.coverMate.push('队友剩' + mateN + '张且本墩最大，我出[' + info.type + ']' + C.cardsText(cards, game.level) + ' 手牌' + hand.length);
      }
      if (!req) {
        T.leads++;
        // ② 有对手剩 1 张，却首出单张
        if (minOpp === 1 && info.type === 'single' && hasNonSingle) {
          T.opp1Leads++;
          T.opp1Single++;
          if (S.opp1Single.length < 5) S.opp1Single.push('对手剩1张，我首出单张' + C.cardsText(cards, game.level) + '（手牌' + hand.length + '）');
        } else if (minOpp === 1) T.opp1Leads++;
        // ③ 有对手剩 2 张，却首出对子
        if (minOpp === 2 && info.type === 'pair' && hasNonSingle) {
          T.opp2Leads++; T.opp2Pair++;
          if (S.opp2Pair.length < 5) S.opp2Pair.push('对手剩2张，我首出对子' + C.cardsText(cards, game.level) + '（手牌' + hand.length + '）');
        } else if (minOpp === 2) T.opp2Leads++;
        // ④ 队友剩 1/2 张要吃牌，我却首出别的牌型（送不到位）
        if (mateN === 1) {
          T.mate1Leads++;
          if (info.type !== 'single' && hasNonSingle) { T.missFeed1++; if (S.missFeed1.length < 5) S.missFeed1.push('队友剩1张，我首出[' + info.type + ']' + cards.length + '张（手牌' + hand.length + '）'); }
        }
        if (mateN === 2) {
          T.mate2Leads++;
          if (info.type !== 'pair' && hasPair) { T.missFeed2++; if (S.missFeed2.length < 5) S.missFeed2.push('队友剩2张，我首出[' + info.type + ']' + cards.length + '张（手牌' + hand.length + '）'); }
        }
      }
    }
    var mv = AI.aiMove(st, 'normal', rand, { mc: false });
    var r1 = (!mv || mv.pass) ? game.pass(seat) : game.play(seat, mv.cards, mv.info);
    if (!r1 || r1.ok === false) { r1 = game.pass(seat); if (!r1 || r1.ok === false) break; }
  }
}
var pct = function (a, b) { return (a / Math.max(1, b) * 100).toFixed(1) + '%'; };
console.log('\n=== 团队配合审计（' + N + ' 局 · ' + T.decisions + ' 次推荐 · 首出 ' + T.leads + '） ===');
console.log('  顶队友（队友本墩最大还压）: ' + T.coverMate + ' (' + pct(T.coverMate, T.decisions) + ' of 全部)');
console.log('  对手剩1张却首出单张      : ' + T.opp1Single + ' (' + pct(T.opp1Single, T.opp1Leads) + ' of 该局面)');
console.log('  对手剩2张却首出对子      : ' + T.opp2Pair + ' (' + pct(T.opp2Pair, T.opp2Leads) + ' of 该局面)');
console.log('  队友剩1张没发单张        : ' + T.missFeed1 + ' (' + pct(T.missFeed1, T.mate1Leads) + ' of 该局面)');
console.log('  队友剩2张没发对子        : ' + T.missFeed2 + ' (' + pct(T.missFeed2, T.mate2Leads) + ' of 该局面)');
Object.keys(S).forEach(function (k) {
  if (!S[k].length) return;
  console.log('\n  【' + k + '】');
  S[k].forEach(function (x) { console.log('    ' + x); });
});
