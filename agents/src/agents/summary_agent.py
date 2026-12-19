"""
Summary Agent: Consolidates analyses from other agents into a final report.
汇总 Agent：将其他 Agent的分析结果整合成最终报告
"""
import os
import time
import asyncio
from concurrent.futures import ThreadPoolExecutor
from threading import Event
from datetime import datetime
from pathlib import Path
from typing import Dict, Any
import re
from uuid import uuid4

from src.utils.state_definition import AgentState
from src.utils.logging_config import setup_logger, ERROR_ICON, SUCCESS_ICON, WAIT_ICON
from src.utils.api_settings import current_summary_api_settings, current_summary_mode
from src.utils.execution_logger import get_execution_logger
from src.utils.pdf_converter import start_pdf_generation
from src.utils.agent_config import REACT_TIMEOUT_SECONDS
from src.utils.agent_output import require_analysis_text
from src.utils.summary_generation import generate_summary, summary_max_tokens
from src.utils.report_presentation import REPORT_STYLE_GUIDANCE, polish_report_markdown
from src.utils.executive_summary import (
    EXECUTIVE_SUMMARY_GUIDANCE, add_summary_identity, validate_executive_summary,
)
from dotenv import load_dotenv

# 从.env文件加载环境变量
load_dotenv(override=True)

logger = setup_logger(__name__)

# 工作线程按需启动。超时不会强制终止正在加载的模型，重试必须等它释放显存。
_finr1_executor = ThreadPoolExecutor(max_workers=1, thread_name_prefix="finr1")


def report_filename(prefix: str, timestamp: str) -> str:
    safe_prefix = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "_", prefix)[:45]
    return f"{safe_prefix}_{timestamp}_{uuid4().hex}.md"


def report_directory(state: AgentState) -> Path:
    task_dir = state.get("metadata", {}).get("report_dir")
    root = Path(task_dir) if task_dir else Path(__file__).resolve().parents[2] / "reports"
    return root / "md"


def truncate_report_at_baseline_time(report_content: str, current_time_info: str) -> str:
    """
    使用正则表达式截断报告，在"分析基准时间"那一行之后停止

    注意：此函数只在报告末尾附近查找时间信息，避免误截断开头的标题

    Args:
        report_content: 完整的报告内容
        current_time_info: 当前时间信息

    Returns:
        截断后的报告内容
    """
    # 只在报告末尾20%的内容中查找，避免误截断开头的标题
    search_start = int(len(report_content) * 0.8)
    search_region = report_content[search_start:]

    # 构建多种可能的"分析基准时间"模式
    baseline_patterns = [
        rf'分析基准时间[：:]\s*{re.escape(current_time_info)}',
        rf'分析基准日期[：:]\s*{re.escape(current_time_info.split()[0]) if current_time_info.split() else current_time_info}',
        rf'基准时间[：:]\s*{re.escape(current_time_info)}',
        rf'时间基准[：:]\s*{re.escape(current_time_info)}',
        rf'分析时间[：:]\s*{re.escape(current_time_info)}',
        rf'报告时间[：:]\s*{re.escape(current_time_info)}',
        rf'生成时间[：:]\s*{re.escape(current_time_info)}',
        rf'更新时间[：:]\s*{re.escape(current_time_info)}',
        rf'数据时间[：:]\s*{re.escape(current_time_info)}',
        rf'分析基准[：:]\s*{re.escape(current_time_info)}'
    ]

    # 只在末尾区域尝试匹配各种模式
    for pattern in baseline_patterns:
        match = re.search(pattern, search_region, re.MULTILINE | re.IGNORECASE)
        if match:
            # 找到匹配位置，截断到该行的末尾
            end_pos = match.end()

            # 查找该行的结束位置（换行符）
            line_end = search_region.find('\n', end_pos)
            if line_end == -1:
                # 如果没有换行符，说明是最后一行，直接截断
                truncated_content = report_content[:search_start + end_pos].strip()
            else:
                # 截断到该行结束
                truncated_content = report_content[:search_start + line_end].strip()

            logger.info(f"截断报告在末尾'分析基准时间'行之后")
            return truncated_content

    # 如果没有找到匹配的模式，返回原始内容
    logger.info("未在报告末尾找到'分析基准时间'模式，返回完整报告内容")
    return report_content


def load_finr1_model(model_path="/root/code/Finance/FinR1"):
    """加载FinR1模型"""
    logger.info(f"{WAIT_ICON} Loading FinR1 model from {model_path}...")

    try:
        # 延迟导入：torch/transformers 仅在本地模型路径下需要，避免 API 路径下加载耗时依赖
        import torch
        from transformers import AutoTokenizer, AutoModelForCausalLM

        # 加载tokenizer
        tokenizer = AutoTokenizer.from_pretrained(model_path)

        # 加载模型
        model = AutoModelForCausalLM.from_pretrained(
            model_path,
            torch_dtype=torch.float16,
            device_map="auto",
            trust_remote_code=True
        )
        
        model.eval()
        logger.info(f"{SUCCESS_ICON} FinR1 model loaded successfully")
        return model, tokenizer
    
    except Exception as e:
        logger.error(f"{ERROR_ICON} Failed to load FinR1 model: {e}")
        raise e


def generate_report_with_finr1(model, tokenizer, prompt, max_new_tokens=5000, *, cancel_event=None):
    """使用FinR1模型生成报告"""

    try:
        # 延迟导入：与 load_finr1_model 一致，仅在本地模型路径下需要
        import torch

        # 编码输入
        inputs = tokenizer(prompt, return_tensors="pt", truncation=True, max_length=4096)
        inputs = {k: v.to(model.device) for k, v in inputs.items()}

        def should_stop(input_ids, scores, **kwargs):
            return cancel_event.is_set()
        
        # 生成预测
        with torch.no_grad():
            outputs = model.generate(
                **inputs,
                stopping_criteria=[should_stop] if cancel_event is not None else None,
                max_new_tokens=max_new_tokens,
                do_sample=True,
                temperature=0.3,
                pad_token_id=tokenizer.eos_token_id,
                eos_token_id=tokenizer.eos_token_id
            )
        
        # 解码输出
        generated_text = tokenizer.decode(outputs[0], skip_special_tokens=True)
        
        # 提取生成的报告部分（移除输入提示）
        # 方法1：尝试通过字符串匹配移除输入提示
        if prompt in generated_text:
            report = generated_text[len(prompt):].strip()
        else:
            # 方法2：如果字符串匹配失败，尝试通过token长度来提取
            input_length = len(tokenizer.encode(prompt, return_tensors="pt")[0])
            output_length = len(outputs[0])
            
            if output_length > input_length:
                # 只保留新生成的部分
                new_tokens = outputs[0][input_length:]
                report = tokenizer.decode(new_tokens, skip_special_tokens=True).strip()
            else:
                # 如果无法确定，返回完整文本但尝试清理
                report = generated_text.strip()
        
        return report
    
    except Exception as e:
        logger.error(f"{ERROR_ICON} Error generating report with FinR1: {e}")
        raise e


def _run_finr1(prompt: str, cancel_event: Event) -> str:
    model, tokenizer = load_finr1_model()
    if cancel_event.is_set():
        # 加载期间调用方已超时或取消，跳过生成。
        raise asyncio.CancelledError
    return generate_report_with_finr1(model, tokenizer, prompt, cancel_event=cancel_event)


async def _generate_local_report(prompt: str) -> str:
    cancel_event = Event()
    future = asyncio.get_running_loop().run_in_executor(_finr1_executor, _run_finr1, prompt, cancel_event)
    try:
        return await asyncio.wait_for(future, timeout=REACT_TIMEOUT_SECONDS)
    except asyncio.TimeoutError as exc:
        raise TimeoutError(f"本地 FinR1 汇总超时（{REACT_TIMEOUT_SECONDS:g} 秒）") from exc
    finally:
        cancel_event.set()


def get_model_choice():
    """获取模型选择，默认选择API"""
    # 可以通过环境变量控制模型选择
    model_choice = current_summary_mode()
    return model_choice


async def summary_agent(state: AgentState) -> Dict[str, Any]:
    """
    整合基本面、技术面和估值分析的结果
    使用LLM生成最终的综合性报告
    """
    logger.info(f"{WAIT_ICON} SummaryAgent: Starting to consolidate analyses.")

    # 获取执行日志记录器，用于记录 Agent的执行过程
    execution_logger = get_execution_logger()
    agent_name = "summary_agent"

    # 从状态中提取当前数据、消息和用户查询
    current_data = dict(state.get("data", {}))
    for key in ("summary_error", "final_report", "report_path", "pdf_path"):
        current_data.pop(key, None)
    messages = state.get("messages", [])
    user_query = current_data.get("query", "")

    # 记录 Agent开始执行，包含可用的分析类型
    execution_logger.log_agent_start(agent_name, {
        "user_query": user_query,
        "available_analyses": {
            "fundamental": "fundamental_analysis" in current_data,
            "technical": "technical_analysis" in current_data,
            "value": "value_analysis" in current_data,
            "news": "news_analysis" in current_data
        },
        "input_data_keys": list(current_data.keys())
    })

    # 记录 Agent开始时间，用于计算执行时长
    agent_start_time = time.time()

    available = {}
    for dimension in ("fundamental", "technical", "value", "news"):
        key = f"{dimension}_analysis"
        if current_data.get(f"{key}_error"):
            continue
        try:
            text = require_analysis_text(current_data.get(key))
        except ValueError:
            continue
        available[key] = text
    if not available:
        error = "四路分析均未获得有效结果，已停止生成汇总报告。请先重试分析，不能基于常识推演代替真实数据。"
        current_data["summary_error"] = error
        execution_logger.log_agent_complete(agent_name, current_data, time.time() - agent_start_time, False, error)
        return {"data": current_data, "messages": messages}

    # 获取之前 Agent的分析结果
    fundamental_analysis = available.get("fundamental_analysis", "Not available")
    technical_analysis = available.get("technical_analysis", "Not available")
    value_analysis = available.get("value_analysis", "Not available")
    news_analysis = available.get("news_analysis", "Not available")

    unavailable = [name for name in ("fundamental", "technical", "value", "news")
                   if f"{name}_analysis" not in available]

    # 基本股票标识信息
    stock_code = current_data.get("stock_code", "Unknown Stock")
    company_name = current_data.get("company_name", "Unknown Company")

    try:
        # 获取模型选择
        model_choice = get_model_choice()
        logger.info(f"{WAIT_ICON} SummaryAgent: Using model choice: {model_choice}")

        # 获取当前时间信息，用于报告中的时间标注
        current_time_info = current_data.get("current_time_info", "未知时间")
        current_date = current_data.get("current_date", "未知日期")

        # 准备汇总的系统提示词
        system_prompt = f"""
        你是一个专业金融分析师，负责创建全面、深入的股票分析报告。
        
        **重要时间信息：当前实际时间是 {current_time_info}**
        **分析基准日期：{current_date}**
        
        这是真实的当前时间，不是你的训练数据截止时间。请在生成报告时：
        - 基于实际当前时间来判断数据的时效性
        - 正确标注"最新"、"近期"、"历史"等时间概念
        - 在报告中明确标注分析的时间基准点为：{current_date}
        - 所有时间相关的描述都要基于这个实际日期
        
        你的任务是综合四种不同的分析结果：
        1. 基本面分析 - 关注财务报表、商业模式和公司基本面
        2. 技术分析 - 关注价格趋势、交易量模式和技术指标
        3. 估值分析 - 关注估值指标和相对价值
        4. 新闻分析 - 关注市场情绪、重要事件和媒体报道对股价的影响

        请创建一份结构清晰、内容连贯的报告，整合所有四种分析的见解。
        只依据下方成功取得的分析及其数据生成结论。缺失的维度明确标注“数据缺失”，
        不得用常态认知、训练记忆或通用财务逻辑推演补齐，不得编造价格、指标或目标价。

        **严格遵循以下报告格式和结构：**
        
        # [公司名称]([股票代码]) 综合分析报告
        
        ## 摘要
        {EXECUTIVE_SUMMARY_GUIDANCE}
        
        ## 公司概况
        [简要介绍公司的业务、行业地位、主要产品或服务]
        
        ## 基本面分析
        [详细分析公司财务状况、盈利能力、成长性、资产负债情况等]
        
        ## 技术分析
        [详细分析价格趋势、技术指标、支撑位和阻力位、交易量等]
        
        ## 估值分析
        [详细分析估值指标、与行业平均水平比较、历史估值水平、股息收益率等]
        
        ## 新闻分析
        [详细分析市场情绪、重要新闻事件、媒体报道、分析师评级变化等对股价的影响]
        
        ## 综合评估
        [分析不同分析方法之间的一致点和分歧点，提供更全面的投资视角]
        
        ## 风险因素
        [详细分析潜在的风险因素，包括市场风险、行业风险、公司特定风险等]
        
        ## 投资建议
        第一行使用「- **预期超额涨跌幅：** +8.5%」的格式，示例数字须替换为实际测算结果。
        该值取未来 6 至 12 个月内同一目标期限下，个股预期股价涨跌幅减去沪深 300 指数预期涨跌幅。
        后续写清测算期限和两项估算的依据；缺少任一依据时填「无法估算」，不编造数字。
        PDF 将据此分档：买入（≥20%）、增持（≥5% 且 <20%）、持有（>-10% 且 <5%）、卖出（≤-10%）。
        [写清配置/观察思路、成立条件、期限与适用人群；有测算依据才写目标价，无依据时直接说明无法判断，不单列空的目标价栏]
        
        ## 附录：数据来源与限制
        [说明数据来源，以及分析过程中遇到的任何数据限制或缺失]

        输出必须是有效的Markdown格式，使用适当的标题、项目符号和格式。
        正文排版要求：
        - 重要指标、金融术语及对应关键数值使用 **加粗**，例如 **ROE** 为 **6.75%**；
          仅强调关键内容，不要整段加粗，也不要把日期、来源或所有数字都加粗。
        - 摘要按上面的专门要求生成，一段结论引用加六个要点与数据边界；后续排版要求只适用于正文。
        - 正文需要横向对比且有量化数据时，可以用“指标 | 数值 | 解读”表格展示3至5项关键指标；
          无可靠数据时明确说明缺失，不为了排版编造指标、评分或目标价。
        - 基本面、估值和投资建议优先使用具体主题命名的有标签列表，例如“- **主流估值指标：** 数据与解读”，
          标签直接写主题，不加“观察项”等重复前缀；
          技术面与新闻使用简短要点，风险因素使用有序列表；避免连续长段落。
        - 每个章节选择适合内容的形式，表格与正文不要重复同一组数据；来源与时间基准保留。
        {REPORT_STYLE_GUIDANCE}
        - 摘要保留独立阅读所需的信息；综合评估只解释各维度的重要分歧及其原因，不重抄摘要；
          投资建议聚焦判断成立的条件与后续行动，不再重述一遍公司优势。
        - 跨章节复核公司资产/业务数量、数据日期与口径，以及判断的轻重程度；
          材料有冲突时指出冲突并降低结论确定性，不在摘要和正文里各选一种说法。
        不要包含任何代码块标记，如```markdown或```，直接输出纯Markdown内容。
        
        使用专业的金融语言，但保持可读性。报告应该全面且深入，包含足够的细节和数据支持，
        同时聚焦于最重要的见解，帮助投资者做出决策。
        
        **重要提醒：**
        - 请在报告末尾明确标注分析基准时间：{current_time_info}
        - 基于这个实际时间来判断所有数据的时效性
        - 避免使用模糊的时间概念，要基于实际当前时间进行判断
        - 严格按照上述格式和结构生成报告，确保每个章节都有实质性内容
        
        如果某些分析数据不完整或有错误，请在报告中明确说明，并尽可能基于可用信息提供有价值的分析。
        """

        # 准备汇总提示词
        user_prompt = f"""
        Please create a comprehensive analysis report for {company_name} ({stock_code}) based on the following analyses.
        
        Original user query: {user_query}
        
        FUNDAMENTAL ANALYSIS:
        {fundamental_analysis}
        
        TECHNICAL ANALYSIS:
        {technical_analysis}
        
        VALUE ANALYSIS:
        {value_analysis}
        
        NEWS ANALYSIS:
        {news_analysis}
        
        {"UNAVAILABLE ANALYSES: " + ", ".join(unavailable) if unavailable else ""}
        
        IMPORTANT: Your output MUST be in valid Markdown format with proper headings, bullet points, 
        and formatting. Include a clear recommendation section at the end.
        
        DO NOT include any code block markers like ```markdown or ``` in your output.
        Just write pure Markdown content directly.
        """

        # 根据模型选择决定使用哪种方式生成报告
        if model_choice == "local":
            # 使用本地FinR1模型
            logger.info(f"{WAIT_ICON} SummaryAgent: Using local FinR1 model...")
            
            # 记录模型配置信息
            model_config = {
                "model": "FinR1",
                "temperature": 0.3,
                "max_tokens": 5000,
                "model_path": "/root/code/Finance/FinR1"
            }

            # 组合完整的提示词
            full_prompt = f"{system_prompt}\n\n{user_prompt}"

            # 记录LLM交互开始时间
            llm_start_time = time.time()

            # 使用FinR1模型生成最终报告
            final_report = await _generate_local_report(full_prompt)

            # 记录LLM交互执行时间
            llm_execution_time = time.time() - llm_start_time

        else:
            # 默认使用API接口
            logger.info(f"{WAIT_ICON} SummaryAgent: Using OpenAI API...")
            
            # 创建OpenAI模型（使用直接API调用，而不是ReAct框架进行汇总）
            api_key, base_url, model_name = current_summary_api_settings()

            # 验证必要的环境变量是否存在
            if not all([api_key, base_url, model_name]):
                logger.error(
                    f"{ERROR_ICON} SummaryAgent: Missing OpenAI environment variables.")
                current_data["summary_error"] = "Missing OpenAI environment variables."

                # 记录 Agent执行失败
                execution_logger.log_agent_complete(agent_name, current_data, time.time(
                ) - agent_start_time, False, "Missing OpenAI environment variables")

                return {"data": current_data, "messages": messages}

            # 记录模型配置信息
            model_config = {
                "model": model_name,
                "temperature": 0.3,
                "max_tokens": summary_max_tokens(),
                "api_base": base_url
            }

            # 准备汇总提示词消息列表
            summary_prompt_messages = [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt}
            ]

            # 使用ChatOpenAI模型
            # 延迟导入：langchain_openai 会拉起 torch/transformers（约 12s），
            # 仅在走 API 路径时才需要，避免模块导入阶段就加载重依赖
            from src.utils.chat_model import ChatOpenAI
            logger.info(f"{WAIT_ICON} SummaryAgent: Creating ChatOpenAI with model {model_name}")
            llm = ChatOpenAI(
                model=model_name,
                api_key=api_key,
                base_url=base_url,
                temperature=0.3,  # 保持一致性和稳定性
                max_tokens=model_config["max_tokens"]
            )

            # 记录LLM交互开始时间
            llm_start_time = time.time()

            # 调用LLM生成最终报告
            # 用 asyncio.wait_for 加超时（与 4 个分析 Agent 一致），防止 LLM API
            # 挂起/连接被丢弃时永久等待。超时后抛 TimeoutError，由下方 except
            # 分支降级生成错误报告，保证工作流能正常结束而非永久卡住。
            final_report = await asyncio.wait_for(
                generate_summary(llm, summary_prompt_messages, execution_logger, model_config),
                timeout=REACT_TIMEOUT_SECONDS
            )

            # 记录LLM交互执行时间
            llm_execution_time = time.time() - llm_start_time

        # 记录LLM交互详情，用于后续分析和优化
        if model_choice == "local":
            execution_logger.log_llm_interaction(
                agent_name=agent_name,
                interaction_type="summary_generation",
                input_messages=[{"role": "system", "content": system_prompt}, {"role": "user", "content": user_prompt}],
                output_content=final_report,
                model_config=model_config,
                execution_time=llm_execution_time
            )

        # 移除任何可能出现的markdown代码块标记
        final_report = final_report.replace(
            "```markdown", "").replace("```", "").strip()
        
        # 使用正则表达式截断"分析基准时间"那一行之后的内容
        final_report = truncate_report_at_baseline_time(final_report, current_time_info)
        final_report = polish_report_markdown(require_analysis_text(final_report))
        validate_executive_summary(final_report)
        missing_dimensions = tuple(
            label for key, label in (
                ("fundamental", "基本面"), ("technical", "技术面"),
                ("value", "估值面"), ("news", "新闻面"),
            ) if f"{key}_analysis" not in available
        )
        final_report = add_summary_identity(final_report, company_name, stock_code, current_date, missing_dimensions)

        # 在一级标题后插入 [TOC] 目录
        final_report = re.sub(r'^(#[^#].*)$', r'\1\n\n[TOC]', final_report, count=1, flags=re.MULTILINE)

        logger.info(
            f"{SUCCESS_ICON} SummaryAgent: Final report generated for {company_name} ({stock_code}).")
        logger.debug(f"Final report preview: {final_report[:300]}...")

        # 将报告保存到Markdown文件
        timestamp = datetime.now().strftime("%Y%m%d_%H%M%S_%f")

        # 处理公司名称和股票代码，确保文件名有意义
        if stock_code == "Unknown Stock" or stock_code == "Extracted from analysis":
            # 从用户查询中提取更有意义的名称
            query_based_name = user_query.replace(
                " ", "_").replace("分析", "").strip()
            if not query_based_name:
                query_based_name = "financial_analysis"
            safe_file_prefix = f"report_{query_based_name}"
        else:
            # 正常情况下使用公司名称和股票代码
            safe_company_name = company_name.replace(" ", "_").replace(".", "")
            if safe_company_name == "Unknown_Company" or safe_company_name == "Extracted_from_analysis":
                safe_company_name = user_query.replace(
                    " ", "_").replace("分析", "").strip()
                if not safe_company_name:
                    safe_company_name = "company"

            # 清理股票代码（移除可能的前缀）
            clean_stock_code = stock_code.replace("sh.", "").replace("sz.", "")
            safe_file_prefix = f"report_{safe_company_name}_{clean_stock_code}"

        filename = report_filename(safe_file_prefix, timestamp)

        # 确保reports/md目录存在
        reports_dir = report_directory(state)
        os.makedirs(reports_dir, exist_ok=True)

        report_path = os.path.join(reports_dir, filename)

        # 将报告写入文件
        with open(report_path, "w", encoding="utf-8") as f:
            f.write(final_report)

        logger.info(
            f"{SUCCESS_ICON} SummaryAgent: Report saved to {report_path}")

        # 返回更新后的状态，包含最终报告
        current_data["final_report"] = final_report
        current_data["report_path"] = report_path
        current_data["pdf_path"] = None  # PDF not ready yet, generated in background

        # Fire-and-forget: generate PDF in background without blocking
        # Clean stock code for PDF cover page
        clean_code_for_pdf = stock_code.replace("sh.", "").replace("sz.", "") if stock_code else ""
        try:
            start_pdf_generation(
                md_path=report_path,
                state_data=current_data,
                company_name=company_name if company_name != "Unknown Company" else "",
                stock_code=clean_code_for_pdf,
                analysis_date=current_data.get("current_date", "")
            )
            logger.info(f"{WAIT_ICON} SummaryAgent: PDF generation started in background for {report_path}")
        except Exception as pdf_task_error:
            # Never let PDF task creation crash the main agent
            logger.error(f"{ERROR_ICON} SummaryAgent: Failed to create PDF background task: {pdf_task_error}")
            current_data["pdf_path"] = None

        # 记录 Agent执行成功
        total_execution_time = time.time() - agent_start_time
        execution_logger.log_agent_complete(agent_name, {
            "final_report_length": len(final_report),
            "report_path": report_path,
            "report_preview": final_report,
            "llm_execution_time": llm_execution_time,
            "total_execution_time": total_execution_time
        }, total_execution_time, True)

        return {"data": current_data, "messages": messages}

    except Exception as e:
        logger.error(
            f"{ERROR_ICON} SummaryAgent: Error generating final report: {e}", exc_info=True)
        current_data["summary_error"] = f"Error generating final report: {e}"

        if not state.get("metadata", {}).get("write_error_report", True):
            execution_logger.log_agent_complete(
                agent_name, current_data, time.time() - agent_start_time, False, str(e))
            return {"data": current_data, "messages": messages}

        # 即使出现错误也创建最小化的报告
        error_report = f"""
        # Analysis Report for {company_name} ({stock_code})
        
        **Report generation failed.** See the local service log for details.
        
        ## Available Analysis Fragments:
        
        - Fundamental Analysis: {"Available" if fundamental_analysis != "Not available" else "Not available"}
        - Technical Analysis: {"Available" if technical_analysis != "Not available" else "Not available"}
        - Value Analysis: {"Available" if value_analysis != "Not available" else "Not available"}
        - News Analysis: {"Available" if news_analysis != "Not available" else "Not available"}
        
        Please review the individual analyses directly for more information.
        """
        current_data["final_report"] = error_report

        # 也将错误报告保存到文件
        timestamp = datetime.now().strftime("%Y%m%d_%H%M%S_%f")

        # 处理公司名称和股票代码，确保文件名有意义
        if stock_code == "Unknown Stock" or stock_code == "Extracted from analysis":
            # 从用户查询中提取更有意义的名称
            query_based_name = user_query.replace(
                " ", "_").replace("分析", "").strip()
            if not query_based_name:
                query_based_name = "financial_analysis"
            safe_file_prefix = f"error_report_{query_based_name}"
        else:
            # 正常情况下使用公司名称和股票代码
            safe_company_name = company_name.replace(" ", "_").replace(".", "")
            if safe_company_name == "Unknown_Company" or safe_company_name == "Extracted_from_analysis":
                safe_company_name = user_query.replace(
                    " ", "_").replace("分析", "").strip()
                if not safe_company_name:
                    safe_company_name = "company"

            # 清理股票代码（移除可能的前缀）
            clean_stock_code = stock_code.replace("sh.", "").replace("sz.", "")
            safe_file_prefix = f"error_report_{safe_company_name}_{clean_stock_code}"

        filename = report_filename(safe_file_prefix, timestamp)

        # 确保reports/md目录存在
        reports_dir = report_directory(state)
        os.makedirs(reports_dir, exist_ok=True)

        report_path = os.path.join(reports_dir, filename)

        # 将错误报告写入文件
        with open(report_path, "w", encoding="utf-8") as f:
            f.write(error_report)

        logger.info(
            f"{ERROR_ICON} SummaryAgent: Error report saved to {report_path}")
        current_data["report_path"] = report_path

        # 记录 Agent执行失败
        execution_logger.log_agent_complete(
            agent_name, current_data, time.time() - agent_start_time, False, str(e))

        return {"data": current_data, "messages": messages}


# 本地测试函数
async def test_summary_agent():
    """汇总 Agent的测试函数"""
    from src.utils.state_definition import AgentState

    # 用于测试的示例状态，包含模拟分析结果
    test_state = AgentState(
        messages=[],
        data={
            "query": "分析嘉友国际",
            "stock_code": "603871",
            "company_name": "嘉友国际",
            "fundamental_analysis": "嘉友国际基本面分析：公司主营业务为跨境物流、供应链贸易以及供应链增值服务。财务状况良好，负债率较低，现金流充裕。近年来业绩稳步增长，毛利率保持在行业较高水平。",
            "technical_analysis": "嘉友国际技术分析：短期内股价处于上升通道，突破了200日均线。RSI指标显示股票尚未达到超买区域。MACD指标呈现多头形态，成交量有所放大，支持价格继续上行。",
            "value_analysis": "嘉友国际估值分析：当前市盈率为15倍，低于行业平均水平。市净率为1.8倍，处于合理区间。与同行业公司相比，嘉友国际的估值较为合理，具有一定的投资价值。",
            "news_analysis": "嘉友国际新闻分析：近期公司发布了2023年业绩预告，预计净利润同比增长15-25%，超出市场预期。同时，公司宣布与多家国际物流巨头达成战略合作，市场反应积极。分析师普遍上调了目标价，市场情绪偏向乐观。"
        },
        metadata={}
    )

    # 运行 Agent并输出结果
    result = await summary_agent(test_state)
    print("Summary Report:")
    print(result.get("data", {}).get("final_report", "No report generated"))
    print(
        f"Report saved to: {result.get('data', {}).get('report_path', 'Not saved')}")

    return result

if __name__ == "__main__":
    import asyncio
    asyncio.run(test_summary_agent())
