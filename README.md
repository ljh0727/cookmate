# CookMate · 私人菜谱本

离线优先的 PWA 菜谱应用。文字与图片默认只保存在当前浏览器的 IndexedDB 中，支持中文搜索、完整 ZIP 备份和可选的 Cloudflare 云同步。同一套代码可用于 iPhone Safari 与 Android Chrome 的“添加到主屏幕”。

## 功能

- 菜谱增删改查：食材、可排序步骤、分类、标签、厨房小记、最多 9 张图片
- 图片在本机压缩为 JPEG，长边 1080px、初始质量 0.8，以 300KB 为目标，并生成列表缩略图
- FlexSearch 中文索引，搜索标题、食材、标签和分类；空格分隔的多个关键词取并集并高亮
- 首页按更新时间倒序，每页 30 条，滚动自动加载
- 编辑草稿自动保存；删除与清空操作二次确认
- ZIP 完整备份、系统分享或下载、按 `updatedAt` 合并、损坏导入保护及失败快照恢复
- 可选云同步：用户名或邮箱登录、6 位邮箱验证码、bcrypt 密码哈希、断网自动重试
- 密码必须为 7–15 位并同时包含英文字母和数字；验证码 10 分钟有效，最多尝试 5 次
- 搜索支持无声调拼音、同音字和菜名常见错字，相近结果会单独提示
- PWA 离线资源缓存、安装引导、使用统计；无埋点、无第三方 SDK
- 原野绿、海盐蓝、莓果红、深夜四套本机主题，拼音词典仅在搜索页按需加载
- 最高管理员后台：创建已验证账号、封禁/解封、删除账号、查看全用户菜谱与图片、全量 ZIP 迁移备份

## 技术栈

React 18 · TypeScript 严格模式 · Vite 6 · React Router 7 · Dexie 4 · FlexSearch · Tailwind CSS · vite-plugin-pwa · Cloudflare Workers / D1

## 本地开发

推荐 Node.js 22（Node.js 20.9+ 也可）。所有前端命令均在仓库根目录执行：

```bash
npm install
npm run dev
```

开发服务器默认位于 `http://localhost:5173/cookmate/`。

```bash
# 类型检查、生产构建、生成 404.html
npm run build

# 预览生产构建
npm run preview
```

预览地址默认位于 `http://localhost:4173/cookmate/`。PWA 的离线缓存应在生产预览中验证；首次打开仍需联网。

## 目录

```text
.
├── src/
│   ├── components/       # 导航、卡片、对话框、提示等
│   ├── db/               # Dexie 数据库与唯一 IndexedDB 读写入口 repo.ts
│   ├── hooks/            # 实时查询与图片 URL 生命周期
│   ├── lib/              # 搜索、图片压缩、ZIP 备份与工具函数
│   ├── pages/            # 首页、搜索、详情、编辑、设置、安装引导
│   └── sync/             # 云同步客户端，只通过 repo.ts 访问本地数据
├── worker/index.ts       # 注册、验证、登录、同步及 D1 图片读写
├── worker/email.ts       # 163 SMTP 与 Resend 双通道发信
├── public/               # PWA 图标
├── scripts/postbuild.mjs # 复制 index.html 为 GitHub Pages 的 404.html
├── schema.sql            # D1 表结构
└── wrangler.toml         # Worker 绑定模板
```

## ZIP 备份

ZIP 中包含：

- `recipes.json`：备份版本、导出时间、菜谱字段、分类与标签；图片字段保存对应文件名
- `images/<菜谱id>-<从0开始的序号>.jpg`：完整的压缩图片

导入会先校验全部记录和图片，再生成当前数据快照并执行 IndexedDB 事务。失败时恢复快照。若本机已经删除某道菜，显式导入会将备份中的该菜恢复为有效记录，并赋予新的修改时间以参与后续同步。

## 部署到 GitHub Pages

仓库已包含 `.github/workflows/deploy.yml`，推送到 `main` 后自动构建并发布，无需提交 `dist/`。

1. 将代码推送到名为 `cookmate` 的 GitHub 仓库。
2. 在仓库 **Settings → Pages → Source** 中选择 **GitHub Actions**。
3. 打开 Actions 中的发布流程，完成后访问 `https://<用户名>.github.io/cookmate/`。

若仓库改名，必须同步修改：

- `vite.config.ts` 的 `base`
- `vite.config.ts` 中 PWA 的 `start_url` 与 `scope`
- `index.html` 中两个图标的绝对路径

构建脚本会把 `index.html` 复制为 `404.html`，使 `/recipe/:id` 等 History 路由深链接可以回退到应用。

## 部署可选云同步

云同步默认关闭。只使用本地功能和 ZIP 备份时，无需执行本节命令。

### 1. 创建资源

```bash
npx wrangler login
npx wrangler d1 create cookmate
```

将 D1 命令返回的 `database_id` 填入 `wrangler.toml`，并把 `ALLOWED_ORIGINS` 改成真实前端来源，例如 `https://yourname.github.io`。多个来源用英文逗号分隔，不包含路径或末尾斜杠。

### 2. 初始化并部署

```bash
npx wrangler d1 execute cookmate --remote --file=schema.sql
npx wrangler secret put AUTH_SECRET
npx wrangler secret put SMTP_USERNAME
npx wrangler secret put SMTP_PASSWORD
npx wrangler deploy
```

`AUTH_SECRET` 应使用足够长的随机字符串。`SMTP_USERNAME` 为完整 163 邮箱地址，`SMTP_PASSWORD` 是邮箱设置中生成的 SMTP 授权码。三项可通过 Wrangler Secret 配置；管理员也可以在登录后的设置页填写授权码，由 Worker 使用 AES-GCM 加密后存入 D1。两种方式都不会写入仓库。

部署完成后，服务地址已经内置在 `src/config.ts`，用户只需输入账号信息。注册需要依次填写用户名、邮箱、符合规则的密码和邮件验证码；登录支持用户名或邮箱。

默认生产 API 使用 `https://cookmate-api.pages.dev`（Pages Functions），避免部分网络无法访问 `workers.dev`。`cloudflare-pages/` 中的 Pages 配置与 `worker/` 共用同一套处理代码和 D1 数据库。

也可配置 `RESEND_API_KEY` 使用 Resend。配置后优先走 Resend，`RESEND_FROM` 可指定已验证发件地址；未配置时默认使用 163 SMTP。向任意收件人发信前，应完成相应服务的域名和收件限制检查。

也可以在 `.env.local` 设置默认 Worker 地址，构建时写入前端：

```bash
VITE_API_BASE_URL=https://cookmate-api.pages.dev
```

### 3. 本地调试云端

```bash
# 首次初始化本地 D1
npx wrangler d1 execute cookmate --local --file=schema.sql

# 在项目根目录创建 .dev.vars，内容为自己的本地随机密钥
# AUTH_SECRET=替换为本地随机字符串
# SMTP_USERNAME=你的163邮箱
# SMTP_PASSWORD=你的SMTP授权码

npx wrangler dev --local --var ALLOWED_ORIGINS:http://localhost:5173
```

随后在应用设置中使用 `http://localhost:8787`。`.dev.vars`、`.wrangler/` 与备份文件均已由 `.gitignore` 排除。

### 默认菜谱与账号重置

- 管理员在菜谱详情中选择“设为默认菜谱”后，云端会保存独立内容和图片副本，所有账号同步后均可见。
- 发布者只看到自己的原菜谱，不会看到重复默认卡片；移除默认不会删除原菜谱。
- 普通用户删除默认菜谱只会隐藏自己的副本，离线缓存保留，可在设置中立即恢复并同步到其他设备。
- 编辑默认菜谱会创建同名的个人版本并隐藏原默认，公共内容不受影响。
- 重置账号会清空个人菜谱和草稿、恢复默认，并保留账号登录；删除墓碑会同步到其他设备。
- 管理员删除不良内容时，会删除原图片、同步删除墓碑，并移除关联默认副本。

### 最高管理员后台

使用 `admin` 登录后，导航会出现“管理”，也可直接访问 `/admin`。

- 添加账号：用户名、邮箱和初始密码由管理员设置，账号自动通过邮箱验证。
- 封禁账号：新登录返回 403，已有令牌的下一次同步也会被拒绝；解封后可恢复使用。
- 删除账号：永久删除该账号及其云端菜谱和图片，界面要求二次确认；最高管理员不能封禁或删除自己。
- 全部菜谱：按用户归属分页显示，支持查看食材、步骤、备注和全部图片。
- 全量导出：分批读取所有有效菜谱和图片，生成 `cookmate-all-日期.zip`，每条记录保留 `ownerUsername` 与 `ownerEmail`。

迁移时，在目标账号中导入该 ZIP，菜谱会进入当前目标账号并随同步上传。普通用户调用管理接口会被拒绝，权限校验在服务端执行。

### 同步规则

- 本地 IndexedDB 始终是界面唯一读写来源，网络失败不影响本地操作。
- `updatedAt` 决定同一菜谱的内容冲突，较新的修改覆盖较旧修改。
- D1 的 `synced_at` 是独立的云端接收游标，防止设备恢复联网较晚时，其旧修改被拉取游标跳过。
- 删除使用带时间戳的墓碑同步；D1 中对应图片记录随删除移除。
- 每张图片以独立 D1 记录保存，避免单条菜谱超过行大小限制，无需开通 R2 或绑定银行卡。
- 登录有效期为 30 天，过期后在设置页退出并重新登录。
- 分类和标签库属于当前设备；菜谱中实际使用的分类名和标签名会随菜谱同步。

## 验证

本项目已在生产构建与 Chromium 中验证：

- 草稿恢复、带图片新增、编辑、详情、中文多关键词搜索和分类筛选
- ZIP 导出、损坏备份失败保护、清空后恢复菜谱与图片
- Service Worker 离线刷新、离线新增与删除
- 本地 Wrangler 上两个隔离浏览器会话的图片拉取、双向修改、离线后写覆盖和删除同步
- 375px、768px、1024px、1440px 视口，无横向溢出；控制台无错误、无 404
- 云同步关闭时无外部网络请求

真实 iPhone Safari 与 Android Chrome 硬件安装仍需在目标设备上复验。

## 安全与许可

不提交 `.env`、`.dev.vars`、`.wrangler/`、ZIP 备份或任何真实个人菜谱。生产依赖安全审计可使用 `npm audit --omit=dev`。

本项目采用 [MIT License](LICENSE)。
