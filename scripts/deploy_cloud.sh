#!/usr/bin/env bash
#
# scripts/deploy_cloud.sh — 一键把 5 个云函数部署到微信云开发环境
#
# 前置条件（只能由小程序账号主人在微信侧完成，脚本无法代做）：
#   1. 当前项目用的必须是「正式注册的小程序 AppID」。
#      测试号会被微信硬性拒绝：ret -601059「测试号不能使用云服务」。
#   2. 该 AppID 已在 微信开发者工具 / 公众平台 开通「云开发」，并创建了环境。
#
# 用法：
#   scripts/deploy_cloud.sh                 # 自动探测云环境
#   scripts/deploy_cloud.sh <env-id>        # 指定云环境 ID
#
set -euo pipefail

PROJECT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
APPID="$(python3 -c "import json;print(json.load(open('$PROJECT/project.config.json'))['appid'])")"
FUNCTIONS=(initdb login profile leaderboard forum)
WECHATIDE="${WECHATIDE_BIN:-/usr/local/bin/wechatide}"

echo "项目目录 : $PROJECT"
echo "AppID    : $APPID"
echo "云函数   : ${FUNCTIONS[*]}"
echo

# ---------- 1. 探测云环境 ----------
ENV_ID="${1:-}"
if [[ -z "$ENV_ID" ]]; then
  echo "==> 探测云环境…"
  LIST_JSON="$("$WECHATIDE" -c hermes cloud_env_list --appid "$APPID" 2>&1 || true)"
  echo "$LIST_JSON"
  ENV_ID="$(printf '%s' "$LIST_JSON" | python3 -c "
import sys, json, re
raw = sys.stdin.read()
m = re.search(r'\{.*\}', raw, re.S)
if not m:
    sys.exit(0)
try:
    d = json.loads(m.group(0))
except Exception:
    sys.exit(0)
envs = (d.get('result') or {}).get('envList') or (d.get('result') or {}).get('list') or []
if isinstance(envs, list) and envs:
    first = envs[0]
    print(first.get('envId') or first.get('envID') or first.get('id') or '')
" 2>/dev/null || true)"
fi

if [[ -z "$ENV_ID" ]]; then
  cat <<'EOF'
✖ 没有拿到可用的云环境 ID。

  能拿到的错误通常是这两类：
    · 「测试号不能使用云服务」 → 必须换成正式注册的小程序 AppID
    · 「system error」/ 空列表  → 该 AppID 还没开通云开发

  开通方式（需要账号主人操作，脚本无法代替）：
    1. 微信开发者工具打开本项目 → 顶部「云开发」按钮
    2. 首次使用会引导开通并创建一个环境（有免费额度）
    3. 开通后重新运行本脚本，或把环境 ID 作为参数传入：
         scripts/deploy_cloud.sh your-env-id
EOF
  exit 1
fi

echo "==> 使用云环境：$ENV_ID"
echo

# ---------- 2. 建集合与索引 ----------
echo "==> 创建数据库集合"
for COL in players posts codes; do
  printf '  · %-10s ' "$COL"
  if "$WECHATIDE" -c hermes cloud_db_write_struct \
      --appid "$APPID" --env "$ENV_ID" \
      --action createCollection --collection-name "$COL" >/tmp/gd_col.log 2>&1; then
    echo "已创建（或已存在）"
  else
    echo "跳过（$(grep -o '"errmsg":"[^"]*"' /tmp/gd_col.log | head -1)）"
  fi
done
echo

# ---------- 3. 部署云函数 ----------
echo "==> 部署云函数"
for FN in "${FUNCTIONS[@]}"; do
  printf '  · %-12s ' "$FN"
  if "$WECHATIDE" -c hermes cloud_fn_deploy \
      --appid "$APPID" --env "$ENV_ID" \
      --path "$PROJECT/cloudfunctions/$FN" >/tmp/gd_fn.log 2>&1; then
    echo "✅"
  else
    echo "❌ 失败，日志："
    sed 's/^/      /' /tmp/gd_fn.log | tail -12
    exit 1
  fi
done
echo

# ---------- 4. 初始化数据库（调用 initdb） ----------
echo "==> 初始化数据库结构（可选，集合已在第 2 步建好）"
echo "    如需执行： 微信开发者工具 → 云开发控制台 → 云函数 → initdb → 测试"
echo

# ---------- 5. 把环境 ID 写进小程序 ----------
echo "==> 写入云环境 ID 到 miniprogram/app.js"
APP_JS="$PROJECT/miniprogram/app.js"
if grep -q "cloudEnv: '$ENV_ID'" "$APP_JS"; then
  echo "    已经是 $ENV_ID，无需修改"
else
  python3 - "$APP_JS" "$ENV_ID" <<'PY'
import re, sys
path, env = sys.argv[1], sys.argv[2]
src = open(path, encoding='utf-8').read()
new, n = re.subn(r"cloudEnv:\s*'[^']*'", "cloudEnv: '%s'" % env, src, count=1)
if n == 0:
    print('    ⚠ 没找到 cloudEnv 字段，请手工把 app.js 的 cloudEnv 改为 ' + env)
else:
    open(path, 'w', encoding='utf-8').write(new)
    print('    已写入 cloudEnv = ' + env)
PY
fi
echo

cat <<EOF
✅ 部署完成。

接下来：
  1. 微信开发者工具里重新编译小程序（云函数生效需要一次编译）
  2. 用手机号 + 验证码登录，进度会自动同步到云端
  3. 排行榜 / 论坛开始读云端数据；多人使用时会互相可见

注意：登录验证码目前只写日志（短信通道未接）。接入云开发「短信」或第三方短信后，
      在 cloudfunctions/login/index.js 的 sendCode 分支里补上发送调用即可。
EOF
