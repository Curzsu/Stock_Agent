"""Offline contracts for the Typst report preparation and renderer."""

import asyncio
import json
import os
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "agents"))


class ReportPreparationTests(unittest.TestCase):
    def test_toc_rating_uses_citic_boundaries(self):
        from src.utils.pdf_styles import prepare_report

        for excess, expected in (("+20", "买入"), ("+19.99", "增持"), ("+5", "增持"),
                                 ("+4.99", "持有"), ("-9.99", "持有"), ("-10", "卖出")):
            with self.subTest(excess=excess):
                source = f"# 报告\n\n## 投资建议\n\n- **预期超额涨跌幅：** {excess}%\n"
                report = prepare_report(source)
                self.assertEqual(report.metadata["finex-rating"], expected)
                self.assertEqual(report.metadata["finex-rating-excess"], f"{excess}%")

    def test_toc_rating_handles_missing_forecasts_and_legacy_reports(self):
        from src.utils.pdf_styles import prepare_report

        source = "# 报告\n\n## 投资建议\n\n"
        for value in ("无法估算", "5%～20%"):
            report = prepare_report(source + f"- **预期超额涨跌幅：** {value}\n")
            self.assertEqual(report.metadata["finex-rating"], "暂不评级")
            self.assertNotIn("finex-rating-excess", report.metadata)
        for body in ("建议持有。", "```\n- **预期超额涨跌幅：** +30%\n```"):
            self.assertNotIn("finex-rating", prepare_report(source + body).metadata)

    def test_keeps_intro_tables_math_and_code_when_removing_cover_title(self):
        from src.utils.pdf_styles import prepare_report

        source = """# 长江电力(sh.600900) 综合分析报告

[TOC]

这是章节前的摘要，不能丢失。

## 基本面分析

| 指标 | 数值 |
| --- | --- |
| ROE | 12.5% |

公式：$P = EPS \\times PE$。

```markdown
# 代码中的标题
[TOC]
```

## 风险因素

来水变化。
"""
        report = prepare_report(source, analysis_date="2026-10-31")
        self.assertEqual(report.metadata["title"], "长江电力")
        self.assertIn("600900", report.metadata["subtitle"])
        self.assertEqual(report.metadata["date"], "2026-10-31")
        self.assertIn("这是章节前的摘要，不能丢失。", report.markdown)
        self.assertIn("| ROE | 12.5% |", report.markdown)
        self.assertIn(r"$P = EPS \times PE$", report.markdown)
        self.assertIn("```markdown\n# 代码中的标题\n[TOC]\n```", report.markdown)
        self.assertNotIn("# 长江电力", report.markdown)
        self.assertNotIn("[TOC]\n\n这是", report.markdown)
        self.assertIn("# 基本面分析", report.markdown)

    def test_explicit_cover_fields_override_title_and_preserve_leading_zero(self):
        from src.utils.pdf_styles import prepare_report

        report = prepare_report(
            "# 原公司(sz.002594) 综合分析报告\n\n正文。",
            company_name="平安银行 & 研究",
            stock_code="000001",
            analysis_date="2026-10-30",
        )
        self.assertEqual(report.metadata["title"], "平安银行 & 研究")
        self.assertIn("000001", report.metadata["subtitle"])
        self.assertEqual(report.metadata["date"], "2026-10-30")
        self.assertIn("正文。", report.markdown)

    def test_report_without_h1_or_sections_still_keeps_all_content(self):
        from src.utils.pdf_styles import prepare_report

        report = prepare_report("只有正文。\n\n## 原二级标题\n\n结论。")
        self.assertIn("只有正文。", report.markdown)
        self.assertIn("## 原二级标题", report.markdown)
        self.assertIn("结论。", report.markdown)
        self.assertEqual(report.metadata["title"], "金融分析报告")

    def test_chinese_font_can_be_configured_without_changing_template(self):
        from src.utils.pdf_styles import prepare_report

        with patch.dict(os.environ, {"PDF_CJK_FONT": "Noto Sans CJK SC"}):
            report = prepare_report("# 测试报告\n\n正文")
        self.assertEqual(report.metadata["cjk-font"], "Noto Sans CJK SC")
        self.assertIn("Noto Sans CJK SC", report.metadata["body-fonts"])

    def test_first_indented_code_block_keeps_its_markdown_indentation(self):
        from src.utils.pdf_styles import prepare_report

        report = prepare_report("# Cover\n\n    # literal code heading\n    original second line\n")
        self.assertTrue(report.markdown.startswith("    # literal code heading\n"))
        self.assertIn("    original second line", report.markdown)

    def test_invalid_cjk_font_and_control_chars_in_metadata_are_blocked(self):
        from src.utils.pdf_styles import prepare_report

        for bad_font in (r"Font}\input{secret}", 'Font", #read("secret")'):
            with self.subTest(bad_font=bad_font), patch.dict(os.environ, {"PDF_CJK_FONT": bad_font}):
                with self.assertRaises(ValueError):
                    prepare_report("# 测试\n\n正文")
        report = prepare_report("# 测试\n\n正文", company_name="测试\n公司\x00", stock_code="600000\r", analysis_date="2026-12-04\t")
        self.assertEqual(report.metadata["title"], "测试 公司")
        self.assertIn("600000", report.metadata["subtitle"])
        self.assertEqual(report.metadata["date"], "2026-12-04")


class PdfConversionTests(unittest.TestCase):
    def setUp(self):
        from src.utils import pdf_converter

        self.converter = pdf_converter
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.root = Path(self.directory.name)
        self.source = self.root / "md" / "中文 report.md"
        self.source.parent.mkdir()
        self.source.write_text("# 平安银行(000001) 综合分析报告\n\n## 摘要\n\n正文。", encoding="utf-8")
        self.output = Path(pdf_converter.derive_pdf_path(str(self.source)))
        toolchain = patch.object(pdf_converter, "_resolve_toolchain", return_value=("pandoc", "typst"))
        toolchain.start()
        self.addCleanup(toolchain.stop)

    def test_only_publishes_complete_pdf_and_runs_sandboxed_pandoc_then_rooted_typst(self):
        commands = []

        def render(command, *, cwd, timeout):
            commands.append((list(command), cwd, timeout))
            self.assertFalse(self.output.exists())
            if command[0] == "pandoc":
                metadata = json.loads(Path(command[command.index("--metadata-file") + 1]).read_text(encoding="utf-8"))
                self.assertEqual(metadata["title"], "平安银行")
                self.assertIn("000001", metadata["subtitle"])
                self.assertEqual(metadata["date"], "2026-10-31")
                self.assertIn("--sandbox", command)
                self.assertIn("--to=typst", command)
                template = Path(command[command.index("--template") + 1])
                self.assertTrue(template.is_file())
                self.assertEqual(template.name, "finex-warm.typ")
                self.assertIn("--lua-filter", command)
                self.assertTrue(Path(command[command.index("--lua-filter") + 1]).is_file())
                cover_options = [arg for arg in command if arg.startswith("cover-image=")]
                self.assertTrue(cover_options, "The cover illustration must be staged into the isolated build dir")
                staged_cover = Path(cwd) / cover_options[0].split("=", 1)[1]
                self.assertTrue(staged_cover.is_file())
                from_flag = next(arg for arg in command if arg.startswith("--from="))
                self.assertIn("-raw_attribute", from_flag)
                self.assertIn("-latex_macros", from_flag)
                resource_dir = Path(command[command.index("--resource-path") + 1])
                self.assertNotEqual(resource_dir.resolve(), self.source.parent.resolve())
                Path(command[command.index("--output") + 1]).write_text("= 平安银行\n", encoding="utf-8")
            else:
                self.assertEqual(command[:2], ["typst", "compile"])
                self.assertEqual(Path(command[command.index("--root") + 1]).resolve(), Path(cwd).resolve())
                self.assertGreater(timeout, 0)
                Path(command[-1]).write_bytes(b"%PDF-1.7\ncomplete report\n%%EOF\n")

        with patch.object(self.converter, "_run_pandoc", side_effect=render):
            result = self.converter.convert_md_to_pdf(str(self.source), analysis_date="2026-10-31")
        self.assertEqual(len(commands), 2)
        self.assertEqual(result, str(self.output))
        self.assertTrue(self.output.read_bytes().startswith(b"%PDF-"))
        self.assertEqual(self.converter.get_pdf_status(str(self.source))["status"], "ready")
        self.assertEqual(list(self.output.parent.glob("finex-pdf-*")), [])

    def test_timeout_records_terminal_failure_without_partial_pdf(self):
        def render(command, **kwargs):
            if command[0] == "typst":
                Path(command[-1]).write_bytes(b"%PDF-incomplete")
                raise subprocess.TimeoutExpired(command, 2)
            Path(command[command.index("--output") + 1]).write_text("= 报告\n", encoding="utf-8")

        with patch.object(self.converter, "_run_pandoc", side_effect=render):
            self.assertIsNone(self.converter.convert_md_to_pdf(str(self.source)))
        self.assertFalse(self.output.exists())
        status = self.converter.get_pdf_status(str(self.source))
        self.assertEqual(status["status"], "failed")
        self.assertIn("超时", status["message"])
        self.assertEqual(list(self.output.parent.glob("finex-pdf-*")), [])

    def test_failed_regeneration_does_not_damage_existing_pdf(self):
        self.output.parent.mkdir()
        previous = b"%PDF-1.7\nprevious report\n%%EOF\n"
        self.output.write_bytes(previous)
        failure = subprocess.CalledProcessError(1, ["typst"], stderr="error: unknown font")
        with patch.object(self.converter, "_run_pandoc", side_effect=failure):
            self.assertIsNone(self.converter.convert_md_to_pdf(str(self.source)))
        self.assertEqual(self.output.read_bytes(), previous)

    def test_success_exit_without_valid_pdf_is_failure(self):
        def render(command, **kwargs):
            if command[0] == "pandoc":
                Path(command[command.index("--output") + 1]).write_text("= 报告\n", encoding="utf-8")
            else:
                Path(command[-1]).write_text("not a PDF", encoding="utf-8")

        with patch.object(self.converter, "_run_pandoc", side_effect=render):
            self.assertIsNone(self.converter.convert_md_to_pdf(str(self.source)))
        self.assertFalse(self.output.exists())
        self.assertEqual(self.converter.get_pdf_status(str(self.source))["status"], "failed")

    def test_missing_toolchain_reports_actionable_failure(self):
        with patch.object(self.converter, "_resolve_toolchain", side_effect=RuntimeError("请运行 scripts/setup_pdf.ps1 安装 Pandoc 和 Typst")):
            self.assertIsNone(self.converter.convert_md_to_pdf(str(self.source)))
        self.assertIn("setup_pdf.ps1", self.converter.get_pdf_status(str(self.source))["message"])

    def test_missing_cover_asset_is_reported_without_publishing_pdf(self):
        templates = self.root / "incomplete-templates"
        templates.mkdir()
        (templates / "finex-warm.typ").write_text("test template", encoding="utf-8")
        (templates / "report-layout.lua").write_text("", encoding="utf-8")

        def render(command, **kwargs):
            if command[0] == "typst":
                Path(command[-1]).write_bytes(b"%PDF-1.7\nreport\n%%EOF\n")

        with patch.object(self.converter, "TEMPLATE_DIR", templates), patch.object(self.converter, "_run_pandoc", side_effect=render):
            self.assertIsNone(self.converter.convert_md_to_pdf(str(self.source)))
        self.assertFalse(self.output.exists())
        self.assertIn("封面插画", self.converter.get_pdf_status(str(self.source))["message"])

    def test_diagnostics_keep_typst_error_and_write_log(self):
        failure = subprocess.CalledProcessError(
            1, ["typst"], output="",
            stderr="error: panicked with: \"Executive summary exceeds one page.\"\n",
        )
        with patch.object(self.converter, "_run_pandoc", side_effect=failure):
            self.assertIsNone(self.converter.convert_md_to_pdf(str(self.source)))
        self.assertIn("Executive summary exceeds one page", self.converter.get_pdf_status(str(self.source))["message"])
        self.assertIn("panicked", self.output.with_suffix(".pdf.log").read_text(encoding="utf-8"))

    def test_incomplete_pdf_with_valid_header_is_not_published(self):
        def render(command, **kwargs):
            if command[0] == "pandoc":
                Path(command[command.index("--output") + 1]).write_text("= 报告\n", encoding="utf-8")
            else:
                Path(command[-1]).write_bytes(b"%PDF-1.7\ntruncated stream")

        with patch.object(self.converter, "_run_pandoc", side_effect=render):
            self.assertIsNone(self.converter.convert_md_to_pdf(str(self.source)))
        self.assertFalse(self.output.exists())

    def test_abandoned_pending_build_becomes_terminal(self):
        self.output.parent.mkdir()
        self.output.with_suffix(".pdf.status.json").write_text(json.dumps({
            "status": "pending", "updated_at": time.time() - 1000, "timeout": 300,
        }), encoding="utf-8")
        self.assertEqual(self.converter.get_pdf_status(str(self.source))["status"], "failed")

    def test_parallel_builds_keep_separate_content_and_workspaces(self):
        barrier = threading.Barrier(2)
        workspaces = []

        def render(command, *, cwd, timeout):
            if command[0] == "pandoc":
                workspaces.append(cwd)
                source = Path(command[-1]).read_text(encoding="utf-8")
                barrier.wait(timeout=5)
                Path(command[command.index("--output") + 1]).write_text(source, encoding="utf-8")
            else:
                typst_src = Path(command[-2]).read_text(encoding="utf-8")
                Path(command[-1]).write_bytes(b"%PDF-1.7\n" + typst_src.encode("utf-8") + b"\n%%EOF\n")

        sources = []
        for name in ("first", "second"):
            source = self.source.parent / f"{name}.md"
            source.write_text(f"# {name}\n\n独立正文 {name}", encoding="utf-8")
            sources.append(str(source))
        with patch.object(self.converter, "_run_pandoc", side_effect=render), ThreadPoolExecutor(max_workers=2) as pool:
            results = list(pool.map(self.converter.convert_md_to_pdf, sources))
        self.assertEqual(len(set(workspaces)), 2)
        for name, result in zip(("first", "second"), results):
            self.assertIsNotNone(result)
            self.assertIn(f"独立正文 {name}", Path(result).read_bytes().decode("utf-8"))


class PdfSecurityIntegrationTests(unittest.TestCase):
    def test_real_pdf_render_blocks_ssrf_and_external_file_inclusion(self):
        from http.server import BaseHTTPRequestHandler, HTTPServer
        from src.utils import pdf_converter

        try:
            pdf_converter._resolve_toolchain()
        except RuntimeError as exc:
            self.skipTest(str(exc))

        hits = []

        class ProbeHandler(BaseHTTPRequestHandler):
            def do_GET(self):
                hits.append(self.path)
                self.send_response(404)
                self.end_headers()

            def log_message(self, *args):
                pass

        server = HTTPServer(("127.0.0.1", 0), ProbeHandler)
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()

        def stop_server():
            server.shutdown()
            server.server_close()
            thread.join(timeout=5)

        self.addCleanup(stop_server)
        port = server.server_address[1]

        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            secret_file = root / "secret.txt"
            secret_file.write_text("TOPSECRETTOKEN", encoding="utf-8")
            md_dir = root / "md"
            md_dir.mkdir()
            source = md_dir / "report.md"
            source.write_text(
                "\n".join([
                    "# 测试公司(600000) 综合分析报告",
                    "",
                    "## 摘要",
                    "",
                    "> 核心判断正常。",
                    "",
                    "- 经营与财务：营收稳健。",
                    "- 估值与预期：估值中性。",
                    "- 走势与时机：趋势平稳。",
                    "- 催化与分歧：暂无催化。",
                    "- 风险与反证：行业波动。",
                    "",
                    "**数据边界：** 示例数据。",
                    "",
                    "## 正文",
                    "",
                    f"![ssrf](http://127.0.0.1:{port}/ssrf_probe.png)",
                    "",
                    f"![lfi]({secret_file.as_posix()})",
                    "",
                    r"公式1：$P = EPS \times PE$。",
                    "",
                    rf"注入1：$\text{{\input{{{secret_file.as_posix()}}}}}$。",
                    "",
                    f'注入2：#read("{secret_file.as_posix()}") 与 #image("{secret_file.as_posix()}")。',
                    "",
                    '注入3：[属性测试]{typst:text:size="1 / 0"}。',
                    "",
                    "---",
                    "",
                    "分隔线后正文。",
                ]),
                encoding="utf-8",
            )
            pdf_path = pdf_converter.convert_md_to_pdf(
                str(source),
                company_name=rf'测试"引号"#read("{secret_file.as_posix()}")公司',
                stock_code="600000",
                analysis_date="2026-12-04",
            )
            self.assertIsNotNone(pdf_path)
            self.assertTrue(Path(pdf_path).is_file())
            self.assertNotIn(b"TOPSECRETTOKEN", Path(pdf_path).read_bytes())
            self.assertEqual(hits, [])

    def test_real_pdf_render_rejects_oversized_executive_summary_without_clipping(self):
        from src.utils import pdf_converter

        try:
            pdf_converter._resolve_toolchain()
        except RuntimeError as exc:
            self.skipTest(str(exc))

        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            md_dir = root / "md"
            md_dir.mkdir()
            source = md_dir / "oversized.md"
            long_bullets = "\n".join(
                f"- 要点 {i}：这是一段用于测试独立摘要页溢出校验的长文本，用来确保超过一页高度时会显式失败而非裁切内容。"
                for i in range(40)
            )
            source.write_text(f"# 溢出测试(600000) 综合分析报告\n\n## 摘要\n\n> 核心判断。\n\n{long_bullets}\n\n## 正文\n\n正文。\n", encoding="utf-8")
            result = pdf_converter.convert_md_to_pdf(str(source))
            self.assertIsNone(result)
            status = pdf_converter.get_pdf_status(str(source))
            self.assertEqual(status["status"], "failed")
            self.assertIn("Executive summary exceeds one page", status["message"])

    def test_real_pdf_render_handles_horizontal_rules_and_risk_section_near_page_bottom(self):
        from src.utils import pdf_converter

        try:
            pdf_converter._resolve_toolchain()
        except RuntimeError as exc:
            self.skipTest(str(exc))

        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            md_dir = root / "md"
            md_dir.mkdir()
            source = md_dir / "risk_near_bottom.md"
            filler = "\n\n".join(
                f"第 {i} 段用于填充版面高度，确保后续的风险因素章节正好落在本页底部附近以触发换页检查。"
                for i in range(1, 20)
            )
            source.write_text(
                "\n".join([
                    "# 边界排版测试(600000) 综合分析报告",
                    "",
                    "## 正文分析",
                    "",
                    filler,
                    "",
                    "---",
                    "",
                    "## 风险因素",
                    "",
                    "1. 行业景气度下行风险。",
                    "2. 现金流波动风险。",
                ]),
                encoding="utf-8",
            )
            pdf_path = pdf_converter.convert_md_to_pdf(str(source))
            self.assertIsNotNone(pdf_path)
            self.assertTrue(Path(pdf_path).is_file())
            self.assertEqual(pdf_converter.get_pdf_status(str(source))["status"], "ready")

    def test_real_pdf_render_rejects_missing_cjk_font_without_publishing(self):
        from src.utils import pdf_converter

        try:
            pdf_converter._resolve_toolchain()
        except RuntimeError as exc:
            self.skipTest(str(exc))

        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            md_dir = root / "md"
            md_dir.mkdir()
            source = md_dir / "missing_font.md"
            source.write_text("# 字体测试(600000) 综合分析报告\n\n## 正文\n\n中文正文内容。\n", encoding="utf-8")
            with patch.dict(os.environ, {"PDF_CJK_FONT": "NoSuchFinexFont123"}):
                result = pdf_converter.convert_md_to_pdf(str(source))
            self.assertIsNone(result)
            self.assertFalse(Path(pdf_converter.derive_pdf_path(str(source))).exists())
            status = pdf_converter.get_pdf_status(str(source))
            self.assertEqual(status["status"], "failed")
            self.assertIn("NoSuchFinexFont123", status["message"])


class BackgroundPdfTests(unittest.IsolatedAsyncioTestCase):
    async def test_background_build_updates_state_without_blocking_event_loop(self):
        from src.utils import pdf_converter

        started = threading.Event()
        release = threading.Event()

        def convert(*args):
            started.set()
            release.wait(timeout=5)
            return "report.pdf"

        state = {}
        with patch.object(pdf_converter, "convert_md_to_pdf", side_effect=convert):
            task = asyncio.create_task(pdf_converter.generate_pdf_background("report.md", state))
            try:
                for _ in range(100):
                    if started.is_set():
                        break
                    await asyncio.sleep(0.01)
                self.assertTrue(started.is_set())
                self.assertFalse(task.done())
            finally:
                release.set()
            await task
        self.assertEqual(state["pdf_path"], "report.pdf")

    async def test_background_failure_clears_previous_state(self):
        from src.utils import pdf_converter

        state = {"pdf_path": "old.pdf"}
        with patch.object(pdf_converter, "convert_md_to_pdf", return_value=None):
            await pdf_converter.generate_pdf_background("report.md", state)
        self.assertIsNone(state["pdf_path"])


class PandocProcessTests(unittest.TestCase):
    def test_process_timeout_is_enforced(self):
        from src.utils.pdf_converter import _run_pandoc

        with tempfile.TemporaryDirectory() as directory:
            started = time.monotonic()
            with self.assertRaises(subprocess.TimeoutExpired):
                _run_pandoc([sys.executable, "-c", "import time; time.sleep(30)"], cwd=directory, timeout=0.2)
            self.assertLess(time.monotonic() - started, 10)

    def test_process_failure_keeps_stderr_for_diagnostics(self):
        from src.utils.pdf_converter import _run_pandoc

        with tempfile.TemporaryDirectory() as directory:
            with self.assertRaises(subprocess.CalledProcessError) as error:
                _run_pandoc([sys.executable, "-c", "import sys; sys.stderr.write('font unavailable'); sys.exit(7)"], cwd=directory, timeout=10)
        self.assertEqual(error.exception.returncode, 7)
        self.assertIn("font unavailable", error.exception.stderr)


if __name__ == "__main__":
    unittest.main()
