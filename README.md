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
  <a href="#核心功能">核心功能</a>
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

- **输名字就能查**：支持 A 股代码、简称、曾用名和品牌名（如输入“东鹏特饮”自动匹配东鹏饮料）；重名或错字会先列出候选供确认。
- **四维并行写研报**：同时从基本面、技术面、估值、新闻四个维度拉取最新数据并汇总成报告；单路失败可自动或手动重试。
- **行情与历史记录**：内置上证指数、个股历史 K 线，自动保存任务进度与历史报告。
- **在线读 & 一键导出**：支持网页阅读、导出 Markdown，或 1 秒离线生成带封面和目录的 PDF。

## 快速开始

**准备工作**：Python 3.10+、Node.js 22+、Docker，以及一个大模型 API Key（兼容 OpenAI 接口、支持工具调用）。

### 1. 拉取代码并安装依赖

```bash
git clone --branch v3.0 https://github.com/Curzsu/Stock_Agent.git
cd Stock_Agent
python -m venv venv
```

激活虚拟环境（Windows PowerShell：`.\venv\Scripts\Activate.ps1`；Linux/macOS：`source venv/bin/activate`），再执行：

```bash
python -m pip install -r requirements.txt
npm ci --prefix frontend
npm run build --prefix frontend
```

### 2. 填写配置文件

复制 `agents/.env.example` 为 `agents/.env`，填入以下 4 项：

```dotenv
OPENAI_COMPATIBLE_API_KEY=your-api-key
OPENAI_COMPATIBLE_BASE_URL=https://your-provider.example/v1
OPENAI_COMPATIBLE_MODEL=your-model-id
FINEX_MODEL_CONFIG_KEY=your-fernet-key
```

最后一项用于本地加密保存密钥，运行下面命令即可生成（已有密钥请保留）：

```bash
python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"
```

### 3. 启动并生成第一份研报

1. 先打开 Docker。
2. 在项目根目录运行启动命令（或直接运行 [Windows 脚本](scripts/start_server.bat) / [Linux·macOS 脚本](scripts/start_server.sh)）：

```bash
python -m scripts.start_local
```

3. 打开 [管理后台](http://127.0.0.1:8100/ops)，创建你的登录账号。
4. 打开 [FINEX 工作台](http://127.0.0.1:8100/) 登录，输入任意 A 股名称即可生成研报。

## PDF 导出（可选）

网页阅读和 Markdown 导出开箱即用。PDF 导出采用 **Typst**，相较于传统 LaTeX 排版快 **36 倍**：

- **Windows**：`powershell -ExecutionPolicy Bypass -File scripts/setup_pdf.ps1`
- **Linux / macOS**：安装 Pandoc 3、[Typst](https://github.com/typst/typst/releases) 和中文字体（如 Noto Sans CJK SC）

> 字体、排障与样式说明见 [PDF 排版文档](docs/development.md#pdf-排版) 和 [PDF 模板说明](agents/src/utils/pdf_templates/README.md)。

## 目录结构

```text
Stock_Agent/
├── frontend/       网页前端（工作台与管理后台）
├── backend/        后端服务（登录、任务与接口）
├── agents/         AI 分析流程与研报生成
├── mcp-server/     行情、财务与新闻取数工具
├── finex_data/     行情数据底层访问模块
├── scripts/        启动与 PDF 安装脚本
├── tests/          自动化测试
└── docs/           开发、排障与架构文档
```

## 免责声明

本项目仅供学习和研究使用，不构成投资建议。股市有风险，投资需谨慎。
