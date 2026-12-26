/** 帖子详情：正文、点赞、留言、回复 */
'use strict';
var store = require('../../utils/store.js');
var F = require('../../utils/format.js');

Page({
  data: { post: null, liked: false, likeCount: 0, comments: [], input: '', replyTo: null },

  onLoad: function (opts) { this.pid = opts.id; this.load(); },

  load: function () {
    var p = store.getPost(this.pid);
    if (!p) { wx.showToast({ title: '话题不存在', icon: 'none' }); return; }
    var self = this;
    var comments = p.comments.map(function (c) {
      return {
        id: c.id, author: c.author, avatarText: c.avatarText, content: c.content,
        timeText: F.timeAgo(c.time),
        replies: (c.replies || []).map(function (r) {
          return { id: r.id, author: r.author, avatarText: r.avatarText, content: r.content, timeText: F.timeAgo(r.time) };
        })
      };
    });
    this.setData({
      post: { id: p.id, title: p.title, content: p.content, author: p.author, avatarText: p.avatarText,
              tag: p.tag, timeText: F.timeAgo(p.time) },
      liked: store.isLiked(p), likeCount: p.likes.length, comments: comments
    });
  },

  like: function () { var r = store.toggleLike(this.pid); if (r) { wx.vibrateShort({ type: 'light' }); this.load(); } },
  onInput: function (e) { this.setData({ input: e.detail.value }); },
  replyTo: function (e) { this.setData({ replyTo: { id: e.currentTarget.dataset.id, author: e.currentTarget.dataset.author } }); },
  cancelReply: function () { this.setData({ replyTo: null }); },

  send: function () {
    var v = (this.data.input || '').trim();
    if (!v) { wx.showToast({ title: '说点什么吧', icon: 'none' }); return; }
    if (this.data.replyTo) store.addReply(this.pid, this.data.replyTo.id, v);
    else store.addComment(this.pid, v);
    this.setData({ input: '', replyTo: null });
    wx.showToast({ title: '已发布', icon: 'success' });
    this.load();
  },

  onShareAppMessage: function () {
    var p = this.data.post;
    return { title: p ? p.title : '掼蛋牌友论坛', path: '/pages/topic/topic?id=' + this.pid };
  }
});
