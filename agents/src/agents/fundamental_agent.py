"""
FundamentalAnalysis Agent: Performs fundamental analysis of a stock using ReAct Agent framework.
基本面分析 Agent：使用ReAct Agent框架对股票进行基本面分析
"""
from langgraph.prebuilt import create_react_agent

from src.agents._analyst import run_analyst_agent
from src.tools.mcp_client import get_mcp_tools
from src.utils.agent_config import REACT_RECURSION_LIMIT, REACT_TIMEOUT_SECONDS
from src.utils.chat_model import ChatOpenAI
from src.utils.logging_config import setup_logger
from src.utils.react_execution import run_react
from src.utils.state_definition import AgentState

logger = setup_logger(__name__)


def _build_prompt(company_name: str, stock_code: str, current_time_info: str, current_date: str) -> str:
    return f"""请分析{company_name}（股票代码：{stock_code}）的基本面情况。

当前时间：{current_time_info}
当前日期：{current_date}

请进行以下基本面分析：
1. 获取公司基本信息和行业背景
2. 获取最新财务报表数据（资产负债表、利润表、现金流量表）
3. 分析盈利能力指标（毛利率、净利率、ROE等）
4. 分析成长能力指标（收入增长率、利润增长率等）
5. 分析运营效率指标（应收周转率、存货周转率等）
6. 分析偿债能力指标（资产负债率、流动比率等）
7. 查询历史分红情况
8. 提供基本面综合评估和投资价值分析

**重要限制：**
1. 请专注于财务数据和基本面指标分析，不要使用crawl_news工具获取新闻信息。基本面分析应该基于财务报表、财务指标和公司基本面数据，而不是新闻事件。
2. **获取股价或K线数据时，必须使用不复权价格（adjust_flag="3"）。报告中的股价必须是真实的交易价格。**

请使用可用的工具获取实际数据进行分析，而不是基于假设。如果某些数据无法获取，请尝试使用不同的时间周期或其他工具组合，基于可用信息提供尽可能全面的分析。"""


async def fundamental_agent(state: AgentState) -> AgentState:
    """使用ReAct框架进行基本面分析，直接集成MCP工具。"""
    return await run_analyst_agent(
        state,
        role="fundamental",
        display_name="FundamentalAgent",
        start_message="Starting fundamental analysis using ReAct framework.",
        completion_log="Successfully completed fundamental analysis.",
        completion_message="基本面分析已完成",
        build_prompt=_build_prompt,
        get_mcp_tools_fn=get_mcp_tools,
        create_react_agent_fn=create_react_agent,
        chat_model_cls=ChatOpenAI,
        run_react_fn=run_react,
        recursion_limit=REACT_RECURSION_LIMIT,
        timeout_seconds=REACT_TIMEOUT_SECONDS,
        logger=logger,
    )
