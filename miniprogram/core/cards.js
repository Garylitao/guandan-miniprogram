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
