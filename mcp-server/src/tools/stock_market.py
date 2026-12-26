"""
股票市场数据工具，用于MCP服务器
"""
import logging
from typing import List, Optional

from mcp.server.fastmcp import FastMCP
from src.baostock_data_source import BaostockDataSource
from src.tools.base import safe_data_source_call, validate_year

logger = logging.getLogger(__name__)


def register_stock_market_tools(app: FastMCP, active_data_source: BaostockDataSource):
    """向MCP应用注册股票市场数据工具。"""

    @app.tool()
    def get_historical_k_data(
        code: str,
        start_date: str,
        end_date: str,
        frequency: str = "d",
        adjust_flag: str = "3",
        fields: Optional[List[str]] = None,
    ) -> str:
        """
        获取中国A股股票的历史K线（OHLCV）数据

        参数:
            code: Baostock格式的股票代码（例如：'sh.600000', 'sz.000001'）
            start_date: 开始日期，格式为'YYYY-MM-DD'
            end_date: 结束日期，格式为'YYYY-MM-DD'
            frequency: 数据频率。有效选项（来自Baostock）：
                         'd': 日线
                         'w': 周线
                         'm': 月线
                         '5': 5分钟
                         '15': 15分钟
                         '30': 30分钟
                         '60': 60分钟
                       默认为'd'
            adjust_flag: 价格/成交量调整标志。有效选项（来自Baostock）：
                           '1': 前复权（历史价格已调整，不等于真实交易价格）
                           '2': 后复权
                           '3': 不复权（真实的交易价格）- **推荐用于分析报告**
                         默认为'3'（不复权）
                         **重要提示：如需获取真实股价用于分析报告，请使用默认值'3'（不复权），
                         不要使用前复权价格，否则会导致股价与实际交易价格不符。**
            fields: 可选的具体数据字段列表（必须是有效的Baostock字段）
                    如果为None或空，将使用默认字段（例如：date, code, open, high, low, close, volume, amount, pctChg）

        返回:
            包含K线数据表的Markdown格式字符串，或错误消息
            如果结果集太大，表格可能会被截断
        """
        logger.info(
            f"Tool 'get_historical_k_data' called for {code} ({start_date}-{end_date}, freq={frequency}, adj={adjust_flag}, fields={fields})")

        valid_freqs = ['d', 'w', 'm', '5', '15', '30', '60']
        valid_adjusts = ['1', '2', '3']
        if frequency not in valid_freqs:
            logger.warning(f"Invalid frequency requested: {frequency}")
            return f"Error: Invalid frequency '{frequency}'. Valid options are: {valid_freqs}"
        if adjust_flag not in valid_adjusts:
            logger.warning(f"Invalid adjust_flag requested: {adjust_flag}")
            return f"Error: Invalid adjust_flag '{adjust_flag}'. Valid options are: {valid_adjusts}"

        return safe_data_source_call(
            "get_historical_k_data",
            active_data_source.get_historical_k_data,
            "K线",
            code=code,
            start_date=start_date,
            end_date=end_date,
            frequency=frequency,
            adjust_flag=adjust_flag,
            fields=fields,
        )

    @app.tool()
    def get_stock_basic_info(code: str, fields: Optional[List[str]] = None) -> str:
        """
        获取给定中国A股股票的基本信息

        参数:
            code: Baostock格式的股票代码（例如：'sh.600000', 'sz.000001'）
            fields: 可选列表，用于从可用的基本信息中选择特定列
                    （例如：['code', 'code_name', 'industry', 'listingDate']）
                    如果为None或空，返回Baostock中所有可用的基本信息列

        返回:
            包含基本股票信息表的Markdown格式字符串，或错误消息
        """
        logger.info(f"Tool 'get_stock_basic_info' called for {code} (fields={fields})")
        return safe_data_source_call(
            "get_stock_basic_info",
            active_data_source.get_stock_basic_info,
            "股票基本信息",
            code=code,
            fields=fields,
        )

    @app.tool()
    def get_dividend_data(code: str, year: str, year_type: str = "report") -> str:
        """
        获取给定股票代码和年份的分红信息

        参数:
            code: Baostock格式的股票代码（例如：'sh.600000', 'sz.000001'）
            year: 查询年份（例如：'2023'）
            year_type: 年份类型。有效选项（来自Baostock）：
                         'report': 预案公告年份
                         'operate': 除权除息年份
                       默认为'report'

        返回:
            包含分红数据表的Markdown格式字符串，或错误消息
        """
        logger.info(
            f"Tool 'get_dividend_data' called for {code}, year={year}, year_type={year_type}")

        if year_type not in ['report', 'operate']:
            logger.warning(f"Invalid year_type requested: {year_type}")
            return f"Error: Invalid year_type '{year_type}'. Valid options are: 'report', 'operate'"
        year_error = validate_year(year)
        if year_error:
            return year_error

        return safe_data_source_call(
            "get_dividend_data",
            active_data_source.get_dividend_data,
            "分红",
            code=code,
            year=year,
            year_type=year_type,
        )

    @app.tool()
    def get_adjust_factor_data(code: str, start_date: str, end_date: str) -> str:
        """
        获取给定股票代码和日期范围的复权因子数据
        使用Baostock的"涨跌幅复权算法"因子。用于计算复权价格

        参数:
            code: Baostock格式的股票代码（例如：'sh.600000', 'sz.000001'）
            start_date: 开始日期，格式为'YYYY-MM-DD'
            end_date: 结束日期，格式为'YYYY-MM-DD'

        返回:
            包含复权因子数据表的Markdown格式字符串，或错误消息
        """
        logger.info(
            f"Tool 'get_adjust_factor_data' called for {code} ({start_date} to {end_date})")
        return safe_data_source_call(
            "get_adjust_factor_data",
            active_data_source.get_adjust_factor_data,
            "复权因子",
            code=code,
            start_date=start_date,
            end_date=end_date,
        )
