/**
 * app.js — 小程序入口：登录态检查、等级同步、每日首局
 */
'use strict';
var store = require('./utils/store.js');
var cloud = require('./utils/cloud.js');
var L = require('./core/levels.js');

App({
  globalData: {
    user: null,
    level: L.LEVELS[0],
    lastSettle: null,
    // 云环境 ID：在微信开发者工具开通「云开发」后把 env id 填到这里即可启用云端账号与排行榜
    cloudEnv: ''
  },

  onLaunch: function () {
    if (this.globalData.cloudEnv) cloud.setEnv(this.globalData.cloudEnv);
    var u = store.getUser();
    if (u) {
      this.globalData.user = u;
      this.globalData.level = store.refreshLevel(u);
    }
    // 自动登录：下次打开直接进入最新等级
    this.autoLogin();
  },

  autoLogin: function () {
    var u = store.getUser();
    if (!u) return null;
    u.lastLogin = Date.now();
    store.saveUser(u);
    this.globalData.user = u;
    this.globalData.level = store.refreshLevel(u);
    return u;
  },

  /** 供各页面共用的"当前练习等级"：注册为小白，之后自动进最新等级 */
  currentLevel: function () {
    var u = this.globalData.user;
    if (!u) return L.LEVELS[0];
    return store.refreshLevel(u);
  }
});
