/**
 * 决策挖掘：从实战里找规律，而不是从指令里编规则。
 *
 * 做法：
 *   1. 跑 N 局全 AI 自对弈（hard 档，不用 easy 的随机放水）；
 *   2. 每一次"出牌"决策都记下**处境特征** + **决策者最终名次**；
 *   3. 按特征分桶统计：这个处境下，敢这么打的人头游率是多少。
 *
 * 判读方法：
 *   - 某个桶的头游率**明显低于**该桶基线 → 这个打法在现实中是亏的；
 *   - 明显高于 → 是值得写成规则的好习惯；
 *   - 跟基线一样 → 别拿它当规则（这就是"不要凭感觉定规则"）。
 *
 * 基线：所有决策的平均头游率（每个座位先验 25%，但按"决策者先手/后手"会偏）。
 */

var path = require('path');
var MP = path.join(__dirname, '..', 'miniprogram');
var C = require(path.join(MP, 'core', 'cards.js'));
var R = require(path.join(MP, 'core', 'rules.js'));
var E = require(path.join(MP, 'core', 'engine.js'));
var AI = require(path.join(MP, 'core', 'ai.js'));

var GAMES = Number(process.argv[2] || 200);
// 分片：MINE_START 是这批的起始局号（每片的种子区间互不重叠），
// MINE_OUT 给了就把桶计数写成 JSON，交给并行驱动去合并。
var START = Number(process.env.MINE_START || 0);
var OUT = process.env.MINE_OUT || '';
var LEVEL = 2;

function mulberry(seed) {
  return function () {
    seed |= 0; seed = seed + 0x6D2B79F5 | 0;
    var t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

var buckets = {};   // key -> { n, first, last }
var total = { n: 0, first: 0 };

function addBucket(key, isFirst) {
  if (!buckets[key]) buckets[key] = { n: 0, first: 0 };
  buckets[key].n++;
  if (isFirst) buckets[key].first++;
  total.n++;
  if (isFirst) total.first++;
}

var t0 = Date.now();

for (var gi = START; gi < START + GAMES; gi++) {
  var rand = mulberry(gi * 7919 + 13);
  var g = new E.Game({ level: LEVEL, seed: gi * 104729 + 7 });
  var decisions = [];   // {seat, keys:[...]}

  for (var st = 0; st < 500 && !g.over; st++) {
    var seat = g.turn;
    var snap = g.snapshot(seat);
    var myHand = (g.hands[seat] || []);
    var myCount = myHand.length;

    var bm = g.table && g.table.bestMove;
    var isLead = !(bm && bm.cards && bm.cards.length);
    var trickLen = (bm && bm.info) ? (bm.info.len || 0) : 0;
    var trickVal = (bm && bm.info) ? (bm.info.value || 0) : 0;

    var oppMin = 99;
    for (var i = 0; i < 4; i++) {
      if (i === seat || i === (seat + 2) % 4) continue;
      var n = (g.hands[i] || []).length;
      if (n > 0 && n < oppMin) oppMin = n;
    }

    var mv = AI.aiMove(snap, 'hard', rand);
    var played = mv && mv.cards && mv.cards.length;

    if (played) {
      var info = R.bestAnalyze(mv.cards, LEVEL);
      var isBomb = R.isBombMove(info);
      var hasJoker = mv.cards.some(function (c) { return c.r >= 15; });
      var hasJokerPair = mv.cards.length === 2 && mv.cards.every(function (c) { return c.r >= 14; });
      var keys = [];

      var phase = oppMin <= 5 ? '残局' : (myCount > 12 ? '前期' : '中局');
      keys.push(phase + '·出牌');

      // 更细的特征：手数、控制牌、队友张数、本墩轮次
      var myTurns = 0;
      try {
        var dec = AI.decompose ? AI.decompose(myHand, LEVEL) : null;
        if (dec && dec.groups) myTurns = dec.groups.length;
        else if (dec && dec.turns) myTurns = dec.turns;
      } catch (e) {}
      if (myTurns) keys.push('手数' + (myTurns <= 4 ? '≤4' : myTurns <= 7 ? '5-7' : myTurns <= 10 ? '8-10' : '>10') + '·出牌');

      var jokersLeft = 0, bombsLeft = 0;
      for (var ji = 0; ji < myHand.length; ji++) if (myHand[ji].r >= 15) jokersLeft++;
      if (jokersLeft > 0) keys.push('手里有王' + (jokersLeft >= 2 ? '≥2' : '1') + '·出牌');
      else keys.push('手里没王·出牌');

      var mateN = (g.hands[(seat + 2) % 4] || []).length;
      keys.push('队友剩' + (mateN >= 15 ? '≥15' : mateN >= 8 ? '8-14' : mateN >= 4 ? '4-7' : '≤3') + '·出牌');

      var trickNo = g.trickNo || 0;
      keys.push('第' + (trickNo <= 3 ? '1-3' : trickNo <= 6 ? '4-6' : trickNo <= 9 ? '7-9' : '10+') + '墩·出牌');

      if (isLead) {
        keys.push('首出·' + (isBomb ? '炸弹' : (info.type === 'single' ? '单张' : '复合')));
      } else {
        var small = (trickLen <= 2 && trickVal <= 8);
        if (isBomb) keys.push((small ? '小牌被炸' : '大牌被炸') + '·用炸弹');
        if (hasJokerPair) keys.push((small ? '小牌' : '大牌') + '·一对王压');
        else if (hasJoker) keys.push((small ? '小牌' : '大牌') + '·单王压');
        if (!isBomb && !hasJoker) keys.push((small ? '小牌' : '大牌') + '·普通压');
      }
      decisions.push({ seat: seat, keys: keys });
    }

    if (!played) {
      var p2 = g.pass(seat);
      if (!p2 || p2.ok === false) break;
    } else {
      var r = g.play(seat, mv.cards);
      if (r && r.ok === false) break;
    }
  }

  if (!g.over) continue;
  // 名次：g.ranks 应该是按出完先后排的座位号
  var ranks = g.finished || [];
  var firstSeat = ranks[0];
  decisions.forEach(function (d) {
    addBucket('（全部）', d.seat === firstSeat);
    d.keys.forEach(function (k) { addBucket(k, d.seat === firstSeat); });
  });
}

if (OUT) {
  require('fs').writeFileSync(OUT, JSON.stringify({
    games: GAMES, start: START, buckets: buckets, total: total
  }));
  console.log('片 ' + START + ' 完成：' + GAMES + ' 局，决策点 ' + total.n);
  process.exit(0);
}

var base = total.n ? total.first / total.n : 0;
console.log('=== 决策挖掘 ===');
console.log('  局数 ' + GAMES + '，决策点 ' + total.n + '，用时 ' + ((Date.now() - t0) / 1000).toFixed(1) + 's');
console.log('  基线头游率（所有出牌决策平均）：' + (base * 100).toFixed(1) + '%');
console.log('');
console.log('  处境                                 样本    头游率    与基线差');
console.log('  ' + '-'.repeat(66));

var rows = Object.keys(buckets)
  .filter(function (k) { return buckets[k].n >= 200; })
  .map(function (k) {
    var b = buckets[k];
    return { k: k, n: b.n, rate: b.first / b.n, delta: (b.first / b.n) - base };
  })
  .sort(function (a, b) { return b.delta - a.delta; });

rows.forEach(function (r) {
  var mark = r.delta > 0.03 ? ' ↑' : (r.delta < -0.03 ? ' ↓' : '  ');
  var label = r.k;
  while (label.length < 34) label += ' ';
  console.log('  ' + label + String(r.n).padStart(5) +
    (r.rate * 100).toFixed(1).padStart(9) + '%' +
    ((r.delta >= 0 ? '+' : '') + (r.delta * 100).toFixed(1)).padStart(9) + '%' + mark);
});

console.log('');
console.log('  说明：↑ 高于基线 3 个点以上（值得写成规则）；↓ 低于 3 个点以上（该禁）；');
console.log('        中间那批 = 数据说不出差别 —— 别凭感觉下结论。');
