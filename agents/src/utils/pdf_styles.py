"""Prepare lossless Markdown and Eisvogel metadata; theme lives in pdf_templates."""

import os
import re
from dataclasses import dataclass
from datetime import datetime
from decimal import Decimal

from src.utils.report_presentation import polish_report_markdown


_STOCK_CODE_RE = re.compile(r"[（(](?:s[hz]\.)?(\d{5,6})[)）]")
_HEADING_RE = re.compile(r"^(#{1,6})[ \t]+(.+?)\s*$")
_FENCE_RE = re.compile(r"^ {0,3}(`{3,}|~{3,})")


@dataclass(frozen=True)
class ReportDocument:
    markdown: str
    metadata: dict


def extract_title_info(raw_title: str) -> dict[str, str]:
    """Accept sh./sz./bare stock codes, including full-width parentheses."""
    match = _STOCK_CODE_RE.search(raw_title)
    return {
        "company_name": _STOCK_CODE_RE.sub("", raw_title).replace("综合分析报告", "").strip(),
        "stock_code": match.group(1) if match else "",
    }


def _prepare_markdown(content: str) -> tuple[str, str, list[str]]:
    """Remove the duplicate cover title/TOC marker without discarding prose.

    Preserve fenced code verbatim. When an H1 report title is removed, promote
    the remaining headings one level for Eisvogel's section numbering and TOC.
    """
    lines = content.lstrip("\ufeff").splitlines()
    fence = None
    title = ""
    body = []
    advice_level = None
    forecasts = []
    for line in lines:
        marker = _FENCE_RE.match(line)
        if marker:
            token = marker.group(1)
            if fence is None:
                fence = token
            elif token[0] == fence[0] and len(token) >= len(fence) and not line[marker.end():].strip():
                fence = None
            body.append((line, True))
            continue
        if fence:
            body.append((line, True))
            continue
        heading = _HEADING_RE.match(line)
        if not title and heading and len(heading.group(1)) == 1:
            title = heading.group(2).rstrip("#").strip()
            continue
        if line.strip().upper() == "[TOC]":
            continue
        if heading:
            level = len(heading.group(1))
            if heading.group(2).rstrip("#").strip() == "投资建议":
                advice_level = level
            elif advice_level is not None and level <= advice_level:
                advice_level = None
        if advice_level is not None:
            forecast = re.fullmatch(r" {0,3}- \*\*预期超额涨跌幅[：:]\*\*[ \t]*(.*)", line)
            if forecast:
                forecasts.append(forecast.group(1).strip())
        body.append((line, False))

    rendered = []
    for line, code in body:
        heading = _HEADING_RE.match(line) if not code else None
        if title and heading and len(heading.group(1)) > 1:
            line = line[1:]
        rendered.append(line)
    return title, "\n".join(rendered).strip("\n") + "\n", forecasts


def _rating_metadata(forecasts: list[str]) -> dict[str, str]:
    if not forecasts:
        return {}
    if len(forecasts) != 1:
        return {"finex-rating": "暂不评级"}
    match = re.fullmatch(r"([+-]?[0-9]{1,6}(?:\.[0-9]{1,6})?)\s*[%％]", forecasts[0])
    if not match:
        return {"finex-rating": "暂不评级"}

    forecast = match.group(1)
    excess = Decimal(forecast)
    # Resolve shared endpoints in the published ranges at +20, +5 and -10.
    if excess >= 20:
        rating = "买入"
    elif excess >= 5:
        rating = "增持"
    elif excess <= -10:
        rating = "卖出"
    else:
        rating = "持有"
    return {"finex-rating": rating, "finex-rating-excess": f"{forecast}%"}


def extract_report_rating(md_content: str) -> str:
    """Use the same forecast and thresholds as the PDF rating."""
    _, _, forecasts = _prepare_markdown(polish_report_markdown(md_content))
    return _rating_metadata(forecasts).get("finex-rating", "暂不评级")


def _plain_metadata_text(value: str) -> str:
    return re.sub(r"[\x00-\x1f\x7f]+", " ", str(value or "")).strip()


def prepare_report(
    md_content: str,
    company_name: str = "",
    stock_code: str = "",
    analysis_date: str = "",
) -> ReportDocument:
    """Use native Pandoc Markdown for tables, equations, lists and links."""
    title, markdown, forecasts = _prepare_markdown(polish_report_markdown(md_content))
    info = extract_title_info(title)
    company = _plain_metadata_text(company_name or info["company_name"]) or "金融分析报告"
    code = _plain_metadata_text(stock_code or info["stock_code"])
    for prefix in ("sh.", "sz."):
        code = code.removeprefix(prefix)
    date = _plain_metadata_text(analysis_date) or datetime.now().strftime("%Y-%m-%d")
    cjk_font = os.getenv("PDF_CJK_FONT") or (
        "Microsoft YaHei" if os.name == "nt" else "FandolHei-Regular.otf"
    )
    if re.search(r"[\\{}$%#&^_~\x00-\x1f\x7f]", cjk_font):
        raise ValueError("PDF_CJK_FONT 包含无效字符")
    latin_options = [
        "BoldFont=texgyreheros-bold.otf",
        "ItalicFont=texgyreheros-italic.otf",
        "BoldItalicFont=texgyreheros-bolditalic.otf",
    ]
    metadata = {
        "title": company,
        "subtitle": f"综合分析报告  /  {code}" if code else "综合分析报告",
        "author": ["FINEX 研究手记"],
        "date": date,
        "titlepage": True,
        "titlepage-color": "FFF8EF",
        "titlepage-text-color": "3F3A36",
        "titlepage-rule-color": "D98267",
        "titlepage-rule-height": 0,
        "toc-title": "阅读目录",
        "toc-own-page": True,
        "colorlinks": True,
        "hyperrefoptions": ["hypertexnames=false"],
        "linkcolor": "FinexClay",
        "urlcolor": "FinexSageDark",
        "header-left": "FINEX  /  研究手记",
        "header-right": code or "综合分析报告",
        "footer-left": company,
        "footer-center": "慢慢读，认真想。",
        "mainfont": "texgyreheros-regular.otf",
        "mainfontoptions": latin_options,
        "sansfont": "texgyreheros-regular.otf",
        "sansfontoptions": latin_options,
        "monofont": "lmmono10-regular.otf",
        "CJKmainfont": cjk_font,
        "CJKsansfont": cjk_font,
        "CJKmonofont": cjk_font,
        "CJKoptions": ["AutoFakeBold=1.8"],
        "fontsize": "11pt",
        "linestretch": 1.28,
        "geometry": ["margin=23mm", "top=26mm", "headheight=18pt", "headsep=8mm"],
        "table-use-row-colors": True,
        "caption-justification": "raggedright",
        "lang": "en-US",
        **_rating_metadata(forecasts),
    }
    return ReportDocument(markdown, metadata)
