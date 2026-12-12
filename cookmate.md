# CookMate · 私人菜谱本

离线优先的 PWA 菜谱应用。文字 + 图片记录菜谱，数据默认只存本地，支持本地搜索、导出备份与可选的云端同步。一套代码同时运行在 iPhone（Safari 添加到主屏幕）与 Android（Chrome 添加到主屏幕）。

## 特性

- 完全离线可用，数据存于 IndexedDB，不上传任何内容（除非主动开启云同步）
- 中文搜索（标题 / 食材 / 标签 / 分类），多关键词取并集，支持拼音、同音字与常见错字
- 图片本地压缩：长边 1080px、JPEG 质量 0.8，单张目标 < 300KB
- 导出 `.zip` 完整备份，导入支持按 `updatedAt` 合并与失败回滚
- 可选云同步（Cloudflare Workers + D1），用户名登录、邮箱验证码注册，断网静默重试，不阻塞本地使用
- 四套界面配色（原野绿 / 海盐蓝 / 莓果红 / 深夜），主题保存在本机
- 零埋点、零第三方 SDK

## 技术栈

| 层 | 选型 |
|---|---|
| 框架 | React 18 + Vite + TypeScript + react-router-dom |
| 本地数据库 | Dexie.js（IndexedDB，图片以 Blob 入库） |
| 搜索 | FlexSearch（中文模式） |
| PWA | vite-plugin-pwa |
| 样式 | Tailwind CSS |
| 云端 | Cloudflare Workers + D1；163 SMTP / Resend 发信 |

## 本地开发

```bash
# 安装依赖
npm install

# 启动开发服务器（默认 http://localhost:5173）
npm run dev

# 类型检查 + 构建
npm run build

# 本地预览构建产物
npm run preview
```

要求：Node.js 18 及以上。

## 部署前端到 GitHub Pages

站点地址形如 `https://<用户名>.github.io/cookmate/`。

**前提**：`vite.config.ts` 中的 `base` 必须与仓库名一致：

```ts
export default defineConfig({
  base: '/cookmate/',
  // ...
})
```

**发布方式**：仓库 Settings → Pages → Source 选择 **GitHub Actions**。推送到 `main` 分支后，由 Actions 构建 `dist/` 并发布，`dist/` 本身不入库。

**SPA 路由回退**：本站使用 History 路由，直接访问 `/recipe/:id` 这类深链接需要 404 回退。构建产物中的 `404.html` 需为 `index.html` 的副本，或在 `public/404.html` 放置跳转页。

## 部署云端（可选）

仅在使用云同步功能时需要。免费额度内运行，无固定费用。

```bash
# 安装并登录 Wrangler
npm i -g wrangler
wrangler login

# 创建 D1 数据库，将返回的 database_id 填入 wrangler.toml
wrangler d1 create cookmate

# 初始化表结构
wrangler d1 execute cookmate --file=./schema.sql

# 写入生产密钥（不要写进 wrangler.toml）
wrangler secret put AUTH_SECRET
wrangler secret put SMTP_USERNAME
wrangler secret put SMTP_PASSWORD

# 部署 Worker
wrangler deploy
```

本地调试 Worker 时，密钥放在 `.dev.vars`（已被 `.gitignore` 排除）：

```bash
wrangler dev
```

## 目录结构

```
.
├── docs/
│   └── cookmate.md        # 需求文档
├── public/
├── src/
│   ├── db/                # 数据访问层（IndexedDB 唯一读写入口）
│   ├── sync/              # 云同步层，只调用 db 层
│   ├── pages/
│   └── components/
├── .gitignore
└── README.md
```

## 安全约定

以下文件包含凭据或个人数据，**严禁提交**（已在 `.gitignore` 中排除）：

- `.env` / `.env.*` — 环境变量
- `.dev.vars` — Wrangler 本地密钥
- `.wrangler/` — 本地 D1 模拟数据
- `*.zip` / `exports/` / `backups/` — 导出的菜谱备份（含真实照片与个人内容）

## 许可

MIT
