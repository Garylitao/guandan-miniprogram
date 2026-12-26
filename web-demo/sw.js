/* 掼蛋实战学堂 · Service Worker
 *
 * 目的：把应用外壳缓存下来，让"添加到主屏幕"之后的图标能秒开、断网也能开。
 *       这是 PWA 像 App 的关键一步 —— 没有 SW 的网页只是书签，有 SW 才是应用。
 *
 * 策略：
 *   · 导航请求（打开页面）→ 网络优先，失败回落缓存里的 index.html
 *   · 同源静态资源     → stale-while-revalidate：先给缓存（秒开），后台再更新
 *   · 跨域请求（飞书 JSSDK 等）→ 完全不拦，交给浏览器
 *
 * 版本：改完核心代码要改 VERSION，否则用户拿到的是旧缓存。
 *       activate 里会把旧的 guandan-* 缓存全删掉。
 */
const VERSION = 'gd-265';
const CACHE = 'guandan-' + VERSION;

const ASSETS = [
  './',
  './index.html',
  './style.css',
  './app.js',
  './bundle.js',
  './manifest.json',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-192-maskable.png',
  './icons/icon-512-maskable.png',
  './icons/apple-touch-icon.png'
];

self.addEventListener('install', function (e) {
  e.waitUntil((async function () {
    const c = await caches.open(CACHE);
    // 逐个 add：某个文件 404 不该让整个安装失败（尤其是 './' 这种看服务器怎么配）
    await Promise.all(ASSETS.map(function (u) {
      return c.add(new Request(u, { cache: 'reload' })).catch(function () {});
    }));
    self.skipWaiting();
  })());
});

self.addEventListener('activate', function (e) {
  e.waitUntil((async function () {
    const keys = await caches.keys();
    await Promise.all(keys
      .filter(function (k) { return k.indexOf('guandan-') === 0 && k !== CACHE; })
      .map(function (k) { return caches.delete(k); }));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', function (e) {
  const req = e.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;   // 第三方（飞书 JSSDK）不插手

  // 打开页面：网络优先（保证拿到最新版本），断网时用缓存的 index.html 兜底
  if (req.mode === 'navigate') {
    e.respondWith((async function () {
      try {
        const net = await fetch(req);
        const copy = net.clone();
        caches.open(CACHE).then(function (c) { c.put('./index.html', copy); }).catch(function () {});
        return net;
      } catch (err) {
        const c = await caches.open(CACHE);
        const hit = await c.match('./index.html') || await c.match('./');
        return hit || new Response('离线且没有缓存，请联网后重试', {
          status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' }
        });
      }
    })());
    return;
  }

  // 静态资源：先给缓存，同时后台拉新的写回缓存
  e.respondWith((async function () {
    const c = await caches.open(CACHE);
    const hit = await c.match(req);
    const netPromise = fetch(req).then(function (res) {
      if (res && res.ok && res.type === 'basic') c.put(req, res.clone()).catch(function () {});
      return res;
    }).catch(function () { return null; });
    if (hit) { netPromise; return hit; }             // 缓存命中：不 await 网络，秒开
    const net = await netPromise;
    return net || new Response('', { status: 504, statusText: 'offline' });
  })());
});
