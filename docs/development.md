# 开发与排障说明

快速安装与启动见 [项目 README](../README.md)。本页汇总本机运行、账号与模型配置、备份恢复、兼容层、重试机制、本地检查与 API 调用细节。

## 本机运行、账号与模型配置

### 数据库、存储与并发

- **本地 PostgreSQL**：首次运行 `python -m scripts.start_local` 会自动生成 PostgreSQL 密码并写入项目根目录的 `.env`，后续启动沿用。数据库默认监听 `127.0.0.1:5432`，数据保存在 Compose 命名卷中。
  - 如需更改端口，在首次启动前于根目录 `.env` 设置 `POSTGRES_PORT` 与 `POSTGRES_PASSWORD`。
  - 接入旧版已有 Compose 数据卷时，需沿用原 `POSTGRES_PASSWORD` 与自定义的 `COMPOSE_PROJECT_NAME`。
  - 已配置 `DATABASE_URL` 的环境会直接连接指定数据库并执行迁移。请妥善保管本地 `.env` 中的凭据。
- **报告存储与重启恢复**：任务与报告索引保存在 PostgreSQL，Markdown 和 PDF 默认写入 `agents/reports/workbench/<任务ID>/`，可通过 `FINEX_REPORT_DIR` 指定专用持久目录（原有未关联账号的文件可在本机归档中查找）。已完成任务重启后可继续查看；运行中或排队的任务会标记为中断并保留已完成片段。
- **并发上限**：本机使用单个 FastAPI 执行进程。新建任务与维度重试共用并发上限，默认每账号 1 个、全局 3 个，可通过 `FINEX_MAX_USER_TASKS` 和 `FINEX_MAX_ACTIVE_TASKS` 调整。

### 账号与本机运维页

- **账号管理**：点击右上角头像可修改用户名或密码、查看历史报告、确认当前登录到期时间及退出登录。修改用户名或密码需验证当前密码；修改密码后，所有已登录设备需重新登录。直接打开个人历史、任务或报告直链时，登录后会自动跳回原页面。
- **本机运维页（`http://127.0.0.1:8100/ops`）**：以本机回环连接为访问凭据，可创建或停用试用账号、查看各账号任务，并删除已结束的任务及报告。停用账号会立即撤销该账号的全部会话。

### A–E 多档模型配置与密钥管理

- 运维页的 A–E 各对应一套研究配置，每档均可分别设置「四维分析」（需支持工具调用）和「综合研判」并单独测试 API 连接。「综合研判」默认沿用本档四维配置，也可仅更换模型，或独立设置 API Key、Base URL 和 Model。「模型 API 配置」弹窗同样支持编辑。
- 已设置 `USE_LOCAL_MODEL=local` 的环境默认继续使用本地 FinR1，也可为指定档位选择 API 综合模型。
- 每个进程用一个专用线程串行执行 FinR1。单次汇总的 `REACT_TIMEOUT_SECONDS` 包含排队、模型加载和生成。超时或取消后，调用方停止等待，正在加载的模型会在加载完成后跳过生成，已开始的生成会在下一次解码停止检查时退出。运行中的底层计算无法立即中断。
- 页面中的 API 配置仅允许通过本机 `localhost`、`127.0.0.1` 或 `[::1]` 修改；更换 Base URL 时需重新填写对应密钥。五套配置及启用状态保存在本机 `agents/.env` 中，请勿提交该文件。
- 新任务会保存当前档位的两套模型配置快照，重试时使用任务创建时的加密版本。请妥善保管 `FINEX_MODEL_CONFIG_KEY`，并与数据库备份分开存放。
- 在已设置 `DATABASE_URL` 的终端中，可使用以下命令管理模型配置版本：

```bash
python -m backend.accounts list-model-versions
python -m backend.accounts revoke-model-version <版本ID>
```

### 常用环境变量

常用配置在 `agents/.env` 中设置，完整选项见 [`agents/.env.example`](../agents/.env.example)：

| 配置 | 默认值 | 含义 |
| --- | --- | --- |
| `FINEX_MODEL_CONFIG_KEY` | 无（必填） | 用于加密保存任务模型配置的 Fernet 密钥 |
| `REACT_TIMEOUT_SECONDS` | `480` | 每个分析角色的执行总预算（秒），包含模型调用及工具等待 |
| `ANALYSIS_FINAL_RESERVE_SECONDS` | `90` | 总预算内为精简收尾预留的时间（秒），至多占总预算的三分之一 |
| `SUMMARY_MAX_TOKENS` | `12000` | 综合研判输出上限，需符合供应商限制 |
| `LANGSMITH_TRACING` | `false` | 是否启用云端追踪，还需配置密钥及目标工作区/项目（见 [追踪配置说明](langsmith.md)） |
| `PDF_TIMEOUT_SECONDS` | `300` | PDF 排版超时（秒） |
| `FINEX_MAX_USER_TASKS` / `FINEX_MAX_ACTIVE_TASKS` | `1` / `3` | 单账号 / 全局并发研究与重试任务上限 |
| `FINEX_DB_POOL_MIN_SIZE` / `FINEX_DB_POOL_MAX_SIZE` / `FINEX_DB_POOL_TIMEOUT` | `1` / `10` / `10` | PostgreSQL 连接池最小/最大连接数与借用超时（秒） |
| `FINEX_REPORT_DIR` | `agents/reports/workbench` | 报告文件持久化根目录 |

## 本机备份与恢复

用虚拟环境运行 `python -m scripts.start_local`，启动器会启动 PostgreSQL、执行迁移并启动 FastAPI。更新 React 后运行 `npm run build --prefix frontend`，工作台入口为 `http://127.0.0.1:8100/`。[启动流程](../README.md#3-启动并访问)

备份时先停止 FastAPI，确保任务和 PDF 文件在备份期间保持静止。保留 PostgreSQL 命名卷，并同时归档数据库和整个报告目录。默认目录为 `agents/reports/workbench`，如果设置了 `FINEX_REPORT_DIR`，使用该值。保管生成模型配置时使用的 `FINEX_MODEL_CONFIG_KEY`，与归档分开存放。

在项目根目录的 PowerShell 中执行。Compose 会读取项目根目录的 `.env`。示例使用默认数据库名和角色 `finex`。若报告目录配置在 `agents/.env`，将 `$reportRoot` 替换为该目录。

```powershell
New-Item -ItemType Directory -Path '.runtime' -Force | Out-Null
$backupDir = New-Item -ItemType Directory -Path (Join-Path '.runtime' ('backup-' + (Get-Date -Format yyyyMMddHHmmss)))
$reportRoot = if ($env:FINEX_REPORT_DIR) { $env:FINEX_REPORT_DIR } else { 'agents/reports/workbench' }
$container = docker compose ps -q postgres
$dump = Join-Path $backupDir.FullName 'database.dump'
$reports = Join-Path $backupDir.FullName 'reports.tar.gz'
docker compose exec -T postgres pg_dump -U finex --format=custom --file=/tmp/finex-backup.dump finex
docker cp "${container}:/tmp/finex-backup.dump" $dump
tar.exe -czf $reports -C $reportRoot .
```

为恢复演练选一个尚未使用的数据库名和报告目录。每条命令成功后再继续。恢复数据库和报告目录后，将宿主机的 `DATABASE_URL`、`FINEX_REPORT_DIR` 指向恢复目标，并配置与备份对应的模型配置密钥。执行迁移并启动 FastAPI，用原账号检查历史、报告和 PDF，再用第二个账号验证报告归属。

```powershell
$restoreDb = 'finex_restore_test'
$restoreRoot = New-Item -ItemType Directory -Path '.runtime/finex-restore-reports'
docker compose exec -T postgres createdb -U finex $restoreDb
docker cp $dump "${container}:/tmp/finex-restore.dump"
docker compose exec -T postgres pg_restore -U finex --no-owner --single-transaction --exit-on-error --dbname=$restoreDb /tmp/finex-restore.dump
tar.exe -xzf $reports -C $restoreRoot.FullName
```

验证容器重建时，先停止 FastAPI，用 `docker compose up -d --force-recreate --wait postgres` 重建容器并复用命名卷，再启动 FastAPI 检查历史与报告。重启 FastAPI 时，未结束的任务会显示为中断，仍可查看已保存的分阶段结果。

## Gemini 兼容层

Google AI Studio 的 Gemini Key 可配合 Google 的 OpenAI 兼容接口使用：
`https://generativelanguage.googleapis.com/v1beta/openai/`，模型填写账号可用的 Gemini 模型 ID。

四个分析 Agent 使用共享兼容层，在非流式多轮工具调用中原样保留并回传
`extra_content.google.thought_signature`，避免工具执行后提交结果时因缺少签名被拒绝。
兼容层与离线回归基于 `langchain-openai>=1.1.11,<2.0`。

在同一个 FINEX 服务内，四路分析、综合研判和股票纠错按 Gemini 模型共享请求节奏。
`gemini-3.5-flash-lite` 默认每分钟最多发起 15 次请求，其他型号默认只响应服务端限流。
可在 `agents/.env` 中用 `GEMINI_REQUESTS_PER_MINUTE` 指定实际额度，重启后生效。
多进程或其他应用使用同一 Google 项目时，应为它们预留额度。

收到临时 HTTP 429 后，同模型请求共同等待服务端指定的间隔。遇到 503 等临时服务故障或网络中断，
按约 5 秒、10 秒递增退避，服务端要求等待更久时遵守其要求。分析和汇总每轮最多补试两次，
保留已取得的工具结果。股票纠错仍只请求一次。日额度耗尽时直接提示检查配额。
没有有效分析结果时，需要先重试分析师，成功后自动汇总。
手动重试沿用原任务，状态接口的 `idle_ms` 累计记录上次结束到再次启动的间隔，工作台从总耗时中扣除这段时间。

## 首页股票识别

登录后，首页先调用 `POST /api/stocks/resolve`，使用与发起研究相同的会话和 CSRF 请求头。请求体示例为 `{"query":"东朋特饮"}`。识别不会创建研究任务。

| 返回状态 | 首页行为 |
| --- | --- |
| `resolved` | 将唯一匹配的证券简称和代码提交给 `/api/analyze`，例如 `东鹏饮料（605499）` |
| `needs_confirmation` | 显示最多三只候选股票，用户选定后再提交 |
| `not_found`、`unsupported_market` | 保留输入，提示用户核对或改用沪深 A 股代码 |
| HTTP 503 | 区分证券目录故障和模型纠错不可用，允许重新提交 |

启动时读取 `.runtime/a-shares.json`，后台每 24 小时用 BaoStock 刷新在市沪深 A 股。失败时保留旧目录，一小时后重试。首次同步完成前按名称或代码在线查询，此时拼音和模糊匹配范围有限。正式分析仍会向 BaoStock 核验证券身份。

品牌和历史简称在 [stock_extractor.py](../agents/src/utils/stock_extractor.py) 中维护。只有已审核的唯一品牌、可信别名、证券简称和代码可直接匹配。拼音、近似名称和名称代码冲突都需要确认。本地没有候选时，[识别模块](../backend/stock_resolver.py) 将输入发送给当前分析模型一次，仅接受证券库能查到的正式简称。模型不会写入字典，也不提供最终股票代码。

## 分析结果与重试

### 分析内复用与预算

每次研究及单项重试各自创建临时数据上下文，成功结果按工具名及规范化的全部参数缓存；
同一查询在执行中时其他角色共同等待。超时、异常和错误结果不缓存，结束后清理待执行任务。
单个角色停止等待不会取消其他角色仍在使用的查询。LangSmith 的 `data.cache_hit` 和
`data.shared_wait` 可用于核对减少了哪些重复 RPC。

四个角色使用各自工具白名单；综合查询不再自动暴露。每角色默认最多发起 12 个新取数请求，
缓存命中与合并等待不消耗该额度，可用 `ANALYSIS_TOOL_CALL_LIMIT` 调整。
480 秒总预算内默认预留 90 秒收尾（短预算时最多占三分之一），由
`ANALYSIS_FINAL_RESERVE_SECONDS` 调整。取数阶段预算耗尽、递归耗尽或输出 `length` 后，
最多进行一次不带工具的简短生成，复用真实 ToolMessage 资料；完全没有有效资料则明确失败。
压缩生成仍受原总预算及最终文本校验约束，不重新跑取数。模型输出额度继续通过
`LLM_MAX_TOKENS` 配置，需要符合供应商能力。

BaoStock 在实际 `send_msg` 前统计每次 SDK 发包，涵盖登录、登出、重试及分页。
`BAOSTOCK_DAILY_REQUEST_LIMIT` 默认 45000，允许 1–50000；达到 80% 写警告，达到配额停止网络发送。
计数随北京时间自然日滚动，保存在共享状态目录 `request-count.json`，重启不会清零。
计数配置/文件损坏或无法保存时停止访问；既有黑名单熔断与跨进程串行保护保留。
配额只覆盖使用该运行时并共用状态目录的进程；其他机器或应用共用出口时仍需统一调度。

- MCP 普通工具默认 45 秒，`get_stock_analysis` 综合查询默认 180 秒，可通过
  `MCP_TOOL_TIMEOUT_SECONDS` / `MCP_COMPOSITE_TOOL_TIMEOUT_SECONDS` 调整。
  四路分析各自仍受 `REACT_TIMEOUT_SECONDS` 的总预算约束。
- 工具超时作为带工具名和时限的错误返回模型，可改查更小工具、利用已取得资料并标注缺失。
  工具超时不会再被误报为 480 秒分析总超时；真正总超时会显示实际配置值。
- 超时或取消后，在释放工具锁前关闭对应 stdio 会话，再让排队调用按工具名重新连接，
  避免继续使用被慢请求堵住的会话。服务端同步数据工具在线程中执行，协议循环保持可响应。
  BaoStock 的同机跨进程串行保护继续保留；工作线程本身不可强制取消，旧 MCP 进程退出负责清理残留任务。

- 四维分析和综合研判各自在初次运行失败时自动补试一次，到达任务总时限时结束运行；自动重试后仍失败，可手动重试单项分析或综合研判。分析慢或失败时，先检查模型结束原因与工具错误，区分模型生成、数据等待及 PDF 排版。
- 四路分析均无有效结果时停止汇总；部分维度缺失时只汇总成功取得的信息，并标明缺失项。修复前已生成的缺数据报告需重新分析。
- 报告加载失败会自动尝试最多三次，也可手动重新加载。MCP 数据连接失效后，后续分析或单项重试会重建会话。
- `SUMMARY_MAX_TOKENS` 默认为 12000，需符合模型及供应商的限制。遇到 `length` / `max_tokens` 截断时，自动重试一次并压缩正文；两次尝试共用 `REACT_TIMEOUT_SECONDS` 的默认 480 秒预算。
- 每次响应在校验前记录结束原因及供应商提供的 token 用量。仍失败时，可在综合研判卡片点击“重试汇总”，复用已完成的分析。
- 失败的历史卡片也可打开；该能力依赖当前服务进程保留的任务数据。

## PDF 排版

### 独立摘要与报告表达

新报告的摘要先给核心判断，再用六个要点说明支持与反对依据、短期与中长期差异及后续验证项。
无依据时不强行给出目标价或预期收益率。摘要目标为 650–850 个非空白字符，最多 1000 个字符、12 个非空行；
公司、代码、日期与缺失维度由应用补充。结构不完整或超长时，在原有最多两次生成尝试中重写，不截断风险与数据限制。
PDF 会测量摘要高度，无法清晰放入一页时明确报错，不裁切内容。旧报告不自动补写新结论，需重新生成综合报告。

报告展示统一已知财务字段名称，如将 `roeAvg` 显示为“加权平均净资产收益率”，保留 TTM、最近季末和现金流比率分母，
并清理重复标签；旧报告的 PDF 排版也使用该规则。各路分析与汇总减少列表和指标表重复、空泛开场及写作指令残留。
数值、代码、公式和来源链接保持原样，未识别字段不作推测替换。

### 工具与字体

模板固定使用 [Eisvogel 3.5.1](https://github.com/Wandmalfarbe/pandoc-latex-template/releases/tag/v3.5.1)，
随项目分发并保留 BSD-3-Clause 许可证。FINEX 主题独立于上游模板，插画从本地资源加载，生成报告不调用图像模型。
配色、字体样式与内容排版规则见 [PDF 模板说明](../agents/src/utils/pdf_templates/README.md)。

Windows 安装脚本从官方 GitHub 发布页下载 Pandoc 3.13 和 Tectonic 0.17.0，并校验 SHA-256，工具位于项目 `.tools/pdf`。
Tectonic 首次使用需联网下载 LaTeX 包，之后使用本地缓存；报告在本机排版。
使用 TeX Live / MiKTeX 时需具备 XeLaTeX、xeCJK、TikZ、KOMA-Script 等包，详见
[Eisvogel 所需宏包](https://github.com/Wandmalfarbe/pandoc-latex-template#required-latex-packages)。

可在 `agents/.env` 配置工具、中文字体与超时，修改后重启服务：

```dotenv
# 通常无需指定，自动发现项目便携工具和 PATH 中的程序
# PANDOC_PATH=C:/path/to/pandoc.exe
# PDF_LATEX_ENGINE=tectonic
# PDF_CJK_FONT=Noto Sans CJK SC
PDF_TIMEOUT_SECONDS=300
```

默认优先使用 XeLaTeX，找不到时使用 Tectonic。中文正文字体在 Windows 为 Microsoft YaHei，
其他平台为 FandolHei-Regular.otf；自定义字体必须已安装或在 LaTeX 字体库中可用。

重新排版旧 Markdown 不调用模型，旧 PDF 保持原样直到手动生成。
每次生成使用独立临时目录，仅在成功后替换成品。字体缺失、工具缺失或超时会记录失败状态，前端停止等待，不下载半成品。

## BaoStock 连接与黑名单保护

Web 行情/股票校验与 MCP 数据工具共用 `finex_data/baostock_runtime.py`。
同一状态目录下的进程通过操作系统文件锁串行访问，锁覆盖登录、查询、全部分页、登出和关闭连接。
查询结果完整读入内存后再释放连接，避免 Web 闲置连接与 MCP 登录重叠。
每次查询会建立并关闭会话，可能增加耗时；进程退出后系统自动释放锁。

收到 `10001011` 时立即停止重试，将本地暂停记录保存到状态目录的 `blacklist.json`。
暂停期间 Web/MCP 请求直接返回错误，不连接 BaoStock；重启服务也保留该记录。
磁盘写入失败时日志会提示，此时只有当前进程保留暂停保护，需恢复状态目录的可写性。

`BAOSTOCK_BLACKLIST_COOLDOWN_SECONDS` 默认 21600 秒（6 小时），可设置至少 60 秒的有限值。
该期限仅用于本地保护，不能解除官方黑名单，也不代表官方届时一定释放。
到期后的下一个请求才会尝试登录，仍被拒绝则再次暂停；实际释放时间见 [官方黑名单页面](https://www.baostock.com/blacklist)。

默认状态目录为项目根目录下的 `.runtime/baostock`。
同机运行多个项目副本时，需设置相同的绝对路径 `FINEX_BAOSTOCK_STATE_DIR`，并使用相同共享运行时。
项目内的锁无法协调其他机器或外部程序。请勿删除正在使用的 `access.lock`，以免破坏进程间互斥；修改环境变量后重启服务。

## CI 与本地运行时检查

CI 使用 Python 3.10、Node.js 22 和 uv 0.8.12，在 PR 及 `v2.0` 推送后并行运行前端和后端离线检查，无需真实模型密钥。两组均通过时 `checks` 才会通过；浏览器测试失败时可从 GitHub Actions 下载 Playwright trace。完整设计与测试范围见 [CI 设计](ci-design.md)。

在激活的虚拟环境中执行本地检查：

```bash
python -m pip install -r requirements-test.txt
python scripts/run_ci_tests.py app
node --check frontend/workbench.js
node --test tests/frontend/test_workbench.cjs tests/frontend/test_workbench_chart.cjs
npm ci --prefix frontend
npm run check --prefix frontend
npm exec --prefix frontend -- playwright install chromium
npm run test:browser --prefix frontend
uv sync --locked --directory mcp-server --python 3.10
uv run --locked --no-sync --directory mcp-server python ../scripts/run_ci_tests.py mcp
```

改动 FastAPI 请求或响应契约后，从项目根目录刷新前端 OpenAPI 类型。双账号集成测试使用 `FINEX_TEST_DATABASE_URL` 指向的 PostgreSQL，并在独立的临时 schema 中运行：

```bash
python -m scripts.export_openapi .runtime/openapi.json
npm run api:generate --prefix frontend
```

脚本忽略本机 `.env`，按文件启动独立 Python 进程，避免 Agent 与 MCP 都使用 `src` 包名造成冲突。
失败、超时或未收集到测试都会返回失败状态；历史联网诊断脚本不纳入离线回归。

完成上述 MCP 依赖同步后，检查实际运行环境的依赖版本：

```bash
# Linux/macOS
UV_PYTHON=3.10 UV_LOCKED=1 UV_NO_SYNC=1 python scripts/run_ci_tests.py runtime
```

```powershell
# Windows PowerShell
$env:UV_PYTHON = "3.10"
$env:UV_LOCKED = "1"
$env:UV_NO_SYNC = "1"
python scripts/run_ci_tests.py runtime
```

自动检查结果直接查看 Actions 日志。若需阻止失败 PR 合并，在 GitHub 仓库规则中将 `checks` 设为必过检查。

## API 调用说明

启动后可访问 [交互式 API 文档](http://127.0.0.1:8100/docs) 查看完整接口与参数。

调用研究等写接口前，需先通过 `POST /api/session` 发送包含 `username` 与 `password` 的 JSON（并携带与服务入口一致的 `Origin` 请求头），保存响应返回的会话 Cookie 和 `csrf_token`；后续也可通过 `GET /api/session` 再次读取当前会话的 `csrf_token`。发起研究、重试、删除和退出等写请求需同时发送 `Origin` 和 `X-CSRF-Token`：

```http
POST /api/analyze
Origin: http://127.0.0.1:8100
Cookie: finex_session=<session-id>
X-CSRF-Token: <csrf-token>
Idempotency-Key: <unique-submission-id>
Content-Type: application/json

{"query": "比亚迪"}
```

响应返回 `analysis_id`，可通过 `/api/status/{analysis_id}` 查询进度、`/api/result/{analysis_id}` 获取结果，健康检查接口为 `/api/health`。

每次新研究应使用新的 `Idempotency-Key`；如果提交响应丢失，手动重试时沿用同一标识和查询，服务端会返回原任务 ID。并发达到上限时返回 `429`，可稍后重试。
