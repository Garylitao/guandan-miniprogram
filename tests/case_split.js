
'use strict';
var path = require('path'); var MP = path.join(__dirname, '..', 'miniprogram');
var C = require(path.join(MP,'core/cards.js')), E = require(path.join(MP,'core/engine.js')), AI = require(path.join(MP,'core/ai.js'));
function mkRand(s){var n=s|0;return function(){n=(n*1103515245+12345)%2147483648;return n/2147483648;};}
function cnt(hand,r,level){var n=0;for(var i=0;i<hand.length;i++)if(hand[i].r===r&&!C.isWild(hand[i],level))n++;return n;}
var found=0;
for (var g=0; g<400 && found<2; g++){
  var rand=mkRand(10000+g*7919+13);
  var game=new E.Game({level:2,rand:rand,tribute:(g%3===2)});
  var guard=0;
  while(!game.over && guard++<900){
    var seat=game.turn, hand=game.hands[seat];
    if(!hand.length) break;
    var st=game.snapshot(seat);
    var req=game.table&&game.table.bestMove?game.table.bestMove.info:null;
    if(!req && hand.length>=18){
      var sug=AI.suggest(st,10,{mc:false});
      var top=sug.options[0];
      if(top&&!top.isPass&&top.option.info.type==='single'){
        var pv=C.singleValue(top.option.cards[0],game.level);
        var loneLower=-1;
        for(var r=2;r<=16;r++) if(cnt(hand,r,game.level)===1 && C.singleValue({s:0,r:r},game.level)<=pv) loneLower=r;
        if(loneLower>0){
          found++;
          console.log('\n===== 现场 '+found+' 手牌'+hand.length+'张 = '+C.cardsText(hand,game.level));
          console.log('  首选单张值'+pv+'（该点数手上有'+cnt(hand,top.option.cards[0].r,game.level)+'张），但存在更小真单张 '+loneLower);
          sug.options.forEach(function(o){
            if(o.isPass) return;
            if(o.option.info.type!=='single') return;
            var v=C.singleValue(o.option.cards[0],game.level);
            console.log('   单张值'+v+' ('+C.cardsText(o.option.cards,game.level)+' 手上'+cnt(hand,o.option.cards[0].r,game.level)+'张) 分='+Math.round(o.score)+' 标签['+(o.tags||[]).join(',')+']');
            (o.reasons||[]).filter(function(x){return x.indexOf('算牌')>=0||x.indexOf('手数')>=0||x.indexOf('代价')>=0||x.indexOf('控制')>=0;}).slice(0,3).forEach(function(x){console.log('        · '+x);});
          });
        }
      }
    }
    var mv=AI.aiMove(st,'hard',rand,{mc:false});
    var r1=(!mv||mv.pass)?game.pass(seat):game.play(seat,mv.cards,mv.info);
    if(!r1||r1.ok===false){ r1=game.pass(seat); if(!r1||r1.ok===false) break; }
  }
}
