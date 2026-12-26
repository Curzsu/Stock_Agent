"""
NewsAnalysis Agent: Performs news analysis with sentiment and risk assessment using ReAct Agent framework.
新闻分析 Agent：使用ReAct Agent框架进行新闻分析，包含情感分析和风险评估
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
    return f"""请对{company_name}（股票代码：{stock_code}）进行新闻分析。

当前时间：{current_time_info}
当前日期：{current_date}

请进行以下新闻分析：
1. 爬取与{company_name}相关的最新新闻（至少5条）
2. 对每条新闻进行情感分析，评估新闻对公司的情感影响（1-5分：1=负面，2=轻微负面，3=中性，4=正面，5=极正面）
3. 对每条新闻进行风险评估，评估新闻对公司的风险影响（1-5分：1=极低风险，2=低风险，3=中等风险，4=高风险，5=极高风险）
4. 分析新闻对股价的潜在影响
5. 识别关键新闻事件和趋势
6. 提供基于新闻的综合投资建议

请使用可用的工具获取实际新闻数据进行分析，确保情感分析和风险评估的准确性。如果某些新闻无法获取，请基于可用信息提供尽可能全面的分析。"""


async def news_agent(state: AgentState) -> AgentState:
    """使用ReAct框架进行新闻分析，包含情感分析和风险评估，直接集成MCP工具。"""
    return await run_analyst_agent(
        state,
        role="news",
        display_name="NewsAgent",
        start_message="Starting news analysis using ReAct framework.",
        completion_log="Successfully completed news analysis.",
        completion_message="新闻分析已完成",
        build_prompt=_build_prompt,
        get_mcp_tools_fn=get_mcp_tools,
        create_react_agent_fn=create_react_agent,
        chat_model_cls=ChatOpenAI,
        run_react_fn=run_react,
        recursion_limit=REACT_RECURSION_LIMIT,
        timeout_seconds=REACT_TIMEOUT_SECONDS,
        logger=logger,
    )
