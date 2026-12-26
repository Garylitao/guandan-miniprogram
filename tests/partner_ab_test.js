/**
 * 队友配合改进的镜像 A/B —— "变强的唯一可信证据"
 *
 * 同一副牌，座位队(0,2)用新策略、对手队(1,3)用旧策略；然后**交换座位再打一次**，
 * 把发牌的运气抵掉。比的只有一件事：升级级数。
 *
 * 跑：node tests/partner_ab_test.js [局数]
 */
'use strict';
var path = require('path');
var MP = path.join(__dirname, '..', 'miniprogram');
var E = require(path.join(MP, 'core', 'engine.js'));
var NEW = require(path.join(MP, 'core', 'ai.js'));
var OLD_NAME = process.argv[3] || '_ai_old.js';
var OLD = require(path.join(MP, 'core', OLD_NAME));

function mkRand(seed) { var n = seed; return function () { n = (n * 1103515245 + 12345) % 2147483648; return n / 2147483648; }; }

var GAMES = Number(process.argv[2] || 80);
// 旧模块名由第 3 个参数指定，方便对不同改动分别做 A/B
var newStep = 0, oldStep = 0, newHead = 0, deals = 0, newDouble = 0;
// 逐副配对：同一副牌打两遍（座位互换），算这副的"新-旧"净差
// 单副净差 d ∈ {+3,+2,+1,-1,-2,-3}，对 d 做 t 检验才是真判定。
var diffs = [];

for (var g = 0; g < GAMES; g++) {
  var dg = 0, dgOk = false;
  for (var swap = 0; swap < 2; swap++) {
    var newSide = swap === 0 ? 0 : 1;
    var rand = mkRand(7000 + g * 37);
    var game = new E.Game({ level: 2, rand: rand, tribute: false });
    var guard = 0;
    while (!game.over && guard++ < 900) {
      var s = game.turn;
      var mod = ((s % 2) === newSide) ? NEW : OLD;
      var mv = mod.aiMove(game.snapshot(s), 'hard', rand, { mc: false });
      var r = (!mv || mv.pass) ? game.pass(s) : game.play(s, mv.cards);
      if (!r || r.ok === false) { r = game.pass(s); if (!r || r.ok === false) break; }
    }
    if (!game.result) continue;
    deals++;
    dgOk = true;
    var res = game.result;
    if (res.headTeam === newSide) { newStep += res.step; dg += res.step; newHead++; if (res.step === 3) newDouble++; }
    else { oldStep += res.step; dg -= res.step; }
  }
  if (dgOk) diffs.push(dg);
}

console.log('镜像对局 ' + deals + ' 副（同副牌交换座位各打一次，运气抵消）');
console.log('  新策略（当前 ai.js）  升级 ' + newStep + ' 级  (' + (newStep / deals).toFixed(3) + '/副)  头游 ' + (newHead / deals * 100).toFixed(1) + '%  双上 ' + (newDouble / deals * 100).toFixed(1) + '%');
console.log('  旧策略(' + OLD_NAME + ')  升级 ' + oldStep + ' 级  (' + (oldStep / deals).toFixed(3) + '/副)  头游 ' + ((deals - newHead) / deals * 100).toFixed(1) + '%');
var n = diffs.length;
var mean = diffs.reduce(function(a,b){return a+b;}, 0) / n;
var varr = diffs.reduce(function(a,b){return a + (b-mean)*(b-mean);}, 0) / (n - 1);
var se = Math.sqrt(varr / n);
var t = mean / se;
console.log('  → 差异 ' + ((newStep - oldStep) / Math.max(1, oldStep) * 100).toFixed(1) + '%');
console.log('');
console.log('【逐副配对检验】配对 ' + n + ' 副');
console.log('  每副净差 均值 ' + mean.toFixed(4) + ' 级/副   标准误 ' + se.toFixed(4));
console.log('  t = ' + t.toFixed(2) + '   ' + (Math.abs(t) >= 1.96 ? (t > 0 ? '✅ 新策略显著更强' : '❌ 新策略显著更弱') : '⚠️ 差异不显著（|t| < 1.96），样本量不够，不能下结论'));
