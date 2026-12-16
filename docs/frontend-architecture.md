# FINEX React 前端技术架构

FINEX 本轮采用 **React + TypeScript + Vite**，按业务组织成一个前端应用。FastAPI 在 Windows 宿主机运行，PostgreSQL 由本机 Docker Compose 启动。FastAPI 从 `/react-preview/` 提供构建后的工作台，页面通过同源 `/api` 访问后端。用本机账号验证登录、发起研究、个人历史和研报下载。正式上线、公网接入和对外开放账号留待另行规划。

每个账号只能访问自己的任务和研报。本轮以**回环监听的单个 FastAPI 进程、本机持久化目录、两个试用账号**为验收环境。

```mermaid
flowchart LR
    Browser["浏览器里的 React 工作台"]
    subgraph Server["本机试用环境"]
        Assets["FastAPI 提供页面和静态资源"]
        API["FastAPI 接口校验登录和任务归属"]
        Jobs["现有分析流程和 PDF 生成"]
        subgraph Docker["Docker Compose"]
            DB[("PostgreSQL 用户、任务和报告索引")]
        end
        Files["私有报告目录"]
    end
    Browser -->|加载页面| Assets
    Browser -->|同源 /api| API
    API -->|按用户查询| DB
    API -->|发起研究| Jobs
    Jobs -->|保存进度和结果| DB
    Jobs -->|写入报告| Files
    API -->|授权下载| Files
```

## 现有代码决定了什么

- 当前首页有 4,268 行，包含样式、接口调用、后台轮询和报告展示。工作台已经把阶段判断、局部结果和行情转换抽成了可测试的函数。迁移时先复用这些规则，保留原有配色和交互。[当前首页](../frontend/index.html) · [工作台逻辑](../frontend/workbench.js) · [视觉约定](workbench-ui-reference.md)
- 研究任务由后端异步执行，关闭浏览器不会主动取消任务。任务和报告索引持久化到 PostgreSQL。首页显示当前账号最近 10 条记录，“查看全部”页可继续加载更早的报告。客户端将 `GET /api/history` 返回的 `next_cursor` 作为下一次请求的 `before` 参数，直到游标为 `null`。每页按从旧到新返回，前端逐页反转后追加到列表。[FastAPI 实现](../backend/server.py) · [项目运行说明](../README.md)

## 技术选型

| 部分 | 本轮选择 | 在 FINEX 中负责什么 |
| --- | --- | --- |
| 页面与构建 | React、TypeScript（`strict`）、Vite、npm 锁文件 | 组件开发、接口字段检查和可重复的静态构建。Node 用于开发和 CI |
| 页面地址 | React Router 声明式路由 | 让每个任务和报告都有可刷新、可收藏的地址。[React Router 文档](https://reactrouter.com/start/declarative/installation) |
| 接口与缓存 | 原生 `fetch`、TanStack Query | 统一读取状态、处理请求错误、复用行情数据，并在重试成功后刷新相关缓存。[TanStack Query 文档](https://tanstack.com/query/latest/docs/framework/react/reference/functions/useQuery) |
| 样式 | CSS Modules、全局 CSS 变量 | 沿用现有色板、字体和布局。业务样式与组件同目录，按钮、弹窗等复用少量公共组件。[Vite CSS Modules](https://vite.dev/guide/features.html#css-modules) |
| 行情图 | 现有 Lightweight Charts | 沿用现有图表 API，锁定验证过的 npm 版本，在行情区域出现时加载。行情模块分别适配指数和个股响应，服务端返回 `ok: false` 时展示原因 |
| 研究正文 | react-markdown、remark-gfm | 展示研究正文时加载，支持财务表格、引用和代码块。禁用原始 HTML，延续现有安全链接及目录标记的回归用例。[工作台测试](../tests/frontend/test_workbench.cjs) · [react-markdown](https://github.com/remarkjs/react-markdown) · [remark-gfm](https://github.com/remarkjs/remark-gfm) |
| 业务数据 | PostgreSQL | 持久化账号、会话、任务进度、研究结果和报告索引。研报检索功能接入时，在同一数据库启用 `pgvector`。[PostgreSQL 并发控制](https://www.postgresql.org/docs/current/mvcc-intro.html) · [pgvector](https://github.com/pgvector/pgvector) |

## 代码放在哪里

```text
frontend/src/
  app/                 路由、登录态入口、QueryClient、页面组合
  features/
    session/           登录、退出和当前用户
    analysis/          发起任务、进度、局部结果和失败重试
    reports/           报告阅读、目录和 PDF 下载
    market/            首页指数、个股行情和 K 线图
    history/           当前用户的任务列表
  shared/
    api/               fetch 封装、统一错误和生成的接口类型
    ui/                Button、Dialog 等跨页面的基础组件
    styles/            颜色、字体、间距和基础样式
```

默认入口 `/` 跳转到 React 首页 `/react-preview/`，登录和个人历史分别使用 `/react-preview/login` 与 `/react-preview/app/history`。工作台和报告分别使用 `/react-preview/app/analysis/:id` 与 `/react-preview/app/analysis/:id/report`。打开私人报告时如果需要登录，登录后回到原来的站内地址。页面可以组合不同模块公开的组件，每个模块自己的请求、展示规则、组件和测试放在一起。

**交给 AI 改功能时，先指出业务目录和验收行为。** 例如，“给个股 K 线增加一个周期”从 `features/market` 入手。“给研究增加一个维度”则先调整后端工作流和接口，再扩展 `analysis` 对外提供的维度清单，供进度卡和报告目录共用。将来新增自选股，可加 `features/watchlist` 和一条路由，复用行情模块公开的组件。

按照数据的用途确定归属。任务 ID 放 URL，进度、历史和报告放 Query 缓存，输入框、弹窗和图表焦点留在组件里。组件通过业务模块的函数调用接口。先为现有直接返回字典的 FastAPI 接口补齐响应模型，再用开发依赖 `openapi-typescript` 生成类型。CI 重新生成后检查差异，可发现 AI 改了后端字段却遗漏前端的情况。[FastAPI 响应模型](https://fastapi.tiangolo.com/tutorial/response-model/) · [openapi-typescript](https://openapi-ts.dev/introduction)

## 一次研究如何运行

1. 登录用户提交股票名或代码，`POST /api/analyze` 返回 `analysis_id` 后打开工作台。建议给每次明确提交生成一个 `Idempotency-Key`，后端以“用户 ID + 提交标识”唯一入库，只有首次创建才调度分析。若响应丢失，用户可从个人历史找回，或手动使用原标识重试并取得同一个 ID。创建和维度重试遇到网络错误时都不自动重发。刷新、后退或从历史打开均按 URL 查询原任务。
2. 由 `analysis/useAnalysisProgress` 统一消费 `/api/status/{id}`。迁移时保留现有约 2 秒的 Worker 后台轮询，把状态写入 Query 缓存。Worker 不可用时才启用前台定时器。切回标签页立即补查，切换任务时终止旧订阅并忽略迟到响应，同一任务的在途状态查询合并。保留现有 30 分钟前端等待上限和单次完成通知。等待超时的用户可以从历史重新查询。
3. 某个研究维度首次完成时读取 `/api/analysis/{id}/partial`。恢复进行中任务时补取已完成维度。所有角色停止运行后，`completed` 和 `degraded` 都读取 `/api/result/{id}`，部分成功的报告显示缺失维度。`error` 显示原因及已有研究片段，可重试的失败项走现有接口。重试成功受理后清理该任务旧结果和 PDF 状态并恢复进度查询。遇到 `409` 重新读取服务端状态。
4. 在线阅读与 PDF 就绪分别显示。当前下载接口在准备中返回带 `detail.status=pending` 的 404，就绪时返回 PDF 文件。只在明确的 `pending` 状态继续定时检查，`failed`、`unavailable` 或无权访问时停止。若成功探测造成明显的重复传输，可增加只返回就绪状态的接口，将文件传输延迟到用户点击下载时。[现有接口与 PDF 响应](../backend/server.py)

## 账号与数据归属

| 环节 | 本轮约定 |
| --- | --- |
| 登录 | 本机 CLI 开设试用账号，`users` 表保存 Argon2id 密码哈希，`sessions` 表通过 `user_id` 关联账号并保存会话令牌哈希和过期时间。`POST /api/session` 登录，`GET /api/session` 读取当前用户，`DELETE /api/session` 撤销当前会话。会话 Cookie 携带随机令牌，有效期 8 小时，设置 `HttpOnly` 和 `SameSite=Lax`。HTTPS 设置 `Secure`，回环入口支持本机 HTTP。登录校验 `Origin`，登录后的写请求同时校验 `Origin` 与会话对应的 CSRF 令牌。[MDN 会话 Cookie](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/Cookies) |
| 任务与文件 | 服务端从会话取得用户 ID，创建任务时写入所有者。历史先按所有者过滤再排序、取最近记录。状态、局部结果、报告、重试和 PDF 下载均按“当前用户 + 任务 ID”查找。未登录返回 401，他人的任务与不存在的任务均返回 404。持久化文件通过受权接口下载，响应结构只提供用户需要的字段 |
| 浏览器 | 私有缓存键含用户 ID，详情再加任务 ID，例如 `['user', userId, 'analysis', id, 'status']`。退出、会话过期或换号时，通过 `BroadcastChannel` 通知各标签页撤下私有内容、取消请求、关闭 Worker、清空旧缓存。页面恢复可见时重新核对会话再展示。私有响应和 PDF 使用 `Cache-Control: no-store`。行情缓存按股票、周期和天数区分。[MDN 标签页通信](https://developer.mozilla.org/en-US/docs/Web/API/Broadcast_Channel_API) |
| 运维与旧数据 | 规划仅宿主机回环可访问的 `/ops`，承接原来的 A–E 模型配置、全局历史与删除，并供本机运维开设或停用试用账号。运维接口和兼容保留的旧删除接口使用相同的回环校验。个人历史接口始终按本人过滤。没有可靠归属的旧报告只在本机归档 |

PostgreSQL 由 Docker Compose 从固定标签的 `pgvector/pgvector` 镜像启动。数据库使用 Docker 命名卷持久化，端口仅映射到宿主机 `127.0.0.1`，默认 `5432`，可在本机调整。宿主机上的 FastAPI 通过 `DATABASE_URL` 连接。向量扩展在接入检索功能时启用。[Docker 端口映射](https://docs.docker.com/engine/network/port-publishing/) · [Compose 命名卷](https://docs.docker.com/reference/compose-file/volumes/) · [pgvector 镜像](https://github.com/pgvector/pgvector#docker)

PostgreSQL 保存用户、会话、任务归属、进度快照、研究结果、PDF 状态和文件位置。Markdown 原稿和 PDF 写入宿主机的私有报告目录，经 FastAPI 校验权限后提供下载。数据库用版本化迁移管理表结构，备份时配套保存数据库和报告目录，并验证恢复后的报告仍可打开。[PostgreSQL 备份与恢复](https://www.postgresql.org/docs/current/backup-dump.html)

浏览器刷新可恢复正在进行的研究。服务重启后，已完成报告仍可读，遗留的运行中任务标为中断并保留已有结果，允许用户重新发起。创建和重试均由服务端执行每用户及全局并发上限，繁忙时返回可重试的反馈。

终态任务中原本允许重试的维度或综合研判，重启后仍可重试。任务保存初始研究输入、各维度结果及状态，以及启动时的模型配置版本。模型服务地址、模型 ID、API 凭据和汇总模式用 Fernet 加密，密钥由宿主机独立保管。版本撤销或无法读取时提示重新发起研究。 [本机配置与重试约定](../README.md) · [Fernet 文档](https://cryptography.io/en/latest/fernet/)

## 研报向量检索

持久化阶段给每份报告分配稳定的文档 ID，登记所属任务、所有者、股票代码、报告日期、Markdown 文件位置和内容版本。接入 RAG 时从 Markdown 按章节生成片段，在 PostgreSQL 中用 `pgvector` 保存向量，并登记文档 ID、原文章节和向量模型版本，供回答引用和索引重建使用。[pgvector](https://github.com/pgvector/pgvector)

检索查询按当前用户的授权范围过滤，并可按股票代码和报告日期缩小范围。报告更新或删除时，同步更新或移除对应片段。验收用两个账号验证摘要、片段和引用的隔离。先用精确检索建立基线，再用真实研报测量带权限和日期过滤的延迟与召回率，据此选择是否引入 HNSW 或 IVFFlat。[pgvector 索引与过滤](https://github.com/pgvector/pgvector#filtering)

## 本机运行

- **数据库。** 先用 Docker Compose 启动 PostgreSQL，确认健康检查通过后执行迁移，再用现有虚拟环境在宿主机启动 FastAPI。数据库验证覆盖保留命名卷后重建容器、使用独立数据库和目录恢复备份。[Windows 本机启动流程](../AGENTS.md)
- **构建预览。** CI 构建 `frontend/dist`。本机 FastAPI 监听 `127.0.0.1:8100`，为 `/react-preview/` 下已登记的页面提供入口文件，让详情页能直接打开和刷新。带内容哈希的资源可长期缓存，入口 HTML 每次重新验证。`/api/*` 及缺失资源保持自己的 HTTP 状态。
- **开发预览。** 用 Vite 热更新并将普通 `/api` 请求代理到 `127.0.0.1:8100`。会话和 `/ops` 的完整试用从 FastAPI 同源入口进行。报告、图表和首页动效继续按路由或可见区域加载。
- **并发测试。** 观察活跃任务数、启动等待、模型限流和状态请求量。以 2 秒轮询为例，20 个分别查看不同任务的标签页约产生每秒 10 次状态查询。本机测试用受控调度验证每用户和全局并发上限，以及任务结束后的配额释放。

## 迁移顺序与验收

逐阶段实施、验收命令和跨会话进度见 [前端重构实施计划](frontend-migration-plan.md)。

| 步骤 | 可交付成果 | 验收行为 |
| --- | --- | --- |
| 1. 并行建入口 | 本机保留旧首页，React 使用独立 HTML 入口和工作台路由。先迁阶段判断、行情转换、色板和组件 | 现有 Node 测试继续通过。新测试用同一组场景验证状态和行情。K 线保留缩放、滚动、切周期和空数据提示。[行情回归用例](../tests/frontend/test_workbench_chart.cjs) |
| 2. 迁业务流程 | 接通创建、后台进度、局部结果、失败重试、报告、PDF 和历史 | 一条离线浏览器用例从发起研究走到报告。另测刷新恢复、迟到响应、部分成功和 PDF 准备中。将直接匹配旧 HTML 源码的测试逐项换成行为测试 |
| 3. 本机完整试用 | 接入同源会话、按用户持久化、受权下载和本机运维，从 React 预览入口验收 | 双账号验证历史、直达链接和重试隔离。双标签页换号后旧报告撤下。提交响应丢失时只创建一次研究。重启后可读历史、按原配置重试符合条件的失败项。旧页面使用的任务接口执行相同权限校验 |

建议在 `frontend/package.json` 提供一个 `npm run check`，串起类型检查、ESLint、Vitest 行为测试与生产构建。锁文件随代码保存。CI 再运行离线浏览器主流程和后端双账号权限测试。当前两组旧前端回归测试在设计时合计通过 73 项，作为迁移基线。

本机试用时，账号 A 能打开自己的报告直链并下载可读的中文 PDF，账号 B 请求同一下载接口得到 404。实际用 Pandoc 3 与 XeLaTeX 或 Tectonic 排版一份样例，并确认 `/ops` 只接受回环访问。重启验证任务恢复，并在独立的本机目录和数据库验证备份恢复。[PDF 环境说明](../README.md)
