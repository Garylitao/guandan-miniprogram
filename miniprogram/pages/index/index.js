/** 首页：等级进度、继续练习、功能入口 */
'use strict';
var store = require('../../utils/store.js');
var L = require('../../core/levels.js');
var F = require('../../utils/format.js');

Page({
  data: {
    user: null, level: null, next: null, ladder: [], courses: [], courseDone: 0,
    today: false, recent: [], rank: null, hintCn: ''
  },

  onShow: function () {
    var u = store.getUser();
    if (!u) { wx.redirectTo({ url: '/pages/login/login' }); return; }
    // 下次登录自动进入最新等级
    var lv = store.refreshLevel(u);
    store.saveUser(u);
    var nx = L.nextLevelInfo(u.xp, u.coursesDone.length);
    var ladder = L.LEVELS.map(function (x) {
      return {
        id: x.id, name: x.name, alias: x.alias, xp: x.xp,
        state: x.id < lv.id ? 'done' : (x.id === lv.id ? 'cur' : 'lock'),
        need: u.coursesDone.length >= x.needCourses
      };
    });
    var hist = store.history();
    var lb = store.leaderboard('xp', 200);
    this.setData({
      user: u, level: lv, next: nx, ladder: ladder,
      courses: store.COURSES.map(function (c) {
        return { id: c.id, title: c.title, done: u.coursesDone.indexOf(c.id) >= 0, total: c.quiz.length };
      }),
      courseDone: u.coursesDone.length,
      today: u.lastPlayDate !== (function(){var d=new Date();return d.getFullYear()+'-'+(d.getMonth()+1)+'-'+d.getDate();})(),
      recent: hist.slice(0, 3).map(function (h) { return { win: h.win, step: h.step, acc: h.accuracy, time: F.timeAgo(h.t) }; }),
      rank: { xp: lb.meRank, total: lb.total },
      hintCn: L.HINT_CN[lv.hint]
    });
  },

  goTable: function () { wx.navigateTo({ url: '/pages/table/table?level=' + this.data.level.id }); },
  goRules: function () { wx.navigateTo({ url: '/pages/rules/rules?id=' + this.data.courses[0].id }); },
  goRulesAt: function (e) { wx.navigateTo({ url: '/pages/rules/rules?id=' + e.currentTarget.dataset.id }); },
  goRank: function () { wx.switchTab({ url: '/pages/ranking/ranking' }); },
  goForum: function () { wx.switchTab({ url: '/pages/forum/forum' }); },

  onShareAppMessage: function () {
    var u = this.data.user, r = this.data.rank;
    return {
      title: u.nickname + ' 正在掼蛋实战学堂练到「' + this.data.level.name + '」，全站第 ' + (r ? r.xp : '-') + ' 名，来比一比？',
      path: '/pages/index/index'
    };
  },
  onShareTimeline: function () {
    return { title: '掼蛋实战学堂 · 每一步都告诉你为什么出这张牌' };
  }
});
