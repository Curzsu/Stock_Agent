"""
财务报表相关工具，用于MCP服务器
"""
import logging

from mcp.server.fastmcp import FastMCP
from src.baostock_data_source import BaostockDataSource
from src.tools.base import call_financial_data_tool, safe_data_source_call

logger = logging.getLogger(__name__)


def register_financial_report_tools(app: FastMCP, active_data_source: BaostockDataSource):
    """
    向MCP应用注册财务报表相关工具

    参数:
        app: FastMCP应用实例
        active_data_source: 活跃的金融数据源
    """

    @app.tool()
    def get_profit_data(code: str, year: str, quarter: int) -> str:
        """
        获取股票的季度盈利能力数据（如ROE、净利润率等）

        参数:
            code: 股票代码（例如：'sh.600000'）
            year: 4位数字年份（例如：'2023'）
            quarter: 季度（1、2、3或4）

        返回:
            包含盈利能力数据的Markdown表格或错误消息
        """
        return call_financial_data_tool(
            "get_profit_data",
            active_data_source.get_profit_data,
            "盈利能力",
            code, year, quarter
        )

    @app.tool()
    def get_operation_data(code: str, year: str, quarter: int) -> str:
        """
        获取股票的季度营运能力数据（如周转率等）

        参数:
            code: 股票代码（例如：'sh.600000'）
            year: 4位数字年份（例如：'2023'）
            quarter: 季度（1、2、3或4）

        返回:
            包含营运能力数据的Markdown表格或错误消息
        """
        return call_financial_data_tool(
            "get_operation_data",
            active_data_source.get_operation_data,
            "营运能力",
            code, year, quarter
        )

    @app.tool()
    def get_growth_data(code: str, year: str, quarter: int) -> str:
        """
        获取股票的季度成长能力数据（如同比增长率等）

        参数:
            code: 股票代码（例如：'sh.600000'）
            year: 4位数字年份（例如：'2023'）
            quarter: 季度（1、2、3或4）

        返回:
            包含成长能力数据的Markdown表格或错误消息
        """
        return call_financial_data_tool(
            "get_growth_data",
            active_data_source.get_growth_data,
            "成长能力",
            code, year, quarter
        )

    @app.tool()
    def get_balance_data(code: str, year: str, quarter: int) -> str:
        """
        获取股票的季度资产负债表/偿债能力数据（如流动比率、资产负债率等）

        参数:
            code: 股票代码（例如：'sh.600000'）
            year: 4位数字年份（例如：'2023'）
            quarter: 季度（1、2、3或4）

        返回:
            包含资产负债表数据的Markdown表格或错误消息
        """
        return call_financial_data_tool(
            "get_balance_data",
            active_data_source.get_balance_data,
            "资产负债表",
            code, year, quarter
        )

    @app.tool()
    def get_cash_flow_data(code: str, year: str, quarter: int) -> str:
        """
        获取股票的季度现金流量数据（如CFO/营业收入比率等）

        参数:
            code: 股票代码（例如：'sh.600000'）
            year: 4位数字年份（例如：'2023'）
            quarter: 季度（1、2、3或4）

        返回:
            包含现金流量数据的Markdown表格或错误消息
        """
        return call_financial_data_tool(
            "get_cash_flow_data",
            active_data_source.get_cash_flow_data,
            "现金流量",
            code, year, quarter
        )

    @app.tool()
    def get_dupont_data(code: str, year: str, quarter: int) -> str:
        """
        获取股票的季度杜邦分析数据（ROE分解）

        参数:
            code: 股票代码（例如：'sh.600000'）
            year: 4位数字年份（例如：'2023'）
            quarter: 季度（1、2、3或4）

        返回:
            包含杜邦分析数据的Markdown表格或错误消息
        """
        return call_financial_data_tool(
            "get_dupont_data",
            active_data_source.get_dupont_data,
            "杜邦分析",
            code, year, quarter
        )

    @app.tool()
    def get_performance_express_report(code: str, start_date: str, end_date: str) -> str:
        """
        获取股票在指定日期范围内的业绩快报数据
        注意：公司仅在特定情况下才需要发布这些报告

        参数:
            code: 股票代码（例如：'sh.600000'）
            start_date: 开始日期（报告发布日期），格式为'YYYY-MM-DD'
            end_date: 结束日期（报告发布日期），格式为'YYYY-MM-DD'

        返回:
            包含业绩快报数据的Markdown表格或错误消息
        """
        return safe_data_source_call(
            "get_performance_express_report",
            active_data_source.get_performance_express_report,
            "业绩快报",
            code=code,
            start_date=start_date,
            end_date=end_date,
        )

    @app.tool()
    def get_forecast_report(code: str, start_date: str, end_date: str) -> str:
        """
        获取股票在指定日期范围内的业绩预告数据
        注意：公司仅在特定情况下才需要发布这些报告

        参数:
            code: 股票代码（例如：'sh.600000'）
            start_date: 开始日期（报告发布日期），格式为'YYYY-MM-DD'
            end_date: 结束日期（报告发布日期），格式为'YYYY-MM-DD'

        返回:
            包含业绩预告数据的Markdown表格或错误消息
        """
        return safe_data_source_call(
            "get_forecast_report",
            active_data_source.get_forecast_report,
            "业绩预告",
            code=code,
            start_date=start_date,
            end_date=end_date,
        )

