/*
 * 掼蛋实战学堂 · 浏览器版引擎包（自动生成，请勿手工修改）
 * 由 web-demo/build.js 从 miniprogram/ 下的模块打包而来，与小程序共用同一份逻辑。
 * 重新生成： node web-demo/build.js
 */
(function (global) {
  'use strict';
  var __defs = {};   // id → factory(module, exports, require)
  var __cache = {};  // id → module

  __defs["web-demo/entry.js"] = function (module, exports, require) {
    /**
     * web-demo/entry.js — 浏览器版的模块入口
     *
     * 只做一件事：把小程序那套纯逻辑模块汇总导出，供 build.js 打包。
     * 页面逻辑里不要直接 require 具体文件，统一从这里取，方便日后增删模块。
     */
    'use strict';

    module.exports = {
      cards: require('../miniprogram/core/cards.js'),
      rules: require('../miniprogram/core/rules.js'),
      ai: require('../miniprogram/core/ai.js'),
      engine: require('../miniprogram/core/engine.js'),
      levels: require('../miniprogram/core/levels.js'),
      courses: require('../miniprogram/core/courses.js'),
      store: require('../miniprogram/utils/store.js'),
      cloud: require('../miniprogram/utils/cloud.js')
    };

  };

  __defs["miniprogram/core/cards.js"] = function (module, exports, require) {
    /**
     * cards.js — 掼蛋牌的基础模型（纯逻辑，不依赖 wx，可在 node / 浏览器 / 小程序中复用）
     *
     * 牌编码：{ s: 花色, r: 点数, id: 唯一编号 }
     *   花色 s : 0=黑桃 ♠  1=红桃 ♥  2=梅花 ♣  3=方块 ♦  4=王(无花色)
     *   点数 r : 2..10 = 2..10, 11=J, 12=Q, 13=K, 14=A, 15=小王, 16=大王
     *
     * 掼蛋特色速记：
     *   1) 两副牌共 108 张，4 人两两一队（对家为队友）。
     *   2) 单张大小：大王 > 小王 > 级牌 > A > K > Q > J > 10 > 9 > 8 > 7 > 6 > 5 > 4 > 3 > 2
     *      —— 掼蛋里 2 是最小的牌，只有当前"级牌"才是大牌。
     *   3) 红桃级牌 = 逢人配（万能牌），可当除大小王之外的任意一张牌使用。
     *   4) 顺子 / 连对 / 钢板里，级牌按它本来的点数算（打 5 时，5 在顺子里就是 5）。
     */
    'use strict';

    var SUITS = [0, 1, 2, 3];
    var SUIT_CHAR = { 0: '♠', 1: '♥', 2: '♣', 3: '♦', 4: '王' };
    var SUIT_CN = { 0: '黑桃', 1: '红桃', 2: '梅花', 3: '方块', 4: '王' };
    var SUIT_COLOR = { 0: 'black', 1: 'red', 2: 'black', 3: 'red', 4: 'gold' };

    var RANK_CN = {
      2: '2', 3: '3', 4: '4', 5: '5', 6: '6', 7: '7', 8: '8', 9: '9', 10: '10',
      11: 'J', 12: 'Q', 13: 'K', 14: 'A', 15: '小王', 16: '大王'
    };

    /** 生成一副牌（两副合并 = 108 张） */
    function makeDeck() {
      var deck = [];
      var id = 0;
      for (var d = 0; d < 2; d++) {
        for (var si = 0; si < SUITS.length; si++) {
          for (var r = 2; r <= 14; r++) {
            deck.push({ s: SUITS[si], r: r, id: id++ });
          }
        }
        deck.push({ s: 4, r: 15, id: id++ });
        deck.push({ s: 4, r: 16, id: id++ });
      }
      return deck;
    }

    /** Fisher–Yates 洗牌，可注入随机源便于测试 */
    function shuffle(deck, rand) {
      rand = rand || Math.random;
      var a = deck.slice();
      for (var i = a.length - 1; i > 0; i--) {
        var j = Math.floor(rand() * (i + 1));
        var t = a[i]; a[i] = a[j]; a[j] = t;
      }
      return a;
    }

    function isJoker(c) { return c.r >= 15; }

    /** 是否是红桃级牌 = 逢人配（万能牌） */
    function isWild(c, level) { return c.s === 1 && c.r === level && level >= 2 && level <= 14; }

    /**
     * 单张比较权重（用于单张/对子/三张/炸弹的点数比较）
     * 3→1 … K→11, A→12, 级牌→13, 小王→14, 大王→15, 2→0（最小）
     */
    function singleValue(c, level) {
      if (c.r === 16) return 15;
      if (c.r === 15) return 14;
      if (c.r === level) return 13;
      if (c.r === 14) return 12;
      if (c.r === 2) return 0;
      return c.r - 2;
    }

    /** 自然点数（顺子/连对/钢板用），王返回 0 表示不能参与顺子 */
    function natural(c) { return c.r >= 15 ? 0 : c.r; }

    /** 手牌排序：大牌在左（王 > 级牌 > A…3 > 2），便于人眼识别 */
    function sortHand(cards, level) {
      return cards.slice().sort(function (a, b) {
        var va = singleValue(a, level), vb = singleValue(b, level);
        if (va !== vb) return vb - va;
        return a.s - b.s;
      });
    }

    /** 按点数分组 { rank: [cards] } */
    function groupByRank(cards) {
      var m = {};
      for (var i = 0; i < cards.length; i++) {
        var r = cards[i].r;
        if (!m[r]) m[r] = [];
        m[r].push(cards[i]);
      }
      return m;
    }

    function cardText(c, level) {
      if (c.r >= 15) return RANK_CN[c.r];
      var t = SUIT_CHAR[c.s] + RANK_CN[c.r];
      if (c.r === level) t += '★';           // 级牌标记
      if (isWild(c, level)) t += '配';       // 逢人配标记
      return t;
    }

    function cardsText(cards, level) {
      return sortHand(cards, level).map(function (c) { return cardText(c, level); }).join(' ');
    }

    /** 牌型中文名 */
    var TYPE_CN = {
      single: '单张',
      pair: '对子',
      triple: '三张',
      fullhouse: '三带二',
      straight: '顺子',
      tube: '三连对',
      plate: '钢板',
      flush_straight: '同花顺',
      bomb: '炸弹',
      joker_bomb: '天王炸'
    };

    function hasCards(hand, cards) {
      var pool = {};
      for (var i = 0; i < hand.length; i++) pool[hand[i].id] = (pool[hand[i].id] || 0) + 1;
      for (var j = 0; j < cards.length; j++) {
        if (!pool[cards[j].id]) return false;
        pool[cards[j].id]--;
      }
      return true;
    }

    function removeCards(hand, cards) {
      var ids = {};
      for (var i = 0; i < cards.length; i++) ids[cards[i].id] = 1;
      return hand.filter(function (c) { return !ids[c.id]; });
    }

    module.exports = {
      SUITS: SUITS, SUIT_CHAR: SUIT_CHAR, SUIT_CN: SUIT_CN, SUIT_COLOR: SUIT_COLOR,
      RANK_CN: RANK_CN, TYPE_CN: TYPE_CN,
      makeDeck: makeDeck, shuffle: shuffle, isJoker: isJoker, isWild: isWild,
      singleValue: singleValue, natural: natural, sortHand: sortHand,
      groupByRank: groupByRank, cardText: cardText, cardsText: cardsText,
      hasCards: hasCards, removeCards: removeCards
    };

  };

  __defs["miniprogram/core/rules.js"] = function (module, exports, require) {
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

  };

  __defs["miniprogram/core/ai.js"] = function (module, exports, require) {
    'use strict';

    var C = require('./cards');
    var MIND = require('./mind');
    var SOLVER = require('./solver');
    var R = require('./rules');

    // ============================================================
    // 一、手牌分解：估算"还要出几手才能走完"
    // ============================================================

    /** 从 rank 计数表里抽掉一组牌 */
    /**
     * 把手牌拆成尽量少的"手数"。返回 { groups:[{type,ranks,cards}], turns, bombCount }
     * 策略（贪心，按优先级）：天王炸/炸弹 → 钢板 → 三连对 → 顺子 → 三张 → 对子 → 单张，
     * 并用逢人配（万能牌）去补炸弹 / 顺子 / 对子。
     */
    function decompose(hand, level) {
      var rankMap = {};   // rank -> [cards]
      var wilds = [];
      for (var i = 0; i < hand.length; i++) {
        var c = hand[i];
        if (C.isWild(c, level)) { wilds.push(c); continue; }
        if (!rankMap[c.r]) rankMap[c.r] = [];
        rankMap[c.r].push(c);
      }
      var counts = {};
      for (var r in rankMap) counts[r] = rankMap[r].length;

      var groups = [];
      var wildLeft = wilds.length;
      var wildPool = wilds.slice();

      function pull(r, n) {
        var got = rankMap[r].splice(0, n);
        counts[r] -= n;
        if (counts[r] <= 0) delete counts[r];
        return got;
      }
      function takeWild(n) {
        var got = [];
        for (var k = 0; k < n && wildPool.length; k++) { got.push(wildPool.shift()); wildLeft--; }
        return got;
      }

      // --- 1. 天然炸弹（4 张及以上同点，**不花配牌**）---
      // 旧版在这里就拿配牌把 4 张补成 5 张、把三张补成炸弹：三张本来就是 1 手，
      // 补成炸弹还是 1 手 —— **一手都不省**，却把配牌吃掉了，导致后面合成
      // 顺子/钢板时没得用。配牌的升级留到连续型之后再谈。
      var bombRanks = Object.keys(counts).map(Number).filter(function (r) { return r <= 14; });
      bombRanks.sort(function (a, b) { return counts[b] - counts[a]; });
      for (var bi = 0; bi < bombRanks.length; bi++) {
        var br = bombRanks[bi];
        if (counts[br] === undefined) continue;
        var have = counts[br];
        if (have >= 4) {
          var cs = pull(br, have);
          groups.push({ type: 'bomb', len: cs.length, ranks: [br], cards: cs });
        }
      }

      // --- 2. 连续型牌组：钢板 / 三连对 / 顺子 ---
      // 通用连续组提取：need=每组张数, groups=连续组数
      // 连续组提取 —— **会用万能牌补缺**。
      // 这是"减少手数"的主要来源：4 张散牌 + 1 张配牌 = 一手顺子，直接省 3 手。
      // 旧版只认自然张数（counts < need 就跳过），配牌**永远补不了**连续型，
      // 那笔收益从来没吃到过（实测 85.4% 带配手牌比最优多 1.65 手）。
      // 反复提取，每轮优先选"花配牌最少"的起手点（把配牌省给更需要的地方）。
      function extractSeq(need, k) {
        for (var round = 0; round < 6; round++) {
          var best = null, bestY = 0, bestWild = 99;
          for (var s = 3; s + k - 1 <= 14; s++) {
            var needWild = 0;
            for (var t = 0; t < k; t++) {
              var hv = counts[s + t] || 0;
              if (hv < need) needWild += (need - hv);
            }
            if (needWild > wildPool.length) continue;
            // 收益：这 need*k 张牌若不成组至少要占 (张数-配牌数) 手，成组后只占 1 手
            var y = (need * k - needWild) - 1;
            if (y <= 0) continue;
            if (needWild < bestWild || (needWild === bestWild && y > bestY)) {
              best = s; bestY = y; bestWild = needWild;
            }
          }
          if (best === null) return;
          var cards2 = [];
          for (var t2 = 0; t2 < k; t2++) {
            var r2 = best + t2;
            var nat = Math.min(counts[r2] || 0, need);
            if (nat > 0) cards2 = cards2.concat(pull(r2, nat));
            var deficit = need - nat;
            if (deficit > 0) cards2 = cards2.concat(takeWild(deficit));
          }
          groups.push({
            type: need === 3 && k === 2 ? 'plate' : (need === 2 && k === 3 ? 'tube' : 'straight'),
            len: need * k, ranks: [best, best + k - 1], cards: cards2, wild: bestWild
          });
        }
      }
      extractSeq(3, 2);   // 钢板
      extractSeq(2, 3);   // 三连对
      extractSeq(1, 5);   // 顺子

      // --- 2.5 连续型挑完，剩下的配牌才拿来升级炸弹（3 张+配=4 炸；4 张+配=5 炸）---
      // 放在连续型之后：三张补成炸弹不省手数，但合成顺子/钢板省手数，所以配牌先给后者。
      if (wildPool.length) {
        var upRanks = Object.keys(counts).map(Number).filter(function (r) { return r <= 14; });
        upRanks.sort(function (a, b) { return counts[b] - counts[a]; });
        for (var ui = 0; ui < upRanks.length && wildPool.length; ui++) {
          var ur = upRanks[ui];
          var uh = counts[ur] || 0;
          if (uh === 3) {
            var uw = takeWild(1);
            groups.push({ type: 'bomb', len: 4, ranks: [ur], cards: pull(ur, 3).concat(uw), wild: 1 });
          } else if (uh === 4) {
            var uw2 = takeWild(1);
            groups.push({ type: 'bomb', len: 5, ranks: [ur], cards: pull(ur, 4).concat(uw2), wild: 1 });
          }
        }
      }

      // --- 3. 三张 / 对子 / 单张 ---
      var rest = Object.keys(counts).map(Number);
      var triples = [], pairs = [], singles = [];
      for (var ri = 0; ri < rest.length; ri++) {
        var rr = rest[ri];
        if ((counts[rr] || 0) >= 3) triples.push(rr);
        else if (counts[rr] === 2) pairs.push(rr);
      }
      for (var ti = 0; ti < triples.length; ti++) {
        groups.push({ type: 'triple', len: 3, ranks: [triples[ti]], cards: pull(triples[ti], 3) });
      }
      // 旧版这里有个"万能牌补对子"：单张 + 配牌 = 对子。
      // 单张是 1 手、对子也是 1 手 —— **一手都不省**，纯浪费配牌，已删除。
      var restRanks = Object.keys(counts).map(Number);
      for (var pi = 0; pi < restRanks.length; pi++) {
        var p = restRanks[pi];
        if ((counts[p] || 0) === 2) groups.push({ type: 'pair', len: 2, ranks: [p], cards: pull(p, 2) });
      }
      restRanks = Object.keys(counts).map(Number);
      for (var si2 = 0; si2 < restRanks.length; si2++) {
        var sv = restRanks[si2];
        while ((counts[sv] || 0) > 0) groups.push({ type: 'single', len: 1, ranks: [sv], cards: pull(sv, 1) });
      }
      while (wildPool.length) {
        groups.push({ type: 'single', len: 1, ranks: [level], cards: [wildPool.shift()], wild: 1 });
      }

      // --- 4. 对子挂到三张上（组成三带二，少一手） ---
      var tripleGroups = groups.filter(function (g) { return g.type === 'triple'; });
      var pairGroups = groups.filter(function (g) { return g.type === 'pair'; });
      for (var ai = 0; ai < tripleGroups.length && ai < pairGroups.length; ai++) {
        var tg = tripleGroups[ai], pg = pairGroups[ai];
        tg.type = 'fullhouse';
        tg.len = 5;
        tg.pairCards = pg.cards;
        tg.fhCards = tg.cards.concat(pg.cards);
        pg.absorbed = true;
      }
      groups = groups.filter(function (g) { return !g.absorbed; });

      var bombs = groups.filter(function (g) { return g.type === 'bomb'; }).length;
      return { groups: groups, turns: groups.length, bombCount: bombs, wildHanded: wilds.length - wildLeft };
    }

    // ============================================================
    // 二、候选出牌生成
    // ============================================================

    function rankBuckets(hand, level) {
      var m = {};
      for (var i = 0; i < hand.length; i++) {
        var c = hand[i];
        if (C.isWild(c, level)) continue;       // 万能牌单独处理
        if (!m[c.r]) m[c.r] = [];
        m[c.r].push(c);
      }
      return m;
    }

    /**
     * 生成所有候选出牌。
     * @param hand  手牌
     * @param level 当前级牌
     * @param req   需要压过的牌型（null = 本轮首出）
     */
    function candidates(hand, level, req) {
      var out = [];
      var seen = {};
      function add(cards) {
        if (!cards || !cards.length) return;
        var ids = cards.map(function (c) { return c.id; }).sort().join(',');
        if (seen[ids]) return;
        var info = R.bestAnalyze(cards, level);
        if (!info) return;                                  // 非法牌型直接丢
        if (req && !R.canBeat(info, req.info || req, level)) return;
        seen[ids] = 1;
        out.push({ cards: cards, info: info });
      }

      var b = rankBuckets(hand, level);
      var ranks = Object.keys(b).map(Number).sort(function (x, y) { return x - y; });
      var wilds = hand.filter(function (c) { return C.isWild(c, level); });

      // ---- 同点数组合 ----
      for (var i = 0; i < ranks.length; i++) {
        var r = ranks[i], arr = b[r];
        for (var k = 1; k <= arr.length; k++) add(arr.slice(0, k));
        // 万能牌补齐（4 张：三张/四炸都走这条）
        for (var w = 1; w <= wilds.length; w++) add(arr.slice(0, Math.min(arr.length, 4 - w)).concat(wilds.slice(0, w)));
        // 万能牌补成 5~8 张炸弹：原先只生成 4 张，导致"4 张同点 + 1 张配牌 = 5 炸一把走完"
        // 这种牌型**永远进不了候选**（实测残局漏掉必杀手，审计里 4 例）。
        for (var w2 = 1; w2 <= wilds.length; w2++) {
          for (var L = 5; L <= Math.min(arr.length + w2, 8); L++) {
            var nat = L - w2;
            if (nat < 1 || nat > arr.length) continue;
            add(arr.slice(0, nat).concat(wilds.slice(0, w2)));
          }
        }
      }
      // 万能牌单独出
      for (var ws = 1; ws <= wilds.length; ws++) add(wilds.slice(0, ws));

      // ---- 五张顺子 / 同花顺 ----
      for (var s = 3; s <= 10; s++) {
        var seq = [], ok = true;
        for (var t = 0; t < 5; t++) { if (!b[s + t]) { ok = false; break; } seq.push(b[s + t][0]); }
        if (ok) add(seq);
        // 缺 1 张用万能牌补
        if (!ok && wilds.length) {
          var miss = [], seq2 = [];
          for (var t2 = 0; t2 < 5; t2++) { if (b[s + t2]) seq2.push(b[s + t2][0]); else miss.push(s + t2); }
          if (miss.length === 1 && wilds.length >= 1) add(seq2.concat([wilds[0]]));
        }
        // 同花顺（含万能牌）
        addFlush(s);
      }
      function addFlush(start) {
        for (var su = 0; su < 4; su++) {
          var picked = [], need = [];
          for (var t = 0; t < 5; t++) {
            var rr = start + t, pool = b[rr] || [];
            var hit = null;
            for (var p = 0; p < pool.length; p++) if (pool[p].s === su) { hit = pool[p]; break; }
            if (hit) picked.push(hit); else need.push(rr);
          }
          if (need.length === 0) { if (picked.length === 5) add(picked); }
          else if (need.length <= wilds.length) add(picked.concat(wilds.slice(0, need.length)));
        }
      }

      // ---- 三连对 / 钢板（含万能牌补）----
      for (var st = 3; st + 2 <= 14; st++) {
        var tube = [], tubeNeed = 0;
        for (var t3 = 0; t3 < 3; t3++) {
          var pool3 = b[st + t3] || [];
          if (pool3.length >= 2) tube = tube.concat(pool3.slice(0, 2));
          else { tube = tube.concat(pool3.slice(0, pool3.length)); tubeNeed += 2 - pool3.length; }
        }
        if (tubeNeed <= wilds.length) add(tube.concat(wilds.slice(0, tubeNeed)));
      }
      for (var sp = 3; sp + 1 <= 14; sp++) {
        var plate = [], plateNeed = 0;
        for (var t4 = 0; t4 < 2; t4++) {
          var pool4 = b[sp + t4] || [];
          if (pool4.length >= 3) plate = plate.concat(pool4.slice(0, 3));
          else { plate = plate.concat(pool4.slice(0, pool4.length)); plateNeed += 3 - pool4.length; }
        }
        if (plateNeed <= wilds.length) add(plate.concat(wilds.slice(0, plateNeed)));
      }

      // ---- 三带二 ----
      var pairs = ranks.filter(function (x) { return b[x].length >= 2; });
      var triples = ranks.filter(function (x) { return b[x].length >= 3; });
      for (var ti = 0; ti < triples.length; ti++) {
        for (var pj = 0; pj < pairs.length; pj++) {
          if (pairs[pj] === triples[ti]) continue;
          add(b[triples[ti]].slice(0, 3).concat(b[pairs[pj]].slice(0, 2)));
          break;   // 每个三张只配最小的对子，控制候选数量
        }
      }

      // 兜底 ①：整手牌能一次打完 → 必须进候选。
      // 各牌型的生成器都只认"天然组合"（三带二只找天然三张+天然对子、顺子只认天然五连），
      // 靠逢人配才能凑成的整手牌型（如 4 张级牌 + 1 张杂牌 → 三带二）就会漏掉，
      // 表现为"能一把走完却只出了一部分"（审计实测存在）。
      (function () {
        var whole = R.bestAnalyze(hand, level);
        if (!whole) return;
        if (req && !R.canBeat(whole, req.info || req, level)) return;
        add(hand.slice());
      })();

      // 兜底：逢人配不许单独成单张、也不许只跟一张散牌凑对子。
      // 前面已经有 -4000 / -1500 的分数惩罚，但分数是"竞争"的 —— 对局的难度档
      // 会给对手加 5% 故意犯错，随机失误仍可能把配牌当单张甩出去。
      // 这里直接从候选里剔掉，只保留"它是唯一能打的一手"和"打完就走完"两种例外。
      var noWildWaste = out.filter(function (o) {
        var cs = o.cards || [];
        var hasW = cs.some(function (c) { return C.isWild(c, level); });
        if (!hasW) return true;
        if (cs.length === hand.length) return true;              // 一手走完，随便用
        if (cs.length === 1) return false;                       // 配牌当单张
        if (cs.length === 2 && o.info && o.info.type === 'pair') return false;  // 配牌凑对子
        return true;
      });
      if (noWildWaste.length) out = noWildWaste;

      return out;
    }

    /** 生成"能压过 req 的炸弹"清单 */
    function bombsOf(hand, level, req) {
      return candidates(hand, level, req).filter(function (o) { return R.isBombMove(o.info); });
    }

    // ============================================================
    // 三、方案评分 + 中文理由
    // ============================================================


    // 真人模式：炸弹不拆。A/B 实测强度 -13.8%，但推荐看起来像真人打的。
    // **默认开启** —— 用户明确要求"打得像人"而不是"胜率最高"，
    // 连续四次指出"一手炸弹让我出单张/一对"不合理。竞技模式用 ?mode=comp 切回。
    var HUMAN_MODE = true;
    function setHumanMode(v) { HUMAN_MODE = !!v; }
    var W = {
      winNow: 100000,      // 直接出完
      turns: 120,          // 每多一手
      turnsSaved: 55,      // 每减少一手
      // 拆炸弹 -900 根本不够：用户截图里「出【对子】A」（从 AAAA 炸弹里拆两张）
      // 首出能拿 +848（省手/省牌力），扣完还剩 -52，照样排到第 2 名。
      // 掼蛋里拆炸弹几乎是不该做的事 —— 加到 -3200，只有"一把出完/对手要走完了"
      // 这种硬需求才压得住。
      breakBomb: -3200,
      breakBombHuman: -800,   // 真人模式：炸弹不拆（强度 -13.8%，但看起来像人打的）
      breakTriple: -240,
      breakPair: -110,
      breakSeq: -150,
      breakPlate: -520,   // 拆钢板（555666 这种 6 张结构），比普通顺型更伤
      breakFullhouse: -260,
      powerCost: -7,
      rankPremium: -25,   // 跟着压牌时，比"刚好压住"多用的每一点数都扣分   // 跟着压牌时，比"刚好压住"多用的每一点数都扣分
      keepControl: 55,
      hitPartner: -520,
      // ---- 读牌相关权重：全部 0，**故意不参与打分** ----
      // 初版 readLock 900 / readPartial 340 让镜像对局 -50.6%（t=-13.71）：
      // 引擎已有 `(1 - prob) * 110` 且 prob 已含读牌修正，重复计分会淹没成本项。
      // 读牌结论的价值在"说清依据"，不在改排序 —— 保留字段只为兼容，别再赋值。
      readLock: 0,
      readPartial: 0,
      feedMate: 0,
      feedMateBlock: 0,
      blockOpp: 260,
      wasteBoss: -180,
      longShed: 22,
      threeCardCost: -40,
      keepBomb: -520,      // 中前期乱动炸弹
      passBase: 0
    };

    /** 统计绝对控制牌：大王/小王/炸弹/级牌(对) */
    function controlCards(hand, level) {
      var n = 0;
      for (var i = 0; i < hand.length; i++) if (hand[i].r >= 15) n++;
      var b = rankBuckets(hand, level);
      for (var r in b) if (b[r].length >= 4 && +r <= 14) n += 2;
      for (var r2 in b) if (+r2 === level && b[r2].length >= 2) n += 1;
      return n;
    }

    function teammateOf(seat) { return (seat + 2) % 4; }
    function teamOf(seat) { return seat % 2; }

    /**
     * 估算"对手能压过这手牌的概率"（粗估，用于教学提示）
     */
    function beatProbability(move, unseen, oppSizes, level) {
      if (!move) return 0;
      var need = 0, total = unseen.length;
      if (total === 0) return 0;
      var higher = 0;
      for (var i = 0; i < unseen.length; i++) {
        var c = unseen[i];
        if (R.isBombMove(move)) { if (c.r >= 15) higher++; continue; }
        if (C.singleValue(c, level) > move.value) higher++;
      }
      if (R.isBombMove(move)) {
        // 大炸弹的可能性：估个低概率
        return move.len >= 6 ? 0.03 : (move.type === 'joker_bomb' ? 0 : 0.08);
      }
      need = higher;
      if (move.type === 'pair') need = Math.floor(higher / 2);
      if (move.type === 'triple') need = Math.floor(higher / 3);
      if (move.type === 'straight' || move.type === 'flush_straight' || move.type === 'tube') need = Math.floor(higher / 5);
      var pAny = 1;
      for (var k = 0; k < oppSizes.length; k++) {
        var n = oppSizes[k];
        var p = 1 - Math.pow(1 - Math.min(0.95, need / total), Math.max(1, n));
        if (R.isBombMove(move)) p = Math.min(p, 0.10);
        pAny *= (1 - p);
      }
      return Math.max(0, Math.min(1, 1 - pAny));
    }

    /**
     * 评估单个方案 —— 理由 = 记牌 → 读牌 → 算牌 → 战术 → 结构 的完整推断链
     * @param opt  { cards, info } 或 { pass:true }
     * @param ctx  { hand, level, seat, table, hands, finished, unseen, isFirstOut, M }
     * @returns { score, reasons:[string], tags:[], prob, turnsAfter, delta, breakdown }
     */

    /** ① 记牌：这手牌相关的点数，外面还剩多少（优先报稀缺 / 断张，别堆流水账） */
    function edFacts(M, info) {
      var rare = [], dead = [], ranks = {};
      if (info.ranks) for (var i = 0; i < info.ranks.length; i++) ranks[info.ranks[i]] = 1;
      for (var r in ranks) {
        var rr = +r;
        var t = M.total[rr] || 0, pl = M.playedCnt[rr] || 0, mi = M.myCnt[rr] || 0, o = M.outsideAll[rr] || 0;
        if (o === 0) dead.push(rankText(rr) + '（已出 ' + pl + '/' + t + ' 张，外面一张不剩）');
        else if (o <= 2) rare.push(rankText(rr) + '（外面只剩 ' + o + ' 张）');
      }
      var keys = MIND.keyReport(M);
      for (var k = 0; k < keys.length; k++) {
        var e = keys[k];
        if (ranks[e.r]) continue;
        if (e.outside === 0) dead.push(e.name + '（' + e.total + ' 张全打完了）');
        else if (e.played >= e.total - 1) rare.push(e.name + '（外面只剩 ' + e.outside + ' 张）');
      }
      var bo = MIND.bigOutside(M);
      var out = [];
      out.push('记牌：外面共 ' + M.N + ' 张未见牌，其中大牌（王/级牌/A）还有 ' + bo.total + ' 张 = 王 ' + bo.joker + ' + 级牌 ' + bo.level + ' + A ' + bo.ace);
      if (dead.length) out.push('断张：' + dead.slice(0, 3).join('、') + ' → 这些点数谁都没有了，相关牌型已经做不出来');
      if (rare.length) out.push('记牌：稀缺牌 ' + rare.slice(0, 3).join('、'));
      return out;
    }

    /**
     * ② 读牌：从"谁在什么牌上过掉"反推他缺什么。
     *
     * 用户要求这里说人话、有画面感 —— 不要写"存在阻塞"这种术语，要写成
     * "你出单张时 下家① 没接 → 他单牌这一路多半是空的，压不住你"。
     * 只留最有说服力的两条，其余交给算牌层。
     */
    function edReads(M, info, ctx) {
      var out = [];
      var ty = function (t) { return C.TYPE_CN[t] || t; };

      // ① 本墩已经过牌的：规则上本墩不会再出，这墩等于出局
      var dead = [];
      for (var i = 0; i < M.others.length; i++) {
        if (M.passed.indexOf(M.others[i]) >= 0) dead.push(seatName(M.others[i]));
      }
      if (dead.length) {
        out.push('读牌：' + dead.join('、') + ' 这墩已经过牌 → 不会再压你，可以放心甩');
      }

      // ② 之前连更大的同型牌都没接 → 这一路他是空的（信息量最大的一条）
      if (info) {
        for (var j = 0; j < M.others.length; j++) {
          var s2 = M.others[j];
          if (M.passed.indexOf(s2) >= 0) continue;
          if (MIND.passBlocked(M, s2, info) === null) continue;
          // 一句话说完：不带百分比（用户明令：理由里不许出现概率），也不写"多半/可能"。
          out.push('读牌：' + seatName(s2) + ' 没接更小的' + ty(info.type) +
            '，这条线是空的');
        }
      }

      // ③ 抢到发牌权就首出什么，等于亮底牌
      for (var q = 0; q < M.others.length; q++) {
        var s3 = M.others[q];
        var leads = (M.leads && M.leads[s3]) || [];
        if (!leads.length) continue;
        var last = leads[leads.length - 1];
        if (last.trickNo <= 1) continue;                 // 只讲已经打出来的信息
        // 右栏一行只有 ~33 个字，超了会被省略号切掉。这里压到 24 字以内。
        out.push('读牌：' + seatName(s3) + ' 抢到权就首出' + ty(last.type)
          + '，他最多的就是这一路');
      }

      // ④ 反复过牌却不出货 → 手上偏散偏小
      for (var w = 0; w < M.others.length; w++) {
        var s4 = M.others[w];
        var d4 = (M.declined && M.declined[s4]) || [];
        var hard = 0;
        for (var y = 0; y < d4.length; y++) if (!d4[y].soft) hard++;
        if (hard >= 3 && (M.hands[s4] || []).length >= 8) {
          out.push('读牌：' + seatName(s4) + ' 已经连着过掉 ' + hard + ' 手都没接 → 他手上偏散偏小，正等着你送小的过去');
        }
      }

      return out.slice(0, 2);
    }

    /**
     * 理由精炼：用户要求"字数少、精炼"。
     * 各层（记牌/读牌/算牌/残局/战术/送牌/名次/结构/代价）加在一起会堆到十条，
     * 手机上读不动，所以要砍。
     *
     * 关键：**砍的是通用描述，不是可执行的战术**。
     * 一开始把"算牌/推演"排在前面，结果"送对家走 / 名次 / 竞争对手只剩 1 张"
     * 这些最该看的话被挤掉了（测试直接挂 7 条）。所以战术层优先级最高，
     * 泛泛的概率描述（算牌）和被推演复述的内容（推演）排最后。
     * 排完序后仍还原成原来的叙述顺序：先结论、再依据。
     */
    // 排序原则（2026-10 重整）：**具体的、当场能执行的读数**排前面，
    // **通用性的位置建议**往后放。
    // 起因：断线/空门这类读数在 30% 的局面里都成立，却只显示 0.3% ——
    // 因为 '分工'（pn+4<=myN 就触发，几乎每局都有）排在它们前面，把 2 个名额占满了。
    // 理由只影响显示、不影响出牌，所以调整这里不需要 A/B。
    var R_PRI = ['送对家走', '名次', '断线', '空门', '读牌', '炸弹', '失控',
      '送牌', '废局', '分工', '结论', '残局', '战术', '算牌', '推演', '结构', '代价',
      '局势'];   // 「都可能压」这种低信息量的放最后，预算不够就先剪它
    function pruneReasons(rs, max) {
      if (rs.length <= max) return rs;
      var arr = [];
      for (var i = 0; i < rs.length; i++) arr.push({ t: rs[i], i: i });
      arr.sort(function (a, b) {
        var pa = R_PRI.indexOf(String(a.t).split('：')[0]);
        var pb = R_PRI.indexOf(String(b.t).split('：')[0]);
        if (pa < 0) pa = 50;
        if (pb < 0) pb = 50;
        return pa - pb || a.i - b.i;
      });
      arr = arr.slice(0, max);
      arr.sort(function (a, b) { return a.i - b.i; });
      var out = [];
      for (var k = 0; k < arr.length; k++) out.push(arr[k].t);
      return out;
    }

    /** ③ 算牌：未见牌随机分配 → 被压概率 / 压制代价（开局中局看代价，残局看概率） */
    function edCalc(M, info, bd) {
      var out = [];
      var live = 0, liveBig = 0, liveSmall = 0;
      for (var i = 0; i < M.others.length; i++) {
        var s = M.others[i];
        if (M.passed.indexOf(s) >= 0) continue;
        var n = (M.hands[s] || []).length;
        if (n <= 0) continue;
        live++;
        if (n > 10) liveBig++; else liveSmall++;
      }
      var cost = MIND.beatCost(M, info);

      // 用户：「刚出牌的时候…也不用概率」。开局三家都还有二十来张，谁都能压，
      // 报个"被压概率 100%"没有任何指导意义 —— 这段只讲结构和压制代价。
      var earlyPhase = (M.N > 70);
      if (earlyPhase) {
        // 用户明令摒弃概念表述。这句原来前半段是"比的是结构和代价"（纯概念），
        // 现在只留可核对的两件事：压制要动用什么级别的牌、外面还剩多少张没见。
        out.push('算牌：这手压制代价' + cost.text +

          (cost.tier <= 1 ? ' → 太低，对方乐意压掉你这手' : cost.tier >= 3 ? ' → 够高，能逼出大牌甚至炸弹' : ' → 中等，可以接受'));
      } else if (liveSmall > 0 || liveBig === 0) {
        // 残局：被压概率终于有区分度了
        // 用户明令：不许用概率。改成只报能核对的张数 + 压制的必要条件。
        out.push('算牌：外面还有 ' + M.N + ' 张没见；你出 ' + (info.len || 1) + ' 张【' +
          (C.TYPE_CN[info.type] || info.type) + '】，对手必须同型更大、或者用炸弹才压得住');
        if (bd.bomb >= 0.25) out.push('炸弹：对方要压住这手，多半得动炸弹 → 这手能"逼炸"，把对方火力钓出来');
      } else {
        // 开局 / 中局：三家都还有十几二十张，任何一手都能被压，此时看"压制代价"和"牌力账"
        // 这两条合成一条：分开推会占掉两个理由名额，把"压制代价（含炸弹判断）"
        // 这种真有用的信息挤出预算（实测 pass_decision_test 因此挂过）。
        out.push('算牌：开局中局都会被压 · 压制代价 ' + cost.text +
          (cost.tier <= 1 ? ' → 太低，对方乐意压掉你这手' : cost.tier >= 3 ? ' → 够高，能逼出大牌甚至炸弹' : ' → 中等，可以接受'));
        var bg = MIND.beaterGroups(M, info);
        if (bg && info.len > 1) out.push('算牌：外面还有 ' + bg.ranks + ' 个点数（合计 ' + bg.groups + ' 组）的同类牌型能压过这手，属于' + (bg.ranks >= 6 ? '常见牌路，别指望吃住，只能当探路' : '牌路不多，吃住的希望不小'));
      }

      // 这手用掉了自己多少大牌（牌力账的另一半）
      var spent = 0;
      for (var c = 0; c < info.ranks.length; c++) {
        var sv = M.sv[info.ranks[c]] || 0;
        if (sv >= 15) spent += 3; else if (sv >= 13) spent += 2; else if (sv >= 12) spent += 1;
      }
      if (spent > 0) out.push('算牌：用掉 ' + spent + ' 点牌力账（王3/级2/A1），控制力 ' + M.controlMine + ' → 剩 ' + Math.max(0, M.controlMine - spent));
      return out;
    }

    // =====================================================================
    // 超几何：某个具体对手拿到指定点数 k 张的概率
    // =====================================================================
    var _lgCache = [0, 0];
    function logFact(n) {
      if (_lgCache[n] !== undefined) return _lgCache[n];
      for (var i = _lgCache.length; i <= n; i++) _lgCache[i] = _lgCache[i - 1] + Math.log(i);
      return _lgCache[n];
    }
    function logComb(n, k) {
      if (k < 0 || k > n) return -Infinity;
      return logFact(n) - logFact(k) - logFact(n - k);
    }

    /**
     * 某一家手上"至少有 k 张这个点数"的概率。
     * 模型：外面 M.N 张未见牌在几个还活着的玩家之间随机分配，该家拿 n 张。
     * 这正是用户要的"通过出牌过程算出各方手里还可能有什么牌"。
     */
    function pSeatHoldsRank(M, seat, r, k) {
      var c = M.outsideAll[r] || 0;
      var n = (M.hands[seat] || []).length;
      var N = M.N;
      if (c < k || n <= 0 || N <= 0 || n > N) return 0;
      var denom = logComb(N, n);
      var num = 0;
      for (var j = 0; j < k; j++) {
        var t = logComb(c, j) + logComb(N - c, n - j) - denom;
        if (t > -700) num += Math.exp(t);
      }
      return Math.max(0, Math.min(1, 1 - num));
    }

    /**
     * ⑥ 推算：把记牌 + 读牌落到「具体的人」身上 ——
     * 他手上还剩几张、最可能是什么结构、外面最大的牌最可能落在谁手里、
     * 还有几个点数够凑炸弹。给出建议时据此做针对性选择。
     */
    function edOpponents(M, info, ctx) {
      var out = [];
      var live = [];
      for (var i = 0; i < M.others.length; i++) {
        var s = M.others[i], n = (M.hands[s] || []).length;
        if (n > 0 && M.passed.indexOf(s) < 0) live.push({ s: s, n: n });
      }
      if (!live.length || M.N <= 0) return out;

      var partner = teammateOf(ctx.seat);
      live.sort(function (a, b) { return a.n - b.n; });

      // ① 最危险的一家（牌最少 = 最快走完）最可能是什么结构
      var d = live[0];
      if (d.n <= 16) {
        var g = MIND.structGuess(d.n);
        var shapes = g.list.slice(0, 2).map(function (x) { return x.code; }).join(' 或 ');
        out.push('推算：' + seatName(d.s) + (d.s === partner ? '（队友）' : '') + ' 剩 ' + d.n +
          ' 张，是场上最快走完的一家，最可能是 ' + shapes + ' 型（威胁 ' + g.danger +
          '/100）→ 这手要按「拦他这个结构」来选');
      }

      // ② 外面最大的两个点数最可能落在谁手上（王不在这里报，王的去向由记牌层和炸弹余量负责）
      var tops = [];
      for (var r in M.outsideAll) {
        var rr = +r;
        if (rr >= 15) continue;                       // 跳过大小王
        if ((M.outsideAll[rr] || 0) > 0) tops.push({ r: rr, o: M.outsideAll[rr], v: M.sv[rr] || 0 });
      }
      tops.sort(function (a, b) { return b.v - a.v; });

      var parts = [];
      for (var t = 0; t < Math.min(2, tops.length); t++) {
        var R0 = tops[t], best = null;
        for (var k = 0; k < live.length; k++) {
          if (live[k].s === partner) continue;          // 只算对手
          var p = pSeatHoldsRank(M, live[k].s, R0.r, 2);
          if (!best || p > best.p) best = { s: live[k].s, p: p };
        }
        if (best && best.p >= 0.12) {
          // 不给百分比 —— 用户明确要求：教人打牌要靠算牌读数，不是靠 AI 自己跑出来的概率。
          // 这里改成可核实的读数：外面还剩几张、成对最可能落在谁手上。
          parts.push(rankText(R0.r) + ' 外面只剩 ' + R0.o + ' 张，成对最可能在 ' + seatName(best.s) + ' 手上');
        }
      }
      if (parts.length) out.push('推算：' + parts.join('；') + ' → 按"对面可能吃住这手"来准备后手');

      // ③ 炸弹余量：外面还有几个点数够凑 4 张，对手凑齐的最大概率。
      // 按点数大小降序，先报最要命的（大点数炸弹更难防）。
      var bombRanks = [];
      for (var b in M.outsideAll) if ((M.outsideAll[+b] || 0) >= 4) bombRanks.push(+b);
      bombRanks.sort(function (x, y) { return (M.sv[y] || 0) - (M.sv[x] || 0); });
      if (bombRanks.length) {
        var pmax = 0;
        for (var m = 0; m < live.length; m++) {
          if (live[m].s === partner) continue;
          for (var bi = 0; bi < bombRanks.length; bi++) {
            pmax = Math.max(pmax, pSeatHoldsRank(M, live[m].s, bombRanks[bi], 4));
          }
        }
        if (pmax >= 0.02) {
          // 不给概率 —— 只报可核实的读数：外面还有几个点数的牌没出完、够不够凑炸弹。
          out.push('算牌：外面还有 ' + bombRanks.length + ' 个点数（' +
            bombRanks.slice(0, 4).map(rankText).join('、') + '）可能凑成炸弹 → ' +
            (pmax >= 0.25 ? '这几路你都别把大牌一次押上' : '威胁不大，可以放手抢这手'));
        }
      }
      return out.slice(0, 2);
    }

    /** ④ 残局：按剩余张数拆对方可能的牌型结构 */
    function edEndgame(M, ctx) {
      var out = [];
      var partner = teammateOf(ctx.seat);
      for (var i = 0; i < M.others.length; i++) {
        var s = M.others[i], n = (M.hands[s] || []).length;
        if (n <= 0) continue;
        var g = MIND.structGuess(n);
        if (s === partner) {
          if (n <= 4) out.push('残局：队友' + seatName(s) + '只剩 ' + n + ' 张，优先按他能接的牌型送，别自己硬冲');
          continue;
        }
        if (n <= 8) {
          var codes = g.list.map(function (x) { return x.code; }).join(' / ');
          out.push('残局：' + seatName(s) + '只剩 ' + n + ' 张，牌型大概率是 ' + codes + '（威胁指数 ' + g.danger + '/100）。' + g.list[0].desc);
        }
      }
      return out.slice(0, 3);
    }

    /** ⑤ 战术：高手经验里的硬规则（越过 / 卡点子 / 炸七不炸八 / 情况不明对子先行） */
    function edTactics(M, info, ctx, isBomb) {
      var score = 0, out = [], tags = [];
      var isLead = !ctx.table.bestMove;
      var finish = false;
      var oppMin = null;               // 对手里剩牌最少的张数（判断"是不是要跑了"）
      for (var i = 0; i < M.others.length; i++) {
        var s = M.others[i], n = (M.hands[s] || []).length;
        var isOpp = (s !== teammateOf(ctx.seat));
        if (n <= 0) continue;
        if (isOpp && (oppMin === null || n < oppMin)) oppMin = n;

        // 越过只剩 1 张的对手：出多张牌直接跳过他
        if (isOpp && n === 1) {
          if (info.len >= 2) { score += 150; out.push('战术：' + seatName(s) + '只剩 1 张，你出 ' + info.len + ' 张直接越过他，他没机会甩牌'); tags.push('越过残牌'); }
          else {
            // 用户实测：「我是四，上家打了个三，好像故意送我走的 —— 实操里没人会放我走」。
            // 原来这里一律 -220：可**所有**单张扣得一样多 → 相对顺序没变 →
            // 引擎照旧按"省手数/省牌力"挑**最小**的那张，正好喂到对方嘴边 ✗。
            // 改成按点数分级：牌越小越致命（他随便一张都能接），逼它出自己最大的单张。
            var pv1 = info.value || 0;
            // 用户实测 2026-11：我剩单张 5，上家还打小单张放我走。
            // 旧版按点数线性扣分（3 扣 600 / A 扣 270），可"大牌别现在花"占了更多分，
            // 相对顺序没反转 → 引擎照旧挑最小那张，正好喂到对方嘴边。
            // 改法：单张之间扣**同一份**（不动相对顺序），再用正分把点数抬起来 → 出最大的那张。
            var pen1 = 620;
            // 只剩 1 张的正好是"我出完就轮到他"的下一家 → 加倍
            if (s === (ctx.seat + 1) % 4) pen1 += 120;
            score -= pen1;
            score += pv1 * 55;                               // 单张越多大越优先：A(14) 比 3 多 605 分
            out.push('战术：' + seatName(s) + '只剩 1 张，出【' + rankText(pv1) + '】这种单张等于把牌送到他手上 → 出对子/顺子越过他，实在只有单张就出你最大的那张');
            tags.push('送牌给对手');
          }
        }
        // 卡点子：对手剩 5 张（1+4 或 5 头炸的冲刺型）
        if (isOpp && n === 5 && isBomb === false) {
          if (info.type === 'single' && info.value <= 6) { score -= 130; out.push('战术：' + seatName(s) + '剩 5 张正是 1+4 / 5 头炸的冲刺射程，出小单张等于给他垫一张（卡小单是要领）'); }
          else if (info.type === 'pair' || info.type === 'triple') { score += 60; out.push('战术：' + seatName(s) + '剩 5 张，对子/三不带他套不进去，是安全的牌路'); }
        }

        // ---- 残局口诀表：按对手剩余张数选该出的牌型 ----
        // 来源：多家掼蛋教材与残局口诀（17yoo《掼蛋攻略》、CSDN《掼蛋残局技巧》、《掼蛋技法》）
        //   「十打二来九打一，打成八张不着急；对手七张或八张，可以反手打一夯；
        //     五打二来六打三，打得对手把眼翻；枪不打四」
        // 逻辑：对手张数不同，能成的牌型不同，打对路子就能逼他拆结构或交炸弹。
        //   10 张 → 出对子（十打二）
        //    9 张 → 出单张（九打一）
        //  7/8 张 → 出顺子或三带二（七张八张打一夯：他多半是「枪带对」结构，顺子/夯能逼炸）
        //    6 张 → 出三张（六张常是「枪带一单」，三不带他套不进去，逼他交炸）
        //    4 张 → 枪不打四：不必再炸、也别硬送，放他打
        if (isOpp && !isBomb) {
          var LEAD_TABLE = {
            10: { t: ['pair'], why: '十打二：他十张多半是两把成型的牌，先用对子试他的结构' },
            9:  { t: ['single'], why: '九打一：九张是「两把成牌+单」，先用单张把他那张散牌逼出来' },
            8:  { t: ['straight', 'fullhouse'], why: '八张打一夯/顺：他多半是「枪带对」，顺子或三带二能逼他交炸' },
            7:  { t: ['straight', 'fullhouse'], why: '七张打一夯/顺：他多半是「枪带三」或「枪带对」，别让他顺成型' },
            6:  { t: ['triple'], why: '六打三：六张常是「枪带一单」，三不带他套不进去，逼他交炸' }
          };
          var lt = LEAD_TABLE[n];
          if (lt) {
            if (lt.t.indexOf(info.type) >= 0) {
              score += 140;
              out.push('残局：' + seatName(s) + '剩 ' + n + ' 张 → 出' + typeCn(info) + '正对路子（' + lt.why + '）');
              tags.push('残局口诀');
            } else if (info.type === 'single' && n >= 7) {
              score -= 120;
              out.push('残局：' + seatName(s) + '剩 ' + n + ' 张，出单张对不上他的结构 → ' + lt.why);
            }
          }
          // 枪不打四：对手只剩 4 张时别再花大牌/炸弹，正常过牌等他出
          if (n === 4 && info.value >= 12) {
            score -= 110;
            out.push('残局：' + seatName(s) + '只剩 4 张 —— 枪不打四，这时候用大牌压他等于白耗，放他打');
            tags.push('枪不打四');
          }
        }

        // 炸七不炸八
        if (isBomb && isOpp) {
          if (n === 7) { score += 90; out.push('战术：' + seatName(s) + '剩 7 张已进入冲刺射程（2+5 / 3+4 型），这一炸该炸，叫"炸七"'); }
          else if (n === 8) { score -= 150; out.push('战术：' + seatName(s) + '剩 8 张、"炸八不炸七"里的高危型（125型/44型），单靠一炸拦不住，容易白送火力'); }
        }
      }
      // ---- 角色定位修正：主攻抢上游，助攻保对家 ----
      // 依据掼蛋教材「起手三件事——定位自己」：牌强者做主攻争上游，牌弱者做助攻保对家。
      // 这条让三家打出不同风格，而不是三台机器同一种打法。
      // 注意：必须放在逐座位循环之外，否则每个对手座位都会加一次。
      if (ctx.role === 'lead') {
        // 主攻：该抢的牌权要抢，别把大牌捂死（教材：炸弹不是藏的，该出手就出手）
        if (!isLead) score += 45;
        if (isBomb && !isLead) score += 40;
      } else if (ctx.role === 'assist' || ctx.role === 'weak') {
        // 助攻：牌权优先让给队友，大牌和炸弹留给队友创造机会
        var partnerSeat = (ctx.seat + 2) % 4;
        if (ctx.table && ctx.table.bestSeat >= 0 && ctx.table.bestSeat === partnerSeat) score += 60;
        if (isBomb) score -= 80;
        if (info.value >= 13 && !isLead) score -= 55;
      }

      // ---- 「谁打谁回收」：对手已经用一手复合牌占了本墩，别硬压 ----
      // 用户原话："对家出小牌的时候，如果上家是顺牌，我没必要出很大的牌，谁打谁回收，
      //   应该让对家尽可能地能够回收…应该过或者顺牌。"
      // 顺子/三连对/三带二/钢板这类复合牌，压它必须**同型更大** —— 要么拆自己的牌型、
      // 要么把大牌整把用掉，纯亏。只有"对手马上要走完了"才值得硬压。
      var bm = ctx.table.bestMove;
      if (bm && !isLead && !isBomb && bm.info) {
        var bmSeat = (typeof ctx.table.bestSeat === 'number') ? ctx.table.bestSeat : -1;
        var bmIsOpp = (bmSeat !== ctx.seat) && (bmSeat !== teammateOf(ctx.seat));
        var bmType = bm.info.type;
        var composite = (bmType === 'straight' || bmType === 'tube' ||
                         bmType === 'plate' || bmType === 'fullhouse');
        var myLeft3 = (M.hands[ctx.seat] || []).length;
        var mustStop = (oppMin !== null && oppMin <= 5) || myLeft3 <= 8;
        if (bmIsOpp && composite && !mustStop) {
          score -= 170;
          out.push('战术：这墩对手出的是【' + (C.TYPE_CN[bmType] || bmType) +
            '】，你压下去只能同型更大 —— 要么拆自己的牌型、要么把大牌整把用掉，不划算 → 过牌保结构，交给队友或下家接');
          tags.push('别硬压');
        }
      }

      // ============================================================
      // 掼蛋传统口诀（用户 2026-10-18 要求"全网搜一下，统一用上"）
      // 全部只讲**能核实的读数**：谁剩几张、我这几张是什么、外面还剩多少。
      // 不写概率、不写"结构/代价"这类概念词。
      // ============================================================
      var lvlE = ctx.level || 2;
      var myHandE = M.hands[ctx.seat] || [];
      var oppSeat = (ctx.seat + 1) % 4;                 // 下家（我出完就轮到他）
      var oppN = (M.hands[oppSeat] || []).length;
      var oppIsEnemy = (oppSeat !== teammateOf(ctx.seat));

      // ① 有王打单张，无王打一夯
      //    手里有王 → 首出单张（王能保住单张这一路）；没王 → 首出三张（夯）。
      if (isLead && !isBomb) {
        var hasJoker = false, jokerTxt = '';
        for (var hj = 0; hj < myHandE.length; hj++) {
          if (myHandE[hj].s === 4 || myHandE[hj].r >= 15) {
            hasJoker = true; jokerTxt = rankText(myHandE[hj].r); break;
          }
        }
        // ⚠️ 局限条件：「有王打单张」不能无条件用。
        // 本项目已确立「控制牌不是消耗品」——早中期手感正好时甩单张，
        // 等于把发牌权白让出去、王还留在手里被动。只在**下家牌已少、必须控住单张这一路**时生效。
        // 两个硬条件（用户实测两例）：
        // ① 下家 ≤3 张时绝不能出单张 —— 他顺手过一张就快走完了（"三个七三个三，让我打一张单八"）；
        // ② 这张单张必须是**孤张** —— 不许拆三张、不许拆对子（拆三张 8 出一张 8，手数一点没少）。
        var sameRankCount = 0;
        for (var sk = 0; sk < myHandE.length; sk++) {
          if (myHandE[sk].r === info.value) sameRankCount++;
        }
        var jokerSingleOK = (oppN > 3 && oppN <= 8) && (sameRankCount === 1);
        if (hasJoker && info.type === 'single' && jokerSingleOK) {
          score += 50;
          out.push('算牌：下家' + seatName(oppSeat) + '只剩 ' + oppN + ' 张，你手上有' + jokerTxt +
            '，首出单张能把单张这一路压死');
          tags.push('有王打单张');
        } else if (!hasJoker && info.type === 'triple') {
          score += 40;
          out.push('算牌：手上没有王，' + myHandE.length + ' 张里先出三张（夯）不容易被单张牵着走');
          tags.push('无王打一夯');
        }
      }

      // ② 两个小单张，不打不健康
      //    手上同时压着两张 7 以下的小单张，再不出就越拖越死。
      if (isLead && !isBomb) {
        var smallSingles = [];
        var seenRank = {};
        for (var si = 0; si < myHandE.length; si++) {
          var rr2 = myHandE[si].r;
          if (rr2 >= 15) continue;
          seenRank[rr2] = (seenRank[rr2] || 0) + 1;
        }
        for (var rk in seenRank) {
          var rr3 = parseInt(rk, 10);
          var sv = C.singleValue({ r: rr3, s: 0 }, ctx.level || 2);
          if (seenRank[rk] === 1 && sv <= 5) smallSingles.push(rk);
        }
        if (smallSingles.length >= 2 && info.type === 'single' && info.value <= 5) {
          score += 45;
          out.push('算牌：你手上有 ' + smallSingles.length + ' 张小单张（' +
            smallSingles.map(function (x) { return rankText(parseInt(x, 10)); }).join('、') +
            '）都只各有一张，不打就烂在手里');
          tags.push('小单张要清');
        }
      }

      // ③ 逢五出二，逢六出三；下家五张牌忌讳三带二、不轻易打顺子
      //    对手剩 5 张 = 1+4 或 2+3，出对子他接不干净；剩 6 张出三张同理。
      if (oppIsEnemy && !isBomb) {
        if (oppN === 5) {
          if (info.type === 'pair') { score += 70; out.push('算牌：下家' + seatName(oppSeat) + '只剩 5 张（1+4 或 2+3 型），出对子他套不进去'); tags.push('逢五出二'); }
          else if (info.type === 'triple') { score += 60; out.push('算牌：下家' + seatName(oppSeat) + '只剩 5 张，三张他接不住'); tags.push('逢五出二'); }
          else if (info.type === 'fullhouse') { score -= 80; out.push('算牌：下家' + seatName(oppSeat) + '只剩 5 张，三带二正好让他成套跟上'); tags.push('别送三带二'); }
          else if (info.type === 'straight' || info.type === 'tube') { score -= 60; out.push('算牌：下家' + seatName(oppSeat) + '只剩 5 张，顺子/连对容易给他凑成一手'); tags.push('别送顺子'); }
        } else if (oppN === 6) {
          if (info.type === 'triple') { score += 55; out.push('算牌：下家' + seatName(oppSeat) + '只剩 6 张，出三张逼他拆'); tags.push('逢六出三'); }
          else if (info.type === 'pair') { score += 35; }
        }
      }

      // ④ 首顺必炸，不炸还有顺
      //    对手用顺子开局占墩，他手上很可能还有一手顺子 —— 这时候该炸就炸。
      if (bm && !isLead && isBomb && bm.info && bm.info.type === 'straight') {
        var bmSeatX = (typeof ctx.table.bestSeat === 'number') ? ctx.table.bestSeat : -1;
        if (bmSeatX !== ctx.seat && bmSeatX !== teammateOf(ctx.seat) &&
            oppMin !== null && oppMin > 5 && myHandE.length > 8) {
          score += 90;
          out.push('算牌：' + seatName(bmSeatX) + ' 用顺子占了这墩，他手上多半还有一手顺子；' +
            '你手里有炸就炸掉，不炸他接着顺（外面还剩 ' + M.N + ' 张没见）');
          tags.push('首顺必炸');
        }
      }

      // 真人模式：炸弹不拆（竞技模式下这条关着 —— A/B 实测开它会掉 13.8%）
      if (HUMAN_MODE && !isBomb && info.len && info.len < 4 && info.value) {
        var sameRH = 0;
        for (var sh = 0; sh < myHandE.length; sh++) {
          if (myHandE[sh].r === info.value) sameRH++;
        }
        if (sameRH >= 4) {
          score += W.breakBombHuman;
          out.push('算牌：你有 ' + sameRH + ' 张【' + rankText(info.value) +
            '】= 一个炸弹，出 ' + info.len + ' 张就拆散了');
          tags.push('拆炸弹');
        }
      }

      // ⑤ 五十定顺：5 是小顺子的命门（34567 必含 5），10 是大顺子的命门。
      //    来源：全网实战综述《掼蛋打不完的A？卡住你的不是记性，是三层判断》
      //    （聚合 60 位作者，转引知乎 572 赞答）的记牌口诀"王记有无，级记数量，
      //    A 控顶端，断控炸弹，五十定顺，残局数张"。
      //    为什么只进理由层、不参与打分：这是一条"可核实读数"，价值在说清依据。
      //    要让它改排序必须过配对镜像 A/B（本项目铁律）。
      var o5 = (M.outsideAll && M.outsideAll[5]) || 0;
      var o10 = (M.outsideAll && M.outsideAll[10]) || 0;
      if (o5 === 0) {
        out.push('断线：外面的 5 全出完了 → 对手做不出 34567 这类小顺子');
      } else if (o10 === 0) {
        out.push('断线：外面的 10 全出完了 → 对手顺子最大到 9 收尾');
      }

      // ⑦ 空门：对手某一路整场没出过、却又反复对你过牌 → 你出这个牌型他接不住。
      //    这正是用户要的"通过各家已出牌/过牌/压牌情况，分析各家还剩什么牌型"。
      //    只用可核实记录（typeProfile 统计 played/declined），不掺概率。
      try {
        var airs = MIND.airTypes(M, 3);
        for (var ai = 0; ai < airs.length; ai++) {
          var a0 = airs[ai];
          if (M.others.indexOf(a0.seat) < 0) continue;      // 只看对手，队友不报
          var aCn = C.TYPE_CN[a0.type] || a0.type;
          out.push('空门：' + seatName(a0.seat) + ' 全场 ' + a0.declined + ' 次面对' + aCn +
            '全过、自己一张' + aCn + '没出过 → 你出' + aCn + '他接不了');
          break;                                            // 只报最狠的一条
        }
      } catch (e) {}

      // ⑥ 下家牌已少，单张不让套
      //    下家只剩几张的时候，出小单张等于给他送一张。
      if (isLead && !isBomb && oppIsEnemy && oppN > 0 && oppN <= 6 &&
          info.type === 'single' && info.value <= 4) {
        score -= 180;
        out.push('算牌：下家' + seatName(oppSeat) + '只剩 ' + oppN + ' 张，你出【' +
          rankText(info.value) + '】这种小单张等于给他垫一张；出对子或三张' +
          '他套不进去');
        tags.push('别送单张');
      }

      // 情况不明，对子先行
      if (isLead && hand1(ctx)) {
        if (info.type === 'pair' && info.len === 2) { score += 45; out.push('战术：开局"情况不明、对子先行"——对子可保留顺子/三带二多种变化，比单张更灵活'); }
        if (info.type === 'fullhouse') { score -= 90; out.push('战术：首出三带二会把手牌路数走死（行家忌讳），三带二留给后面带上小对更划算'); }

        // ---- 「情况不明、对子先行」（补强已有的 +45）----
        // 来源：掼蛋流传最广的开局口诀之一（gameabc《掼蛋技巧口诀》、网易《残局口诀拆解》）。
        // 含义：开局还没人暴露结构时，出对子最安全 ——
        //   ① 对子只用到 2 张，探路成本低；
        //   ② 对手要不就得用对子接（暴露对子路），要不就得交炸（暴露火力）；
        //   ③ 单张容易被王/级牌顺走，顺子/钢板又把自己牌型走死了。
        // 上面已有一条 +45 的基础版；这里只补「单张该罚」那半句，避免重复叠加。
        if (isLead && !isBomb) {
          // 手牌还接近满手 = 开局，一张都没出过
          var earlyGame = (myHandE.length >= 25);
          if (earlyGame && info.type === 'single') {
            score -= 70;
            out.push('开局：情况不明时先出单张容易被王/级牌顺走，还白送对手一个出牌权 → 先出对子探路');
          }
        }

        // ---- 「谁打谁收」----
        // 含义：你打出去的这张型，得有本事收得回来；收不回来就是白送牌权。
        // 具体化：首出某种牌型时，如果自己手里这个点数已经是该型里最小的一档，
        //        对手随便一张就能压，等于把牌权拱手让人。
        if (isLead && !isBomb && info.value <= 4 && info.type !== 'single') {
          score -= 80;
          out.push('战术：这张【' + rankText(info.value) + '】' + typeCn(info) +
            '是该型里最小一档，打出去对手随手就能压 —— 谁打谁收，收不回来的牌权别乱丢');
          tags.push('谁打谁收');
        }
        if (info.type === 'single' && hasBigJoker(ctx.hand, ctx.level)) { score += 40; out.push('战术：手上有大王，开局用单张开路能掌控单张这一路（大王是用来逼炸的，不是插底用的）'); }
      }
      return { score: score, reasons: out, tags: tags };
    }
    function hand1(ctx) { return ctx.isFirstOut || !ctx.table.bestMove; }
    function hasBigJoker(hand, level) {
      for (var i = 0; i < hand.length; i++) if (hand[i].r === 16) return true;
      return false;
    }

    function typeCn(info) { return (info && (C.TYPE_CN[info.type] || info.type)) || '牌'; }

    /**
     * 读牌硬结论 —— 只用"这一局已经打出来的牌"推，不碰任何概率模型。
     *
     * 用户要的推荐逻辑就是这个：不要"大样本算出来的百分比"，要
     * "上家在这手牌上过牌 → 他缺这个 → 我出这个他压不住"。
     *
     * 三条线索全藏在出牌记录里：
     *   ① 本墩他已经过牌     → 这墩他不会再出（最硬，铁定压不住）
     *   ② 他在同类牌上过过牌 → 手上没有比那手更大的同型牌（MIND.passBlocked 读死）
     *   ③ 他之前压到过什么   → 暴露了他手里的牌型（判断"队友能不能接"的依据）
     */
    /**
     * 阶段判定：按**对手三家实际还剩多少张**来分。
     * 为什么不用 M.N（记牌模型里"没见过"的张数）：那个按"出了多少张"算，
     * 跟"大家手上还有多少"不是一回事，而且测试没法构造。
     * 开局三家合计 81 张 → early；中局 25~60 → mid；残局 ≤24 → late。
     */
    function phaseOf(ctx) {
      var opp = 0;
      for (var i = 0; i < 4; i++) if (i !== ctx.seat) opp += ((ctx.hands || [])[i] || []).length;
      return { oppLeft: opp, phase: (opp > 60) ? 'early' : (opp > 24 ? 'mid' : 'late') };
    }

    function readInsight(ctx, opt) {
      var res = { locks: [], risks: [], lines: [], lockAll: false,
                  mate: { state: 'unknown', left: 0, why: '' }, mateTakes: false };
      var info = opt && opt.info;
      if (!info || (opt && opt.pass)) return res;
      var M = ctx.M, mate = teammateOf(ctx.seat);
      var oppTotal = 0, oppDead = 0;

      for (var i = 0; i < 4; i++) {
        if (i === ctx.seat || (ctx.finished || []).indexOf(i) >= 0) continue;
        var left = (ctx.hands[i] || []).length;
        if (left <= 0) continue;
        var isMate = (i === mate);

        // ① 本墩已过牌：最硬的证据，这墩他不会再出
        if ((M.passed || []).indexOf(i) >= 0) {
          if (isMate) { res.mate.state = 'passed'; res.mate.why = '队友本墩已过牌，这墩不会再出'; }
          else {
            oppTotal++; oppDead++;
            res.locks.push({ seat: i, why: '本墩已过牌' });
            res.lines.push(seatName(i) + '本墩已过牌 → 这墩不会再出');
          }
          continue;
        }

        // ② 读死：他在同类牌上过过牌，且那手不弱于我现在这手
        var blk = MIND.passBlocked(M, i, info);
        if (blk !== null) {
          if (isMate) {
            res.mate.state = 'blocked';
            res.mate.why = '队友在【' + typeCn(info) + ' ' + rankText(blk) + '】上过牌，接不住这手';
          } else {
            oppTotal++; oppDead++;
            res.locks.push({ seat: i, why: rankText(blk) + '上过牌' });
            res.lines.push(seatName(i) + '在【' + typeCn(info) + ' ' + rankText(blk) + '】上过牌 → 手上没有更大的' + typeCn(info));
          }
          continue;
        }

        // ③ 还压得住：说清他还有多少张没露、他压到过什么
        if (!isMate) {
          oppTotal++;
          var dl = (M.declined[i] || []), faced = [];
          for (var d = 0; d < dl.length; d++) {
            if (!dl[d].soft && dl[d].type === info.type) faced.push(rankText(dl[d].value));
          }
          var why = '还有 ' + left + ' 张没露' + (faced.length ? ('，他压到过 ' + faced.slice(0, 2).join('/')) : '');
          res.risks.push({ seat: i, left: left, why: why });
          // 没人被读死时（最常见）也要有话说 —— 面板上必须看得见「谁还可能压」，
          // 否则用户只看到队友那行，等于没回答「对面缺什么」。
          // 开局三家都还有二十来张，写"他还有 27 张没露 → 还可能压"等于没说。
          // 用户要求开局别讲概率 —— 只有"他真压过这种牌型"（有实证）时才提。
          if (phaseOf(ctx).phase !== 'early' || faced.length) res.lines.push(seatName(i) + ' ' + why + ' → 还可能压');
        } else {
          res.mate.left = left;
          res.mateTakes = true;
          var mdl = (M.declined[mate] || []), took = [];
          for (var md = 0; md < mdl.length; md++) if (!mdl[md].soft) took.push(rankText(mdl[md].value));
          res.mate.why = '还有 ' + left + ' 张' + (took.length ? ('，他压到过 ' + took.slice(-2).join('/')) : '，没露过');
        }
      }
      res.lockAll = (oppTotal > 0 && oppDead === oppTotal);
      return res;
    }

    function evaluate(opt, ctx) {
      var level = ctx.level;
      var hand = ctx.hand;
      var M = ctx.M;
      var partner = teammateOf(ctx.seat);
      var partnerOut = ctx.finished.indexOf(partner) >= 0;
      var partnerSize = partnerOut ? 0 : (ctx.hands[partner] || []).length;
      var reasons = [], tags = [], score = 0;

      var before = decompose(hand, level);
      var oppSizes = [], opps = [];
      for (var i = 0; i < 4; i++) {
        if (i === ctx.seat || i === partner) continue;
        if (ctx.finished.indexOf(i) >= 0) continue;
        opps.push(i);
        oppSizes.push((ctx.hands[i] || []).length);
      }
      var danger = minArr(oppSizes);

      // ================= 过牌 =================
      if (opt.pass) {
        // 手数基线必须与出牌同口径：出牌要付 after.turns × W.turns，
        // 过牌若免费，则任何出牌都天然落后约 1200 分，导致「能压过却建议过牌」
        // （实测 98% 的局面建议过牌，连「场上♦10、手上有♣A」都判过牌）。
        // 两边都付，比较才落在「出这手能不能减少剩余手数」上。
        score = W.passBase - before.turns * W.turns;
        var bestSeat = ctx.table.bestSeat;
        var partnerLeading = bestSeat >= 0 && bestSeat === partner && !partnerOut;
        if (partnerLeading) {
          score += 420;
          reasons.push('算牌：本墩目前最大是队友' + seatName(partner) + '，你压下去等于顶自己人（谁打谁收），让他继续走更划算');
          tags.push('让牌给队友');
        }
        if (danger !== null && danger <= 2 && partnerLeading) {
          score -= 120;
          reasons.push('残局：有对手只剩 ' + danger + ' 张，队友这手能不能守住要盯住');
        }
        if (danger !== null && danger <= 2 && !partnerLeading) {
          score -= 260;
          reasons.push('残局：有对手只剩 ' + danger + ' 张，此时不要牌等于把出牌权拱手让人');
          tags.push('危险');
        }
        if (hand.length <= 6) {
          score -= 150;
          reasons.push('算牌：你手上只剩 ' + hand.length + ' 张，已进入收官，轻易不要牌会拖慢进度');
        }
        if (before.turns <= 3) {
          score -= 80;
          reasons.push('算牌：手上只要 ' + before.turns + ' 手就能走完，应该主动进攻而不是等');
        }
        if (!partnerLeading && ctx.table.bestMove) {
          score += 60;
          reasons.push('算牌：你手上还有 ' + before.turns + ' 手要打，这墩让出去不多花手数；' +
            '对手里最少的还剩 ' + (function () {
              var mn = null;
              for (var q = 0; q < M.others.length; q++) {
                var sq2 = M.others[q];
                if (sq2 === teammateOf(ctx.seat)) continue;
                var nq2 = (M.hands[sq2] || []).length;
                if (nq2 > 0 && (mn === null || nq2 < mn)) mn = nq2;
              }
              return mn === null ? '无' : mn + ' 张';
            })() + '，还没到必须抢的时候');
        }

        if (!reasons.length) reasons.push('算牌：比较下来这手留着更划算，先把机会让出去');

        // 理由精炼：过牌最多 3 条（过牌是最常被推荐的方案，太长反而没人看）
        return { score: score, reasons: pruneReasons(reasons, 3), tags: tags, prob: null, turnsAfter: before.turns, isPass: true, delta: 0 };
      }

      // ================= 出牌 =================
      var info = opt.info, cards = opt.cards;
      var isBomb = R.isBombMove(info);
      var handAfter = C.removeCards(hand, cards);
      var after = decompose(handAfter, level);

      // ==================================================================
      // 真人思维的第 2、3 层：收牌能力 + 后续一手
      // 之前引擎是「查表直出」（下家剩 6 张→出三张），缺了中间两层：
      //   ② 我手里打得出去、又收得回来的牌型有哪些
      //   ③ 这手打完之后，下一手我准备怎么出
      // 这里补上，全部是确定的牌型枚举，不引入任何概率。
      // ==================================================================
      if (info && handAfter.length > 0) {
        try {
          // ② 收牌能力：这手打出去，剩下的牌里还有没有能压过同型的
          var recapture = candidates(handAfter, level, { info: info });
          var myRemainN = handAfter.length;
          if (!recapture.length) {
            score -= 85;
            reasons.push('算牌：这手【' + typeCn(info) + '】打完，你剩的 ' + myRemainN +
              ' 张里再没有能压过它的 → 被对手接走就收不回来（谁打谁收）');
            if (typeof tags !== 'undefined') tags.push('收不回来');
          } else {
            // 还能收回来，顺手说清靠哪张收
            var bestRecap = null;
            for (var rc = 0; rc < recapture.length; rc++) {
              var ri = recapture[rc].info || (recapture[rc].cards && R.bestAnalyze(recapture[rc].cards, level));
              if (ri && (!bestRecap || ri.value > bestRecap.value)) bestRecap = ri;
            }
            if (bestRecap) {
              score += 35;
              reasons.push('算牌：这手打完还剩 ' + myRemainN + ' 张，其中还有 ' + recapture.length +
                ' 种能接回同型的牌（最大到【' + rankText(bestRecap.value) + '】）→ 收得回来，敢打');
              if (typeof tags !== 'undefined') tags.push('收得回来');
            }
          }

          // ③ 后续一手：打完这手还剩几手，最少的那手是什么
          //    收不回来时这一条尤其重要 —— 要么留着大牌兜底，要么先把散的走掉。
          var groupsAfter = (after && after.groups) ? after.groups : [];
          if (groupsAfter.length) {
            var smallest = null;
            for (var ga = 0; ga < groupsAfter.length; ga++) {
              var gg = groupsAfter[ga];
              var gcs = gg.cards || (gg.fhCards || []).concat(gg.fhPair || []);
              if (!gcs || !gcs.length) continue;
              if (!smallest || gcs.length < (smallest.cards || []).length) smallest = gg;
            }
            if (smallest && !recapture.length && myRemainN <= 12) {
              reasons.push('后续：这手下去你只剩 ' + myRemainN + ' 张、' + groupsAfter.length +
                ' 手牌，下一手最省的是【' + (C.TYPE_CN[smallest.type] || smallest.type) + '】——先想好怎么收，再决定要不要现在打');
            }
          }
        } catch (eRecap) { /* 算不出就不加这一层，不影响主流程 */ }
      }


      // ---- ① 记牌（事实） ----
      reasons = reasons.concat(edFacts(M, info));
      // ---- ② 读牌（约束） ----
      reasons = reasons.concat(edReads(M, info, ctx));
      // ---- ③ 算牌（概率） ----
      var bd = MIND.beatBreakdown(M, info);
      var prob = bd.total;
      reasons = reasons.concat(edCalc(M, info, bd));
      // ---- 压制代价进分（开局/中局的核心依据：代价高 = 能逼大牌/逼炸） ----
      var cost = MIND.beatCost(M, info);
      score += (cost.tier - 2) * 45;
      if (cost.tier >= 4) score += 30;

      // ---- ④ 残局结构 ----
      reasons = reasons.concat(edEndgame(M, ctx));
      // ---- ⑤ 战术 ----
      var tac = edTactics(M, info, ctx, isBomb);
      score += tac.score;
      reasons = reasons.concat(tac.reasons);
      tags = tags.concat(tac.tags);

      if (handAfter.length === 0) {
        score += W.winNow;
        reasons.push('结论：出完这手牌你就走完了 → 本局对你最优的选择，其他一律让路');
        tags.push('直接走完');

        // ---- 用户 2026-11-20：只剩一个炸弹 + 对家牌还很多 → 可以等一等再炸
        // 逻辑：我这一炸打完就是头游，但对家还剩一堆牌，多半会垫成末游 → 一四游只升 1 级。
        //       先让对家多走几张，等它走掉一部分再收尾，可能拿到一三游（2级）甚至双上（3级）。
        // 触发条件收得很窄，避免拖成走不掉：
        //   ① 不是首出 —— 首出必须出牌，没有等的余地
        //   ② 这手是炸弹 —— 用户原话就是「只剩一个炸弹的时候」
        //   ③ 对家还剩 ≥ 8 张 —— 少于此数它自己快走完了，再等没意义
        //   ④ 所有对手都还剩 > 4 张 —— 没人快跑掉，不急于拦
        var pnWait = partnerOut ? 0 : partnerSize;   // 对家还剩几张（evaluate 里已算好）
        var oppLow = null;
        for (var oi = 0; oi < 4; oi++) {
          if (oi === ctx.seat || oi === partner) continue;
          var nn = (ctx.hands[oi] || []).length;
          if (nn > 0 && (oppLow === null || nn < oppLow)) oppLow = nn;
        }
        var leadNow = !(ctx.table && ctx.table.bestMove);
        if (!leadNow && isBomb && pnWait >= 8 && oppLow !== null && oppLow > 4) {
          score -= W.winNow;   // 撤掉「立刻走完」的巨额奖励，交由常规打分与过牌同台比较
          reasons.push('名次：这一炸打完你就头游，但对家还剩 ' + pnWait +
            ' 张、对手最少也还剩 ' + oppLow + ' 张 → 现在走完大概率是一四游（只升 1 级）；' +
            '先让对家多走几张再收尾，有机会升 2~3 级，可以再等一等');
          tags.push('压着炸弹等对家');
        }
      }

      // ---- 手数收益 ----
      score -= after.turns * W.turns;
      var saved = before.turns - after.turns;
      score += saved * W.turnsSaved;
      if (saved > 0) {
        reasons.push('结构：出完还剩 ' + after.turns + ' 手，比本手之前的 ' + before.turns + ' 手少 ' + saved + ' 手，牌型没被打散');
        tags.push('结构优化');
      } else if (saved < 0) {
        reasons.push('结构：这手会把手牌拆成 ' + after.turns + ' 手（原 ' + before.turns + ' 手），后面要多次找机会出牌');
        tags.push('拆牌');
      } else {
        reasons.push('结构：出完仍是 ' + after.turns + ' 手，属于正常推进');
      }

      // ---- 控制牌预算 ----
      // 用户反馈：「每次很快把自己大牌全部冲完，然后剩一手小牌单张很小的单张，然后走不掉了」。
      // 实测（tests/late_small_probe.js，24 局）：
      //   · 开局前 3 墩就烧掉 18.83 张控制牌 = 一副牌 26 张控制牌的 72%；
      //   · 末游 87.5% 手里一张控制牌都没有，33.3% 手上全是 ≤10 的小牌 → 走不掉。
      // 根因不是权重太小，而是**符号错了**：出一张控制单张能省一手 → turns 给 +120，
      // 而用掉它的 powerCost 只有约 -110 → 净赚，引擎当然把王/级牌当消耗品甩。
      // 所以这里显式补上「出完之后还能不能把出牌权收回来」这一项。
      var ctrlAfter = 0, smallAfter = 0, gq, wq;
      for (gq = 0; gq < after.groups.length; gq++) {
        var gcards = after.groups[gq].cards || [];
        for (wq = 0; wq < gcards.length; wq++) {
          var qr = gcards[wq].r;
          if (qr >= 16 || qr === level || qr === 14 || qr === 15) ctrlAfter++;   // 王 / 级牌 / A / 2
          else if (qr <= 10) smallAfter++;
        }
      }
      if (smallAfter >= 2 && ctrlAfter === 0) {
        score -= 280;
        reasons.push('控制：出完以后小牌还在、能收回出牌权的牌一张不剩 —— 这些小块只能干等别人给机会');
        tags.push('守控制牌');
      } else if (smallAfter >= 3 && ctrlAfter === 1) {
        score -= 90;
        tags.push('守控制牌');
      }

      // ---- 拆牌代价 ----
      var broken = brokenGroups(before, after);
      for (var bi = 0; bi < broken.length; bi++) {
        var g = broken[bi], pen2 = 0, why = '';
        if (g.type === 'bomb') { pen2 = W.breakBomb; why = '拆掉了 ' + (g.fhCards || g.cards).length + ' 张【' + rankText(g.ranks[0]) + '】炸弹'; }
        else if (g.type === 'fullhouse') { pen2 = W.breakFullhouse; why = '拆散了三带二'; }
        else if (g.type === 'triple') { pen2 = W.breakTriple; why = '拆散了【' + rankText(g.ranks[0]) + '】三张'; }
        else if (g.type === 'pair') { pen2 = W.breakPair; why = '拆散了【' + rankText(g.ranks[0]) + '】对子'; }
        else if (g.type === 'plate') { pen2 = W.breakPlate; why = '拆散了【钢板】（' + g.ranks.map(rankText).join('-') + '，6 张结构）'; }
        else if (g.type === 'straight' || g.type === 'tube') { pen2 = W.breakSeq; why = '拆散了' + (C.TYPE_CN[g.type] || '') + '（这一路是你少有的顺型，拆了很难再补回）'; }
        if (pen2) { score += pen2; reasons.push('代价：' + why); tags.push('拆牌'); }
      }

      // ---- 拆炸弹的硬判定（按点数计数，不依赖分解形态） ----
      // 为什么不能只靠上面的 brokenGroups：它比较的是"出牌前后分解出的组"，
      // 而"从 KKKK 里抽一张去凑顺子/同花顺"在分解里可能根本不出现 bomb 组，
      // 于是拆炸检测落空（实测 100 局审计里 6.08% 的推荐在拆炸弹）。
      // 规则：这一手若动用了某个"手上有 >=4 张"的点数、又不是整组炸弹、出完还剩该点数
      //      → 就是在拆炸弹。炸弹牌型的出牌（炸/同花顺/天王炸）本身不算拆。
      if (!isBomb) {
        var cntBefore = {}, cntAfter = {};
        for (var b1 = 0; b1 < hand.length; b1++) cntBefore[hand[b1].r] = (cntBefore[hand[b1].r] || 0) + 1;
        for (var a1 = 0; a1 < handAfter.length; a1++) cntAfter[handAfter[a1].r] = (cntAfter[handAfter[a1].r] || 0) + 1;
        var brokeBombs = [];
        for (var rr1 in cntBefore) {
          var hadN = cntBefore[rr1], leftN = cntAfter[rr1] || 0;
          if (hadN < 4 || leftN >= hadN) continue;           // 不是炸弹，或这一手没动它
          if (leftN === 0) continue;                          // 整组出完（含一次走完）
          // 出的这一手里含该点数的牌 → 拆了
          var usedThis = 0;
          for (var u1 = 0; u1 < cards.length; u1++) if (cards[u1].r === Number(rr1)) usedThis++;
          if (usedThis > 0) brokeBombs.push({ r: Number(rr1), n: hadN, used: usedThis });
        }
        if (brokeBombs.length) {
          var bb = brokeBombs[0];
          // 中前期重罚（牌局还长，炸弹是底牌）；收官阶段允许拆（要抢出牌权/走牌）
          var bbPen = hand.length > 8 ? W.breakBomb : -900;
          score += bbPen;
          reasons.push('代价：为了这一手拆了 ' + bb.n + ' 张【' + rankText(bb.r) + '】炸弹（只用了 ' + bb.used + ' 张），炸弹在掼蛋里是硬通货，拆开等于自己缴械');
          tags.push('拆炸弹');
        }
      }

      // ---- 首出单张：别从对子/三张里抽（有更小的真单张就该先走它） ----
      // 判据同样是"原始输入事实"：出的是单张、手上该点数 >=2、且**存在一张严格更小的真单张**。
      // 这是被支配的出法（同样出掉一张、同样大概率丢权，却白白拆了结构 + 花了更大的牌）。
      if (!isBomb && info && info.type === 'single' && !(ctx.table && ctx.table.bestMove) && hand.length > 10) {
        var sRank = cards[0].r, sCnt = 0, sLone = -1;
        if (!C.isWild(cards[0], level)) {
          for (var h1 = 0; h1 < hand.length; h1++) if (hand[h1].r === sRank && !C.isWild(hand[h1], level)) sCnt++;
          var sVal = C.singleValue(cards[0], level);
          var loneCnt = {};
          for (var h2 = 0; h2 < hand.length; h2++) {
            if (C.isWild(hand[h2], level)) continue;
            loneCnt[hand[h2].r] = (loneCnt[hand[h2].r] || 0) + 1;
          }
          for (var lr2 in loneCnt) {
            if (loneCnt[lr2] !== 1) continue;
            if (C.singleValue({ s: 0, r: Number(lr2) }, level) < sVal) { sLone = Number(lr2); break; }
          }
          if (sCnt >= 2 && sLone > 0) {
            score -= 260;
            reasons.push('代价：这手从 ' + sCnt + ' 张【' + rankText(sRank) + '】里抽一张单出，而手上还有更小的真单张【' +
              rankText(sLone) + '】——先走那张能保住对子/三张，同样只掉一张');
            tags.push('拆对子');
          }
        }
      }

      // ---- 牌力消耗 ----
      var maxV = 0, maxCard = cards[0];
      for (var ci = 0; ci < cards.length; ci++) {
        var v = C.singleValue(cards[ci], level);
        if (v > maxV) { maxV = v; maxCard = cards[ci]; }
      }
      score += W.powerCost * maxV * (cards.length >= 4 ? 0.4 : 1);
      if (maxV >= 12 && !isBomb) {
        reasons.push('代价：这手用掉了 ' + rankText(maxCard.r) + ' 这类控制牌，后面小牌更难脱手');
        tags.push('消耗大牌');
      }
      // 【A/B 实验】用户："出牌逻辑先出小的然后剩大的，很被动就烂在手里"。
      // 实测（tests/lead_order_probe.js 40 局）：开局首出的最大牌值平均 10.5，
      // 第 4 墩以后降到 7.6 —— 引擎是"大牌先出、小牌后出"，跟掼蛋通行打法相反。
      // 候选策略：早中期首出主动压低牌值（大牌留给控制）。
      var curIsLead = !(ctx.table && ctx.table.bestMove);
      if (curIsLead && phaseOf(ctx).phase !== 'late' && maxV > 10 && !isBomb) {
        score -= (maxV - 10) * 30;
        tags.push('留着大牌');
      }
      // 用户实测：同一张方案卡上同时挂着「消耗大牌」和「留着大牌」—— 自相矛盾。
      // 其实是同一件事的两面（这手要花大牌 + 大牌这会儿不该花），合成一句话。
      if (tags.indexOf('消耗大牌') >= 0 && tags.indexOf('留着大牌') >= 0) {
        tags = tags.filter(function (t) { return t !== '消耗大牌' && t !== '留着大牌'; });
        tags.push('大牌别现在花');
      }
      // 早中期（自己还有十几张）拿王/级牌去换一手，是最典型的"大牌冲光"——
      // 这时候牌局还长，控制牌要留着等小牌攒出手再兑现。
      // 只对**王和级牌**重罚（2 和 A 是常规的大牌，罚了就没法正常出牌了）。
      // 依据：800 局统计 首出甩级牌对子 -0.180 级/局（t=-2.11，显著吃亏）；
      //      而探针显示前 3 墩就烧掉 72% 的控制牌。
      var myLeft = ((ctx.hands || [])[ctx.seat] || []).length;
      var ctrlStrong = 0, cs;
      for (cs = 0; cs < cards.length; cs++) {
        var cr2 = cards[cs].r;
        if (cr2 >= 16 || cr2 === level) ctrlStrong++;
      }
      if (myLeft > 16 && smallAfter >= 3 && ctrlStrong > 0 && !isBomb) {
        score -= 200 * ctrlStrong;
        tags.push('留着控制牌');
      }
      // ---- 点数溢价：能压住就行，别多花点数 ----
      // 坑：edCalc 里有个"压制代价高 → 能逼出大牌"的正分，把"我的牌大"当成"价值高"。
      // 实战账是：我多花 2 个点数、对方也多花 2 个点数，净收益 0，但我白白用掉一张大牌，
      // 还可能拆掉自己的对子（用户实测：该出 ♣10 压 9，却推荐 ♥Q，而 Q 本来是对子）。
      // 所以：跟着压牌时，超出"刚好能压住"的点数，每 1 点扣 rankPremium。
      // 基准用"我手上能压住这种牌型的最小点数"（ctx.minWin）：
      // 只有"明明有更便宜的同型牌却用了大的"才罚；唯一选择不罚。
      if (!ctx.isFirstOut && info && !isBomb && ctx.minWin &&
          ctx.minWin[info.type] !== undefined) {
        var extra = info.value - ctx.minWin[info.type];
        if (extra > 0) {
          score += extra * W.rankPremium;
          if (extra >= 2) tags.push('点数溢价');
        }
      }

      // ---- 逢人配绝不当单张、也不许只用来凑对子 ----
      // 万能牌能补炸弹/顺子/钢板，单独打出去、或者只跟一张散牌凑成对子，
      // 都是把全场最值钱的牌当废牌用。用户实测：一局里对家和上家都把红桃级牌当单张打了。
      // 例外：打出后手里没牌了（走完），那才是对的用法。
      var playedWild = (opt.cards || []).filter(function (c) { return C.isWild(c, level); });
      if (playedWild.length && info && handAfter.length > 0) {
        if (info.type === 'single') {
          score -= 4000;
          reasons.push('配牌：逢人配能补炸弹/顺子，单独当单张打出去等于废掉它');
          tags.push('配牌当单张');
        } else if (info.type === 'pair' && info.len === 2) {
          // 配牌 + 一张散牌凑对子：挡住对手没问题，但代价是一张万能牌。
          // 兜里还有别的对子可选时绝不该这么打，所以重罚（低于炸弹的价值）。
          score -= 1500;
          reasons.push('配牌：用逢人配去凑一个对子，不如留着补炸弹/顺子');
          tags.push('配牌凑对子');
        }
      }

      if (isBomb) {
        // 坑：原来写成 `hand.length <= 8` 也算紧急，于是残局（手里 5 个 2 + 两张散牌）
        // 甩炸弹不扣分，引擎就"先把炸弹当普通牌打掉"。
        // 紧急只应该是这两种：对手快走完了必须拦、或这一炸直接把牌走完。
        // 手里牌少**不是**紧急 —— 恰恰这时才最该把炸弹留着当回手牌。
        // 只有两种紧急：这一炸直接把牌走完，或对手快走完必须拦。
        // 别再放 `handAfter.length <= 3` —— 4 张炸弹打掉还剩 2 张散牌时它也判紧急，
        // 于是"炸弹先甩、散牌留在手里出不动"。专家判例库第 4 条抓到的就是这个。
        var urgent = (danger !== null && danger <= 5) || handAfter.length === 0;
        if (urgent) {
          reasons.push('战术：对手只剩 ' + (danger === null ? '-' : danger) + ' 张、或你已收官 → 现在动炸弹正是拦人的时候');
          tags.push('关键炸弹');
        } else {
          // 明显的中前期（自己 >12 张、对手都还 >8 张）要重罚：-520 压不住"少走一手"的收益
          var deepMid = (hand.length > 12 && (danger === null || danger > 8));
          score += deepMid ? -1500 : W.keepBomb;
          reasons.push('炸弹：中前期拿它出一手普通牌＝把最硬的底牌当废牌打，留着拦人更值');
          tags.push('浪费炸弹');
        }
      }

      // ---- 剩余控制力 ----
      var ctrlAfter = controlCards(handAfter, level);
      score += ctrlAfter * W.keepControl;
      if (ctrlAfter >= 2) reasons.push('结构：出完还留 ' + ctrlAfter + ' 张控制牌（王/大炸），节奏还在你手上');
      if (ctrlAfter === 0 && handAfter.length > 2) {
        reasons.push('失控：出完手上就没王没炸了 → 之后抢不回发牌权');
        tags.push('失去控制');
      }

      // ---- 谁打谁收：别顶队友，但**顺过要允许** ----
      // 用户纠正：不是所有"队友本墩最大"都不能压。
      // 队友领出的是一张小牌时，你拿自己不要的小牌跟掉一张（顺过），
      // 既减少自己手牌、又拿到发牌权，是净赚一手 —— 这时候罚 −520 是错的。
      // 只有这几种情况才算"顶自己人"：用大牌顶、拆掉自己的牌组、动逢人配、
      // 或者队友已经快走完（他去拿头游比我清一张牌值钱得多）。
      if (ctx.table.bestSeat >= 0 && ctx.table.bestSeat === partner && !partnerOut) {
        var cheapShed =
            !playedWild.length &&
            broken.length === 0 &&
            info.len <= 2 &&
            info.value <= 9 &&
            partnerSize > 3;
        if (cheapShed) {
          // 光"免罚"不够：过牌那边有个固定的 +420"让牌给队友"。
          // 量级要按"谁离走完更近"定 —— 我比队友牌少时，该抢着自己走（顺过并拿发牌权）；
          // 队友牌少时才该让他继续领。这两个档位是照着 420 那个基准定的，不是拍脑袋。
          score += (myLeft <= partnerSize ? 560 : 240);
          reasons.push('顺过：队友这手是小牌，你拿自己的小' + (C.TYPE_CN[info.type] || '') +
            '跟掉一张，既不顶人又清掉一张散牌');
          tags.push('顺过');
        } else {
          score += W.hitPartner;
          reasons.push('战术：本墩队友' + seatName(partner) + '已经最大，压下去是顶自己人（除非这手能直接走完）');

          // ---- 用户 2026-11-20：队友的墩 + 对手快走完 → 绝对不能炸
          // 用户原话：「我的下家是个小牌，当我对手出牌的时候能够大过我的下家的时候，我是不应该炸的」。
          // 机制：队友已经是本墩最大，危险的对手已经被他挡在门外；
          //       我一炸就把牌权从队友手里抢过来，还得重新领出，反而给对手制造出牌机会。
          // 所以这里给一记重罚（-520 压不住炸弹的结构收益，必须到 -6000 级别）。
          if (isBomb) {
            var dangerN = null;
            for (var dz = 0; dz < 4; dz++) {
              if (dz === ctx.seat || dz === partner) continue;
              var dn = (ctx.hands[dz] || []).length;
              if (dn > 0 && (dangerN === null || dn < dangerN)) dangerN = dn;
            }
            if (dangerN !== null && dangerN <= 2) {
              score -= 6000;
              reasons.push('战术：本墩队友' + seatName(partner) + '已经最大，对手里最少的还剩 ' +
                dangerN + ' 张 → 这一炸抢回牌权要重新领出，等于替对手解围，不该炸');
              tags.push('不炸队友的墩');
            }
          }
          tags.push('顶队友');
        }
      }

      // ---- 送牌给队友 ----
      if (!partnerOut) {
        var f = MIND.pPartnerBeat(M, info);
        if (ctx.isFirstOut) {
          // 队友越接近走完，"搭桥"越值钱：他只剩 5 张以内时，一手的价值接近
          // "直接把他送上岸"（双上/一三名 比 自己单独冲 多升 1~2 级）。
          score += f.prob * (partnerSize <= 5 ? 320 : (partnerSize <= 8 ? 220 : 80));
          if (f.prob > 0.55 && partnerSize <= 10) {
            reasons.push('送牌：队友' + seatName(partner) + '还剩 ' + partnerSize + ' 张，' +
            '你出的是【' + (C.TYPE_CN[info.type] || info.type) + '】' + (info.len || 1) + ' 张，' +
            '这个牌型他手里有就能接');
            tags.push('送牌给队友');
          }
        } else if (f.prob > 0.5 && ctx.table.bestSeat === ctx.seat) {
          reasons.push('送牌：你已经在场上最大，队友' + seatName(partner) + '还剩 ' +
            ((M.hands[partner] || []).length) + ' 张，这手他接得住就不用你再顶');
        }
      }

      // ---- 送对家走 / 带牌：对家快走完时，出什么牌由"他需要什么牌型"决定 ----
      var prun = edPartnerRun(M, info, ctx);
      score += prun.score;
      reasons = reasons.concat(prun.reasons);
      tags = tags.concat(prun.tags);

      // ---- 名次意识：双上 / 保二游（升 3 级 vs 升 1 级，比单手划算重要） ----
      var rk = edRankAware(M, info, ctx);
      score += rk.score;
      reasons = reasons.concat(rk.reasons);
      tags = tags.concat(rk.tags);

      // ---- 残局名次规划：先定"这局要拿几级"，再按目标调出牌 ----
      var pl = edPlan(M, info, ctx);
      score += pl.score;
      reasons = reasons.concat(pl.reasons);
      tags = tags.concat(pl.tags);

      // ---- 阻击：对手快走完 ----
      if (danger !== null && danger <= 2 && !(ctx.table.bestSeat === partner && !partnerOut)) {
        score += W.blockOpp * Math.max(0.4, info.len / 5);
        score += 140;
        reasons.push('废局：有对手只剩 ' + danger + ' 张，这手必须压住场面（对手剩 1 张时出多张越过他，剩 2 张优先出对子）');
        tags.push('阻击');
      }

      // ---- 算牌结论进分 ----
      score += (1 - prob) * 110;
      if (bd.bomb >= 0.25 && !isBomb) score += 45;        // 能逼出炸弹
      var liveSmall2 = 0, liveBig2 = 0;
      for (var lv = 0; lv < M.others.length; lv++) {
        var s4 = M.others[lv];
        if (M.passed.indexOf(s4) >= 0) continue;
        var n4 = (M.hands[s4] || []).length;
        if (n4 <= 0) continue;
        if (n4 > 10) liveBig2++; else liveSmall2++;
      }
      if (liveSmall2 > 0 || liveBig2 === 0) {
        // 用户明令（2026-10-18）："一定要摒弃用概念的方法和概率的方法来推荐出牌"。
        // 所以这里不再报"被压概率 xx%"，改成点名：谁还能压、用什么压、谁已经被读死。
        var stillCan = [], deadOnes = [];
        for (var zi = 0; zi < M.others.length; zi++) {
          var sz = M.others[zi];
          if (sz === teammateOf(ctx.seat)) continue;
          var nz = (M.hands[sz] || []).length;
          if (nz <= 0) continue;
          var liveZ = null;
          for (var li = 0; li < (bd.live || []).length; li++) if (bd.live[li].seat === sz) liveZ = bd.live[li];
          if (!liveZ) deadOnes.push(seatName(sz) + '（' + nz + ' 张）');
          else if (liveZ.same >= 0.02) stillCan.push(seatName(sz) + ' ' + nz + ' 张');
          else deadOnes.push(seatName(sz) + '（' + nz + ' 张）');
        }
        var line2 = '';
        if (stillCan.length) line2 = '算牌：还能用同型压你的只有 ' + stillCan.join('、');
        else line2 = '算牌：对手里没人还剩能压这一手的牌型';
        if (deadOnes.length) line2 += '；' + deadOnes.join('、') + ' 这一路已经断了';
        reasons.push(line2);
      } else {
        // 同样是"不许讲概念"：把"挑手数减得最多的"换成能核对的事实。
        var factTxt = '算牌：这手出完你剩 ' + (after && after.turns !== undefined ? after.turns : '?') + ' 手';
        var bigLeft = [];
        for (var bi2 = 0; bi2 < M.others.length; bi2++) {
          var sb = M.others[bi2];
          if (sb === teammateOf(ctx.seat)) continue;
          var nb = (M.hands[sb] || []).length;
          if (nb > 0 && nb <= 8) bigLeft.push(seatName(sb) + ' 只剩 ' + nb + ' 张');
        }
        if (bigLeft.length) factTxt += '；' + bigLeft.join('、') + '，别把发牌权白送';
        else factTxt += '，四家都还在十几张以上，这墩拼的是谁先把手数打少';
        reasons.push(factTxt);
        if (cost.tier >= 3) tags.push('压制代价高');
        else if (cost.tier <= 1) tags.push('容易被吃');
      }

      // ---- 读牌硬结论：确定性优先于概率 ----
      // 对手全被读死 → 这手出去必然收得回（"稳稳抢到出牌权"），这是比概率硬得多的依据。
      // 但**能直接走完时不算读牌**：牌局都要结束了，别的理由都不重要，
      // 不能让"这手能走完"被挤掉（早期版本挤掉过，run.js 直接挂一项）。
      var ins = { locks: [], risks: [], lines: [], lockAll: false,
                  mate: { state: 'unknown', left: 0, why: '' }, mateTakes: false };
      // ============================================================
      // 读牌结论：**只做证据展示，绝不参与打分**
      //
      // 踩过的坑（务必别重犯）：初版给 readLock 900 / readPartial 340 / feedMate 260 加分，
      // 镜像对局 A/B（800 配对、t 检验）直接 **-50.6%，t=-13.71**，把 AI 打废一半。
      // 原因：引擎**本来就有**"被压概率低就加分"这一项 —— `score += (1 - prob) * 110`，
      // 而 prob 在 mind.js 里已经通过 `passBlocked(...) × M.hold` 把读牌信息吃进去了。
      // 再加一份重权重 = 重复计分 + 淹没成本项 → 变成"对手被读死就甩大牌"，
      // 控制牌全白扔。
      //
      // 所以：readInsight 只负责把依据说清楚（理由文本 + 面板 .opt-read），
      // 排序交给原有的概率/成本模型，两者就都成立。
      // ============================================================
      if (after.turns > 0) {
      ins = readInsight(ctx, opt);
      if (ins.lockAll) {
        reasons.push('读牌：收牌权锁定 —— ' + ins.lines.join('；') + '。这手出去没人压得住');
      } else if (ins.locks.length) {
        reasons.push('读牌：' + ins.locks.length + ' 家被读死（' + ins.lines.slice(0, 2).join('；') +
          '），只剩 ' + ins.risks.map(function (r) { return seatName(r.seat) + '（' + r.left + ' 张）'; }).join('、') + ' 可能压');
      } else if (ins.risks.length) {
        // 注意前缀是「局势」不是「读牌」：这句话的信息量低（等于说"谁都可能压"），
        // 如果跟"锁定"共用「读牌」前缀，它会把「算牌：压制代价…甚至炸弹」这种
        // 真有用的理由挤出预算（实测 pass_decision_test 挂了这项）。
        // 抢不到预算就不显示 —— 反正面板上的 .opt-read 会单独渲染读牌结论。
        reasons.push('局势：都可能压 —— ' + ins.risks.map(function (r) { return seatName(r.seat) + ' ' + r.why; }).join('；'));
      }
      if (ins.mateTakes && ins.mate.left > 0 && ins.mate.left <= 5) {
        reasons.push('送对家走：队友剩 ' + ins.mate.left + ' 张（' + ins.mate.why + '），这手他接得住 → 送他走');
      } else if ((ins.mate.state === 'blocked' || ins.mate.state === 'passed') &&
                 ins.mate.left > 0 && ins.mate.left <= 5) {
        // 队友手里还有一大把牌就无所谓"接不接得住"，这句话只会占掉宝贵的两行预算。
        reasons.push('送对家走：这手队友接不了 —— ' + ins.mate.why);
      }
      opt.read = ins;
      // 中后段用"实战记录推算"来影响排序：被读死/锁定的那手给一点点加分。
      // ⚠️ 只敢给 22~45 分 —— 引擎打分尺度约 ±1000，曾经给 readLock 900 分，
      //    镜像对局直接 -50.6%（t=-13.71）。权重必须远小于竞争项差值。
      // 中后段才用读牌加分（开局三家都还有二十来张，读不出确定性，也就不该给分）。
      if (!(ctx.M && ctx.M.N > 70)) {
        score += ins.lockAll ? 45 : (ins.locks.length ? 22 * ins.locks.length : 0);
      }
      }

      // 理由精炼：首出只给 2 条（用户说首出别给那么多），跟牌最多 3 条
      reasons = pruneReasons(reasons, ctx.isFirstOut ? 2 : 3);

      return {
        score: score, reasons: reasons,
        tags: uniq(tags), prob: prob, read: ins,
        breakdown: bd, turnsAfter: after.turns, isPass: false, delta: saved,
        move: { cards: cards, info: info }
      };
    }

    /**
     * ⑨ 送对家走 / 带牌 —— 掼蛋里最吃技术的一块，也是用户点名要补的。
     *
     * 核心逻辑：对家快走完时，出什么牌不是看我自己，而是看**他需要什么牌型才能走**。
     * 掼蛋四人逆时针，我出牌后顺序是 下家①→对家②→上家③，所以对家必须有牌能压过
     * 当时的场上最大牌才走得掉。他剩几张，就决定了他最可能要什么：
     *   剩 1 张 → 只能走单张（也必须压过我的单张）
     *   剩 2 张 → 多半是对子
     *   剩 3 张 → 单张或对子（3 张 = 2+1 或 1+1+1 居多）
     * 所以：
     *   - 我拿发牌权且手上正好有那种牌型 → 给他搭桥（点数越小他越接得上）
     *   - 我准备出的牌型他根本接不上 → 等于把发牌权白送给对手
     *   - 他剩 1 张而我只想甩对子 → 该拆对子出单张送他
     *   - 他的牌明显比我少 → 分工：他走，我转守门（盯对手冲刺的人）
     */
    /**
     * 队友剩牌形状推断 —— 用户点名要补的一块。
     *   剩 1 张：只能是单张（这个没悬念）
     *   剩 2 张：必须靠**他过掉的牌**判断是一对还是两张单张，
     *            不能像旧版那样写死"多半是对子"。
     *
     * 只用可核实的记录（M.declined 是逐手回放出来的"谁过掉了什么要求"，
     * 带当时的剩牌数 left 和 soft 标记），不掺概率：
     *   - 他对【对子】过过牌、且当时手上就 2 张 → 他没有对子 ⇒ 是两张单张
     *   - 他给自己队友让牌（soft）不算数 —— 那种过牌不反映牌力
     *   - 没有反证 → 取"一对"，但理由里写明这是默认判断
     */
    function mateShape(M, partner, pn) {
      if (pn === 1) return { type: 'single', why: '只剩 1 张，只能是单张' };
      if (pn !== 2) return null;

      var d = (M.declined && M.declined[partner]) || [];
      var pairPass = null, singlePass = null;
      for (var i = 0; i < d.length; i++) {
        var x = d[i];
        if (x.soft) continue;                       // 给队友让牌，不反映牌力
        if (x.left !== 2) continue;                 // 只看"手上正好 2 张"时过的牌
        if (x.type === 'pair' && !pairPass) pairPass = x;
        if (x.type === 'single' && !singlePass) singlePass = x;
      }

      if (pairPass) {
        return {
          type: 'single',
          why: '他对 ' + rankText(pairPass.value) + ' 的对子过过牌、当时手上正好 2 张 → 他没有对子，是两张单张'
        };
      }
      if (singlePass) {
        return {
          type: 'pair',
          why: '他对单张过过牌、却没对过对子 → 那两张更像是一对'
        };
      }
      return { type: 'pair', why: '还没露出过形状，按一对准备（他没有对子过过牌）' };
    }

    function edPartnerRun(M, info, ctx) {
      var out = [], tags = [], score = 0;
      var partner = teammateOf(ctx.seat);
      if (ctx.finished.indexOf(partner) >= 0) return { reasons: out, tags: tags, score: 0 };

      var pn = (M.hands[partner] || []).length;
      var myN = (M.hands[ctx.seat] || []).length;
      if (pn <= 0) return { reasons: out, tags: tags, score: 0 };

      var t = info.type;
      var isFirst = !!ctx.isFirstOut;
      var tCn = C.TYPE_CN[t] || t;

      // ---- 对家进入射程（1~3 张）：他要什么，我出什么 ----
      if (pn <= 3) {
        // 剩 2 张时必须推断形状（一对 / 两张单张），不再写死"对子"
        var shape = mateShape(M, partner, pn);
        var want = shape ? shape.type : 'single';
        var wantCn = pn === 1 ? '单张'
          : (pn === 2 ? (want === 'pair' ? '对子' : '两张单张') : '单张或对子');
        var fits = (t === want) || (pn === 3 && (t === 'single' || t === 'pair'));

        if (isFirst) {
          if (fits) {
            var small = info.value <= 10;          // 点数不大，队友才压得动
            score += small ? 320 : 40;
            out.push('送对家走：队友' + seatName(partner) + '只剩 ' + pn + ' 张，要走就得靠' + wantCn +
              (shape && pn === 2 ? '（' + shape.why + '）' : '') +
              '。你这手正好是' + tCn + (small
                ? '且点数不大 → 优先把它打给他搭桥，比你自己冲更划算'
                : '，但这手点数偏大、队友很可能接不上 → 换更小的同型牌送更好'));
            tags.push('送对家走');
          } else {
            score -= 140;
            out.push('送对家走：队友只剩 ' + pn + ' 张、需要的是' + wantCn + '，你出' + tCn +
              '他永远接不上 → 等于把发牌权白送给对手');
            tags.push('没送到点上');
          }
        }

        // 对家报单而我在甩多张：提醒拆牌
        if (pn === 1 && t !== 'single' && t !== 'joker_bomb' && myN <= 14) {
          score -= 90;
          out.push('送对家走：队友已经报单，你出' + tCn + '他接不上 → 该拆对子/拆三张出一个单张把他送出去');
          tags.push('该拆单送对家');
        }
      } else if (pn <= 6 && isFirst) {
        // 对家 4~6 张：还没进射程，但给他留着好走的牌型
        if (t === 'single' && info.value <= 8) {
          score += 70;
          out.push('送对家走：队友剩 ' + pn + ' 张、还没进射程，你用小单张探路，' +
            '队友接得上就能顺手减张；接不上也不亏大牌');
          tags.push('小单探路');
        }
      }

      // ---- 队友报单/报双 但我没发牌权：得先把牌权抢回来，才谈得上送 ----
      // 用户点名要的"想办法上手，再给对家送小单张"。
      // 旧版只有 isFirst（我本来就领出）才考虑送牌，队友快走完、本墩却被对手压着
      // 时完全没有激励 —— 于是引擎会心安理得地过牌，把队友晾在那儿。
      if (!isFirst && info && pn <= 2 && ctx.table &&
          ctx.table.bestSeat !== undefined && ctx.table.bestSeat >= 0) {
        var holder = ctx.table.bestSeat;
        var oppHolds = (holder !== partner && holder !== ctx.seat);
        if (oppHolds) {
          score += 240;
          out.push('抢权：队友只剩 ' + pn + ' 张，这墩被' + seatName(holder) +
            '压着 → 你这手压下去就拿到发牌权，下一手直接送他走');
          tags.push('抢权送队友');
        }
      }

      // ---- 分工：对家明显比我少 → 他走，我守门 ----
      if (pn + 4 <= myN && pn <= 9 && !isFirst) {
        score += 110;
        out.push('分工：队友剩 ' + pn + ' 张、你还有 ' + myN + ' 张 → 这墩以「让他走」为主，' +
          '你的角色是守住对手里冲刺的那个人，别去压队友');
        tags.push('让队友走');
      }

      return { reasons: out, tags: tags, score: score };
    }

    /**
     * ⑩ 名次意识（双上 / 保二游）—— 按 engine 的升级规则：
     *     头游队的同伴拿二游 = 双上 = 升 3 级；拿三游 = 一三名 = 升 2 级；末游 = 一四名 = 升 1 级。
     *   所以"谁先走完"比"这手划不划算"重要得多：对家一旦头游，我拿二游就是本局最大的
     *   单次收益（3 级），这时候省大牌、保炸弹都是错的，名次比一张牌值钱。
     *   反过来对手头游后，我争二游还能拿一三名（2 级），也不能躺平。
     */
    /**
     * ⑪ 残局名次规划 —— 用户点名要的最后一块：
     *   「争二游，还是保三四游、只保一四游、或一三游，损失最小化、收益最大化」
     *
     * 关键：升级数由**队伍两个人的名次组合**决定，不是我一个人走得多快：
     *   双上（我+队友一二游）= 3 级｜一三名 = 2 级｜一四名 = 1 级
     * 所以在没人走完、或只走完一个的时候，必须先定"这局的目标"，再按目标调出牌：
     *   - 队友最快        → 目标双上：他去头游，我保住二游（该抢就抢，抢到才能送他）
     *   - 我最快          → 目标双上：我冲头游，队友争二游
     *   - 对手最快        → 目标降级：先阻击，最差也要一三名（2 级），不能滑到一四名（1 级）
     *
     * 只在残局生效 —— 全桌都还有十几张时定名次没意义，反而干扰前中期打法。
     */
    function edPlan(M, info, ctx) {
      var out = [], tags = [], score = 0;
      var partner = teammateOf(ctx.seat);
      var fin = ctx.finished || [];
      if (fin.length >= 2) return { reasons: out, tags: tags, score: 0 };   // 名次已基本定死
      if (ctx.seat === undefined || !M.hands) return { reasons: out, tags: tags, score: 0 };

      var myN = (M.hands[ctx.seat] || []).length;
      var pN = (M.hands[partner] || []).length;
      if (pN === 0 || myN === 0) return { reasons: out, tags: tags, score: 0 };

      var oMin = 99, oSeat = -1;
      for (var i = 0; i < M.others.length; i++) {
        var s0 = M.others[i], n0 = (M.hands[s0] || []).length;
        if (n0 > 0 && n0 < oMin) { oMin = n0; oSeat = s0; }
      }
      if (oMin === 99) return { reasons: out, tags: tags, score: 0 };

      // 没进残局就不规划
      if (!(myN <= 8 || pN <= 5 || oMin <= 5)) return { reasons: out, tags: tags, score: 0 };

      var clue = '你 ' + myN + '｜队友 ' + pN + '｜' + seatName(oSeat) + ' ' + oMin;

      if (pN <= myN && pN <= oMin) {
        // 队友最快 → 他头游，我保二游 = 双上 3 级
        tags.push('目标双上');
        if (!ctx.isFirstOut) score += 120;      // 抢到发牌权才送得出去
        out.push('名次：' + clue + ' → 队友最快，目标【双上】3 级：他冲头游，你保二游');
      } else if (myN <= pN && myN <= oMin) {
        // 我最快 → 我冲头游，队友争二游 = 双上 3 级
        tags.push('我冲头游');
        score += info.len * 8;
        out.push('名次：' + clue + ' → 你最快，你冲【头游】，队友去争二游，合起来还是双上 3 级');
      } else {
        // 对手最快 → 阻击，最差保一三名 2 级
        tags.push('阻击保一三');
        if (oMin <= 5) score += 160;
        out.push('名次：' + clue + ' → ' + seatName(oSeat) + '最快，先【阻击】，最差也要一三名（2 级）');
      }
      return { reasons: out, tags: tags, score: score };
    }

    function edRankAware(M, info, ctx) {
      var out = [], tags = [], score = 0;
      var partner = teammateOf(ctx.seat);
      var fin = ctx.finished || [];
      if (ctx.seat === undefined || !M.hands) return { reasons: out, tags: tags, score: 0 };

      // 场上最快走完的对手还剩几张（决定"拦不拦得住"的紧迫度）
      var dmin = null;
      for (var i = 0; i < M.others.length; i++) {
        var s = M.others[i], n = (M.hands[s] || []).length;
        if (n > 0 && (dmin === null || n < dmin)) dmin = n;
      }

      var partnerHead = fin.length > 0 && fin[0] === partner;
      var oppHead = fin.length > 0 && fin[0] !== partner && fin[0] !== ctx.seat;

      if (partnerHead) {
        // 对家已头游：我拿二游 = 双上（升 3 级）
        score += info.len * 30;                      // 走得越多越接近"保二游"
        if (dmin !== null && dmin <= 6) {
          score += 280;
          out.push('名次：队友已经头游了！你只要拿二游就是【双上】、直接升 3 级 —— ' +
            '现在对手只剩 ' + dmin + ' 张，这墩别省牌：该压就压、该炸就炸，' +
            '名次比省一张牌值钱得多');
          tags.push('保二游冲双上');
        } else {
          out.push('名次：队友已经头游，你现在唯一目标是【保住二游拿双上】（升 3 级）→ ' +
            '优先选能让自己更快走完的打法，大牌该用就用');
          tags.push('保二游');
        }
      } else if (oppHead) {
        // 对手已头游：我或对家争二游 = 一三名（升 2 级）
        if (dmin !== null && dmin <= 5) {
          score += 190;
          out.push('名次：对手已经头游，你争二游还能拿【一三名】（升 2 级）→ ' +
            '对手只剩 ' + dmin + ' 张，必须阻击，不能让对手再顺走二游');
          tags.push('争二游');
        } else if (fin.length === 1) {
          score += info.len * 16;
          out.push('名次：对手拿了头游，你的目标是抢二游（一三名升 2 级）→ ' +
            '以自己尽快走完为优先，别再一味省牌');
          tags.push('争二游');
        }
      }

      return { reasons: out, tags: tags, score: score };
    }

    function partnerLeading2(ctx, partner) {
      return ctx.table.bestSeat === partner && ctx.finished.indexOf(partner) < 0;
    }
    function minArr(a) { var m = null; for (var i = 0; i < a.length; i++) if (m === null || a[i] < m) m = a[i]; return m; }
    function seatName(s) { return ['你', '下家①', '对家②', '上家③'][s]; }
    function rankText(r) { return C.RANK_CN[r] || String(r); }

    /** before 里被这手牌拆散的牌组 */
    function brokenGroups(before, after) {
      var out = [];
      var afterSig = {};
      for (var i = 0; i < after.groups.length; i++) afterSig[sigOf(after.groups[i])] = 1;
      for (var j = 0; j < before.groups.length; j++) {
        var g = before.groups[j];
        var cards = g.fhCards || g.cards;
        // 坑：原来写成 `cards.length >= 4` 就跳过，于是钢板(6张)、连对(4-6张)、顺子(5张)
        // 全被当成"炸弹另行处理"，拆它们一分不罚 —— 1160 行那几条拆牌惩罚永远轮不到。
        // 用户实测：为了打出一对 6，把整个钢板 555666 拆了，引擎毫无反应。
        // 只有真炸弹（含同花顺）才在这里跳过，它们由 breakBomb 单独处理。
        var isBombGroup = (g.type === 'bomb' || g.type === 'joker_bomb' || g.type === 'flush_straight');
        if (isBombGroup && cards.length >= 4) continue;
        if (g.type === 'single') continue;
        if (!afterSig[sigOf(g)]) out.push(g);
      }
      return out;
    }
    function sigOf(g) { return g.type + ':' + g.ranks.slice().sort().join('-'); }

    // ============================================================
    // 四、对外主入口：给建议 + 排名
    // ============================================================

    /**
     * @param state { level, hands, seat, turn, table:{bestSeat,bestMove}, finished, played, isFirstOut }
     * @returns { options:[{rank, option, eval, title, reasons, prob, score, normalized}], best }
     */
    function uniq(a) {
      var out = [], seen = {};
      for (var i = 0; i < (a || []).length; i++) { if (!seen[a[i]]) { seen[a[i]] = 1; out.push(a[i]); } }
      return out;
    }

    function suggest(state, limit, opts) {
      limit = limit || 3;
      opts = opts || {};
      var level = state.level;
      var seat = state.seat;
      var hand = state.hands[seat];
      var reqInfo = state.table && state.table.bestMove ? state.table.bestMove.info : null;

      // 首出（没人出过牌）时可选牌型很多，一口气堆三个方案反而看不过来 ——
      // 用户要求首出少给建议，只留最优的两个。
      if (!reqInfo && limit > 2) limit = 2;

      var cands = candidates(hand, level, reqInfo ? { info: reqInfo } : null);

      // 过牌也是候选（跟牌时才有意义）
      var pool = [];
      if (reqInfo) pool.push({ pass: true });
      for (var i = 0; i < cands.length; i++) pool.push(cands[i]);

      // 未见的牌（估算用）
      var seenIds = {};
      for (var s = 0; s < 4; s++) {
        if (s === seat) continue;
        var h = state.hands[s] || [];
        for (var k = 0; k < h.length; k++) seenIds[h[k].id] = 1;
      }
      var played = state.played || [];
      for (var p = 0; p < played.length; p++) seenIds[played[p].id] = 1;
      var unseen = [];
      var deck = C.makeDeck();
      for (var d = 0; d < deck.length; d++) if (!seenIds[deck[d].id]) unseen.push(deck[d]);

      var M = MIND.build(state);           // 记牌 + 读牌 + 算牌 的牌局记忆
      // 每种牌型"我能压住的最小点数" —— 点数溢价的正确基准。
      // 用 reqInfo.value 当基准是错的：如果手里只有一种能压的牌（比如只剩对子 K 能压对子 9），
      // 那多出来的点数是必然的，不该罚。
      var minWin = {};
      for (var mw = 0; mw < cands.length; mw++) {
        var ci = cands[mw].info;
        if (!ci || !ci.type) continue;
        if (minWin[ci.type] === undefined || ci.value < minWin[ci.type]) minWin[ci.type] = ci.value;
      }

      // ---- 三家定位：按公开牌力计算法给每家算牌力，分出主攻 / 攻守兼备 / 助攻 ----
      // 真实牌局里主攻手抢上游、助攻手保对家，两种打法完全不同。
      // 之前三家共用一套参数，所以三家的出牌一模一样、没有真人感。
      // 牌力分档依据：≥8 超强主攻｜5~7 强·攻守兼备｜2~4 中弱助攻｜≤1 超弱末游保对家
      // 阈值按实测分布校准：160 手样本牌力均值 1.43、区间 -5 ~ 8。
      // 若按教材的 ≥8 才算主攻，只有 0.6% 的手牌能当主攻、89% 全挤进助攻/末游，
      // 等于三家全保守 —— 比不分角色更假。这里改成按四分位分档。
      var roleOf = function (n) {
        if (n >= 3.5) return 'lead';
        if (n >= 2) return 'balanced';
        if (n >= 0.5) return 'assist';
        return 'weak';
      };
      var powers = [0, 0, 0, 0];
      var roles = ['balanced', 'balanced', 'balanced', 'balanced'];
      for (var rz = 0; rz < 4; rz++) {
        try {
          var hr = handReport(state.hands[rz] || [], level);
          powers[rz] = hr.score;
          roles[rz] = roleOf(hr.score);
        } catch (e) { /* 算不出就用默认攻守兼备 */ }
      }

      var ctx = {
        hand: hand, level: level, seat: seat, table: state.table || {},
        hands: state.hands, finished: state.finished || [],
        unseen: unseen, isFirstOut: !reqInfo, M: M, minWin: minWin,
        role: roles[seat], partnerRole: roles[(seat + 2) % 4],
        powers: powers, roles: roles
      };

      var evaluated = [];
      for (var q = 0; q < pool.length; q++) {
        var ev = evaluate(pool[q], ctx);
        evaluated.push({ option: pool[q], eval: ev });
      }
      evaluated.sort(function (a, b) { return b.eval.score - a.eval.score; });

      // ---------- 蒙特卡洛推演：直接算"这手让我方升几级" ----------
      var mcInfo = null;
      (function runMC() {
        if (opts.mc === false) return;
        if (!SOLVER || !SOLVER.evaluate || !SOLVER.quickMove) return;
        var myN = hand.length;
        var minOppN = 99, totalLeft = 0;
        for (var i = 0; i < 4; i++) {
          var nn = (state.hands[i] || []).length;
          totalLeft += nn;
          if (i === seat || i === (seat + 2) % 4) continue;
          if (nn < minOppN) minOppN = nn;
        }
        var endgame = (myN <= 12 || minOppN <= 10);
        // 用户明确要求：「刚出牌的时候不用推演，也不用用概率」。
        // 开局（三家合计还剩 70 张以上）**直接不跑推演** —— 既省时间，也不给玩家看概率。
        // 中局/残局推演是实测有效的（tests/bench2.js：推演版队伍升级 +90%），所以只在后期跑。
        if (!endgame && totalLeft > 70) return;
        var trials = opts.trials || (endgame ? 140 : (totalLeft > 50 ? 36 : 72));
        var budget = opts.budgetMs || (endgame ? 420 : 320);
        var pool = evaluated.slice(0, 5);
        if (!pool.length) return;
        var stats = SOLVER.evaluate(state, M, pool.map(function (x) { return x.option; }), {
          trials: trials, style: 'normal',
          moveFn: SOLVER.quickMove,                       // 快策略：0.02ms/次推演
          budgetMs: budget, seed: opts.seed || (Date.now() % 100000)
        });
        var best = 0, sum = 0, n = 0, done = 0;
        for (var k = 0; k < stats.length; k++) {
          if (stats[k].step > best) best = stats[k].step;
          sum += stats[k].step; n++;
          if (stats[k].trials > done) done = stats[k].trials;
        }
        var avg = n ? sum / n : 0;
        // 置信度：抽样次数不够就不许覆盖启发式（避免用噪声做决定）
        var conf = Math.max(0, Math.min(1, done / 60));
        for (var j = 0; j < stats.length; j++) {
          var st = stats[j];
          pool[j].eval.mc = st;
          var delta = st.step - avg;
          pool[j].eval.score += delta * 620 * conf;
          // 用户要的是「通过三家实际出牌推算」，不是「抽样 N 次的概率」——
          // 所以推演**不再写进理由**，只留一个紧凑的等级徽标（面板上那个"推演 1.5级"）。
          // 用户明令：摒弃概率方法。蒙特卡洛推演结果不再作为标签出现在方案卡上。
          // （推演本身仍参与打分，只是不往用户脸上糊一个概率数字。）
        }
        mcInfo = { trials: trials, done: done, pool: pool.length, avg: avg, conf: conf };
      })();

      // 蒙特卡洛改过分后重排
      evaluated.sort(function (x, y) { return y.eval.score - x.eval.score; });

      // 归一化到 0~100 作为"推荐指数"
      var top = evaluated.length ? evaluated[0].eval.score : 0;
      var bottom = evaluated.length ? evaluated[evaluated.length - 1].eval.score : 0;
      var span = Math.max(1, top - bottom);
      for (var e = 0; e < evaluated.length; e++) {
        evaluated[e].normalized = Math.round(55 + 45 * (evaluated[e].eval.score - bottom) / span);
      }

      // 过滤：过牌常常分低，但必须保留在榜上（它是合法选择）
      var top3 = evaluated.slice(0, limit);

      return {
        // 阶段：界面据此决定要不要显示"被压概率"这类概率标签
        // （用户：「刚出牌的时候不用推演，也不用用概率」）
        phase: phaseOf(ctx).phase,
        all: evaluated,
        // 局面推算：各家手上还可能有什么牌（全局一次，不重复塞进每个方案里）
        readout: edOpponents(M, null, ctx),
        options: top3.map(function (it, idx) {
          return {
            rank: idx + 1,
            option: it.option,
            isPass: !!it.option.pass,
            title: it.option.pass ? '不要（过牌）' : describeOption(it.option, level),
            reasons: it.eval.reasons,
            tags: it.eval.tags,
            prob: it.eval.prob,
            read: it.eval.read || null,          // 读牌结论：面板要显示（之前漏带，界面拿不到）
            breakdown: it.eval.breakdown || null,
            mc: it.eval.mc || null,
            turnsAfter: it.eval.turnsAfter,
            score: Math.round(it.eval.score),
            normalized: it.normalized
          };
        }),
        best: evaluated.length ? evaluated[0] : null
      };
    }

    function describeOption(opt, level) {
      var info = opt.info;
      var t = C.TYPE_CN[info.type] || info.type;
      // 用户要求："直写，比如顺子就行""只放一排"。
      // 原来这里把整手牌面（♠10 ♣10 ♦10 ♠9 ♣9 ♣9）全铺出来，右栏只有 191px 宽，
      // 必然折成两排、还把牌面撑出面板。现在只写牌型 + 一个由小到大的点数范围：
      //   对子 K → 出【对子】K     顺子 3-7 → 出【顺子】3–7     钢板 → 出【钢板】9–10
      var cs = opt.cards || [];
      // 逢人配（红心级牌）的**牌面值**不是它在这手里的**点数**：
      // ♥2 当 Q 用去凑三连对 QQKKAA 时，标题必须写 Q–A，不能写 2–A。
      // 所以算范围时把逢人配排除掉；整手全是逢人配才退回牌面值。
      var nonWild = [];
      for (var wi = 0; wi < cs.length; wi++) {
        if (cs[wi] && !C.isWild(cs[wi], level)) nonWild.push(cs[wi]);
      }
      var pick = nonWild.length ? nonWild : cs;
      var lo = null, hi = null;
      for (var i = 0; i < pick.length; i++) {
        var v = pick[i] && pick[i].r;
        if (typeof v !== 'number') continue;
        if (lo === null || v < lo) lo = v;
        if (hi === null || v > hi) hi = v;
      }
      var range = '';
      if (lo !== null) {
        var cn = function (r) { return C.RANK_CN[r] || String(r); };
        range = (hi === lo) ? cn(lo) : (cn(lo) + '–' + cn(hi));
      }
      return '出【' + t + '】' + range;
    }

    /** 玩家实际出的牌 vs AI 建议的对照评语 */
    function review(playerOption, aiResult, level) {
      if (!aiResult || !aiResult.options.length) return null;
      var best = aiResult.options[0];
      var same = false;
      if (playerOption.pass && best.isPass) same = true;
      else if (!playerOption.pass && !best.isPass) {
        var a = playerOption.info, b = best.option.info;
        same = a && b && a.type === b.type && a.value === b.value && a.len === b.len;
      }
      if (same) return { same: true, text: '这一步和最优方案一致，出得漂亮。' };
      // playerOption.info 可能缺失：出完最后一手牌直接结束本局时，engine.play() 返回的是
      // endRound() 的结果，里面没有 info。以前这里直接取 .type 会抛 TypeError，
      // 而异常发生在 advance() 之前 → 本局结算画面永远出不来，整局看着像卡死。
      var pi = playerOption.info || null;
      var rank = null;
      for (var i = 0; i < aiResult.options.length; i++) {
        var o = aiResult.options[i];
        if (playerOption.pass && o.isPass) { rank = i + 1; break; }
        if (!playerOption.pass && !o.isPass && pi && o.option.info &&
            o.option.info.type === pi.type &&
            o.option.info.value === pi.value && o.option.info.len === pi.len) { rank = i + 1; break; }
      }
      return {
        same: false,
        text: rank
          ? '你选的这手在候选里排第 ' + rank + '，最优方案是：' + best.title + '。'
          : '你选的这手不在推荐榜前列，最优方案是：' + best.title + '。',
        bestTitle: best.title,
        bestReasons: best.reasons
      };
    }

    // ============================================================
    // 五、AI 走子（电脑玩家用，带性格强度）
    // ============================================================

    var STYLE = {
      // keepBomb = "珍惜炸弹"的概率。easy 原来是 0.25 —— 等于 75% 的时候乱甩炸弹/同花顺，
      // 用户实测看到「上家拿同花顺去压一张单 7」，直说"现实中不太现实"。
      // 教学向的"弱"应该体现在选牌质量上，而不是打出业余选手都不会做的蠢牌。
      easy:   { noise: 260, mistake: 0.30, keepBomb: 0.45 },
      normal: { noise: 120, mistake: 0.14, keepBomb: 0.55 },
      hard:   { noise: 45,  mistake: 0.05, keepBomb: 0.80 },
      master: { noise: 8,   mistake: 0.01, keepBomb: 0.94 }
    };

    function aiMove(state, style, rand, opts) {
      rand = rand || Math.random;
      var st = STYLE[style] || STYLE.normal;
      opts = opts || {};
      if (opts.mc === undefined) opts.mc = false;   // AI 对手默认不跑推演（太贵）；'auto' = 只在残局/中局跑
      var res = suggest(state, 99, opts);
      if (!res.all.length) return { pass: true };

      // 炸弹保留策略
      var pool = res.all.filter(function (it) {
        if (it.option.pass || !R.isBombMove(it.option.info)) return true;
        var oppDanger = false;
        for (var i = 0; i < 4; i++) {
          if (i === state.seat || i === (state.seat + 2) % 4) continue;
          if ((state.hands[i] || []).length <= 2) oppDanger = true;
        }
        if (oppDanger) return true;
        return rand() > st.keepBomb;
      });
      if (!pool.length) pool = res.all;

      // ---- 炸弹永不首出（硬规则，不是软打分）----
      // 用户实测：第 1 墩上家直接甩 6 张炸弹（3333 33），现实中没人这么打。
      // 软惩罚 W.keepBomb(-520) 压不住"一手甩 6 张"的结构收益（turns 每次 120），
      // 所以必须硬剔除：只要不是残局（对手都还 >5 张、自己还 >8 张），首出炸弹不许进候选。
      var oppMinB = 99;
      for (var bi = 0; bi < 4; bi++) {
        if (bi === state.seat || bi === (state.seat + 2) % 4) continue;
        var nb = (state.hands[bi] || []).length;
        if (nb > 0 && nb < oppMinB) oppMinB = nb;
      }
      var isLeadNow = !(state.table && state.table.bestMove && state.table.bestMove.cards
                        && state.table.bestMove.cards.length);
      // 天王炸 / 大炸弹不许在早中期随手甩：手上 >12 张、对手也都还 >8 张时，
      // 4 张王去压一个 KKKK 是纯浪费（用户实测截图：对家 19 张就烧了天王炸）。
      var myCountB = (state.hands[state.seat] || []).length;
      if (false) {  // A/B 关闭：天王炸/大炸不早甩
        var bigBomb = pool.filter(function (it) {
          if (it.option.pass) return true;
          var ii = it.option.info;
          if (!R.isBombMove(ii)) return true;
          var cards = it.option.cards || [];
          var jokers = 0;
          for (var ci = 0; ci < cards.length; ci++) { if (cards[ci].r >= 15) jokers++; }
          if (jokers >= 2) return false;          // 天王炸：早中期一律不甩
          if (cards.length >= 6 && oppMinB > 12) return false;  // 6 张以上大炸同理
          return true;
        });
        if (bigBomb.length) pool = bigBomb;
      }

      if (false) {  // A/B 关闭：炸弹永不首出
        var noLeadBomb = pool.filter(function (it) {
          return it.option.pass || !R.isBombMove(it.option.info);
        });
        if (noLeadBomb.length) pool = noLeadBomb;
      }

      // ---- 不拿王 / 炸弹 / 同花顺 去压小牌（硬规则）----
      // 用户实测两例：① 下家领出单张，对家直接同花顺压；② 下家出小对子，对家一对王压。
      // 现实中没人这么打 —— 单张/小对子用中牌就够，王和炸弹是用来抢发牌权和压大牌的。
      // 只在"这墩是小牌（单张或对子且点数≤8）"且"不是残局（对手都还>5张）"时触发，
      // 并且只在**还有更便宜的选择**时才剔除，避免把唯一能走的牌也删掉。
      var bmNow = state.table && state.table.bestMove;
      var trickVal = (bmNow && bmNow.info) ? (bmNow.info.value || 0) : 0;
      var trickLen = (bmNow && bmNow.info) ? (bmNow.info.len || 0) : 0;
      var lowTrick = bmNow && bmNow.info && (trickLen === 1 || trickLen === 2) && trickVal <= 8;
      if (false) {  // A/B 关闭：不拿王/炸弹压小牌
        var cheapPool = pool.filter(function (it) {
          if (it.option.pass) return true;
          var cc = it.option.cards || [];
          for (var k = 0; k < cc.length; k++) {
            if (cc[k].r >= 14) return false;                 // 王（含一对王、王炸）
            if ((cc[k].r === 13) && state.level) return false; // 级牌也留着
          }
          if (R.isBombMove(it.option.info)) return false;     // 炸弹 / 同花顺
          return true;
        });
        if (cheapPool.length) pool = cheapPool;
      }

      // ---- 不顶队友（硬规则，不是软打分）----
      // 本墩最大是队友出的 → 默认让他收，自己不压。
      // 为什么必须是硬规则：软惩罚（W.hitPartner = -520）压不过"一手甩 6 张"的收益
      // （winNow 是 100000、每少一手 120）—— 实测每副仍会出现约 0.9 次"白扔牌压队友"。
      // 唯一例外：这一手能让我直接走完（自己先上岸对团队是好事），这时候照出。
      var myHand = state.hands[state.seat] || [];
      var mateSeat = (state.seat + 2) % 4;
      if (state.table && state.table.bestMove && state.table.bestSeat === mateSeat) {
        var fin = [], yieldPool = [];
        for (var pi = 0; pi < pool.length; pi++) {
          var pit = pool[pi];
          if (pit.option.pass) yieldPool.push(pit);
          else if (pit.option.cards && pit.option.cards.length === myHand.length) fin.push(pit);
        }
        if (fin.length) pool = fin.concat(yieldPool);
        else if (yieldPool.length) pool = yieldPool;
      }

      // 按分数加噪声
      var scored = pool.map(function (it) {
        return { it: it, s: it.eval.score + (rand() - 0.5) * st.noise };
      });
      scored.sort(function (a, b) { return b.s - a.s; });
      var bestIt = scored[0].it;
      var pick = bestIt;
      // 难度里的"故意犯错"是把第 1 名换成第 2 名 —— 但**走人那一手绝不能换**。
      // 用户实测：对家只剩一张 6，桌上单 5，它居然不出（第 2 名是"过牌"），
      // 白送一游。一把出完 = 直接升游，任何难度都不许拿它当犯错代价。
      var bestGoesOut = !!(bestIt.option && bestIt.option.cards &&
        myHand && bestIt.option.cards.length === myHand.length);
      // 同理：队友只剩 1 张、能接住就走时也要放行（那是"送队友走"，不是犯错范围）
      if (!bestGoesOut && rand() < st.mistake && scored.length > 1) {
        // 用户实测：队友本墩最大、对手只剩 1~2 张时，AI 还是会炸 —— 因为「故意犯错」
        // 直接取排名第二的方案，绕开了打分，-6000 的惩罚罚不到它。
        // 规定：犯错只能换成「非炸弹」的次优方案，炸弹绝不能拿来当犯错的代价。
        var altPick = null;
        for (var mi = 1; mi < scored.length; mi++) {
          var cand = scored[mi].it;
          if (!cand || !cand.option) continue;
          if (cand.option.info && R.isBombMove(cand.option.info)) continue;
          altPick = cand;
          break;
        }
        if (altPick) pick = altPick;
      }
      return pick.option;
    }

    /** 给界面用的"记牌面板"：每张牌的去向 + 各家残局结构推断 */
    function explain(state) {
      var M = MIND.build(state);
      var partner = (state.seat + 2) % 4;
      var seats = [];
      for (var s = 0; s < 4; s++) {
        if (s === state.seat) continue;
        var n = (state.hands[s] || []).length;
        seats.push({
          seat: s, name: seatName(s), size: n,
          teammate: (s === partner),
          out: (state.finished || []).indexOf(s) >= 0,
          passed: M.passed.indexOf(s) >= 0,
          guess: MIND.structGuess(n)
        });
      }
      return {
        memory: MIND.report(M),
        keys: MIND.keyReport(M),
        dead: MIND.deadRanks(M),
        seats: seats,
        wildLeft: M.w,
        unseen: M.N,
        level: M.level
      };
    }


    // ============================================================
    // 组牌强度评分 + 理牌理由（按**通用牌力计算法**，不自己编分数）
    // ============================================================
    /**
     * 依据：美篇《掼蛋组牌》「牌力计算法」（掼蛋圈通用的打分口径）
     *   ① 四个头登基牌以上的炸弹（4 张级牌 / 5 头以上 / 同花顺）  +3
     *   ② 四个头但不是登基牌的炸弹                            +2
     *   ③ 登基牌（大王 / 对级牌 / 10-A 顺子 / 登基三带二 / 木板 / 钢板） +1
     *   ④ 赘牌：需要出牌权才打得出去的牌                      −1
     *      （2-6 以下的顺子、444 以下的三带二、小于 6 的对子、小于 10 的单张）
     *   ⑤ 能顺走的牌                                          0
     *   ⑥ 能拿到发牌权（首发/最大牌型）                        +1
     * 定位：≥8 超强主攻｜5~7 强、攻守兼备｜2~4 中弱助攻｜≤1 超弱末游
     *
     * 组牌第一原则（美篇原文）：「炸弹越多越好，单牌越少越好」，且优先「单牌越少越好」。
     * 逢人配通用用法（yd166《掼蛋技法》）：
     *   优先组同花顺 → 小牌杂牌多时配顺子/连对/钢板 → 和三张配炸、小炸配大炸 → 最后才配对子。
     */
    function groupPoints(g, cs, level) {
      var t = g.type, n = cs.length, why = '', pts = 0;
      var isFlush = (t === 'flush_straight');
      var isBomb = (t === 'bomb' || t === 'joker_bomb' || isFlush);
      var ranks = cs.map(function (c) { return c.r; });
      var maxR = Math.max.apply(null, ranks);
      var minR = Math.min.apply(null, ranks);

      if (isBomb) {
        // 登基牌以上：4 张级牌 / 5 头以上 / 同花顺
        var allLevel = cs.every(function (c) { return c.r === level || C.isWild(c, level); });
        if (n >= 5 || isFlush || allLevel) { pts = 3; why = '四头登基牌以上炸弹'; }
        else { pts = 2; why = '普通四头炸'; }
        return { pts: pts, why: why, bomb: true };
      }

      // 登基牌 +1
      var isTop = false, topWhy = '';
      if (t === 'single' && maxR >= 16) { isTop = true; topWhy = '单张大王的登基牌'; }
      else if (t === 'pair' && cs.every(function (c) { return c.r === level || C.isWild(c, level); })) { isTop = true; topWhy = '对级牌的登基牌'; }
      else if (t === 'straight' && maxR === 14) { isTop = true; topWhy = '10-A 顺子（登基）'; }
      else if (t === 'plate' || t === 'tube') { isTop = true; topWhy = (C.TYPE_CN[t] || t) + '（登基牌）'; }
      else if (t === 'fullhouse' && cs.filter(function (c) { return c.r === level; }).length >= 2) { isTop = true; topWhy = '登基三带二'; }

      // 赘牌 −1：需要出牌权才出得去
      var isBurden = false, burdenWhy = '';
      if (t === 'straight' && maxR <= 6) { isBurden = true; burdenWhy = '2-6 以下的顺子'; }
      else if (t === 'fullhouse' && minR <= 4) { isBurden = true; burdenWhy = '444 以下的三带二'; }
      else if (t === 'pair' && minR < 6) { isBurden = true; burdenWhy = '小于 6 的对子'; }
      else if (t === 'single' && C.singleValue(cs[0], level) < 10) { isBurden = true; burdenWhy = '小于 10 的单张'; }

      if (isTop) { pts = 1; why = topWhy; }
      else if (isBurden) { pts = -1; why = '赘牌：' + burdenWhy; }
      else { pts = 0; why = '能顺走的牌'; }
      return { pts: pts, why: why, bomb: false };
    }

    /**
     * 理牌评分报告（总牌力 + 定位 + 每手明细 + 逢人配去向）
     */
    function handReport(hand, level) {
      var d = decompose(hand, level);
      var groups = [], score = 0;
      var wilds = hand.filter(function (c) { return C.isWild(c, level); });

      function addGroup(g, cs) {
        var t = g.type;
        if (t === 'fullhouse' && cs.length !== 5) t = (cs.length === 3 ? 'triple' : t);
        if (t === 'plate' && cs.length !== 6) t = (cs.length === 5 ? 'fullhouse' : t);
        if (t === 'tube' && cs.length < 4) t = (cs.length === 3 ? 'triple' : t);
        var gp = groupPoints({ type: t, ranks: cs.map(function (c) { return c.r; }) }, cs, level);
        var w = cs.filter(function (c) { return C.isWild(c, level); });
        var label = (C.TYPE_CN[t] || t);
        if (t === 'bomb') label = cs.length + '张炸弹';
        score += gp.pts;
        groups.push({
          type: t, label: label, pts: gp.pts, cards: cs, why: gp.why,
          text: label + ' ' + C.cardsText(cs, level) +
            '（' + (gp.pts > 0 ? '+' : '') + gp.pts + ' 分 · ' + gp.why + '）' +
            (w.length ? ' ← 用了 ' + w.length + ' 张逢人配' : '')
        });
      }

      (d.groups || []).forEach(function (g) {
        var cs = g.cards || (g.fhCards || []).concat(g.fhPair || []);
        if (cs && cs.length) addGroup(g, cs);
      });

      // 兜底：漏掉的牌按赘牌/顺走口径补进单张，绝不允许藏牌
      var shown = {};
      groups.forEach(function (g) { g.cards.forEach(function (c) { shown[c.id] = 1; }); });
      hand.forEach(function (c) {
        if (shown[c.id]) return;
        shown[c.id] = 1;
        addGroup({ type: 'single' }, [c]);
      });

      groups.sort(function (a, b) { return b.pts - a.pts; });

      var pos = score >= 8 ? '超强牌 → 定位主攻，力争头游'
        : score >= 5 ? '强牌 → 攻守兼备，可冲头游'
        : score >= 2 ? '中弱牌 → 定位助攻，配合对家走'
        : '超弱牌 → 定位末游，别抢头游';

      var reasons = [];
      reasons.push('组牌：' + groups.length + ' 手，总牌力 ' + score + ' 分 → ' + pos);
      var bombs = groups.filter(function (g) { return g.type === 'bomb' || g.type === 'joker_bomb' || g.type === 'flush_straight'; });
      reasons.push('炸弹 ' + bombs.length + ' 个' +
        (bombs.length ? '（最强：' + bombs[0].text + '）' : '') +
        '；组牌第一原则是「炸弹越多越好、单牌越少越好」');
      var burdens = groups.filter(function (g) { return g.pts === -1; });
      if (burdens.length) {
        reasons.push('赘牌 ' + burdens.length + ' 手（要走掉得先拿到出牌权）：' +
          burdens.map(function (g) { return g.label + ' ' + C.cardsText(g.cards, level); }).join('、'));
      }
      if (wilds.length) {
        var wg = groups.filter(function (g) { return g.cards.some(function (c) { return C.isWild(c, level); }); })[0];
        reasons.push('配牌：红心配用在【' + (wg ? wg.label : '无') + '】—— 通用用法是优先组同花顺，' +
          '其次配顺子/连对/钢板，再和三张配炸，最后才配对子');
      }

      return { score: score, hands: groups.length, groups: groups, reasons: reasons, position: pos };
    }

    module.exports = {
      setHumanMode: setHumanMode,
      explain: explain,
      decompose: decompose,
      handReport: handReport,
      candidates: candidates,
      bombsOf: bombsOf,
      controlCards: controlCards,
      beatProbability: beatProbability,
      evaluate: evaluate,
      suggest: suggest,
      review: review,
      aiMove: aiMove,
      describeOption: describeOption,
      STYLE: STYLE,
      seatName: seatName
    };

  };

  __defs["miniprogram/core/mind.js"] = function (module, exports, require) {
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

  };

  __defs["miniprogram/core/solver.js"] = function (module, exports, require) {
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

  };

  __defs["miniprogram/core/engine.js"] = function (module, exports, require) {
    /**
     * engine.js — 掼蛋一局/一盘的完整状态机（纯逻辑）
     * 覆盖：洗牌发牌、轮转出牌、过牌、清桌、名次、进贡还贡、抗贡、升级、过A判定
     */
    'use strict';

    var C = require('./cards');
    var R = require('./rules');
    // 注意：引擎不依赖 ai.js（否则会形成 engine→ai→solver→engine 循环依赖）
    function seatName(s) { return ['你', '下家①', '对家②', '上家③'][s]; }

    function Game(opts) {
      opts = opts || {};
      this.level = opts.level || 2;                 // 本局级牌
      this.teamLevels = opts.teamLevels || [2, 2];  // 两队各自的级别
      this.tribute = opts.tribute !== false;        // 是否启用进贡还贡
      this.deck = C.shuffle(C.makeDeck(), opts.rand);
      this.hands = [[], [], [], []];
      for (var i = 0; i < 108; i++) this.hands[i % 4].push(this.deck[i]);
      for (var s = 0; s < 4; s++) this.hands[s] = C.sortHand(this.hands[s], this.level);

      this.finished = [];              // 已完成名次的座位，依次为 头游/二游/三游
      this.played = [];                // 所有已打出的牌（用于推算未见牌）
      this.roundLog = [];              // 出牌历史 {seat, cards, info, pass}
      this.over = false;
      this.matchOver = false;
      this.matchWinner = null;

      // 进贡阶段
      this.tributeInfo = null;
      var first = opts.firstSeat;
      if (this.tribute && opts.tributeOffer) {
        this.tributeInfo = this.resolveTribute(opts.tributeOffer);
        if (this.tributeInfo.antiTribute) first = this.tributeInfo.antiBy;
        else first = this.tributeInfo.to;
      }
      if (first === undefined || first === null) first = Math.floor((opts.rand || Math.random)() * 4);

      this.turn = first;
      this.leader = first;             // 本轮首出者
      this.trickNo = 1;                // 当前是第几墩（清桌后 +1）
      this.table = { bestSeat: -1, bestMove: null, passed: [] };

      // —— 注入一个已经打了一半的局面（蒙特卡洛推演 / 测试用）——
      if (opts.inject) {
        var inj = opts.inject;
        if (inj.hands) {
          this.hands = [];
          for (var k = 0; k < 4; k++) this.hands.push((inj.hands[k] || []).slice());
        }
        this.finished = (inj.finished || []).slice();
        this.played = (inj.played || []).slice();
        this.roundLog = (inj.roundLog || []).slice();
        this.trickNo = inj.trickNo || 1;
        this.table = inj.table ? {
          bestSeat: inj.table.bestSeat === undefined ? -1 : inj.table.bestSeat,
          bestMove: inj.table.bestMove || null,
          passed: (inj.table.passed || []).slice()
        } : { bestSeat: -1, bestMove: null, passed: [] };
        if (inj.turn !== undefined && inj.turn !== null) this.turn = inj.turn;
        this.leader = this.turn;
      }
    }

    /**
     * 还贡选牌：规则要求"不大于 10、不能是逢人配"，剩下的是策略 —— 要还一张对自己**最没用**的。
     *
     * 旧版只挑"最小的一张"，完全不管这张牌是不是炸弹/顺子/对子的一环，
     * 会把自己的炸弹拆了还给对手。现在按**代价**排序：
     *   ① 单张、不参与任何牌型（手数不变）        ← 最该还
     *   ② 对子的一张（拆对子，多一手）
     *   ③ 顺子/连对的一环（拆结构）
     *   ④ 三张/炸弹的一张（绝对不能还）
     * 级牌额外重罚（它是能压人的牌）；同代价下还最小的。
     * 每一张备选的取舍理由都要给出来 —— 用户要求"提示还牌的逻辑，为什么要这样还"。
     */
    function returnRankText(r) { return C.RANK_CN[r] || String(r); }

    function inFiveRun(hand, r) {
      var has = {};
      for (var i = 0; i < hand.length; i++) has[hand[i].r] = true;
      if (r < 3 || r > 14) return false;
      for (var st = Math.max(3, r - 4); st <= Math.min(r, 10); st++) {
        var ok = true;
        for (var k = 0; k < 5; k++) if (!has[st + k]) { ok = false; break; }
        if (ok) return true;
      }
      return false;
    }

    function scoreReturn(hand, card, level) {
      var cnt = {};
      for (var i = 0; i < hand.length; i++) cnt[hand[i].r] = (cnt[hand[i].r] || 0) + 1;
      var n = cnt[card.r] || 0;
      var cost = 0, why = [], clean = false;
      var rt = returnRankText(card.r);
      var inRun = inFiveRun(hand, card.r);
      if (n >= 4) { cost += 1000; why.push('是炸弹 ' + rt + rt + rt + rt + ' 的一张，还出去炸就没了'); }
      else if (n === 3) { cost += 500; why.push('是三张 ' + rt + rt + rt + ' 里的一张，拆了就凑不成炸弹'); }
      else if (n === 2) { cost += 40; why.push('会拆掉一对 ' + rt + rt); }
      if (inRun) { cost += 120; why.push('是顺子的一环，还出去顺子就断了'); }
      if (n === 1 && !inRun) { clean = true; why.push('单张、不参与任何牌型（手数不变）'); }
      if (card.r === level) { cost += 300; why.push('是本局级牌，留着能压人'); }
      cost += card.r * 0.5;   // 同代价下，越小越不心疼
      return { cost: cost, clean: clean, why: why.join('；') };
    }

    /** 进贡还贡：末游把最大的牌（不含红桃级牌）贡给头游；头游还一张不大于 10 的牌 */
    Game.prototype.resolveTribute = function (offer) {
      var level = this.level;
      var order = offer.order;                      // 上一局名次 [头游,二游,三游,末游]
      var hands = this.hands;
      var info = { order: order, gifts: [], antiTribute: false, antiBy: null, returns: [] };

      // 抗贡：末游手里有两张大王
      var last = order[3], head = order[0];
      var bigJokers = hands[last].filter(function (c) { return c.r === 16; });
      if (bigJokers.length >= 2) {
        info.antiTribute = true;
        info.antiBy = last;
        info.note = '末游手中有两张大王，抗贡成功，本局不进贡，由末游先出。';
        return info;
      }

      // 双下：三游与末游同队 → 两个末游都进贡
      var lastTwoSameTeam = (order[2] % 2) === (order[3] % 2);
      var givers = lastTwoSameTeam ? [order[3], order[2]] : [order[3]];
      var takers = lastTwoSameTeam ? [order[0], order[1]] : [order[0]];

      for (var g = 0; g < givers.length; g++) {
        var giver = givers[g], taker = takers[g];
        var pool = hands[giver].filter(function (c) { return !C.isWild(c, level); });
        pool.sort(function (a, b) { return C.singleValue(b, level) - C.singleValue(a, level); });
        if (!pool.length) continue;
        var gift = pool[0];
        hands[giver] = C.removeCards(hands[giver], [gift]);
        hands[taker] = C.sortHand(hands[taker].concat([gift]), level);
        info.gifts.push({ from: giver, to: taker, card: gift });

        // 头游还贡：按"对自己最没用"挑，并把每张备选的取舍理由一起交出去
        var back = hands[taker].filter(function (c) { return c.r <= 10 && !C.isWild(c, level); });
        var scored = back.map(function (c) {
          var sc = scoreReturn(hands[taker], c, level);
          // 别漏字段！之前这里没带 clean，导致 pick.clean 恒为 undefined，
          // "手上没有更好选择"的提醒就**每次都弹**，跟"单张、不拆牌型"自相矛盾。
          return { card: c, cost: sc.cost, why: sc.why, clean: sc.clean };
        }).sort(function (a, b) { return a.cost - b.cost || a.card.r - b.card.r; });
        if (scored.length) {
          var pick = scored[0];
          hands[taker] = C.removeCards(hands[taker], [pick.card]);
          hands[giver] = C.sortHand(hands[giver].concat([pick.card]), level);
          info.returns.push({
            from: taker, to: giver, card: pick.card,
            why: pick.why,
            clean: !!pick.clean,
            // 挑出来的这张要是也不"干净"，说明手上没有更好的选择，得老实说清楚
            warning: pick.clean ? '' : '手上不大于 10 的牌都卷在牌型里，只能挑断得最少的那张',
            // 没还的那几张：为什么没还（让用户看得见"还牌的逻辑"）。
            // 按点数去重 —— 同点数的两张牌理由一模一样，列两遍是噪音。
            considered: (function () {
              var seen = {}, out = [];
              for (var ci = 1; ci < scored.length; ci++) {
                var kk = scored[ci].card.r;
                if (seen[kk]) continue;
                seen[kk] = 1;
                out.push({ card: scored[ci].card, why: scored[ci].why });
                if (out.length >= 3) break;
              }
              return out;
            })()
          });
        }
      }
      info.note = '进贡：规则规定末游交出手上最大的牌（红桃级牌/逢人配不用交），没有选择余地；头游还一张不大于 10 的牌，还哪张有讲究。';
      return info;
    };

    Game.prototype.activeSeats = function () {
      var a = [];
      for (var i = 0; i < 4; i++) if (this.finished.indexOf(i) < 0 && this.hands[i].length > 0) a.push(i);
      return a;
    };

    Game.prototype.nextActive = function (seat) {
      for (var k = 1; k <= 4; k++) {
        var s = (seat + k) % 4;
        if (this.finished.indexOf(s) < 0 && this.hands[s].length > 0) return s;
      }
      return seat;
    };

    /** 出牌。cards 必须存在于手牌且合法 */
    Game.prototype.play = function (seat, cards) {
      if (this.over) return { ok: false, error: '本局已结束' };
      if (seat !== this.turn) return { ok: false, error: '还没轮到你出牌' };
      if (!cards || !cards.length) return { ok: false, error: '请选择要出的牌' };
      if (!C.hasCards(this.hands[seat], cards)) return { ok: false, error: '你手上没有这些牌' };

      var info = R.bestAnalyze(cards, this.level);
      if (!info) return { ok: false, error: '这不是合法牌型' };
      var req = this.table.bestMove ? this.table.bestMove.info : null;
      if (req && !R.canBeat(info, req, this.level)) {
        return { ok: false, error: '压不过：' + R.explainType(req) + '，你需要同类型更大的牌或炸弹' };
      }

      this.hands[seat] = C.removeCards(this.hands[seat], cards);
      this.played = this.played.concat(cards);
      this.roundLog.push({ seat: seat, cards: cards, info: info, pass: false, trickNo: this.trickNo });
      this.table.bestSeat = seat;
      this.table.bestMove = { cards: cards, info: info };
      this.table.passed = [];

      if (this.hands[seat].length === 0) {
        if (this.finished.indexOf(seat) < 0) this.finished.push(seat);
      }

      var act = this.activeSeats();

      // 双上即刻结束：队友拿下头游+二游（座位相差 2）→ 对方两个自动是三游/四游，
      // 本局立刻结算，不必再让剩下两人把牌打完。
      // （用户要求：我和队友是一二游上游、对方成三四游下游时，直接结束。）
      if (this.finished.length >= 2 &&
          (this.finished[0] + 2) % 4 === this.finished[1]) {
        return this.endRound();
      }

      if (this.finished.length >= 3) return this.endRound();

      var nxt = this.nextActive(seat);
      if (nxt === seat || act.length <= 1) return this.endRound();
      this.turn = nxt;
      return { ok: true, info: info, next: nxt };
    };

    /** 过牌 */
    Game.prototype.pass = function (seat) {
      if (this.over) return { ok: false, error: '本局已结束' };
      if (seat !== this.turn) return { ok: false, error: '还没轮到你' };
      if (!this.table.bestMove) return { ok: false, error: '本轮你是首出，必须出牌' };

      this.roundLog.push({ seat: seat, pass: true, trickNo: this.trickNo });
      this.table.passed.push(seat);

      var act = this.activeSeats();
      var best = this.table.bestSeat;
      var contenders = 0;
      for (var i = 0; i < act.length; i++) if (act[i] !== best) contenders++;
      if (this.table.passed.length >= contenders) {
        // 其余都过牌 → 清桌。本轮最大者若已出完牌，按掼蛋规则"接风"：发牌权交给他的队友
        var lead = best;
        var jf = false;
        if (act.indexOf(best) < 0) {
          var mate = (best + 2) % 4;
          if (this.hands[mate] && this.hands[mate].length > 0 && act.indexOf(mate) >= 0) {
            lead = mate; jf = true;
          } else {
            lead = this.nextActive(best);
          }
        }
        this.table = { bestSeat: -1, bestMove: null, passed: [] };
        this.leader = lead;
        this.turn = lead;
        this.trickNo++;
        return { ok: true, cleared: true, next: lead, jiefeng: jf };
      }
      this.turn = this.nextActive(seat);
      return { ok: true, cleared: false, next: this.turn };
    };

    /** 本局结算：名次 → 升级 */
    Game.prototype.endRound = function () {
      this.over = true;
      var order = this.finished.slice();
      for (var s = 0; s < 4; s++) if (order.indexOf(s) < 0) order.push(s);

      var head = order[0];
      var headTeam = head % 2;
      var partner = (head + 2) % 4;
      var partnerPos = order.indexOf(partner);
      var step = partnerPos === 1 ? 3 : (partnerPos === 2 ? 2 : 1);
      var label = partnerPos === 1 ? '双上' : (partnerPos === 2 ? '一三名' : '一四名');

      var before = this.teamLevels[headTeam];
      var passedA = false;
      var aFail = false;
      if (before >= 14) {
        // 打 A：头游队必须同伴不是末游才算过 A（否则本局不算，继续打 A）
        if (partnerPos !== 3) passedA = true;
        else aFail = true;
      } else {
        this.teamLevels[headTeam] = Math.min(14, before + step);
      }

      this.result = {
        order: order,
        head: head,
        headTeam: headTeam,
        step: step,
        label: label,
        levelBefore: before,
        levelAfter: this.teamLevels[headTeam],
        passedA: passedA,
        aFail: aFail,
        teamLevels: this.teamLevels.slice(),
        summary: '第 ' + (order.indexOf(head) + 1) + ' 名是' + seatName(head) +
          '，队友（' + seatName(partner) + '）第 ' + (partnerPos + 1) + ' 名，' + label + '，升 ' + step + ' 级'
      };
      if (passedA) {
        this.matchOver = true;
        this.matchWinner = headTeam;
        this.result.summary += '，在 A 级拿下头游且同伴不是末游 → 过 A 获胜！';
      } else if (aFail) {
        this.result.summary += '，但打 A 时同伴是末游，本局不算过 A，继续打 A。';
      }
      return { ok: true, roundOver: true, result: this.result };
    };

    /** 下一局的级牌 = 本局头游队升级后的级别 */
    Game.prototype.nextRoundLevel = function () {
      return this.result ? this.result.levelAfter : this.level;
    };

    /** 给 AI 用的状态快照 */
    Game.prototype.snapshot = function (seat) {
      return {
        level: this.level,
        hands: this.hands,
        seat: seat,
        turn: this.turn,
        table: this.table,
        finished: this.finished,
        played: this.played,
        roundLog: this.roundLog,      // 逐手出牌历史：算牌/读牌要用（谁过掉了什么要求）
        trickNo: this.trickNo
      };
    };

    function newMatch(opts) {
      opts = opts || {};
      return {
        level: 2,
        teamLevels: [2, 2],
        round: 0,
        lastOrder: null,
        finished: false
      };
    }

    function fromPosition(inj) {
      return new Game({ level: inj.level || 2, teamLevels: inj.teamLevels, tribute: false, rand: inj.rand, inject: inj });
    }

    module.exports = { Game: Game, fromPosition: fromPosition, newMatch: newMatch };

  };

  __defs["miniprogram/core/levels.js"] = function (module, exports, require) {
    /**
     * levels.js — 六个学习等级 + 规则课程内容 + 经验/升级计算
     */
    'use strict';

    var LEVELS = [
      {
        id: 1, key: 'rookie', name: '规则学习', alias: '小白',
        xp: 0, aiStyle: 'easy', hint: 'full',
        desc: '从零开始：认清 108 张牌、十种牌型、大小顺序，先把规则吃透再上桌。',
        needCourses: 0
      },
      {
        id: 2, key: 'basic', name: '实战入门', alias: '入门',
        xp: 300, aiStyle: 'easy', hint: 'full',
        desc: '在慢节奏对局里练手：每一步都给完整理由，学会"先出什么、什么时候不要"。',
        needCourses: 4
      },
      {
        id: 3, key: 'advanced', name: '进阶', alias: '进阶',
        xp: 800, aiStyle: 'normal', hint: 'full',
        desc: '开始算牌：记牌、算对手剩几张、判断该不该用炸弹，并与队友配合。',
        needCourses: 8
      },
      {
        id: 4, key: 'silver', name: '白银', alias: '白银',
        xp: 1600, aiStyle: 'hard', hint: 'lite',
        desc: '提示减半：只有你要最优方案时才给，先自己判断，再看结果对不对。',
        needCourses: 8
      },
      {
        id: 5, key: 'gold', name: '黄金', alias: '黄金',
        xp: 2800, aiStyle: 'hard', hint: 'review',
        desc: '不再提前给提示：出完牌再复盘，用"和最优方案差在哪"来纠正手感。',
        needCourses: 8
      },
      {
        id: 6, key: 'diamond', name: '钻石', alias: '钻石',
        xp: 4500, aiStyle: 'master', hint: 'off',
        desc: '满级实战：对手按最强水平出牌，全凭自己判断，只统计胜率与决策准确率。',
        needCourses: 8
      }
    ];

    var XP = {
      playRound: 12,      // 完成一局
      win: 40,            // 本队拿到头游
      doubleWin: 70,      // 双上（1、2 名同队）
      perAccuracy: 30,    // 决策准确率换算（0~1 乘以该值）
      course: 25,         // 完成一课
      firstOfDay: 20      // 每日首局
    };

    /** 依据 XP 和已修课程数算出当前等级 */
    function levelByXp(xp, courseDone) {
      courseDone = courseDone || 0;
      var cur = LEVELS[0];
      for (var i = 0; i < LEVELS.length; i++) {
        var L = LEVELS[i];
        if (xp >= L.xp && courseDone >= L.needCourses) cur = L;
      }
      return cur;
    }

    /** 距离下一级还差多少 */
    function nextLevelInfo(xp, courseDone) {
      var cur = levelByXp(xp, courseDone);
      var next = null;
      for (var i = 0; i < LEVELS.length; i++) if (LEVELS[i].id === cur.id + 1) next = LEVELS[i];
      if (!next) return { cur: cur, next: null, xpGap: 0, needCourses: 0, progress: 100 };
      var span = next.xp - cur.xp;
      var got = xp - cur.xp;
      return {
        cur: cur, next: next,
        xpGap: Math.max(0, next.xp - xp),
        needCourses: Math.max(0, next.needCourses - courseDone),
        progress: span <= 0 ? 100 : Math.max(0, Math.min(100, Math.round(got / span * 100)))
      };
    }

    function levelById(id) {
      for (var i = 0; i < LEVELS.length; i++) if (LEVELS[i].id === id) return LEVELS[i];
      return LEVELS[0];
    }

    /** 本局获得的经验 */
    function roundXp(detail, isFirstOfDay) {
      var xp = XP.playRound;
      if (detail.win) xp += XP.win;
      if (detail.doubleWin) xp += XP.doubleWin;
      xp += Math.round((detail.accuracy || 0) * XP.perAccuracy);
      if (isFirstOfDay) xp += XP.firstOfDay;
      return xp;
    }

    /** 提示强度说明 */
    var HINT_CN = {
      full: '提示全开：每个候选方案都会给出理由与排名',
      lite: '提示减半：只在你主动点"最优方案"时才给出理由',
      review: '只在出牌后复盘：不再提前给提示',
      off: '无提示：全凭自己判断，仅记录结果与准确率'
    };

    module.exports = { LEVELS: LEVELS, XP: XP, HINT_CN: HINT_CN, levelByXp: levelByXp, nextLevelInfo: nextLevelInfo, levelById: levelById, roundXp: roundXp };

  };

  __defs["miniprogram/core/courses.js"] = function (module, exports, require) {
    /**
     * courses.js — 规则学习八大课（图文 + 随堂测验）
     */
    'use strict';

    var COURSES = [
      {
        id: 1, title: '第一课 · 认识掼蛋的牌与"级牌"',
        body: [
          '掼蛋用两副扑克牌，一共 108 张，4 个人玩，坐在你对面的那家是你的队友，你们是一队。',
          '每局的"级牌"是本局最重要的一张牌。比如打 2，那么四张 2（每个花色两张）在这一局里就是级牌，它比 A 还大，只输给大小王。',
          '级牌是逐局变化的：打赢了就升级，从 2 开始一路打到 A。当你看到牌面被标上 ★，那就是本局的级牌。',
          '还有一条最容易记错的规矩：掼蛋里 2 是最小的牌。正常情况下，2 比 3 小、比谁都不如，只有当 2 成为本局的级牌时，它才一跃成为仅次于王的大牌。'
        ],
        quiz: [
          { q: '打 5 的时候，下面哪张牌最大？', options: ['♠A', '♥5（级牌）', '♠K', '♦2'], answer: 1, explain: '级牌大于 A，只输给大小王。打 5 时四张 5 都是大牌。' },
          { q: '不打 2 的普通局面里，2 和 3 谁大？', options: ['2 大', '3 大', '一样大', '看花色'], answer: 1, explain: '掼蛋里 2 是最小的牌，3 比 2 大。这是掼蛋和斗地主的明显区别。' }
        ]
      },
      {
        id: 2, title: '第二课 · 十种牌型一次认全',
        body: [
          '单张：任意一张牌。对子：两张同点。三张：三张同点。',
          '三带二：三张同点 + 一对（共 5 张），比较时只看三张的大小。',
          '顺子：五张连续的单牌，从 3 开始到 A 结束，例如 34567、10JQKA。注意 2 不能进顺子，所以 A2345 不算顺子。',
          '三连对：三个连续的对子，共 6 张，例如 334455。',
          '钢板：两个连续的三张，共 6 张，例如 333444。俗称"钢板"。',
          '同花顺：五张同花色且连续的牌，例如 ♠3♠4♠5♠6♠7。它是炸弹级别的牌型。',
          '炸弹：四张及以上同点的牌。张数越多越大：4 张炸 < 5 张炸 < 6 张炸 ……',
          '天王炸：两张大王 + 两张小王，一共四张王，这是全场最大的牌，无解。'
        ],
        quiz: [
          { q: '334455 属于什么牌型？', options: ['钢板', '三连对', '顺子', '三带二'], answer: 1, explain: '三个连续的对子叫三连对，共 6 张。钢板是两个连续的三张，例如 333444。' },
          { q: '下面哪个不是合法牌型？', options: ['10JQKA', 'A2345', '333444', '♠3♠4♠5♠6♠7'], answer: 1, explain: '2 最小，不参与顺子，所以 A2345 不成立。' },
          { q: '333444 叫什么？', options: ['三连对', '钢板', '炸弹', '三带二'], answer: 1, explain: '两个连续的三张就是钢板。' }
        ]
      },
      {
        id: 3, title: '第三课 · 大小比较与炸弹等级',
        body: [
          '普通牌型之间，必须"同类型、同张数"才能比大小，比不过就只能过牌。比如对手出对 8，你要出比 8 大的对子，或者甩炸弹。',
          '单张大小的完整顺序是：大王 > 小王 > 级牌 > A > K > Q > J > 10 > 9 > 8 > 7 > 6 > 5 > 4 > 3 > 2。',
          '炸弹是"通杀牌"：任何炸弹都能压住任何普通牌型，不管对方出的是单张还是钢板。',
          '炸弹之间按等级排：4 张炸弹 < 5 张炸弹 < 同花顺 < 6 张炸弹 < 7 张炸弹 < 8 张炸弹 < 天王炸。',
          '所以一张同花顺比 5 张炸还大，但压不过 6 张炸——记牢这个"夹在中间"的位置，关键时刻能决定胜负。'
        ],
        quiz: [
          { q: '同花顺能不能压过 5 张炸弹？', options: ['能', '不能', '看点数', '看花色'], answer: 0, explain: '同花顺排在 5 张炸之上、6 张炸之下。' },
          { q: '下面能压过"5 张 9 炸"的是什么？', options: ['4 张 K 炸', '同花顺', '级牌对', '钢板'], answer: 1, explain: '同花顺强于 5 张炸弹；4 张炸张数不够，压不过。' },
          { q: '对手出对 8，你可以用什么压？', options: ['单张大王', '5 张炸弹', '对 7', '顺子 34567'], answer: 1, explain: '炸弹通杀；单张必须同类型，对 7 太小，顺子和对子类型不同。' }
        ]
      },
      {
        id: 4, title: '第四课 · 逢人配：掼蛋最特殊的一张牌',
        body: [
          '本局级牌里的"红桃"牌叫逢人配，也就是万能牌。比如打 5 时，♥5 就是逢人配。',
          '它能在组牌型时充当除大小王之外的任意一张牌：可以补成对子、补成顺子的缺口、把三张补成炸弹、把 4 张补成 5 张炸。',
          '两副牌所以逢人配最多有两张。手里的逢人配越早用掉，牌型越顺，但要用在最有价值的地方。',
          '逢人配的一个高阶用法：手上已有 3 张同点 + 1 张逢人配 = 4 张炸弹，等于凭空多出一个炸弹，往往能一举翻盘。',
          '注意：逢人配本身也是红桃级牌，它就是"级牌"级别的单张，单独打出去也很大。'
        ],
        quiz: [
          { q: '打 5 时，哪张牌是逢人配？', options: ['♠5', '♥5', '♦5', '♣5'], answer: 1, explain: '红桃的级牌才是逢人配（万能牌）。' },
          { q: '手上 ♠7♣7♦7 + ♥5（打 5），最佳打法是什么？', options: ['三张 7 打出去', '配上 ♥5 当 4 张炸弹', '拆开打单张', '直接过牌'], answer: 1, explain: '三张 + 逢人配 = 4 张炸弹，价值远高于一张三张。' }
        ]
      },
      {
        id: 5, title: '第五课 · 出牌轮转与"清桌"',
        body: [
          '每局由指定的一家先出牌，之后按逆时针顺序轮流表态：要么出更大的牌，要么喊"不要"。',
          '关键的一条：当一圈里其余三家都喊了"不要"，这一轮就结束了，桌面清空，由刚才出最大牌的那一家重新"首出"任意牌型。',
          '所以压住别人不只是拿分，而是抢回"想怎么出就怎么出"的权利，这叫出牌权。',
          '首出和跟牌的策略完全不同：首出时要考虑先走长牌型把手上牌型打顺，跟牌时要判断值不值得抢。',
          '掼蛋里"不要"是正经的策略，不是认输：队友最大时你不要，让他接着走，这才是配合。'
        ],
        quiz: [
          { q: '一圈里其他三家都过牌了，接下来谁出牌？', options: ['按顺序轮到下一个', '刚才出最大牌的那家首出', '上局头游', '随机指定'], answer: 1, explain: '清桌后由本轮最大者重新首出，这就是"出牌权"。' },
          { q: '本轮最大的牌是队友出的，你应该怎么办？', options: ['出更大的牌顶过去', '喊不要，让队友继续走', '甩炸弹', '必须出牌'], answer: 1, explain: '压自己的队友等于帮他倒忙，通常选择不要。' }
        ]
      },
      {
        id: 6, title: '第六课 · 进贡与还贡',
        body: [
          '掼蛋独有的礼仪：新一局开始前，上一局的末游（最后一名）要向头游（第一名）进贡——把自己手上最大的一张牌交出去，但红桃级牌（逢人配）不用贡。',
          '头游收下后要还贡：从自己手上挑一张不大于 10 的牌还给对方。这一进一还，让上一局的输家不至于被完全打垮。',
          '如果末游手上摸到两张大王，可以"抗贡"，这局就不用进贡了，而且由末游先出牌。这是弱势方翻身的最大机会。',
          '如果是"双下"——三游和末游是同一队（也就是一队被包了后两名），那么两个人要各贡一张，头游和二游分别收贡并还贡。',
          '进贡决定牌力天平，所以拿到末游时先看手里有没有两张大王，这决定了新一局是你的机会还是继续被压。'
        ],
        quiz: [
          { q: '进贡时不能贡出去的牌是哪张？', options: ['大王', '红桃级牌（逢人配）', 'A', '2'], answer: 1, explain: '逢人配是万能牌，规则规定不进贡。' },
          { q: '什么情况下可以抗贡？', options: ['手上有两个小王', '手上有两张大王', '手上有炸弹', '是头游'], answer: 1, explain: '末游手上摸到两张大王即可抗贡，并且由末游先出牌。' }
        ]
      },
      {
        id: 7, title: '第七课 · 名次与升级：双上最狠',
        body: [
          '4 家谁先出完牌谁就是头游（第一名），依次排出二游、三游、末游。',
          '升级多少由"你和队友的名次组合"决定：',
          '· 双上：你头游 + 队友二游，升 3 级，这是最爽的结果；',
          '· 一三名：你头游 + 队友三游，升 2 级；',
          '· 一四名：你头游 + 队友末游，只升 1 级。',
          '注意：只有头游那一队才能升级。所以本局的目标非常明确——先让自己或队友拿到头游，再尽量把队友名次往前推。',
          '正因为是"两人总分制"，掼蛋的配合远大于个人英雄主义：该让牌时让牌，该垫牌时垫牌，让队友先走。'
        ],
        quiz: [
          { q: '你和队友拿到第 1 名、第 2 名，升几级？', options: ['1 级', '2 级', '3 级', '不升'], answer: 2, explain: '双上升 3 级，是最高的单局收益。' },
          { q: '哪一队能升级？', options: ['拿到头游的那一队', '两个人名次加起来小的', '拿到末游的那一队', '两队都升'], answer: 0, explain: '只有头游所在队升级，步数看队友名次。' }
        ]
      },
      {
        id: 8, title: '第八课 · 过 A 获胜与记牌习惯',
        body: [
          '从 2 一路升到 A。当某一队升到 A 之后，还要再在"A 是级牌"的这一局里拿到头游，才算"过 A"获胜，整盘结束。',
          '所以打到 A 的时候每一局都是赛点，双方都会把炸弹留到最后一刻。',
          '想稳定升级，必须养成记牌习惯：记住大小王出没出、每张级牌出没出、对手还剩几张牌。',
          '记三件事就够用：① 王和炸弹的趋势（谁最可能有炸弹）；② 对手剩牌张数（剩得少就得压）；③ 队友还剩几张（决定你该不该拼命）。',
          '最后一条实战铁律：只剩一两张牌的对手，宁可拆牌也要压住他，否则他一手就走完了。'
        ],
        quiz: [
          { q: '升到 A 之后怎么才算赢？', options: ['自动获胜', '在 A 级局面拿到头游', '拿双上', '再连赢三局'], answer: 1, explain: '必须在"A 为级牌"的这一局里拿到头游，也就是过 A。' },
          { q: '对手只剩 1 张牌，你手上的大牌用法是？', options: ['留着压别人', '这轮必须压住他，防止他走完', '过牌观察', '拆炸弹也没关系但不压'], answer: 1, explain: '对手只剩一张，任何一次首出都可能让他走完，必须阻击。' }
        ]
      }
    ];

    module.exports = { COURSES: COURSES };

  };

  __defs["miniprogram/utils/store.js"] = function (module, exports, require) {
    /**
     * utils/store.js — 数据层：用户档案、学习进度、排行榜、论坛
     * 有微信云开发时走云函数，没有云环境时自动降级为本地存储（离线也能完整跑）
     */
    'use strict';

    var L = require('../core/levels.js');
    var COURSES = require('../core/courses.js').COURSES;

    // ---------- 存储适配：小程序用 wx.storage，浏览器/测试用 localStorage ----------
    var mem = {};
    var S = {
      get: function (k) {
        try {
          if (typeof wx !== 'undefined' && wx.getStorageSync) return wx.getStorageSync(k) || null;
          if (typeof localStorage !== 'undefined') { var v = localStorage.getItem(k); return v ? JSON.parse(v) : null; }
        } catch (e) {}
        return mem[k] || null;
      },
      set: function (k, v) {
        try {
          if (typeof wx !== 'undefined' && wx.setStorageSync) return wx.setStorageSync(k, v);
          if (typeof localStorage !== 'undefined') return localStorage.setItem(k, JSON.stringify(v));
        } catch (e) {}
        mem[k] = v;
      }
    };

    var K = { USER: 'gd_user', FORUM: 'gd_forum', HISTORY: 'gd_history', USERS: 'gd_users', QUEUE: 'gd_sync_queue' };

    // ---------- 云开发桥（可降级） ----------
    var cloud = require('./cloud.js');

    // ---------- 用户 ----------
    function today() {
      var d = new Date();
      return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate();
    }

    function newUser(phone, nickname) {
      return {
        uid: 'u_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
        phone: phone,
        nickname: nickname || ('掼蛋新手' + phone.slice(-4)),
        avatarText: (nickname || '新').slice(0, 1),
        xp: 0,
        levelId: 1,
        rounds: 0,          // 总局数
        wins: 0,            // 头游所在队获胜局数
        doubleWins: 0,
        accuracySum: 0,     // 每局决策准确率累加
        coursesDone: [],
        createdAt: Date.now(),
        lastLogin: Date.now(),
        lastPlayDate: '',
        streak: 0,
        bestLevel: 1
      };
    }

    function getUser() { return S.get(K.USER); }

    function saveUser(u) {
      S.set(K.USER, u);
      // 本地也维护一份"全站玩家表"，用于无云环境时的排行榜
      var all = S.get(K.USERS) || {};
      all[u.uid] = slim(u);
      S.set(K.USERS, all);
      cloud.call('profile', { action: 'save', user: slim(u) });
      return u;
    }

    function slim(u) {
      return {
        uid: u.uid, nickname: u.nickname, phone: maskPhone(u.phone),
        xp: u.xp, levelId: u.levelId, rounds: u.rounds, wins: u.wins,
        doubleWins: u.doubleWins, courses: (u.coursesDone || []).length,
        accuracy: u.rounds ? Math.round(u.accuracySum / u.rounds * 100) : 0,
        updatedAt: Date.now()
      };
    }

    function maskPhone(p) { return p ? p.slice(0, 3) + '****' + p.slice(-4) : ''; }

    function register(phone, nickname) {
      var u = newUser(phone, nickname);
      S.set(K.USER, u);
      saveUser(u);
      return u;
    }

    function login(phone) {
      var u = getUser();
      if (u && u.phone === phone) { u.lastLogin = Date.now(); return saveUser(u); }
      return register(phone);
    }

    // ---------- 学习进度 / 结算 ----------
    function markCourseDone(courseId) {
      var u = getUser(); if (!u) return null;
      if (u.coursesDone.indexOf(courseId) < 0) {
        u.coursesDone.push(courseId);
        u.xp += L.XP.course;
      }
      refreshLevel(u);
      return saveUser(u);
    }

    function refreshLevel(u) {
      var lv = L.levelByXp(u.xp, u.coursesDone.length);
      u.levelId = lv.id;
      if (lv.id > u.bestLevel) u.bestLevel = lv.id;
      return lv;
    }

    /**
     * 一局结束后的结算
     * detail = { win, doubleWin, step, accuracy, order, level, decisionCount }
     */
    function settleRound(detail) {
      var u = getUser(); if (!u) return null;
      var isFirst = u.lastPlayDate !== today();
      var before = u.levelId;
      var gained = L.roundXp(detail, isFirst);

      u.xp += gained;
      u.rounds += 1;
      if (detail.win) u.wins += 1;
      if (detail.doubleWin) u.doubleWins += 1;
      u.accuracySum += (detail.accuracy || 0);
      u.lastPlayDate = today();
      if (isFirst) u.streak += 1;

      var lv = refreshLevel(u);
      saveUser(u);

      var hist = S.get(K.HISTORY) || [];
      hist.unshift({
        t: Date.now(), level: detail.level, step: detail.step, win: !!detail.win,
        doubleWin: !!detail.doubleWin, accuracy: Math.round((detail.accuracy || 0) * 100),
        xp: gained, order: detail.order
      });
      S.set(K.HISTORY, hist.slice(0, 50));

      return {
        xpGained: gained, xpTotal: u.xp, isFirstOfDay: isFirst,
        levelUp: lv.id > before, levelBefore: before, level: lv,
        next: L.nextLevelInfo(u.xp, u.coursesDone.length)
      };
    }

    function history() { return S.get(K.HISTORY) || []; }

    /** 决策准确率：用户出牌与 AI 最优一致的次数占比 */
    function accuracyOf(sameCount, total) { return total ? sameCount / total : 0; }

    // ---------- 排行榜 ----------
    /** 无云环境时用一批虚拟玩家撑起榜单，保证体验完整 */
    function seedBots() {
      var names = ['牌桌老李', '掼蛋王阿明', '淮安小子', '红桃女王', '双上狂魔', '铁板豆腐', '老王不是王',
        '记牌小助手', '三连对达人', '炸弹专家', '新阳的对手', '苏北战将', '一把梭哈', '佛系打牌人'];
      var bots = [];
      for (var i = 0; i < names.length; i++) {
        var xp = 5000 - i * 330 - (i % 3) * 90;
        var lv = L.levelByXp(Math.max(120, xp), i < 5 ? 8 : 6);
        bots.push({
          uid: 'bot_' + i, nickname: names[i], phone: '138****' + (1000 + i * 137).toString().slice(0, 4),
          xp: Math.max(120, xp), levelId: lv.id, rounds: 320 - i * 17, wins: 190 - i * 11,
          doubleWins: 40 - i * 2, courses: 8, accuracy: 82 - i * 2, bot: true, updatedAt: Date.now() - i * 1000
        });
      }
      return bots;
    }

    /**
     * 排行榜。sortBy: 'xp' | 'rounds' | 'wins' | 'accuracy'
     * 返回 { list:[{rank, ...player, isMe}], meRank, total }
     */
    function leaderboard(sortBy, limit) {
      sortBy = sortBy || 'xp';
      limit = limit || 100;
      var all = S.get(K.USERS) || {};
      var list = [];
      for (var k in all) list.push(all[k]);
      var u = getUser();
      var hasMe = false;
      for (var i = 0; i < list.length; i++) if (u && list[i].uid === u.uid) hasMe = true;
      if (u && !hasMe) list.push(slim(u));
      if (list.length < 10) list = list.concat(seedBots());

      function cmpKey(p) {
        if (sortBy === 'rounds') return p.rounds || 0;
        if (sortBy === 'wins') return p.wins || 0;
        if (sortBy === 'accuracy') return p.accuracy || 0;
        return p.xp || 0;
      }
      list.sort(function (a, b) {
        var d = cmpKey(b) - cmpKey(a);
        if (d !== 0) return d;
        return (b.levelId || 1) - (a.levelId || 1);
      });

      var meRank = 0;
      var out = list.slice(0, limit).map(function (p, idx) {
        if (u && p.uid === u.uid) meRank = idx + 1;
        return Object.assign({}, p, {
          rank: idx + 1,
          levelName: L.levelById(p.levelId).name,
          isMe: !!(u && p.uid === u.uid)
        });
      });
      return { list: out, meRank: meRank, total: list.length, sortBy: sortBy };
    }

    // ---------- 论坛 ----------
    function seedForum() {
      var now = Date.now();
      return [
        {
          id: 'p1', author: '淮安小子', avatarText: '淮', tag: '规则提问',
          title: '打 A 的时候如果双方都卡在 A，会不会一直循环？',
          content: '我和队友打到 A 之后连着两局都是对面头游，是不是得等对面过 A 我们才输？有没有"三次不过 A 降级"这种说法？',
          time: now - 86400000 * 2, likes: ['bot_0', 'bot_1', 'bot_3'],
          comments: [
            { id: 'c1', author: '掼蛋王阿明', avatarText: '掼', content: '各地规则不太一样。主流玩法是：在 A 级这一局拿到头游就过 A 获胜；也有地方规定打 A 三次不过就退回打 2，正式比赛以前者居多。', time: now - 86400000 * 2 + 3600000, replies: [{ id: 'r1', author: '淮安小子', avatarText: '淮', content: '明白了，谢谢！那我先去把课第八课看完。', time: now - 86400000 + 2000 }] }
          ]
        },
        {
          id: 'p2', author: '记牌小助手', avatarText: '记', tag: '技巧分享',
          title: '分享一个记牌顺序：先王、后级牌、最后数剩牌',
          content: '打了几十局总结的顺序：\n1. 开局先盯四张王出了几张，决定自己的炸弹能不能横着走；\n2. 每轮看级牌出了几张（两副牌共 8 张，包括红桃那张逢人配）；\n3. 中局开始数每个对手还剩几张牌，剩 2 张以内的必须压。\n按这个顺序记就不容易乱。',
          time: now - 86400000, likes: ['bot_0', 'bot_2', 'bot_4', 'bot_5', 'bot_6'],
          comments: [
            { id: 'c2', author: '红桃女王', avatarText: '红', content: '第 3 条最实用，我经常忘了数剩牌，被人一手走完。', time: now - 3600000, replies: [] }
          ]
        },
        {
          id: 'p3', author: '双上狂魔', avatarText: '双', tag: '实战复盘',
          title: '队友只剩 1 张，我该拆炸弹压吗？',
          content: '上一局我手上有个 4 张炸，队友只剩一张单牌，对手出了个 A 单张。我压了以后队友接着走完了，你们会怎么选？',
          time: now - 7200000, likes: ['bot_3'],
          comments: []
        }
      ];
    }

    function forumPosts() {
      var p = S.get(K.FORUM);
      if (!p) { p = seedForum(); S.set(K.FORUM, p); }
      return p;
    }

    function saveForum(list) { S.set(K.FORUM, list); cloud.call('forum', { action: 'saveAll', posts: list }); }

    function addPost(title, content, tag) {
      var u = getUser();
      if (!u) return null;
      var list = forumPosts();
      var post = {
        id: 'p' + Date.now().toString(36),
        author: u.nickname, avatarText: u.nickname.slice(0, 1), tag: tag || '闲聊',
        title: title, content: content, time: Date.now(), likes: [], comments: [],
        authorUid: u.uid
      };
      list.unshift(post);
      saveForum(list);
      return post;
    }

    function toggleLike(postId) {
      var u = getUser(); if (!u) return null;
      var list = forumPosts();
      for (var i = 0; i < list.length; i++) {
        if (list[i].id === postId) {
          var idx = list[i].likes.indexOf(u.uid);
          if (idx >= 0) list[i].likes.splice(idx, 1); else list[i].likes.push(u.uid);
          saveForum(list);
          return { liked: idx < 0, count: list[i].likes.length };
        }
      }
      return null;
    }

    function addComment(postId, content) {
      var u = getUser(); if (!u) return null;
      var list = forumPosts();
      for (var i = 0; i < list.length; i++) {
        if (list[i].id === postId) {
          var c = { id: 'c' + Date.now().toString(36), author: u.nickname, avatarText: u.nickname.slice(0, 1), content: content, time: Date.now(), replies: [] };
          list[i].comments.push(c);
          saveForum(list);
          return c;
        }
      }
      return null;
    }

    function addReply(postId, commentId, content) {
      var u = getUser(); if (!u) return null;
      var list = forumPosts();
      for (var i = 0; i < list.length; i++) {
        if (list[i].id === postId) {
          for (var j = 0; j < list[i].comments.length; j++) {
            if (list[i].comments[j].id === commentId) {
              var r = { id: 'r' + Date.now().toString(36), author: u.nickname, avatarText: u.nickname.slice(0, 1), content: content, time: Date.now() };
              list[i].comments[j].replies.push(r);
              saveForum(list);
              return r;
            }
          }
        }
      }
      return null;
    }

    function getPost(postId) {
      var list = forumPosts();
      for (var i = 0; i < list.length; i++) if (list[i].id === postId) return list[i];
      return null;
    }

    function isLiked(post) {
      var u = getUser();
      return !!(u && post && post.likes.indexOf(u.uid) >= 0);
    }

    // ---------- 清空（调试用） ----------
    function resetAll() {
      S.set(K.USER, null); S.set(K.FORUM, null); S.set(K.HISTORY, null); S.set(K.USERS, null);
    }

    module.exports = {
      S: S, K: K,
      getUser: getUser, saveUser: saveUser, register: register, login: login,
      markCourseDone: markCourseDone, settleRound: settleRound, history: history,
      refreshLevel: refreshLevel, accuracyOf: accuracyOf,
      leaderboard: leaderboard, seedBots: seedBots,
      forumPosts: forumPosts, addPost: addPost, toggleLike: toggleLike,
      addComment: addComment, addReply: addReply, getPost: getPost, isLiked: isLiked,
      maskPhone: maskPhone, resetAll: resetAll, COURSES: COURSES
    };

  };

  __defs["miniprogram/utils/cloud.js"] = function (module, exports, require) {
    /**
     * utils/cloud.js — 微信云开发桥。有云环境就走云函数，没有就静默降级为本地。
     * 所有调用都不阻塞 UI，失败只记录日志。
     */
    'use strict';

    var inited = false;
    var available = null;   // null 未探测 / true 可用 / false 不可用
    var pending = [];

    function detect() {
      if (available !== null) return available;
      if (typeof wx === 'undefined' || !wx.cloud) { available = false; return available; }
      if (!CONFIG.cloudEnv) { available = false; return available; }
      try {
        wx.cloud.init({ env: CONFIG.cloudEnv, traceUser: true });
        available = true;
      } catch (e) {
        available = false;
      }
      inited = true;
      return available;
    }

    var CONFIG = { cloudEnv: '' };   // 部署时填入你的云环境 ID，如 'guandan-1a2b3c'

    function setEnv(id) { CONFIG.cloudEnv = id; available = null; }

    /**
     * 调用云函数：call('leaderboard', {action:'top'})
     * 返回 Promise；不可用时 resolve({offline:true})
     */
    function call(name, data) {
      if (!detect()) {
        return Promise.resolve({ offline: true, name: name, data: data });
      }
      return new Promise(function (resolve) {
        var t = setTimeout(function () { resolve({ timeout: true }); }, 6000);
        wx.cloud.callFunction({
          name: name,
          data: data || {},
          success: function (r) { clearTimeout(t); resolve(r.result || { ok: true }); },
          fail: function (e) { clearTimeout(t); console.warn('[cloud] ' + name + ' 失败，已降级到本地', e); resolve({ offline: true, error: String(e) }); }
        });
      });
    }

    /** 上线云端排行榜数据（无云时静默跳过） */
    function fetchLeaderboard(sortBy) {
      return call('leaderboard', { action: 'top', sortBy: sortBy || 'xp' });
    }

    module.exports = { call: call, setEnv: setEnv, fetchLeaderboard: fetchLeaderboard, CONFIG: CONFIG };

  };

  function __require(id, fromId) {
    if (__cache[id]) return __cache[id].exports;
    var def = __defs[id];
    if (!def) throw new Error('模块未打包：' + id + (fromId ? '（来自 ' + fromId + '）' : ''));
    var module = { exports: {} };
    __cache[id] = module;
    def(module, module.exports, function (request) {
      return __require(__map[id][request], id);
    });
    return module.exports;
  }

  var __map = {
    "web-demo/entry.js": {"../miniprogram/core/cards.js": "miniprogram/core/cards.js", "../miniprogram/core/rules.js": "miniprogram/core/rules.js", "../miniprogram/core/ai.js": "miniprogram/core/ai.js", "../miniprogram/core/engine.js": "miniprogram/core/engine.js", "../miniprogram/core/levels.js": "miniprogram/core/levels.js", "../miniprogram/core/courses.js": "miniprogram/core/courses.js", "../miniprogram/utils/store.js": "miniprogram/utils/store.js", "../miniprogram/utils/cloud.js": "miniprogram/utils/cloud.js"},
    "miniprogram/core/cards.js": {},
    "miniprogram/core/rules.js": {"./cards": "miniprogram/core/cards.js"},
    "miniprogram/core/ai.js": {"./cards": "miniprogram/core/cards.js", "./mind": "miniprogram/core/mind.js", "./solver": "miniprogram/core/solver.js", "./rules": "miniprogram/core/rules.js"},
    "miniprogram/core/mind.js": {"./cards": "miniprogram/core/cards.js", "./rules": "miniprogram/core/rules.js"},
    "miniprogram/core/solver.js": {"./cards": "miniprogram/core/cards.js", "./rules": "miniprogram/core/rules.js", "./engine": "miniprogram/core/engine.js"},
    "miniprogram/core/engine.js": {"./cards": "miniprogram/core/cards.js", "./rules": "miniprogram/core/rules.js"},
    "miniprogram/core/levels.js": {},
    "miniprogram/core/courses.js": {},
    "miniprogram/utils/store.js": {"../core/levels.js": "miniprogram/core/levels.js", "../core/courses.js": "miniprogram/core/courses.js", "./cloud.js": "miniprogram/utils/cloud.js"},
    "miniprogram/utils/cloud.js": {}
  };

  global.GD = __require("web-demo/entry.js");
})(typeof window !== 'undefined' ? window : this);
