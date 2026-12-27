"""Regression tests for PR-D internal MCP server deduplication."""
import asyncio
import os
import re
import sys
import unittest
from types import SimpleNamespace
from unittest.mock import patch

import pandas as pd

MCP_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, MCP_ROOT)

import mcp_server
from finex_data.baostock_runtime import BaostockDataError
from src.baostock_data_source import BaostockDataSource
from src.data_source_interface import DataSourceError, LoginError, NoDataFoundError
from src.formatting.markdown_formatter import format_df_to_markdown
from src.tools.base import validate_year
from src.tools.date_utils import register_date_utils_tools
from src.tools.macroeconomic import register_macroeconomic_tools
from src.utils import fetch_generic_data


EXPECTED_TOOLS = {
    "get_historical_k_data",
    "get_stock_basic_info",
    "get_dividend_data",
    "get_adjust_factor_data",
    "get_profit_data",
    "get_operation_data",
    "get_growth_data",
    "get_balance_data",
    "get_cash_flow_data",
    "get_dupont_data",
    "get_performance_express_report",
    "get_forecast_report",
    "get_stock_industry",
    "get_sz50_stocks",
    "get_hs300_stocks",
    "get_zz500_stocks",
    "get_trade_dates",
    "get_all_stock",
    "get_deposit_rate_data",
    "get_loan_rate_data",
    "get_required_reserve_ratio_data",
    "get_money_supply_data_month",
    "get_money_supply_data_year",
    "get_latest_trading_date",
    "get_market_analysis_timeframe",
    "get_stock_analysis",
    "crawl_news",
}


def _fake_cursor(error_code="0", error_msg="", fields=("col",), rows=()):
    iterator = iter(rows)
    current = None

    def advance():
        nonlocal current
        current = next(iterator, None)
        return current is not None

    return SimpleNamespace(
        error_code=error_code,
        error_msg=error_msg,
        fields=list(fields),
        next=advance,
        get_row_data=lambda: current,
    )


class _RecordingApp:
    def __init__(self):
        self.tools = {}

    def tool(self):
        def decorator(fn):
            self.tools[fn.__name__] = fn
            return fn
        return decorator


class TestMcpRefactorRegressions(unittest.TestCase):
    def test_all_27_mcp_tools_remain_registered(self):
        tools = asyncio.run(mcp_server.app.list_tools())
        names = {tool.name for tool in tools}
        self.assertEqual(len(names), 27)
        self.assertEqual(names, EXPECTED_TOOLS)

    def test_fetch_generic_data_forwards_positional_and_keyword_args(self):
        captured = {}

        def fake_query(code, fields, start_date=None):
            captured.update(code=code, fields=fields, start_date=start_date)
            return _fake_cursor(fields=("code", "close"), rows=[[code, "10.0"]])

        with patch("src.utils._shared_query", side_effect=lambda fn, *a, **kw: fn(*a, **kw)):
            df = fetch_generic_data(fake_query, "K-data", "sh.600000", "code,close", start_date="2026-01-01")

        self.assertEqual(captured, {"code": "sh.600000", "fields": "code,close", "start_date": "2026-01-01"})
        self.assertEqual(list(df.columns), ["code", "close"])
        self.assertEqual(df.iloc[0]["close"], "10.0")

    def test_fetch_generic_data_error_mapping(self):
        with patch("src.utils._shared_query", return_value=_fake_cursor(error_code="10002", error_msg="no data")):
            with self.assertRaises(NoDataFoundError):
                fetch_generic_data(lambda: None, "Test")

        with patch("src.utils._shared_query", return_value=_fake_cursor(error_code="999", error_msg="No record found")):
            with self.assertRaises(NoDataFoundError):
                fetch_generic_data(lambda: None, "Test")

        with patch("src.utils._shared_query", return_value=_fake_cursor(rows=[])):
            with self.assertRaises(NoDataFoundError):
                fetch_generic_data(lambda: None, "Test")

        with patch("src.utils._shared_query", return_value=_fake_cursor(error_code="10004012", error_msg="bad field")):
            with self.assertRaises(DataSourceError):
                fetch_generic_data(lambda: None, "Test")

        with patch("src.utils._shared_query", side_effect=BaostockDataError("connection failed")):
            with self.assertRaises(LoginError):
                fetch_generic_data(lambda: None, "Test")

    def test_required_reserve_ratio_forwards_year_type_and_formats_invalid_value(self):
        app = _RecordingApp()
        source = BaostockDataSource()
        register_macroeconomic_tools(app, source)
        tool = app.tools["get_required_reserve_ratio_data"]

        self.assertEqual(
            tool(year_type="9"),
            "Error: Invalid year_type '9'. Valid options are '0' (announcement date) or '1' (effective date).",
        )

        with patch.object(
            source,
            "get_required_reserve_ratio_data",
            return_value=pd.DataFrame([{"reserveRatio": "0.1"}]),
        ) as mock_fetch:
            result = tool(start_date="2026-01-01", end_date="2026-06-01", year_type="1")

        mock_fetch.assert_called_once_with(
            start_date="2026-01-01", end_date="2026-06-01", year_type="1"
        )
        self.assertIn("reserveRatio", result)

    def test_market_analysis_timeframe_formats_iso_range(self):
        app = _RecordingApp()
        register_date_utils_tools(app, BaostockDataSource())
        tool = app.tools["get_market_analysis_timeframe"]
        pattern = re.compile(r"\(ISO日期范围: \d{4}-\d{2}-01 至 \d{4}-\d{2}-\d{2}\)$")
        for period in ("recent", "quarter", "half_year", "year"):
            with self.subTest(period=period):
                self.assertRegex(tool(period), pattern)

    def test_validate_year_and_formatter_truncation_note(self):
        self.assertIsNone(validate_year("2026"))
        self.assertEqual(
            validate_year("26"),
            "Error: Invalid year '26'. Please provide a 4-digit year.",
        )

        df = pd.DataFrame({"value": list(range(5))})
        rendered = format_df_to_markdown(df, max_rows=2)
        self.assertTrue(rendered.startswith("Note: Data truncated (rows truncated to the limit of 2 (from 5)).\n\n"))
        self.assertEqual(format_df_to_markdown(pd.DataFrame()), "(No data available to display)")


if __name__ == "__main__":
    unittest.main()
