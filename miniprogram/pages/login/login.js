/** 登录注册：手机号 + 验证码。云环境未配置时使用本地验证码模式，功能完整 */
'use strict';
var store = require('../../utils/store.js');
var cloud = require('../../utils/cloud.js');

Page({
  data: {
    phone: '', code: '', sentCode: '', countdown: 0, agree: true,
    nickname: '', tip: '', offline: true, loading: false
  },
  onLoad: function () {
    var u = store.getUser();
    if (u) { wx.switchTab({ url: '/pages/index/index' }); return; }
    this.setData({ offline: !cloud.CONFIG.cloudEnv });
  },
  onPhone: function (e) { this.setData({ phone: (e.detail.value || '').replace(/\D/g, '').slice(0, 11) }); },
  onCode: function (e) { this.setData({ code: (e.detail.value || '').replace(/\D/g, '').slice(0, 6) }); },
  onNick: function (e) { this.setData({ nickname: e.detail.value }); },
  toggleAgree: function () { this.setData({ agree: !this.data.agree }); },

  /** 发送验证码。有云环境走云函数真实下发；无云环境本地生成并直接显示（便于体验/测试） */
  sendCode: function () {
    var p = this.data.phone;
    if (!/^1\d{10}$/.test(p)) { wx.showToast({ title: '请输入 11 位手机号', icon: 'none' }); return; }
    if (this.data.countdown > 0) return;
    var self = this;
    if (!this.data.offline) {
      cloud.call('login', { action: 'sendCode', phone: p }).then(function (r) {
        wx.showToast({ title: r.sent ? '验证码已发送' : '发送失败，请重试', icon: 'none' });
      });
    } else {
      var c = String(Math.floor(100000 + Math.random() * 900000));
      self.setData({ sentCode: c, tip: '本地体验模式：验证码 ' + c + '（配置云开发后自动改为真实短信）' });
      wx.showToast({ title: '验证码已生成', icon: 'none' });
    }
    this.setData({ countdown: 60 });
    var t = setInterval(function () {
      var n = self.data.countdown - 1;
      self.setData({ countdown: n });
      if (n <= 0) clearInterval(t);
    }, 1000);
  },

  doLogin: function () {
    var p = this.data.phone, c = this.data.code;
    if (!/^1\d{10}$/.test(p)) { wx.showToast({ title: '请输入 11 位手机号', icon: 'none' }); return; }
    if (!/^\d{6}$/.test(c)) { wx.showToast({ title: '请输入 6 位验证码', icon: 'none' }); return; }
    if (!this.data.agree) { wx.showToast({ title: '请先同意用户协议', icon: 'none' }); return; }
    var self = this;
    this.setData({ loading: true });

    if (!this.data.offline) {
      cloud.call('login', { action: 'verify', phone: p, code: c, nickname: this.data.nickname }).then(function (r) {
        self.setData({ loading: false });
        if (r && r.ok) self.finish(p);
        else wx.showToast({ title: (r && r.msg) || '验证码不正确', icon: 'none' });
      });
      return;
    }
    // 本地模式
    if (this.data.sentCode && c !== this.data.sentCode) {
      this.setData({ loading: false });
      wx.showToast({ title: '验证码不正确', icon: 'none' });
      return;
    }
    this.finish(p);
  },

  finish: function (phone) {
    var u = store.login(phone, this.data.nickname);
    getApp().globalData.user = u;
    getApp().globalData.level = store.refreshLevel(u);
    wx.showToast({ title: '注册成功，从小白开始', icon: 'success' });
    setTimeout(function () { wx.switchTab({ url: '/pages/index/index' }); }, 700);
  },

  /** 微信一键获取手机号（需企业主体 + 云开发，未开通时自动提示用手动方式） */
  onGetPhone: function (e) {
    var self = this;
    if (!e.detail || !e.detail.code) {
      wx.showToast({ title: '未授权，请用短信验证码登录', icon: 'none' });
      return;
    }
    if (this.data.offline) {
      wx.showToast({ title: '未配置云开发，请用短信验证码登录', icon: 'none' });
      return;
    }
    cloud.call('login', { action: 'phone', code: e.detail.code }).then(function (r) {
      if (r && r.ok && r.phone) self.finish(r.phone);
      else wx.showToast({ title: '获取手机号失败，请用验证码登录', icon: 'none' });
    });
  }
});
