/** 我的：资料、统计数据、各榜名次、战绩历史、分享与数据重置 */
'use strict';
var store = require('../../utils/store.js');
var L = require('../../core/levels.js');
var F = require('../../utils/format.js');

Page({
  data: {
    user: null, level: null, next: null, stats: [], ranks: [], history: [], hintCn: '', courseDone: 0
  },

  onShow: function () {
    var u = store.getUser();
    if (!u) { wx.redirectTo({ url: '/pages/login/login' }); return; }
    var lv = store.refreshLevel(u);
    store.saveUser(u);
    var nx = L.nextLevelInfo(u.xp, u.coursesDone.length);
    var acc = u.rounds ? Math.round(u.accuracySum / u.rounds * 100) : 0;

    var boards = ['xp', 'rounds', 'wins', 'accuracy'];
    var names = { xp: '学习等级', rounds: '对局局数', wins: '胜局数', accuracy: '决策准确率' };
    var ranks = boards.map(function (b) {
      var r = store.leaderboard(b, 200);
      return { name: names[b], rank: r.meRank || '-', total: r.total };
    });

    this.setData({
      user: u, level: lv, next: nx, courseDone: u.coursesDone.length,
      hintCn: L.HINT_CN[lv.hint],
      stats: [
        { k: '经验值', v: u.xp },
        { k: '对局局数', v: u.rounds },
        { k: '胜局数', v: u.wins },
        { k: '双上次数', v: u.doubleWins },
        { k: '决策准确率', v: acc + '%' },
        { k: '连续打卡', v: u.streak + ' 天' }
      ],
      ranks: ranks,
      history: store.history().slice(0, 20).map(function (h) {
        return {
          win: h.win, doubleWin: h.doubleWin, step: h.step, acc: h.accuracy,
          level: h.level, xp: h.xp, time: F.dateText(h.t)
        };
      })
    });
  },

  goTable: function () { wx.navigateTo({ url: '/pages/table/table?level=' + this.data.level.id }); },
  goRules: function () { wx.navigateTo({ url: '/pages/rules/rules' }); },

  reset: function () {
    var self = this;
    wx.showModal({
      title: '重置学习数据',
      content: '将清空账号、等级、战绩与论坛内容，回到小白重新开始。此操作不可恢复。',
      confirmText: '确认重置', confirmColor: '#d9382f',
      success: function (r) {
        if (r.confirm) {
          store.resetAll();
          wx.showToast({ title: '已重置', icon: 'success' });
          setTimeout(function () { wx.redirectTo({ url: '/pages/login/login' }); }, 800);
        }
      }
    });
  },

  onShareAppMessage: function () {
    var u = this.data.user;
    return {
      title: u.nickname + ' 在掼蛋实战学堂练到「' + this.data.level.name + '」，' +
             '决策准确率 ' + (this.data.stats[4] ? this.data.stats[4].v : '-') + '，来比比？',
      path: '/pages/index/index'
    };
  }
});
