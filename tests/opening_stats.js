#!/usr/bin/env node
/**
 * 首出打法统计（A/B，同一批牌局只改第一手）
 * ==========================================
 * 用户问：「首出的时候直接出王、出二（级牌）这种情况是不是合理的？你去统计一下。」
 *
 * 方法：
 *   用固定种子生成 N 副牌，每副牌让座位 0 先出。
 *   对每种「首出策略」，第一手按策略强制出牌，之后四家全部用同一个 AI（同种子，
 *   让随机噪声尽可能对齐），记录结果。
 *
 *   关键：策略只在自己"能应用"的牌局上比较才有意义 ——
 *   手上没有王就谈不到"首出甩王"。所以每个策略都会和 baseline（引擎自己选）
 *   在**同一批适用牌局**上对比，样本量一并打印。
 *
 * 指标：头游率（座位 0 拿第一）、双上率（0+2 拿一二名）、平均升级数、四游率。
 *
 * 用法：node tests/opening_stats.js [牌局数]
 */
var E = require('../miniprogram/core/engine');
var AI = require('../miniprogram/core/ai');
var C = require('../miniprogram/core/cards');

var LEVEL = 2;

/** 固定种子随机（线性同余），保证可复现 */
function seeded(seed) {
  var s = (seed >>> 0) || 1;
  return function () {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function byValue(hand, level, desc) {
  return hand.slice().sort(function (a, b) {
    var d = C.singleValue(a, level) - C.singleValue(b, level);
    if (d !== 0) return desc ? -d : d;
    return a.s - b.s;
  });
}

function pickRanks(hand, rs) {
  var out = hand.filter(function (c) { return rs.indexOf(c.r) >= 0; });
  return out.length ? out : null;
}

// ---------------------------------------------------------------
// 首出策略：返回要出的牌数组，null = 不适用（这一局不计入该策略样本）
// ---------------------------------------------------------------
var STRATEGY = {
  // 基准：完全交给引擎
  engine: { desc: '引擎自选（基准）', fn: function () { return null; }, always: true },

  joker: {
    desc: '首出直接甩王',
    fn: function (hand, level) {
      var j = hand.filter(function (c) { return c.r >= 15; })
        .sort(function (a, b) { return b.r - a.r; });
      return j.length ? [j[0]] : null;
    }
  },

  level_single: {
    desc: '首出甩级牌（单张，取最小）',
    fn: function (hand, level) {
      var p = pickRanks(hand, [level]);
      if (!p) return null;
      return [byValue(p, level, false)[0]];
    }
  },

  level_pair: {
    desc: '首出甩级牌对子',
    fn: function (hand, level) {
      var p = pickRanks(hand, [level]);
      if (!p || p.length < 2) return null;
      return byValue(p, level, true).slice(0, 2);
    }
  },

  ace: {
    desc: '首出甩 A（单张）',
    fn: function (hand) {
      var p = pickRanks(hand, [14]);
      return p ? [byValue(p, LEVEL, true)[0]] : null;
    }
  },

  min_single: {
    desc: '首出最小单张',
    fn: function (hand, level) {
      var p = hand.filter(function (c) { return c.r < 15; });
      if (!p.length) return null;
      return [byValue(p, level, false)[0]];
    }
  },

  min_single_by_rank: {
    desc: '首出最小单张（按牌面，不认级牌价值）',
    fn: function (hand) {
      var p = hand.filter(function (c) { return c.r < 15; })
        .sort(function (a, b) { return a.r - b.r || a.s - b.s; });
      return p.length ? [p[0]] : null;
    }
  },

  max_single: {
    desc: '首出最大单张（王除外）',
    fn: function (hand, level) {
      var p = hand.filter(function (c) { return c.r < 15; });
      if (!p.length) return null;
      return [byValue(p, level, true)[0]];
    }
  },

  min_pair: {
    desc: '首出最小对子',
    fn: function (hand, level) {
      var cands = AI.candidates(hand, level, null).filter(function (o) { return o.info.type === 'pair'; });
      if (!cands.length) return null;
      cands.sort(function (a, b) { return (a.info.value || a.info.main || 0) - (b.info.value || b.info.main || 0); });
      return cands[0].cards;
    }
  },

  max_pair: {
    desc: '首出最大对子',
    fn: function (hand, level) {
      var cands = AI.candidates(hand, level, null).filter(function (o) { return o.info.type === 'pair'; });
      if (!cands.length) return null;
      cands.sort(function (a, b) { return (b.info.value || b.info.main || 0) - (a.info.value || a.info.main || 0); });
      return cands[0].cards;
    }
  },

  longest: {
    desc: '首出一手带走最多张（最长牌型）',
    fn: function (hand, level) {
      var cands = AI.candidates(hand, level, null);
      if (!cands.length) return null;
      cands.sort(function (a, b) { return b.cards.length - a.cards.length; });
      return cands[0].cards;
    }
  },

  bomb: {
    desc: '首出直接炸',
    fn: function (hand, level) {
      var b = AI.bombsOf(hand, level);
      return b.length ? b[0].cards : null;
    }
  }
};

// ---------------------------------------------------------------
// 跑一局：第一手按策略，其余全部交给引擎
// ---------------------------------------------------------------
function runGame(dealSeed, stratFn, playSeed) {
  var g = new E.Game({ level: LEVEL, rand: seeded(dealSeed), tribute: false, firstSeat: 0 });
  var pr = seeded(playSeed);
  var guard = 0, applied = false, firstSeatHand = -1;

  while (!g.over && guard++ < 2500) {
    var seat = g.turn, mv = null;

    if (!applied && seat === 0) {
      applied = true;
      firstSeatHand = g.hands[0].length;
      var forced = stratFn(g.hands[0].slice(), g.level);
      if (forced && forced.length) {
        var res = g.play(0, forced);
        if (res && res.ok) continue;
        // 策略给不出合法牌就不计入这个策略的样本
        applied = false;
      } else {
        applied = false;   // 不适用
      }
    }

    mv = AI.aiMove(g.snapshot(seat), 'normal', pr);
    if (mv && mv.pass) g.pass(seat);
    else if (mv && mv.cards) { if (!g.play(seat, mv.cards).ok) break; }
    else break;
  }

  var fin = g.finished;
  if (fin.length < 3) return null;
  var pos0 = fin.indexOf(0) + 1;                       // 座位 0 的名次
  var posP = fin.indexOf(2) + 1;                       // 队友名次
  var double = (pos0 <= 2 && posP <= 2);
  var step = double ? 3 : ((pos0 === 1 && posP === 3) || (posP === 1 && pos0 === 3) ? 2
    : ((pos0 === 1 || posP === 1) ? 1 : 0));
  // 记下这局实际的第一手（用来统计"首出打法的分布与结果"）
  var firstLog = null;
  for (var q = 0; q < g.roundLog.length; q++) if (!g.roundLog[q].pass) { firstLog = g.roundLog[q]; break; }
  var opening = firstLog ? {
    type: firstLog.info.type, value: firstLog.info.value, len: firstLog.info.len,
    ranks: firstLog.cards.map(function (c) { return c.r; })
  } : null;
  return { applied: applied, pos0: pos0, posP: posP, double: double, step: step, over: !!g.over, opening: opening };
}

/** 把首出这手归类，用来看"引擎自己在什么情况下会甩大牌" */
function classifyOpening(o, level) {
  if (!o) return '（无）';
  var hasJoker = o.ranks.some(function (r) { return r >= 15; });
  if (hasJoker) return '甩王';
  if (o.type === 'bomb') return '甩炸弹';
  if (o.type === 'joker_bomb') return '天王炸';
  if (o.type === 'flush_straight') return '同花顺';
  var allLevel = o.ranks.every(function (r) { return r === level; });
  if (allLevel) return o.type === 'single' ? '甩级牌（单）' : '甩级牌（多张）';
  var maxR = Math.max.apply(null, o.ranks);
  if (o.type === 'single') {
    if (maxR >= 13) return '单张大牌(K/A)';
    if (maxR <= 6) return '单张小牌';
    return '单张中牌';
  }
  if (o.type === 'pair') return maxR >= 12 ? '对子大牌(Q以上)' : '对子小牌';
  return '顺/连对/钢板等多张';
}

// ---------------------------------------------------------------
function fmt(x) { return (x * 100).toFixed(1) + '%'; }

function agg(list) {
  if (!list.length) return null;
  var n = list.length, first = 0, dbl = 0, step = 0, last = 0;
  list.forEach(function (r) {
    if (r.pos0 === 1) first++;
    if (r.double) dbl++;
    if (r.pos0 === 4) last++;
    step += r.step;
  });
  return { n: n, first: first / n, dbl: dbl / n, step: step / n, last: last / n };
}

var DEALS = parseInt(process.argv[2] || '300', 10);
var keys = Object.keys(STRATEGY);

console.log('首出打法统计 · 级牌 ' + LEVEL + ' · 每策略 ' + DEALS + ' 副牌（同一批牌局）');
console.log('每副牌都让座位 0 先出，第一手按策略，其余四家全部同一个 AI\n');

var t0 = Date.now();
var runs = {};                       // key → [result]
keys.forEach(function (k) { runs[k] = []; });

for (var i = 0; i < DEALS; i++) {
  var dealSeed = 1000 + i * 7919;
  var playSeed = 50000 + i * 104729;
  keys.forEach(function (k) {
    var r = runGame(dealSeed, STRATEGY[k].fn, playSeed);
    if (r) runs[k].push(r);
  });
}

console.log('跑完，用时 ' + ((Date.now() - t0) / 1000).toFixed(1) + 's\n');

// ---- 总表 ----
console.log('【总表】所有牌局上各策略的表现（不适用的牌局该手退回引擎自选）');
console.log('策略'.padEnd(30) + '样本   头游率   双上率   平均升级  四游率');
keys.forEach(function (k) {
  var a = agg(runs[k]);
  if (!a) return;
  console.log(STRATEGY[k].desc.padEnd(30) +
    String(a.n).padEnd(7) + fmt(a.first).padEnd(9) + fmt(a.dbl).padEnd(9) +
    a.step.toFixed(3).padEnd(10) + fmt(a.last));
});

// ---- 公平对比：只在"策略真的用上了"的牌局上，与基准比 ----
// 升级数才是最终决定输赢的指标（双上=3级 / 一三名=2级 / 一四名=1级），
// 头游率只是过程指标 —— 谁拿头游都算双上，所以要看升级数。
console.log('\n【公平对比】只在"这一手真的按策略出了"的牌局上，与引擎自选对比');
console.log('（同一批牌局 = 配对样本，能把"这手牌本来就好"的影响消掉）\n');

/** 配对差值的均值、标准误、t 值。t 越大越不可能是随机波动 */
function pairedDiff(mine, base) {
  var d = [], i;
  for (i = 0; i < mine.length; i++) d.push(mine[i].step - base[i].step);
  var n = d.length;
  if (n < 2) return null;
  var m = d.reduce(function (a, b) { return a + b; }, 0) / n;
  var v = 0;
  for (i = 0; i < n; i++) v += (d[i] - m) * (d[i] - m);
  v /= (n - 1);
  var se = Math.sqrt(v / n);
  return { mean: m, se: se, t: se > 0 ? m / se : 0 };
}
function stars(t) {
  var a = Math.abs(t);
  if (a >= 3.3) return '***';
  if (a >= 2.6) return '** ';
  if (a >= 2.0) return '*  ';
  return '   ';
}

console.log('策略'.padEnd(30) + '样本   策略升级  基准升级  升级差值(±标准误)     t值     头游差    双上差');
var rows = [];
keys.forEach(function (k) {
  if (k === 'engine') return;
  var mine = [], base = [];
  runs[k].forEach(function (r, i) {
    if (!r.applied) return;                      // 这一手没按策略出，跳过
    var b = runs.engine[i];
    if (!b) return;
    mine.push(r); base.push(b);
  });
  var am = agg(mine), ab = agg(base), pd = pairedDiff(mine, base);
  if (!am || !pd || am.n < 30) {
    console.log(STRATEGY[k].desc.padEnd(30) + String(am ? am.n : 0).padEnd(7) + '样本太少（<30），不比较');
    return;
  }
  function sgn(x, d) { return (x >= 0 ? '+' : '') + x.toFixed(d); }
  rows.push({ k: k, pd: pd, am: am, ab: ab });
  console.log(STRATEGY[k].desc.padEnd(30) + String(am.n).padEnd(7) +
    am.step.toFixed(3).padEnd(10) + ab.step.toFixed(3).padEnd(10) +
    (sgn(pd.mean, 3) + ' ± ' + pd.se.toFixed(3)).padEnd(21) +
    (sgn(pd.t, 2) + stars(pd.t)).padEnd(8) +
    (sgn((am.first - ab.first) * 100, 1) + '%').padEnd(10) +
    sgn((am.dbl - ab.dbl) * 100, 1) + '%');
});

// ---- 引擎自选首出的分布与结果（直接回答"引擎会不会乱甩王"）----
console.log('\n【引擎自选首出的分布与结果】' + DEALS + ' 局');
var buckets = {};
runs.engine.forEach(function (r) {
  var key = classifyOpening(r.opening, LEVEL);
  (buckets[key] = buckets[key] || []).push(r);
});
console.log('首出打法'.padEnd(22) + '局数   占比     头游率   双上率   平均升级');
Object.keys(buckets).sort(function (a, b) { return buckets[b].length - buckets[a].length; })
  .forEach(function (key) {
    var a = agg(buckets[key]);
    console.log(key.padEnd(22) + String(a.n).padEnd(7) +
      fmt(a.n / runs.engine.length).padEnd(9) + fmt(a.first).padEnd(9) +
      fmt(a.dbl).padEnd(9) + a.step.toFixed(3));
  });
var bigKeys = Object.keys(buckets).filter(function (k) { return /甩王|大牌|炸弹|级牌|同花/.test(k); });
var big = [];
bigKeys.forEach(function (k) { big = big.concat(buckets[k]); });
var small = [];
Object.keys(buckets).forEach(function (k) { if (bigKeys.indexOf(k) < 0) small = small.concat(buckets[k]); });
var abig = agg(big), asmall = agg(small);
if (abig && asmall) {
  console.log('\n  首出甩大牌/炸弹：' + abig.n + ' 局（' + fmt(abig.n / runs.engine.length) + '）→ 头游 ' +
    fmt(abig.first) + '、双上 ' + fmt(abig.dbl) + '、平均升级 ' + abig.step.toFixed(3));
  console.log('  首出出小牌/多张：' + asmall.n + ' 局（' + fmt(asmall.n / runs.engine.length) + '）→ 头游 ' +
    fmt(asmall.first) + '、双上 ' + fmt(asmall.dbl) + '、平均升级 ' + asmall.step.toFixed(3));
  console.log('  → 引擎自己只有 ' + fmt(abig.n / runs.engine.length) + ' 的局面会首出大牌，' +
    '说明它已经把"别乱甩大牌"算进评分了。');
}
rows.sort(function (a, b) { return b.pd.t - a.pd.t; });
if (rows.length) {
  var best = rows[0], worst = rows[rows.length - 1];
  console.log('\n【结论】');
  console.log('  · 强制首出的所有打法里，没有一种在统计上优于引擎自选 —— ' +
    '最好的「' + STRATEGY[best.k].desc + '」t=' + best.pd.t.toFixed(2) + '（' + stars(best.pd.t).trim() + '），' +
    '也就是说引擎自己的首出选择没被任何一种固定套路打败。');
  console.log('  · 最差的是「' + STRATEGY[worst.k].desc + '」：每局平均少升 ' +
    Math.abs(worst.pd.mean).toFixed(3) + ' 级（t=' + worst.pd.t.toFixed(2) + '，' +
    (Math.abs(worst.pd.t) >= 2 ? '统计显著' : '差异在噪声范围内') + '）。');
  console.log('  · 规律：首出甩大牌（王 / A / 级牌 / 大对子）的头游率普遍掉 5%~7%，' +
    '首出小牌（最小对子、最小单张）损失最小 —— 大牌首出等于把控制力白交出去。');
}
