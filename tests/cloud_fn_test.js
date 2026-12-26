/**
 * tests/cloud_fn_test.js — 云函数本地验证台
 *
 * 用 mock 的 wx-server-sdk（tests/mock_wx_server_sdk.js）把 cloudfunctions/ 下
 * 5 个云函数真正执行一遍，覆盖「初始化 → 注册 → 登录 → 存进度 → 排行榜 → 论坛」
 * 完整链路。无需云环境即可跑：  node tests/cloud_fn_test.js
 *
 * 这样做的意义：测试号无法开通云开发，但云函数逻辑必须先被验证过，
 * 否则等真正部署时才会在线上暴露问题。
 */
'use strict';

const path = require('path');
const Module = require('module');

// ---------- 1. 把 require('wx-server-sdk') 重定向到内存替身 ----------
const MOCK = path.join(__dirname, 'mock_wx_server_sdk.js');
const origResolve = Module._resolveFilename;
Module._resolveFilename = function (request, ...rest) {
  if (request === 'wx-server-sdk') return MOCK;
  return origResolve.call(this, request, ...rest);
};

const mockSdk = require(MOCK);

// ---------- 2. 断言框架 ----------
let pass = 0;
let fail = 0;
const failures = [];

function ok(cond, label, extra) {
  if (cond) { pass++; return true; }
  fail++;
  failures.push(label + (extra !== undefined ? '  → 实际: ' + JSON.stringify(extra) : ''));
  return false;
}

function eq(actual, expected, label) {
  return ok(actual === expected, label, actual);
}

function section(name) {
  console.log('\n=== ' + name + ' ===');
}

// ---------- 3. 加载云函数（每次清缓存，拿到干净的模块实例） ----------
const CF = path.join(__dirname, '..', 'cloudfunctions');
function load(name) {
  const p = path.join(CF, name, 'index.js');
  delete require.cache[require.resolve(p)];
  return require(p);
}

const DB = mockSdk.__store;
function rows(name) { return DB[name] || []; }

async function main() {
  // ============================================================
  section('1. initdb 建集合与索引');
  // ============================================================
  const initdb = load('initdb');
  const r1 = await initdb.main({});
  eq(r1.ok, true, 'initdb 返回 ok');
  ok(mockSdk.__hasCollection('players'), 'players 集合已创建');
  ok(mockSdk.__hasCollection('posts'), 'posts 集合已创建');
  ok(mockSdk.__hasCollection('codes'), 'codes 集合已创建');
  ok(!mockSdk.__hasCollection('users'), '不再存在孤立的 users 集合（集合名已统一为 players）');

  // 幂等
  const r1b = await initdb.main({});
  ok(r1b.ok && r1b.collections.every((s) => /已存在/.test(s)), 'initdb 重复执行幂等，不报错', r1b.collections);
  eq(rows('players').length, 0, 'initdb 不写入任何玩家数据');

  // ============================================================
  section('2. login：验证码发送与校验');
  // ============================================================
  const login = load('login');

  const badPhone = await login.main({ action: 'sendCode', phone: '12345' });
  eq(badPhone.ok, false, '非法手机号拒绝发送验证码');

  const sent = await login.main({ action: 'sendCode', phone: '13800001234' });
  eq(sent.ok, true, '合法手机号发送成功');
  eq(sent.sent, true, 'sent 标记为 true');
  ok(sent.code === undefined, '验证码不回传给客户端（防止绕过校验）', sent.code);
  eq(rows('codes').length, 1, '验证码写入 codes 集合');

  const realCode = rows('codes')[0].code;
  ok(/^\d{6}$/.test(realCode), '验证码是 6 位数字', realCode);

  const wrong = await login.main({ action: 'verify', phone: '13800001234', code: '000000' });
  eq(wrong.ok, false, '错误验证码被拒绝');
  eq(rows('players').length, 0, '验证失败不创建玩家');

  const okLogin = await login.main({ action: 'verify', phone: '13800001234', code: realCode, nickname: '李新阳' });
  eq(okLogin.ok, true, '正确验证码登录成功');
  eq(okLogin.created, true, '首次登录标记 created=true');
  ok(okLogin.user && /^u_/.test(okLogin.user.uid), '云端用户带 uid（前端 slim() 依赖此字段）', okLogin.user && okLogin.user.uid);
  eq(okLogin.user.nickname, '李新阳', '昵称被正确保存');
  eq(okLogin.user.phone, '13800001234', '手机号明文保存在云端');
  eq(okLogin.user.levelId, 1, '新玩家从 1 级（小白）开始');
  eq(rows('players').length, 1, 'players 集合有 1 条记录');
  eq(rows('codes').length, 0, '验证码用后即焚（防重复使用）');

  const replay = await login.main({ action: 'verify', phone: '13800001234', code: realCode });
  eq(replay.ok, false, '同一验证码二次使用被拒绝');

  // 重新发码再登录 → 不应重复建号
  await login.main({ action: 'sendCode', phone: '13800001234' });
  const code2 = rows('codes')[0].code;
  const again = await login.main({ action: 'verify', phone: '13800001234', code: code2 });
  eq(again.created, false, '老用户再次登录不重复建号');
  eq(rows('players').length, 1, 'players 仍只有 1 条记录');
  eq(again.user.uid, okLogin.user.uid, '两次登录拿到同一个 uid');

  const uid1 = okLogin.user.uid;

  // ============================================================
  section('3. profile：存进度且不覆盖手机号');
  // ============================================================
  const profile = load('profile');

  // 模拟前端 slim()：注意 phone 是「脱敏」的
  const slim = {
    uid: uid1, nickname: '李新阳', phone: '138****1234',
    xp: 860, levelId: 3, rounds: 12, wins: 8, doubleWins: 2,
    courses: 6, accuracy: 74, updatedAt: Date.now()
  };
  const saved = await profile.main({ action: 'save', user: slim });
  eq(saved.ok, true, 'profile 保存成功');
  eq(saved.created, false, '已存在玩家走更新而非新建');

  const stored = rows('players')[0];
  eq(stored.phone, '13800001234', '【关键】脱敏手机号没有覆盖云端真实手机号', stored.phone);
  eq(stored.xp, 860, 'xp 已更新');
  eq(stored.levelId, 3, 'levelId 已更新');
  eq(rows('players').length, 1, 'profile 未产生重复记录');

  // 手机号没被破坏 → 仍能用 phone 登录找回
  const byPhone = await login.main({ action: 'get', phone: '13800001234' });
  eq(byPhone.ok, true, '手机号未被污染，仍可按 phone 找回账号');
  eq(byPhone.user.uid, uid1, '按 phone 找回的是同一个 uid');

  const noUid = await profile.main({ action: 'save', user: { nickname: 'x' } });
  eq(noUid.ok, false, '缺少 uid 时拒绝保存');

  const getByUid = await profile.main({ action: 'get', uid: uid1 });
  eq(getByUid.ok, true, 'profile 可按 uid 读取');
  eq(getByUid.user.xp, 860, '读到的 xp 正确');

  // ============================================================
  section('4. leaderboard：名次、排序、榜外名次');
  // ============================================================
  const lb = load('leaderboard');

  const solo = await lb.main({ action: 'top', sortBy: 'xp', limit: 50, myUid: uid1 });
  eq(solo.ok, true, '排行榜返回 ok');
  eq(solo.list.length, 1, '只有 1 名玩家');
  eq(solo.list[0].rank, 1, '该玩家排第 1');
  eq(solo.sortBy, 'xp', '排序字段回显');
  ok(solo.me && solo.me.uid === uid1, 'me 返回当前玩家');

  // 造第二个高分玩家
  const uid2 = 'u_second_player';
  await profile.main({
    action: 'save',
    user: { uid: uid2, nickname: '掼蛋王阿明', xp: 5200, levelId: 6, rounds: 300, wins: 180, doubleWins: 60, courses: 8, accuracy: 88 }
  });

  const ranked = await lb.main({ action: 'top', sortBy: 'xp', limit: 50, myUid: uid1 });
  eq(ranked.list.length, 2, '两名玩家都在榜上');
  eq(ranked.list[0].nickname, '掼蛋王阿明', '高分玩家排第 1');
  eq(ranked.list[1].nickname, '李新阳', '低分玩家排第 2');
  eq(ranked.me.rank, 2, 'me 的名次为 2');

  const byRounds = await lb.main({ action: 'top', sortBy: 'rounds', limit: 50, myUid: uid1 });
  eq(byRounds.sortBy, 'rounds', '可按局数排序');
  eq(byRounds.list[0].nickname, '掼蛋王阿明', '按局数排序结果正确');

  const illegal = await lb.main({ action: 'top', sortBy: 'phone', limit: 50 });
  eq(illegal.sortBy, 'xp', '非法排序字段回落到 xp（避免被当查询键注入）');

  const capped = await lb.main({ action: 'top', sortBy: 'xp', limit: 1, myUid: uid1 });
  eq(capped.list.length, 1, 'limit 生效');
  eq(capped.me.rank, 2, '【关键】榜外名次仍能算出真实名次');
  eq(capped.me.outsideTop, true, '榜外时标记 outsideTop');

  // ============================================================
  section('5. forum：发帖 / 列表 / 点赞 / 留言 / 回复');
  // ============================================================
  const forum = load('forum');

  const add = await forum.main({
    action: 'add', author: '李新阳', title: '队友只剩 1 张，我该拆炸弹压吗？',
    content: '上一局我手上有 4 张炸，队友只剩一张单牌。', tag: '实战复盘', authorUid: uid1
  });
  eq(add.ok, true, '发帖成功');
  ok(add.post && add.post.id, '帖子返回客户端 id', add.post && add.post.id);
  const pid = add.post.id;

  const list1 = await forum.main({ action: 'list' });
  eq(list1.ok, true, '列表返回 ok');
  eq(list1.posts.length, 1, '列表有 1 篇帖子');
  eq(list1.posts[0].id, pid, '列表里的帖子用 id 字段（前端约定，不是 _id）');
  eq(list1.posts[0].likes.length, 0, '新帖 0 赞');

  const empty = await forum.main({ action: 'add', author: 'x', title: '', content: '' });
  eq(empty.ok, false, '标题和内容都为空时拒绝发帖');

  // 点赞 / 取消
  const like1 = await forum.main({ action: 'like', id: pid, uid: uid1 });
  eq(like1.ok, true, '点赞成功');
  eq(like1.liked, true, 'liked=true');
  eq(like1.count, 1, '点赞数 1');
  const like2 = await forum.main({ action: 'like', id: pid, uid: uid1 });
  eq(like2.liked, false, '再次点击取消点赞');
  eq(like2.count, 0, '点赞数回到 0');
  const like3 = await forum.main({ action: 'like', id: pid, uid: 'u_other' });
  eq(like3.count, 1, '另一用户点赞');

  // 留言
  const com = await forum.main({ action: 'comment', id: pid, author: '掼蛋王阿明', content: '不该拆，让他走。' });
  eq(com.ok, true, '留言成功');
  ok(com.comment && com.comment.id, '留言返回 id', com.comment && com.comment.id);
  const cid = com.comment.id;

  const badReply = await forum.main({ action: 'reply', id: pid, commentId: 'c_not_exist', author: 'x', content: 'y' });
  eq(badReply.ok, false, '对不存在的留言回复被拒绝');

  const rep = await forum.main({ action: 'reply', id: pid, commentId: cid, author: '李新阳', content: '有道理，我记下了。' });
  eq(rep.ok, true, '回复成功');

  const after = await forum.main({ action: 'get', id: pid });
  eq(after.post.comments.length, 1, '帖子有 1 条留言');
  eq(after.post.comments[0].replies.length, 1, '留言下挂了 1 条回复');
  eq(after.post.comments[0].replies[0].content, '有道理，我记下了。', '回复内容正确');
  eq(after.post.likes.length, 1, '点赞人被持久化');

  // ============================================================
  section('6. forum：saveAll 幂等上行（本地帖子上云）');
  // ============================================================
  const localPosts = [
    { id: 'p_local_1', author: '淮安小子', title: '本地帖一', content: '内容一', tag: '闲聊', time: 1000, likes: [], comments: [] },
    { id: 'p_local_2', author: '记牌小助手', title: '本地帖二', content: '内容二', tag: '技巧分享', time: 2000, likes: ['bot_0'], comments: [] }
  ];
  const sa1 = await forum.main({ action: 'saveAll', posts: localPosts });
  eq(sa1.ok, true, 'saveAll 成功');
  eq(sa1.added, 2, '首次上行写入 2 篇');
  eq(rows('posts').length, 3, '云端共 3 篇帖子');

  const sa2 = await forum.main({ action: 'saveAll', posts: localPosts });
  eq(sa2.added, 0, '【关键】重复 saveAll 不重复写入');
  eq(sa2.skipped, 2, '已存在的被跳过');
  eq(rows('posts').length, 3, '帖子总数不变，没有覆盖或翻倍');

  // saveAll 不能删掉云端已有的帖子（多人场景下早期版本会互相覆盖）
  const sa3 = await forum.main({ action: 'saveAll', posts: [{ id: 'p_new_3', author: 'a', title: 't', content: 'c' }] });
  eq(sa3.added, 1, '新增一篇');
  const listAfter = await forum.main({ action: 'list' });
  eq(listAfter.posts.length, 4, '【关键】saveAll 只增不删，他人帖子未被抹掉');
  ok(listAfter.posts.some((p) => p.id === pid), '原有的帖子仍在');

  // ============================================================
  section('7. forum：越权删除与不存在文档');
  // ============================================================
  const delOther = await forum.main({ action: 'delete', id: pid, authorUid: 'u_attacker' });
  eq(delOther.ok, false, '非作者删除被拒绝');
  eq(rows('posts').length, 4, '越权删除未生效');

  const delMine = await forum.main({ action: 'delete', id: pid, authorUid: uid1 });
  eq(delMine.ok, true, '作者本人删除成功');
  eq(rows('posts').length, 3, '删除后帖子数减少');

  const ghost = await forum.main({ action: 'get', id: 'p_does_not_exist' });
  eq(ghost.ok, false, '【关键】查不存在的帖子不抛异常，返回业务错误');
  eq(ghost.msg, '帖子不存在', '错误信息正确');

  const ghostLike = await forum.main({ action: 'like', id: 'p_does_not_exist', uid: uid1 });
  eq(ghostLike.ok, false, '给不存在的帖子点赞被安全拒绝');

  const unknown = await forum.main({ action: 'wrongAction' });
  eq(unknown.ok, false, '未知 action 返回业务错误');

  // ============================================================
  section('8. 集合名一致性（登录用户必须能进排行榜）');
  // ============================================================
  const collections = Object.keys(mockSdk.__store).sort();
  eq(collections.join(','), 'codes,players,posts', '只使用 players / posts / codes 三个集合');

  const finalLb = await lb.main({ action: 'top', sortBy: 'xp', limit: 50, myUid: uid1 });
  ok(finalLb.list.some((p) => p.uid === uid1),
    '【关键】经 login 注册的玩家出现在排行榜里（历史 bug：login 写 users、排行榜读 players）',
    finalLb.list.map((p) => p.nickname));

  // ============================================================
  console.log('\n' + '='.repeat(42));
  console.log('  通过 ' + pass + ' / ' + (pass + fail));
  if (fail) {
    console.log('  失败 ' + fail + ' 项：');
    failures.forEach((f) => console.log('    ✗ ' + f));
  } else {
    console.log('  云函数端到端验证全部通过 ✅');
  }
  console.log('='.repeat(42));
  process.exit(fail ? 1 : 0);
}

main().catch((e) => {
  console.error('\n测试台自身异常：', e);
  process.exit(1);
});
