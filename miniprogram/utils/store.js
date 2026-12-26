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
