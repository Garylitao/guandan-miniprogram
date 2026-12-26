/**
 * 云函数 profile：保存 / 读取玩家学习进度
 *
 * 集合：players（与 login / leaderboard 共用同一张表）
 *
 * 字段白名单是刻意的：前端 slim() 传上来的 phone 是脱敏后的
 *（138****1234），直接 Object.assign 写库会把真实手机号覆盖成脱敏串，
 * 导致后续按 phone 登录查不到人。
 */
const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();

const PLAYERS = 'players';

// 允许前端覆写的字段（phone / uid / createdAt 一律以云端为准）
const WRITABLE = [
  'nickname', 'avatarText', 'xp', 'levelId', 'bestLevel',
  'rounds', 'wins', 'doubleWins', 'accuracy', 'courses',
  'coursesDone', 'streak', 'lastPlayDate', 'lastLogin'
];

function pick(obj) {
  const out = {};
  for (const k of WRITABLE) if (obj[k] !== undefined) out[k] = obj[k];
  return out;
}

exports.main = async (event) => {
  const action = event.action || 'save';
  const col = db.collection(PLAYERS);

  if (action === 'save') {
    const u = event.user || {};
    const uid = String(u.uid || '');
    if (!uid) return { ok: false, msg: '缺少 uid' };

    const data = Object.assign(pick(u), { updatedAt: Date.now() });
    const found = await col.where({ uid }).get();
    if (found.data.length) {
      await col.doc(found.data[0]._id).update({ data });
      return { ok: true, uid, created: false };
    }
    // 云端还没这条记录（例如更换设备后用 uid 直接同步）→ 补建
    await col.add({ data: Object.assign({ uid, phone: '', createdAt: Date.now() }, data) });
    return { ok: true, uid, created: true };
  }

  if (action === 'get') {
    const uid = String(event.uid || '');
    if (!uid) return { ok: false, msg: '缺少 uid' };
    const r = await col.where({ uid }).get();
    if (!r.data.length) return { ok: false, msg: '玩家不存在' };
    return { ok: true, user: r.data[0] };
  }

  return { ok: false, msg: '未知操作：' + action };
};
