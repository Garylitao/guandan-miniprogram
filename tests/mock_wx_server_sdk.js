/**
 * tests/mock_wx_server_sdk.js — 微信云开发 SDK 的内存替身
 *
 * 目的：在没有云环境（测试号无法开通云服务）的情况下，把 cloudfunctions/ 里的
 * 云函数真跑起来，验证「注册 → 登录 → 存进度 → 排行榜 → 论坛」整条链路的逻辑。
 *
 * 行为对齐真实 wx-server-sdk 的关键点（不迁就业务代码）：
 *   · doc(id).get() 查不到文档时「抛异常」，不是返回 {data:null}
 *   · where().get() 查不到时返回 {data:[]}
 *   · orderBy 多次调用时按调用顺序做多级排序
 *   · update 里 _push / _pull 是作用于数组的原子操作
 */
'use strict';

const store = {};          // { collectionName: [ {_id, ...doc} ] }
let autoId = 0;

function clone(v) {
  return v === undefined ? undefined : JSON.parse(JSON.stringify(v));
}

function nextId() {
  autoId += 1;
  return 'doc_' + String(autoId).padStart(6, '0');
}

// ---------------- db.command ----------------
const CMD = Symbol('cmd');

function cmd(kind, value) {
  return { [CMD]: true, kind, value: clone(value) };
}

const command = {
  push: (v) => cmd('push', v),
  pull: (v) => cmd('pull', v),
  gt: (v) => cmd('gt', v),
  gte: (v) => cmd('gte', v),
  lt: (v) => cmd('lt', v),
  lte: (v) => cmd('lte', v),
  eq: (v) => cmd('eq', v),
  neq: (v) => cmd('neq', v),
  exists: (v) => cmd('exists', v),
  and: (...v) => cmd('and', v),
  or: (...v) => cmd('or', v)
};

function isCmd(v) {
  return !!v && typeof v === 'object' && v[CMD] === true;
}

/** 单字段条件匹配 */
function matchField(actual, expect) {
  if (!isCmd(expect)) return JSON.stringify(actual) === JSON.stringify(expect);
  switch (expect.kind) {
    case 'gt': return actual > expect.value;
    case 'gte': return actual >= expect.value;
    case 'lt': return actual < expect.value;
    case 'lte': return actual <= expect.value;
    case 'eq': return actual === expect.value;
    case 'neq': return actual !== expect.value;
    case 'exists': return expect.value ? actual !== undefined : actual === undefined;
    case 'and': return expect.value.every((c) => matchField(actual, c));
    case 'or': return expect.value.some((c) => matchField(actual, c));
    default: throw new Error('mock: 未实现的查询条件 ' + expect.kind);
  }
}

function matchDoc(doc, cond) {
  for (const k of Object.keys(cond)) {
    if (!matchField(doc[k], cond[k])) return false;
  }
  return true;
}

/** 对文档应用 update 数据（含 _push / _pull） */
function applyUpdate(target, data) {
  for (const k of Object.keys(data)) {
    const v = data[k];
    if (isCmd(v)) {
      if (v.kind === 'push') {
        const arr = Array.isArray(target[k]) ? target[k].slice() : [];
        target[k] = arr.concat(Array.isArray(v.value) ? v.value : [v.value]);
      } else if (v.kind === 'pull') {
        const arr = Array.isArray(target[k]) ? target[k].slice() : [];
        target[k] = arr.filter((x) => JSON.stringify(x) !== JSON.stringify(v.value));
      } else {
        throw new Error('mock: update 不支持的命令 ' + v.kind);
      }
    } else {
      target[k] = clone(v);
    }
  }
}

// ---------------- 查询链 ----------------
class Query {
  constructor(name, cond) {
    this.name = name;
    this.cond = cond || {};
    this.orders = [];
    this.limitN = null;
    this.skipN = 0;
  }

  where(cond) {
    return new Query(this.name, Object.assign({}, this.cond, cond));
  }

  orderBy(field, dir) {
    const q = new Query(this.name, this.cond);
    q.orders = this.orders.concat([[field, dir]]);
    q.limitN = this.limitN;
    q.skipN = this.skipN;
    return q;
  }

  limit(n) {
    const q = new Query(this.name, this.cond);
    q.orders = this.orders;
    q.limitN = n;
    q.skipN = this.skipN;
    return q;
  }

  skip(n) {
    const q = new Query(this.name, this.cond);
    q.orders = this.orders;
    q.limitN = this.limitN;
    q.skipN = n;
    return q;
  }

  _rows() {
    const all = (store[this.name] || []).filter((d) => matchDoc(d, this.cond));
    let rows = all.slice();
    for (let i = this.orders.length - 1; i >= 0; i--) {
      const [f, dir] = this.orders[i];
      const sign = String(dir).toLowerCase() === 'desc' ? -1 : 1;
      rows.sort((a, b) => {
        const av = a[f];
        const bv = b[f];
        if (av === bv) return 0;
        if (av === undefined) return 1;
        if (bv === undefined) return -1;
        return av > bv ? sign : -sign;
      });
    }
    // 多级排序：上面的稳定排序逐级应用即可，但首级会被后续覆盖 → 改为一次性比较
    if (this.orders.length > 1) {
      rows = all.slice();
      rows.sort((a, b) => {
        for (const [f, dir] of this.orders) {
          const sign = String(dir).toLowerCase() === 'desc' ? -1 : 1;
          const av = a[f];
          const bv = b[f];
          if (av === bv) continue;
          if (av === undefined) return 1;
          if (bv === undefined) return -1;
          return av > bv ? sign : -sign;
        }
        return 0;
      });
    }
    if (this.skipN) rows = rows.slice(this.skipN);
    if (this.limitN !== null) rows = rows.slice(0, this.limitN);
    return rows;
  }

  async get() {
    return { data: this._rows().map(clone) };
  }

  async count() {
    return { total: this._rows().length };
  }
}

// ---------------- 集合 ----------------
class Collection {
  constructor(name) {
    if (!store[name]) throw Object.assign(new Error('mock: 集合不存在 ' + name), { errCode: -502005, errMsg: 'database collection not exists' });
    this.name = name;
  }

  where(cond) { return new Query(this.name, cond); }
  orderBy(f, d) { return new Query(this.name).orderBy(f, d); }
  limit(n) { return new Query(this.name).limit(n); }
  skip(n) { return new Query(this.name).skip(n); }
  get() { return new Query(this.name).get(); }
  count() { return new Query(this.name).count(); }

  doc(id) {
    const name = this.name;
    const find = () => (store[name] || []).filter((d) => d._id === id)[0];
    return {
      async get() {
        const d = find();
        if (!d) {
          // 与真实 SDK 一致：查不到就抛错
          throw Object.assign(new Error('document.get:fail document does not exist'), {
            errCode: -502004, errMsg: 'document.get:fail document does not exist'
          });
        }
        return { data: clone(d) };
      },
      async update({ data }) {
        const d = find();
        if (!d) {
          throw Object.assign(new Error('document.update:fail document does not exist'), {
            errCode: -502004, errMsg: 'document.update:fail document does not exist'
          });
        }
        applyUpdate(d, data);
        return { stats: { updated: 1 } };
      },
      async set({ data }) {
        const d = find();
        if (d) { applyUpdate(d, data); return { stats: { updated: 1 } }; }
        store[name].push(Object.assign({ _id: id }, clone(data)));
        return { stats: { created: 1 } };
      },
      async remove() {
        const before = (store[name] || []).length;
        store[name] = (store[name] || []).filter((d) => d._id !== id);
        return { stats: { removed: before - store[name].length } };
      }
    };
  }

  async add({ data }) {
    const id = nextId();
    store[this.name].push(Object.assign({ _id: id }, clone(data)));
    return { _id: id };
  }

  async createIndex(spec) {
    this._indexes = this._indexes || [];
    if (this._indexes.some((i) => i.name === spec.name)) {
      throw Object.assign(new Error('index already exists'), { errMsg: 'index already exists' });
    }
    this._indexes.push(spec);
    return { ok: true };
  }
}

// ---------------- db ----------------
const db = {
  command,
  collection(name) { return new Collection(name); },
  async createCollection(name) {
    if (store[name]) {
      throw Object.assign(new Error('collection already exists'), { errCode: -501001, errMsg: 'collection already exists' });
    }
    store[name] = [];
    return { ok: true };
  },
  async collectionNames() { return { collections: Object.keys(store) }; }
};

// ---------------- 对外 ----------------
const cloud = {
  DYNAMIC_CURRENT_ENV: Symbol('DYNAMIC_CURRENT_ENV'),
  init() { return true; },
  database() { return db; },
  openapi: {
    phonenumber: {
      async getPhoneNumber({ code }) {
        if (code === 'bad-code') throw Object.assign(new Error('fail'), { errMsg: 'invalid code' });
        return { phoneInfo: { purePhoneNumber: '13900001111' } };
      }
    }
  }
};

/** 测试工具：直接看/清空内存库 */
cloud.__store = store;
cloud.__reset = () => { for (const k of Object.keys(store)) delete store[k]; autoId = 0; };
/** 制造一条不存在集合的调用，用于断言集合被正确创建 */
cloud.__hasCollection = (n) => Object.prototype.hasOwnProperty.call(store, n);

module.exports = cloud;
