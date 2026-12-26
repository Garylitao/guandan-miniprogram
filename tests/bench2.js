
'use strict';
var path=require('path'); var MP=path.join(__dirname,'..','miniprogram');
var E=require(path.join(MP,'core','engine.js')), AI=require(path.join(MP,'core','ai.js'));
function mkRand(seed){var n=seed;return function(){n=(n*1103515245+12345)%2147483648;return n/2147483648;};}
var GAMES=Number(process.argv[2]||30);
var MODE=process.argv[3]||'auto';   // auto = 界面真实行为（开局跳过MC）
var aStep=0,bStep=0,aHead=0,bHead=0,aDouble=0,deals=0,t0=Date.now();
for(var g=0;g<GAMES;g++){
  for(var swap=0;swap<2;swap++){
    var aSide = swap===0?0:1;
    var rand=mkRand(2000+g*13);
    var game=new E.Game({level:2,rand:rand,tribute:false});
    var guard=0;
    while(!game.over && guard++<900){
      var s=game.turn, isA=(s%2)===aSide;
      var o = {};
      if(MODE==='auto') o = isA?{mc:'auto'}:{mc:false};
      else if(MODE==='all') o = isA?{mc:true}:{mc:false};
      else o = isA?{}:{mc:false};
      var mv=AI.aiMove(game.snapshot(s),'hard',rand,o);
      var r=(!mv||mv.pass)?game.pass(s):game.play(s,mv.cards,mv.info);
      if(!r||r.ok===false){r=game.pass(s); if(!r||r.ok===false) break;}
    }
    if(!game.result) continue;
    deals++;
    var res=game.result;
    if(res.headTeam===aSide){aStep+=res.step;aHead++; if(res.step===3)aDouble++;}
    else bStep+=res.step;
  }
}
console.log('模式='+MODE+'  对局 ' + deals + ' 副  耗时 '+( (Date.now()-t0)/1000 ).toFixed(1)+'s');
console.log('  A组(推演) 升级 '+aStep+' 级 ('+(aStep/deals).toFixed(2)+'/副)  头游 '+(aHead/deals*100).toFixed(1)+'%  双上 '+(aDouble/deals*100).toFixed(1)+'%');
console.log('  B组(启发) 升级 '+bStep+' 级 ('+(bStep/deals).toFixed(2)+'/副)  头游 '+(bHead===0?((deals-aHead)/deals*100).toFixed(1):String(bHead))+'%');
console.log('  → 差异 '+((aStep-bStep)/Math.max(1,bStep)*100).toFixed(1)+'%');
