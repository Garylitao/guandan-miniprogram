/**
 * 牌桌页 —— 学习闭环核心
 * 座位固定：0 号=我（下方），1 号=下家（右），2 号=对家队友（上），3 号=上家（左）
 * 牌桌为四家围坐的俯视平面：各家打出的牌以扑克实物牌面显示在自己面前
 * 手牌按"码牌"效果叠压成手持状，支持一键理牌与手动拖拽理牌
 */
'use strict';
var C = require('../../core/cards.js');
var R = require('../../core/rules.js');
var AI = require('../../core/ai.js');
var E = require('../../core/engine.js');
var L = require('../../core/levels.js');
var store = require('../../utils/store.js');

var CARD_W = 88;          // 手牌宽度（rpx，= pcard 默认尺寸，比 small 大一档，牌面才看得清）
var HAND_RPX = 682;       // 手牌区可用宽度（rpx）
var MAX_STEP = 58;        // 码牌最大露出宽度（rpx）
var GROUP_ORDER = { bomb: 0, plate: 1, tube: 2, straight: 3, fullhouse: 4, triple: 5, pair: 6, single: 7 };
var GROUP_CN = { bomb: '炸', plate: '钢板', tube: '连对', straight: '顺子', fullhouse: '三带二', triple: '三张', pair: '对子', single: '单张' };

Page({
  data: {
    levelCard: 2, roundNo: 1, trickNo: 1, teamLevels: [2, 2], oppStyleName: '',
    hand: [], handRows: [], sortMode: 'type', manualMode: false,
    selected: {}, selectedCount: 0, seats: [], center: null, centerText: '',
    isMyTurn: false, canPass: false, busy: false,
    showCounter: false, counter: [], mem: null,
    hintMode: 'full', hintOpen: false, options: [],
    deepOpen: false, deepLines: [], deepNote: '',
    reviewText: '', reviewBad: false,
    over: false, result: null, settle: null, matchOver: false, matchWin: false,
    levelName: '', accuracyText: '0%'
  },

  onLoad: function (opts) {
    var u = store.getUser();
    if (!u) { wx.redirectTo({ url: '/pages/login/login' }); return; }
    var lv = L.levelById(Number(opts.level || store.refreshLevel(u).id));
    this.trimLevel = lv;
    this.style = lv.aiStyle;
    this.decisions = 0;
    this.sameCount = 0;
    this.teamLevels = [2, 2];
    this.lastOrder = null;
    this.roundNo = 1;
    this.suggestCache = null;
    this.order = null;          // 手牌顺序（id 数组）
    this.customOrder = false;   // 是否被玩家手动理过牌
    this._ended = false;
    this.startRound();
  },

  // ==================== 开局 ====================
  startRound: function () {
    var lvl = this.roundNo === 1 ? 2 : this.levelCard;
    var offer = this.lastOrder ? { order: this.lastOrder } : null;
    var g = new E.Game({
      level: lvl, teamLevels: this.teamLevels.slice(),
      tribute: true, tributeOffer: offer,
      firstSeat: this.roundNo === 1 ? 0 : null
    });
    this.game = g;
    this.levelCard = g.level;
    this.teamLevels = g.teamLevels;
    this.order = null;
    this.customOrder = false;

    this.setData({
      levelCard: g.level, roundNo: this.roundNo, teamLevels: this.teamLevels,
      levelName: this.trimLevel.name, oppStyleName: styleName(this.style),
      over: false, result: null, settle: null, matchOver: false,
      reviewText: '', hintOpen: false, options: [], selected: {}, selectedCount: 0,
      hintMode: this.trimLevel.hint, manualMode: false
    });

    if (g.tributeInfo) {
      var note = g.tributeInfo.note || '';
      if (g.tributeInfo.gifts && g.tributeInfo.gifts.length) {
        note += '\n本局进贡：' + g.tributeInfo.gifts.map(function (x) {
          return AI.seatName(x.from) + ' → ' + AI.seatName(x.to) + ' ' + C.cardText(x.card, g.level);
        }).join('，');
      }
      wx.showModal({ title: '进贡 / 还贡', content: note, showCancel: false, confirmText: '知道了' });
    }
    this.refresh();
  },

  // ==================== 理牌 ====================
  /** 一键理牌：按牌型分组理牌（默认）或按大小理牌 */
  arrangeHand: function (hand, level, mode) {
    if (mode === 'size') return C.sortHand(hand, level);
    var d = AI.decompose(hand, level);
    var groups = [];
    var used = {};
    for (var i = 0; i < d.groups.length; i++) {
      var g = d.groups[i];
      var cs = (g.fhCards || g.cards || []).slice();
      if (!cs.length) continue;
      for (var k = 0; k < cs.length; k++) used[cs[k].id] = 1;
      groups.push({ type: g.type, len: cs.length, cards: cs, value: g.value || maxVal(cs, level) });
    }
    // 兜底：没被分组的牌补成单张，保证不漏牌
    for (var h = 0; h < hand.length; h++) if (!used[hand[h].id]) groups.push({ type: 'single', len: 1, cards: [hand[h]], value: C.singleValue(hand[h], level) });

    groups.sort(function (a, b) {
      var ga = GROUP_ORDER[a.type] === undefined ? 9 : GROUP_ORDER[a.type];
      var gb = GROUP_ORDER[b.type] === undefined ? 9 : GROUP_ORDER[b.type];
      if (ga !== gb) return ga - gb;
      return b.value - a.value;
    });

    var out = [];
    for (var gi = 0; gi < groups.length; gi++) {
      var cs2 = groups[gi].cards.slice();
      cs2.sort(function (x, y) { return C.singleValue(y, level) - C.singleValue(x, level); });
      out = out.concat(cs2);
    }
    return out;
  },

  /** 当前手牌顺序（尊重玩家手动理牌的结果） */
  buildOrder: function () {
    var hand = this.game.hands[0];
    var byId = {};
    for (var i = 0; i < hand.length; i++) byId[hand[i].id] = hand[i];
    if (this.customOrder && this.order) {
      var out = [], seen = {};
      for (var j = 0; j < this.order.length; j++) {
        var c = byId[this.order[j]];
        if (c) { out.push(c); seen[c.id] = 1; }
      }
      for (var k = 0; k < hand.length; k++) if (!seen[hand[k].id]) out.push(hand[k]);
      return out;
    }
    return this.arrangeHand(hand, this.game.level, this.data.sortMode);
  },

  /** 把顺序切成 1~2 排，并算好每张牌的横向位置（码牌叠压） */
  renderHand: function () {
    var cards = this.buildOrder();
    this.order = cards.map(function (c) { return c.id; });

    var n = cards.length;
    var rowCount = n > 16 ? 2 : 1;
    var perRow = Math.ceil(n / rowCount);
    var rows = [];
    for (var r = 0; r < rowCount; r++) {
      var slice = cards.slice(r * perRow, (r + 1) * perRow);
      if (!slice.length) continue;
      var m = slice.length;
      var step = Math.min(MAX_STEP, Math.floor((HAND_RPX - CARD_W) / Math.max(1, m - 1)));
      if (step < 6) step = 6;
      var items = [];
      for (var i = 0; i < m; i++) {
        items.push({ card: slice[i], left: i * step, idx: i, z: i + 1, row: r });
      }
      rows.push({ cards: items, step: step, width: CARD_W + (m - 1) * step });
    }
    this.setData({ hand: cards, handRows: rows });
  },

  autoSort: function () {
    var next = this.data.sortMode === 'type' ? 'size' : 'type';
    this.customOrder = false;
    this.order = null;
    this.setData({ sortMode: next });
    this.renderHand();
    wx.showToast({ title: next === 'type' ? '已按牌型理牌' : '已按大小理牌', icon: 'none' });
  },

  toggleManual: function () {
    var m = !this.data.manualMode;
    this.setData({ manualMode: m });
    wx.showToast({ title: m ? '手动理牌：按住牌左右拖动' : '已退出手动理牌', icon: 'none' });
  },

  onHandTouchStart: function (e) {
    var ds = e.currentTarget.dataset;
    var row = this.data.handRows[Number(ds.ri)];
    if (!row) return;
    var item = row.cards[Number(ds.ci)];
    if (!item) return;
    this._drag = {
      ri: Number(ds.ri), ci: Number(ds.ci), id: item.card.id,
      x: e.touches[0].clientX, y: e.touches[0].clientY,
      moved: false, baseLeft: item.left
    };
  },

  onHandTouchMove: function (e) {
    var d = this._drag;
    if (!d) return;
    var dx = e.touches[0].clientX - d.x;
    if (!d.moved && Math.abs(dx) < 8) return;
    d.moved = true;
    var patch = {};
    patch['handRows[' + d.ri + '].cards[' + d.ci + '].left'] = d.baseLeft + dx * this.px2rpx();
    patch['handRows[' + d.ri + '].cards[' + d.ci + '].z'] = 999;
    this.setData(patch);
  },

  onHandTouchEnd: function (e) {
    var d = this._drag;
    this._drag = null;
    if (!d || !d.moved) return;
    this._dragged = true;
    var dx = (e.changedTouches[0].clientX - d.x) * this.px2rpx();
    var row = this.data.handRows[d.ri];
    var shift = Math.round(dx / row.step);
    var target = Math.max(0, Math.min(row.cards.length - 1, d.ci + shift));
    if (target !== d.ci) {
      var order = this.order.slice();
      var from = order.indexOf(d.id);
      var toId = row.cards[target].card.id;
      var to = order.indexOf(toId);
      if (from >= 0 && to >= 0) {
        var moved = order.splice(from, 1)[0];
        order.splice(to, 0, moved);
        this.order = order;
        this.customOrder = true;
      }
    } else {
      this.customOrder = true;
      this.order = this.order; // 保持
    }
    this.renderHand();
  },

  px2rpx: function () {
    var w = 375;
    try {
      if (wx.getWindowInfo) w = wx.getWindowInfo().windowWidth || w;
      else w = wx.getSystemInfoSync().windowWidth || w;
    } catch (err) {}
    return 750 / w;
  },

  // ==================== 渲染 ====================
  refresh: function () {
    var g = this.game;

    // 本墩各家出的牌（清桌后自动作废）
    var trick = {};
    for (var i = 0; i < g.roundLog.length; i++) {
      var e = g.roundLog[i];
      if (e.trickNo !== g.trickNo) continue;
      trick[e.seat] = e;
    }

    function seatData(seat, pos) {
      var t = trick[seat];
      var outIdx = g.finished.indexOf(seat);
      return {
        seat: seat, pos: pos,
        name: AI.seatName(seat),
        isPartner: seat === 2, isMe: seat === 0,
        count: g.hands[seat].length,
        out: outIdx >= 0,
        rankText: outIdx >= 0 ? ['头游', '二游', '三游'][outIdx] : '',
        passed: !!(t && t.pass),
        hasPlay: !!(t && !t.pass),
        cards: (t && !t.pass) ? t.cards : [],
        typeText: (t && !t.pass) ? R.explainType(t.info) : '',
        isBest: g.table.bestSeat === seat && g.table.bestMove !== null,
        active: g.turn === seat && !g.over,
        // 对手位的牌背堆：让牌桌不再是空荡荡的一片绿
        backs: (seat === 0 || outIdx >= 0) ? [] : [0, 1, 2, 3, 4, 5].slice(0, Math.max(1, Math.min(6, g.hands[seat].length)))
      };
    }

    var seats = [seatData(2, 'top'), seatData(3, 'left'), seatData(1, 'right'), seatData(0, 'bottom')];

    var center = null, centerText = '本轮你先出牌，任意合法牌型都可以';
    if (g.table.bestMove) {
      var bm = g.table.bestMove;
      center = {
        seat: g.table.bestSeat, name: AI.seatName(g.table.bestSeat),
        typeText: R.explainType(bm.info), text: C.cardsText(bm.cards, g.level)
      };
      centerText = '';
    }

    this.setData({
      seats: seats, center: center, centerText: centerText,
      trickNo: g.trickNo, counter: this.buildCounter(), mem: this.buildMem(),
      isMyTurn: g.turn === 0 && !g.over,
      canPass: !!(g.table.bestMove && g.turn === 0)
    });
    this.renderHand();
    this.maybeAI();
  },


  /** 记牌面板：事实层 + 断张 + 各家残局结构推断（数据全部来自 core/mind.js） */
  buildMem: function () {
    var g = this.game;
    if (!g || !AI.explain) return null;
    try {
      var ex = AI.explain(g.snapshot(0));
      var rankCn = C.RANK_CN;
      return {
        unseen: ex.unseen,
        wild: ex.wildLeft,
        keys: ex.keys.map(function (k) {
          return { name: k.name, played: k.played, mine: k.mine, outside: k.outside, total: k.total, dead: k.outside === 0 };
        }),
        dead: ex.dead.map(function (r) { return rankCn[r] || r; }),
        seats: ex.seats.map(function (s) {
          return {
            name: s.name, size: s.size, teammate: s.teammate, passed: s.passed,
            danger: s.guess.danger,
            codes: s.guess.list.map(function (x) { return x.code; }),
            advice: s.guess.list.length ? s.guess.list[0].desc : ''
          };
        })
      };
    } catch (e) { return null; }
  },

  /** 记牌表：全部点数按牌力从大到小；left = 外面还剩几张（已扣掉我手上和已打出的） */
  buildCounter: function () {
    var g = this.game;
    if (!g) return [];
    try {
      var ex = AI.explain(g.snapshot(0));
      var list = ex.memory.map(function (m) {
        return { k: m.name, left: m.outside, total: m.total, mine: m.mine, played: m.played, dead: m.outside === 0 };
      });
      list.push({ k: '逢人配', left: ex.wildLeft, total: 2, mine: 0, played: 0, dead: ex.wildLeft === 0 });
      return list;
    } catch (e) {
      var played = g.played || [];
      function cnt(fn) { var n = 0; for (var i = 0; i < played.length; i++) if (fn(played[i])) n++; return n; }
      return [
        { k: '大王', left: 2 - cnt(function (c) { return c.r === 16; }), total: 2, mine: 0, played: 0 },
        { k: '小王', left: 2 - cnt(function (c) { return c.r === 15; }), total: 2, mine: 0, played: 0 },
        { k: '级牌 ' + C.RANK_CN[g.level], left: 8 - cnt(function (c) { return c.r === g.level && c.r <= 14; }), total: 8, mine: 0, played: 0 },
        { k: '逢人配', left: 2 - cnt(function (c) { return C.isWild(c, g.level); }), total: 2, mine: 0, played: 0 }
      ];
    }
  },

  toggleCounter: function () { this.setData({ showCounter: !this.data.showCounter }); },

  // ==================== 选牌 ====================
  onCardTap: function (e) {
    if (this._dragged) { this._dragged = false; return; }   // 刚才是拖动，不算点选
    if (this.data.busy || this.game.over) return;
    var id = e.detail.card.id;
    var sel = this.data.selected;
    if (sel[id]) delete sel[id]; else sel[id] = 1;
    var n = 0; for (var k in sel) n++;
    this.setData({ selected: sel, selectedCount: n, hintOpen: false, reviewText: '' });
  },

  selectCards: function (cards) {
    var sel = {};
    for (var i = 0; i < cards.length; i++) sel[cards[i].id] = 1;
    this.setData({ selected: sel, selectedCount: cards.length });
  },

  // ==================== 提示：多方案 + 理由 + 排名 ====================
  hint: function () {
    if (!this.data.isMyTurn || this.data.busy) return;
    var mode = this.data.hintMode;
    if (mode === 'review' || mode === 'off') {
      wx.showToast({ title: mode === 'review' ? '本等级不给提前提示，出牌后复盘' : '本等级无提示，全凭自己判断', icon: 'none' });
      return;
    }
    var s = this.suggest();
    if (!s) return;
    var level = this.game.level;
    var opts = s.options.map(function (o) {
      return {
        rank: o.rank, title: o.title, isPass: o.isPass,
        normalized: o.normalized, tags: o.tags,
        probText: o.isPass ? '' : (o.breakdown
          ? ('被压 ' + Math.round(o.prob * 100) + '% = 同型牌压 ' + Math.round(o.breakdown.same * 100) + '% + 只能靠炸弹压 ' + Math.round(o.breakdown.bomb * 100) + '%')
          : ('被压概率约 ' + Math.round(o.prob * 100) + '%')),
        // 推演结论单独一行：任何提示等级都要能看到"这手让我方升几级"
        mcText: (o.mc && o.mc.trials)
          ? ('推演 ' + o.mc.trials + ' 次：我方双上 ' + Math.round(o.mc.doubleRate * 100) + '% · 拿头游 '
             + Math.round(o.mc.headRate * 100) + '% · 期望升 ' + o.mc.step.toFixed(2) + ' 级')
          : '',
        reasons: (mode === 'full' || o.rank === 1) ? o.reasons.slice(0, 9) : ['（该等级只展开最优方案的理由，升到白银即全展开）'].concat(o.reasons.slice(0, 3))
      };
    });
    this.setData({ hintOpen: true, options: opts });
  },

  closeHint: function () { this.setData({ hintOpen: false }); },

  /**
   * 深度推演：把抽样次数从默认的十几次拉到 1200 次，
   * 给出前三条路线各自的"我方升级期望 / 双上率 / 头游率"，供横向对比学习
   */
  deep: function () {
    var g = this.game;
    if (!g) return;
    var st = g.snapshot(0);
    if (st.turn !== 0) { wx.showToast({ title: '还没轮到你出牌', icon: 'none' }); return; }
    if (g.hands[0].length === 0) { wx.showToast({ title: '你已经出完牌了', icon: 'none' }); return; }
    var t0 = Date.now();
    var res = AI.suggest(st, 3, { mc: true, trials: 1200, budgetMs: 3000 });
    var lines = [], best = null;
    for (var i = 0; i < res.options.length; i++) {
      var o = res.options[i];
      if (o.isPass) { lines.push({ k: '#' + (i + 1), v: '过牌（本轮不跟）', s: '' }); continue; }
      var mc = o.mc || {};
      var step = mc.step || 0;
      if (best === null || step > best) best = step;
      lines.push({
        k: '#' + (i + 1),
        v: o.title,
        s: '双上 ' + Math.round((mc.doubleRate || 0) * 100) + '% · 头游 ' + Math.round((mc.headRate || 0) * 100)
          + '% · 期望升 ' + step.toFixed(2) + ' 级' + (mc.trials ? '（' + mc.trials + ' 次抽样）' : '')
      });
    }
    for (var j = 0; j < lines.length; j++) {
      var mm = /期望升 ([\d.]+) 级/.exec(lines[j].s);
      lines[j].best = !!(mm && Math.abs(parseFloat(mm[1]) - best) < 0.005);
    }
    this.setData({
      deepOpen: true, deepLines: lines,
      deepNote: '按记牌推断出的余牌分布逐手推到本局结束，共 ' + (Date.now() - t0) + 'ms。'
        + '「期望升」= 我方这一手能换来的平均升级级数（双上 3 级 / 头游+三游 2 级 / 头游+末游 1 级 / 对手头游 0 级）。'
    });
  },
  closeDeep: function () { this.setData({ deepOpen: false }); },

  chooseOption: function (e) {
    var rank = Number(e.currentTarget.dataset.rank);
    var s = this.suggestCache;
    if (!s) return;
    var o = s.options[rank - 1];
    if (!o) return;
    if (o.isPass) {
      this.setData({ hintOpen: false, selected: {}, selectedCount: 0 });
      wx.showToast({ title: '已选择最优方案：不要', icon: 'none' });
      return;
    }
    this.setData({ hintOpen: false, reviewText: '' });
    this.selectCards(o.option.cards);
    wx.showToast({ title: '已选中推荐方案 #' + rank, icon: 'none' });
  },

  suggest: function () {
    var s = AI.suggest(this.game.snapshot(0), 3);
    this.suggestCache = s;
    return s;
  },

  // ==================== 出牌 / 不要 ====================
  play: function () {
    if (this.data.busy || this.data.over) return;
    var g = this.game;
    if (g.turn !== 0) return;
    var sel = this.data.selected;
    var cards = this.data.hand.filter(function (c) { return sel[c.id]; });
    if (!cards.length) { wx.showToast({ title: '先点牌选择要出的牌', icon: 'none' }); return; }

    this.suggest();
    var info = R.bestAnalyze(cards, g.level);
    var res = g.play(0, cards);
    if (!res.ok) { wx.showToast({ title: res.error, icon: 'none' }); return; }

    this.judge({ pass: false, info: info });
    this.setData({ selected: {}, selectedCount: 0, busy: true });
    this.refresh();
    if (g.over) { this.onRoundEnd(); return; }
    var self = this;
    setTimeout(function () { self.aiLoop(); }, 420);
  },

  doPass: function () {
    if (this.data.busy || this.data.over) return;
    var g = this.game;
    if (g.turn !== 0 || !g.table.bestMove) return;
    this.suggest();
    var res = g.pass(0);
    if (!res.ok) { wx.showToast({ title: res.error, icon: 'none' }); return; }
    this.judge({ pass: true });
    this.setData({ selected: {}, selectedCount: 0, busy: true });
    this.refresh();
    var self = this;
    setTimeout(function () { self.aiLoop(); }, 380);
  },

  judge: function (playerOption) {
    var s = this.suggestCache;
    this.decisions++;
    var rv = s ? AI.review(playerOption, s, this.game.level) : null;
    if (rv && rv.same) this.sameCount++;
    if (rv && this.data.hintMode !== 'off') {
      this.setData({
        reviewText: (rv.same ? '✅ ' : '💡 ') + rv.text + (rv.same ? '' : ' 最优：' + rv.bestTitle),
        reviewBad: !rv.same
      });
    }
    this.setData({ accuracyText: this.accuracyPercent() + '%' });
    return rv;
  },

  accuracyPercent: function () { return this.decisions ? Math.round(this.sameCount / this.decisions * 100) : 0; },

  // ==================== AI 回合 ====================
  maybeAI: function () {
    var g = this.game;
    if (g.over) { this.onRoundEnd(); return; }
    if (g.turn !== 0) this.aiLoop();
  },

  aiLoop: function () {
    var g = this.game;
    var self = this;
    if (g.over || g.turn === 0) { this.setData({ busy: false }); this.refresh(); return; }
    var seat = g.turn;
    // 电脑对手也走推演（{mc:'auto'}：中局/残局用推演，开局用启发式）。
    // 不加这一项，电脑还会用旧启发式下——而实测推演版比启发式强 145%，
    // 玩家跟着推演建议就等于打软柿子。styles 的噪声/失误率仍然生效。
    var mv = AI.aiMove(g.snapshot(seat), this.style, Math.random, { mc: 'auto' });
    var res;
    if (mv.pass) res = g.pass(seat); else res = g.play(seat, mv.cards);
    if (!res.ok && !res.roundOver) {
      if (g.table.bestMove) g.pass(seat);
      else { var c = g.hands[seat][0]; if (c) g.play(seat, [c]); }
    }
    this.refresh();
    if (g.over) { this.onRoundEnd(); return; }
    if (g.turn === 0) { this.setData({ busy: false }); return; }
    setTimeout(function () { self.aiLoop(); }, 620);
  },

  // ==================== 本局结算 ====================
  onRoundEnd: function () {
    var g = this.game;
    if (this._ended) return;
    this._ended = true;
    var r = g.result;
    if (!r) { this._ended = false; return; }
    var myTeam = 0;
    var win = (r.headTeam === myTeam);
    var doubleWin = win && r.step === 3;
    var acc = this.decisions ? this.sameCount / this.decisions : 0;

    var settle = store.settleRound({
      win: win, doubleWin: doubleWin, step: r.step,
      accuracy: acc, order: r.order, level: g.level, decisionCount: this.decisions
    });

    this.lastOrder = r.order;
    this.teamLevels = r.teamLevels.slice();
    this.levelCard = r.levelAfter;

    this.setData({
      over: true, busy: false,
      result: {
        orderText: r.order.map(function (s, i) {
          return ['头游', '二游', '三游', '末游'][i] + ' ' + AI.seatName(s) + (s === 0 ? '（你）' : (s === 2 ? '（队友）' : ''));
        }),
        label: r.label, step: r.step, summary: r.summary,
        win: win, doubleWin: doubleWin, levelAfter: r.levelAfter,
        accText: this.accuracyPercent() + '%'
      },
      settle: settle,
      matchOver: !!g.matchOver,
      matchWin: g.matchWinner === myTeam
    });
    this._ended = false;
  },

  nextRound: function () {
    if (this.game.matchOver) {
      wx.showToast({ title: '本盘已结束，重新开始', icon: 'none' });
      this.teamLevels = [2, 2]; this.lastOrder = null; this.roundNo = 0; this.levelCard = 2;
      this.decisions = 0; this.sameCount = 0;
    }
    this.roundNo += 1;
    this.startRound();
  },

  leave: function () { wx.switchTab({ url: '/pages/index/index' }); },

  onShareAppMessage: function () {
    var u = store.getUser();
    var r = this.data.result;
    var lb = store.leaderboard('xp', 200);
    return {
      title: (u ? u.nickname : '我') + ' 在掼蛋实战学堂打到「' + this.data.levelName + '」' +
             (r ? ('，本局' + (r.win ? '本队升 ' + r.step + ' 级' : '没拿头游') + '，决策准确率 ' + r.accText) : '') +
             '，全站第 ' + (lb.meRank || '-') + ' 名',
      path: '/pages/index/index'
    };
  },
  onShareTimeline: function () { return { title: '掼蛋实战学堂 · 每手牌都告诉你为什么' }; }
});

function maxVal(cs, level) {
  var m = 0;
  for (var i = 0; i < cs.length; i++) { var v = C.singleValue(cs[i], level); if (v > m) m = v; }
  return m;
}

function styleName(s) {
  return { easy: '入门电脑', normal: '进阶电脑', hard: '高手电脑', master: '钻石电脑' }[s] || '普通电脑';
}
