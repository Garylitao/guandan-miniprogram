/**
 * 死锁探针：把"到这里卡住了"那种局面找出来
 *
 * 用户实测：第 24 墩、手牌区整块空了、却还显示"你首出"、按钮全在但点什么都没用。
 * 说明引擎把回合交给了一个**已经出完牌（或已被记为走完）的座位** → 谁都无法行动 → 卡死。
 *
 * 这里用引擎自选打整局，每走一步检查三条不变量：
 *   I1 未结束的牌局里，turn 必须是一个"还没走完且有牌"的活跃座位
 *   I2 turn 所在座位不能已在 finished 里
 *   I3 turn 所在座位手上必须有牌
 * 违反就打印完整现场（手牌张数、finished、本墩、出牌记录尾部）。
 *
 * 跑：node tests/stuck_probe.js [局数]
 */
const E = require('../miniprogram/core/engine.js');
const AI = require('../miniprogram/core/ai.js');

// 推演求解器用 Math.random 抽样 → 钉死种子，保证可复现
let seed = 20261016;
Math.random = function () {
  seed = (seed * 1103515245 + 12345) & 0x7fffffff;
  return seed / 0x7fffffff;
};

const ROUNDS = parseInt(process.argv[2] || '300', 10);

function dump(g, why) {
  console.log('\n' + '!'.repeat(74));
  console.log('❌ 抓到死锁：' + why);
  console.log('  本墩 trickNo =', g.trickNo, ' turn =', g.turn, ' over =', g.over);
  console.log('  finished =', JSON.stringify(g.finished), ' activeSeats =', JSON.stringify(g.activeSeats()));
  console.log('  各家手牌张数 =', JSON.stringify(g.hands.map(h => h.length)));
  console.log('  本墩最大 =', g.table.bestMove
    ? ('座位' + g.table.bestSeat + ' 的 ' + JSON.stringify(g.table.bestMove.info && g.table.bestMove.info.type))
    : '无（首出）');
  console.log('  已过牌 =', JSON.stringify(g.table.passed));
  const tail = g.roundLog.slice(-8).map(x =>
    '座' + x.seat + (x.pass ? ' 过牌' : (' 出 ' + (x.cards || []).length + ' 张 ' + (x.info && x.info.type))) +
    '（墩' + x.trickNo + '）');
  console.log('  出牌记录尾部：\n    ' + tail.join('\n    '));
  console.log('!'.repeat(74) + '\n');
}

let bad = 0, totalSteps = 0, maxSteps = 0, roundsDone = 0, stuckRounds = 0;

for (let round = 1; round <= ROUNDS; round++) {
  const g = new E.Game({ level: 2, teamLevels: [2, 2], tribute: false });
  let steps = 0, guard = 0;

  while (!g.over && guard++ < 500) {
    const s = g.turn;

    // ---- 三条不变量 ----
    let why = null;
    if (g.finished.indexOf(s) >= 0) why = '回合交给了已完成的一家（座位 ' + s + '）';
    else if (!g.hands[s] || g.hands[s].length === 0) why = '回合交给了手上没牌的一家（座位 ' + s + '）';
    else if (g.activeSeats().indexOf(s) < 0) why = '回合所在座位不是活跃座位（座位 ' + s + '）';
    if (why) {
      dump(g, why);
      bad++;
      stuckRounds++;
      break;
    }

    // ---- 行动：用引擎自己选的方案 ----
    let acted = false;
    try {
      const res = AI.suggest(g.snapshot(s), 1);
      const opt = res && res.options && res.options[0];
      if (opt && opt.isPass) {
        const r = g.pass(s);
        acted = !!r.ok;
        if (!r.ok && !g.over) {
          // 首出时必须出牌 → 退而求其次找一手能出的
          const res2 = AI.suggest(g.snapshot(s), 3);
          const first = res2 && res2.options && res2.options.filter(o => !o.isPass)[0];
          if (first) { const r2 = g.play(s, first.option.cards); acted = !!r2.ok; }
        }
      } else if (opt && opt.option) {
        const r = g.play(s, opt.option.cards);
        acted = !!r.ok;
      }
    } catch (e) {
      dump(g, 'AI 决策抛异常: ' + e.message);
      bad++; stuckRounds++;
      break;
    }

    steps++;
    if (!acted) {
      // 动不了 → 卡死现场
      dump(g, '轮到的这一家既出不了牌也过不了牌（引擎给不出任何合法动作）');
      bad++; stuckRounds++;
      break;
    }
  }

  if (steps > maxSteps) maxSteps = steps;
  totalSteps += steps;
  if (guard >= 500) { console.log('⚠️ 第 ' + round + ' 局步数超过 500，疑似空转'); bad++; stuckRounds++; }
  if (g.over) roundsDone++;
}

console.log('\n' + '='.repeat(74));
console.log('跑 ' + ROUNDS + ' 局：正常打完 ' + roundsDone + ' 局，卡死 ' + stuckRounds + ' 局');
console.log('总步数 ' + totalSteps + '，单局最多 ' + maxSteps + ' 步，平均 ' + (totalSteps / ROUNDS).toFixed(1) + ' 步');
console.log(bad ? '❌ 有 ' + bad + ' 处问题' : '✅ 全部局都能正常结束，没有死锁');
process.exit(bad ? 1 : 0);
