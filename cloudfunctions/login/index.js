/**
 * 云函数 login：手机号验证码注册 / 登录 / 微信一键手机号
 *
 * 集合：players（玩家主表）、codes（验证码临时表）
 * 集合需先用 initdb 云函数或在云开发控制台建好。
 *
 * 注意：所有玩家数据统一落在 players 集合，与 profile / leaderboard 保持一致，
 *       否则登录产生的用户不会出现在排行榜里。
 */
const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();

const PLAYERS = 'players';
const CODES = 'codes';
const CODE_TTL = 5 * 60 * 1000;

function newUid() {
  return 'u_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

/** 与前端 utils/store.js 的 newUser() 保持同一套字段，避免两端字段漂移 */
function newPlayer(phone, nickname) {
  const nick = nickname || ('掼蛋新手' + phone.slice(-4));
  return {
    uid: newUid(),
    phone,
    nickname: nick,
    avatarText: nick.slice(0, 1),
    xp: 0,
    levelId: 1,
    bestLevel: 1,
    rounds: 0,
    wins: 0,
    doubleWins: 0,
    accuracySum: 0,
    accuracy: 0,
    courses: 0,
    coursesDone: [],
    streak: 0,
    lastPlayDate: '',
    createdAt: Date.now(),
    updatedAt: Date.now(),
    lastLogin: Date.now()
  };
}

/** 按 phone 取玩家；不存在则创建。返回 { user, created } */
async function upsertByPhone(phone, nickname) {
  const col = db.collection(PLAYERS);
  const found = await col.where({ phone }).get();
  if (found.data.length) {
    const user = found.data[0];
    await col.doc(user._id).update({ data: { lastLogin: Date.now() } });
    user.lastLogin = Date.now();
    return { user, created: false };
  }
  const doc = newPlayer(phone, nickname);
  const added = await col.add({ data: doc });
  doc._id = added._id;
  return { user: doc, created: true };
}

exports.main = async (event) => {
  const { action } = event || {};

  // 1) 发送验证码
  if (action === 'sendCode') {
    const phone = String(event.phone || '');
    if (!/^1\d{10}$/.test(phone)) return { ok: false, sent: false, msg: '手机号格式不正确' };

    const code = String(Math.floor(100000 + Math.random() * 900000));
    const col = db.collection(CODES);
    const old = await col.where({ phone }).get();
    const doc = { phone, code, expire: Date.now() + CODE_TTL, createdAt: Date.now() };
    if (old.data.length) await col.doc(old.data[0]._id).update({ data: doc });
    else await col.add({ data: doc });

    // 短信通道：接入云开发「短信」或第三方短信服务后在此发送。
    // 未接入时把 code 只写日志，绝不回传给客户端（回传等于验证码形同虚设）。
    console.log('[login] 验证码已生成', phone, code);
    return { ok: true, sent: true };
  }

  // 2) 校验验证码并登录
  if (action === 'verify') {
    const phone = String(event.phone || '');
    const code = String(event.code || '');
    if (!/^1\d{10}$/.test(phone)) return { ok: false, msg: '手机号格式不正确' };

    const col = db.collection(CODES);
    const r = await col.where({ phone }).get();
    if (!r.data.length) return { ok: false, msg: '请先获取验证码' };
    const rec = r.data[0];
    if (String(rec.code) !== code) return { ok: false, msg: '验证码不正确' };
    if (rec.expire < Date.now()) return { ok: false, msg: '验证码已过期' };

    // 用过即焚，防止同一验证码重复使用
    await col.doc(rec._id).remove();

    const { user, created } = await upsertByPhone(phone, event.nickname);
    return { ok: true, phone, created, user };
  }

  // 3) 微信一键获取手机号（需企业主体 + 云开发）
  if (action === 'phone') {
    try {
      const res = await cloud.openapi.phonenumber.getPhoneNumber({ code: event.code });
      const phone = res.phoneInfo && res.phoneInfo.purePhoneNumber;
      if (!phone) return { ok: false, msg: '未取到手机号' };
      const { user, created } = await upsertByPhone(phone, event.nickname);
      return { ok: true, phone, created, user };
    } catch (e) {
      return { ok: false, msg: '获取手机号失败：' + (e.errMsg || e.message || '') };
    }
  }

  // 4) 拉取玩家档案（多设备同步用）
  if (action === 'get') {
    const byUid = String(event.uid || '');
    const byPhone = String(event.phone || '');
    const col = db.collection(PLAYERS);
    const q = byUid ? { uid: byUid } : (byPhone ? { phone: byPhone } : null);
    if (!q) return { ok: false, msg: '缺少 uid 或 phone' };
    const r = await col.where(q).get();
    if (!r.data.length) return { ok: false, msg: '玩家不存在' };
    return { ok: true, user: r.data[0] };
  }

  return { ok: false, msg: '未知操作：' + action };
};
