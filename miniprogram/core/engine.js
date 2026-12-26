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
