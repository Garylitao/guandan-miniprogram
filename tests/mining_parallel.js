/**
 * 百万局并行挖掘驱动。
 *
 * 为什么要并行：单进程 1 万局约 15 分钟，100 万局要 25 小时。
 * 本机 8 个性能核，切成 8 片同时跑，约 3 小时。
 *
 * 用法：
 *   node tests/mining_parallel.js --total 1000000 --workers 8 --out /tmp/mine/m1
 *
 * 特性：
 *   - 断点续跑：每片结果落盘成 <out>/shard_<start>.json，重跑会自动跳过已完成的片；
 *   - 单片失败自动重试一次；
 *   - 全部完成后合并、打印表格，并写 <out>/merged.json。
 */

var fs = require('fs');
var path = require('path');
var cp = require('child_process');

function arg(name, def) {
  var i = process.argv.indexOf('--' + name);
  return i > 0 && process.argv[i + 1] ? process.argv[i + 1] : def;
}

var TOTAL = Number(arg('total', 1000000));
var WORKERS = Number(arg('workers', 8));
var CHUNKSIZE = Number(arg('chunk', 10000));
var OUT = arg('out', '/tmp/mine/run_' + Date.now());

fs.mkdirSync(OUT, { recursive: true });

// 分片必须切得小（1 万局一片）：
// 单片只在整片跑完时才落盘，片太大的话进度条会长时间停在 0，
// 而且中途被打断等于白跑。切成 100 片后每分钟都有新片落盘，也能断点续跑。
var jobs = [];
for (var s0 = 0; s0 < TOTAL; s0 += CHUNKSIZE) {
  var cnt = Math.min(CHUNKSIZE, TOTAL - s0);
  jobs.push({ start: s0, count: cnt, file: path.join(OUT, 'shard_' + s0 + '.json') });
}

console.log('=== 百万局并行挖掘 ===');
console.log('  总局数 ' + TOTAL + '　并发 ' + WORKERS + '　每片 ' + CHUNKSIZE +
  ' 局　共 ' + jobs.length + ' 片');
console.log('  输出目录 ' + OUT);

var t0 = Date.now();
var running = 0;
var nextJob = 0;
var failed = [];

function doneCount() {
  var n = 0;
  jobs.forEach(function (j) { if (fs.existsSync(j.file)) n += j.count; });
  return n;
}

function report() {
  var d = doneCount();
  var el = (Date.now() - t0) / 1000;
  var rate = d > 0 ? d / el : 0;
  var eta = rate > 0 ? (TOTAL - d) / rate : 0;
  console.log('  [进度] 完成 ' + d + '/' + TOTAL +
    '　已用 ' + (el / 60).toFixed(1) + ' 分钟' +
    '　速度 ' + Math.round(rate * 60) + ' 局/分钟' +
    '　预计还要 ' + (eta / 60).toFixed(0) + ' 分钟');
}

function runJob(j, attempt) {
  running++;
  var child = cp.spawn(process.execPath, [path.join(__dirname, 'decision_mining.js'), String(j.count)], {
    env: Object.assign({}, process.env, { MINE_START: String(j.start), MINE_OUT: j.file }),
    stdio: ['ignore', 'pipe', 'pipe']
  });
  var errbuf = '';
  child.stdout.on('data', function () {});
  child.stderr.on('data', function (d) { errbuf += d.toString(); });
  child.on('exit', function (code) {
    running--;
    if (code !== 0 || !fs.existsSync(j.file)) {
      if (attempt < 1) {
        console.log('  [重试] 片 ' + j.start + ' 失败，重跑一次');
        runJob(j, attempt + 1);
        return;
      }
      failed.push({ start: j.start, code: code, err: errbuf.slice(0, 300) });
      console.log('  [失败] 片 ' + j.start + '　' + errbuf.slice(0, 200));
    }
    pump();
  });
}

function pump() {
  while (running < WORKERS && nextJob < jobs.length) {
    var j = jobs[nextJob++];
    if (fs.existsSync(j.file)) { continue; }         // 断点续跑：跳过已完成的片
    runJob(j, 0);
  }
  if (running === 0 && nextJob >= jobs.length) finish();
}

var ticker = setInterval(report, 300000);   // 每 5 分钟报一次，别把心跳刷成刷屏

function finish() {
  clearInterval(ticker);
  report();

  var buckets = {};
  var total = { n: 0, first: 0 };
  jobs.forEach(function (j) {
    if (!fs.existsSync(j.file)) return;
    var d = JSON.parse(fs.readFileSync(j.file, 'utf8'));
    total.n += d.total.n;
    total.first += d.total.first;
    Object.keys(d.buckets).forEach(function (k) {
      if (!buckets[k]) buckets[k] = { n: 0, first: 0 };
      buckets[k].n += d.buckets[k].n;
      buckets[k].first += d.buckets[k].first;
    });
  });

  var base = total.n ? total.first / total.n : 0;
  var merged = { total: total, buckets: buckets, base: base, games: doneCount(), failed: failed };
  fs.writeFileSync(path.join(OUT, 'merged.json'), JSON.stringify(merged));

  console.log('');
  console.log('=== 结果 ===');
  console.log('  实际完成 ' + merged.games + ' 局，决策点 ' + total.n +
    '，用时 ' + ((Date.now() - t0) / 60000).toFixed(1) + ' 分钟');
  console.log('  基线头游率 ' + (base * 100).toFixed(1) + '%');
  if (failed.length) console.log('  失败片 ' + failed.length + ' 个');
  console.log('');
  console.log('  处境                                 样本     头游率   与基线差');
  console.log('  ' + '-'.repeat(68));

  var MINN = Number(arg('minn', 2000));
  Object.keys(buckets)
    .filter(function (k) { return buckets[k].n >= MINN; })
    .map(function (k) {
      var b = buckets[k];
      return { k: k, n: b.n, rate: b.first / b.n, delta: b.first / b.n - base };
    })
    .sort(function (a, b) { return b.delta - a.delta; })
    .forEach(function (r) {
      var mark = r.delta > 0.03 ? ' ↑' : (r.delta < -0.03 ? ' ↓' : '  ');
      var label = r.k;
      while (label.length < 34) label += ' ';
      console.log('  ' + label + String(r.n).padStart(7) +
        (r.rate * 100).toFixed(1).padStart(8) + '%' +
        ((r.delta >= 0 ? '+' : '') + (r.delta * 100).toFixed(1)).padStart(9) + '%' + mark);
    });

  console.log('');
  console.log('  合并结果已写 ' + path.join(OUT, 'merged.json'));
}

pump();
