"""Shared logging, serialized query wrapper, and BaoStock DataFrame helpers."""
import logging
import sys
from pathlib import Path
from typing import Callable, List, Optional

import pandas as pd

from .data_source_interface import DataSourceError, LoginError, NoDataFoundError


def setup_logging(level=logging.INFO):
    """配置应用程序的基本日志记录"""
    logging.basicConfig(
        level=level,
        format='%(asctime)s - %(name)s - %(levelname)s - %(message)s',
        datefmt='%Y-%m-%d %H:%M:%S'
    )


logger = logging.getLogger(__name__)

# Both applications import one runtime and share its OS lease / blacklist state.
_project_root = str(Path(__file__).resolve().parents[2])
if _project_root not in sys.path:
    sys.path.append(_project_root)
from finex_data.baostock_runtime import BaostockDataError, safe_query as _shared_query


def safe_query(query_fn, *args, **kwargs):
    try:
        return _shared_query(query_fn, *args, **kwargs)
    except BaostockDataError as exc:
        raise LoginError(str(exc)) from exc


def fetch_generic_data(
    bs_query_func: Callable,
    data_type_name: str,
    *args,
    **kwargs,
) -> pd.DataFrame:
    """
    通用的数据获取函数，适用于各种 Baostock API 调用。

    参数:
        bs_query_func: Baostock 的具体查询函数
        data_type_name: 数据类型名称，用于日志记录和错误信息
        *args: 传递给查询函数的位置参数
        **kwargs: 传递给查询函数的关键字参数

    返回:
        包含数据的 pandas DataFrame

    异常:
        LoginError: 登录失败
        NoDataFoundError: 未找到数据
        DataSourceError: 数据源错误
    """
    args_log = f" with args={args}" if args else ""
    kwargs_log = f" kwargs={kwargs}" if kwargs else ""
    logger.info(f"Fetching {data_type_name} data{args_log}{kwargs_log}")

    try:
        rs = safe_query(bs_query_func, *args, **kwargs)

        if rs.error_code != '0':
            logger.error(
                f"Baostock API error ({data_type_name}): {rs.error_msg} (code: {rs.error_code})")
            if "no record found" in rs.error_msg.lower() or rs.error_code == '10002':
                raise NoDataFoundError(
                    f"No {data_type_name} data found for the specified criteria. Baostock msg: {rs.error_msg}")
            raise DataSourceError(
                f"Baostock API error fetching {data_type_name} data: {rs.error_msg} (code: {rs.error_code})")

        data_list = []
        while rs.next():
            data_list.append(rs.get_row_data())

        if not data_list:
            logger.warning(
                f"No {data_type_name} data found for the specified criteria (empty result set).")
            raise NoDataFoundError(
                f"No {data_type_name} data found for the specified criteria (empty result set).")

        result_df = pd.DataFrame(data_list, columns=rs.fields)
        logger.info(f"Retrieved {len(result_df)} {data_type_name} records.")
        return result_df

    except (LoginError, NoDataFoundError, DataSourceError, ValueError) as e:
        logger.warning(f"Caught known error fetching {data_type_name} data: {type(e).__name__}")
        raise
    except Exception as e:
        logger.exception(f"Unexpected error fetching {data_type_name} data: {e}")
        raise DataSourceError(f"Unexpected error fetching {data_type_name} data: {e}") from e


def format_fields(fields: Optional[List[str]], default_fields: List[str]) -> str:
    """将字段列表格式化为 Baostock API 所需的逗号分隔字符串。"""
    if fields is None or not fields:
        logger.debug(f"No specific fields requested, using defaults: {default_fields}")
        return ",".join(default_fields)
    if not all(isinstance(f, str) for f in fields):
        raise ValueError("All items in the fields list must be strings.")
    logger.debug(f"Using requested fields: {fields}")
    return ",".join(fields)
