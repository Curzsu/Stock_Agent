<p align="center">
  <img src="images-README/finex.svg" width="124" alt="FINEX 微笑标志" />
</p>

<h1 align="center">FINEX</h1>

<p align="center">
  <strong>面向沪深 A 股的 AI 研究工作台</strong>
</p>

<p align="center">
  输入公司名称或股票代码，生成一份涵盖基本面、技术面、估值和新闻的研报。
</p>

<p align="center">
  <img src="images-README/finex-badges.svg" alt="v3.0 分支 · LangGraph · MCP · 支持 Markdown 和 PDF 导出" /><br />
  <a href="https://github.com/Curzsu/Stock_Agent/actions/workflows/ci.yml?query=branch%3Av3.0"><img src="https://img.shields.io/github/actions/workflow/status/Curzsu/Stock_Agent/ci.yml?branch=v3.0&amp;style=flat-square&amp;label=CI&amp;logo=github&amp;labelColor=263538" alt="v3.0 持续集成状态" /></a>
  <a href="https://github.com/Curzsu/Stock_Agent/commits/v3.0/"><img src="https://img.shields.io/github/last-commit/Curzsu/Stock_Agent/v3.0?style=flat-square&amp;labelColor=263538&amp;color=556974" alt="v3.0 最近提交" /></a>
  <a href="https://deepwiki.com/Curzsu/Stock_Agent"><img src="https://img.shields.io/badge/Ask-DeepWiki-1478C8?style=flat-square&amp;labelColor=263538" alt="Ask DeepWiki" /></a>
</p>

<p align="center">
  <a href="#快速开始"><strong>快速开始</strong></a> &nbsp;·&nbsp;
  <a href="#架构设计">架构设计</a> &nbsp;·&nbsp;
  <a href="#界面预览">界面预览</a> &nbsp;·&nbsp;
  <a href="#核心功能">核心功能</a> &nbsp;·&nbsp;
  <a href="#更多文档">文档</a>
</p>

## 架构设计

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="images-README/finex-agent-architecture-dark.svg" />
  <img src="images-README/finex-agent-architecture.svg" width="944" alt="FINEX 多智能体并行架构图：用户 → LangGraph 调度（并行扇出）→ 基本面、技术面、估值、新闻四路 ReAct 子智能体（通过 MCP 数据工具取数）→ 综合研判 Agent（Summarizer）→ Markdown/PDF 综合研报" />
</picture>

### 为什么这样设计？

参照 [Google Cloud Architecture Center 的 Agentic AI 设计模式指南](https://docs.cloud.google.com/architecture/choose-design-pattern-agentic-ai-system?hl=zh-cn)，在设计 FINEX 的编排拓扑时，我们有意识地做出了以下架构权衡：

- **选择「并行 Agent」而非「单 Agent」**：股票研究天然具备多视角、低耦合的特征。将基本面、技术面、估值、新闻拆分为独立子智能体并行执行，既避免了长上下文下的注意力稀释，又将多维分析耗时从串行累加压缩至单路瓶颈。
- **选择「确定性 DAG + ReAct 节点」**：外层由 LangGraph 保证确定性的扇出/汇聚与可观测状态流转，内层由各专家通过 ReAct 自主调用 MCP 工具取数——在 **灵活性** 与 **可控成本 / 延迟** 之间取得平衡。

## 界面预览

<p align="center">
  <a href="images-README/image-20261107115501290.png">
    <img src="images-README/image-20261107115501290.png" width="40%" alt="FINEX 首页，输入公司名称或股票代码" />
  </a>
  <a href="images-README/image-20261107115426958.png">
    <img src="images-README/image-20261107115426958.png" width="40%" alt="上证指数行情与 K 线图" />
  </a>
  <a href="images-README/image-20261102135108623.png">
    <img src="images-README/image-20261102135108623.png" width="15%" alt="中际旭创综合分析报告封面" />
  </a>
</p>

## A 股研究示例

<picture>
  <source media="(prefers-color-scheme: dark) and (max-width: 680px)" srcset="images-README/stock-examples-mobile-dark.png" />
  <source media="(prefers-color-scheme: dark)" srcset="images-README/stock-examples-dark.png" />
  <source media="(max-width: 680px)" srcset="images-README/stock-examples-mobile.png" />
  <img src="images-README/stock-examples.png" width="944" alt="贵州茅台 600519、比亚迪 002594、宁德时代 300750、招商银行 600036、中国平安 601318、美的集团 000333、东方财富 300059" />
</picture>

## 数据源

<picture>
  <source media="(prefers-color-scheme: dark) and (max-width: 680px)" srcset="images-README/data-sources-mobile-dark.png" />
  <source media="(prefers-color-scheme: dark)" srcset="images-README/data-sources-dark.png" />
  <source media="(max-width: 680px)" srcset="images-README/data-sources-mobile.png" />
  <img src="images-README/data-sources.png" width="944" alt="BaoStock 证券宝提供股票与指数行情、上市公司财务指标。通过百度新闻搜索检索公司动态，获取新闻摘要与原文链接。" />
</picture>

## 核心功能

- **股票识别**：支持沪深 A 股代码、简称、历史名称和常用品牌。输入“东鹏特饮”可直接匹配东鹏饮料，错别字和歧义名称会在首页显示候选，确认后才创建任务。
- **四维协作研究**：基本面、技术面、估值、新闻四路并行分析并汇总研报，基于 MCP 行情、财务与新闻工具取数，支持失败自动补试与手动重试。
- **行情与任务管理**：展示上证指数日终行情与个股历史 K 线；任务与报告持久化至 PostgreSQL，支持进度跟踪与历史报告管理。
- **多格式导出**：支持在线阅读、导出 Markdown，以及基于 Pandoc 3 + Typst 本机离线排版生成含独立摘要、目录和中文样式的 PDF。
- **账号与多档模型配置**：内置登录会话与本机运维页（`/ops`），支持管理 A–E 五套「四维分析 + 综合研判」模型组合。
- **可选链路追踪**：按需接入 LangSmith，查看模型调用、token 用量与工具耗时。

## 快速开始

环境要求：Python 3.10+、Node.js 22+、Docker（运行本地 PostgreSQL），以及支持工具调用的 OpenAI 兼容模型接口。

### 1. 安装依赖并构建前端

```bash
git clone --branch v3.0 https://github.com/Curzsu/Stock_Agent.git
cd Stock_Agent
python -m venv venv
```

激活虚拟环境（Windows PowerShell 执行 `.\venv\Scripts\Activate.ps1`，Linux/macOS 执行 `source venv/bin/activate`），然后安装依赖并构建前端：

```bash
python -m pip install -r requirements.txt
npm ci --prefix frontend
npm run build --prefix frontend
```

> 依赖包含 `uv`，首次启动 MCP 数据服务时会自动准备其环境。

### 2. 配置环境变量

将 `agents/.env.example` 复制为 `agents/.env`，填写模型接口与加密密钥 `FINEX_MODEL_CONFIG_KEY`：

```dotenv
OPENAI_COMPATIBLE_API_KEY=your-api-key
OPENAI_COMPATIBLE_BASE_URL=https://your-provider.example/v1
OPENAI_COMPATIBLE_MODEL=your-model-id
USE_LOCAL_MODEL=api
FINEX_MODEL_CONFIG_KEY=your-fernet-key
```

生成 `FINEX_MODEL_CONFIG_KEY`（已有密钥请保留并继续沿用）：

```bash
python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"
```

> 完整配置项见 [`agents/.env.example`](agents/.env.example)，Gemini 兼容方式见 [开发与排障说明](docs/development.md#gemini-兼容层)。

### 3. 启动并访问

先启动 Docker Desktop / Docker Engine，再在已激活虚拟环境的项目根目录运行启动器（自动拉起 PostgreSQL、执行迁移并启动 FastAPI）：

```bash
python -m scripts.start_local
```

也可直接运行 [Windows 启动脚本](scripts/start_server.bat) 或 [Linux/macOS 启动脚本](scripts/start_server.sh)。

首次使用：
1. 打开 [本机运维页](http://127.0.0.1:8100/ops) 创建登录账号（也可在此配置 A–E 多档模型与管理任务）。
2. 打开 [FINEX 工作台](http://127.0.0.1:8100/) 登录并发起研究。

## PDF 导出（可选）

在线阅读和 Markdown 导出无需安装额外工具。PDF 研报生成相比市面上常见的 XeLaTeX / Tectonic 多遍编译方案，采用 Rust 原生的 Typst 进行研报导出，**提速 36 倍！** 无需安装或联网下载 TeX 宏包，单份含封面插画、评级卡、独立目录与财务表格的完整研报在 1 秒内即可本机离线出图。

如需启用 PDF 导出：

- **Windows x64**：运行 `powershell -ExecutionPolicy Bypass -File scripts/setup_pdf.ps1` 自动安装便携版 Pandoc 3 与 Typst 到 `.tools/pdf`。
- **Linux / macOS**：安装 Pandoc 3 与 [Typst](https://github.com/typst/typst/releases)（以及中文字体，如 Noto Sans CJK SC）。

手动重排已有 Markdown：`python scripts/generate_pdf.py "<markdown路径>"`。字体、超时与排障见 [开发与排障说明](docs/development.md#pdf-排版)。

## 目录结构

```text
backend/        FastAPI 接口、账号会话与任务调度
frontend/       React 研究工作台、报告展示与运维页
agents/         LangGraph 分析流程、共享工具与报告生成
mcp-server/     行情、财务与新闻数据工具
finex_data/     BaoStock 跨进程共享访问运行时
scripts/        启动、PDF 安装与检查脚本
tests/          后端与前端回归测试
docs/           开发、排障、CI 与架构说明
```

## 更多文档

- **[开发与排障说明](docs/development.md)**：数据库与备份恢复、账号与多档模型配置、重试与取数保护、PDF 配置、本地测试检查与 API 调用说明
- **[LangSmith 追踪配置](docs/langsmith.md)**：云端追踪、采样与脱敏配置
- **[CI 设计说明](docs/ci-design.md)**：自动化测试与检查范围
- **[React 前端架构](docs/frontend-architecture.md)**：前端模块划分与数据隔离设计
- **[PDF 模板说明](agents/src/utils/pdf_templates/README.md)**：主题样式与资源许可证
- **交互式 API 文档**：启动服务后访问 [http://127.0.0.1:8100/docs](http://127.0.0.1:8100/docs)

## 免责声明

本项目仅供学习和研究使用，不构成投资建议。股市有风险，投资需谨慎。
