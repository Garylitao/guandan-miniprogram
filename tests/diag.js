
'use strict';
var path=require('path'); var MP=path.join(__dirname,'..','miniprogram');
var E=require(path.join(MP,'core','engine.js')), S=require(path.join(MP,'core','solver.js'));
var MIND=require(path.join(MP,'core','mind.js')), AI=require(path.join(MP,'core','ai.js'));
function mkRand(seed){var n=seed;return function(){n=(n*1103515245+12345)%2147483648;return n/2147483648;};}
var rand=mkRand(11);
var g=new E.Game({level:2,rand:rand,tribute:false});
var guard=0;
while(!g.over && guard++<400){
  var mx=Math.max.apply(null,g.hands.map(function(h){return h.length;}));
  if(mx<=11) break;
  var mv=AI.aiMove(g.snapshot(g.turn),'normal',rand,{mc:false});
  if(!mv||mv.pass) g.pass(g.turn); else g.play(g.turn,mv.cards,mv.info);
}
var st=g.snapshot(0), M=MIND.build(st);
console.log('局面 各家张数:', g.hands.map(function(h){return h.length;}).join('/'));

// 直接推演一副抽样，统计异常
var bad=0, stuck=0, done=0, passed=0, illegal=0, stepSum=0, N=300;
for(var i=0;i<N;i++){
  var hands=S.sampleHands(M,rand);
  S.repair(hands,M,rand);
  var gg=E.fromPosition({level:2,hands:hands,turn:st.turn,finished:st.finished,played:st.played,roundLog:st.roundLog,table:st.table,trickNo:st.trickNo});
  var opt={pass:true};
  var r=gg.pass(0);
  if(!r||r.ok===false){bad++;continue;}
  var k=0, ill=0;
  while(!gg.over && k++<500){
    var s=gg.turn;
    var mv=S.quickMove(gg.snapshot(s));
    var rr=(!mv||mv.pass)?gg.pass(s):gg.play(s,mv.cards,mv.info);
    if(!rr||rr.ok===false){
      ill++;
      if(!mv||mv.pass){ // 首出不能过 → 出最小单张兜底
        var h=gg.hands[s]; var f=gg.play(s,[h[h.length-1]]);
        if(!f||f.ok===false){ stuck++; break; }
      } else { var p2=gg.pass(s); if(!p2||p2.ok===false){stuck++;break;} }
    }
  }
  if(stuck) { stuck++; continue; }
  if(!gg.result) { bad++; continue; }
  illegal+=ill; done++;
  stepSum+=S.payoffOf(gg.result.order).step;
}
console.log('推演 '+N+' 次：正常打完 '+done+'  卡死 '+stuck+'  起始过牌失败 '+bad);
console.log('  非法出牌次数合计 '+illegal+'  ('+(illegal/Math.max(1,done)).toFixed(2)+' 次/副)');
console.log('  平均我方升级收益 '+(stepSum/Math.max(1,done)).toFixed(2)+' 级  (公平值应为 ~1.5)');
