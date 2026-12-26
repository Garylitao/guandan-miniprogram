/**
 * mind.js — 掼蛋"记牌 / 算牌 / 读牌"引擎（纯逻辑，不依赖 wx）
 *
 * 四层递进，出牌理由就按这个链条生成：
 *   ① 记牌（事实层，100% 确定）：108 张牌中，每种点数"已出几张 / 我手上几张 / 外面还剩几张"
 *   ② 读牌（约束层）：从每家的「过牌 / 首出 / 跟牌」反推他缺什么、有什么
 *        - 某家过掉"对K" → 他手上没有比 K 更大的对子（硬约束，只留藏牌余量）
 *        - 某家本墩已过牌 → 掼蛋规则下本墩他不会再出，铁定压不住你
 *   ③ 算牌（概率层）：把未见牌当作在另外三家之间的随机分配（人数已知 → 超几何分布），
 *      逐点数用生成函数精确算出"他手上有没有能压过这手的组合"，再乘上逢人配（万能牌）修正
 *   ④ 拆牌（残局层）：按剩余张数反推对方可能的牌型结构（125 型 / 44 型 / 35 型…）
 */
'use strict';

var C = require('./cards');
var R = require('./rules');

// ---------------- 数值工具（大组合数取对数，避免溢出） ----------------
var LF = (function () {
  var a = [0];
  for (var i = 1; i <= 160; i++) a[i] = a[i - 1] + Math.log(i);
  return a;
})();
function lnC(n, k) {
  if (k < 0 || k > n) return -Infinity;
  if (k === 0 || k === n) return 0;
  return LF[n] - LF[k] - LF[n - k];
}
function comb(n, k) {
  if (k < 0 || k > n) return 0;
  return Math.exp(lnC(n, k));
}
/** C(n,k) / C(N,m) */
function ratio(n, k, N, m) {
  if (k < 0 || k > n || m < 0 || m > N) return 0;
  return Math.exp(lnC(n, k) - lnC(N, m));
}
function clamp01(x) { return x < 0 ? 0 : (x > 1 ? 1 : x); }

/**
 * 抽 n 张牌，且每个"受限点数"的抽中张数不超过 cap 的概率。
 * caps: [{count, cap}]  受限点数在池中的张数 + 允许抽中的上限
 * Z:    不受限的其余牌数    N = Z + Σ caps[i].count
 * 思路：(1+x)^Z × Π(Σ_{j<=cap} C(count,j)x^j) 中 x^n 的系数 / C(N,n)
 */
function probUnderCaps(caps, Z, N, n) {
  if (n < 0 || n > N) return 0;
  var dp = [1];
  for (var i = 0; i < caps.length; i++) {
    var cnt = caps[i].count, cap = Math.min(caps[i].cap, cnt);
    if (cnt <= 0) continue;
    var nd = [];
    for (var a = 0; a < dp.length; a++) {
      if (!dp[a]) continue;
      for (var j = 0; j <= cap && a + j <= n; j++) {
        nd[a + j] = (nd[a + j] || 0) + dp[a] * comb(cnt, j);
      }
    }
    dp = nd;
  }
  var fav = 0;
  for (var t = 0; t < dp.length; t++) {
    if (!dp[t]) continue;
    var rest = n - t;
    if (rest < 0 || rest > Z) continue;
    fav += dp[t] * comb(Z, rest);
  }
  var den = comb(N, n);
  if (!(den > 0)) return n === 0 ? 1 : 0;
  return clamp01(fav / den);
}

// =====================================================================
// 一、记牌：事实层
// =====================================================================

/** 牌张总数表：普通点数 8 张，小王 2 张，大王 2 张 */
var TOTAL = (function () {
  var t = {};
  for (var r = 2; r <= 14; r++) t[r] = 8;
  t[15] = 2; t[16] = 2;
  return t;
})();

/**
 * 建立"牌局记忆"
 * @param state { level, hands, seat, played, roundLog, table, finished }
 * @returns M
 */
function build(state) {
  var level = state.level;
  var seat = state.seat;
  var hands = state.hands || [];
  var played = state.played || [];
  var roundLog = state.roundLog || [];
  var finished = state.finished || [];
  var my = hands[seat] || [];

  // 单值表：3→1 … K→11 A→12 级牌→13 小王→14 大王→15，2→0（最小）
  var sv = {};
  for (var r = 2; r <= 16; r++) sv[r] = C.singleValue({ s: 0, r: r }, level);

  var playedCnt = {}, myCnt = {};
  for (var i = 0; i < played.length; i++) playedCnt[played[i].r] = (playedCnt[played[i].r] || 0) + 1;
  for (var j = 0; j < my.length; j++) myCnt[my[j].r] = (myCnt[my[j].r] || 0) + 1;

  // 逢人配（红桃级牌）单独统计：全场总共 2 张
  var wildTotal = 0, wildMine = 0, wildPlayed = 0;
  for (var a = 0; a < my.length; a++) if (C.isWild(my[a], level)) { wildTotal++; wildMine++; }
  for (var b = 0; b < played.length; b++) if (C.isWild(played[b], level)) wildPlayed++;
  var wildLeft = Math.max(0, 2 - wildMine - wildPlayed);

  // 每种点数"外面还剩几张"（不在我手上、也还没打出 → 一定在另外三家手里）
  var outside = {}, outsideAll = {};
  var N = 0;
  for (var rk in TOTAL) {
    var rr = +rk;
    var left = TOTAL[rr] - (playedCnt[rr] || 0) - (myCnt[rr] || 0);
    if (left < 0) left = 0;
    outsideAll[rr] = left;
    // 级牌里减掉逢人配（万能牌单独建模，避免重复计数）
    var nat = left;
    if (rr === level) nat = Math.max(0, left - wildLeft);
    outside[rr] = nat;
    N += nat;
  }

  // 另外三家的手牌张数
  var sizes = {};
  var others = [];
  for (var s = 0; s < 4; s++) {
    if (s === seat) continue;
    sizes[s] = (hands[s] || []).length;
    if (finished.indexOf(s) < 0) others.push(s);
  }

  var M = {
    level: level, seat: seat, hands: hands, finished: finished,
    myHand: my, myCount: my.length,
    played: played, playedCnt: playedCnt, myCnt: myCnt,
    total: TOTAL, sv: sv,
    outside: outside, outsideAll: outsideAll,
    cnt: outside,            // 池中各点数张数（不含逢人配）
    Nn: N,                   // 自然牌池大小
    w: wildLeft,             // 池中逢人配张数
    N: N + wildLeft,         // 未见牌总数
    wildMine: wildMine,
    sizes: sizes, others: others,
    passed: (state.table && state.table.passed) ? state.table.passed.slice() : [],
    table: state.table || {},
    hold: 0.15,              // 藏牌余量：即使读出来他没有，也留 15% 的可能他故意不出
    log: roundLog
  };
  // 我自己的"牌力账"：王 3 点 / 级牌 2 点 / A 1 点
  M.controlMine = 0;
  for (var mi2 = 0; mi2 < my.length; mi2++) {
    var svm = sv[my[mi2].r] || 0;
    if (svm >= 15) M.controlMine += 3; else if (svm >= 13) M.controlMine += 2; else if (svm >= 12) M.controlMine += 1;
  }
  M.declined = readDeclines(M);
  M.leads = readLeads(M);
  return M;
}

/** 逐手回放，记录每家"过掉了什么要求"，以及每家首出过什么牌型 */
function readDeclines(M) {
  var out = {};
  for (var s = 0; s < 4; s++) out[s] = [];
  var best = null, bestSeat = -1, trick = 0;
  for (var i = 0; i < M.log.length; i++) {
    var e = M.log[i];
    if (e.trickNo !== undefined && e.trickNo !== trick) { trick = e.trickNo; best = null; bestSeat = -1; }
    if (e.pass) {
      if (best) {
        // 让牌给自己的队友 → 信息量低，标记 soft
        var soft = (bestSeat === ((e.seat + 2) % 4));
        out[e.seat].push({
          type: best.type, len: best.len, value: best.value,
          cls: R.moveClass(best), soft: soft,
          left: (M.hands[e.seat] || []).length, trickNo: e.trickNo
        });
      }
    } else {
      best = e.info; bestSeat = e.seat;
    }
  }
  return out;
}

/** 每家"拿到出牌权后首出"的牌型（暴露牌型结构） */
function readLeads(M) {
  var out = {};
  for (var s = 0; s < 4; s++) out[s] = [];
  for (var i = 0; i < M.log.length; i++) {
    var e = M.log[i];
    if (e.pass || !e.info) continue;
    var prev = M.log[i - 1];
    var isLead = !prev || prev.pass === undefined ? false : (prev.pass === true && false);
    // 判定"首出"：该墩的第一手（用 trickNo 判断）
    var firstOfTrick = true;
    for (var k = i - 1; k >= 0; k--) {
      if (M.log[k].trickNo !== e.trickNo) break;
      firstOfTrick = false; break;
    }
    if (firstOfTrick) out[e.seat].push({ type: e.info.type, len: e.info.len, value: e.info.value, trickNo: e.trickNo });
  }
  return out;
}

// =====================================================================
// 二、算牌：概率层
// =====================================================================

/** 抽 n 张里有 k 张逢人配的概率 */
function probWild(M, n, k) {
  if (M.w <= 0) return k === 0 ? 1 : 0;
  return ratio(M.w, k, M.N, n) * comb(M.Nn, n - k);
}

/** 至少 1 张逢人配落到这家手上的概率 */
function pHasWild(M, n) {
  return 1 - ratio(M.Nn, n, M.N, n);
}

/** 抽 n 张里正好抽到某点数 cnt 张里的 j 张的概率（单独看该点数） */
function pRankAtLeast(M, n, r, need) {
  var c = M.cnt[r] || 0;
  if (c < need) return 0;
  if (need <= 0) return 1;
  var p0 = 0;
  for (var j = 0; j < need; j++) p0 += ratio(c, j, M.N, n) * comb(M.N - c, n - j);
  return clamp01(1 - p0);
}

/**
 * 同点数牌型（单张 / 对子 / 三张）能否压过
 * 需要 len 张同点数、且单值 > v（逢人配可以顶替，但逢人配变不出王）
 */
function pSameRank(M, n, v, len) {
  var res = 0;
  var kmax = Math.min(M.w, n);
  // 逢人配能变出的自然点数（2~A）里，有没有能压过 v 的；变不出王
  var wildOk = false;
  for (var rr = 2; rr <= 14; rr++) if (M.sv[rr] > v) { wildOk = true; break; }
  for (var k = 0; k <= kmax; k++) {
    var pk = probWild(M, n, k);
    if (pk <= 0) continue;
    var t = len - k;                       // 还需要几张"自然牌"
    var pCan;
    if (t <= 0) pCan = wildOk ? 1 : 0;     // 全靠逢人配凑（凑不出王）
    else {
      var caps = [], Z = M.Nn;
      for (var r = 2; r <= 16; r++) {
        if (M.sv[r] <= v) continue;
        var c = M.cnt[r] || 0;
        if (c <= 0) continue;
        caps.push({ count: c, cap: t - 1 });
        Z -= c;
      }
      pCan = caps.length ? (1 - probUnderCaps(caps, Z, M.Nn, n - k)) : 0;
    }
    res += pk * pCan;
  }
  return clamp01(res);
}

/**
 * 炸弹压制：要压过一手炸弹，需要更大的炸弹（含天王炸）
 * 对每个点数求出"最大不构成压制的张数" lcap：
 *   · 4 张就已经压得动 → lcap = 3（他一抽到 4 张就是炸弹）
 *   · 4 张压不动 → lcap = 最大的 L，使 L 张炸弹仍压不住我
 */
function pBiggerBomb(M, n, myInfo) {
  var myCls = R.moveClass(myInfo);
  if (myCls >= 10000) return 0;
  var caps = [], Z = M.Nn, any = false;
  for (var r = 2; r <= 14; r++) {
    var c = M.cnt[r] || 0;
    if (c < 4) continue;          // 张数不够成炸 → 永远压不过我，留在 Z 里
    var lcap = null;
    for (var L = 4; L <= Math.min(8, c); L++) {
      if (R.moveClass({ type: 'bomb', len: L, value: M.sv[r] }) <= myCls) lcap = L;
    }
    if (lcap === null) { caps.push({ count: c, cap: 3 }); Z -= c; any = true; }
    else if (lcap >= c) continue;   // 抽满也压不过我，留在 Z 里
    else { caps.push({ count: c, cap: lcap }); Z -= c; any = true; }
  }
  var pRank = any ? (1 - probUnderCaps(caps, Z, M.Nn, n)) : 0;
  // 天王炸：必须抓齐两小王 + 两大王
  var pJoker = 0;
  if ((M.cnt[15] || 0) >= 2 && (M.cnt[16] || 0) >= 2 && n >= 4) {
    pJoker = clamp01(ratio(M.N - 4, n - 4, M.N, n));
  }
  return clamp01(1 - (1 - pRank) * (1 - pJoker));
}

/** 同花顺能压过的概率（当对方手里的同花顺比我这手大）——估算 */
function pFlushStraight(M, n, myInfo) {
  if (R.moveClass(myInfo) >= 5500) return 0;
  return clamp01(pRuns(M, n, { len: 5, value: myInfo.value }, 1) * 0.35);
}

/** 任意炸弹（4 张以上同点数 / 天王炸）的概率 —— 非炸弹牌型也可能被炸 */
function pAnyBomb(M, n) {
  var caps = [], Z = M.Nn, any = false;
  for (var r = 2; r <= 14; r++) {
    var c = M.cnt[r] || 0;
    if (c < 4) continue;
    caps.push({ count: c, cap: 3 });
    Z -= c; any = true;
  }
  var p1 = any ? (1 - probUnderCaps(caps, Z, M.Nn, n)) : 0;
  var p2 = 0;
  if ((M.cnt[15] || 0) >= 2 && (M.cnt[16] || 0) >= 2) p2 = ratio(M.cnt[15] + M.cnt[16], 4, M.N, n);
  return clamp01(1 - (1 - p1) * (1 - p2));
}

/**
 * 连续牌型（顺子 / 三连对 / 钢板 / 同花顺）能否压过 —— 估算
 * @param per 每个点数需要几张（顺子 1、三连对 2、钢板 3）
 */
function pRuns(M, n, info, per) {
  var len = info.len;
  var needRanks = Math.round(len / per);
  var best = 0;
  var pWildIn = pHasWild(M, n);
  for (var lo = 3; lo + needRanks - 1 <= 14; lo++) {
    var hi = lo + needRanks - 1;
    if (hi <= info.value) continue;          // 必须比对方的大
    var p = 1, ok = true;
    for (var r = lo; r <= hi; r++) {
      var pNat = pRankAtLeast(M, n, r, per);
      var pc = pNat + (1 - pNat) * pWildIn;  // 缺的用逢人配顶
      p *= pc;
      if (p <= 1e-6) { ok = false; break; }
    }
    if (ok && p > best) best = p;
  }
  return clamp01(best);
}

/** 三带二：需要一个大三张 + 任意一对 —— 估算 */
function pFullhouse(M, n, v) {
  var caps = [], Z = M.Nn, any = false;
  for (var r = 2; r <= 16; r++) {
    if (M.sv[r] <= v) continue;
    var c = M.cnt[r] || 0;
    if (c < 3) continue;
    caps.push({ count: c, cap: 2 });
    Z -= c; any = true;
  }
  var pT = any ? (1 - probUnderCaps(caps, Z, M.Nn, n)) : 0;
  var pP = 0;
  for (var r2 = 2; r2 <= 16; r2++) {
    var pr = pRankAtLeast(M, n, r2, 2);
    if (pr > pP) pP = pr;
  }
  var p = 1 - (1 - pT) * (1 - pP * 0.55);
  return clamp01(p + pWildIn(M, n) * 0.15);
}
function pWildIn(M, n) { return pHasWild(M, n); }

/**
 * 某家"能压过这手牌"的原始概率（不看读牌信息）
 */
function rawBeat(M, n, info) {
  if (!info || n <= 0) return 0;
  if (R.isBombMove(info)) {
    return pBiggerBomb(M, n, info);
  }
  var t = info.type, pSame = 0;
  if (t === 'single' || t === 'pair' || t === 'triple') pSame = pSameRank(M, n, info.value, info.len);
  else if (t === 'straight') pSame = pRuns(M, n, info, 1);
  else if (t === 'flush_straight') pSame = pRuns(M, n, info, 1) * 0.35;
  else if (t === 'tube') pSame = pRuns(M, n, info, 2);
  else if (t === 'plate') pSame = pRuns(M, n, info, 3);
  else if (t === 'fullhouse') pSame = pFullhouse(M, n, info.value);
  else pSame = 0.03;
  var pBomb = pAnyBomb(M, n);
  return clamp01(1 - (1 - pSame) * (1 - pBomb));
}

/**
 * 读牌修正：这家之前"连这个要求都过不了"→ 他更不可能压过你现在这手
 *
 * 逻辑：他过掉了「压过 X」，说明他手上没有比 X 更强的同型组合。
 * 如果你现在这手 Y 不弱于 X（v_Y >= v_X），那"能压过 Y"就必须比 X 更强 → 他一定没有。
 * 返回读死的那个值（null 表示读不出来）
 */
function passBlocked(M, seat, info) {
  var d = (M.declined && M.declined[seat]) || [];
  var hit = null;
  for (var i = 0; i < d.length; i++) {
    var e = d[i];
    if (e.soft) continue;                         // 让牌给队友，信息量低
    if (R.isBombMove(info)) {
      // 他过掉过一手炸弹 → 他没有比那更大的炸弹
      if (R.isBombMove(e) && e.cls >= R.moveClass(info)) hit = e.cls;
    } else if (e.type === info.type && e.len === info.len && info.value >= e.value) {
      hit = e.value;
    }
  }
  return hit;
}

/**
 * 某家能压过这手牌的概率（含读牌修正 + 本墩已过牌的铁定判定）
 */
function pBeat(M, seat, info) {
  if (!info) return 0;
  if (M.finished.indexOf(seat) >= 0) return 0;
  var n = (M.hands[seat] || []).length;
  if (n <= 0) return 0;
  // 掼蛋：本墩内已经过牌 → 本墩不会再出，铁定压不住
  if (M.passed.indexOf(seat) >= 0) return 0;
  var p = rawBeat(M, n, info);
  var blk = passBlocked(M, seat, info);
  if (blk !== null) p = p * M.hold;
  return clamp01(p);
}

/** 所有"还能出牌"的对手里，至少一家能压过这手牌的概率 */
function pAnyBeat(M, info, opts) {
  opts = opts || {};
  var p_no = 1, detail = [];
  for (var i = 0; i < M.others.length; i++) {
    var s = M.others[i];
    if (s === M.seat) continue;
    if (opts.excludePartner && s === ((M.seat + 2) % 4)) continue;
    var p = pBeat(M, s, info);
    detail.push({ seat: s, p: p, dead: M.passed.indexOf(s) >= 0 });
    p_no *= (1 - p);
  }
  return { prob: clamp01(1 - p_no), detail: detail };
}

/** 队友能压过这手牌的概率（送牌用） */
function pPartnerBeat(M, info) {
  var partner = (M.seat + 2) % 4;
  if (M.finished.indexOf(partner) >= 0) return { prob: 0, size: 0, out: true };
  return { prob: pBeat(M, partner, info), size: (M.hands[partner] || []).length, out: false };
}

// =====================================================================
// 三、读牌 / 记牌的文字证据（给"出牌理由"用）
// =====================================================================

function rankName(r) { return C.RANK_CN[r] || String(r); }

/** 记牌报告：每种点数已出 / 外面还剩 */
function report(M) {
  var out = [];
  for (var r = 16; r >= 2; r--) {
    var t = M.total[r] || 0;
    var pl = M.playedCnt[r] || 0;
    var mi = M.myCnt[r] || 0;
    var o = (M.outsideAll[r] || 0);
    out.push({ r: r, name: rankName(r), total: t, played: pl, mine: mi, outside: o });
  }
  return out;
}

/** 断张：某点数在外面已经一张不剩（别人做不出任何该点数的牌型） */
function deadRanks(M) {
  var d = [];
  for (var r = 16; r >= 2; r--) if ((M.outsideAll[r] || 0) === 0) d.push(r);
  return d;
}

/**
 * 各家"牌型画像"：每一家对每种牌型，分别统计
 *   played   他自己出过几次这种牌型（不管首出还是压牌）
 *   declined 他面对这种牌型过掉了几次
 *
 * 这是用户点名要的"通过各家已出牌、过牌、压牌、顺牌情况，分析各家还剩什么牌型"：
 * 一家如果**面对某个牌型反复过牌、自己整场又一张都没出过**，那这一路他基本是空的，
 * 你出这个牌型他就接不住 —— 这是可以直接指导出牌的读数，不掺概率。
 */
function typeProfile(M) {
  var prof = {};
  for (var s = 0; s < 4; s++) prof[s] = {};
  function bump(seat, t, field) {
    if (!t) return;
    if (!prof[seat][t]) prof[seat][t] = { played: 0, declined: 0 };
    prof[seat][t][field]++;
  }
  for (var i = 0; i < (M.log || []).length; i++) {
    var e = M.log[i];
    if (e.pass || !e.info) continue;
    bump(e.seat, e.info.type, 'played');
  }
  for (var q = 0; q < 4; q++) {
    var d = (M.declined && M.declined[q]) || [];
    for (var j = 0; j < d.length; j++) {
      if (d[j].soft) continue;                 // 给队友让牌不算
      bump(q, d[j].type, 'declined');
    }
  }
  return prof;
}

/**
 * 空门：某家面对该牌型过掉 >= minPass 次，且整场一次都没出过这种牌型。
 * 返回 [{ seat, type, declined }]，按过牌次数从多到少。
 */
function airTypes(M, minPass) {
  var need = minPass || 2;
  var prof = typeProfile(M);
  var out = [];
  for (var s = 0; s < 4; s++) {
    var types = Object.keys(prof[s]);
    for (var i = 0; i < types.length; i++) {
      var t = types[i], v = prof[s][t];
      if (v.declined >= need && v.played === 0) {
        out.push({ seat: s, type: t, declined: v.declined });
      }
    }
  }
  out.sort(function (a, b) { return b.declined - a.declined; });
  return out;
}

/** 关键牌记忆（王 / 级牌 / A / K），行家先记这些 */
function keyReport(M) {
  var keys = [16, 15, M.level, 14, 13];
  var seen = {}, out = [];
  for (var i = 0; i < keys.length; i++) {
    var r = keys[i];
    if (seen[r]) continue;
    seen[r] = 1;
    out.push({
      r: r, name: rankName(r), total: M.total[r] || 0,
      played: M.playedCnt[r] || 0, mine: M.myCnt[r] || 0,
      outside: M.outsideAll[r] || 0
    });
  }
  return out;
}

/** 残局牌型拆解：按剩余张数列出对方可能的牌型结构 */
var STRUCTURE = {
  1: [['1单', '孤张，任何一手都能越过去']],
  2: [['1对', '出对子能顶住'], ['2单', '出单张从大往小压']],
  3: [['3张', '三不带，别送小三带'], ['2+1', '一单一对，出单张拆他'], ['3单', '三张全散，很弱']],
  4: [['4头炸', '要防炸！'], ['3+1', '三张带单，避开三不带'], ['2+2', '两对，出对子要小心'], ['2+1+1', '一对接两单，出对子最危险'], ['4单', '四张全散，最弱']],
  5: [['5头炸', '五张炸，比四张炸大'], ['1+4', '一张带一炸，冲刺射程'], ['3+2', '三带二，一手走完'], ['2+2+1', '两对加一单']],
  6: [['6头炸', '六张炸，很大'], ['2+4', '一对带一炸，冲刺'], ['1+5', '一单带一炸'], ['3+3', '两个三张'], ['1+2+3', '散牌，较安全']],
  7: [['2+5', '一对加一炸，冲刺射程'], ['3+4', '三张加一炸'], ['1+2+4', '一单一对一炸'], ['1+1+5', '两单加一炸']],
  8: [['125型', '1单+1对+5张炸/同花顺，最隐蔽，别急着炸'], ['44型', '双炸，火力最强'], ['224型', '两对加一炸，骗炸偷跑'], ['134型', '一单+三张+一炸'], ['35型', '三带配炸弹'], ['116型', '两单+六张炸'], ['26型', '一对+六张炸']],
  9: [['按5张牌的打法处理', '出对子/三不带/大单张都能卡'], ['2+7', '一对加冲刺牌型']],
  10: [['大概率整齐牌型', '报张数警戒线，前期出过单/对则更整齐'], ['3+2+5', '三带二加一炸'], ['杂顺+炸弹', '一次多走牌']]
};

function structGuess(n) {
  if (n <= 0) return { n: 0, danger: 0, list: [], advice: '已经走完' };
  var key = Math.min(10, n);
  var list = STRUCTURE[key] || [['牌型很多变', '需要通过出牌试探']];
  var danger = 0;
  if (n === 1) danger = 95;
  else if (n === 2) danger = 80;
  else if (n === 3) danger = 70;
  else if (n === 4) danger = 62;
  else if (n === 5) danger = 88;
  else if (n === 6) danger = 82;
  else if (n === 7) danger = 76;
  else if (n === 8) danger = 58;
  else if (n === 9) danger = 50;
  else danger = 42;
  var tail = n > 10 ? '（还可自由组合，威胁中等）' : '';
  return {
    n: n, danger: danger,
    list: list.map(function (x) { return { code: x[0], desc: x[1] }; }),
    advice: (n <= 14 ? '报张数警戒区' : '牌还多') + tail
  };
}


// =====================================================================
// 四、决策用的关键指标：拆开"同一路牌压"和"只能靠炸弹压"
// =====================================================================

/**
 * 把"被压概率"拆成两个可决策的数字
 *   same : 有对手能用【同类型牌】压过（比如你用对子压倒他，他再出更大的对子）
 *   bomb : 没人能用同型牌压，但有人能炸 —— 说明这手能逼出炸弹
 *   total: 总被压概率
 */
function beatBreakdown(M, info) {
  var pS = 1, pB = 1;
  var live = [];
  for (var i = 0; i < M.others.length; i++) {
    var s = M.others[i];
    var n = (M.hands[s] || []).length;
    if (n <= 0) continue;
    if (M.passed.indexOf(s) >= 0) continue;         // 本墩已过牌 → 铁定不出
    var ps = R.isBombMove(info) ? pBiggerBomb(M, n, info) : rawSameOnly(M, n, info);
    var pb = R.isBombMove(info) ? 0 : pAnyBomb(M, n);
    if (passBlocked(M, s, info) !== null) ps *= M.hold;
    ps = clamp01(ps); pb = clamp01(pb);
    if (ps > 0.001 || pb > 0.001) live.push({ seat: s, same: ps, bomb: pb });
    pS *= (1 - ps); pB *= (1 - pb);
  }
  return {
    same: clamp01(1 - pS),
    bomb: clamp01(pS * (1 - pB)),
    total: clamp01(1 - pS * pB),
    live: live
  };
}

/** 只看"同类型牌"能不能压过（不算炸弹） */
function rawSameOnly(M, n, info) {
  var t = info.type;
  if (t === 'single' || t === 'pair' || t === 'triple') return pSameRank(M, n, info.value, info.len);
  if (t === 'straight') return pRuns(M, n, info, 1);
  if (t === 'flush_straight') return pRuns(M, n, info, 1) * 0.35;
  if (t === 'tube') return pRuns(M, n, info, 2);
  if (t === 'plate') return pRuns(M, n, info, 3);
  if (t === 'fullhouse') return pFullhouse(M, n, info.value);
  return 0.03;
}

/**
 * 外面"最小的能压住这手"的牌是什么 —— 用来判断对手要付出多大代价
 * 返回 { name, count, level } 或 null
 */
function cheapest(M, info) {
  if (R.isBombMove(info)) {
    var myCls = R.moveClass(info);
    var best = null;
    for (var r = 2; r <= 14; r++) {
      var c = M.cnt[r] || 0;
      if (c < 4) continue;
      for (var L = 4; L <= Math.min(8, c); L++) {
        var cls = R.moveClass({ type: 'bomb', len: L, value: M.sv[r] });
        if (cls > myCls && (best === null || cls < best.cls)) best = { cls: cls, name: L + '张' + rankName(r) + '炸弹', count: c, level: M.sv[r] };
      }
    }
    if (best) return best;
    return null;
  }
  var t = info.type, need = info.len, kind = 'single';
  if (t === 'pair') kind = 'pair';
  else if (t === 'triple') kind = 'triple';
  if (t === 'single' || t === 'pair' || t === 'triple') {
    var nm = null;
    for (var r2 = 2; r2 <= 16; r2++) {
      if (M.sv[r2] <= info.value) continue;
      if ((M.cnt[r2] || 0) >= need) {
        if (nm === null || M.sv[r2] < nm.level) nm = { name: C.TYPE_CN[t] + rankName(r2), count: M.cnt[r2], level: M.sv[r2] };
      }
    }
    if (nm) return nm;
    // 逢人配兜底：只有它能变出"比 info.value 更大"的自然点数时才算
    var canWild = false;
    for (var rw = 2; rw <= 14; rw++) if (M.sv[rw] > info.value) { canWild = true; break; }
    if (M.w >= Math.max(1, need) && canWild) return { name: C.TYPE_CN[t] + '（逢人配凑）', count: M.w, level: 13 };
  }
  // 顺子/连对/钢板：找最小的高一档窗口
  if (t === 'straight' || t === 'tube' || t === 'plate') {
    var per = (t === 'straight') ? 1 : (t === 'tube' ? 2 : 3);
    var need2 = Math.round(info.len / per);
    for (var lo = info.value - need2 + 2; lo + need2 - 1 <= 14; lo++) {
      var allc = true, hi = lo + need2 - 1;
      for (var rr = lo; rr <= hi; rr++) if ((M.cnt[rr] || 0) < per) { allc = false; break; }
      if (allc) {
        var mn = 99;
        for (var r3 = lo; r3 <= hi; r3++) if ((M.cnt[r3] || 0) < mn) mn = M.cnt[r3] || 0;
        return { name: C.TYPE_CN[t] + rankName(lo) + '-' + rankName(hi), count: mn, level: hi };
      }
    }
  }
  return null;
}

/** 某手牌能不能"吃住"当前场面（≥1 家能出牌的人里没人压得过） */
function holdsTrick(M, info) {
  return beatBreakdown(M, info).total < 0.5;
}


/**
 * 牌力账：外面还剩多少张"大牌"（A / 级牌 / 王）—— 行家记牌的核心指标
 */
function bigOutside(M) {
  var cnt = { joker: 0, level: 0, ace: 0, total: 0 };
  for (var r = 2; r <= 16; r++) {
    var o = M.outsideAll[r] || 0;
    if (M.sv[r] >= 15) { cnt.joker += o; cnt.total += o; }
    else if (M.sv[r] >= 13) { cnt.level += o; cnt.total += o; }
    else if (M.sv[r] >= 12) { cnt.ace += o; cnt.total += o; }
  }
  return cnt;
}

/**
 * 压制代价等级：对方要花多大代价才能压过这手（0=压不住 1=小牌 2=中等 3=大牌 4=炸弹）
 * 开局/中局这张牌比"被压概率"有用得多：那时任何一手都能被压，关键看代价。
 */
function beatCost(M, info) {
  var ch = cheapest(M, info);
  if (!ch) return { tier: 0, text: '外面已经没有能压住这手的牌（断张）', cheap: ch };
  if (R.isBombMove(info) || /炸弹|炸/.test(ch.name)) {
    return { tier: 4, text: '只能靠更大的炸弹压（' + ch.name + '）', cheap: ch };
  }
  var v = ch.level;
  if (v <= 5) return { tier: 1, text: '对方用中低牌（' + ch.name + '）就能压（外面还剩 ' + ch.count + ' 张）', cheap: ch };
  if (v <= 10) return { tier: 2, text: '对方要动用中大牌（' + ch.name + '）才压得住（外面还剩 ' + ch.count + ' 张）', cheap: ch };
  return { tier: 3, text: '对方必须动用级牌/王一级的大牌（' + ch.name + '）才压得住（外面还剩 ' + ch.count + ' 张）', cheap: ch };
}

/** 外面还有几张"比这手大"的同类牌（组），用于判断这手值不值 */
function beaterGroups(M, info) {
  if (R.isBombMove(info)) return null;
  var need = info.len, ranks = 0, groups = 0;
  for (var r = 2; r <= 16; r++) {
    if (M.sv[r] <= info.value) continue;
    var c = M.cnt[r] || 0;
    if (c >= need) { ranks++; groups += Math.floor(c / need); }
  }
  return { ranks: ranks, groups: groups };
}

module.exports = {
  build: build,
  pBeat: pBeat,
  pAnyBeat: pAnyBeat,
  pPartnerBeat: pPartnerBeat,
  rawBeat: rawBeat,
  passBlocked: passBlocked,
  pSameRank: pSameRank,
  pBiggerBomb: pBiggerBomb,
  pAnyBomb: pAnyBomb,
  pRuns: pRuns,
  pFullhouse: pFullhouse,
  probUnderCaps: probUnderCaps,
  report: report,
  keyReport: keyReport,
  deadRanks: deadRanks,
  typeProfile: typeProfile,
  airTypes: airTypes,
  structGuess: structGuess,
  beatBreakdown: beatBreakdown,
  cheapest: cheapest,
  holdsTrick: holdsTrick,
  bigOutside: bigOutside,
  beatCost: beatCost,
  beaterGroups: beaterGroups,
  rankName: rankName,
  comb: comb,
  lnC: lnC
};
