/** 论坛：话题列表、发帖、点赞、进入详情 */
'use strict';
var store = require('../../utils/store.js');
var F = require('../../utils/format.js');

var TAGS = ['全部', '规则提问', '技巧分享', '实战复盘', '闲聊'];
var POST_TAGS = ['规则提问', '技巧分享', '实战复盘', '闲聊'];

Page({
  data: {
    tags: TAGS, postTags: POST_TAGS, tag: '全部', posts: [],
    showForm: false, title: '', content: '', newTag: '技巧分享', sortHot: false
  },

  onShow: function () { this.load(); },

  load: function () {
    var u = store.getUser();
    var list = store.forumPosts().map(function (p) {
      return {
        id: p.id, author: p.author, avatarText: p.avatarText, tag: p.tag, title: p.title,
        brief: (p.content || '').replace(/\n/g, ' ').slice(0, 60),
        timeText: F.timeAgo(p.time), likes: p.likes.length, liked: u ? p.likes.indexOf(u.uid) >= 0 : false,
        comments: p.comments.length, hot: p.likes.length * 2 + p.comments.length * 3
      };
    });
    var tag = this.data.tag;
    if (tag !== '全部') list = list.filter(function (x) { return x.tag === tag; });
    list.sort(this.data.sortHot
      ? function (a, b) { return b.hot - a.hot; }
      : function (a, b) { return 0; });
    this.setData({ posts: list });
  },

  setTag: function (e) { this.setData({ tag: e.currentTarget.dataset.t }); this.load(); },
  setSort: function (e) { this.setData({ sortHot: e.currentTarget.dataset.hot === '1' }); this.load(); },
  toggleForm: function () { this.setData({ showForm: !this.data.showForm }); },
  onTitle: function (e) { this.setData({ title: e.detail.value }); },
  onContent: function (e) { this.setData({ content: e.detail.value }); },
  pickTag: function (e) { this.setData({ newTag: e.currentTarget.dataset.t }); },

  submitPost: function () {
    if (!this.data.title.trim()) { wx.showToast({ title: '写个标题吧', icon: 'none' }); return; }
    if (this.data.content.trim().length < 5) { wx.showToast({ title: '内容太短了', icon: 'none' }); return; }
    store.addPost(this.data.title.trim(), this.data.content.trim(), this.data.newTag);
    this.setData({ showForm: false, title: '', content: '' });
    wx.showToast({ title: '发布成功', icon: 'success' });
    this.load();
  },

  like: function (e) {
    var id = e.currentTarget.dataset.id;
    var r = store.toggleLike(id);
    if (r) { wx.vibrateShort({ type: 'light' }); this.load(); }
  },

  open: function (e) { wx.navigateTo({ url: '/pages/topic/topic?id=' + e.currentTarget.dataset.id }); },

  onShareAppMessage: function () { return { title: '牌友论坛 · 掼蛋提问与复盘', path: '/pages/forum/forum' }; }
});
