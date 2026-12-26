"""
ValueAnalysis Agent: Performs valuation analysis of a stock using ReAct Agent framework.
估值分析 Agent：使用ReAct Agent框架对股票进行估值分析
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
    return f"""请分析{company_name}（股票代码：{stock_code}）的估值情况。

当前时间：{current_time_info}
当前日期：{current_date}

请进行以下估值分析：
1. 获取公司基本信息（市值、股价等）
2. 获取并分析主要估值指标（市盈率、市净率、市销率等）
3. 将估值指标与行业平均水平进行对比分析
4. 分析历史估值水平变化趋势
5. 获取并分析股息数据和股息收益率
6. 计算和分析内在价值
7. 提供估值总结和投资建议

**重要限制：**
1. 请专注于估值指标和财务数据分析，不要使用crawl_news工具获取新闻信息。估值分析应该基于财务指标、估值比率和历史数据，而不是新闻事件。
2. **获取股价或K线数据时，必须使用不复权价格（adjust_flag="3"）。报告中的股价必须是真实的交易价格，以便正确计算市盈率、市净率等估值指标。**

请使用可用的工具获取实际数据进行分析，而不是基于假设。如果某些数据无法获取，请尝试使用不同的工具或参数组合，基于可用信息提供尽可能全面的分析。请保持回答简洁，避免冗长的描述性文字"""


async def value_agent(state: AgentState) -> AgentState:
    """使用ReAct框架进行估值分析，直接集成MCP工具。"""
    return await run_analyst_agent(
        state,
        role="value",
        display_name="ValueAgent",
        start_message="Starting valuation analysis using ReAct framework.",
        completion_log="Successfully completed valuation analysis.",
        completion_message="估值分析已完成",
        build_prompt=_build_prompt,
        get_mcp_tools_fn=get_mcp_tools,
        create_react_agent_fn=create_react_agent,
        chat_model_cls=ChatOpenAI,
        run_react_fn=run_react,
        recursion_limit=REACT_RECURSION_LIMIT,
        timeout_seconds=REACT_TIMEOUT_SECONDS,
        logger=logger,
    )
