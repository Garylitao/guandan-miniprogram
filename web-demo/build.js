/**
 * web-demo/build.js — 零依赖的迷你 CommonJS 打包器
 *
 * 把 miniprogram/ 下那套纯逻辑模块（core/*.js + utils/*.js）打成浏览器可直接
 * 加载的 web-demo/bundle.js。核心引擎一个字都不改，小程序与网页跑的是同一份代码。
 *
 * 用法： node web-demo/build.js
 */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const ENTRY = path.join(__dirname, 'entry.js');
const OUT = path.join(__dirname, 'bundle.js');

const RE_REQUIRE = /require\(\s*['"]([^'"]+)['"]\s*\)/g;

/** 相对路径解析：./x → ./x.js → ./x/index.js */
function resolve(fromFile, request) {
  if (!request.startsWith('.')) {
    throw new Error('打包器只支持相对路径 require，遇到：' + request + '（来自 ' + fromFile + '）');
  }
  const base = path.resolve(path.dirname(fromFile), request);
  const candidates = [base, base + '.js', path.join(base, 'index.js')];
  for (const c of candidates) {
    if (fs.existsSync(c) && fs.statSync(c).isFile()) return c;
  }
  throw new Error('找不到模块：' + request + '（来自 ' + fromFile + '）');
}

/** 模块 id 用相对 ROOT 的 posix 路径，保证跨平台一致且可读 */
function idOf(file) {
  return path.relative(ROOT, file).split(path.sep).join('/');
}

const modules = new Map();   // id → { source, deps: Map<request, id> }

function walk(file) {
  const id = idOf(file);
  if (modules.has(id)) return id;

  const source = fs.readFileSync(file, 'utf8');
  const deps = new Map();

  // 先把本模块登记进去，避免循环依赖时无限递归
  modules.set(id, { source, deps });

  let m;
  RE_REQUIRE.lastIndex = 0;
  while ((m = RE_REQUIRE.exec(source)) !== null) {
    const request = m[1];
    const depFile = resolve(file, request);
    deps.set(request, idOf(depFile));
    walk(depFile);
  }
  return id;
}

walk(ENTRY);

// ---------------- 生成打包结果 ----------------
const parts = [];
parts.push('/*');
parts.push(' * 掼蛋实战学堂 · 浏览器版引擎包（自动生成，请勿手工修改）');
parts.push(' * 由 web-demo/build.js 从 miniprogram/ 下的模块打包而来，与小程序共用同一份逻辑。');
parts.push(' * 重新生成： node web-demo/build.js');
parts.push(' */');
parts.push('(function (global) {');
parts.push("  'use strict';");
parts.push('  var __defs = {};   // id → factory(module, exports, require)');
parts.push('  var __cache = {};  // id → module');
parts.push('');

for (const [id, mod] of modules) {
  parts.push('  __defs[' + JSON.stringify(id) + '] = function (module, exports, require) {');
  // 缩进源码，便于直接在浏览器里调试
  parts.push(mod.source.split('\n').map((l) => (l ? '    ' + l : l)).join('\n'));
  parts.push('  };');
  parts.push('');
}

parts.push('  function __require(id, fromId) {');
parts.push('    if (__cache[id]) return __cache[id].exports;');
parts.push('    var def = __defs[id];');
parts.push("    if (!def) throw new Error('模块未打包：' + id + (fromId ? '（来自 ' + fromId + '）' : ''));");
parts.push('    var module = { exports: {} };');
parts.push('    __cache[id] = module;');
parts.push('    def(module, module.exports, function (request) {');
parts.push('      return __require(__map[id][request], id);');
parts.push('    });');
parts.push('    return module.exports;');
parts.push('  }');
parts.push('');

// 依赖映射表：每个模块内 request 字符串 → 模块 id
const mapEntries = [];
for (const [id, mod] of modules) {
  const pairs = [];
  for (const [request, depId] of mod.deps) {
    pairs.push(JSON.stringify(request) + ': ' + JSON.stringify(depId));
  }
  mapEntries.push('    ' + JSON.stringify(id) + ': {' + pairs.join(', ') + '}');
}
parts.push('  var __map = {');
parts.push(mapEntries.join(',\n'));
parts.push('  };');
parts.push('');
parts.push('  global.GD = __require(' + JSON.stringify(idOf(ENTRY)) + ');');
parts.push("})(typeof window !== 'undefined' ? window : this);");
parts.push('');

fs.writeFileSync(OUT, parts.join('\n'), 'utf8');

const total = Array.from(modules.keys()).reduce((n, id) => {
  return n + modules.get(id).source.split('\n').length;
}, 0);
console.log('已打包 ' + modules.size + ' 个模块（约 ' + total + ' 行源码）→ ' + path.relative(ROOT, OUT));
for (const id of modules.keys()) console.log('  · ' + id);
