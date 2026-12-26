
'use strict';
var path=require('path'); var MP=path.join(__dirname,'..','miniprogram');
var E=require(path.join(MP,'core','engine.js')), S=require(path.join(MP,'core','solver.js'));
var MIND=require(path.join(MP,'core','mind.js')), AI=require(path.join(MP,'core','ai.js'));
function mkRand(seed){var n=seed;return function(){n=(n*1103515245+12345)%2147483648;return n/2147483648;};}
var rand=mkRand(77);
var g=new E.Game({level:2,rand:rand,tribute:false});
var opts=[], sug=null;
for(var find=0;find<80;find++){
  sug=AI.suggest(g.snapshot(0),6,{mc:false});
  opts=sug.options.filter(function(x){return !x.isPass;}).map(function(x){return x.option;});
  var mx=Math.max.apply(null,g.hands.map(function(h){return h.length;}));
  if(opts.length>=2 && mx<=14) break;
  var mv=AI.aiMove(g.snapshot(g.turn),'normal',rand,{mc:false});
  if(!mv||mv.pass) g.pass(g.turn); else g.play(g.turn,mv.cards,mv.info);
  if(g.over) break;
}
var st=g.snapshot(0), M=MIND.build(st);
console.log('我方剩 '+g.hands[0].length+' 张  桌上 bestSeat='+ (st.table.bestSeat) +' turn='+st.turn+' trickNo='+st.trickNo);
console.log('选项数 '+opts.length+'  首个选项张数 '+opts[0].cards.length);
var hands=S.sampleHands(M,rand); S.repair(hands,M,rand);
console.log('抽样张数', hands.map(function(h){return h.length;}).join('/'));
var gg=E.fromPosition({level:2,hands:hands,turn:st.turn,finished:st.finished,played:st.played,roundLog:st.roundLog,table:st.table,trickNo:st.trickNo});
console.log('注入后: turn='+gg.turn+' leader='+gg.leader+' table.bestSeat='+gg.table.bestSeat+' table.bestMove='+(gg.table.bestMove?gg.table.bestMove.info.type:null));
var r=gg.play(0,opts[0].cards,opts[0].info);
console.log('首手 play(0):', JSON.stringify(r&&r.ok!==false));
for(var k=0;k<40 && !gg.over;k++){
  var s=gg.turn;
  var h=gg.hands[s];
  var mv2=S.quickMove(gg.snapshot(s));
  var pick = (!mv2||mv2.pass)?'过牌':(mv2.cards?mv2.cards.map(function(c){return c.r;}).join(''):'??');
  var rr=(!mv2||mv2.pass)?gg.pass(s):gg.play(s,mv2.cards,mv2.info);
  console.log('  #'+k+' 座位'+s+' 剩'+h.length+'张 出'+pick+' → '+(rr&&rr.ok!==false?'成功':'★失败:'+(rr&&rr.err||'')));
  if(!rr||rr.ok===false){
    if(!h||!h.length){console.log('   ↳ 该座已无牌但仍被轮询 → engine 的 turn 推进有问题');break;}
    if(!gg.table.bestMove){ var f=gg.play(s,[h[h.length-1]]); console.log('   ↳ 兜底出最小单张 → '+(f&&f.ok!==false?'成功':'失败')); if(!f||f.ok===false)break; }
    else { var p=gg.pass(s); console.log('   ↳ 兜底过牌 → '+(p&&p.ok!==false?'成功':'失败')); if(!p||p.ok===false)break; }
  }
}
console.log('结束: over='+gg.over+' finished='+JSON.stringify(gg.finished)+' result='+(gg.result?'有':'无'));
