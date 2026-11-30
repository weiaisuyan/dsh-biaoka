# 标卡 · dsh-biaoka

把 DeepSeek Harness（DSH）对话里的任意一轮标成卡片，串成层级，并在后续消息里引用；发送前，插件把被引用卡片的原文交给模型。

> 本地优先：卡片、设置和补扫结果都只保存在本机 `~/.dsh`，没有账号、云端同步或遥测。

## 功能

- **标卡**：在任意 AI 回复的动作行点书签，打开「新建标卡」；标题、备注、标签、状态、上级、标记范围、原文快照都在同一个表单里。
- **层级**：卡片可以指定上级，列表按树展开；支持手动拖动排序，跨会话卡片也能互相引用。
- **引用 chip**：详情页「插入引用」、列表行「引用」、把卡片拖进输入框，都会插入宿主的原子引用标签；输入框里显示卡名，发送时还原成 `[[标题｜a_xxxxxxxx]]`。
- **消息引用**：没有建卡的消息也能引用，token 是 `[[引用：标题｜m_<messageId>]]`，不落卡库。
- **多入口**：会话头部「标卡」原生页签、右栏面板、左栏整页、悬浮标卡条、独立窗口；入口都可以在设置里单独关闭。
- **历史引用补扫**：启动后后台扫描本机已有会话档案，把历史上发送过的卡片引用补进详情；设置里可以手动重扫。
- **回收站与存储管理**：删除是软删除，保留期可选 90 天 / 1 年 / 3 年 / 永久；设置里显示卡片占用空间，并按时间范围清理（每个选项写明张数和预计释放空间）。
- **可访问与窄栏适配**：状态用文字而不是无语义圆点；操作按钮在窄栏收成「引用 / 完成」，其余进详情；列表每批 200 张增量加载。

## 安装

要求 DSH `>= 0.2.2-rc.5 < 0.3.0`。安装后重启 DSH。

从 npm 安装（推荐，版本可控）：

```sh
npx @deepseek-ai/dsh plugin --profile desktop add dsh-biaoka@0.2.1
```

从 GitHub 安装（跟随 main，最新提交）：

```sh
npx @deepseek-ai/dsh plugin --profile desktop add github:weiaisuyan/dsh-biaoka
```

从本地目录安装：

```sh
npx @deepseek-ai/dsh plugin --profile desktop add file:<本目录>
```

卸载：

```sh
npx @deepseek-ai/dsh plugin --profile desktop remove dsh-biaoka
```

## 使用

1. 在一条 AI 回复末尾点书签，填写标题/备注，按需选上级和状态，点「新建标卡」。
2. 在详情页点「插入引用」，或直接把卡片拖进输入框，然后正常发送。
3. 发送时宿主会把卡片原文作为引用语境附给模型；对话里显示为「已附上 N 张卡片原文」。
4. 点输入框里的卡片 chip，会打开卡片详情；点详情「引用」里的会话行，会切回对应会话并定位到最近一次引用。

## 数据与存储

| 文件 | 内容 |
| --- | --- |
| `~/.dsh/storages/dsh-biaoka/anchors-<sessionId>.json` | 每个会话的卡片、原文快照和引用记录 |
| `anchors-<清理后ID>-<hash8>.json` | 仅当 sessionId 含非法字符或超过 100 字时才用这种带消歧后缀的名字；常规 ID 永远沿用上面那种 |
| `~/.dsh/storages/dsh-biaoka/settings.json` | 删除后的保留期（90 / 365 / 1095 / 0=永久） |
| `~/.dsh/storages/dsh-biaoka/usage-backfill.json` | 历史引用补扫的完成标记 |

每个存档带 `schemaVersion`。读取时按版本逐级迁移；**如果文件版本比插件新，只读不写**（接口返回"仓库来自更新版本的标卡插件"），避免旧插件把不认识的字段写丢。

补扫只读取 `~/.dsh/sessions/**/session.v4.jsonl.zstd`，不会修改会话档案；只统计用户亲手发送的消息，一条消息里同一张卡出现多次只算一次。

清理是硬删除：删除后列表、计数、导出都不再包含这些卡，已发送消息里的引用会变成失效引用。按时间/所有范围只清「在列表里的卡」，回收站卡片单独清理；执行前会二次确认。

## 开发

```text
lib/index.js   Host 插件：卡片仓库、HTTP API、发送前注入、历史补扫、存储管理
lib/client.js  Client 插件：会话内书签、列表/详情、页签/面板/整页/悬浮条/浮窗、设置
docs/UI-SPEC.md 七种形态的实测尺寸、色板、间距、互斥规则与自检清单（改 UI 前先看）
test/          后端纯函数回归测试
scripts/       install.ps1（部署+MD5 校验）/ rollback.ps1 / smoke.mjs
```

宿主插件通过 `webServer` 暴露 `/biaoka/api/*`，客户端通过 `conversation.input`、`inputTriggers`、`slots` 接入 DSH。没有构建步骤，改完源码后跑 `pwsh -File scripts\install.ps1` 同步到 profile，再**重启 DSH**（宿主进程会缓存插件代码，整页刷新不生效）。

```sh
node --check lib/index.js && node --check lib/client.js   # 语法
node --test test/index.test.mjs                           # 18 项回归测试
```

`node --check` 查不出"调用了没定义的函数"，所以另有一个作用域扫描器（acorn AST + 手写作用域链）专查裸标识符调用，两份文件应 0 命中——历史上正是这类问题导致过 `mergeTags is not defined` 把整个 slot 崩掉。

### 客户端事件约定

| 事件 | 方向 | 用途 |
| --- | --- | --- |
| `biaoka:panel-refresh` | 浮窗顶栏 → Panel | 刷新按钮唯一入口，新增容器沿用，不要复制按钮 |
| `biaoka:strip-suppress` | 浮窗开/关 → StripPanel | `detail.on` 布尔；为真时条子和胶囊整体不渲染（浮窗与胶囊互斥） |
| `biaoka:strip-close` | 任意 → StripPanel | 只收起展开条，不隐藏胶囊 |
| `biaoka:open-card` | chip 点击 → GlobalCardOverlay | 按卡片自己的 sessionId 打开详情 |

### 服务端约定

- 所有 POST 必须带 `x-biaoka-client: 1` 和 `content-type: application/json`，否则 403 / 415。
- 卡片级乐观锁：`update`/`delete` 带 `baseUpdatedAt`，版本不一致返回 409，前端自动拉最新并提示。
- `/overview` 响应 ≥2KB 时按 `accept-encoding` 走 gzip；其余接口维持明文。
- 错误响应只给人话文案（`error`）和错误码（`detail`），fs 路径与堆栈只写宿主 `console.error`。

## 已知边界

- 历史补扫只统计**已发送**的用户消息；草稿里的引用不算。
- 引用记录从发送时开始维护；补扫只覆盖本机现有会话档案，外部导入的会话需要重新扫描。
- 清理的「预计释放」是按 JSON 内容字节差估算的「约」值，实际释放量以落盘后的文件大小为准。
- DSH 仍在快速迭代，插件依赖的内部 slot / input API 可能随 DSH 版本变化。
- **悬浮条是 overlay**：展开态会盖住对话区右侧一小块。默认收起成 51×28 胶囊，展开时贴对话区顶部、90% 不透明 + 背景模糊；要零遮挡得改宿主主面板布局，不做。
- **浮窗与右栏页签互斥**：从右栏打开浮窗会收起页签，关掉浮窗后不自动恢复，重新点标题栏按钮即可。
- 单条会话档案超过 64MB 时历史补扫会跳过它（记入 `skipped`），避免解压把宿主卡住。
- 列表接口仍返回完整原文快照，因为全局搜索要搜快照正文。卡片量过 200 张时可考虑拆详情接口，届时搜索要一并改成服务端检索。

## License

MIT
