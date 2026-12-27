"""
市场概览工具，用于MCP服务器
包含获取交易日和所有股票数据的工具
"""
import logging
from typing import Optional

from mcp.server.fastmcp import FastMCP
from src.baostock_data_source import BaostockDataSource
from src.tools.base import safe_data_source_call

logger = logging.getLogger(__name__)


def register_market_overview_tools(app: FastMCP, active_data_source: BaostockDataSource):
    """向MCP应用注册市场概览工具。"""

    @app.tool()
    def get_trade_dates(start_date: Optional[str] = None, end_date: Optional[str] = None) -> str:
        """
        获取指定范围内的交易日信息

        参数:
            start_date: 可选的开始日期，格式为'YYYY-MM-DD'。如果为None，默认为2015-01-01
            end_date: 可选的结束日期，格式为'YYYY-MM-DD'。如果为None，默认为当前日期

        返回:
            指示范围内每个日期是否为交易日（1）或非交易日（0）的Markdown表格
        """
        logger.info(
            f"Tool 'get_trade_dates' called for range {start_date or 'default'} to {end_date or 'default'}")
        return safe_data_source_call(
            "get_trade_dates",
            active_data_source.get_trade_dates,
            "交易日",
            start_date=start_date,
            end_date=end_date,
        )

    @app.tool()
    def get_all_stock(date: Optional[str] = None) -> str:
        """
        获取指定日期的所有股票（A股和指数）列表及其交易状态

        参数:
            date: 可选的日期，格式为'YYYY-MM-DD'。如果为None，则使用当前日期

        返回:
            列出股票代码、名称及其交易状态（1=交易中，0=停牌）的Markdown表格
        """
        logger.info(f"Tool 'get_all_stock' called for date={date or 'default'}")
        return safe_data_source_call(
            "get_all_stock",
            active_data_source.get_all_stock,
            "所有股票",
            date=date,
        )
