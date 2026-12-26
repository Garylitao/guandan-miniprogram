/**
 * solver.js — 蒙特卡洛推演求解器（纯逻辑，不依赖 wx）
 *
 * 为什么需要它：启发式评分只能回答"这手牌好不好打"，回答不了"打完这手，本局我方能升几级"。
 * 掼蛋的胜负是按【队伍名次】结算的（双上升3级 / 头游+三游升2级 / 头游+末游升1级），
 * 所以决策目标必须是队伍升级期望，而不是单墩输赢。
 *
 * 三步：
 *  ① 抽样：把 mind.js 算出的"未见牌池"按各家真实张数随机分配，并用【读牌约束】修正
 *     （某家过掉过"对 K"→ 抽样出来的手牌里不该有更大的对子，用换牌修掉）
 *  ② 推演：把抽到的隐藏局面灌进 engine，四家用同一套策略打完本局
 *  ③ 统计：同一副抽样局面下把每个候选都推演一遍（共同随机数，方差小），
 *     输出每手的 我方升级期望 / 双头游率 / 拿头游率
 */
'use strict';

var C = require('./cards');
var R = require('./rules');
// 惰性取引擎：避免任何加载顺序下的循环依赖问题
function eng() { return require('./engine'); }

function teamOf(seat) { return seat % 2; }

/**
 * 名次 → 【指定队伍】的升级收益
 * 必须传入视角队伍：决策者可能是任意座位（0/2 是 0 队，1/3 是 1 队），
 * 写死成 0 队的话，1 号位决策时会去最大化对手收益，等于主动往输里打。
 */
function payoffOf(finished, myTeam) {
  myTeam = (myTeam === undefined) ? 0 : myTeam;
  var order = (finished || []).slice();
  for (var s = 0; s < 4; s++) if (order.indexOf(s) < 0) order.push(s);
  var head = order[0], mate = (head + 2) % 4, pos = order.indexOf(mate);
  if (teamOf(head) !== myTeam) return { step: 0, head: false, double: false, order: order };
  return { step: pos === 1 ? 3 : (pos === 2 ? 2 : 1), head: true, double: pos === 1, order: order };
}

/** 可复现的伪随机 */
function mulberry32(a) {
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    var t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

/** 把未见牌池按各家张数随机分配（花色按 2 张同花色近似还原，保留同花顺可能） */
function sampleHands(M, rand) {
  var pool = [];
  for (var r = 2; r <= 16; r++) {
    var c = M.cnt[r] || 0;
    for (var i = 0; i < c; i++) {
      var card = { s: i % 4, r: r, id: 'x' + r + '_' + i };
      if (card.s === 1) card.s = 0;                 // 花色只是近似（影响同花顺概率）
      pool.push(card);
    }
  }
  var wLeft = M.w || 0;
  for (var w = 0; w < wLeft; w++) pool.push({ s: -1, r: M.level, id: 'wild' + w });
  for (var k = pool.length - 1; k > 0; k--) {
    var jj = Math.floor(rand() * (k + 1));
    var t = pool[k]; pool[k] = pool[jj]; pool[jj] = t;
  }
  // 【关键】按座位精确分发：决策者本人的手牌必须原样保留，其余三家按各自真实张数分池
  var hands = [[], [], [], []];
  hands[M.seat] = (M.myHand || []).slice();
  var idx = 0;
  for (var s2 = 0; s2 < 4; s2++) {
    if (s2 === M.seat) continue;
    var need = (M.hands && M.hands[s2]) ? M.hands[s2].length : 0;
    hands[s2] = pool.slice(idx, idx + need);
    idx += need;
  }
  return hands;
}

/** 读牌约束修正：把"被读死"的牌从该家手里换出去 */
function repair(hands, M, rand) {
  var seats = [];
  for (var s = 0; s < 4; s++) if (s !== M.seat) seats.push(s);
  for (var pass = 0; pass < 3; pass++) {
    var changed = false;
    for (var si = 0; si < seats.length; si++) {
      var seat = seats[si];
      var d = (M.declined && M.declined[seat]) || [];
      for (var di = 0; di < d.length; di++) {
        var e = d[di];
        if (e.soft) continue;
        var bad = offender(hands[seat], M.level, e);
        if (!bad) continue;
        // 找另一个座位换牌：换回一张"不比要求更强"的牌
        var others = seats.filter(function (x) { return x !== seat; });
        var b = others[Math.floor(rand() * others.length)];
        var pool2 = [];
        for (var pi = 0; pi < hands[b].length; pi++) {
          var cd = hands[b][pi];
          if (C.isWild(cd, M.level)) continue;
          if (weaker(cd, M.level, e)) pool2.push(pi);
        }
        if (!pool2.length) continue;
        var pi2 = pool2[Math.floor(rand() * pool2.length)];
        var tmp = hands[b][pi2];
        hands[b][pi2] = bad;
        var at = hands[seat].indexOf(bad);
        hands[seat][at] = tmp;
        changed = true;
      }
    }
    if (!changed) break;
  }
}

/** 这张牌是不是"本来能压过 e 却没压"的罪证（返回一张最该换走的牌） */
function offender(hand, level, e) {
  var sv = {};
  for (var r = 2; r <= 16; r++) sv[r] = C.singleValue({ s: 0, r: r }, level);
  if (e.type === 'bomb' || e.type === 'flush_straight' || e.type === 'joker_bomb') return null;
  var need = e.len, by = C.groupByRank(hand);
  var best = null;
  for (var rk in by) {
    if (sv[rk] <= e.value) continue;
    if (by[rk].length >= need) {
      if (!best || sv[rk] > sv[best]) best = rk;
    }
  }
  if (!best) return null;
  return by[best][by[best].length - 1];
}
function weaker(card, level, e) {
  var v = C.singleValue(card, level);
  if (e.type === 'bomb') return true;
  return v <= e.value;
}

var STATS = { rollouts: 0, finished: 0, illegal: 0, stuck: 0, bad: [] };

/** 推演一副（隐藏手牌已给定）到本局结束；打不完返回 null（不落地就不该计入统计） */
function rollout(state, hands, opt, rand, moveFn, style, myTeam) {
  STATS.rollouts++;
  var g = eng().fromPosition({
    level: state.level, hands: hands, turn: state.turn,
    finished: state.finished, played: state.played, roundLog: state.roundLog,
    table: state.table, trickNo: state.trickNo
  });
  var res = opt.pass ? g.pass(state.seat) : g.play(state.seat, opt.cards, opt.info);
  if (!res || res.ok === false) return null;
  var guard = 0;
  while (!g.over && guard++ < 600) {
    var s = g.turn;
    var mv = moveFn(g.snapshot(s), style, rand);
    var r2 = (!mv || mv.pass) ? g.pass(s) : g.play(s, mv.cards, mv.info);
    if (!r2 || r2.ok === false) {
      STATS.illegal++;
      if (STATS.bad.length < 25 && typeof R !== 'undefined') {
        var _req = (g.table && g.table.bestMove) ? g.table.bestMove.info : null;
        var _info = R.bestAnalyze(mv && mv.cards ? mv.cards : [], g.level);
        STATS.bad.push(((mv && mv.pass) ? '过牌被拒' : '出' + (mv && mv.cards ? mv.cards.length : 0) + '张')
          + ' | 台面=' + (_req ? _req.type + '值' + _req.value : '首出')
          + ' | 我识别=' + (_info ? _info.type + '值' + _info.value : '非法')
          + ' | 手牌=' + (mv && mv.cards ? mv.cards.map(function (c) { return c.r + (c.s === -1 ? 'w' : ''); }).join(',') : ''));
      }
      // 兜底：首出不能过牌 → 甩最小单张；跟牌 → 过牌。不让一次非法出牌毁掉整次推演
      var h = g.hands[s];
      if (!h || !h.length) break;
      if (g.table && g.table.bestMove) {
        r2 = g.pass(s);
      } else {
        r2 = g.play(s, [h[h.length - 1]], null);
      }
      if (!r2 || r2.ok === false) { STATS.stuck++; break; }
    }
  }
  if (g.result && g.result.order) { STATS.finished++; return payoffOf(g.result.order, myTeam); }
  STATS.stuck++;
  return null;                     // 没打完的推演一律丢弃
}

/**
 * 对一组候选做蒙特卡洛推演
 * @param state  真实局面（hands[0] 是我的真牌）
 * @param M      mind 牌局记忆（提供未见牌池 + 读牌约束）
 * @param options 候选 [{cards,info}] 或 {pass:true}
 * @param opts   { trials, style, moveFn, rand, budgetMs }
 * @returns [{ trials, step, headRate, doubleRate }]
 */
function evaluate(state, M, options, opts) {
  opts = opts || {};
  // 守卫：候选方案只对"当前出牌方"有意义。若传入的是旁观视角（seat ≠ turn），
  // 首手必然非法、整批推演会被丢空 —— 直接返回零抽样，让调用方回落到启发式。
  var zeroed = function () {
    return (options || []).map(function () { return { trials: 0, step: 0, head: 0, double: 0, headRate: 0, doubleRate: 0, sumSq: 0 }; });
  };
  if (state.seat !== undefined && state.turn !== undefined && state.seat !== state.turn) return zeroed();
  if (!options || !options.length) return zeroed();
  var trials = opts.trials || 40;
  var moveFn = opts.moveFn || quickMove;
  var style = opts.style || 'normal';
  var myTeam = (state.seat === undefined ? 0 : state.seat) % 2;   // 视角队伍：按决策者的座位算
  var rand = opts.rand || mulberry32(opts.seed || 20261013);
  var budget = opts.budgetMs || 900;
  var t0 = Date.now();
  var res = [];
  for (var i = 0; i < options.length; i++) res.push({ trials: 0, step: 0, head: 0, double: 0 });

  for (var t = 0; t < trials; t++) {
    if (Date.now() - t0 > budget) break;
    var hands = sampleHands(M, rand);
    repair(hands, M, rand);
    for (var oi = 0; oi < options.length; oi++) {
      var p = rollout(state, hands, options[oi], rand, moveFn, style, myTeam);
      if (!p) continue;
      var r = res[oi];
      r.trials++;
      r.step += p.step;
      if (p.head) r.head++;
      if (p.double) r.double++;
    }
  }
  for (var k = 0; k < res.length; k++) {
    var r2 = res[k];
    if (r2.trials) {
      r2.step = r2.step / r2.trials;
      r2.headRate = r2.head / r2.trials;
      r2.doubleRate = r2.double / r2.trials;
    } else {
      r2.step = 0; r2.headRate = 0; r2.doubleRate = 0;
    }
  }
  return res;
}


// =====================================================================
// 推演用快策略：只用常识（小牌先走 / 长牌型先走 / 保炸 / 该炸才炸 / 不顶队友）
// 目标是最快速度打完一副，单步 O(手牌)，不需要 evaluate
// =====================================================================
function svOf(r, level) { return C.singleValue({ s: 0, r: r }, level); }

function buckets(hand, level) {
  var by = {}, wilds = [], ranks = [];
  for (var i = 0; i < hand.length; i++) {
    var c = hand[i];
    if (C.isWild(c, level)) { wilds.push(c); continue; }
    if (!by[c.r]) { by[c.r] = []; ranks.push(c.r); }
    by[c.r].push(c);
  }
  ranks.sort(function (a, b) { return svOf(a, level) - svOf(b, level); });
  return { by: by, wilds: wilds, ranks: ranks };
}

function bombsIn(by, wilds, level) {
  var out = [];
  for (var r in by) {
    var g = by[r];
    if (g.length >= 4) out.push({ cards: g.slice(), len: g.length, value: svOf(r, level), type: 'bomb' });
    else if (g.length + wilds.length >= 4) {
      out.push({ cards: g.concat(wilds.slice(0, 4 - g.length)), len: 4, value: svOf(r, level), type: 'bomb' });
    }
  }
  return out;
}

/** 用窗口扫描找比 minValue 大的顺子/三连对/钢板（返回最便宜的一手） */
function runWindow(by, wilds, level, kind, rankLen, minValue) {
  var best = null;
  for (var lo = 3; lo + rankLen - 1 <= 14; lo++) {
    var hi = lo + rankLen - 1;
    if (hi <= minValue) continue;
    var cards = [], miss = 0;
    for (var r = lo; r <= hi; r++) {
      var g = by[r] || [];
      var take = Math.min(kind, g.length);
      for (var t = 0; t < take; t++) cards.push(g[t]);
      miss += (kind - take);
    }
    if (miss > wilds.length) continue;
    for (var w = 0; w < miss; w++) cards.push(wilds[w]);
    if (!best || hi < best.hi) best = { cards: cards, hi: hi, value: hi };
  }
  return best;
}

/** 首出选牌 */
function leadPick(hand, level, bk, state) {
  var n = hand.length, by = bk.by, wilds = bk.wilds;
  // 一次走完
  if (n <= 8) {
    var whole = R.bestAnalyze(hand, level);
    if (whole) return { cards: hand.slice(), info: whole };
  }
  var minOpp = 99;
  for (var i = 0; i < 4; i++) {
    if (i === state.seat || i === (state.seat + 2) % 4) continue;
    var m = (state.hands[i] || []).length;
    if (m < minOpp) minOpp = m;
  }
  // 长牌型先走（钢板 6 → 三连对 6 → 顺子 5），取最小的一档
  var specs = [{ k: 3, rl: 2 }, { k: 2, rl: 3 }, { k: 1, rl: 5 }];
  for (var si = 0; si < specs.length; si++) {
    var w = runWindow(by, wilds, level, specs[si].k, specs[si].rl, 0);
    if (w && R.bestAnalyze(w.cards, level)) return { cards: w.cards };   // 终检：必须是合法牌型
  }
  // 三张 / 对子 / 单张：取"张数最多、点数最小"的一组，避免拆散
  var grp = null;
  for (var ri = 0; ri < bk.ranks.length; ri++) {
    var r = bk.ranks[ri], g = by[r];
    if (!grp || g.length > grp.cards.length) grp = { cards: g.slice(0, Math.min(3, g.length)) };
    if (grp.cards.length >= 3) break;
  }
  var useBomb = (n <= 4) || (minOpp <= 2);
  if (useBomb) {
    var bs = bombsIn(by, wilds, level);
    if (bs.length) return { cards: bs[0].cards };
  }
  if (grp) return { cards: grp.cards };
  return { cards: [hand[0]] };
}

/** 跟牌选牌（返回 {cards} 或 {pass:true}） */
function followPick(hand, level, bk, req, state) {
  var by = bk.by, wilds = bk.wilds;
  var want = req.value, needLen = req.len;
  var minOpp = 99;
  for (var i = 0; i < 4; i++) {
    if (i === state.seat || i === (state.seat + 2) % 4) continue;
    var m = (state.hands[i] || []).length;
    if (m < minOpp) minOpp = m;
  }
  var partnerBest = (state.table && state.table.bestSeat === ((state.seat + 2) % 4));
  if (partnerBest) return { pass: true };                 // 谁打谁收，不顶队友

  var cand = null;
  if (req.type === 'single' || req.type === 'pair' || req.type === 'triple') {
    for (var ri = 0; ri < bk.ranks.length; ri++) {
      var r = bk.ranks[ri];
      if (svOf(r, level) <= want) continue;
      var g = by[r];
      if (g.length >= needLen) { cand = { cards: g.slice(0, needLen), value: svOf(r, level) }; break; }
      if (g.length + wilds.length >= needLen) { cand = { cards: g.concat(wilds.slice(0, needLen - g.length)), value: svOf(r, level) }; break; }
    }
  } else if (req.type === 'straight' || req.type === 'tube' || req.type === 'plate') {
    var k = req.type === 'straight' ? 1 : (req.type === 'tube' ? 2 : 3);
    var rl = Math.round(needLen / k);
    var w = runWindow(by, wilds, level, k, rl, want);
    if (w) cand = { cards: w.cards, value: w.value };
  } else if (req.type === 'fullhouse') {
    var tri = null, pr = null;
    for (var r2 = 0; r2 < bk.ranks.length; r2++) {
      var rr = bk.ranks[r2], gg = by[rr];
      if (!tri && svOf(rr, level) > want && (gg.length >= 3 || gg.length + wilds.length >= 3)) {
        // 【必须恰好 3 张】gg.length >= 4 时要截断，否则会组出 6 张的非法"三带二"
        var trip = gg.length >= 3 ? gg.slice(0, 3) : gg.concat(wilds.slice(0, 3 - gg.length));
        tri = { cards: trip, r: rr };
      }
    }
    if (tri) {
      for (var r3 = 0; r3 < bk.ranks.length; r3++) {
        var rr3 = bk.ranks[r3];
        if (rr3 === tri.r) continue;
        if (by[rr3].length >= 2) { pr = by[rr3].slice(0, 2); break; }
      }
      if (pr) cand = { cards: tri.cards.concat(pr), value: want + 1 };
    }
  }
  if (cand) {
    var ci = R.bestAnalyze(cand.cards, level);
    if (ci && ci.type === req.type && ci.value > req.value) return { cards: cand.cards };
  }

  // 出不来同型 → 考虑炸弹（该炸才炸）
  var bs = bombsIn(by, wilds, level);
  var bigger = [];
  for (var bi = 0; bi < bs.length; bi++) {
    var okb = R.isBombMove(req) ? (R.moveClass({ type: 'bomb', len: bs[bi].len, value: bs[bi].value }) > R.moveClass(req)) : true;
    if (okb) bigger.push(bs[bi]);
  }
  if (bigger.length) {
    bigger.sort(function (a, b) { return a.len - b.len || a.value - b.value; });
    if (minOpp <= 3 || hand.length <= 6) return { cards: bigger[0].cards };
  }
  return { pass: true };
}

function quickMove(state) {
  var hand = state.hands[state.seat] || [];
  if (!hand.length) return { pass: true };
  var level = state.level;
  var req = state.table && state.table.bestMove ? state.table.bestMove.info : null;
  var bk = buckets(hand, level);
  if (!req) return leadPick(hand, level, bk, state);
  return followPick(hand, level, bk, req, state);
}

module.exports = {
  evaluate: evaluate,
  sampleHands: sampleHands,
  repair: repair,
  rollout: rollout,
  payoffOf: payoffOf,
  mulberry32: mulberry32,
  quickMove: quickMove,
  STATS: STATS
};
