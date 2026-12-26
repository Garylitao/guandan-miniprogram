
/** 抓一个"中前期首出开炸"的现场，把所有候选的分数/理由并排打印 */
'use strict';
var path = require('path'); var MP = path.join(__dirname, '..', 'miniprogram');
var C = require(path.join(MP,'core/cards.js')), E = require(path.join(MP,'core/engine.js')), AI = require(path.join(MP,'core/ai.js'));
function mkRand(s){var n=s|0;return function(){n=(n*1103515245+12345)%2147483648;return n/2147483648;};}
var found = 0;
outer:
for (var g = 0; g < 400 && found < 2; g++) {
  var rand = mkRand(10000 + g * 7919 + 13);
  var game = new E.Game({ level: 2, rand: rand, tribute: (g % 3 === 2) });
  var guard = 0;
  while (!game.over && guard++ < 900) {
    var seat = game.turn, hand = game.hands[seat];
    if (!hand.length) break;
    var st = game.snapshot(seat);
    var req = game.table && game.table.bestMove ? game.table.bestMove.info : null;
    var minOpp = 99;
    for (var i = 0; i < 4; i++) if (i !== seat && i !== (seat + 2) % 4) minOpp = Math.min(minOpp, game.hands[i].length);
    if (!req && hand.length > 10 && hand.length <= 14 && minOpp > 8) {
      var sug = AI.suggest(st, 8, { mc: false });
      var top = sug.options[0];
      if (top && !top.isPass && top.option.info.type === 'bomb') {
        found++;
        console.log('\n===== 现场 ' + found + '：seed ' + (10000 + g * 7919 + 13) + ' 第' + game.trickNo + '墩 座位' + seat + ' 手牌' + hand.length + '张 对手最少' + minOpp + '张 =====');
        console.log('手牌: ' + C.cardsText(hand, game.level));
        console.log('过牌基准分（如果允许过）: ' + (sug.all || []).filter(function(x){return x.isPass;}).map(function(x){return Math.round(x.score);}).join(',') || '首出不能过');
        sug.options.forEach(function (o) {
          if (o.isPass) return;
          var t = o.option.info;
          console.log('  #' + o.rank + ' ' + t.type + ' 值' + t.value + ' ' + o.option.cards.length + '张 分=' + Math.round(o.score) + '  标签[' + (o.tags||[]).join(',') + ']');
          (o.reasons || []).slice(0, 4).forEach(function (r) { console.log('       · ' + r); });
        });
      }
    }
    var mv = AI.aiMove(st, 'hard', rand, { mc: false });
    var r1 = (!mv || mv.pass) ? game.pass(seat) : game.play(seat, mv.cards, mv.info);
    if (!r1 || r1.ok === false) { r1 = game.pass(seat); if (!r1 || r1.ok === false) break; }
  }
}
