
/** 抓"能一把走完却没走完"的现场：把整套出牌是否在候选里、各项分数打出来 */
'use strict';
var path = require("path"); var MP = path.join(__dirname, "..", "miniprogram");
var C = require(MP+'/core/cards.js'), E = require(MP+'/core/engine.js'), R = require(MP+'/core/rules.js'), AI = require(MP+'/core/ai.js');
function mkRand(s){var n=s|0;return function(){n=(n*1103515245+12345)%2147483648;return n/2147483648;};}
var found = 0;
for (var g = 0; g < 500 && found < 3; g++) {
  var rand = mkRand(10000 + g * 7919 + 13);
  var game = new E.Game({ level: 2, rand: rand, tribute: (g % 3 === 2) });
  var guard = 0;
  while (!game.over && guard++ < 900) {
    var seat = game.turn, hand = game.hands[seat];
    if (!hand.length) break;
    var st = game.snapshot(seat);
    var req = game.table && game.table.bestMove ? game.table.bestMove.info : null;
    if (hand.length <= 8) {
      var whole = R.bestAnalyze(hand, game.level);
      var legal = !!whole && (!req || (whole.type === req.type && whole.len === req.len && whole.value > req.value));
      if (legal) {
        var sug = AI.suggest(st, 12, { mc: false });
        var top = sug.options[0];
        if (top && !top.isPass && top.option.cards.length !== hand.length) {
          found++;
          console.log('\n===== 现场 ' + found + '：手牌' + hand.length + '张 = ' + C.cardsText(hand, game.level));
          console.log('  整套识别为: ' + whole.type + ' 值' + whole.value + '  (' + (req ? '需压 ' + req.type + req.len + ' 值' + req.value : '首出') + ')');
          console.log('  候选数 ' + sug.options.length + '，前 6 个：');
          sug.options.slice(0, 6).forEach(function (o) {
            if (o.isPass) { console.log('   #' + o.rank + ' 过牌 分=' + Math.round(o.score)); return; }
            console.log('   #' + o.rank + ' ' + o.option.info.type + ' 值' + o.option.info.value + ' ' + o.option.cards.length + '张 [' + C.cardsText(o.option.cards, game.level) + '] 分=' + Math.round(o.score));
          });
          var hasWhole = sug.options.some(function (o) { return !o.isPass && o.option.cards.length === hand.length; });
          console.log('  → 整套出牌在候选里？' + (hasWhole ? '在' : '【不在】'));
        }
      }
    }
    var mv = AI.aiMove(st, 'hard', rand, { mc: false });
    var r1 = (!mv || mv.pass) ? game.pass(seat) : game.play(seat, mv.cards, mv.info);
    if (!r1 || r1.ok === false) { r1 = game.pass(seat); if (!r1 || r1.ok === false) break; }
  }
}
