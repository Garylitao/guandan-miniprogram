/**
 * web-demo/app.js — 浏览器版牌桌
 *
 * 这里是「皮肤」：负责渲染与交互。所有掼蛋规则、算牌、出牌理由、
 * 方案排名都直接调用 miniprogram/ 里的同一套引擎（见 bundle.js），
 * 不存在第二份实现，因此浏览器上看到的结果就是小程序上的结果。
 */
(function () {
  'use strict';

  var GD = window.GD;
  if (!GD) { alert('bundle.js 未加载，请先执行： node web-demo/build.js'); return; }

  var C = GD.cards, R = GD.rules, AI = GD.ai, E = GD.engine, L = GD.levels;

  // 真人模式开关（?mode=human）：炸弹不拆。必须在 IIFE 内部设置 —— AI 是这里的
  // 闭包变量，在文件末尾另起一个 IIFE 是拿不到它的（实测 window 上也没有 AI）。
  try {
    // 默认真人模式（炸弹不拆）；?mode=comp 切回竞技模式（强度 +13.8%，但会拆炸弹）。
    var comp = /(?:^|[?&])mode=comp(?:&|$)/.test(location.search || '');
    if (AI.setHumanMode) {
      AI.setHumanMode(!comp);
      window.__humanModeOn = !comp;
      console.log(!comp ? '[真人模式] 炸弹不拆（默认）' : '[竞技模式] 强度优先，会拆炸弹');
    }
  } catch (e) {}

  // ---------------- 常量 ----------------
  var SEAT_NAME = ['你', '下家①', '对家②', '上家③'];
  var SEAT_ROLE = ['我', '下家', '队友', '上家'];
  // 理牌分组顺序（用户指定）：
  //   王 → 级牌 → 红星配(逢人配) → 同花顺 → 炸弹 → 钢板 → 三连对
  //   → 顺子 → 三张(夯) → 三带二 → 对子 → 单张
  // 王 / 级牌 / 逢人配 排最前：它们是最值钱的控制牌，必须一眼看到。
  // 列序（用户 2026-10-23 指定，从左到右按强度）：
  //   四个王 → 炸弹(4/5/6/7/8 张) → 同花顺(大→小) → 顺子(长→短) →
  //   连对 → 钢板 → 三带二 → 对子 → 单张
  // 坑：原来还有"级牌列""配牌列"，把级牌和逢人配从各自牌型里抽出来单独成列，
  // 于是推荐说"三张 2"、手牌里那三张 2 却散在两列 —— 用户："推介的牌型跟手牌不一致"。
  // 现在它们一律留在所属牌型里，只有天王炸单独成列。
  var GROUP_ORDER = {
    joker_bomb: 0, bomb: 1, flush_straight: 2, straight: 3,
    tube: 4, plate: 5, fullhouse: 6, pair: 7, single: 8
  };
  var GROUP_LABEL = {
    joker_bomb: '王炸', flush_straight: '同花顺', bomb: '炸',
    plate: '钢板', tube: '连对', straight: '顺子', triple: '夯',
    fullhouse: '三带二', pair: '对子', single: '单张'
  };
  var AI_DELAY = 520;
  var MAX_STEPS = 600;          // 死局保护：单局最多推进 600 步

  // ---------------- 运行时状态 ----------------
  var game = null;
  var roundNo = 1;
  var teamLevels = [2, 2];
  var lastOrder = null;
  var levelCard = 2;
  var trimLevel = L.LEVELS[0];
  var aiStyle = 'normal';
  var hintMode = 'full';

  var selected = {};            // cardId → true
  var order = [];               // 手动理牌后的 id 顺序
  var customOrder = false;
  var sortMode = 'type';

  var turnSuggest = null;       // 轮到我出牌时的 AI 建议（用于复盘）
  var suggestSig = null;        // 上面那份建议对应的牌局指纹：对不上就作废重算
  var decisions = 0;
  var sameCount = 0;
  var reviewLog = [];
  var busy = false;
  var stepGuard = 0;
  var roundStartLevel = 2;
  var roundSummary = null;        // 本局结算摘要（显示在复盘面板顶部）
  var pendingMatchRestart = false;

  // ---------------- DOM ----------------
  var $ = function (id) { return document.getElementById(id); };
  var els = {};
  var toastTimer = null;

  function initDom() {
    ['m-level', 'm-round', 'm-trick', 'm-myteam', 'm-oppteam', 'm-acc',
      'hand', 'sel-count', 'center-status', 'center-play', 'center-note',
      'panel-hint', 'panel-mem', 'panel-review', 'turn-flag',
      'btn-hint', 'btn-pass', 'btn-play', 'btn-new', 'actionbar', 'btn-next-cta',
      'btn-sort-type', 'btn-sort-rank', 'btn-sort-size', 'btn-sort-reset',
      'sel-level', 'sel-hint', 'toast', 'modal', 'modal-title', 'modal-body', 'modal-ok'
    ].forEach(function (id) { els[id] = $(id); });
    els.seatInfo = [0, 1, 2, 3].map(function (i) { return $('seat-info-' + i); });
    els.played = [0, 1, 2, 3].map(function (i) { return $('played-' + i); });
    els.table = $('table');
  }

  // ============================================================
  // 通用 UI 小工具
  // ============================================================
  function toast(msg, bad) {
    var t = els.toast;
    t.textContent = msg;
    t.className = 'toast on' + (bad ? ' bad' : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.className = 'toast'; }, 2200);
  }

  function modal(title, body) {
    els['modal-title'].textContent = title;
    els['modal-body'].textContent = body;
    els.modal.classList.add('on');
  }

  function el(tag, cls) {
    var d = document.createElement(tag);
    if (cls) d.className = cls;
    return d;
  }

  /**
   * 生成一张扑克牌元素。
   * 牌面只保留左上角的点数+花色；分组纵向排列时这两者并排显示
   * （纵向叠压每张只露一条 15~20px，花色排在第二行会被下一张完全盖住）。
   * 用 .cface 包一层，让「10」这种两位点数也能自动排开，不会和花色打架。
   */
  function makeCard(card) {
    var d = el('div', 'card');
    var joker = card.r >= 15;
    var wild = C.isWild(card, game ? game.level : levelCard);

    var face = el('span', 'cface');
    var rk = el('span', 'crank');
    var su = el('span', 'csuit');

    if (joker) {
      d.classList.add('joker', card.r === 16 ? 'red' : 'black');
      rk.textContent = card.r === 16 ? '大' : '小';
      su.textContent = '王';
    } else {
      d.classList.add(card.s === 1 || card.s === 3 ? 'red' : 'black');
      rk.textContent = C.RANK_CN[card.r];
      su.textContent = C.SUIT_CHAR[card.s];
      if (game && card.r === game.level) d.classList.add('level');
    }
    face.appendChild(rk);
    face.appendChild(su);
    d.appendChild(face);

    if (wild) d.classList.add('wild');
    d.title = C.cardText(card, game ? game.level : levelCard) + (wild ? '（逢人配·万能牌）' : '');
    return d;
  }

  /**
   * 方案里显示的那几张牌。
   * 用户要求："推荐下面接着就放几张扑克，没有扑克不直观" —— 但必须**只放一排**，
   * 所以 .opt-cards 用 nowrap + 负 margin 叠压，牌多也不会折行。
   */
  function cardStrip(cards) {
    var wrap = el('div', 'opt-cards');
    cards.forEach(function (c) { wrap.appendChild(makeCard(c)); });
    return wrap;
  }

  // ============================================================
  // 理牌
  // ============================================================
  /**
   * 按牌型分组。每组 = 一列，列内牌从大到小纵向叠压。
   * 王 / 级牌 / 红星配 单独拎出来放最前面 —— 它们是最值钱的控制牌，
   * 必须一眼看到，不能被埋进顺子/对子里。
   */
  function buildTypeGroups(hand, level) {
    // 逢人配也交给 decompose 找它该扮演的位置，不单独成列
    var joker = [], rest = [];
    hand.forEach(function (c) {
      if (c.r >= 15) joker.push(c);
      else rest.push(c);
    });

    var d = AI.decompose(rest, level);
    var groups = [];
    var used = {};

    (d.groups || []).forEach(function (g) {
      // 三带二：fhCards 是"三张"，fhPair 是"带的那一对" —— 两半都要渲染，
      // 只取 fhCards 会让带的那两张牌永远不显示（用户实测：4 张 3 只画出 3 张）。
      var cs = (g.cards || []).slice();
      if (!cs.length) cs = (g.fhCards || []).concat(g.fhPair || []);
      if (!cs.length) return;
      cs.forEach(function (c) { used[c.id] = 1; });
      groups.push({ type: g.type, cards: cs });
    });
    rest.forEach(function (c) {
      if (!used[c.id]) groups.push({ type: 'single', cards: [c] });
    });

    // 级牌不再单独成列 —— 留在所属牌型里

    // 单张合并成一列：否则会出现十几个只有一张牌的列，反而更乱
    var singles = [];
    groups = groups.filter(function (g) {
      if (g.type === 'single') { singles.push(g.cards[0]); return false; }
      return true;
    });

    var out = [];
    function push(type, cards) {
      if (!cards || !cards.length) return;
      var sorted = cards.slice().sort(function (a, b) {
        var dv = C.singleValue(b, level) - C.singleValue(a, level);
        return dv !== 0 ? dv : a.s - b.s;
      });
      out.push({
        type: type,
        label: (type === 'bomb' ? (cards.length + '炸') : (GROUP_LABEL[type] || type)),
        cards: sorted,
        value: C.singleValue(sorted[0], level)
      });
    }

    // 四个王 = 天王炸，排第一列；不足四个并进单张池
    if (joker.length >= 4) push('joker_bomb', joker);
    else joker.forEach(function (c) { singles.push(c); });
    groups.forEach(function (g) { push(g.type, g.cards); });

    // ---- 兜底校验：手牌里每一张都必须出现在某个组里 ----
    // 注意：singles 还没 push 进 out，必须先把它们也标记为"已显示"，
    // 否则本来就在散牌里的牌会被当成漏牌再补一次 → 一张牌画成两张（用户实测）。
    var shown = {};
    out.forEach(function (gz) {
      (gz.cards || []).forEach(function (c) { shown[c.id] = 1; });
    });
    singles.forEach(function (c) { shown[c.id] = 1; });
    hand.forEach(function (c) {
      if (!shown[c.id]) { singles.push(c); shown[c.id] = 1; }
    });

    push('single', singles);

    out.sort(function (a, b) {
      var ga = GROUP_ORDER[a.type] === undefined ? 11 : GROUP_ORDER[a.type];
      var gb = GROUP_ORDER[b.type] === undefined ? 11 : GROUP_ORDER[b.type];
      if (ga !== gb) return ga - gb;
      return b.value - a.value;
    });
    return out;
  }

  /** 按点数分组：同点数并成一列，便于凑对子/三张/炸弹 */
  function buildRankGroups(hand, level) {
    // 逢人配统一口径：牌型理牌走 decompose，逢人配落在它扮演的那一列
    // （♥2 当 Q 用 -> Q 列 2 张）；大小理牌原来按牌面值 2 分列，Q 列就少一张。
    // 先算出每张逢人配扮演的点数，两种理牌结果一致。
    var serveRank = {};
    try {
      var dAll = AI.decompose(hand, level);
      (dAll.groups || []).forEach(function (g) {
        var cs = g.cards || (g.fhCards || []).concat(g.fhPair || []);
        var wilds = [], others = [];
        cs.forEach(function (c) { (C.isWild(c, level) ? wilds : others).push(c); });
        if (!wilds.length || !others.length) return;
        var cnt = {};
        others.forEach(function (c) { cnt[c.r] = (cnt[c.r] || 0) + 1; });
        var bestR = null, bestShort = -1;
        var need = cs.length / Math.max(1, Object.keys(cnt).length);
        Object.keys(cnt).forEach(function (k) {
          var short = need - cnt[k];
          if (short > bestShort) { bestShort = short; bestR = Number(k); }
        });
        if (bestR !== null) wilds.forEach(function (w) { serveRank[w.id] = bestR; });
      });
    } catch (e) { /* decompose 失败就退回牌面值 */ }

    var by = {};
    hand.forEach(function (c) {
      var rk = (serveRank[c.id] !== undefined) ? serveRank[c.id] : c.r;
      if (!by[rk]) by[rk] = [];
      by[rk].push(c);
    });
    var keys = Object.keys(by).map(Number).sort(function (a, b) {
      var va = C.singleValue(by[a][0], level), vb = C.singleValue(by[b][0], level);
      return vb - va;                       // 大王→小王→级牌→A…→2
    });
    return keys.map(function (k) {
      var cs = by[k].slice().sort(function (x, y) { return x.s - y.s; });
      var label;
      if (k >= 15) label = k === 16 ? '大王' : '小王';
      else label = C.RANK_CN[k] + (k === level ? '级' : '');
      return {
        type: k >= 15 ? 'joker' : (k === level ? 'level' : 'single'),
        label: label, cards: cs, value: C.singleValue(cs[0], level)
      };
    });
  }

  /** 扁平顺序（拖拽理牌、按方案选牌都基于它） */
  function arrangeByType(hand, level) {
    var out = [];
    buildTypeGroups(hand, level).forEach(function (g) { out = out.concat(g.cards); });
    return out;
  }

  function sortCards(hand, mode) {
    var lv = game ? game.level : levelCard;
    if (mode === 'size') return C.sortHand(hand, lv);
    if (mode === 'rank') {
      var o = [];
      buildRankGroups(hand, lv).forEach(function (g) { o = o.concat(g.cards); });
      return o;
    }
    return arrangeByType(hand, lv);
  }

  /** 当前展示顺序（尊重玩家手动拖过的结果） */
  function orderedHand() {
    var hand = game.hands[0];
    if (!customOrder || !order.length) return sortCards(hand, sortMode);
    var byId = {};
    hand.forEach(function (c) { byId[c.id] = c; });
    var out = [], seen = {};
    order.forEach(function (id) {
      if (byId[id] && !seen[id]) { out.push(byId[id]); seen[id] = 1; }
    });
    hand.forEach(function (c) { if (!seen[c.id]) out.push(c); });
    return out;
  }

  // ============================================================
  // 牌局去重：永远不重复同一副牌
  // ============================================================
  var DEAL_KEY = 'gd_seen_deals_v1';
  var seenDeals = null;

  /** 用四家各自的牌拼出这一局的指纹（发牌完全相同才算重复） */
  function dealSignature(hands, level) {
    var parts = [];
    for (var s = 0; s < 4; s++) {
      parts.push(hands[s].map(function (c) { return c.s + '.' + c.r; }).sort().join(','));
    }
    return level + '|' + parts.join('||');
  }

  function loadSeenDeals() {
    if (seenDeals) return seenDeals;
    seenDeals = {};
    try {
      var raw = window.localStorage.getItem(DEAL_KEY);
      if (raw) seenDeals = JSON.parse(raw) || {};
    } catch (e) { seenDeals = {}; }
    return seenDeals;
  }

  function saveSeenDeals() {
    try {
      var keys = Object.keys(seenDeals);
      if (keys.length > 3000) {                    // 防止 localStorage 无限膨胀
        var keep = {};
        keys.slice(keys.length - 2000).forEach(function (k) { keep[k] = 1; });
        seenDeals = keep;
      }
      window.localStorage.setItem(DEAL_KEY, JSON.stringify(seenDeals));
    } catch (e) { /* 隐私模式等场景忽略 */ }
  }

  function seenDealCount() { return Object.keys(loadSeenDeals()).length; }

  /**
   * 建一局，并保证这副牌之前没出现过（用户要求：升到钻石后重复学习，
   * 但内容/牌型/情况都不能和以前一样 —— 永远不允许出现相同牌局）。
   * 随机洗牌本来重复概率极低，这里再加一道显式去重：命中就重洗，
   * 重洗 60 次仍撞（实际不可能）才接受，避免卡死。
   */
  function newGameUnique(opts) {
    var seen = loadSeenDeals();
    var g = null, sig = '';
    for (var attempt = 0; attempt < 60; attempt++) {
      g = new E.Game(opts);
      sig = dealSignature(g.hands, g.level);
      if (!seen[sig]) break;
    }
    seen[sig] = 1;
    saveSeenDeals();
    g.__dealSig = sig;
    return g;
  }

  // ============================================================
  // 开局
  // ============================================================
  function startRound() {
    var lvl = roundNo === 1 ? 2 : levelCard;
    var offer = lastOrder ? { order: lastOrder } : null;
    game = newGameUnique({
      level: lvl,
      teamLevels: teamLevels.slice(),
      tribute: true,
      tributeOffer: offer,
      // 首出座位交给引擎随机（用户要求：首出不一定是自己）。
      // 有进贡时引擎会用进贡/抗贡规则覆盖这个值。
      firstSeat: null
    });
    levelCard = game.level;
    teamLevels = game.teamLevels;
    roundStartLevel = game.level;

    selected = {};
    order = [];
    customOrder = false;
    turnSuggest = null;
    suggestSig = null;
    stepGuard = 0;
    busy = false;

    render();

    if (game.tributeInfo) {
      // 用户要求：「供牌跟还贡的时候…要提示还牌的逻辑是什么，为什么这样还」
      // 所以这里不只报"谁给了谁哪张牌"，而是把**每张备选的取舍理由**都摊开。
      var ti = game.tributeInfo;
      var tl = [];
      if (ti.note) tl.push(ti.note);
      (ti.gifts || []).forEach(function (x) {
        tl.push('');
        tl.push('【进贡】' + SEAT_NAME[x.from] + ' → ' + SEAT_NAME[x.to] + '　' + C.cardText(x.card, game.level));
      });
      (ti.returns || []).forEach(function (x) {
        tl.push('');
        tl.push('【还贡】' + SEAT_NAME[x.from] + ' → ' + SEAT_NAME[x.to] + '　' + C.cardText(x.card, game.level));
        tl.push('　为什么还这张：' + (x.why || '（规则要求不大于 10）'));
        if (x.warning) tl.push('　注意：' + x.warning);
        if (x.considered && x.considered.length) {
          tl.push('　没还这几张，因为：');
          x.considered.forEach(function (c) {
            tl.push('　　' + C.cardText(c.card, game.level) + ' —— ' + c.why);
          });
        }
      });
      if (ti.antiTribute) tl.push('\n抗贡成功：末游摸到两张大王，本局不进贡，而且由末游先出牌。');
      modal('进贡 / 还贡', tl.join('\n'));
    }

    advance();
  }

  /** 推进轮次：轮到 AI 就自动走，轮到我则交还操作权 */
  // 渲染出异常绝不允许带走轮次循环 —— 否则一次 UI 报错就永久卡死牌局。
  var renderErrShown = false;
  function safeRender() {
    try { render(); }
    catch (e) {
      try { console.error('[render]', e); } catch (_) {}
      if (!renderErrShown) {
        renderErrShown = true;
        toast('界面刷新异常（牌局仍在继续）：' + (e && e.message ? e.message : e), true);
      }
    }
  }

  function advance() {
    safeRender();
    if (game.over) { finishRound(); return; }
    if (stepGuard++ > MAX_STEPS) {
      busy = false;
      toast('本局推进异常，已中止（请点「新开一局」）', true);
      return;
    }
    if (game.turn === 0) {
      busy = false;
      turnSuggest = freshSuggest(3);
      renderControls();
      // 轮次回到我手上时**无条件**刷新方案面板。
      // 这里以前挂着 `if (hintMode === 'full')` 的条件，于是面板会停在上一手的
      // 旧方案上：用户点那张旧卡片去出牌，直接撞「压不过」——旧方案是首出时的
      // 三连对，而本墩其实是一张大王。学习场景里「推荐与实际规则打架」是最伤的。
      renderOptions(turnSuggest);
      renderReview();
      return;
    }
    busy = true;
    renderControls();
    setTimeout(function () {
      if (!game || game.over || game.turn === 0) return;
      // AI 决策抛异常也不能让牌局停摆：吃掉异常继续推进，否则画面僵在半路。
      try { aiStep(game.turn); }
      catch (e) { try { console.error('[ai]', e); } catch (_) {} }
      advance();
    }, AI_DELAY);
  }

  /** 电脑玩家走一步 */
  function aiStep(seat) {
    var opt = AI.aiMove(game.snapshot(seat), aiStyle, Math.random);
    var res;
    if (opt && opt.pass) {
      res = game.pass(seat);
    } else if (opt && opt.cards && opt.cards.length) {
      res = game.play(seat, opt.cards);
    } else {
      res = { ok: false };
    }
    // 兜底：AI 被引擎拒绝时不允许卡死牌局
    if (!res.ok) {
      if (game.table.bestMove) {
        var p = game.pass(seat);
        if (!p.ok) forceSmallest(seat);
      } else {
        forceSmallest(seat);
      }
    }
  }

  /** 极端兜底：必须出牌时甩最小的一张 */
  function forceSmallest(seat) {
    var hand = game.hands[seat];
    if (!hand || !hand.length) return;
    var sorted = C.sortHand(hand, game.level);
    var pick = sorted[sorted.length - 1];
    game.play(seat, [pick]);
  }

  // ============================================================
  // 我的操作
  // ============================================================
  function mySelection() {
    var hand = game.hands[0];
    return hand.filter(function (c) { return selected[c.id]; });
  }

  /**
   * 选牌时的实时反馈。
   *
   * 只显示「已选 N 张」的话，用户选了一手不成型的牌也看不出问题 ——
   * 一直到点出牌才被一句「这不是合法牌型」挡回来，还不知道差在哪。
   * 这里当场把牌型（或"不成型"）显示出来。
   */
  function updateSelInfo() {
    var cnt = els['sel-count'];
    if (!cnt || !game) { if (cnt) cnt.textContent = '0 张'; return; }
    var sel = mySelection();
    var n = sel.length;
    if (!n) { cnt.textContent = '0 张'; cnt.className = ''; return; }
    var info = null;
    try { info = R.bestAnalyze(sel, game.level); } catch (e) { info = null; }
    if (info) {
      cnt.textContent = n + ' 张 · ' + (C.TYPE_CN[info.type] || info.type) + ' ✓';
      cnt.className = 'sel-ok';
    } else {
      cnt.textContent = n + ' 张 ✗ 不成型';
      cnt.className = 'sel-bad';
    }
  }

  function doPlay() {
    if (busy || game.over || game.turn !== 0) return;
    var cards = mySelection();
    if (!cards.length) { toast('请先选牌', true); return; }
    // "是不是在顶自己人"必须在出牌**之前**判定：出完牌 table 就变成我的了，再判就晚了。
    var mateLeading = !!(game.table.bestMove && game.table.bestSeat === 2);
    var allOut = (cards.length === game.hands[0].length);

    var res = game.play(0, cards);
    if (!res.ok) {
      // 只说「这不是合法牌型」等于没说：用户以为自己的牌是合法的，完全不知道差在哪。
      // 这里给出现有结构 + 最近的那种合法组合差什么。
      if (/合法牌型/.test(res.error) && R.diagnose) {
        toast('出不了：' + R.diagnose(cards, game.level), true);
      } else {
        toast(res.error, true);
      }
      return;
    }

    // 出完最后一手牌可能**直接结束本局** —— 这时 play() 返回的是 endRound() 的结果
    // （{ ok, roundOver, result }），里面**没有 info**。复盘代码以前直接读 res.info.type，
    // 于是"打完最后一手 → TypeError → 后面的 advance() 根本没走到 → 本局结算画面
    // 永远不显示"，整局看着就是卡死。这里按牌面自己补算 info。
    safeReview({ cards: cards, info: res.info || R.bestAnalyze(cards, game.level),
                 mateLeading: mateLeading, allOut: allOut }, false);
    selected = {};
    advance();
  }

  function doPass() {
    if (busy || game.over || game.turn !== 0) return;
    var res = game.pass(0);
    if (!res.ok) { toast(res.error, true); return; }
    safeReview({ pass: true }, true);
    selected = {};
    advance();
  }

  /** 复盘记录出任何问题都不许阻断出牌流程 —— 它曾经让本局结算永远出不来 */
  function safeReview(opt, opted) {
    try { recordDecision(opt, opted); }
    catch (e) { try { console.error('[review]', e); } catch (_) {} }
  }

  /** 记录这一步与 AI 最优方案的对照，用于复盘与准确率 */
  function recordDecision(playerOption, opted) {
    decisions++;
    var rv = turnSuggest ? AI.review(playerOption, turnSuggest, game.level) : null;
    if (rv && rv.same) sameCount++;

    // 别假设调用方一定传了 info：本局结束时 play() 不返回 info（见 doPlay 的注释）
    var inf = playerOption.info;
    if (!inf && playerOption.cards && playerOption.cards.length) {
      inf = R.bestAnalyze(playerOption.cards, game.level);
    }

    var myText;
    if (playerOption.pass) myText = '不要（过牌）';
    else myText = '出【' + ((inf && (C.TYPE_CN[inf.type] || inf.type)) || '牌型不明') + '】' +
      C.cardsText(playerOption.cards, game.level);

    // 掼蛋最常见的低级失误就是"顶自己人"：本墩最大明明是队友，还压上去。
    // 牌白扔、还把队友的收牌权顶掉（AI 侧已经改成硬规则不犯了，这一条是给用户看的）。
    // 复盘里点名，用户才学得到（他说"在观战里看着不太合理"）。
    var hitMate = !!(playerOption.mateLeading && !playerOption.allOut);
    if (hitMate) myText = '⚠️ ' + myText + '　← 顶自己人（本墩最大是你队友）';

    reviewLog.unshift({
      step: reviewLog.length + 1,
      mine: myText,
      same: !!(rv && rv.same),
      text: rv ? rv.text : '（本局无建议可比对）',
      bestTitle: rv && rv.bestTitle ? rv.bestTitle : '',
      bestReasons: rv && rv.bestReasons ? rv.bestReasons.slice(0, 4) : []
    });
    if (reviewLog.length > 40) reviewLog.length = 40;

    if (hintMode !== 'off' && rv) {
      toast(rv.same ? '✅ 与最优方案一致' : '💡 ' + rv.text, !rv.same);
    }
    // 顶自己人比"和最优方案不一致"重要得多，单独再提示一次，盖在上面
    if (hitMate) {
      setTimeout(function () {
        toast('⚠️ 顶自己人：本墩最大是你队友，这一手压下去牌白扔，还顶掉了他的收牌权。'
          + '除非这一手能让你直接走完，否则该让牌。', true);
      }, 900);
    }
  }

  // ============================================================
  // 本局结束
  // ============================================================
  function finishRound() {
    var r = game.result;
    if (!r) return;
    lastOrder = r.order;
    teamLevels = game.teamLevels.slice();
    levelCard = game.nextRoundLevel();
    roundNo++;

    var lines = [];
    lines.push(r.summary);
    lines.push('');
    r.order.forEach(function (s, i) {
      lines.push(['头游', '二游', '三游', '末游'][i] + '：' + SEAT_NAME[s] +
        (s % 2 === 0 ? '（我方）' : '（对方）'));
    });
    lines.push('');
    lines.push('下一局级牌 ' + levelCard + '（我方 ' + teamLevels[0] + ' / 对方 ' + teamLevels[1] + '）');
    if (game.matchOver) {
      lines.push('');
      lines.push('★ 过 A 获胜！' + (game.matchWinner === 0 ? '我方' : '对方') + '赢下整盘。');
    }
    lines.push('');
    lines.push('本局决策 ' + decisions + ' 次，与最优方案一致 ' + sameCount +
      ' 次，准确率 ' + (decisions ? Math.round(sameCount / decisions * 100) : 0) + '%');

    // 结算摘要挂到「复盘」面板顶部，并把高亮的「继续下一局」放上去
    roundSummary = {
      title: (game.matchOver ? '整盘结束 · ' : '本局结束 · ') + r.summary,
      body: lines.slice(2).join('\n'),
      matchOver: !!game.matchOver
    };
    pendingMatchRestart = !!game.matchOver;

    decisions = 0;
    sameCount = 0;
    render();
    renderReview();
    switchTab('review');
  }

  /** 进入下一局（复盘面板上的高亮按钮） */
  function nextRound() {
    els.modal.classList.remove('on');
    roundSummary = null;
    if (pendingMatchRestart) {
      roundNo = 1;
      teamLevels = [2, 2];
      lastOrder = null;
      pendingMatchRestart = false;
    }
    reviewLog = [];
    startRound();
    switchTab('hint');
    showHint();
  }

  // ============================================================
  // 渲染
  // ============================================================
  function render() {
    if (!game) return;
    renderMeta();
    renderSeats();
    renderHand();
    renderCenter();
    renderControls();
    if (!els['panel-hint'].classList.contains('active') === false) { /* noop */ }
    if (els['panel-mem'].classList.contains('active')) renderMem();
    if (els['panel-review'].classList.contains('active')) renderReview();
  }

  function renderMeta() {
    els['m-level'].textContent = game.level;
    els['m-round'].textContent = roundNo;
    els['m-trick'].textContent = game.trickNo;
    els['m-myteam'].textContent = teamLevels[0];
    els['m-oppteam'].textContent = teamLevels[1];
    els['m-acc'].textContent = decisions ? Math.round(sameCount / decisions * 100) + '%' : '—';
  }

  /**
   * 四家围坐。每家在自己的方位显示：
   *   · 本墩打出的牌
   *   · 「不要」过牌标记（高亮）
   *   · 「本墩最大」标记
   *   · 当前该谁出牌（整块高亮）
   * 中间不再重复展示牌 / 最大者 / 过牌名单（用户要求）。
   */
  function renderSeats() {
    var bestSeat = game.table.bestSeat;
    for (var s = 0; s < 4; s++) {
      var hand = game.hands[s];
      var out = game.finished.indexOf(s) >= 0;
      var isTurn = game.turn === s && !game.over;
      var teammate = s === 2;

      // 玩家的出牌区：取本墩里该家最后打出的一手
      var played = [];
      for (var i = game.roundLog.length - 1; i >= 0; i--) {
        var rec = game.roundLog[i];
        if (rec.trickNo !== game.trickNo) break;
        if (rec.seat === s && !rec.pass) { played = rec.cards; break; }
      }
      var passedNow = game.table.passed.indexOf(s) >= 0;
      els.played[s].innerHTML = '';
      els.played[s].classList.toggle('was-passed', passedNow && played.length > 0);
      // 用户 2026-11-20：同一墩里前面出过的牌，在别人接牌之后要退到后面并虚化，
      // 只突出当前最大的那一手。否则先出的牌和后接的牌视觉权重一样，看不出谁在压谁。
      var isBestHere = (bestSeat === s);
      els.played[s].classList.toggle('was-over', played.length > 0 && !isBestHere);
      // 已经过了牌的座位，上一手的牌要**明显弱化**：
      // 用户看图2 时把「对家② 不要」下面挂的 A♥ 当成了它本墩出的牌，
      // 于是觉得「本墩最大」挂错人了（其实 A♥ 是它更早一手，小王才是最大）。
      played.forEach(function (c) { els.played[s].appendChild(makeCard(c)); });

      var box = document.getElementById('seat-box-' + s);
      if (box) {
        box.classList.toggle('is-turn', isTurn);
        box.classList.toggle('is-best', bestSeat === s && !out && !passedNow);
      }
      var pw = document.getElementById('passed-' + s);
      if (pw) {
        pw.classList.toggle('on', passedNow);
        pw.textContent = passedNow ? '不要' : '';
      }

      if (s === 0) {
        // 用户要求：自己出完也要显示名次（头游/二游/三游/末游）。
        // 原来这里直接 continue，只有在别人的座位卡上才有名次徽章。
        var mineWrap = document.querySelector('.selected-info');
        if (mineWrap) {
          var mine = document.getElementById('my-rank');
          if (!mine) {
            mine = document.createElement('span');
            mine.id = 'my-rank';
            mine.className = 'badge done';
            mine.style.marginLeft = '8px';
            mineWrap.appendChild(mine);
          }
          if (out) {
            mine.textContent = '你 · ' + ['头游', '二游', '三游', '末游'][game.finished.indexOf(0)];
            mine.style.display = '';
          } else {
            mine.style.display = 'none';
          }
        }
        continue;   // 自己那行的其余信息在 handbar 里
      }

      var info = els.seatInfo[s];
      info.className = 'seat-info' + (teammate ? ' teammate' : '') + (isTurn ? ' active' : '');
      info.innerHTML = '';

      var nm = el('span', 'nm');
      nm.textContent = SEAT_NAME[s];
      info.appendChild(nm);

      var role = el('span', 'badge');
      role.textContent = teammate ? '队友' : '对手';
      info.appendChild(role);

      var cnt = el('span', 'cnt');
      cnt.textContent = hand.length + ' 张';
      info.appendChild(cnt);

      if (out) {
        var done = el('span', 'badge done');
        done.textContent = ['头游', '二游', '三游', '末游'][game.finished.indexOf(s)];
        info.appendChild(done);
      } else if (hand.length <= 2) {
        var danger = el('span', 'badge danger');
        danger.textContent = '快走完了！';
        info.appendChild(danger);
      }

      if (!out && bestSeat === s && !passedNow) {
        var top = el('span', 'badge lead');
        top.textContent = '本墩最大';
        info.appendChild(top);
      }
    }
  }

  function renderCenter() {
    // 中间只留一行状态：谁在出牌、需要压过什么。
    // 牌、最大者、过牌名单都不在这里重复显示（用户要求），改到各家方位。
    els['center-play'].innerHTML = '';

    var best = game.table.bestMove;
    if (game.over) {
      els['center-status'].textContent = '本局结束';
    } else if (best) {
      els['center-status'].textContent = '第 ' + game.trickNo + ' 墩 · 轮到 ' + SEAT_NAME[game.turn] +
        '\n需压过 ' + R.explainType(best.info);
    } else {
      els['center-status'].textContent = '第 ' + game.trickNo + ' 墩 · ' + SEAT_NAME[game.turn] + ' 首出';
    }
    els['center-note'].textContent = '';
  }

  function renderHand() {
    var hand = orderedHand();
    var wrap = els.hand;
    wrap.innerHTML = '';

    // 分组纵向排列：牌型理牌 / 点数理牌。手动拖过之后退回两排码牌
    // （拖拽得到的是自定义顺序，没有分组可言）。
    var grouped = (sortMode === 'type' || sortMode === 'rank') && !customOrder;
    wrap.className = 'hand ' + (grouped ? 'grouped' : 'rows');

    // 手牌出完必须在这里拦住，不能把空数组丢给分组渲染。
    // 踩过的坑：分组渲染里 `for (i = 0; i < Math.max(1, groups.length); i++) groups[i].cards`
    // 会对 undefined 取属性 → TypeError → render()/advance() 整条轮次链断掉 →
    // 画面永久停住（用户："到这里卡住了"：手牌区空了、中心还显示"你首出"、
    // 三个按钮全在但怎么点都没反应）。而每个玩家出完牌都必然踩到这一次。
    if (!hand.length) {
      var done = el('div', 'hand-done');
      done.textContent = '✅ 你本局的牌已经出完';
      wrap.appendChild(done);
      els['sel-count'].textContent = '0 张';
      return;
    }

    if (grouped) renderHandGrouped(hand);
    else renderHandRows(hand);

    updateSelInfo();
  }

  /**
   * 列标签缩写：列窄的时候「三带二」「同花顺」放不下会溢出去撞邻列。
   * 牌宽 >= 34px 用全称，否则用缩写（两字以内，10px 字号能塞进 20px 的列）。
   */
  var LABEL_SHORT = {
    '三带二': '三带', '连对': '连对', '顺子': '顺', '单张': '单',
    '对子': '对', '钢板': '板', '炸弹': '炸', '同花顺': '同花',
    '天王炸': '天炸', '王': '王', '级牌': '级', '配': '配'
  };
  function labelFor(label, cw) {
    if (!label) return '';
    if (cw >= 34) return label;
    return LABEL_SHORT[label] || label.slice(0, 1);
  }

  /**
   * 分组纵向排列：每个牌型一列，列内从大到小竖着叠，列下有牌型标签。
   *
   * 尺寸全部按「必须一屏放下」反推（用户要求：横竖都不许靠滑动才能看见其余的牌）：
   *   横向 —— 列数 N 定牌宽：CW = 可用宽 / N
   *   纵向 —— 每列张数 K 定叠压步长：step = 可用高 / K
   * 列内只露出「点数 + 花色」那一条（15~20px），够认牌即可，不留多余间距。
   */
  function renderHandGrouped(hand) {
    var wrap = els.hand;
    var lv = game.level;
    var groups = sortMode === 'rank' ? buildRankGroups(hand, lv) : buildTypeGroups(hand, lv);

    var W = wrap.clientWidth || wrap.offsetWidth || 340;
    var H = wrap.clientHeight || 186;

    // ---- 布局规则（用户指定）----
    // ① 每个牌型组固定占**一列**，不再拆成两列（拆两列看着乱，还容易点错）。
    // ② 列底下的牌型标注（王/炸/顺子…）整块去掉，省下的高度全给叠压步长。
    // 于是列数 = 组数，是个定值 → 牌宽直接算出来，不需要再二分。
    var n = Math.max(1, groups.length);
    var gap = n > 12 ? 1 : (n > 8 ? 3 : 5);
    // 牌宽**量化**到 6px 档位：否则出掉一组牌（列数 8→7）牌宽就从 52 跳到 61，
    // 用户看到的就是「出完牌剩下的牌忽宽忽窄」（pass 不改列数，所以"过牌又恢复正常"）。
    var rawWidest = Math.floor((W - 14 - (n - 1) * gap) / n);
    var widest = Math.max(13, Math.min(58, Math.floor(rawWidest / 6) * 6));

    // 最高的一组有几张 —— 它决定步长，步长决定字号，字号又决定牌高和牌宽。
    var maxK = 1, i, kk;
    // 循环上界必须是 groups.length —— n 被 Math.max(1, …) 兜成了 1，
    // 空手牌时 groups[0] 是 undefined，取 .cards 直接抛 TypeError。
    for (i = 0; i < groups.length; i++) { kk = groups[i].cards.length; if (kk > maxK) maxK = kk; }

    // ---- 全手牌统一字号（用户："牌的字体大小要一样才美观"）----
    // 原来按列各自算字号：1 张的列 19px、5 张的列 8px，同一屏差一倍多，看着不整齐。
    // 现在只有一个字号：从大到小试，取"所有列都塞得下"的最大值。
    // 推导链：字号 → 条带高度 step ≈ 字号/0.95（数字必须比条带矮，否则被下一张切掉）
    //        → 一组 k 张需要 CH + (k-1)*step ≤ 可用高 → 牌高
    //        → 牌宽 = 牌高/1.36，再受列数和容器宽度限制。
    // 所以"统一字号"必然要收一点牌面尺寸，这是用户已授权过的取舍（"放不下可以整体缩小"）。
    // ⚠️ 必须**永远**预留选中态上移的那 5px：否则一选中，可用高度就少 5px，
    // 牌高/字号跟着重算 → 整手牌重排、位置乱跳，用户会"点不到刚瞄好的那张"。
    // 选中态**不改几何**：以前上抬 5px，选中一张就把它上面那张的可见条带吃掉 5px，
    // 用户描述成「后面那张自动缩下去藏在后面」。改成只靠描边+亮底+光晕表达选中，
    // 位置一寸都不动 —— 选 1 张和选 6 张，其余每张的坐标完全一样。
    var SEL_UP = 0;
    var availH = H - 8 - SEL_UP;              // 去掉容器上下 padding + 预留选中上移
    var UNI_FS = 9, UNI_STEP = 8, CW = 26, CH = 35;
    for (var f = 17; f >= 9; f--) {
      var st = Math.max(6, Math.ceil(f / 0.95));
      var chFit = maxK > 1 ? availH - (maxK - 1) * st : availH;
      var cwFit = Math.min(widest, Math.floor(chFit / 1.36));
      if (cwFit >= 26 && chFit >= 26) {
        UNI_FS = f; UNI_STEP = st; CW = Math.min(cwFit, 96); CH = Math.round(CW * 1.36);
        break;
      }
    }
    // 极端挤的牌（一组十几张）也要能一屏放下：宁可牌再小，绝不裁切
    if (UNI_FS === 9) {
      var stMin = Math.max(4, Math.floor((availH - 24) / Math.max(1, maxK - 1)));
      UNI_STEP = Math.min(UNI_STEP, Math.max(4, stMin));
      // 牌高不要照朴克 1.36 比例 —— 手牌只露最上面一条（点数+花色），
      // 牌做得越"矮"，省下的高度就越多地变成"每张露出的条带"。
      // 20 宽 × 27 高时条带只剩 8px（字 8px，手指点不准）；改成 20 宽 × 18 高，
      // 条带能到 ~10px，字号也能跟上。上限仍受 1.36 约束，避免牌被拉宽走形。
      CH = Math.max(16, Math.min(availH - (maxK - 1) * UNI_STEP, Math.round(widest * 1.36), 22));
      // 宽屏上横向常有一大半空着（6 列只占 130px / 手牌区 584px），
      // 所以牌宽可以比牌高更大 —— 牌越宽，点数+花色能用的字号越大。
      // 牌宽必须有个**死上限**。原来写成 max(CH, 34) —— 手牌区被拉高后 CH 涨到 73，
      // 牌宽上限跟着变成 73，8 组 × 73 = 584px 撑爆手牌区，列与列互相重叠（用户截图）。
      // 34px 是实测既能放下"点数+花色"、又不会把列挤在一起的宽度。
      // 44px 是「两位数点数 + 花色」并排放得下的宽度（10♣ 在 34px 时花色会被挤到框外）。
      // 52px：容得下「大王」「小王」两个汉字（最宽的内容，比 10♠ 还宽）
      CW = Math.max(13, Math.min(widest, 88));
      // 字号跟着条带一起放大：条带撑开后，牌面字还是 9px 就白撑了（用户：看不清、点不准）。
      // 上限 12px —— 再大就超出 20px 宽的牌面了。
      if (maxK > 1) UNI_FS = Math.max(8, Math.min(12, UNI_STEP));
    }

    // ---- v196：牌宽用**固定值**，不按宽度均分（对齐大掼蛋）----
    // 参考图实测：牌宽约 50 CSS px（100 物理），竖叠每张露 30 CSS，13 列横向排开。
    // 牌宽是固定的，组数多就横向滚动、组数少也不变宽 —— 之前按张数/组数均分都错。
    try {
      CW = 52;
      CH = 71;
      UNI_FS = 16;
      UNI_STEP = 30;
    } catch (e) {}
    // ---- 露出条带：手牌区有富余高度就撑开 ----
    // 27 张牌时每张只有 21px 宽，字号被压到 9px，条带只有 8px —— 手指(~40px)根本点不准，
    // 而且看上去"只露出一条缝"，用户以为牌被藏起来了。
    // 条带不需要跟字号一样高：条带 = 每张露出的部分，只要放得下点数和花色就行，
    // 上限取 max(9, 字号*1.35) 并再夹到 15px（再高就浪费高度、手牌区会空）。
    if (maxK > 1) {
      var spareH = availH - CH;
      if (spareH > 0) {
        var stepFit = Math.floor(spareH / (maxK - 1));
        // 上限从 15 提到 20：叠压列每张只露 18px 时，手指(~40px)点偏一点
        // 就会落到相邻那张上 —— 选 4 张结果只选中 2 张（用户实测）。
        var stepCap = Math.max(12, Math.min(20, Math.round(UNI_FS * 1.6)));
        UNI_STEP = Math.max(UNI_STEP, Math.min(stepFit, stepCap));
      }
      // 字号必须在条带**定下来之后**再放大：字不能高于条带（否则被下一张切掉），
      // 也不能超宽（点数+花色并排约需 2 倍字号）。之前赋值在撑开之前，字号一直是 8px。
      // 字号上限必须由**牌宽**算出来，而且要用 Math.min 压住 —— 原来写的是 Math.max，
      // 只会把字号抬高、永远压不下来，于是牌宽 34px 时字号还是 17px，
      // 「10♣」这种两位数点数+花色要 40px，花色直接掉出牌框（用户截图）。
      // 最宽内容 ≈ 2.0×字号（10 一个半字宽 + 花色一个字宽）+ 6px 内边距。
      var fsByWidth = Math.floor((CW - 10) / 1.9);
      UNI_FS = Math.max(8, Math.min(UNI_FS, fsByWidth, UNI_STEP));
    }

    // 保险：按真实列数算完总宽仍超（转屏那一瞬间容器宽度可能还没稳定），再夹一次
    if (n * CW + (n - 1) * gap > W - 14) {
      CW = Math.max(13, Math.floor((W - 14 - (n - 1) * gap) / n));
      CH = Math.min(CH, Math.round(CW * 1.36));
    }

    // 牌宽是被高度约束的（27 张牌时每列只有 20px 宽），横向其实空着一大半 ——
    // 实测 7 列 × 20px = 140px，而手牌区宽 584px，右边 440px 全空。
    // 把富余宽度均摊成列间距：既好看，也降低"点到隔壁那张"的概率。
    var usedW = n * CW + (n - 1) * gap;
    var freeW = (W - 14) - usedW;
    if (n > 1 && freeW > 0) {
      gap = Math.min(26, gap + Math.floor(freeW / (n - 1)));
    }

    wrap.style.setProperty('--cw', CW + 'px');
    wrap.style.setProperty('--ch', CH + 'px');
    wrap.style.setProperty('--gap', gap + 'px');
    // 字号写在容器上，所有列共用同一个值 —— 这一条就是"字体大小一样"
    wrap.style.setProperty('--sel-up', SEL_UP + 'px');
    wrap.style.setProperty('--fs', UNI_FS + 'px');

    groups.forEach(function (g) {
      var col = el('div', 'hand-group g-' + g.type);
      var stack = el('div', 'hg-stack');
      var k = g.cards.length;

      // 步长全列统一：字号要一样，而字号是由条带高度决定的，所以条带也必须一样。
      // 一组 k 张 = 一张整张 + (k-1) 个统一步长，张数最多的那组刚好塞满容器。
      var step = k > 1 ? Math.min(CH - 4, UNI_STEP) : 0;

      g.cards.forEach(function (c, idx) {
        var cardEl = makeCard(c);
        cardEl.dataset.cid = c.id;
        if (selected[c.id]) cardEl.classList.add('sel');
        bindCard(cardEl, c, g.cards, idx, stack, true);
        cardEl.style.marginTop = idx === 0 ? '0' : (step - CH) + 'px';
        cardEl.style.zIndex = idx;
        stack.appendChild(cardEl);
      });

      // 点选：按「点在哪张牌露出来的那一条上」判定，不用浏览器的命中测试。
      // 叠压的列里命中测试会把落点判给压在上面的那张；一旦选中几张、它们向上抬起，
      // 就会盖住上面那张的条带 → 想取消上面那张点不动（用户实测的原话）。
      // 这里按可见条带 [第 i 张顶, 第 i+1 张顶) 归属，最后一张整张可见。
      stack.addEventListener('click', (function (cards) {
        return function (ev) {
          if (drag && drag.moved) return;
          if (busy || game.over || game.turn !== 0) return;
          var kids = Array.prototype.slice.call(stack.children);
          if (!kids.length) return;
          // SEL_UP 已经改成 0（选中的牌完全不位移），rect 就是真实布局位置，
          // 直接用 rect 最可靠。
          // 旧写法把 offsetTop（相对**最近定位祖先**）和 rect.top（**视口**）
          // 混在一起加减 —— 两个坐标系不同，算出来的条带边界是偏的，
          // 叠压列里就会出现"第 4 张怎么点都点不到"（用户实测）。
          var rects = kids.map(function (el2) { return el2.getBoundingClientRect(); });
          var tops = rects.map(function (r2) { return r2.top; });
          var y = ev.clientY, idx = -1;
          for (var q = 0; q < kids.length; q++) {
            var top = tops[q];
            var bottom = (q < kids.length - 1) ? tops[q + 1] : (rects[q].bottom + 1);
            if (y >= top && y < bottom) { idx = q; break; }
          }
          if (idx < 0) idx = y < tops[0] ? 0 : kids.length - 1;
          var el2 = kids[idx];
          var cid = el2.dataset.cid, c = null;
          for (var w2 = 0; w2 < cards.length; w2++) {
            if (String(cards[w2].id) === String(cid)) c = cards[w2];
          }
          if (!c) return;
          if (selected[c.id]) delete selected[c.id]; else selected[c.id] = true;
          el2.classList.toggle('sel');
          // 给所有选中的牌重新编号：角标显示 1/2/3/4，
          // 一眼就能看出"我选了四张"，不用去数右上角的勾（用户实测：勾看不出数量）。
          var ord = 0;
          Array.prototype.forEach.call(document.querySelectorAll('.card.sel'), function (cc) {
            cc.dataset.ord = String(++ord);
          });
          updateSelInfo();
        };
      })(g.cards));

      col.appendChild(stack);
      wrap.appendChild(col);
    });
  }

  /** 两排码牌：按大小理牌，或手动拖过之后 */
  function renderHandRows(hand) {
    var wrap = els.hand;
    var wrapW = wrap.clientWidth || wrap.offsetWidth || 340;

    var n = hand.length;
    // 用户要求：全部塞进左右两组按钮之间、右边依次压左边、只露点数和花色。
    // 原来这里按 n/2 拆成两行，每行只算自己那十几张的间距，于是间距被撑满、
    // 完全没有压叠。改成单行：27 张一起分那段横向空间，自然就会压起来。
    var rows = [hand];

    rows.forEach(function (row) {
      if (!row.length) return;
      var rowEl = el('div', 'hand-row');

      row.forEach(function (c) {
        var cardEl = makeCard(c);
        cardEl.dataset.cid = c.id;
        if (selected[c.id]) cardEl.classList.add('sel');
        bindCard(cardEl, c, row, 0, rowEl);
        rowEl.appendChild(cardEl);
      });
      wrap.appendChild(rowEl);

      // 牌宽从真实渲染结果量取：CSS 断点改了这里不用跟着改
      var probe = rowEl.querySelector('.card');
      var CW = (probe && probe.offsetWidth) ? probe.offsetWidth : 40;
      // 用行元素自己的实际宽度算可用空间：外层 #hand 左右留了 128px 给两侧按钮，
      // 用 wrapW（容器宽）会把留白也当成可用空间，导致牌被推到可视区外面。
      // 从 #hand 容器本身量宽度（rowEl.clientWidth 会随内容撑开，量不出约束），
      // 再扣掉左右两组按钮各占的 130px，剩下的才是牌能用的横向空间。
      // 量视口宽度，不能量 #hand —— 它会被内容撑大，量出来的是虚高值
      // （前面几版就是栽在这里：算出的可用空间永远比真实的大）。
      // 左右两组按钮各占 130px（8 边距 + 110 宽 + 12 缓冲），先扣掉。
      var viewportW = window.innerWidth || document.documentElement.clientWidth || wrapW;
      var sideReserve = 260;
      var avail = viewportW - sideReserve - CW - 4;
      // 用户要求：27 张要全部塞进左右按钮之间 → 下限放宽到 8px（只露数字+花色）
      var step = row.length > 1 ? Math.max(8, Math.min(46, avail / (row.length - 1))) : 0;

      Array.prototype.forEach.call(rowEl.children, function (cardEl, i) {
        cardEl.style.marginLeft = i === 0 ? '0' : (step - CW) + 'px';
        cardEl.style.zIndex = i;
      });
    });
  }

  // ---------------- 手牌交互：点选 + 拖拽理牌 ----------------
  var drag = null;

  function bindCard(cardEl, card, row, index, rowEl, grouped) {
    // ---- 分组模式：只走"点选"，一律不挂拖拽 ----
    // 坑（用户实测"点牌没反应、出牌也没反应、多点几下牌就全没了"）：
    //   ① 拖拽一旦启动就置 drag.moved，而 click 处理器开头就是
    //      `if (drag && drag.moved) return;` —— 手机上手指微动就会触发拖拽判定，
    //      于是后面所有点击全被吞掉，看起来就是"点了没反应"。
    //   ② 拖拽成功会置 customOrder = true，而
    //      `grouped = (sortMode==='type'||'rank') && !customOrder`，
    //      分组因此失效 → 整手牌从"分组叠列"切成"两排横铺" → 看着像牌消失了。
    // 分组模式下"列内顺序"本来就没有意义（列是按牌型分好的），拖拽纯属误触，所以关掉。
    // 选牌交给 .hg-stack 上的统一处理器（见 renderHandGrouped），按可见条带判定。
    if (grouped) return;

    cardEl.addEventListener('click', function (e) {
      if (drag && drag.moved) return;            // 刚拖过，不当点击
      if (busy || game.over || game.turn !== 0) return;
      if (selected[card.id]) delete selected[card.id];
      else selected[card.id] = true;
      cardEl.classList.toggle('sel');
      updateSelInfo();
    });

    cardEl.addEventListener('pointerdown', function (e) {
      if (e.button !== 0) return;
      drag = { card: card, index: index, startX: e.clientX, startY: e.clientY, moved: false, el: cardEl, row: row };
    });

    cardEl.addEventListener('pointermove', function (e) {
      if (!drag || drag.card.id !== card.id) return;
      var dx = Math.abs(e.clientX - drag.startX);
      var dy = Math.abs(e.clientY - drag.startY);
      if (!drag.moved && dx < 7 && dy < 7) return;
      drag.moved = true;
      cardEl.classList.add('dragging');

      var under = document.elementFromPoint(e.clientX, e.clientY);
      var target = under && under.closest ? under.closest('.card') : null;
      document.querySelectorAll('.hand .card.drop-target').forEach(function (x) {
        x.classList.remove('drop-target');
      });
      if (target && target !== cardEl && target.dataset.cid) {
        target.classList.add('drop-target');
      }
    });
  }

  document.addEventListener('pointermove', function (e) {
    if (!drag) return;
    var dx = Math.abs(e.clientX - drag.startX);
    var dy = Math.abs(e.clientY - drag.startY);
    if (!drag.moved && dx < 7 && dy < 7) return;
    drag.moved = true;
    drag.el.classList.add('dragging');
    var under = document.elementFromPoint(e.clientX, e.clientY);
    var target = under && under.closest ? under.closest('.card') : null;
    document.querySelectorAll('.hand .card.drop-target').forEach(function (x) {
      x.classList.remove('drop-target');
    });
    if (target && target !== drag.el && target.dataset.cid) target.classList.add('drop-target');
  });

  document.addEventListener('pointerup', function (e) {
    if (!drag) return;
    var d = drag;
    drag = null;
    d.el.classList.remove('dragging');
    document.querySelectorAll('.hand .card.drop-target').forEach(function (x) {
      x.classList.remove('drop-target');
    });
    if (!d.moved) return;

    var under = document.elementFromPoint(e.clientX, e.clientY);
    var target = under && under.closest ? under.closest('.card') : null;
    if (!target || !target.dataset.cid || target.dataset.cid === d.card.id) return;

    // 把拖动牌搬到目标位置
    var cur = orderedHand().map(function (c) { return c.id; });
    var from = cur.indexOf(d.card.id);
    var to = cur.indexOf(target.dataset.cid);
    if (from < 0 || to < 0) return;
    cur.splice(from, 1);
    cur.splice(to, 0, d.card.id);
    order = cur;
    customOrder = true;
    setTimeout(function () { renderHand(); }, 0);
  });

  function renderControls() {
    // 手牌已出完就不该再有可点的出牌按钮（点了没反应，看着就像卡死）
    var myTurn = !game.over && game.turn === 0 && !busy && game.hands[0].length > 0;
    els['btn-play'].disabled = !myTurn;
    els['btn-hint'].disabled = game.over || hintMode === 'off';
    els['btn-pass'].disabled = !myTurn || !game.table.bestMove;

    // 一局结束后把整条操作条换成一个大按钮 —— 用户反馈原来只放在右侧窄栏里
    // 那个提示太小、不吸引人点。刚出完牌视线就在操作条上，这里最抓得住。
    var over = !!game.over;
    els['actionbar'].classList.toggle('round-over', over);
    // 「继续下一局」弹在牌桌正中，靠 table 上的 is-over 类控制显隐
    if (els.table) els.table.classList.toggle('is-over', over);
    if (over) {
      els['btn-next-cta'].textContent =
        (roundSummary && roundSummary.matchOver) ? '★ 开始新的一盘' : '▶ 继续下一局';
    }

    if (game.over) {
      els['turn-flag'].textContent = '本局已结束';
      els['turn-flag'].className = 'turn-flag';
    } else if (myTurn) {
      els['turn-flag'].textContent = game.table.bestMove
        ? '轮到你了 · 需要压过 ' + R.explainType(game.table.bestMove.info)
        : '轮到你首出（本轮由你开路）';
      els['turn-flag'].className = 'turn-flag mine';
    } else {
      els['turn-flag'].textContent = SEAT_NAME[game.turn] + ' 思考中…';
      els['turn-flag'].className = 'turn-flag';
    }
  }

  // ============================================================
  // 出牌方案面板
  // ============================================================
  function reasonClass(text) {
    if (/^记牌/.test(text)) return 'record';
    if (/^算牌/.test(text)) return 'calc';
    if (/^压制代价|^牌力账|^手数/.test(text)) return 'cost';
    if (/^注意|^提醒|^代价|^风险估算：约 [6-9]|^风险估算：约 1/.test(text)) return 'warn';
    return '';
  }

  function tagClass(t) {
    if (/风险|危险|顶队友|拆牌|消耗大牌|失去控制|高风险/.test(t)) return '风险';
    return '好';
  }

  function renderOptions(res) {
    var panel = els['panel-hint'];
    panel.innerHTML = '';

    if (!res || !res.options.length) {
      panel.innerHTML = '<div class="empty">当前没有可选方案（手牌已打完或牌局结束）。</div>';
      return;
    }

    var head = el('div', 'empty');
    // 一手都压不过时（比如本墩是一张大王、手上又没炸弹），必须明说，
    // 不能让用户以为"是不是漏了方案"。
    //
    // 配色坑：这里原来用内联 `head.style.color = '#ffd479'`（浅金），
    // 而右栏 .side 的底是米白渐变 rgba(251,246,234) → 对比度只有约 1.4:1，
    // 等于隐形（用户："黄色字体看不清楚"）。深色字压浅色底才看得见，
    // 所以改用 .no-legal 这个类（深棕字 + 淡黄底 + 左侧橙条）。
    if (res.options.length === 1 && res.options[0].isPass) {
      var rq = trickReq();
      head.className = 'no-legal';
      head.textContent = '压不过：本墩是【' + (rq ? R.explainType(rq) : '?') +
        '】，手上没有更大的同类型牌、也没有炸弹 —— 只能过牌。';
    } else {
      head.style.padding = '2px 4px 8px';
      head.textContent = res.options.length + ' 个方案（按推荐指数排序）';
    }
    panel.appendChild(head);


    res.options.forEach(function (o) {
      var box = el('div', 'opt rank' + o.rank);

      var h = el('div', 'opt-head');
      var rk = el('div', 'opt-rank');
      rk.textContent = o.rank;
      h.appendChild(rk);

      var title = el('div', 'opt-title');
      title.textContent = o.title;
      h.appendChild(title);

      var sc = el('div', 'opt-score');
      sc.textContent = '推荐指数 ' + o.normalized;
      if (o.isPass) sc.textContent = '过牌';
      h.appendChild(sc);
      box.appendChild(h);

      var body = el('div', 'opt-body');

      // 浮层里不再画牌面 —— 用户要求：推荐要出的牌在**手牌里变暗**就行，
      // 浮层只写理由（大掼蛋的「提示」也是这个做法，避免同一手牌在两处重复出现）。

      var ul = el('ul', 'reasons');

      // 理由里用 **xxx** 表示强调 —— 以前直接 textContent，页面上真的显示成 "**结构**"。
      // 这里切成真加粗；同时只显示最重要的 4 条（用户要求"理由精炼、字数尽量少"，
      // 实测开局一张卡能写 10 来条、高 541px，右栏 199px 根本看不完）。
      var bold = function (host, txt) {
        String(txt).split(/\*\*/).forEach(function (seg, i) {
          if (!seg) return;
          if (i % 2 === 1) {
            var b = document.createElement('b');
            b.textContent = seg;
            host.appendChild(b);
          } else {
            host.appendChild(document.createTextNode(seg));
          }
        });
      };
      // 推演结论：理由里那条"推演：..."已经单独渲染成蓝条，这里过滤掉避免重复
      var shownReasons = (o.reasons || []).filter(function (t) { return !/^推演：/.test(String(t)); }).slice(0, 2);

      // 用户要求："顺子、钢板、炸弹下面那几个逻辑跟下面的推理文字放在一起"。
      // 原来标签单独占一行（结构优化 / 压制代价高 / 失去控制），右栏本来就窄，
      // 白白吃掉一行高度；现在作为理由列表的第一行，跟推理文字连成一块。
      if (o.tags && o.tags.length) {
        var tagLi = el('li', 'tagline');
        // 去重 + 最多 3 个：引擎可能对同一件事重复打标（实测出现过「拆牌 · 拆牌 · 拆牌」），
        // 而且 6 个标签会铺成 3 行，比原来单独一行更占高度。
        var uniqTags = [];
        o.tags.forEach(function (t) {
          var k = String(t).trim();
          if (k && uniqTags.indexOf(k) < 0 && uniqTags.length < 2) uniqTags.push(k);
        });
        uniqTags.forEach(function (t, i) {
          if (i) tagLi.appendChild(document.createTextNode(' · '));
          var sp = el('span', 'tag ' + tagClass(t));
          sp.textContent = t;
          tagLi.appendChild(sp);
        });
        ul.appendChild(tagLi);
      }

      // 推演/概率一律不显示 —— 用户两次明确要求：这是教人打牌的产品，
      // 靠"我们自己 AI 跑出来的概率"教不出东西，只能靠算牌读数。
      // 引擎内部仍然跑蒙特卡洛参与打分，但**绝不往界面上糊百分比**。
      // （上一轮清理只查了 ai.js 的 reasons，漏掉了前端这个徽标，v129 删掉。）

      shownReasons.forEach(function (txt) {
        var li = el('li', reasonClass(txt));
        bold(li, txt);
        ul.appendChild(li);
      });
      body.appendChild(ul);

      var foot = el('div', 'opt-tags');
      foot.style.marginTop = '8px';
      foot.style.marginBottom = '0';
      var f1 = el('span', 'tag');
      f1.textContent = '出完还剩 ' + o.turnsAfter + ' 手';
      foot.appendChild(f1);
      // 读牌结论放最显眼的位置、说人话：用户明确要求"用这一局打出来的牌推算"，
      // 不要"大样本算出来的百分比"。百分比降级成一个不起眼的小标签留在下面。
      if (!o.isPass && o.read && o.read.lines && o.read.lines.length) {
        var rl = el('div', 'opt-read');
        rl.textContent = (o.read.lockAll ? '🔒 收牌权锁定：' : '🔍 读牌：') + o.read.lines.slice(0, 2).join('；');
        body.appendChild(rl);
      }
      if (!o.isPass && o.read && o.read.mate && o.read.mate.left > 0 && o.read.mate.why) {
        var rm = el('div', 'opt-read mate');
        rm.textContent = '🎁 队友：' + o.read.mate.why +
          (o.read.mateTakes ? ' → 这手他接得住' : '');
        body.appendChild(rm);
      }
      // 开局（三家都还有二十来张）不显示概率 —— 用户明确要求。
      if (!o.isPass && typeof o.prob === 'number' && !(res && res.phase === 'early')) {
        var f2 = el('span', 'tag');
        f2.textContent = '被压概率 ' + Math.round(o.prob * 100) + '%';
        foot.appendChild(f2);
      }

      // 「用这个方案」= 把这些牌直接选中，点完就能出牌
      var useBtn = el('button', 'btn tiny primary opt-use');
      useBtn.textContent = o.isPass ? '按此方案过牌' : '用这个方案';
      useBtn.addEventListener('click', function () { applyOption(o); });
      foot.appendChild(useBtn);
      body.appendChild(foot);

      box.appendChild(body);
      panel.appendChild(box);
    });
    // 局面推算（概率口径）从「选项前面」挪到「最后」：用户明确要「用这一局打出来的牌推算」，
    // 所以逐个方案的读牌结论（.opt-read）才是主角，概率推算降级垫底。
    // 局面推算：各家手上还可能有什么牌 —— 全局展示一次，
    // 不重复塞进每个方案里（否则三个方案读三遍，啰嗦）。
    if (res.readout && res.readout.length) {
      var rd = el('div', 'readout');
      var rdh = el('div', 'rd-head');
      rdh.textContent = '局面推算 · 各家手上还可能有什么';
      rd.appendChild(rdh);
      res.readout.forEach(function (t) {
        var p = el('div', 'rd-line');
        p.textContent = String(t).replace(/^推算：/, '');
        rd.appendChild(p);
      });
      // 用户 2026-11-20：这块局面推算放在「方案」浮层里会挡住下面的推荐按钮，
      // 而且浮层本身没法上下滑 → 挪到「记牌」标签页去，方案页只留三个方案。
      var memPanel = document.getElementById('panel-mem');
      if (memPanel) {
        var stale = memPanel.querySelector('.readout');
        if (stale && stale.parentNode) stale.parentNode.removeChild(stale);
        memPanel.appendChild(rd);
      } else {
        panel.appendChild(rd);
      }
    }
  }

  /**
   * 采纳某个方案：把这些牌直接从手上选中。
   * 「点方案 → 牌自动跳出选中 → 点出牌即可出」就是这条链路。
   */

  function applyOption(o) {
    if (!game || game.over) return;
    if (game.turn !== 0) { toast('现在还没轮到你出牌', true); return; }
    if (busy) return;

    // 硬护栏：面板上的方案可能已经过期（比如上一手你还是首出），点下去会预选
    // 一手压不过的牌，出牌时报「压不过」——用户看到的就是「推荐和规则打架」。
    if (!optionLegal(o)) {
      toast('这个方案已经过期（本墩变了），已按当前局面重算', true);
      renderOptions(freshSuggest(3));
      switchTab('hint');
      return;
    }

    if (o.isPass) { doPass(); return; }

    var hand = {};
    game.hands[0].forEach(function (c) { hand[c.id] = c; });
    selected = {};
    var miss = 0;
    (o.option.cards || []).forEach(function (c) {
      if (hand[c.id]) selected[c.id] = true; else miss++;
    });
    renderHand();

    var cards = mySelection();
    if (!cards.length) { toast('这些牌已经不在手上了', true); return; }
    var info = R.bestAnalyze(cards, game.level);
    toast('已选中【' + (info ? (C.TYPE_CN[info.type] || info.type) : '?') + '】' + cards.length +
      ' 张' + (miss ? '（有 ' + miss + ' 张已不在手上）' : '') + '，点「出牌」即可打出');
  }

  // ============================================================
  // 方案合法性护栏
  // 跟牌只有两种合法动作：压过当前本墩最大，或者过牌。没有第三种。
  // 面板上的方案可能来自上一手（比如当时我是首出），必须用当前局面重新验一遍，
  // 否则会出现「推荐三连对去压一张大王」这种自相矛盾的画面。
  // ============================================================

  /** 本墩当前要压的牌型；null = 我首出，出什么都成立 */
  function trickReq() {
    if (!game || !game.table || !game.table.bestMove) return null;
    return game.table.bestMove.info || null;
  }

  /** 这个方案放在当前牌局下还成立吗？ */
  function optionLegal(o) {
    if (!o) return false;
    var req = trickReq();
    if (o.isPass) return !!req;                        // 过牌只在跟牌时合法
    if (!o.option || !o.option.cards || !o.option.cards.length) return false;
    if (!req) return true;                             // 首出：成型即可
    return R.canBeat(o.option.info, req, game.level);  // 跟牌：必须压得过
  }

  /** 牌局指纹：本墩序号 + 本墩最大是谁出的 + 最大那手牌 + 轮次 + 我手牌张数。
   *  任何一项变了，之前算出来的建议就不再适用。 */
  function stateSig() {
    if (!game) return '';
    var bm = game.table && game.table.bestMove;
    var bid = bm ? (bm.cards || []).map(function (c) { return c.id; }).sort().join(',') : 'lead';
    return [game.trickNo, game.table ? game.table.bestSeat : -1, bid, game.turn,
      game.hands[0].length, (game.roundLog || []).length].join('|');
  }

  /** 取当前局面的建议：指纹对得上才用缓存，对不上就重算；
   *  最后再按合法性过滤一遍 —— 绝不把出不了的牌摆到用户面前。 */
  function freshSuggest(limit) {
    var sig = stateSig();
    if (!turnSuggest || suggestSig !== sig) {
      try { turnSuggest = AI.suggest(game.snapshot(0), limit || 3); }
      catch (e) { turnSuggest = null; }
      suggestSig = sig;
    }
    if (!turnSuggest || !turnSuggest.options) return turnSuggest;
    var keep = turnSuggest.options.filter(optionLegal);
    if (keep.length === turnSuggest.options.length) return turnSuggest;
    var copy = {};
    for (var k in turnSuggest) copy[k] = turnSuggest[k];
    copy.options = keep;
    turnSuggest = copy;
    return copy;
  }

  function showHint() {
    if (!game || game.over) return;
    renderOptions(freshSuggest(3));
    switchTab('hint');
  }

  // ============================================================
  // 记牌面板
  // ============================================================
  function renderMem() {
    var panel = els['panel-mem'];
    if (!game) return;
    var ex;
    try { ex = AI.explain(game.snapshot(0)); }
    catch (e) { panel.innerHTML = '<div class="empty">记牌数据暂时不可用。</div>'; return; }

    panel.innerHTML = '';

    // --- 事实层：每个点数还剩几张 ---
    var sec1 = el('div', 'mem-sec');
    var h1 = el('h4');
    h1.textContent = '各点数剩余（外面共 ' + ex.unseen + ' 张未见 · 逢人配剩 ' + ex.wildLeft + '）';
    sec1.appendChild(h1);

    var grid = el('div', 'mem-grid');
    ex.memory.forEach(function (m) {
      var cell = el('div', 'mem-cell');
      if (m.outside === 0) cell.classList.add('dead');
      if (m.mine > 0) cell.classList.add('mine');
      if ([16, 15, ex.level, 14, 13].indexOf(m.r) >= 0) cell.classList.add('key');

      var k = el('div', 'k');
      k.textContent = m.name;
      cell.appendChild(k);

      var v = el('div', 'v');
      v.textContent = '剩' + m.outside + '/总' + m.total;
      cell.appendChild(v);

      var bar = el('div', 'mem-bar');
      var i = el('i');
      i.style.width = (m.total ? Math.round(m.outside / m.total * 100) : 0) + '%';
      bar.appendChild(i);
      cell.appendChild(bar);

      var mine = el('div', 'v');
      mine.style.color = '#067a53';
      mine.textContent = '我' + m.mine + ' 出' + m.played;
      cell.appendChild(mine);

      grid.appendChild(cell);
    });
    sec1.appendChild(grid);
    panel.appendChild(sec1);

    // --- 断张 ---
    if (ex.dead && ex.dead.length) {
      var deadSec = el('div', 'mem-sec');
      var hd = el('h4');
      hd.textContent = '断张（外面一张都没有了）';
      deadSec.appendChild(hd);
      var dl = el('div', 'struct-list');
      ex.dead.forEach(function (r) {
        var s = el('span');
        s.textContent = C.RANK_CN[r] || r;
        dl.appendChild(s);
      });
      deadSec.appendChild(dl);
      panel.appendChild(deadSec);
    }

    // --- 三家残局结构推断 ---
    var sec2 = el('div', 'mem-sec');
    var h2 = el('h4');
    h2.textContent = '三家残局结构推断';
    sec2.appendChild(h2);

    ex.seats.forEach(function (s) {
      var card = el('div', 'seat-card' + (s.teammate ? ' teammate' : '') + (s.out ? ' out' : ''));
      var head = el('div', 'sc-head');
      var b = el('b');
      b.textContent = s.name;
      head.appendChild(b);
      var n = el('span', 'n');
      n.textContent = s.size + ' 张' + (s.teammate ? '（队友）' : '');
      head.appendChild(n);

      var pill = el('div', 'danger-pill');
      pill.textContent = '威胁 ' + s.guess.danger + '/100';
      if (s.guess.danger >= 75) pill.classList.add('high');
      else if (s.guess.danger >= 55) pill.classList.add('mid');
      head.appendChild(pill);
      card.appendChild(head);

      var adv = el('div', 'advice');
      adv.textContent = s.guess.advice + (s.passed ? '　·　本墩已过牌（铁定压不住）' : '');
      card.appendChild(adv);

      var sl = el('div', 'struct-list');
      s.guess.list.forEach(function (g) {
        var sp = el('span');
        var bb = el('b');
        bb.textContent = g.code;
        sp.appendChild(bb);
        sp.appendChild(document.createTextNode(g.desc));
        sl.appendChild(sp);
      });
      card.appendChild(sl);
      sec2.appendChild(card);
    });
    panel.appendChild(sec2);
  }

  // ============================================================
  // 复盘面板
  // ============================================================
  function renderReview() {
    var panel = els['panel-review'];
    panel.innerHTML = '';

    // 一局结束后，复盘面板顶部高亮显示结算 + 「继续下一局」（用户要求）
    if (roundSummary) {
      var sum = el('div', 'round-summary');
      var sh = el('div', 'rs-head');
      sh.textContent = roundSummary.title;
      sum.appendChild(sh);
      var sb = el('div', 'rs-body');
      sb.textContent = roundSummary.body;
      sum.appendChild(sb);
      panel.appendChild(sum);

      var nxt = el('button', 'btn primary btn-next');
      nxt.textContent = roundSummary.matchOver ? '★ 开始新的一盘' : '▶ 继续下一局';
      nxt.addEventListener('click', nextRound);
      panel.appendChild(nxt);
    }

    var head = el('div', 'empty');
    head.style.padding = '10px 4px 10px';
    head.textContent = '本局决策 ' + decisions + ' 次，与最优方案一致 ' + sameCount + ' 次，准确率 ' +
      (decisions ? Math.round(sameCount / decisions * 100) : 0) + '%。';
    panel.appendChild(head);

    if (!reviewLog.length) {
      var e = el('div', 'empty');
      e.textContent = hintMode === 'off'
        ? '当前是「无提示裸考」模式，出牌后仍会在这里给出对照。'
        : '还没有出牌记录。';
      panel.appendChild(e);
      return;
    }

    reviewLog.forEach(function (r) {
      var box = el('div', 'rv-item' + (r.same ? '' : ' bad'));
      var h = el('div', 'rv-head');
      h.textContent = (r.same ? '✅ 这一步和最优方案一致' : '💡 这一步与最优方案有差异');
      box.appendChild(h);

      var b1 = el('div', 'rv-body');
      b1.textContent = '你的选择：' + r.mine;
      box.appendChild(b1);

      var b2 = el('div', 'rv-body');
      b2.style.marginTop = '4px';
      b2.textContent = r.text;
      box.appendChild(b2);

      if (r.bestReasons && r.bestReasons.length) {
        var bl = el('div', 'rv-best');
        bl.textContent = '最优方案的理由：\n· ' + r.bestReasons.join('\n· ');
        box.appendChild(bl);
      }
      panel.appendChild(box);
    });
  }

  // ============================================================
  // 标签页 / 事件绑定
  // ============================================================
  function switchTab(name) {
    document.querySelectorAll('.tab').forEach(function (t) {
      t.classList.toggle('active', t.dataset.tab === name);
    });
    ['hint', 'mem', 'review'].forEach(function (k) {
      els['panel-' + k].classList.toggle('active', k === name);
    });
    if (name === 'mem') renderMem();
    if (name === 'review') renderReview();
  }

  function bind() {
    document.querySelectorAll('.tab').forEach(function (t) {
      t.addEventListener('click', function () { switchTab(t.dataset.tab); });
    });

    els['btn-hint'].addEventListener('click', showHint);
    els['btn-play'].addEventListener('click', doPlay);
    els['btn-pass'].addEventListener('click', doPass);

    els['btn-new'].addEventListener('click', function () {
      roundNo = 1;
      teamLevels = [2, 2];
      lastOrder = null;
      decisions = 0;
      sameCount = 0;
      reviewLog = [];
      els['panel-review'].innerHTML = '<div class="empty">新的一局开始了。</div>';
      startRound();
    });

    // 局终的大按钮（操作条整体变成它）
    els['btn-next-cta'].addEventListener('click', nextRound);

    // ---- 理牌方案：牌型 / 点数 / 大小 + 一键还原 ----
    function setSortMode(mode) {
      sortMode = mode;
      customOrder = false;
      order = [];
      ['type', 'rank', 'size'].forEach(function (m) {
        els['btn-sort-' + m].classList.toggle('on', m === mode);
      });
      renderHand();
      // 同步左侧三个按钮的高亮（含从底部原有按钮触发的路径）
      if (window.__syncLeftSort) window.__syncLeftSort(mode);
    }

    els['btn-sort-type'].addEventListener('click', function () {
      setSortMode('type');
      toast('牌型理牌：王/级牌/逢人配 在最前，其后 炸→钢板→连对→顺子→夯→三带二→对子→单张，纵向成列');
    });
    els['btn-sort-rank'].addEventListener('click', function () {
      setSortMode('rank');
      toast('点数理牌：相同点数并成一列，便于凑对子/三张/炸弹');
    });
    els['btn-sort-size'].addEventListener('click', function () {
      setSortMode('size');
      toast('大小理牌：纯按牌力排，大王最左');
    });
    els['btn-sort-reset'].addEventListener('click', function () {
      customOrder = false;
      order = [];
      setSortMode('type');
      toast('已一键还原为默认的牌型理牌');
    });

    // ---- 把理牌能力直接暴露给左侧三个按钮
    // 不再靠 t2.click() 中转：合成点击在真机上会被吞，直接调函数最可靠。
    window.__guandanSort = {
      power: function () {
        setSortMode('type');
        toast('按牌力理牌：王/级牌/逢人配在最前，其后 炸→钢板→连对→顺子→夯→三带二→对子→单张');
      },
      size: function () {
        setSortMode('size');
        toast('按大小理牌：纯按牌力排，大王最左');
      },
      reset: function () {
        // 用户要求：还原 = 单排压叠、按牌力从大到小（大王→小王→级牌→逢人配→A→K→Q→J→10…2），
        // 不再用牌型分组竖列平铺。
        customOrder = false; order = [];
        setSortMode('size');
        toast('已还原：单排压叠，大王在最前，按牌力从大到小');
      }
    };

    els['sel-level'].addEventListener('change', function () {
      var id = Number(this.value);
      trimLevel = L.levelById(id);
      aiStyle = trimLevel.aiStyle || 'normal';
      els['sel-hint'].value = trimLevel.hint || 'full';
      hintMode = els['sel-hint'].value;
      // 换练习等级 = 重开这条学习线：级别回到 2，重新按 2→3→…→A 往上打。
      // 牌局不重复由 newGameUnique 保证，所以重复练习也不会撞到同一副牌。
      roundNo = 1;
      teamLevels = [2, 2];
      lastOrder = null;
      roundSummary = null;
      pendingMatchRestart = false;
      reviewLog = [];
      decisions = 0;
      sameCount = 0;
      startRound();
      switchTab('hint');
      showHint();
      toast('练习等级：' + trimLevel.name + '（AI ' + aiStyle + '）· 级别从 2 重新开始，按 2→A 递进');
    });

    els['sel-hint'].addEventListener('change', function () {
      hintMode = this.value;
      renderControls();
      renderReview();
      toast(hintMode === 'off' ? '无提示裸考：出牌后才给对照'
        : hintMode === 'review' ? '出牌后复盘：不给提前提示' : '全程可看提示');
    });

    els['modal-ok'].addEventListener('click', function () {
      els.modal.classList.remove('on');
    });

    document.addEventListener('keydown', function (e) {
      if (els.modal.classList.contains('on')) {
        if (e.key === 'Enter' || e.key === 'Escape' || e.key === ' ') {
          e.preventDefault();
          els.modal.classList.remove('on');
        }
        return;
      }
      if (e.key === 'Enter') { e.preventDefault(); if (!els['btn-play'].disabled) doPlay(); }
      if (e.key === ' ') { e.preventDefault(); if (!els['btn-hint'].disabled) showHint(); }
      if (e.key === 'Escape') { e.preventDefault(); if (!els['btn-pass'].disabled) doPass(); }
    });

    // 转屏/改窗口：手牌尺寸是按容器实际高宽反推的，必须重算（横竖屏两套尺寸不同）。
    // orientationchange 有时早于布局完成，所以延后再补一次。
    function onViewportChange() {
      clearTimeout(window.__rsz);
      window.__rsz = setTimeout(renderHand, 160);
      clearTimeout(window.__rsz2);
      window.__rsz2 = setTimeout(renderHand, 420);
    }
    window.addEventListener('resize', onViewportChange);
    window.addEventListener('orientationchange', onViewportChange);

    // 关键补充：首帧量到的容器宽度往往偏小（竖屏 CSS 旋转、飞书 webview 首帧、
    // 右栏还没排完都会这样），而上面两个事件在那之后不会再触发 ——
    // 结果手牌就一直按错误的小宽度画（实测容器 578px、只算出 29px 牌宽，本该 55px），
    // 牌又小又挤。用 ResizeObserver 直接盯住容器：宽度一变就重排，
    // 宽度没变就什么都不做（防止自激）。牌是绝对尺寸、容器尺寸由 CSS 固定，
    // 所以重排不会反过来改容器宽度，不存在死循环。
    var lastHandW = 0, lastHandH = 0;
    function handWidthChanged() {
      var w = els.hand.clientWidth, h = els.hand.clientHeight;
      if (!w || !h) return;
      // 宽、高都要盯：横屏下手牌区高度是"第 3 行剩下的空间"，我出的牌一出现
      // 就会变；而牌宽/字号正是按这个高度反推的 → 高度变了必须重排，
      // 否则牌还停在旧尺寸（牌会显得很小、下面留一大片空白）。
      if (Math.abs(w - lastHandW) < 2 && Math.abs(h - lastHandH) < 2) return;
      lastHandW = w; lastHandH = h;
      renderHand();
    }
    if (typeof ResizeObserver !== 'undefined') {
      try { new ResizeObserver(handWidthChanged).observe(els.hand); } catch (e) { /* 老浏览器忽略 */ }
    }
    // 转屏后容器宽度有时要几帧才稳定，补两次
    window.addEventListener('resize', function () { setTimeout(handWidthChanged, 200); });
    window.addEventListener('orientationchange', function () { setTimeout(handWidthChanged, 300); });
  }

  // ============================================================
  // 启动
  // ============================================================
  function boot() {
    initDom();
    L.LEVELS.forEach(function (lv) {
      var o = document.createElement('option');
      o.value = lv.id;
      o.textContent = lv.name + '（AI ' + (lv.aiStyle || 'normal') + '）';
      els['sel-level'].appendChild(o);
    });
    els['sel-level'].value = L.LEVELS[0].id;
    els['sel-hint'].value = 'full';
    hintMode = 'full';
    aiStyle = L.LEVELS[0].aiStyle || 'normal';
    bind();
    startRound();
    switchTab('hint');
    showHint();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();

/* ---------- 推荐浮层控制（v135） ----------
 * 版面重构成"牌桌铺满 + 推荐浮层"后，需要一个控制器：
 *   1) 轮到我出牌、且已经有方案时 → 自动弹出浮层；
 *   2) 点「自己选牌 ✕」→ 收起，并把「推荐」悬浮按钮亮出来；
 *   3) 点「推荐」→ 重新弹出。
 * 用 MutationObserver 盯 #turn-flag 和 #panel-hint，不改动引擎侧任何逻辑。
 */
(function () {
  function ready(fn) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', fn);
    else fn();
  }
  ready(function () {
    var side = document.getElementById('side-panel');
    var flag = document.getElementById('turn-flag');
    var hint = document.getElementById('panel-hint');
    var closeBtn = document.getElementById('btn-sheet-close');
    if (!side) return;

    // 收起后用的悬浮按钮
    var reopen = document.getElementById('btn-reopen-hint');
    if (!reopen) {
      reopen = document.createElement('button');
      reopen.id = 'btn-reopen-hint';
      reopen.textContent = '推荐';
      document.body.appendChild(reopen);
    }

    function hasOptions() {
      return !!(hint && hint.querySelector('.opt'));
    }
    function isMyTurn() {
      return !!(flag && /你/.test(flag.textContent || ''));
    }
    function open() {
      if (!hasOptions()) return;
      // 浮层必须停在实际手牌上方 —— 手牌高度随屏幕/理牌方式变化，
      // 用固定 px 一定会压到手牌（用户截图就是这样）。这里按手牌真实位置算。
      var handEl = document.getElementById('hand');
      if (handEl) {
        var hr = handEl.getBoundingClientRect();
        var gap = 8;
        var bottomPx = Math.max(120, window.innerHeight - hr.top + gap);
        side.style.setProperty('--sheet-bottom', bottomPx + 'px');
        // 剩余可用高度决定浮层多高，绝不越过手牌上沿
        var avail = hr.top - gap - 56;
        side.style.setProperty('--sheet-maxh', Math.max(110, Math.min(avail, 260)) + 'px');
      }
      side.classList.add('open');
      reopen.classList.remove('show');
    }
    function dismiss() {
      side.classList.remove('open');
      reopen.classList.add('show');       // 收起后给个入口，随时能再调出来
    }

    if (closeBtn) closeBtn.addEventListener('click', dismiss);
    reopen.addEventListener('click', open);

    // 轮到我出牌 + 有方案 → 自动弹出
    // v171：取消"轮到我出牌就自动弹浮窗" —— 用户要求必须手动点「推荐」才弹，
    // 否则选完方案收起后会被这里立刻重新打开。
    var mo = new MutationObserver(function () { /* 不再自动弹出 */ });
    if (flag) mo.observe(flag, { childList: true, characterData: true, subtree: true });
    if (hint) mo.observe(hint, { childList: true, subtree: true });

    // 「看提示」按钮也应该直接展开浮层
    var btnHint = document.getElementById('btn-hint');
    if (btnHint) btnHint.addEventListener('click', function () { setTimeout(open, 60); });

    // 牌桌下方的「推荐」按钮：随时能把浮层调回来（放弃推荐以后再想找就有入口）
    var btnOpen = document.getElementById('btn-open-hint');
    if (btnOpen) btnOpen.addEventListener('click', function () {
      if (!hasOptions()) {
        // 还没算方案时先触发一次「看提示」
        var bh = document.getElementById('btn-hint');
        if (bh) bh.click();
        setTimeout(open, 260);
      } else {
        open();
      }
    });

    // 出牌/过牌后自动收起浮层，别挡着看牌桌
    ['btn-pass', 'btn-play'].forEach(function (id) {
      var b = document.getElementById(id);
      if (b) b.addEventListener('click', function () { setTimeout(dismiss, 380); });
    });
  });
})();

/* ---------- 大掼蛋式理由条（v158） ----------
 * 取消浮层面板后，理由改成底部一行小字：
 *   · 面板照常算，只是不显示；
 *   · 把首选方案的第一条理由镜像到底部细条；
 *   · 推荐按钮 = 只把手牌里该出的牌变暗。
 */
(function () {
  function ready(fn) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', fn);
    else fn();
  }
  ready(function () {
    var bar = document.getElementById('reason-bar');
    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'reason-bar';
      document.body.appendChild(bar);
    }
    var panel = document.getElementById('panel-hint');

    function refresh() {
      if (!panel) return;
      var opt = panel.querySelector('.opt');
      if (!opt) { bar.classList.remove('show'); return; }
      var li = opt.querySelector('.reasons li');
      var txt = li ? (li.textContent || '').trim() : '';
      if (!txt) { bar.classList.remove('show'); return; }
      bar.innerHTML = '';
      var k = txt.indexOf('：');
      if (k > 0 && k <= 6) {
        var b = document.createElement('b');
        b.textContent = txt.slice(0, k + 1);
        bar.appendChild(b);
        bar.appendChild(document.createTextNode(txt.slice(k + 1)));
      } else {
        bar.textContent = txt;
      }
      bar.title = txt;
      bar.classList.add('show');
    }

    if (panel) new MutationObserver(refresh).observe(panel, { childList: true, subtree: true });

    // 推荐按钮：只做"标出要出的牌"，不再弹面板
    var btn = document.getElementById('btn-open-hint');
    if (btn) btn.addEventListener('click', function () { setTimeout(refresh, 300); });
    refresh();
  });
})();

/* v160 浮层开关：点「推荐」弹出，点「自己选牌」或出牌后收起 */
(function () {
  function ready(fn){ document.readyState==='loading'?document.addEventListener('DOMContentLoaded',fn):fn(); }
  ready(function () {
    var side = document.getElementById('side-panel');
    if (!side) return;
    var btn = document.getElementById('btn-hint');
    function open(){ side.classList.add('open'); }
    function close(){ side.classList.remove('open'); }
    if (btn) btn.addEventListener('click', function(){ setTimeout(open, 260); });
    ['btn-play','btn-pass'].forEach(function(id){
      var b=document.getElementById(id);
      if(b) b.addEventListener('click', function(){ setTimeout(close, 400); });
    });
  });
})();

/* v165 按钮显隐：只在我该出牌时出现在牌桌正中 */
(function () {
  function ready(fn){ document.readyState==='loading'?document.addEventListener('DOMContentLoaded',fn):fn(); }
  ready(function () {
    var ab = document.getElementById('actionbar');
    var flag = document.getElementById('turn-flag');
    if (!ab) return;
    var lastText = '';
    function sync() {
      var t = flag ? (flag.textContent || '') : '';
      // 放宽：只要轮次文字里出现"你"就算我的回合。
      // 原来还额外排除"不要/等待"等字样，结果"轮到你需压过单张"这种正常提示也会被滤掉，
      // 用户看到的就是"轮到我出牌但按钮不见了"。
      var mine = /你/.test(t) && !/对手出牌|队友出牌|等待/.test(t);
      // 轮次文字没变时不动，避免每帧抖动
      if (t === lastText) { return; }
      lastText = t;
      ab.classList.toggle('is-my-turn', mine);
    }
    if (flag) new MutationObserver(sync).observe(flag, { childList: true, characterData: true, subtree: true });
    // 出牌/过牌后立刻收起
    ['btn-play', 'btn-pass'].forEach(function (id) {
      var b = document.getElementById(id);
      if (b) b.addEventListener('click', function () {
        ab.classList.remove('is-my-turn');
        lastText = '\u0000';
      });
    });
    sync();
  });
})();

/* v167 顶部栏按需显示 + 牌桌级牌标记 */
(function () {
  function ready(fn){ document.readyState==='loading'?document.addEventListener('DOMContentLoaded',fn):fn(); }
  ready(function () {
    var table = document.getElementById('table');
    if (!table) return;

    // ① 牌桌上放一个「打几」标记，内容跟着顶部栏的级牌 chip 走
    var mark = document.getElementById('table-level-mark');
    if (!mark) {
      mark = document.createElement('div');
      mark.id = 'table-level-mark';
      table.appendChild(mark);
    }
    function syncLevel() {
      var lv = document.getElementById('m-level');
      var mine = document.getElementById('m-my-level');
      var opp = document.getElementById('m-opp-level');
      var v = lv ? lv.textContent.trim() : '2';
      var a = mine ? mine.textContent.trim() : '';
      var b = opp ? opp.textContent.trim() : '';
      mark.innerHTML = '';
      var s1 = document.createElement('span'); s1.textContent = '打 ';
      var s2 = document.createElement('b'); s2.textContent = v;
      mark.appendChild(s1); mark.appendChild(s2);
      if (a || b) {
        var sp = document.createElement('span'); sp.className = 'sep'; sp.textContent = '｜';
        var s3 = document.createElement('span');
        s3.textContent = '我方 ' + (a || '-') + ' · 对方 ' + (b || '-');
        mark.appendChild(sp); mark.appendChild(s3);
      }
    }
    var lvEl = document.getElementById('m-level');
    if (lvEl) new MutationObserver(syncLevel).observe(lvEl, { childList: true, characterData: true, subtree: true });
    syncLevel();

    // ② 顶部栏只在「新开一局」的时机出现：局末弹窗出现时显示，开局后隐藏
    function syncSetup() {
      var ov = document.getElementById('next-overlay');
      var show = false;
      if (ov) {
        var cs = getComputedStyle(ov);
        show = cs.display !== 'none' && cs.visibility !== 'hidden' && parseFloat(cs.opacity || '1') > 0.05;
      }
      document.body.classList.toggle('show-setup', show);
    }
    var ovEl = document.getElementById('next-overlay');
    if (ovEl) new MutationObserver(syncSetup).observe(ovEl, { attributes: true, childList: true, subtree: true, attributeFilter: ['class','style'] });
    // 新开一局按钮：点完先让顶部栏短暂出现，方便选手等级
    var nxt = document.getElementById('btn-next-cta');
    // ---- 难度/规则选择：每局开始时出现，选完或 8 秒后自动消失 ----
    var __setupTimer = null;
    function showSetupBar(ms) {
      document.body.classList.add('show-setup');
      if (__setupTimer) clearTimeout(__setupTimer);
      __setupTimer = setTimeout(function () {
        document.body.classList.remove('show-setup');
        __setupTimer = null;
      }, ms || 8000);
    }
    if (nxt) nxt.addEventListener('click', function () { showSetupBar(8000); });
    // 选了难度就立刻收起
    document.querySelectorAll('.topbar select, .topbar .diff-btn, .topbar .level-btn').forEach(function (el) {
      el.addEventListener('change', function () {
        document.body.classList.remove('show-setup');
        if (__setupTimer) { clearTimeout(__setupTimer); __setupTimer = null; }
      });
      el.addEventListener('click', function () {
        document.body.classList.remove('show-setup');
        if (__setupTimer) { clearTimeout(__setupTimer); __setupTimer = null; }
      });
    });
    syncSetup();
    // ---- 首屏强制重排：手牌 DOM 已渲染但位置不对、要手动点一下才出现
    //      （用户实测：打开链接后手牌不显示，点「规则学习」才出来 → 说明是布局时序问题）
    //      字体加载完、页面 load 完各补一次 resize，让 ResizeObserver 重新量一遍尺寸。
    (function forceInitialLayout() {
      var kicked = 0;
      function kick(tag) {
        kicked++;
        try { window.dispatchEvent(new Event('resize')); } catch (e) {}
        // renderHand 是闭包内的局部函数，外面拿不到（上一版这里一直空跑）。
        // 走 __guandanSort 才能真正触发 setSortMode → renderHand 重排。
        try {
          // 调 size（单排压叠）而不是 power（牌型分组竖列）——
          // power 会把手牌渲染成一列列竖叠柱子飘在桌子中间，size 才是底部单排压叠。
          if (window.__guandanSort && window.__guandanSort.size) window.__guandanSort.size();
        } catch (e) {}
      }
      // 手牌要等发牌后才存在，光在固定时点踢一次可能牌还没发下来，
      // 所以开头 3.5 秒内持续轮询补渲染，牌一出现就立刻画出来。
      // 只在「还没有牌」的时候补渲染；牌一出现立刻停手。
      // 上一版不管有没有牌都每 180ms 重画一次，连画二十次把按钮和工具条重画没了。
      var t0 = Date.now();
      var hit = 0;
      var timer = setInterval(function () {
        var n = document.querySelectorAll('#hand .card').length;
        if (n > 0) { hit++; } else { kick('poll'); }
        if (hit >= 2 || Date.now() - t0 > 4000) clearInterval(timer);
      }, 200);
      if (document.fonts && document.fonts.ready && document.fonts.ready.then) {
        document.fonts.ready.then(function () { setTimeout(function () { kick('font'); }, 80); });
      }
      window.addEventListener('load', function () { setTimeout(function () { kick('load'); }, 120); });
    })();

    // ---- 左侧三个按钮：直接调用理牌函数（不走 .click() 中转）
    // 真机上合成点击不可靠，之前用 t2.click() 转发的写法点不动。
    (function () {
      var map = { 'btn-sort-power': 'power', 'btn-sort-size2': 'size', 'btn-sort-reset2': 'reset' };
      var lastAt = {};
      function syncOn(mode) {
        var m = { 'btn-sort-power': 'type', 'btn-sort-size2': 'size', 'btn-sort-reset2': 'type' };
        Object.keys(m).forEach(function (id) {
          var el2 = document.getElementById(id);
          if (el2) el2.classList.toggle('on', m[id] === mode);
        });
      }
      window.__syncLeftSort = syncOn;
      function fire(key) {
        var now = Date.now();
        if (lastAt[key] && now - lastAt[key] < 350) return;
        lastAt[key] = now;
        var f = window.__guandanSort && window.__guandanSort[map[key]];
        if (typeof f === 'function') f();
      }
      Object.keys(map).forEach(function (id) {
        var b = document.getElementById(id);
        if (!b) return;
        b.style.touchAction = 'manipulation';
        b.addEventListener('pointerup', function (e) { e.preventDefault(); e.stopPropagation(); fire(id); });
        b.addEventListener('touchend',  function (e) { e.preventDefault(); e.stopPropagation(); fire(id); });
        b.addEventListener('click',      function (e) { e.preventDefault(); e.stopPropagation(); fire(id); });
      });
    })();
    // ---- 浮层打开时让右下角三个按钮退让（:has() 在部分内核不支持，改类名）----
    (function () {
      var sp = document.getElementById('side-panel');
      if (!sp) return;
      function syncPanelClass() {
        var open = sp.classList.contains('open');
        document.body.classList.toggle('panel-open', open);
        // 早期这写过 ab.style.setProperty('visibility','hidden','important')，
        // 但清除逻辑不可靠 —— 一旦残留，右下三个主按钮就永久隐藏（用户实测按钮消失）。
        // 现在改为始终清掉内联，按钮显隐交给 CSS 类。
        var ab = document.getElementById('actionbar');
        if (ab) {
          ab.style.removeProperty('opacity');
          ab.style.removeProperty('visibility');
          ab.style.removeProperty('pointer-events');
        }
      }
      new MutationObserver(syncPanelClass).observe(sp, {
        attributes: true, attributeFilter: ['class', 'style']
      });
      syncPanelClass();
    })();
    // 放在 syncSetup 之后：syncSetup 会把 class 关掉，必须先让它跑完
    showSetupBar(8000);
  });
})();

/* v171：推荐 / 过牌 / 出牌 三个按钮在桌面，点推荐才弹浮窗，选完方案自动收起 */
(function () {
  function ready(fn){ document.readyState==='loading'?document.addEventListener('DOMContentLoaded',fn):fn(); }
  ready(function () {
    var side = document.getElementById('side-panel');
    var openBtn = document.getElementById('btn-open-hint');
    if (!side) return;

    function open() { side.classList.add('open'); }
    function close() { side.classList.remove('open'); }

    if (openBtn) openBtn.addEventListener('click', function (e) {
      e.preventDefault();
      // 没算过方案时，先触发一次「看提示」再弹
      var has = side.querySelector('.opt');
      if (!has) {
        var bh = document.getElementById('btn-hint');
        if (bh) bh.click();
        setTimeout(open, 300);
      } else {
        open();
      }
    });

    // 选了方案 → 浮窗立刻收起
    side.addEventListener('click', function (e) {
      var t = e.target;
      while (t && t !== side) {
        if (t.classList && (t.classList.contains('opt-use') || t.classList.contains('opt'))) {
          setTimeout(close, 260);   // 等应用方案的动作先跑完
          return;
        }
        t = t.parentElement;
      }
    });

    // 出牌 / 过牌 也收起
    ['btn-play', 'btn-pass'].forEach(function (id) {
      var b = document.getElementById(id);
      if (b) b.addEventListener('click', function () { setTimeout(close, 380); });
    });
  });
})();
