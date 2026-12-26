/** utils/format.js — 时间与文本格式化 */
'use strict';
function timeAgo(ts) {
  var d = Date.now() - ts;
  if (d < 60000) return '刚刚';
  if (d < 3600000) return Math.floor(d / 60000) + ' 分钟前';
  if (d < 86400000) return Math.floor(d / 3600000) + ' 小时前';
  if (d < 86400000 * 30) return Math.floor(d / 86400000) + ' 天前';
  var dt = new Date(ts);
  return (dt.getMonth() + 1) + '月' + dt.getDate() + '日';
}
function pad(n) { return n < 10 ? '0' + n : '' + n; }
function dateText(ts) {
  var d = new Date(ts);
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
}
module.exports = { timeAgo: timeAgo, dateText: dateText };
