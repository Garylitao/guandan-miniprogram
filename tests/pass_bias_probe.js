/**
 * tests/pass_bias_probe.js — 检查「过牌」是否被系统性高估
 *
 * 症状：网页版实战中，只要轮到我且可以过牌，方案 #1 几乎总是「不要（过牌）」，
 *       即使我手上有明显能压过对方的牌。对学习型产品来说，「逢牌就过」的建议是错的。
 *
 * 做法：随机发牌推进牌局，在「我能压过当前最大牌」的局面里，统计
 *       方案 #1 是过牌的比例，并打印典型例子的评分明细。
 */
'use strict';
const path = require('path');
const base = path.join(__dirname, '..', 'miniprogram', 'core');
const C = require(path.join(base, 'cards.js'));
const R = require(path.join(base, 'rules.js'));
const AI = require(path.join(base, 'ai.js'));
const E = require(path.join(base, 'engine.js'));

function rng(seed) {
  let n = seed;
  return () => { n = (n * 1103515245 + 12345) & 0x7fffffff; return n / 0x7fffffff; };
}

let statesChecked = 0;      // 轮到我、且场上已有最大牌的局面
let canBeat = 0;            // 其中我确实能压过的局面
let passWon = 0;            // 方案 #1 是过牌的次数
let passWonWhenClearlyBetter = 0;
// 细分：能压过时，「最便宜的压制手段」是炸弹还是普通牌
let byBombOnly = { total: 0, pass: 0 };       // 只有炸弹能压 → 过牌合理
let byPlain = { total: 0, pass: 0 };          // 有非炸弹的普通压制 → 过牌可疑
const samples = [];
const plainSamples = [];

for (let g = 0; g < 40; g++) {
  const rand = rng(7000 + g * 131);
  const game = new E.Game({ level: 2, firstSeat: 0, rand });
  let steps = 0;

  while (!game.over && steps < 400) {
    steps++;
    if (game.turn === 0 && game.table.bestMove) {
      const st = game.snapshot(0);
      const res = AI.suggest(st, 99);
      const top = res.options[0];
      const playable = res.options.filter((o) => !o.isPass);

      statesChecked++;
      if (playable.length) {
        canBeat++;
        // 分组：是否存在「非炸弹」的普通压制手段
        var plain = playable.filter(function (o) { return !R.isBombMove(o.option.info); });
        var group = plain.length ? byPlain : byBombOnly;
        group.total++;
        if (top.isPass) group.pass++;

        if (plain.length && top.isPass && plainSamples.length < 5) {
          plainSamples.push({
            局面: R.explainType(game.table.bestMove.info),
            场上最大: C.cardsText(game.table.bestMove.cards, game.level),
            可用普通压制: plain.slice(0, 3).map(function (o) { return o.title + '(' + o.score + ')'; }).join(' / '),
            过牌得分: top.score,
            我手牌数: game.hands[0].length
          });
        }

        if (top.isPass) {
          passWon++;
          if (samples.length < 3) {
            samples.push({
              局面: R.explainType(game.table.bestMove.info),
              场上最大: C.cardsText(game.table.bestMove.cards, game.level),
              过牌得分: top.score,
              最佳出牌: playable[0].title,
              最佳出牌得分: playable[0].score,
              分差: top.score - playable[0].score,
              我手牌数: game.hands[0].length,
              我剩余手数: top.turnsAfter
            });
          }
        }
      }
      // 按建议行动，推进牌局
      if (top.isPass) game.pass(0);
      else game.play(0, top.option.cards);
    } else if (game.turn === 0) {
      const res = AI.suggest(game.snapshot(0), 3);
      if (res.options.length && !res.options[0].isPass) game.play(0, res.options[0].option.cards);
      else if (res.options.length) game.pass(0);
      else break;
    } else {
      const seat = game.turn;
      const opt = AI.aiMove(game.snapshot(seat), 'normal', rand);
      if (opt && opt.pass) game.pass(seat);
      else if (opt && opt.cards) game.play(seat, opt.cards);
      else break;
    }

    // 防止 AI 被拒后卡死
    if (steps > 5 && game.turn === 0 && game.table.bestMove === null && game.hands[0].length === 0) break;
  }
}

console.log('=== 过牌偏好检查 ===');
console.log('检查局面数（轮到我且场上有牌）: ' + statesChecked);
console.log('其中我「确实能压过」的局面: ' + canBeat);
console.log('这些局面里方案 #1 是过牌的次数: ' + passWon +
  (canBeat ? '  → 占比 ' + (passWon / canBeat * 100).toFixed(1) + '%' : ''));
console.log('');
console.log('--- 细分（关键指标）---');
console.log('只能靠炸弹压的局面: ' + byBombOnly.total + '，其中建议过牌 ' + byBombOnly.pass +
  (byBombOnly.total ? '（' + (byBombOnly.pass / byBombOnly.total * 100).toFixed(1) + '%）' : '') +
  '  ← 这类过牌是对的，炸弹要留着');
console.log('有普通牌（非炸弹）可压的局面: ' + byPlain.total + '，其中建议过牌 ' + byPlain.pass +
  (byPlain.total ? '（' + (byPlain.pass / byPlain.total * 100).toFixed(1) + '%）' : '') +
  '  ← 这类过高才是bug');

if (plainSamples.length) {
  console.log('');
  console.log('=== 有普通牌可压却建议过牌的例子 ===');
  plainSamples.forEach(function (s, i) {
    console.log('\n[' + (i + 1) + '] 场上：' + s.局面 + ' ' + s.场上最大 + '　我手牌 ' + s.我手牌数 + ' 张');
    console.log('    过牌得分 ' + s.过牌得分);
    console.log('    可用的普通压制：' + s.可用普通压制);
  });
}

console.log('');
console.log('=== 典型例子（能压过却建议过牌）===');
samples.forEach((s, i) => {
  console.log('\n[' + (i + 1) + '] 场上：' + s.局面 + ' ' + s.场上最大 + '　我手牌 ' + s.我手牌数 + ' 张');
  console.log('    过牌       得分 ' + s.过牌得分);
  console.log('    最佳出牌   ' + s.最佳出牌 + '  得分 ' + s.最佳出牌得分);
  console.log('    → 过牌高出 ' + s.分差 + ' 分');
});
