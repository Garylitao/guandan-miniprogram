/**
 * 云函数 forum：论坛话题的发布 / 列表 / 点赞 / 留言 / 回复 / 删除
 *
 * 集合：posts
 * event: { action, ... }
 *   list    { limit }                        列表（按时间倒序）
 *   get     { id }                           单帖
 *   add     { author, avatarText, title, content, tag, authorUid }
 *   saveAll { posts:[...] }                   首次上云时把本地已有帖子批量补入（按 id 幂等 upsert）
 *   like    { id, uid }                      点赞 / 取消（同一 uid 二次调用即取消）
 *   comment { id, author, avatarText, content }
 *   reply   { id, commentId, author, avatarText, content }
 *   delete  { id, authorUid }                仅作者可删
 *
 * 三个必须注意的点：
 *   1) 前端一律用业务字段 `id`（如 'p1'、'pm3x7a'）来标识帖子，而云数据库的 `_id`
 *      是自动生成的。所有单帖操作都必须先按 `id` 查到文档、拿到它的 `_id` 再去
 *      doc(...).update()，直接 doc(前端id) 在线上必定查不到（本文件早期版本的 bug）。
 *   2) 文档不存在时真实 wx-server-sdk 是「抛异常」而不是返回空，必须接住并转成业务错误。
 *   3) saveAll 只做「按 id 幂等新增」，永不删除或覆盖他人数据 —— 早期前端推全量列表
 *      会在多人场景下互相覆盖。
 */
const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();
const _ = db.command;

const POSTS = 'posts';
const MAX_LIST = 50;
/** 单帖评论/回复上限，防止文档无限膨胀（云数据库单文档 16MB 上限） */
const MAX_COMMENTS = 200;
const MAX_REPLIES = 50;

function rid(prefix) {
  return prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

/** 云端文档 → 前端结构（前端一律用 id，不是 _id） */
function toClient(doc) {
  return {
    id: doc.id || doc._id,
    _id: doc._id,
    author: doc.author,
    avatarText: doc.avatarText,
    title: doc.title,
    content: doc.content,
    tag: doc.tag || '闲聊',
    time: doc.time,
    likes: doc.likes || [],
    comments: doc.comments || [],
    authorUid: doc.authorUid
  };
}

/**
 * 找到帖子文档。
 * 先按业务 id 查（前端约定），再兜底按 _id 查（兼容旧数据或直接传云端 id 的调用）。
 * 返回文档本身（含 _id），查不到返回 null —— 不抛异常。
 */
async function findPost(col, id) {
  const want = String(id || '');
  if (!want) return null;
  try {
    const byBizId = await col.where({ id: want }).limit(1).get();
    if (byBizId.data && byBizId.data.length) return byBizId.data[0];
  } catch (e) { /* 落到 _id 兜底 */ }
  try {
    const r = await col.doc(want).get();
    if (r && r.data) return r.data;
  } catch (e) { /* 确实不存在 */ }
  return null;
}

exports.main = async (event) => {
  const posts = db.collection(POSTS);
  const a = event.action;
  const now = Date.now();

  if (a === 'list') {
    const limit = Math.min(MAX_LIST, Math.max(1, Number(event.limit) || MAX_LIST));
    const r = await posts.orderBy('time', 'desc').limit(limit).get();
    return { ok: true, posts: r.data.map(toClient) };
  }

  if (a === 'get') {
    const doc = await findPost(posts, event.id);
    if (!doc) return { ok: false, msg: '帖子不存在' };
    return { ok: true, post: toClient(doc) };
  }

  if (a === 'add') {
    if (!event.title && !event.content) return { ok: false, msg: '标题和内容不能都为空' };
    const doc = {
      id: rid('p'),
      author: event.author || '匿名牌友',
      avatarText: (event.author || '匿').slice(0, 1),
      title: String(event.title || '').slice(0, 60),
      content: String(event.content || '').slice(0, 5000),
      tag: event.tag || '闲聊',
      time: now,
      likes: [],
      comments: [],
      authorUid: event.authorUid || ''
    };
    const added = await posts.add({ data: doc });
    doc._id = added._id;
    return { ok: true, post: toClient(doc) };
  }

  // 首次上云：把本地已有帖子按业务 id 幂等补入云端
  if (a === 'saveAll') {
    const incoming = Array.isArray(event.posts) ? event.posts : [];
    let added = 0;
    let skipped = 0;
    for (const p of incoming) {
      const pid = String(p.id || '');
      if (!pid) { skipped++; continue; }
      const exists = await posts.where({ id: pid }).count();
      if (exists.total > 0) { skipped++; continue; }
      await posts.add({
        data: {
          id: pid,
          author: p.author || '匿名牌友',
          avatarText: p.avatarText || (p.author || '匿').slice(0, 1),
          title: String(p.title || '').slice(0, 60),
          content: String(p.content || '').slice(0, 5000),
          tag: p.tag || '闲聊',
          time: p.time || now,
          likes: p.likes || [],
          comments: p.comments || [],
          authorUid: p.authorUid || ''
        }
      });
      added++;
    }
    return { ok: true, added, skipped, total: incoming.length };
  }

  if (a === 'like') {
    const uid = String(event.uid || '');
    if (!uid) return { ok: false, msg: '缺少 uid' };
    const doc = await findPost(posts, event.id);
    if (!doc) return { ok: false, msg: '帖子不存在' };
    const likes = doc.likes || [];
    const has = likes.indexOf(uid) >= 0;
    await posts.doc(doc._id).update({
      data: { likes: has ? _.pull(uid) : _.push([uid]) }
    });
    return { ok: true, liked: !has, count: has ? likes.length - 1 : likes.length + 1 };
  }

  if (a === 'comment') {
    const doc = await findPost(posts, event.id);
    if (!doc) return { ok: false, msg: '帖子不存在' };
    if ((doc.comments || []).length >= MAX_COMMENTS) {
      return { ok: false, msg: '该帖留言已达上限' };
    }
    if (!String(event.content || '').trim()) return { ok: false, msg: '留言内容不能为空' };
    const c = {
      id: rid('c'),
      author: event.author || '匿名牌友',
      avatarText: (event.author || '匿').slice(0, 1),
      content: String(event.content || '').slice(0, 1000),
      time: now,
      replies: []
    };
    await posts.doc(doc._id).update({ data: { comments: _.push([c]) } });
    return { ok: true, comment: c };
  }

  if (a === 'reply') {
    const doc = await findPost(posts, event.id);
    if (!doc) return { ok: false, msg: '帖子不存在' };
    if (!String(event.content || '').trim()) return { ok: false, msg: '回复内容不能为空' };
    let hit = false;
    const comments = (doc.comments || []).map((c) => {
      if (c.id !== event.commentId) return c;
      hit = true;
      const replies = (c.replies || []).slice();
      if (replies.length >= MAX_REPLIES) return c;
      replies.push({
        id: rid('r'),
        author: event.author || '匿名牌友',
        avatarText: (event.author || '匿').slice(0, 1),
        content: String(event.content || '').slice(0, 1000),
        time: now
      });
      return Object.assign({}, c, { replies });
    });
    if (!hit) return { ok: false, msg: '留言不存在' };
    await posts.doc(doc._id).update({ data: { comments } });
    return { ok: true };
  }

  if (a === 'delete') {
    const doc = await findPost(posts, event.id);
    if (!doc) return { ok: false, msg: '帖子不存在' };
    if (doc.authorUid && doc.authorUid !== event.authorUid) {
      return { ok: false, msg: '只能删除自己的帖子' };
    }
    await posts.doc(doc._id).remove();
    return { ok: true };
  }

  return { ok: false, msg: '未知操作：' + a };
};
