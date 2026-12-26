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
