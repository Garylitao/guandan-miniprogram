/**
 * 云函数 initdb：初始化云数据库集合与索引（部署后手动调用一次）
 *
 * 幂等：集合或索引已存在时视为成功，不会报错中断。
 * 若云开发控制台已手工建好，也可跳过本函数，直接看 scripts/deploy_cloud.sh。
 */
const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();

/** [集合名, [[字段, 排序], ...]] — 复合索引按数组顺序 */
const SCHEMA = [
  ['players', [['uid', 'asc'], ['xp', 'desc'], ['phone', 'asc']]],
  ['posts', [['time', 'desc'], ['id', 'asc']]],
  ['codes', [['phone', 'asc'], ['expire', 'asc']]]
];

async function ensureCollection(name) {
  try {
    await db.createCollection(name);
    return name + '：已创建';
  } catch (e) {
    const msg = (e && (e.errMsg || e.message)) || '';
    // -501001 / 已存在 都算成功
    if (/exist|已存在|-501001/i.test(msg)) return name + '：已存在';
    return name + '：创建失败 — ' + msg;
  }
}

async function ensureIndex(collection, fields) {
  const col = db.collection(collection);
  // wx-server-sdk 未在所有版本暴露索引管理，缺失时降级为提示
  if (typeof col.createIndex !== 'function') {
    return { skipped: true, msg: collection + ' 索引需在云开发控制台手工创建：' + fields.map((f) => f[0]).join(', ') };
  }
  const name = fields.map((f) => f[0] + '_' + f[1]).join('_');
  try {
    await col.createIndex({ name, unique: false, keys: fields.map((f) => ({ name: f[0], direction: f[1].toUpperCase() })) });
    return { ok: true, msg: collection + ' 索引 ' + name + '：已创建' };
  } catch (e) {
    const msg = (e && (e.errMsg || e.message)) || '';
    if (/exist|已存在/i.test(msg)) return { ok: true, msg: collection + ' 索引 ' + name + '：已存在' };
    return { ok: false, msg: collection + ' 索引 ' + name + ' 创建失败 — ' + msg };
  }
}

exports.main = async () => {
  const result = [];
  for (const [name] of SCHEMA) result.push(await ensureCollection(name));

  const indexes = [];
  for (const [name, fields] of SCHEMA) {
    indexes.push(await ensureIndex(name, fields));
  }

  return { ok: true, collections: result, indexes };
};
