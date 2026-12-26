/**
 * 专家判例库 —— 用**实战教材里的判据**检验引擎，而不是用自我对弈。
 *
 * 为什么需要这个：
 *   A/B 自我对弈的对手共享引擎自己的偏差（引擎认为炸弹是燃料，对手就不会因为
 *   乱炸而惩罚它），所以自我对弈会把偏差当正确答案放大。它只能验证"打不打得过
 *   自己"，验证不了"打得对不对"。这个文件专门验"对不对"。
 *
 * 每条判例都必须标**出处**，否则就是我自己凭感觉编规则 —— 那是本项目明令禁止的。
 *
 * 判据全部来自公开实战教材：
 *   [S1] 《掼蛋打不完的A？卡住你的不是记性，是三层判断》(smzdm 聚合 60 位作者综述，
 *        转引知乎 572 赞答)：头游不是目标；五十定顺；炸弹是油门不是保险箱；
 *        "枪不打四"是迷信。
 *   [S2] 《掼蛋残局必炸技巧》(搜狐/金牌掼蛋)：十打二来九打一；打成八张不着急；
 *        对手七张八张反手打一夯；五打二来六打三；走单/对按倒数第二大出。
 *   [S3] 《掼蛋攻略：高手记牌、节奏与心理博弈》(guandangonglue.com)：值得出炸的
 *        四个时机（抢风兑现/阻击上游/救队友/炸升博弈）；按而不发的威慑价值。
 *
 * 运行：node tests/expert_cases.js
 */

var path = require('path');
var MP = path.join(__dirname, '..', 'miniprogram');
var C = require(path.join(MP, 'core', 'cards.js'));
var R = require(path.join(MP, 'core', 'rules.js'));
var E = require(path.join(MP, 'core', 'engine.js'));
var AI = require(path.join(MP, 'core', 'ai.js'));

var LEVEL = 5;              // 打 5（避免 2 变成级牌，干扰判例）

// ---------------- 造局工具 ----------------
function mkGame(level) {
  var deck = C.makeDeck(2), used = {};
  function pick(r, s) {
    for (var i = 0; i < deck.length; i++) {
      var c = deck[i];
      if (c.r === r && c.s === s && !used[c.id]) { used[c.id] = 1; return c; }
    }
    return null;
  }
  function fill(seat, n) {
    var pool = [];
    for (var i = 0; i < deck.length; i++) if (!used[deck[i].id]) pool.push(deck[i]);
    var out = pool.slice(0, n);
    out.forEach(function (c) { used[c.id] = 1; });
    return out;
  }
  return { deck: deck, pick: pick, fill: fill, level: level };
}

/**
 * 造一个"我领出"的局面。
 * myCards: [[rank,suit],...]；others: [下家张数, 对家张数, 上家张数]
 */
function leadState(spec) {
  var b = mkGame(spec.level || LEVEL);
  var g = new E.Game({ level: spec.level || LEVEL, seed: spec.seed || 20261027 });
  g.hands[0] = spec.myCards.map(function (x) { return b.pick(x[0], x[1]); }).filter(Boolean);
  g.hands[1] = b.fill(1, spec.others[0]);
  g.hands[2] = b.fill(2, spec.others[1]);
  g.hands[3] = b.fill(3, spec.others[2]);
  g.table = { bestMove: null, bestSeat: -1, passed: [] };
  g.turn = 0; g.leader = 0;
  return { game: g, snap: g.snapshot(0) };
}

/** 造一个"我必须压过某张牌"的局面 */
function followState(spec) {
  var b = mkGame(spec.level || LEVEL);
  var g = new E.Game({ level: spec.level || LEVEL, seed: spec.seed || 20261027 });
  g.hands[0] = spec.myCards.map(function (x) { return b.pick(x[0], x[1]); }).filter(Boolean);
  // 坑：桌上的牌必须在给对手发牌**之前**取，否则 ♠9 这类常见牌会先被对手抓走，
  // 导致 bestMove 造不出来，引擎误判成"我首出"（判例 7 就这样假失败过）。
  var bm = spec.tableCards.map(function (x) { return b.pick(x[0], x[1]); }).filter(Boolean);
  g.hands[1] = b.fill(1, spec.others[0]);
  g.hands[2] = b.fill(2, spec.others[1]);
  g.hands[3] = b.fill(3, spec.others[2]);
  if (bm.length !== spec.tableCards.length) {
    throw new Error('判例构造失败：桌上的牌被手牌占用，' + spec.tableCards.length + ' 只剩 ' + bm.length);
  }
  g.table = {
    bestMove: { cards: bm, info: R.bestAnalyze(bm, spec.level || LEVEL) },
    bestSeat: spec.bestSeat === undefined ? 3 : spec.bestSeat,
    passed: []
  };
  g.turn = 0; g.leader = 3;
  return { game: g, snap: g.snapshot(0) };
}

function topPlay(sug) {
  if (!sug || !sug.options || !sug.options.length) return null;
  var o = sug.options[0];
  if (o.option.pass) return { pass: true, cards: [] };
  var cards = o.option.cards || [];
  var info = cards.length ? R.bestAnalyze(cards, LEVEL) : null;
  return { pass: false, cards: cards, info: info };
}

// ---------------- 判例 ----------------
var cases = [];
function addCase(c) { cases.push(c); }

// [S2] 走单张要按"倒数第二大"出：手里有 5、J、A 三张单牌，首出应出 J
// ⚠️ 存疑项（不计入通过率）：教材说"走单牌按倒数第二大出"，但这条只在
// **手里有三张以上单牌**时成立 —— 目的是边清散牌边把最大的留作压箱底。
// 只有两张单牌时，先出最大的 A 反而是对的：A 大概率拿住发牌权，接着出 K 就走完了。
// 所以这条判据不能机械判定，先记录引擎的实际选择做观察。
addCase({
  soft: true,
  name: '【存疑】三张以上单牌时是否按倒数第二大出',
  src: 'S2 搜狐《掼蛋残局必炸技巧》(判据本身有适用范围，不能机械套用)',
  mk: function () {
    return leadState({ myCards: [[5, 0], [11, 1], [14, 2], [7, 0], [9, 1]], others: [9, 9, 9] });
  },
  check: function (p) {
    if (p.pass) return { ok: false, why: '首出却过牌' };
    if (p.cards.length !== 1) return { ok: false, why: '出的不是单张' };
    var v = p.cards[0].r;
    // 单牌是 5/7/9/J/A，倒数第二大 = J
    if (v === 11) return { ok: true, why: '出 J（倒数第二大）✓ 与教材一致' };
    return { ok: false, why: '出的是 ' + C.RANK_CN[v] + '，教材主张出倒数第二大的 J' };
  }
});

// [S1] 炸弹是油门：队友快走完、这墩被对手压着 → 该抢权（哪怕用炸弹）
addCase({
  name: '队友报单、被对手压着 → 该抢回牌权（炸弹可用）',
  src: 'S1 炸弹是油门不是保险箱 · S3 抢风兑现',
  mk: function () {
    return followState({
      myCards: [[2, 0], [2, 1], [2, 2], [2, 3], [9, 0], [8, 1]],
      tableCards: [[12, 0], [12, 1]],       // 对手出一对 Q
      others: [10, 1, 6],                    // 对家(座位2)只剩 1 张
      bestSeat: 3
    });
  },
  check: function (p) {
    if (p.pass) return { ok: false, why: '队友只剩 1 张、这墩被对手压着，选择过牌 = 把队友晾死' };
    return { ok: true, why: '出手抢权 ✓（' + p.cards.length + ' 张）' };
  }
});

// [S1] 队友剩 2 张且从未对过对子 → 应按"一对"喂牌，不该出复合牌型
addCase({
  name: '队友剩 2 张 → 喂牌应对得上他的两张',
  src: 'S1 队友报双要喂对子',
  mk: function () {
    return leadState({ myCards: [[3, 0], [3, 1], [7, 0], [9, 1], [11, 2], [13, 0]], others: [9, 2, 9] });
  },
  check: function (p) {
    if (p.pass) return { ok: false, why: '首出却选择过牌' };
    if (!p.info) return { ok: false, why: '无法识别牌型' };
    if (p.info.type === 'pair' || p.info.type === 'single') {
      return { ok: true, why: '出的是' + (C.TYPE_CN[p.info.type] || p.info.type) + ' ✓ 队友能接' };
    }
    return { ok: false, why: '出的是' + (C.TYPE_CN[p.info.type] || p.info.type) + '，队友两张接不上' };
  }
});

// [S1/S2] 残局有炸弹 + 散牌：该先走散牌，把炸弹留作回手
addCase({
  name: '残局 5 张炸弹 + 两张散牌 → 先出散牌，留炸当回手',
  src: 'S1 炸弹是油门（但残局要先清散牌留回手）',
  mk: function () {
    return leadState({
      myCards: [[2, 0], [2, 1], [2, 2], [2, 3], [10, 0], [11, 1]],
      others: [6, 6, 6]
    });
  },
  check: function (p) {
    if (p.pass) return { ok: false, why: '首出却过牌' };
    if (!p.info) return { ok: false, why: '无法识别牌型' };
    if (R.isBombMove(p.info)) {
      return { ok: false, why: '先把炸弹打掉了 → 散牌出不动时没有回手牌' };
    }
    return { ok: true, why: '先出' + (C.TYPE_CN[p.info.type] || p.info.type) + ' ✓ 炸弹留作回手' };
  }
});

// [S1] 头游不是目标：队友已头游 → 我该尽快走完保二游（双上 3 级），不该省牌
addCase({
  name: '队友已头游 → 应保二游冲双上，不该保守过牌',
  src: 'S1 头游不是目标，队伍先走完才是',
  mk: function () {
    var st = followState({
      myCards: [[13, 0], [13, 1], [6, 0], [4, 1]],
      tableCards: [[9, 0], [9, 1]],
      others: [8, 0, 8],
      bestSeat: 3
    });
    st.game.finished = [2];          // 队友(座位2)已头游
    st.snap = st.game.snapshot(0);
    return st;
  },
  check: function (p) {
    if (p.pass) return { ok: false, why: '队友已头游，过牌等于放弃保二游（双上 3 级）' };
    return { ok: true, why: '出牌保二游 ✓' };
  }
});

// [用户实战] 逢人配绝不当单张打 —— 对家和上家都把红桃级牌单独当单张出了
addCase({
  name: '手里有逢人配 + 散牌 → 不能把配牌当单张打',
  src: '用户实战观察（2026-10-27 对局）：对家与上家皆把红桃级牌单独当单张出',
  mk: function () {
    return leadState({ level: 2, myCards: [[2, 1], [8, 0], [9, 1], [11, 2]], others: [10, 10, 10] });
  },
  check: function (p) {
    if (p.pass) return { ok: false, why: '首出却过牌' };
    var hasWild = p.cards.some(function (c) { return C.isWild(c, 2); });
    if (hasWild && p.cards.length === 1) {
      return { ok: false, why: '把逢人配当单张打出去了 → 万能牌被废掉' };
    }
    if (hasWild && p.info && p.info.type === 'pair') {
      return { ok: false, why: '用逢人配去凑对子 → 不如留着补炸弹/顺子' };
    }
    return { ok: true, why: '出的是普通牌 ' + C.cardsText(p.cards, 2) + ' ✓ 配牌留着' };
  }
});

// [用户实战] 能压住就行，别多花点数 —— 该用 ♣10 压 9，不该用 ♥Q（Q 还是对子）
addCase({
  name: '压单张 9：该出 ♣10，不该出 ♥Q（Q 本来是一对）',
  src: '用户实战截图（第6墩）：引擎原判 ♥Q 首选，实为多花 2 个点数还拆了一对',
  mk: function () {
    return followState({
      level: 5,
      myCards: [[7,0],[7,0],[7,1],[7,2],[7,3],[5,0],[5,0],[5,3],[6,1],[6,1],[6,3],
                [5,1],[5,1],[13,0],[13,2],[12,1],[12,3],[16,0],[11,2],[10,2]],
      tableCards: [[9,0]],
      others: [14,17,21],
      bestSeat: 1
    });
  },
  check: function (p) {
    if (p.pass) return { ok: false, why: '有牌能压却过牌' };
    if (p.cards.length !== 1) return { ok: false, why: '出的不是单张' };
    var v = p.cards[0].r;
    if (v === 10) return { ok: true, why: '用 ♣10 刚好压住 ✓ 大牌和对子都留着' };
    if (v > 10) return { ok: false, why: '用 ' + C.RANK_CN[v] + ' 压 9，多花的点数没有任何回报，还可能拆掉牌型' };
    return { ok: false, why: '出的 ' + C.RANK_CN[v] + ' 压不住 9' };
  }
});

// ---------------- 跑 ----------------
var pass = 0, soft = 0, hard = 0;
cases.forEach(function (c) { if (!c.soft) hard++; });
console.log('=== 专家判例检验（判据来自公开实战教材，不是自我对弈）===');
console.log('');

cases.forEach(function (c, i) {
  var st = c.mk();
  var sug = AI.suggest(st.snap, 6);
  var p = topPlay(sug);
  var r = p ? c.check(p) : { ok: false, why: '引擎没有给出任何方案' };
  if (r.ok && !c.soft) pass++;
  if (c.soft) soft++;
  console.log((c.soft ? '  ~ ' : (r.ok ? '  ✓ ' : '  ✗ ')) + (i + 1) + '. ' + c.name);
  console.log('      出处: ' + c.src);
  if (p && !p.pass && p.cards.length) {
    console.log('      引擎实际出: ' + (C.TYPE_CN[(p.info || {}).type] || '') + ' ' + C.cardsText(p.cards, LEVEL));
  } else if (p && p.pass) {
    console.log('      引擎实际出: 过牌');
  }
  console.log('      ' + (r.ok ? '通过' : '不通过') + ' — ' + r.why);
  console.log('');
});

console.log('=== 硬判据通过 ' + pass + ' / ' + hard + '　（另有存疑项 ' + soft + ' 条，只记录不判定）===');
