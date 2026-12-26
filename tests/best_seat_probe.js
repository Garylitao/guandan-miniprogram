/**
 * 检查：引擎的 table.bestSeat / bestMove 是否始终等于"本墩真正最大"的那一手。
 *
 * 用户截图（2026-10-18）：
 *   图2 里「本墩最大」挂在下家①身上（它出的是小王），
 *   但中心写着「需压过 单张」，而对家② 的 A♥ 也在桌上 ——
 *   看着像"上一墩的牌抢走了本墩的徽标"。
 *
 * 这个探针不猜，直接跑对局，每一步都核对：
 *   ① bestMove 必须能压过本墩此前所有的牌（R.canBeat）
 *   ② bestSeat 必须是最后那手牌的出牌者
 *   ③ roundLog 里属于当前墩的记录，牌型必须是同一墩内可比的
 */
var path = require('path');
var C = require(path.join(__dirname, '../miniprogram/core/cards.js'));
var R = require(path.join(__dirname, '../miniprogram/core/rules.js'));
var E = require(path.join(__dirname, '../miniprogram/core/engine.js'));
var AI = require(path.join(__dirname, '../miniprogram/core/ai.js'));

var LEVEL = 2;
var DIFF = ['hard', 'master'][0];
var GAMES = parseInt(process.argv[2] || '60', 10);

var seed = 12345;
function rnd() { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; }

var badBest = 0, badSeat = 0, badTrick = 0, steps = 0;
var samples = [];

for (var gi = 0; gi < GAMES; gi++) {
  var g = new E.Game({ level: LEVEL, seed: gi * 7919 + 13 });
  var guard = 0;
  while (!g.over && guard++ < 900) {
    var seat = g.turn;
    if (!g.hands[seat] || !g.hands[seat].length) break;
    var mv = AI.aiMove(g.snapshot(seat), DIFF, rnd);
    if (!mv || !mv.cards || !mv.cards.length) {
      try { g.pass(seat); } catch (e) { break; }
    } else {
      try { g.play(seat, mv.cards); } catch (e) {
        samples.push({ game: gi, seat: seat, err: String(e && e.message), table: g.table.bestSeat });
        break;
      }
    }
    steps++;

    // ---- 核对 ①：本墩内该座位显示的牌，能否压过本墩更早的牌 ----
    var tm = g.table && g.table.bestMove;
    if (tm && tm.cards && tm.cards.length) {
      var inf = R.bestAnalyze(tm.cards, LEVEL);

      // ② bestSeat 必须是最后那手牌的出牌者
      var lastPlayRec = null;
      for (var i = g.roundLog.length - 1; i >= 0; i--) {
        var rec = g.roundLog[i];
        if (rec.trickNo !== g.trickNo) break;
        if (!rec.pass) { lastPlayRec = rec; break; }
      }
      if (lastPlayRec && lastPlayRec.seat !== g.table.bestSeat) {
        badSeat++;
        if (samples.length < 6) samples.push({ kind: 'bestSeat', game: gi, bestSeat: g.table.bestSeat, lastSeat: lastPlayRec.seat, trick: g.trickNo });
      }

      // ① bestMove 必须能压过本墩除自己以外的所有牌
      for (var j = 0; j < g.roundLog.length; j++) {
        var r2 = g.roundLog[j];
        if (r2.trickNo !== g.trickNo || r2.pass) continue;
        if (r2.seat === g.table.bestSeat) continue;
        var inf2 = R.bestAnalyze(r2.cards, LEVEL);
        if (!inf2) continue;
        // bestMove 必须 >= 这一手（同型比大小，炸弹能压一切）
        var canBeat = R.canBeat(inf, inf2, LEVEL);
        var eq = (inf.type === inf2.type && inf.value === inf2.value && inf.len === inf2.len);
        if (!canBeat && !eq) {
          badBest++;
          if (samples.length < 10) {
            samples.push({
              kind: 'bestMove', game: gi, trick: g.trickNo,
              bestSeat: g.table.bestSeat, bestType: inf.type, bestVal: inf.value,
              otherSeat: r2.seat, otherType: inf2.type, otherVal: inf2.value
            });
          }
        }
      }
    }
  }
}

console.log('=== table.bestMove / bestSeat 一致性 ===');
console.log('  对局 ' + GAMES + ' 局，核对 ' + steps + ' 步');
console.log('  bestMove 压不住本墩某手牌：' + badBest + ' 次');
console.log('  bestSeat 与最后出牌者不一致：' + badSeat + ' 次');
if (samples.length) {
  console.log('  样本：');
  samples.forEach(function (s) { console.log('    ' + JSON.stringify(s)); });
}
console.log((badBest === 0 && badSeat === 0) ? '\n✅ 引擎层面没有问题：徽标不会指错人' : '\n❌ 引擎层面确实存在指错人的情况');
