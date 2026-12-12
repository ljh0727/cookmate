# 私人菜谱本 — 需求文档

## 1. 项目概述

离线优先的 PWA 菜谱应用：文字+图片记录菜谱，数据存本地，支持本地搜索、导出备份、云同步。一套代码同时跑在 iPhone（Safari 添加到主屏幕）和 Android（Chrome 添加到主屏幕）。零成本，无自有服务器，开源托管 GitHub Pages。

## 2. 技术栈（固定）

| 层 | 选型 |
|---|---|
| 框架 | React 18 + Vite + TypeScript + react-router-dom |
| 本地数据库 | Dexie.js（IndexedDB，图片以 Blob 入库） |
| 搜索 | FlexSearch + pinyin-pro（中文、同音字、拼音与错字容错） |
| PWA | vite-plugin-pwa |
| UI | Tailwind CSS |
| 云服务 | Cloudflare：Workers + D1，免费档；163 SMTP / Resend 发信 |

禁止引入任何其他需要 API Key/付费的服务。

## 3. 功能需求

### 3.1 菜谱 CRUD
- 字段：`id`(UUID)、`title`(必填)、`ingredients`(`{name, amount}`[])、`steps`(字符串[]，可增删排序)、`category`(单选可自定义)、`tags`(多选可自定义)、`note`、`images`(≤9张)、`createdAt`、`updatedAt`。
- 图片：选择/拍照后 canvas 压缩，长边 1080px、JPEG quality 0.8，单张目标 <300KB；列表用缩略图。
- 删除二次确认；编辑自动存草稿。

### 3.2 浏览与搜索
- 首页：卡片网格（缩略图+标题），按 updatedAt 倒序，下拉加载（每页30条）。
- 搜索：关键词匹配标题/食材名/标签/分类；多关键词空格分隔取并集并高亮；支持拼音、同音字与菜名错字容错；可与分类筛选组合。

### 3.3 分类与标签管理
- 增删改，显示各类目下菜谱数量。

### 3.4 导出备份（保留，独立于云同步）
- 导出 `.zip`：`recipes.json` + `images/`（文件名 = 菜谱id+序号），`navigator.share` 分享，不支持则下载。
- 导入：校验 → 按 id 合并（updatedAt 新覆盖旧）→ 统计报告；导入前自动做当前数据临时快照，失败可回滚。

### 3.5 云同步（Cloudflare，默认关闭，设置页开启）
- 账号：用户名+邮箱+密码注册，6 位邮箱验证码验证；支持用户名或邮箱登录；密码 7–15 位且必须含英文字母和数字，bcrypt 哈希；不用短信。
- 架构：本地 IndexedDB 仍是唯一读写入口；联网时双向同步（变更推上云、打开应用拉下云变更）。
- 冲突：按 `updatedAt` 后写覆盖先写。
- 断网/同步失败静默重试，完全不影响本地使用；登录换机后全量拉取恢复。

### 3.6 其他
- PWA 可安装、离线可用（首次加载除外）。
- 首次使用引导（含 iOS/安卓"添加到主屏幕"图文）。
- 设置页：数据统计（菜谱数/图片数/占用估算）、上次同步时间、上次备份时间、四套本机界面配色；管理员可加密配置发信服务。
- 最高管理员后台：添加已验证账号、封禁/解封、删除账号及其云端数据、查看所有用户菜谱和图片、导出全量 ZIP 用于迁移；发布/移除默认菜谱，删除不良内容及关联默认副本。
- 默认菜谱：所有账号同步可见；普通用户可隐藏、离线恢复、编辑个人版本；重置账号清空个人菜谱与草稿并恢复默认。

## 4. 数据模型

**本地（Dexie）**
```
recipes:    id, title, category, tags[], note, ingredients[], steps[], images[](Blob), createdAt, updatedAt
categories: id, name, order
tags:       id, name
meta:       key, value   （lastSyncAt, lastBackupAt, 同步开关等）
```

**云端（D1）**
```
D1: recipes(user_id TEXT, id TEXT, payload TEXT(JSON), updated_at INTEGER, synced_at INTEGER, PRIMARY KEY(user_id, id))
    recipe_images(user_id, recipe_id, position, image_data)（图片独立存储）
    users / verification_codes / settings（账号、验证码与加密邮件配置）
Worker 路由: POST /api/auth/register | /api/auth/login
             POST /api/auth/verify | POST /api/sync/push | GET /api/sync/pull?since=<ts>
```

## 5. 页面清单

1. `/` 首页：搜索框 + 分类 chips + 菜谱网格
2. `/search` 搜索结果
3. `/recipe/:id` 详情（图片轮播、食材勾选、步骤、编辑/删除）
4. `/edit/:id?` 新建/编辑
5. `/settings` 设置（分类/标签管理、导出导入、云同步登录开关、统计）
6. `/guide` 安装引导（iOS/安卓）

## 6. 非功能需求

- 性能：1000 条菜谱搜索 <100ms；图片懒加载。
- 兼容：iOS Safari 16+，Android Chrome 100+。
- 隐私：无埋点无第三方 SDK；未登录云同步时零网络请求。
- 代码：TS 严格模式；所有 IndexedDB 读写集中在数据访问层（`db/repo.ts`），同步层只调用该层。
- 开源：MIT；仓库不含任何个人数据/备份文件（.gitignore 排除）。

## 7. 部署

- 前端：`npm run build` → 发布 `dist/` 到 GitHub Pages（仓库 Settings → Pages，`https://<用户名>.github.io/<仓库名>/`）。
- 云端：`npm i -g wrangler` → `wrangler login` → 按 Kimi Code 生成的 wrangler.toml 执行 `wrangler d1 create`、`wrangler deploy`。
- README 包含：本地开发、构建、GitHub Pages 部署、Wrangler 部署的完整命令。

## 8. 验收标准

- [ ] 断网状态下完成增删改查、搜索，功能完整
- [ ] 导出 zip 删除全部数据后可完整恢复（图片无丢失），导入可回滚
- [ ] iPhone Safari / Android Chrome 添加到主屏幕后全屏离线可用
- [ ] 两台设备登录同一账号，菜谱双向同步一致；断网期间的修改联网后正确合并
- [ ] 未开启同步时控制台零外部网络请求
