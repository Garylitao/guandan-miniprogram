/**
 * utils/cloud.js — 微信云开发桥。有云环境就走云函数，没有就静默降级为本地。
 * 所有调用都不阻塞 UI，失败只记录日志。
 */
'use strict';

var inited = false;
var available = null;   // null 未探测 / true 可用 / false 不可用
var pending = [];

function detect() {
  if (available !== null) return available;
  if (typeof wx === 'undefined' || !wx.cloud) { available = false; return available; }
  if (!CONFIG.cloudEnv) { available = false; return available; }
  try {
    wx.cloud.init({ env: CONFIG.cloudEnv, traceUser: true });
    available = true;
  } catch (e) {
    available = false;
  }
  inited = true;
  return available;
}

var CONFIG = { cloudEnv: '' };   // 部署时填入你的云环境 ID，如 'guandan-1a2b3c'

function setEnv(id) { CONFIG.cloudEnv = id; available = null; }

/**
 * 调用云函数：call('leaderboard', {action:'top'})
 * 返回 Promise；不可用时 resolve({offline:true})
 */
function call(name, data) {
  if (!detect()) {
    return Promise.resolve({ offline: true, name: name, data: data });
  }
  return new Promise(function (resolve) {
    var t = setTimeout(function () { resolve({ timeout: true }); }, 6000);
    wx.cloud.callFunction({
      name: name,
      data: data || {},
      success: function (r) { clearTimeout(t); resolve(r.result || { ok: true }); },
      fail: function (e) { clearTimeout(t); console.warn('[cloud] ' + name + ' 失败，已降级到本地', e); resolve({ offline: true, error: String(e) }); }
    });
  });
}

/** 上线云端排行榜数据（无云时静默跳过） */
function fetchLeaderboard(sortBy) {
  return call('leaderboard', { action: 'top', sortBy: sortBy || 'xp' });
}

module.exports = { call: call, setEnv: setEnv, fetchLeaderboard: fetchLeaderboard, CONFIG: CONFIG };
