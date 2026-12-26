
'use strict';
var path=require('path');
var MP = '/Users/lixinyang/guandan-miniprogram/miniprogram';
var E=require(path.join(MP,'core/engine.js'));
var NEWAI=require(path.join(MP,'core/ai.js'));
var OLDAI=require('/tmp/gd_old_core/ai.js');
function mkRand(s){var n=s;return function(){n=(n*1103515245+12345)%2147483648;return n/2147483648;};}
var GAMES=Number(process.argv[2]||60);
var newStep=0, oldStep=0, newHead=0, deals=0;
for(var g=0; g<GAMES; g++){
  for(var swap=0; swap<2; swap++){
    var newSide = swap===0?0:1;                 // 0/2 位用新版，1/3 位用旧版
    var rand=mkRand(3000+g*11);
    var game=new E.Game({level:2,rand:rand,tribute:false});
    var guard=0;
    while(!game.over && guard++<900){
      var s=game.turn;
      var AI=(s%2)===newSide?NEWAI:OLDAI;
      var mv=AI.aiMove(game.snapshot(s),'hard',rand,{mc:false});
      var r=(!mv||mv.pass)?game.pass(s):game.play(s,mv.cards,mv.info);
      if(!r||r.ok===false){ r=game.pass(s); if(!r||r.ok===false) break; }
    }
    if(!game.result) continue;
    deals++;
    var res=game.result;
    if(res.headTeam===newSide){ newStep+=res.step; newHead++; } else oldStep+=res.step;
  }
}
console.log('新版 vs 改动前：'+deals+' 副');
console.log('  新版升级 '+newStep+' 级 ('+(newStep/deals).toFixed(2)+'/副)  头游 '+(newHead/deals*100).toFixed(1)+'%');
console.log('  旧版升级 '+oldStep+' 级 ('+(oldStep/deals).toFixed(2)+'/副)');
console.log('  → 变化 '+((newStep-oldStep)/Math.max(1,oldStep)*100).toFixed(1)+'%');
