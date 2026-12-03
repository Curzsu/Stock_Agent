# FINEX 轻量 CI 设计

更新于 2026-12-03。

## 设计选择

同一个 CI 工作流在 GitHub 托管的 Ubuntu runner 并行执行前端和后端检查。前端依赖或浏览器测试出错时，后端仍会运行应用和 MCP 回归。`checks` 汇总两组结果，只有两组都成功才通过。

## 触发与执行环境

- 文件：`.github/workflows/ci.yml`。
- 自动触发：`pull_request`，以及 push 到已确认的仓库默认分支 `v2.0`。
- PR 和默认分支推送均运行同一套检查。仓库规则可将 `checks` 设为合并必过项。
- runner 使用 `ubuntu-24.04`，Python 3.10，Node 22；uv 固定版本。MCP 环境也显式选择 Python 3.10。
- 前端与后端作业各有 15 分钟超时。同一 PR 的新提交会取消旧运行。

## 检查内容

| 作业 | 内容 |
| --- | --- |
| `frontend` | 旧版 JavaScript 语法和工作台回归、`npm ci` 锁文件校验、React 类型检查、ESLint、Vitest、生产构建、离线 Chromium 回归 |
| `backend` | Python 语法检查、Pandoc 排版、Docker Compose PostgreSQL 集成测试、MCP 锁定依赖和运行时回归、OpenAPI 前端类型一致性 |
| `checks` | 汇总前端和后端作业的结论 |

前端使用 `npm ci` 安装当前锁文件指定的依赖。更新前端锁文件后，可在没有 `node_modules` 的干净目录用 Linux 上 Node 22 附带的 npm 复跑 `npm ci`，确认跨平台可选依赖记录完整。

后端先跑 Python 回归，再重新生成 OpenAPI 类型并比对提交的 `frontend/src/shared/api/schema.ts`。PostgreSQL 使用与本机部署相同的 Compose 配置，CI 启动临时数据库，并为每组集成测试使用独立 schema。

## 测试如何运行

沿用现有测试，通过一个短 Python 脚本按文件启动 unittest discovery 子进程；每个文件设置 180 秒超时，输出用例结果，任意失败返回非零退出码。使用标准库即可，不建设测试调度框架或额外分类配置文件。

必须分进程：`agents/src` 与 `mcp-server/src` 包名相同，混合收集会产生导入冲突；现有工作流测试也注明同进程运行的 PyO3 限制。

- **应用侧**：根 tests 下的现有离线回归，包括 Agent 失败处理、会话/API 配置、Baostock 并发、行情转换、股票提取、PDF 路径、工作流、MCP 客户端和懒加载测试。`test_end_to_end.py` 已 mock 模型/MCP/PDF，属于这一组。
- **MCP 侧**：`mcp-server/tests/test_date_utils.py`、`mcp-server/tests/test_crawl_news_no_model.py`、`tests/test_mcp_data_fallbacks.py`，使用 MCP 环境执行。
- **运行时检查**：依赖安装完成后执行已有 `tests/test_mcp_runtime.py`，确保其 uv 子进程使用相同、已同步的 MCP 环境，不重新解析或下载依赖。
- **排除诊断脚本**：`tests/test_mcp_direct.py`、`tests/test_langchain_mcp.py`、`mcp-server/test_baostock.py`、`agents/test_extraction.py` 不纳入自动测试发现；这些脚本存在路径、联网或失败只打印的问题，本次不改造它们，也不配置人工运行入口。

根 tests 按文件自动发现，显式排除/路由上述特殊文件；MCP tests 同样自动发现。新增普通测试文件无需修改白名单。每个待测文件必须实际收集到测试，收集为零不能算通过。

离线 Chromium 测试使用本次构建的 React 页面和 mock API，覆盖研究提交流程、报告与 PDF 下载、登录、会话隔离、运维页面和首页交互。

## 保留的基本约束

- 不配置真实 API key，也不复制本机 .env；测试使用假配置和 mock，不消耗模型额度。
- 修正已知 mock 缺口，测试不访问真实模型、行情和新闻服务；不额外建设覆盖所有子进程的网络拦截框架。
- 设置 `PYTHONUTF8=1`、`PYTHONIOENCODING=utf-8`、`TZ=Asia/Shanghai`、`USE_LOCAL_MODEL=api`；runner 捕获输出时显式使用 UTF-8。
- 缓存包下载目录，不缓存整套虚拟环境；缓存键关联依赖文件、Python 和系统。
- 根应用暂沿用 requirements.txt，不把依赖管理迁移或全量锁文件建设作为首版 CI 的前提。依赖下限可能导致版本漂移，这是明确保留的限制；出现依赖兼容问题时固定相关版本。MCP 继续检查现有锁文件一致性。
- 默认 `permissions: contents: read`，checkout 不保留写凭证，Actions 固定完整 commit SHA。不使用 pull_request_target 执行 PR 代码。
- Actions 日志显示每个作业和步骤的结果。Chromium 用例失败时，工作流上传失败用例的 Playwright trace，保留 7 天。

## 接入时的小修正

1. PDF 路径保持主机原生语义；测试分别用 ntpath/posixpath 验证 Windows 与 POSIX 行为，不再把两种路径语义混在一个断言中。
2. 新闻测试补齐文章正文 HTTP 请求 mock，并验证真实解析出的正文内容；不再尝试访问 example.com。
3. 在新建的 Python 3.10 应用环境和独立 locked Python 3.10 MCP 环境逐文件确认回归。原先 Windows 卡顿已定位到沙箱阻止 asyncio 内部 socket，放行该系统调用后验证通过。
4. 根应用的 Baostock 下限与 MCP 对齐为 0.9.3；requirements-test.txt 显式声明 httpx、packaging、支持忽略 .env 的 python-dotenv，并固定 uv 0.8.12。

这些修正限定在让现有离线测试可靠执行所需的范围，不扩展为业务重构。

## 验收

打开 PR 或推送到默认分支后，在 GitHub Actions 查看 `frontend`、`backend` 和 `checks`。前端或后端失败时，`checks` 会报告失败。每次运行在独立 runner 上安装依赖、启动测试数据库，并忽略本机 `.env`。
