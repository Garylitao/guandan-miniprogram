/**
 * web-demo/entry.js — 浏览器版的模块入口
 *
 * 只做一件事：把小程序那套纯逻辑模块汇总导出，供 build.js 打包。
 * 页面逻辑里不要直接 require 具体文件，统一从这里取，方便日后增删模块。
 */
'use strict';

module.exports = {
  cards: require('../miniprogram/core/cards.js'),
  rules: require('../miniprogram/core/rules.js'),
  ai: require('../miniprogram/core/ai.js'),
  engine: require('../miniprogram/core/engine.js'),
  levels: require('../miniprogram/core/levels.js'),
  courses: require('../miniprogram/core/courses.js'),
  store: require('../miniprogram/utils/store.js'),
  cloud: require('../miniprogram/utils/cloud.js')
};
