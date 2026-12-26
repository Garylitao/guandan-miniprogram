
'use strict';
var path=require('path'); var MP=path.join(__dirname,'..','miniprogram');
var E=require(path.join(MP,'core','engine.js')), S=require(path.join(MP,'core','solver.js'));
var MIND=require(path.join(MP,'core','mind.js')), AI=require(path.join(MP,'core','ai.js')), R=require(path.join(MP,'core','rules.js'));
function mkRand(seed){var n=seed;return function(){n=(n*1103515245+12345)%2147483648;return n/2147483648;};}
var rand=mkRand(77);
var g=new E.Game({level:2,rand:rand,tribute:false});
for(var f=0;f<400;f++){
  var mv=AI.aiMove(g.snapshot(g.turn),'normal',rand,{mc:false});
  if(g.hands[0].length<=12 && g.turn===0) break;
  if(!mv||mv.pass) g.pass(g.turn); else g.play(g.turn,mv.cards,mv.info);
  if(g.over) break;
}
var st=g.snapshot(0), M=MIND.build(st);
var bad={};
for(var i=0;i<400;i++){
  var hands=S.sampleHands(M,rand); S.repair(hands,M,rand);
  var gg=E.fromPosition({level:2,hands:hands,turn:st.turn,finished:st.finished,played:st.played,roundLog:st.roundLog,table:st.table,trickNo:st.trickNo});
  var k=0;
  while(!gg.over && k++<600){
    var s=gg.turn, h=gg.hands[s];
    if(!h||!h.length) break;
    var req = gg.table&&gg.table.bestMove?gg.table.bestMove.info:null;
    var m2=S.quickMove(gg.snapshot(s));
    if(!m2||m2.pass){ var p=gg.pass(s); if(!p||p.ok===false){ var f2=gg.play(s,[h[h.length-1]]); if(!f2||f2.ok===false)break; } continue; }
    var rr=gg.play(s,m2.cards,m2.info);
    if(!rr||rr.ok===false){
      var info=R.bestAnalyze(m2.cards,2);
      var key=(req?('跟'+req.type+req.len+'(值'+req.value+')'):'首出')+' → 出'+m2.cards.length+'张 '+m2.cards.map(function(c){return c.r;}).join(',')+' / 识别='+(info?info.type+'值'+info.value:'非法牌型');
      bad[key]=(bad[key]||0)+1;
      var p2=gg.pass(s); if(!p2||p2.ok===false){ var f3=gg.play(s,[h[h.length-1]]); if(!f3||f3.ok===false)break; }
    }
  }
}
var arr=Object.keys(bad).map(function(k){return [k,bad[k]];}).sort(function(a,b){return b[1]-a[1];});
console.log('非法出牌样本（共 '+arr.reduce(function(a,b){return a+b[1];},0)+' 次）:');
arr.slice(0,14).forEach(function(x){console.log('  '+x[1]+' 次  '+x[0]);});
