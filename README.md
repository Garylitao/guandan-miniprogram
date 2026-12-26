# 掼蛋实战学堂

一个「学打掼蛋」的应用：真人视角的记牌 / 算牌 / 读牌 AI，出牌时给出**方案排名 + 中文理由**，并支持蒙特卡洛推演直接算「这一手让我方升几级」。

## 三端共用一套纯逻辑引擎

- `miniprogram/core/` —— 纯 JS、零 `wx` 依赖，微信小程序 / Node / 浏览器三端复用：
  - `cards.js` / `rules.js`：108 张、级牌权重、逢人配、十种牌型、炸弹等级
  - `mind.js`：记牌（事实）→ 读牌（过牌约束反推）→ 算牌（超几何 + 生成函数 DP）→ 残局拆牌
  - `ai.js`：候选生成 → 评分 → 中文理由（推断链）→ 方案排名；战术权重
  - `solver.js`：蒙特卡洛推演，按**队伍升级期望**（双上 3 级 / 头游+三游 2 级 / 头游+末游 1 级）选牌
  - `engine.js`：一局/一盘状态机（含接风、过 A、进贡、`fromPosition` 注入）
- `web-demo/` —— 浏览器版（横屏牌桌，飞书/微信内自动横屏），`build.js` 把 core 打包成 `bundle.js`
- `miniprogram/` —— 微信小程序壳（测试号 `wx62689e075f0ec8a4`，仅开发调试用）
- `cloudfunctions/` —— 云函数（登录/进度/排行榜/论坛，无云环境自动降级本地存储）

## 怎么跑

```bash
# 引擎测试（离线，无需任何环境）
node tests/run.js          # 规则/引擎/建议 79 条
node tests/mind_test.js    # 记牌·读牌·算牌 41 条
node tests/solver_test.js  # 蒙特卡洛推演 22 条

# 结构审计 / 配对 A/B（改权重前先跑这个拿 t 值）
node tests/audit.js 120
node tests/ab_pair.js 0 50 /tmp/ab_out.jsonl

# 浏览器版
node web-demo/build.js      # 打包 core → web-demo/bundle.js
cd web-demo && python3 -m http.server 8777
# 或直接双击 index.html（file:// 即可，无外部请求）
```

## 出牌理由

理由不是「牌型价值」空话，而是记牌→读牌→算牌→结论的推断链，例如：

> 推演 140 次：我方双上 49%、头游 80%、平均升 1.98 级
> 记牌：外面 92 张未见牌，大牌（王/级牌/A）还剩 16 张
> 读牌：下家连过 5 手没接，手偏散偏小
> 算牌：这手被压概率 1%（同型压 1% + 只能靠炸弹压 0%）

## 目录

```
miniprogram/core/  纯逻辑引擎（三端复用）
miniprogram/pages/ 小程序页面（牌桌/登录/排行/论坛/课程）
web-demo/          浏览器版（含 build.js 打包器）
cloudfunctions/    云函数
tests/             引擎测试 + 结构审计 + 配对 A/B 基准
docs/              进度快照等
```

## 已知约束

- 棋牌玩法在国内各平台（小程序/APP）有类目与版号门槛，本仓库以「教学/复盘」为定位。
- `project.private.config.json` 未提交（含个人微信配置）。
