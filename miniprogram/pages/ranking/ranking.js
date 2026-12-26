/** 排行榜：按学习等级/局数/胜局/准确率排名，展示我的名次并可分享 */
'use strict';
var store = require('../../utils/store.js');
var L = require('../../core/levels.js');

var TABS = [
  { key: 'xp', name: '学习等级' },
  { key: 'rounds', name: '对局局数' },
  { key: 'wins', name: '胜局数' },
  { key: 'accuracy', name: '决策准确率' }
];

Page({
  data: { tabs: TABS, sortBy: 'xp', list: [], me: null, total: 0, meRank: 0 },

  onShow: function () { this.load(this.data.sortBy); },

  switchTab: function (e) { this.load(e.currentTarget.dataset.key); },

  load: function (sortBy) {
    var r = store.leaderboard(sortBy, 100);
    var u = store.getUser();
    var me = null;
    r.list.forEach(function (p) { if (p.isMe) me = p; });
    if (!me && u) {
      me = {
        rank: r.meRank || (r.total + 1), nickname: u.nickname, levelId: u.levelId,
        levelName: L.levelById(u.levelId).name, xp: u.xp, rounds: u.rounds, wins: u.wins,
        doubleWins: u.doubleWins, accuracy: u.rounds ? Math.round(u.accuracySum / u.rounds * 100) : 0,
        isMe: true
      };
    }
    this.setData({ sortBy: sortBy, list: r.list, me: me, total: r.total, meRank: me ? me.rank : 0 });
  },

  onShareAppMessage: function () {
    var me = this.data.me;
    return {
      title: me ? ('我在掼蛋实战学堂排第 ' + me.rank + ' 名（' + me.levelName + '），来挑战我？') : '掼蛋实战学堂排行榜',
      path: '/pages/ranking/ranking'
    };
  },
  onShareTimeline: function () { return { title: '掼蛋实战学堂 · 学习排行榜' }; }
});
