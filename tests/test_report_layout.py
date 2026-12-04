"""Run the actual Pandoc AST formatter without LaTeX or network calls."""
import json
import shutil
import subprocess
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
FILTER = ROOT / "agents/src/utils/pdf_templates/report-layout.lua"
PORTABLE = ROOT / ".tools/pdf/pandoc/pandoc.exe"
PANDOC = str(PORTABLE) if PORTABLE.is_file() else shutil.which("pandoc")


def nodes(value, kind):
    result = []
    if isinstance(value, dict):
        if value.get("t") == kind:
            result.append(value)
        for child in value.values():
            result.extend(nodes(child, kind))
    elif isinstance(value, list):
        for child in value:
            result.extend(nodes(child, kind))
    return result


@unittest.skipUnless(PANDOC, "Pandoc is an optional PDF dependency")
class ReportLayoutTests(unittest.TestCase):
    def render(self, source, output="json", filtered=True):
        command = [PANDOC, "--from=markdown+lists_without_preceding_blankline", "--to=" + output]
        if filtered:
            command += ["--lua-filter", str(FILTER)]
        result = subprocess.run(command, input=source, capture_output=True, text=True, encoding="utf-8", timeout=20, check=True)
        return json.loads(result.stdout) if output == "json" else result.stdout

    def test_generation_validation_cannot_accept_headings_that_bypass_single_page_layout(self):
        sys.path.insert(0, str(ROOT / "agents"))
        from src.utils.executive_summary import add_summary_identity, validate_executive_summary
        from src.utils.pdf_styles import prepare_report
        source = (ROOT / "tests/fixtures/executive_summary.md").read_text(encoding="utf-8")
        for heading in ("  ## 摘要", "- Outline\n  ## 摘要", "Intro\n## 摘要"):
            report = source.replace("## 摘要", heading)
            with self.subTest(heading=heading), self.assertRaisesRegex(ValueError, "摘要"):
                validate_executive_summary(report)
        validate_executive_summary(source)
        prepared = prepare_report(add_summary_identity(source, "示例公司", "600000", "2026-11-02"))
        latex = self.render(prepared.markdown, "latex")
        self.assertEqual(latex.count(r"\begin{FinexExecutivePage}"), 1)
        self.assertLess(latex.index("数据边界"), latex.index(r"\end{FinexExecutivePage}"))
        self.assertLess(latex.index(r"\end{FinexExecutivePage}"), latex.index("公司概况"))

    def test_new_summary_is_grouped_as_one_page_with_the_body_after_it(self):
        source = '# 摘要\n\n研究对象：示例公司（600000），2026-11-02。\n\n> 核心判断。\n\n- 经营证据。\n- 风险与观察。\n\n数据边界：新闻缺失。\n\n# 公司概况\n\n正文。'
        latex = self.render(source, "latex")
        self.assertEqual(latex.count(r"\begin{FinexExecutivePage}"), 1)
        self.assertEqual(latex.count(r"\end{FinexExecutivePage}"), 1)
        start, end = latex.index(r"\begin{FinexExecutivePage}"), latex.index(r"\end{FinexExecutivePage}")
        self.assertLess(start, latex.index("摘要"))
        self.assertLess(latex.index("数据边界"), end)
        self.assertLess(end, latex.index("公司概况"))
        self.assertIn(r"\begin{FinexSummary}", latex)

    def test_summary_at_end_is_closed_and_legacy_summaries_stay_breakable(self):
        latex = self.render('# 正文\n\n前文。\n\n# 摘要\n\n> 核心判断。\n\n数据边界。', "latex")
        self.assertIn(r"\end{FinexExecutivePage}", latex)
        self.assertLess(latex.index("数据边界"), latex.index(r"\end{FinexExecutivePage}"))
        legacy = self.render('# 执行摘要\n\n旧摘要。\n\n# 公司概况\n\n正文。', "latex")
        self.assertNotIn("FinexExecutivePage", legacy)

    def test_emphasis_preserves_existing_bold_code_math_and_link_targets(self):
        doc = self.render('ROE为6.75%，毛利率57.89%，市盈率（PE）21.09倍。\n\n**MACD**，SOME_PEOPLE，`ROE=1`，$PE=2$，[来源](https://example.com/ROE?PE=1)。\n\n```text\nROE 3%\n```')
        strong = nodes(doc, "Strong")
        text = ["".join(n["c"] for n in nodes(item, "Str")) for item in strong]
        for term in ("ROE", "6.75%", "毛利率", "57.89%", "市盈率", "PE", "21.09倍", "MACD"):
            self.assertIn(term, text)
        self.assertTrue(all(not nodes(item["c"], "Strong") for item in strong))
        self.assertEqual(nodes(doc, "Code")[0]["c"][1], "ROE=1")
        self.assertEqual(nodes(doc, "CodeBlock")[0]["c"][1], "ROE 3%")
        self.assertEqual(nodes(doc, "Math")[0]["c"][1], "PE=2")
        self.assertEqual(nodes(doc, "Link")[0]["c"][2][0], "https://example.com/ROE?PE=1")
        self.assertNotIn("PEOPLE", text)

    def test_labeled_lists_become_tables_without_changing_values_or_links(self):
        source = '# 基本面分析\n\n- **盈利能力：** ROE 6.75%。\n- **现金流：** 经营现金流与净利润比值160%，[来源](https://example.com/report)。\n\n# 技术分析\n\n- **趋势：** MA20附近。\n'
        doc = self.render(source)
        self.assertEqual(len(nodes(doc, "Table")), 1)
        self.assertEqual(len(nodes(doc, "BulletList")), 1)
        self.assertEqual(nodes(doc, "Link")[0]["c"][2][0], "https://example.com/report")
        self.assertIn("160%", self.render(source, "plain"))

    def test_row_labels_drop_redundant_observation_prefix_but_keep_names_and_data(self):
        source = '# 估值分析\n\n- **观察项：主流估值指标：** PE 20.10倍。\n- **观察项: 历史与同行比较：** [来源](https://example.com)。\n- **股息收益率：** 3.3%。'
        plain = self.render(source, "plain")
        self.assertEqual(plain.count('观察项'), 1)  # Column heading only.
        for text in ('主流估值指标', '历史与同行比较', '股息收益率', '20.10', '3.3%'):
            self.assertIn(text, plain)
        self.assertEqual(len(nodes(self.render(source), "Link")), 1)

    def test_summary_display_name_keeps_single_page_for_new_and_previous_titles(self):
        for title in ('摘要', '一页摘要'):
            latex = self.render(f'# {title}\n\n> 判断。\n\n# 公司概况\n\n正文。', 'latex')
            self.assertIn(r'\begin{FinexExecutivePage}', latex)
            self.assertNotIn('一页摘要', latex)

    def test_both_ends_of_value_ranges_are_emphasized_and_dates_stay_plain(self):
        doc = self.render('参考价格27.80-29.40元；股息3.17%至3.5%。\n\n区间为27.80 - 29.40元，日期2026-10-31。')
        strong = nodes(doc, "Strong")
        text = ["".join(n["c"] for n in nodes(item, "Str")) for item in strong]
        self.assertIn("27.80-29.40元", text)
        self.assertEqual(text.count("27.80-29.40元"), 2)
        self.assertTrue(all("2026" not in item for item in text))
        self.assertTrue(all(not nodes(item["c"], "Strong") for item in strong))

    def test_unstructured_lists_are_not_forced_into_tables(self):
        doc = self.render('# 估值分析\n\n- PE 21倍。\n- 无固定标签的解释。\n')
        self.assertFalse(nodes(doc, "Table"))
        self.assertEqual(len(nodes(doc, "BulletList")), 1)

    def test_table_labels_retain_links_math_code_and_notes(self):
        source = '# 基本面分析\n\n- **[ROE](https://example.com/metric)：** 6.75%。\n- **$P/E$：** 21倍。\n- **`EPS`：** 数据缺失。\n- **来源[^1]：** 公开财报。\n\n[^1]: 财务说明。\n'
        doc = self.render(source)
        self.assertEqual(len(nodes(doc, "Table")), 1)
        self.assertEqual(nodes(doc, "Link")[0]["c"][2][0], "https://example.com/metric")
        self.assertEqual(nodes(doc, "Math")[0]["c"][1], "P/E")
        self.assertEqual(nodes(doc, "Code")[0]["c"][1], "EPS")
        self.assertEqual(len(nodes(doc, "Note")), 1)

    def test_summary_and_risk_panels_do_not_wrap_tables_or_change_facts(self):
        source = '# 执行摘要\n\n价格29.74元，保持谨慎。\n\n| 指标 | 值 |\n| --- | --- |\n| ROE | 6.75% |\n\n# 风险因素\n\n1. 来水变化。\n2. 利率波动。\n'
        latex = self.render(source, "latex")
        self.assertIn(r"\begin{FinexSummary}", latex)
        self.assertIn(r"\begin{FinexRisk}", latex)
        self.assertIn(r"\Needspace{10\baselineskip}", latex)
        self.assertLess(latex.index(r"\end{FinexSummary}"), latex.index(r"\begin{longtable}"))
        self.assertIn("29.74", latex)
        self.assertIn("来水变化", latex)

    def test_safe_financial_math_is_preserved_while_unsafe_tex_images_and_links_are_neutralized(self):
        import tempfile
        source = "\n\n".join([
            "# 正文",
            r"合理公式：$P = EPS \times PE$，$\text{ROE} = \frac{A}{B} \times 100\%$。",
            "$$\n\\begin{aligned}\na &= b \\\\\nc &= d\n\\end{aligned}\n$$",
            r"恶意公式：$\text{\input{secret}}$，$\csname input\endcsname{secret}$，$\^^69nput{secret}$，$\def\x{\x}\x$。",
            r"其他绕过：$\begin{verbatim}x\end{verbatim}$，$\text{a$}$，$\text{a}$，$\text{a#1}$，$\text{a % c}$。",
            "$$\n\\openin1=secret \\readline1 to \\line\n$$",
            "![行情图](http://127.0.0.1:8100/ssrf.png)",
            "![泄露](/abs/path/other.pdf)",
            "[正常来源](https://example.com/report)",
            "[危险脚本](javascript:alert(1))",
            "[本地文件](file:///etc/passwd)",
        ])
        doc = self.render(source)
        math_texts = [node["c"][1] for node in nodes(doc, "Math")]
        self.assertTrue(any(r"EPS \times PE" in item for item in math_texts))
        self.assertTrue(any(r"\frac{A}{B}" in item for item in math_texts))
        self.assertTrue(any(r"\begin{aligned}" in item for item in math_texts))
        for dangerous in (r"\input", r"\openin", r"\csname", "^^", r"\def", "verbatim", "#1", "% c"):
            self.assertFalse(any(dangerous in item for item in math_texts), f"Unsafe math retained: {dangerous}")
        self.assertEqual(nodes(doc, "Image"), [])
        self.assertEqual([node["c"][2][0] for node in nodes(doc, "Link")], ["https://example.com/report"])

        with tempfile.NamedTemporaryFile("w", encoding="utf-8", suffix=".json", delete=False) as meta_file:
            meta_file.write(json.dumps({
                "title": r"A$\text{\input{meta_secret}}$B ![alt](http://127.0.0.1:8100/meta.png)",
            }))
            meta_path = meta_file.name
        try:
            command = [
                PANDOC,
                "--from=markdown+lists_without_preceding_blankline-raw_tex-raw_html-yaml_metadata_block-raw_attribute-latex_macros",
                "--standalone", "--metadata-file", meta_path, "--lua-filter", str(FILTER), "--to=latex",
            ]
            latex = subprocess.run(command, input=source, capture_output=True, text=True, encoding="utf-8", timeout=20, check=True).stdout
        finally:
            Path(meta_path).unlink(missing_ok=True)
        self.assertNotIn(r"\includegraphics", latex)
        self.assertNotIn(r"\input{", latex)
        self.assertNotIn(r"\openin", latex)
        self.assertNotIn(r"\csname", latex)
        self.assertNotIn("javascript:", latex)
        self.assertNotIn("file:///", latex)
        self.assertIn(r"\textbackslash input\{meta\_secret\}", latex)


if __name__ == "__main__":
    unittest.main()
