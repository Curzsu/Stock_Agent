"""Shared ReAct execution lifecycle for the four analyst agents."""
import logging
import time
from typing import Any, Awaitable, Callable

from langchain_core.messages import HumanMessage

from src.utils.agent_config import LLM_MAX_TOKENS, LLM_TEMPERATURE
from src.utils.agent_output import extract_analysis_text
from src.utils.api_settings import current_api_settings
from src.utils.execution_logger import get_execution_logger
from src.utils.logging_config import ERROR_ICON, SUCCESS_ICON, WAIT_ICON
from src.utils.react_execution import AgentDeadlineExceeded
from src.utils.report_presentation import REPORT_STYLE_GUIDANCE, polish_report_markdown
from src.utils.research_scope import tools_for_role
from src.utils.state_definition import AgentState


async def run_analyst_agent(
    state: AgentState,
    *,
    role: str,
    display_name: str,
    start_message: str,
    completion_log: str,
    completion_message: str,
    build_prompt: Callable[[str, str, str, str], str],
    get_mcp_tools_fn: Callable[[], Awaitable[list[Any]]],
    create_react_agent_fn: Callable[[Any, list[Any]], Any],
    chat_model_cls: Callable[..., Any],
    run_react_fn: Callable[..., Awaitable[Any]],
    recursion_limit: int,
    timeout_seconds: float,
    logger: logging.Logger,
) -> AgentState:
    """Run one analyst ReAct agent and update state, logs, and metadata."""
    agent_name = f"{role}_agent"
    analysis_key = f"{role}_analysis"
    error_key = f"{role}_analysis_error"
    meta_error_key = f"{role}_agent_error"

    logger.info(f"{WAIT_ICON} {display_name}: {start_message}")

    execution_logger = get_execution_logger()
    current_data = state.get("data", {})
    current_messages = state.get("messages", [])
    current_metadata = state.get("metadata", {})
    user_query = current_data.get("query")

    execution_logger.log_agent_start(agent_name, {
        "user_query": user_query,
        "stock_code": current_data.get("stock_code"),
        "company_name": current_data.get("company_name"),
        "input_data_keys": list(current_data.keys()),
    })

    if not user_query:
        logger.error(f"{ERROR_ICON} {display_name}: User query is missing in state data.")
        current_data[error_key] = "User query is missing."
        execution_logger.log_agent_complete(
            agent_name, current_data, 0, False, "User query is missing"
        )
        return {"data": current_data, "messages": current_messages, "metadata": current_metadata}

    agent_start_time = time.time()

    try:
        api_key, base_url, model_name = current_api_settings()
        if not all([api_key, base_url, model_name]):
            logger.error(f"{ERROR_ICON} {display_name}: Missing OpenAI environment variables.")
            current_data[error_key] = "Missing OpenAI environment variables."
            execution_logger.log_agent_complete(
                agent_name, current_data, time.time() - agent_start_time,
                False, "Missing OpenAI environment variables",
            )
            return {"data": current_data, "messages": current_messages, "metadata": current_metadata}

        logger.info(f"{WAIT_ICON} {display_name}: Creating ChatOpenAI with model {model_name}")
        llm = chat_model_cls(
            model=model_name,
            api_key=api_key,
            base_url=base_url,
            temperature=LLM_TEMPERATURE,
            max_tokens=LLM_MAX_TOKENS,
        )

        logger.info(f"{WAIT_ICON} {display_name}: Fetching MCP tools...")
        mcp_tools = tools_for_role(await get_mcp_tools_fn(), role)
        if not mcp_tools:
            logger.error(f"{ERROR_ICON} {display_name}: No MCP tools available.")
            current_data[error_key] = "No MCP tools available."
            execution_logger.log_agent_complete(
                agent_name, current_data, time.time() - agent_start_time,
                False, "No MCP tools available",
            )
            return {"data": current_data, "messages": current_messages, "metadata": current_metadata}

        logger.info(f"{SUCCESS_ICON} {display_name}: Successfully loaded {len(mcp_tools)} tools.")
        logger.info(f"Available tools: {[tool.name for tool in mcp_tools]}")

        logger.info(f"{WAIT_ICON} {display_name}: Creating ReAct agent...")
        agent = create_react_agent_fn(llm, mcp_tools)

        stock_code = current_data.get("stock_code", "Unknown")
        company_name = current_data.get("company_name", "Unknown")
        current_time_info = current_data.get("current_time_info", "未知时间")
        current_date = current_data.get("current_date", "未知日期")

        agent_input = build_prompt(company_name, stock_code, current_time_info, current_date)
        agent_input += "\n\n" + REPORT_STYLE_GUIDANCE
        logger.info(f"Agent input: {agent_input}")

        logger.info(f"{WAIT_ICON} {display_name}: Calling ReAct agent...")
        start_time = time.time()
        input_data = {"messages": [HumanMessage(content=agent_input)]}

        try:
            response = await run_react_fn(
                agent, input_data, recursion_limit=recursion_limit,
                timeout_seconds=timeout_seconds, llm=llm,
            )
        except AgentDeadlineExceeded:
            timeout_msg = f"分析总时限已到（{timeout_seconds:g} 秒）"
            logger.error(f"{ERROR_ICON} {display_name}: {timeout_msg}")
            # P1-4: 失败时只写 error key，不写 analysis key，避免错误文本被当分析结果。
            current_data[error_key] = timeout_msg
            current_metadata[meta_error_key] = "Agent execution timed out"
            execution_logger.log_agent_complete(
                agent_name, current_data, time.time() - agent_start_time, False, timeout_msg
            )
            return {"data": current_data, "messages": current_messages, "metadata": current_metadata}

        execution_time = time.time() - start_time
        logger.info(f"ReAct agent execution completed in {execution_time:.2f} seconds")

        final_output = polish_report_markdown(extract_analysis_text(response))
        logger.info(f"Final extracted analysis length: {len(final_output)} characters")

        banner = display_name.upper()
        try:
            print(f"{banner}: {final_output}")
        except UnicodeEncodeError:
            print(f"{banner}: [Output contains emoji, length: {len(final_output)} chars]")

        model_config = {
            "model": model_name,
            "temperature": LLM_TEMPERATURE,
            "max_tokens": LLM_MAX_TOKENS,
            "api_base": base_url,
        }
        execution_logger.log_llm_interaction(
            agent_name=agent_name,
            interaction_type="react_agent",
            input_messages=[{"role": "user", "content": agent_input}],
            output_content=final_output,
            model_config=model_config,
            execution_time=execution_time,
        )

        logger.info(f"{SUCCESS_ICON} {display_name}: {completion_log}")

        current_data[analysis_key] = final_output
        current_metadata[f"{role}_agent_executed"] = True
        current_metadata[f"{role}_agent_timestamp"] = str(time.time())
        current_metadata[f"{role}_agent_execution_time"] = f"{execution_time:.2f} seconds"

        updated_messages = current_messages + [{"role": "assistant", "content": completion_message}]
        total_execution_time = time.time() - agent_start_time
        execution_logger.log_agent_complete(agent_name, {
            f"{analysis_key}_length": len(final_output),
            "analysis_preview": final_output[:500] if len(final_output) > 500 else final_output,
            "llm_execution_time": execution_time,
            "total_execution_time": total_execution_time,
        }, total_execution_time, True)

        return {
            "data": current_data,
            "messages": updated_messages,
            "metadata": current_metadata,
        }

    except Exception as e:
        logger.error(
            f"{ERROR_ICON} {display_name}: Error in MCP or agent execution: {e}",
            exc_info=True,
        )
        # P1-4: 失败时只写 error key，不写 analysis key（避免错误文本被当分析结果）。
        current_data[error_key] = f"Error in MCP or agent execution: {e}"
        current_metadata[meta_error_key] = str(e)
        execution_logger.log_agent_complete(
            agent_name, current_data, time.time() - agent_start_time, False, str(e)
        )
        return {
            "data": current_data,
            "messages": current_messages,
            "metadata": current_metadata,
        }
