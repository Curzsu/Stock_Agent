"""
MCP工具的基础工具模块
包含用于调用数据源的共享辅助函数
"""
import logging
from typing import Callable, Optional

from src.data_source_interface import DataSourceError, LoginError, NoDataFoundError
from src.formatting.markdown_formatter import format_df_to_markdown

logger = logging.getLogger(__name__)


def validate_year(year: str) -> Optional[str]:
    """Return an error message if ``year`` is not a 4-digit string."""
    if not year.isdigit() or len(year) != 4:
        logger.warning(f"Invalid year format requested: {year}")
        return f"Error: Invalid year '{year}'. Please provide a 4-digit year."
    return None


def safe_data_source_call(
    tool_name: str,
    data_source_method: Callable,
    data_type_name: str,
    **kwargs
) -> str:
    """通用的安全数据源调用函数，统一处理所有异常和错误情况。"""
    try:
        df = data_source_method(**kwargs)
        logger.info(f"Successfully retrieved {data_type_name} data.")
        return format_df_to_markdown(df)
    except NoDataFoundError as e:
        logger.warning(f"NoDataFoundError: {e}")
        return f"Error: {e}"
    except LoginError as e:
        logger.error(f"LoginError: {e}")
        return f"Error: Could not connect to data source. {e}"
    except DataSourceError as e:
        logger.error(f"DataSourceError: {e}")
        return f"Error: An error occurred while fetching data. {e}"
    except ValueError as e:
        logger.warning(f"ValueError: {e}")
        return f"Error: Invalid input parameter. {e}"
    except Exception as e:
        logger.exception(f"Unexpected Exception processing {tool_name}: {e}")
        return f"Error: An unexpected error occurred: {e}"


def call_financial_data_tool(
    tool_name: str,
    data_source_method: Callable,
    data_type_name: str,
    code: str,
    year: str,
    quarter: int
) -> str:
    """用于减少财务数据工具重复代码的辅助函数。"""
    logger.info(f"Tool '{tool_name}' called for {code}, {year}Q{quarter}")
    year_error = validate_year(year)
    if year_error:
        return year_error
    if not 1 <= quarter <= 4:
        logger.warning(f"Invalid quarter requested: {quarter}")
        return f"Error: Invalid quarter '{quarter}'. Must be between 1 and 4."

    return safe_data_source_call(
        tool_name,
        data_source_method,
        data_type_name,
        code=code,
        year=year,
        quarter=quarter,
    )


def call_macro_data_tool(
    tool_name: str,
    data_source_method: Callable,
    data_type_name: str,
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    **kwargs
) -> str:
    """宏观经济数据工具的辅助函数。"""
    date_range_log = f"from {start_date or 'default'} to {end_date or 'default'}"
    kwargs_log = f", extra_args={kwargs}" if kwargs else ""
    logger.info(f"Tool '{tool_name}' called {date_range_log}{kwargs_log}")

    return safe_data_source_call(
        tool_name,
        data_source_method,
        data_type_name,
        start_date=start_date,
        end_date=end_date,
        **kwargs,
    )


def call_index_constituent_tool(
    tool_name: str,
    data_source_method: Callable,
    index_name: str,
    date: Optional[str] = None
) -> str:
    """指数成分股工具的辅助函数。"""
    logger.info(f"Tool '{tool_name}' called for date={date or 'latest'}")

    return safe_data_source_call(
        tool_name,
        data_source_method,
        index_name,
        date=date,
    )
