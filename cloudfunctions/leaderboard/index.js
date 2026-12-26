/**
 * 云函数 leaderboard：全站排行榜
 *
 * 集合：players
 * event: { action:'top', sortBy:'xp'|'rounds'|'wins'|'accuracy', limit, myUid }
 */
const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();

const PLAYERS = 'players';
const FIELDS = ['xp', 'rounds', 'wins', 'accuracy', 'doubleWins', 'levelId'];

exports.main = async (event) => {
  const sortBy = FIELDS.indexOf(event.sortBy) >= 0 ? event.sortBy : 'xp';
  const limit = Math.min(100, Math.max(1, Number(event.limit) || 50));

  // 二级排序键：同分时按等级、再按更新时间，保证名次稳定（不会每次刷新跳动）
  const r = await db.collection(PLAYERS)
    .where({ uid: db.command.exists(true) })   // 只取真实玩家记录，剔掉残缺文档
    .orderBy(sortBy, 'desc')
    .orderBy('levelId', 'desc')
    .orderBy('updatedAt', 'asc')
    .limit(limit)
    .get();

  const list = r.data.map((p, i) => ({
    rank: i + 1,
    uid: p.uid,
    nickname: p.nickname,
    avatarText: p.avatarText,
    phone: p.phone,
    xp: p.xp || 0,
    levelId: p.levelId || 1,
    rounds: p.rounds || 0,
    wins: p.wins || 0,
    doubleWins: p.doubleWins || 0,
    accuracy: p.accuracy || 0,
    courses: p.courses || 0,
    updatedAt: p.updatedAt || 0
  }));

  let me = null;
  const myUid = String(event.myUid || '');
  if (myUid) {
    me = list.filter((p) => p.uid === myUid)[0] || null;
    if (!me) {
      // 我的名次在 limit 之外 → 单独算一次真实的超过人数
      const mine = await db.collection(PLAYERS).where({ uid: myUid }).get();
      if (mine.data.length) {
        const myVal = mine.data[0][sortBy] || 0;
        const ahead = await db.collection(PLAYERS)
          .where({ [sortBy]: db.command.gt(myVal) })
          .count();
        me = Object.assign({}, mine.data[0], { rank: ahead.total + 1, outsideTop: true });
      }
    }
  }

  return { ok: true, list, sortBy, total: list.length, me };
};
