/** 规则课堂：8 课图文讲解 + 随堂测验 + 打卡 */
'use strict';
var store = require('../../utils/store.js');
var COURSES = require('../../core/courses.js').COURSES;

Page({
  data: { list: [], cur: null, answers: {}, submitted: false, rightCount: 0, doneCount: 0, justDone: false },

  onLoad: function (opts) {
    var u = store.getUser();
    var list = COURSES.map(function (c, i) {
      return { id: c.id, idx: i + 1, title: c.title, done: u.coursesDone.indexOf(c.id) >= 0, qn: c.quiz.length };
    });
    this.setData({ list: list, doneCount: u.coursesDone.length });
    if (opts && opts.id) this.open({ currentTarget: { dataset: { id: Number(opts.id) } } });
  },

  open: function (e) {
    var id = Number(e.currentTarget.dataset.id);
    var c = COURSES.filter(function (x) { return x.id === id; })[0];
    var qs = c.quiz.map(function (q, i) {
      return { i: i, q: q.q, options: q.options.map(function (o, oi) { return { t: o, v: oi }; }), explain: q.explain, answer: q.answer };
    });
    this.setData({ cur: { id: c.id, title: c.title, body: c.body, quiz: qs }, answers: {}, submitted: false, rightCount: 0, justDone: false });
    wx.pageScrollTo({ scrollTop: 0, duration: 0 });
  },

  pick: function (e) {
    if (this.data.submitted) return;
    var q = Number(e.currentTarget.dataset.q), v = Number(e.currentTarget.dataset.v);
    var a = this.data.answers; a[q] = v;
    this.setData({ answers: a });
  },

  submit: function () {
    var cur = this.data.cur, a = this.data.answers, right = 0;
    for (var i = 0; i < cur.quiz.length; i++) if (a[i] === cur.quiz[i].answer) right++;
    this.setData({ submitted: true, rightCount: right });
  },

  finishCourse: function () {
    var u = store.markCourseDone(this.data.cur.id);
    var list = this.data.list.map(function (x) {
      return { id: x.id, idx: x.idx, title: x.title, done: u.coursesDone.indexOf(x.id) >= 0, qn: x.qn };
    });
    this.setData({ list: list, doneCount: u.coursesDone.length, justDone: true });
    wx.showToast({ title: '打卡成功 +25 XP', icon: 'success' });
  },

  back: function () { this.setData({ cur: null }); },

  startPlay: function () { wx.navigateTo({ url: '/pages/table/table?level=' + store.refreshLevel(store.getUser()).id }); },

  onShareAppMessage: function () {
    return { title: '掼蛋规则 8 课，从级牌到过 A 一次讲透', path: '/pages/rules/rules' };
  }
});
