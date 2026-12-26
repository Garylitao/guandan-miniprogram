
var path=require('path'); var MP=path.join(__dirname,'..','miniprogram');
var C=require(path.join(MP,'core','cards.js')), E=require(path.join(MP,'core','engine.js')), AI=require(path.join(MP,'core','ai.js'));
var n=97, rand=function(){n=(n*1103515245+12345)%2147483648;return n/2147483648;};
var g=new E.Game({level:2,rand:rand,tribute:false});
console.log('=== 局面：我 27 张，打 2，首出 ===');
var su=AI.suggest(g.snapshot(0),3);
su.options.forEach(function(o){
  console.log('\n【第'+o.rank+'推荐 · 指数'+o.normalized+'】'+o.title+'   被压'+Math.round(o.prob*100)+'%  标签:'+(o.tags.join('/')||'无'));
  o.reasons.slice(0,9).forEach(function(r,i){console.log('   '+(i+1)+'. '+r);});
});
console.log('\n=== 记牌面板 ===');
var ex=AI.explain(g.snapshot(0));
console.log('未见牌 '+ex.unseen+' 张，逢人配外面 '+ex.wildLeft+' 张；断张: '+(ex.dead.map(function(r){return C.RANK_CN[r];}).join('、')||'无'));
ex.keys.forEach(function(k){console.log('  关键牌 '+k.name+': 共'+k.total+' 已出'+k.played+' 我手上'+k.mine+' 外面'+k.outside);});
ex.seats.forEach(function(s){
  console.log('  '+s.name+(s.teammate?'(队友)':'')+' 剩'+s.size+' 张  结构: '+s.guess.list.map(function(x){return x.code;}).join(' / '));
});
// 打完一墩再看
var mv=su.best; g.play(0, mv.option.cards, mv.option.info);
for(var k=0;k<3;k++){
  var st=g.snapshot(g.turn);
  if(!g.hands[g.turn].length){break;}
  var m=AI.aiMove(st,'hard',rand);
  if(!m){break;}
  if(m.pass) g.pass(g.turn); else g.play(g.turn,m.cards,m.info);
  if(g.table.bestSeat===0){break;}
}
console.log('\n=== 三家应对后（第'+g.trickNo+'墩）我的建议 ===');
var su2=AI.suggest(g.snapshot(0),3);
su2.options.forEach(function(o){
  console.log('\n【第'+o.rank+'推荐 · 指数'+o.normalized+'】'+o.title+'  被压'+Math.round(o.prob*100)+'%');
  o.reasons.slice(0,10).forEach(function(r,i){console.log('   '+(i+1)+'. '+r);});
});
