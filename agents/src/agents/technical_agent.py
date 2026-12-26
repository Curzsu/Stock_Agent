"""
TechnicalAnalysis Agent: Performs technical analysis of a stock using ReAct Agent framework.
技术分析 Agent：使用ReAct Agent框架对股票进行技术分析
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
    return f"""请分析{company_name}（股票代码：{stock_code}）的技术指标。

当前时间：{current_time_info}
当前日期：{current_date}

请进行以下技术分析：
1. 获取股票基本信息和最新价格
2. 获取历史K线数据（建议获取最近3-6个月的数据）
3. 分析价格趋势和技术形态
4. 分析成交量变化
5. 计算和分析主要技术指标（如移动平均线、MACD、RSI等）
6. 识别支撑位和阻力位
7. 提供技术面总结和短期走势判断

**重要限制：**
1. 请专注于价格数据和技术指标分析，不要使用crawl_news工具获取新闻信息。技术分析应该基于价格走势、成交量和技术指标数据，而不是新闻事件。
2. **获取K线数据时，必须使用不复权价格（adjust_flag="3"），不要使用前复权或后复权价格。报告中的股价必须是真实的交易价格，而非复权调整后的价格。**

请使用可用的工具获取实际数据进行分析，而不是基于假设。"""


async def technical_agent(state: AgentState) -> AgentState:
    """使用ReAct框架进行技术分析，直接集成MCP工具。"""
    return await run_analyst_agent(
        state,
        role="technical",
        display_name="TechnicalAgent",
        start_message="Starting technical analysis using ReAct framework.",
        completion_log="Successfully completed technical analysis.",
        completion_message="技术分析已完成",
        build_prompt=_build_prompt,
        get_mcp_tools_fn=get_mcp_tools,
        create_react_agent_fn=create_react_agent,
        chat_model_cls=ChatOpenAI,
        run_react_fn=run_react,
        recursion_limit=REACT_RECURSION_LIMIT,
        timeout_seconds=REACT_TIMEOUT_SECONDS,
        logger=logger,
    )
