/**
 * rules.js — 掼蛋牌型识别与大小比较（纯逻辑）
 */
'use strict';

var C = require('./cards');

var BOMB_TYPES = { bomb: 1, flush_straight: 1, joker_bomb: 1 };

function isBombMove(m) { return !!(m && BOMB_TYPES[m.type]); }

/**
 * 对一组"已确定身份"的牌做牌型识别（不含逢人配，逢人配已由 analyze 替换好）
 * 返回 { type, len, value, label, ranks[] } 或 null
 */
function idRaw(cards, level) {
  var n = cards.length;
  if (n === 0) return null;

  // 统计点数
  var cnt = {};
  var ranks = [];
  for (var i = 0; i < n; i++) {
    var r = cards[i].r;
    if (cnt[r] === undefined) { cnt[r] = 0; ranks.push(r); }
    cnt[r]++;
  }
  var distinct = ranks.length;
  var maxCount = 0;
  for (var k in cnt) if (cnt[k] > maxCount) maxCount = cnt[k];

  // ---------- 天王炸：2 小王 + 2 大王 ----------
  if (n === 4 && cnt[15] === 2 && cnt[16] === 2) {
    return { type: 'joker_bomb', len: 4, value: 99, ranks: ranks.slice() };
  }

  // ---------- 同点数牌型 ----------
  if (distinct === 1) {
    var only = cards[0];
    if (n === 1) return { type: 'single', len: 1, value: C.singleValue(only, level), ranks: ranks.slice() };
    if (n === 2) return { type: 'pair', len: 2, value: C.singleValue(only, level), ranks: ranks.slice() };
    if (n === 3) return { type: 'triple', len: 3, value: C.singleValue(only, level), ranks: ranks.slice() };
    if (n >= 4 && only.r <= 14) return { type: 'bomb', len: n, value: C.singleValue(only, level), ranks: ranks.slice() };
    return null; // 王不可能 4 张同点
  }

  // ---------- 五张牌 ----------
  if (n === 5) {
    // 同花顺：同花色 + 连续（2 不参与顺子）
    if (isConsecutive(ranks, 5)) {
      var sameSuit = true;
      for (var s = 1; s < n; s++) if (cards[s].s !== cards[0].s) { sameSuit = false; break; }
      if (sameSuit && cards[0].s !== 4) {
        return { type: 'flush_straight', len: 5, value: maxR(ranks), ranks: ranks.slice() };
      }
      return { type: 'straight', len: 5, value: maxR(ranks), ranks: ranks.slice() };
    }
    // 三带二
    var tri = 0, pr = 0;
    for (var rk in cnt) { if (cnt[rk] === 3) tri = +rk; else if (cnt[rk] === 2) pr = +rk; }
    if (tri && pr) {
      return {
        type: 'fullhouse', len: 5,
        value: C.singleValue({ r: tri, s: 0 }, level),
        ranks: ranks.slice(), trio: tri, pair: pr
      };
    }
    return null;
  }

  // ---------- 六张牌 ----------
  if (n === 6) {
    // 钢板：两个连续的三张
    if (distinct === 2 && maxCount === 3) {
      if (isConsecutive(ranks, 2)) {
        return { type: 'plate', len: 6, value: maxR(ranks), ranks: ranks.slice() };
      }
      return null;
    }
    // 三连对：三个连续的对子
    if (distinct === 3 && maxCount === 2) {
      if (isConsecutive(ranks, 3)) {
        return { type: 'tube', len: 6, value: maxR(ranks), ranks: ranks.slice() };
      }
      return null;
    }
    return null;
  }

  return null;
}

function maxR(ranks) { var m = 0; for (var i = 0; i < ranks.length; i++) if (ranks[i] > m) m = ranks[i]; return m; }

/** ranks 是否能组成 k 张连续顺子（3..A，2 与王不参与） */
function isConsecutive(ranks, k) {
  if (ranks.length !== k) return false;
  for (var i = 0; i < ranks.length; i++) if (ranks[i] < 3 || ranks[i] > 14) return false;
  var a = ranks.slice().sort(function (x, y) { return x - y; });
  for (var j = 1; j < a.length; j++) if (a[j] !== a[j - 1] + 1) return false;
  return true;
}

/**
 * 识别一组牌的所有可能解释（处理逢人配万能牌）。
 * 返回数组，按"对出牌者最有利"倒序（炸弹优先、牌型点数更大优先）。
 */
function analyze(cards, level) {
  var wilds = [], norm = [];
  for (var i = 0; i < cards.length; i++) {
    if (C.isWild(cards[i], level)) wilds.push(cards[i]); else norm.push(cards[i]);
  }
  var out = [], seen = {};

  function push(m) {
    if (!m) return;
    var sig = m.type + '|' + m.len + '|' + m.value;
    if (seen[sig]) return;
    seen[sig] = 1;
    out.push(m);
  }

  if (wilds.length === 0) { push(idRaw(cards, level)); return out; }

  // 万能牌可用花色集合：优先已出现的花色，再补全 4 色
  var suitPool = [];
  for (var s2 = 0; s2 < 4; s2++) suitPool.push(s2);

  var assignments = [];
  (function gen(idx, cur) {
    if (idx === wilds.length) { assignments.push(cur.slice()); return; }
    for (var r = 2; r <= 14; r++) {
      for (var si = 0; si < suitPool.length; si++) {
        cur.push({ s: suitPool[si], r: r, id: wilds[idx].id });
        gen(idx + 1, cur);
        cur.pop();
      }
    }
  })(0, []);

  for (var a = 0; a < assignments.length; a++) {
    var virt = norm.concat(assignments[a]);
    if (virt.length !== cards.length) continue;
    push(idRaw(virt, level));
  }

  out.sort(function (x, y) { return moveClass(y) - moveClass(x); });
  return out;
}

/** 取"最强解释"：出牌时默认按最强解释打出去 */
/**
 * 选牌不成型时的诊断。
 *
 * 背景：用户"自选牌 → 点出牌"出不了，屏幕上只有一句「这不是合法牌型」，
 * 完全不知道差在哪（他以为合法）。这里回答三件事：
 *   你现在选的是什么结构 → 为什么不成型 → 最近的那种合法组合差什么。
 */
function diagnose(cards, level) {
  if (!cards || !cards.length) return '还没选牌';
  var n = cards.length;
  var byRank = {};
  cards.forEach(function (c) { (byRank[c.r] = byRank[c.r] || []).push(c); });
  var cnts = Object.keys(byRank).map(Number).sort(function (a, b) { return a - b; })
    .map(function (r) { return { r: r, n: byRank[r].length }; });
  var singles = 0, pairs = 0, trios = 0, quads = 0;
  cnts.forEach(function (x) {
    if (x.n >= 4) quads++; else if (x.n === 3) trios++; else if (x.n === 2) pairs++; else singles++;
  });
  var parts = [];
  if (quads) parts.push(quads + ' 个四张');
  if (trios) parts.push(trios + ' 个三张');
  if (pairs) parts.push(pairs + ' 个对子');
  if (singles) parts.push(singles + ' 张单牌');
  var shape = parts.join(' + ') || '空';

  var tips = [];
  var runLen = 1, runMax = 1;
  for (var i = 1; i < cnts.length; i++) {
    if (cnts[i].n === 1 && cnts[i - 1].n === 1 && cnts[i].r === cnts[i - 1].r + 1) runLen++;
    else runLen = 1;
    if (runLen > runMax) runMax = runLen;
  }
  var plainSingles = cnts.filter(function (x) { return x.n === 1; }).length;
  if (n === 5 && trios === 1 && pairs === 1) tips.push('（这其实是三带二，检查一下是不是含级牌/配牌的用法）');
  if (n < 5 && plainSingles >= n && runMax === n && n >= 3) tips.push('顺子要 5 张点数相连（如 5-6-7-8-9）');
  if (n === 5 && plainSingles === 5 && runMax < 5) tips.push('顺子要 5 张点数相连，你选的点数不连续');
  // 玩家最容易踩、也最想不通的一脚：2-3-4-5-6 看起来是完美顺子，但**顺子不能含 2**
  // （A-2-3-4-5 也不行）。这种情况必须专门点名，否则用户永远不知道为什么出不了。
  var hasTwo = false;
  for (var t2 = 0; t2 < cnts.length; t2++) if (cnts[t2].r === 2) hasTwo = true;
  if (hasTwo && (n === 5 || n === 4) && plainSingles >= n - 1) {
    // 含 2 的"顺子"一律点明：2-3-4-5-6、A-2-3-4-5 都不合法（2 不能进顺子）。
    tips.unshift('顺子不能包含 2（2 只能单出或作对子）—— 顺子从 3 起连，比如 3-4-5-6-7');
  } else if (n === 5 && plainSingles === 5 && runMax === 5) {
    tips.unshift('5 张点数相连，还差一个条件：同花顺要同一花色；普通顺子不能含 2');
  }
  if (n === 5 && trios === 1 && pairs === 0) tips.push('三带二 = 三张 + 一对，你那两张要同点数');
  if (n === 6 && pairs === 2) tips.push('连对要 3 对相邻（6 张），现在只有 2 对；钢板要两个相邻的三张');
  if (n === 6 && pairs >= 3) tips.push('连对要 3 对点数相邻（如 556677）；钢板是两个相邻点数的三张');
  if (n < 6 && pairs >= 2) tips.push('连对至少要 3 对相邻（共 6 张）');
  if (pairs + trios + quads > 1 && n !== 5 && n !== 6) tips.push('多组牌要连成顺/连对/钢板才算一手，否则只能一张或一组地出');
  if (!tips.length) {
    tips.push('合法牌型：单张 / 对子 / 三张 / 三带二 / 顺子(5 张相连) / 连对(≥3 对相邻) / ' +
      '钢板(两个相邻三张) / 炸弹(≥4 同点) / 同花顺 / 天王炸(四张王)');
  }
  return n + ' 张（' + shape + '）不成型 —— ' + tips[0];
}

function bestAnalyze(cards, level) {
  var list = analyze(cards, level);
  return list.length ? list[0] : null;
}

/** 炸弹等级：数字越大越强。4炸4000 / 5炸5000 / 同花顺5500 / 6炸6000 / 7炸7000 / 8炸8000 / 天王炸10000 */
function moveClass(m) {
  if (!m) return -1;
  if (m.type === 'joker_bomb') return 10000 + m.value;
  if (m.type === 'flush_straight') return 5500 + m.value;
  if (m.type === 'bomb') return m.len * 1000 + m.value;
  return 0;
}

/**
 * a 能否压过 b（b 为 null 表示本轮首出，任何合法牌型都能出）
 */
function canBeat(a, b, level) {
  if (!a) return false;
  if (!b) return true;
  var ab = isBombMove(a), bb = isBombMove(b);
  if (ab && !bb) return true;
  if (!ab && bb) return false;
  if (ab && bb) return moveClass(a) > moveClass(b);
  return a.type === b.type && a.len === b.len && a.value > b.value;
}

/** 规则说明文字（用于教学提示） */
function explainType(m) {
  if (!m) return '非法牌型';
  var n = C.TYPE_CN[m.type] || m.type;
  switch (m.type) {
    case 'single': return '单张';
    case 'pair': return '对子';
    case 'triple': return '三张';
    case 'fullhouse': return '三带二（三张 ' + C.RANK_CN[m.trio] + ' + 对 ' + C.RANK_CN[m.pair] + '）';
    case 'straight': return '顺子（最大 ' + C.RANK_CN[m.value] + '）';
    case 'tube': return '三连对（最大 ' + C.RANK_CN[m.value] + '）';
    case 'plate': return '钢板（最大 ' + C.RANK_CN[m.value] + '）';
    case 'flush_straight': return '同花顺（最大 ' + C.RANK_CN[m.value] + '）';
    case 'bomb': return m.len + ' 张炸弹';
    case 'joker_bomb': return '天王炸（四大天王）';
  }
  return n;
}

module.exports = {
  idRaw: idRaw, analyze: analyze, bestAnalyze: bestAnalyze, diagnose: diagnose,
  canBeat: canBeat, isBombMove: isBombMove, moveClass: moveClass,
  explainType: explainType, isConsecutive: isConsecutive, TYPE_CN: C.TYPE_CN
};
