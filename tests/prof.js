
'use strict';
var path=require('path'); var MP=path.join(__dirname,'..','miniprogram');
var C=require(path.join(MP,'core','cards.js')), E=require(path.join(MP,'core','engine.js'));
var MIND=require(path.join(MP,'core','mind.js')), S=require(path.join(MP,'core','solver.js'));
function mkRand(seed){var n=seed;return function(){n=(n*1103515245+12345)%2147483648;return n/2147483648;};}
var rand=mkRand(7);
var g=new E.Game({level:2,rand:rand,tribute:false});
// 打到残局
var AI=require(path.join(MP,'core','ai.js'));
var guard=0;
while(!g.over && guard++<400){
  var s=g.turn;
  var mx=Math.max.apply(null,g.hands.map(function(h){return h.length;}));
  if(mx<=12) break;
  var mv=AI.aiMove(g.snapshot(s),'normal',rand,{mc:false});
  if(!mv||mv.pass) g.pass(s); else g.play(s,mv.cards,mv.info);
}
var st=g.snapshot(0), M=MIND.build(st);
console.log('残局：各家张数', g.hands.map(function(h){return h.length;}).join('/'));
var t=Date.now(); for(var i=0;i<200;i++) S.sampleHands(M,rand); var tSample=Date.now()-t;
t=Date.now(); for(var j=0;j<200;j++){var h=S.sampleHands(M,rand);S.repair(h,M,rand);} var tRepair=Date.now()-t;
t=Date.now(); for(var k=0;k<200;k++) E.fromPosition({level:2,hands:g.hands,turn:g.turn,finished:g.finished,played:g.played,roundLog:g.roundLog,table:g.table,trickNo:g.trickNo}); var tFrom=Date.now()-t;
var opt={cards:[g.hands[0][0]]};
t=Date.now(); for(var m=0;m<100;m++){var hh=S.sampleHands(M,rand);S.rollout(st,hh,opt,rand,S.quickMove,'normal');} var tRoll=Date.now()-t;
console.log('200 次抽样     : '+tSample+'ms  ('+(tSample/200).toFixed(2)+'ms/次)');
console.log('200 次抽样+修正 : '+tRepair+'ms  ('+(tRepair/200).toFixed(2)+'ms/次)');
console.log('200 次 fromPosition: '+tFrom+'ms  ('+(tFrom/200).toFixed(2)+'ms/次)');
console.log('100 次完整推演 : '+tRoll+'ms  ('+(tRoll/100).toFixed(2)+'ms/次)');
