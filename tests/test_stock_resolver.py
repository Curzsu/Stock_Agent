"""Offline resolver, provider and directory lifecycle regression tests."""
import asyncio
import sys
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "agents"))

from backend import stock_directory as sd, stock_resolver as sr

SHARES = {
    "600519": "贵州茅台", "605499": "东鹏饮料", "003012": "东鹏控股",
    "000858": "五粮液", "002594": "比亚迪", "300750": "宁德时代",
    "000333": "美的集团", "601012": "隆基绿能", "600036": "招商银行",
    "600999": "招商证券", "600900": "长江电力",
}


class ResolverTest(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.directory = sd.Directory(SHARES)

    async def test_local_fast_path(self):
        with patch.object(sr, "model_names") as model, patch.object(sr, "fetch_shares") as provider:
            for text, code in (
                ("帮我分析一下贵州茅台", "600519"), ("看看东鹏特饮怎么样", "605499"),
                ("隆基股份", "601012"), ("茅台", "600519"), ("长江电力", "600900"),
                ("sh.600519", "600519"), ("６００５１９.SH", "600519"),
                ("美的集团的股票", "000333"), ("美的股票", "000333"), ("东鹏特饮（605499）", "605499"),
            ):
                with self.subTest(text=text):
                    result = await sr.resolve(text, self.directory)
                    self.assertEqual(result.status, "resolved")
                    self.assertEqual(result.candidates[0].name, SHARES[code])
                    self.assertEqual(result.candidates[0].code, code)
            model.assert_not_called()
            provider.assert_not_called()

    async def test_typos_and_conflicts_never_auto_start(self):
        with patch.object(sr, "model_names") as model:
            for text, names in (
                ("东朋特饮", {"东鹏饮料"}), ("贵洲茅台", {"贵州茅台"}),
                ("比亚笛", {"比亚迪"}), ("宁德时带", {"宁德时代"}),
                ("guizhoumaotai", {"贵州茅台"}), ("招商", {"招商银行", "招商证券"}),
                ("东鹏", {"东鹏饮料", "东鹏控股"}),
                ("比亚迪股份有限公司", {"比亚迪"}),
                ("贵州茅台（000858）", {"五粮液", "贵州茅台"}),
                ("长江电力 600519", {"长江电力", "贵州茅台"}),
            ):
                with self.subTest(text=text):
                    result = await sr.resolve(text, self.directory)
                    self.assertEqual(result.status, "needs_confirmation")
                    self.assertEqual({item.name for item in result.candidates}, names)
            model.assert_not_called()

    async def test_invalid_code_or_market_does_not_go_to_model(self):
        with patch.object(sr, "model_names") as model:
            for text in ("00700", "腾讯", "拼多多", "PDD", "920001.BJ", "600519.HK"):
                self.assertEqual((await sr.resolve(text, self.directory)).status, "unsupported_market")
            for text in ("600519.SZ", "600519 000858", "6009999", "000000"):
                self.assertEqual((await sr.resolve(text, self.directory)).status, "not_found")
            model.assert_not_called()

    async def test_only_official_names_from_model_become_candidates(self):
        with patch.object(sr, "model_names", return_value=["虚构企业", "东鹏饮料", "600519"]) as model:
            result = await sr.resolve("做能量饮料的那家公司", self.directory)
            self.assertEqual(result.status, "needs_confirmation")
            self.assertEqual([c.code for c in result.candidates], ["605499"])
            model.assert_awaited_once()
        with patch.object(sr, "model_names", return_value=["不存在的公司"]):
            self.assertEqual((await sr.resolve("完全未知品牌", self.directory)).status, "not_found")

    async def test_model_bad_schema_and_timeout(self):
        llm = AsyncMock()
        with patch.object(sr, "current_api_settings", return_value=("test", "test", "test")), \
             patch.object(sr, "ChatOpenAI", return_value=llm):
            llm.ainvoke.return_value.content = '{"names":["东鹏饮料"],"code":"600519"}'
            with self.assertRaises(sr.ModelUnavailable):
                await sr.model_names("未知品牌")
            llm.ainvoke.side_effect = asyncio.TimeoutError
            with self.assertRaises(sr.ModelUnavailable):
                await sr.model_names("未知品牌")
            self.assertEqual(llm.ainvoke.await_count, 2)

    async def test_cold_start_verifies_brand_and_does_not_hide_outages(self):
        with patch.object(sr, "fetch_shares", return_value={"605499": "东鹏饮料"}) as provider:
            result = await sr.resolve("东鹏特饮", None)
            provider.assert_called_once_with(code="sh.605499")
            self.assertEqual(result.candidates[0].name, "东鹏饮料")
        with patch.object(sr, "fetch_shares", side_effect=sd.BaostockDataError("offline")):
            with self.assertRaises(sd.BaostockDataError):
                await sr.resolve("东鹏特饮", None)


class DirectoryTest(unittest.TestCase):
    def test_filters_non_equities_and_delisted_records(self):
        rows = [
            ["sh.600519", "贵州茅台", "1", "1"], ["sh.000001", "指数", "2", "1"],
            ["sz.000001", "已退市", "1", "0"], ["sz.000002", "其他", "5", "1"],
        ]
        cursor = SimpleNamespace(fields=["code", "code_name", "type", "status"], error_code="0",
                                 next=lambda: bool(rows), get_row_data=rows.pop)
        with patch.object(sd, "safe_query", return_value=cursor):
            self.assertEqual(sd.fetch_shares(), {"600519": "贵州茅台"})

    def test_bad_refresh_keeps_last_successful_snapshot(self):
        with tempfile.TemporaryDirectory() as root:
            path = Path(root) / "stocks.json"
            path.write_text("{", encoding="utf-8")
            cache = sd.DirectoryCache(path)
            with self.assertLogs(sd.logger, level="WARNING"):
                cache.load()
            self.assertIsNone(cache.index)
            shares = {str(600000 + i): str(i) for i in range(4100)}
            with patch.object(sd, "fetch_shares", side_effect=[shares, SHARES]):
                cache.refresh()
                with self.assertRaises(ValueError):
                    cache.refresh()
            self.assertEqual(cache.index.shares, shares)
            other = sd.DirectoryCache(path)
            other.load()
            self.assertEqual(other.index.shares, shares)
