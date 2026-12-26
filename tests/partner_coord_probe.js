/**
 * 队友配合行为探针 —— 量化"对家乱压 / 不带人走"这类问题
 *
 * 用户反馈：对家牌好强势的时候冲锋太早；我带他走、他带我走都行，
 * 但"我压对家、对家压我"在复盘里看着都不合理。
 *
 * 这里不靠感觉，把坏行为数出来：
 *   ① 顶队友：本墩最大是队友出的，非队友的一方还去压（且这一手并不能让自己走完）
 *      → 这是纯粹的浪费：牌白扔，还把自己队友的"收牌权"顶掉。
 *   ② 队友最大时正确让牌的次数（对照组）
 *   ③ 配合的最终结果：双上率 / 一三名 / 一四名 分布 + 平均升级级数
 *      —— 配合好坏最后必须落到这几个数上，只看过程会自欺。
 *
 * 跑：node tests/partner_coord_probe.js [局数]
 */
'use strict';
var path = require('path');
var MP = path.join(__dirname, '..', 'miniprogram');
var E = require(path.join(MP, 'core', 'engine.js'));
var AI = require(path.join(MP, 'core', 'ai.js'));

function mkRand(seed) { var n = seed; return function () { n = (n * 1103515245 + 12345) % 2147483648; return n / 2147483648; }; }

var GAMES = Number(process.argv[2] || 150);
var STYLE = process.argv[3] || 'hard';

var press = 0;         // 顶队友且没走完
var pressWaste = 0;    // 白白扔掉的牌张数
var pressLegal = 0;    // 压了而且直接走完（合法，甚至必要）
var yieldOk = 0;       // 队友最大时正确让牌
var pressBySeat = [0, 0, 0, 0];

var deals = 0, stepSum = 0;
var doubleWin = 0, oneThree = 0, oneFour = 0;
var headWin = 0;

for (var g = 0; g < GAMES; g++) {
  var rand = mkRand(5000 + g * 29);
  var game = new E.Game({ level: 2, rand: rand, tribute: false });
  var guard = 0;
  while (!game.over && guard++ < 900) {
    var s = game.turn;
    var mate = (s + 2) % 4;
    var bestSeat = game.table.bestMove ? game.table.bestSeat : -1;
    var mateLeads = (bestSeat === mate);
    var before = game.hands[s].length;

    var mv = AI.aiMove(game.snapshot(s), STYLE, rand, { mc: false });
    var goingOut = !!(mv && mv.cards && mv.cards.length === before);

    if (mateLeads) {
      if (!mv || mv.pass || !mv.cards || !mv.cards.length) yieldOk++;
      else if (goingOut) pressLegal++;
      else { press++; pressWaste += mv.cards.length; pressBySeat[s]++; }
    }

    var r = (!mv || mv.pass) ? game.pass(s) : game.play(s, mv.cards);
    if (!r || r.ok === false) { r = game.pass(s); if (!r || r.ok === false) break; }
  }
  if (!game.result) continue;
  deals++;
  var res = game.result;
  stepSum += res.step;
  var head = res.order[0];
  var matePos = res.order.indexOf((head + 2) % 4);
  if (matePos === 1) doubleWin++;
  else if (matePos === 2) oneThree++;
  else oneFour++;
  if (res.headTeam === 0) headWin++;
}

console.log('风格=' + STYLE + '   对局 ' + deals + ' 副');
console.log('');
console.log('【坏行为】顶队友（队友本墩最大还去压，且这一手不能让自己走完）');
console.log('  共 ' + press + ' 次  (' + (press / Math.max(1, deals)).toFixed(2) + ' 次/副)  白扔 ' + pressWaste + ' 张牌');
console.log('  分座位：' + pressBySeat.map(function (v, i) { return '座' + i + ':' + v; }).join('  '));
console.log('  对照 · 压了且直接走完（合法）：' + pressLegal + ' 次');
console.log('  对照 · 队友最大时正确让牌：' + yieldOk + ' 次');
console.log('');
console.log('【配合结果】一三名（理想） vs 一四名（差）');
console.log('  双上 ' + (doubleWin / deals * 100).toFixed(1) + '%   一三名 ' + (oneThree / deals * 100).toFixed(1) +
  '%   一四名 ' + (oneFour / deals * 100).toFixed(1) + '%');
console.log('  平均升级 ' + (stepSum / deals).toFixed(3) + ' 级/副   （双上3级 / 一三名2级 / 一四名1级）');
