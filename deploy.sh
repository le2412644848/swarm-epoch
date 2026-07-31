#!/usr/bin/env bash
# 虫群纪元 一键部署脚本
# 用法:
#   ./deploy.sh "提交说明"          # 提交并部署（GitHub 用 SSH key 推送，无需 token）
#   GH_TOKEN=ghp_xxx ./deploy.sh    # 备选：用 token 推 GitHub（token 不写死，用完即清）
# 流程: 设代理 → 构建 → 提交 → 推 GitHub → 部署 Cloudflare → 清代理
set -u

PROXY="http://127.0.0.1:7897"
REPO="git@github.com:le2412644848/swarm-epoch.git"
CF_PROJECT="swarm-epoch"
DIST="dist"
COMMIT_MSG="${1:-更新: $(date +%Y-%m-%d_%H:%M)}"

cd "$(dirname "$0")" || exit 1

# 无论成功失败都清代理 + 还原 remote（移除可能残留的 token）
cleanup() {
  git config --unset http.proxy 2>/dev/null
  git config --unset https.proxy 2>/dev/null
  git remote set-url origin "$REPO" 2>/dev/null
  echo ""
  echo "✓ 已清理：代理已 unset，remote 已还原为 SSH（无 token 残留）"
}
trap cleanup EXIT

echo "=== 1/5 设置代理 ($PROXY) ==="
git config http.proxy "$PROXY"
git config https.proxy "$PROXY"

echo "=== 2/5 构建 (npm run build) ==="
npm run build || { echo "✗ 构建失败，终止"; exit 1; }

echo "=== 3/5 提交变更 ==="
git add -A
if git diff --cached --quiet; then
  echo "无代码变更，跳过提交"
else
  git commit -m "$COMMIT_MSG"
fi

echo "=== 4/5 推送 GitHub ==="
if [ -n "${GH_TOKEN:-}" ]; then
  # 给了 token 就走 HTTPS+token（SSH 兜底失败时用）
  git remote set-url origin "https://le2412644848:${GH_TOKEN}@github.com/le2412644848/swarm-epoch.git"
fi
if git push -u origin main; then
  echo "✓ GitHub 推送成功"
else
  echo "⚠ GitHub 推送失败。确认 SSH key 已注册（Settings→SSH keys）或设 GH_TOKEN 重试。继续部署 Cloudflare…"
fi
git remote set-url origin "$REPO"   # 立即还原 SSH remote，移除 token

echo "=== 5/5 部署 Cloudflare Pages ==="
if HTTPS_PROXY="$PROXY" HTTP_PROXY="$PROXY" wrangler pages deploy "$DIST" --project-name "$CF_PROJECT"; then
  echo "✓ Cloudflare 部署成功"
else
  echo "✗ Cloudflare 部署失败"; exit 1
fi

echo ""
echo "========== 部署完成 =========="
echo "代码仓库: https://github.com/le2412644848/swarm-epoch"
echo "在线试玩: https://swarm-epoch.pages.dev"
