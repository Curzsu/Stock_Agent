"""BaoStock-backed A-share market data source and Baidu news crawler."""
import logging
import re
import urllib.parse
from typing import List, Optional

import baostock as bs
import pandas as pd
import requests
from bs4 import BeautifulSoup

from .utils import fetch_generic_data, format_fields

logger = logging.getLogger(__name__)

# K线数据的默认字段，包含股票的基本交易信息和财务指标
DEFAULT_K_FIELDS = [
    "date",        # 交易日期
    "code",        # 股票代码
    "open",        # 开盘价
    "high",        # 最高价
    "low",         # 最低价
    "close",       # 收盘价
    "preclose",    # 前收盘价
    "volume",      # 成交量
    "amount",      # 成交金额
    "adjustflag",  # 复权类型标识
    "turn",        # 换手率
    "tradestatus", # 交易状态
    "pctChg",      # 涨跌幅
    "peTTM",       # 市盈率TTM
    "pbMRQ",       # 市净率MRQ
    "psTTM",       # 市销率TTM
    "pcfNcfTTM",   # 市现率TTM
    "isST",        # 是否ST股票
]

# Baostock weekly/monthly endpoints reject daily-only fields such as
# preclose, pctChg and valuation metrics with error code 10004012.
PERIOD_K_FIELDS = [
    "date",
    "code",
    "open",
    "high",
    "low",
    "close",
    "volume",
    "amount",
    "adjustflag",
]

_SKIP_TITLE_KEYWORDS = ('官方网站', '百度百科', '移动官网')
_REDIRECT_URL_RE = re.compile(r'url=([^&]+)')


def get_k_fields(frequency: str, fields: Optional[List[str]]) -> List[str]:
    """Select valid default K-line fields without rewriting explicit input."""
    if fields is not None:
        return fields
    if (frequency or "d").lower() in {"w", "m"}:
        return PERIOD_K_FIELDS
    return DEFAULT_K_FIELDS


class BaostockDataSource:
    """基于 Baostock 的 A 股行情与财务数据源。"""

    def get_profit_data(self, code: str, year: str, quarter: int) -> pd.DataFrame:
        """使用Baostock获取季度盈利能力数据"""
        return fetch_generic_data(bs.query_profit_data, "Profitability", code=code, year=year, quarter=quarter)

    def get_operation_data(self, code: str, year: str, quarter: int) -> pd.DataFrame:
        """使用Baostock获取季度运营能力数据"""
        return fetch_generic_data(bs.query_operation_data, "Operation Capability", code=code, year=year, quarter=quarter)

    def get_growth_data(self, code: str, year: str, quarter: int) -> pd.DataFrame:
        """使用Baostock获取季度成长能力数据"""
        return fetch_generic_data(bs.query_growth_data, "Growth Capability", code=code, year=year, quarter=quarter)

    def get_balance_data(self, code: str, year: str, quarter: int) -> pd.DataFrame:
        """使用Baostock获取季度资产负债表数据（偿债能力）"""
        return fetch_generic_data(bs.query_balance_data, "Balance Sheet", code=code, year=year, quarter=quarter)

    def get_cash_flow_data(self, code: str, year: str, quarter: int) -> pd.DataFrame:
        """使用Baostock获取季度现金流量数据"""
        return fetch_generic_data(bs.query_cash_flow_data, "Cash Flow", code=code, year=year, quarter=quarter)

    def get_dupont_data(self, code: str, year: str, quarter: int) -> pd.DataFrame:
        """使用Baostock获取季度杜邦分析数据"""
        return fetch_generic_data(bs.query_dupont_data, "DuPont Analysis", code=code, year=year, quarter=quarter)

    def get_sz50_stocks(self, date: Optional[str] = None) -> pd.DataFrame:
        """使用Baostock获取深证50指数成分股"""
        return fetch_generic_data(bs.query_sz50_stocks, "SZSE 50", date=date)

    def get_hs300_stocks(self, date: Optional[str] = None) -> pd.DataFrame:
        """使用Baostock获取沪深300指数成分股"""
        return fetch_generic_data(bs.query_hs300_stocks, "CSI 300", date=date)

    def get_zz500_stocks(self, date: Optional[str] = None) -> pd.DataFrame:
        """使用Baostock获取中证500指数成分股"""
        return fetch_generic_data(bs.query_zz500_stocks, "CSI 500", date=date)

    def get_deposit_rate_data(self, start_date: Optional[str] = None, end_date: Optional[str] = None) -> pd.DataFrame:
        """使用Baostock获取基准存款利率"""
        return fetch_generic_data(bs.query_deposit_rate_data, "Deposit Rate", start_date=start_date, end_date=end_date)

    def get_loan_rate_data(self, start_date: Optional[str] = None, end_date: Optional[str] = None) -> pd.DataFrame:
        """使用Baostock获取基准贷款利率"""
        return fetch_generic_data(bs.query_loan_rate_data, "Loan Rate", start_date=start_date, end_date=end_date)

    def get_required_reserve_ratio_data(self, start_date: Optional[str] = None, end_date: Optional[str] = None, year_type: str = '0') -> pd.DataFrame:
        """使用Baostock获取存款准备金率数据"""
        return fetch_generic_data(
            bs.query_required_reserve_ratio_data,
            "Required Reserve Ratio",
            start_date=start_date,
            end_date=end_date,
            yearType=year_type,
        )

    def get_money_supply_data_month(self, start_date: Optional[str] = None, end_date: Optional[str] = None) -> pd.DataFrame:
        """使用Baostock获取月度货币供应量数据（M0、M1、M2）"""
        return fetch_generic_data(bs.query_money_supply_data_month, "Monthly Money Supply", start_date=start_date, end_date=end_date)

    def get_money_supply_data_year(self, start_date: Optional[str] = None, end_date: Optional[str] = None) -> pd.DataFrame:
        """使用Baostock获取年度货币供应量数据（M0、M1、M2 - 年末余额）"""
        return fetch_generic_data(bs.query_money_supply_data_year, "Yearly Money Supply", start_date=start_date, end_date=end_date)

    def get_trade_dates(self, start_date: Optional[str] = None, end_date: Optional[str] = None) -> pd.DataFrame:
        """获取指定时间范围内的交易日历数据"""
        return fetch_generic_data(bs.query_trade_dates, "Trade Dates", start_date=start_date, end_date=end_date)

    def get_historical_k_data(
        self,
        code: str,
        start_date: str,
        end_date: str,
        frequency: str = "d",
        adjust_flag: str = "3",
        fields: Optional[List[str]] = None,
    ) -> pd.DataFrame:
        """获取股票历史K线数据"""
        formatted_fields = format_fields(get_k_fields(frequency, fields), DEFAULT_K_FIELDS)
        logger.debug(f"Requesting fields from Baostock: {formatted_fields}")
        return fetch_generic_data(
            bs.query_history_k_data_plus,
            "K-data",
            code,
            formatted_fields,
            start_date=start_date,
            end_date=end_date,
            frequency=frequency,
            adjustflag=adjust_flag,
        )

    def get_stock_basic_info(self, code: str, fields: Optional[List[str]] = None) -> pd.DataFrame:
        """获取股票基本信息（如股票名称、交易状态等）"""
        result_df = fetch_generic_data(bs.query_stock_basic, "Basic Info", code=code)
        if fields:
            available_cols = [col for col in fields if col in result_df.columns]
            if not available_cols:
                raise ValueError(
                    f"None of the requested fields {fields} are available in the basic info result.")
            logger.debug(f"Selecting columns: {available_cols} from basic info for {code}")
            result_df = result_df[available_cols]
        return result_df

    def get_dividend_data(self, code: str, year: str, year_type: str = "report") -> pd.DataFrame:
        """获取股票分红派息数据"""
        return fetch_generic_data(
            bs.query_dividend_data,
            "Dividend",
            code=code,
            year=year,
            yearType=year_type,
        )

    def get_adjust_factor_data(self, code: str, start_date: str, end_date: str) -> pd.DataFrame:
        """获取股票复权因子数据"""
        return fetch_generic_data(
            bs.query_adjust_factor,
            "Adjustment Factor",
            code=code,
            start_date=start_date,
            end_date=end_date,
        )

    def get_performance_express_report(self, code: str, start_date: str, end_date: str) -> pd.DataFrame:
        """获取股票业绩快报数据（业绩快报）"""
        return fetch_generic_data(
            bs.query_performance_express_report,
            "Performance Express Report",
            code=code,
            start_date=start_date,
            end_date=end_date,
        )

    def get_forecast_report(self, code: str, start_date: str, end_date: str) -> pd.DataFrame:
        """获取股票业绩预告数据（业绩预告）"""
        return fetch_generic_data(
            bs.query_forecast_report,
            "Performance Forecast Report",
            code=code,
            start_date=start_date,
            end_date=end_date,
        )

    def get_stock_industry(self, code: Optional[str] = None, date: Optional[str] = None) -> pd.DataFrame:
        """获取股票行业分类数据"""
        return fetch_generic_data(bs.query_stock_industry, "Industry", code=code, date=date)

    def get_all_stock(self, date: Optional[str] = None) -> pd.DataFrame:
        """获取指定日期的全市场股票列表"""
        return fetch_generic_data(bs.query_all_stock, "All Stock List", day=date)

    def _extract_news_item(
        self,
        title_elem,
        container,
        *,
        fallback_parent_text: bool = False,
    ) -> Optional[dict]:
        link_elem = title_elem.find('a')
        if not link_elem:
            return None

        title = link_elem.get_text(strip=True)
        if not title or len(title) < 3:
            return None
        if any(skip in title for skip in _SKIP_TITLE_KEYWORDS):
            return None

        link = link_elem.get('href', '')
        if link.startswith('/link?url='):
            actual_url = _REDIRECT_URL_RE.search(link)
            if actual_url:
                try:
                    link = urllib.parse.unquote(actual_url.group(1))
                except Exception as e:
                    logger.warning(f"解析跳转链接失败: {e}")

        abstract = ''
        if container:
            abstract_elem = container.find(['div', 'span'], class_=lambda x: x and (
                'abstract' in str(x).lower() or
                'content' in str(x).lower() or
                'summary' in str(x).lower() or
                'c-abstract' in str(x) or
                'c-span' in str(x)
            ))
            if abstract_elem:
                abstract = abstract_elem.get_text(strip=True)
            elif fallback_parent_text:
                abstract = container.get_text(strip=True).replace(title, '', 1).strip()[:200]

        full_content = self._get_article_content(link) if link.startswith('http') else abstract
        if not full_content:
            full_content = abstract

        return {
            'title': title,
            'content': full_content,
            'link': link,
            'source': '百度新闻',
            'risk': '未分析',
            'sentiment': '未分析',
        }

    def crawl_news(self, query: str, top_k: int = 10) -> str:
        """
        从百度新闻搜索并爬取相关文章内容（风险/情感分析固定标记为未分析）。

        Args:
            query: 用户查询
            top_k: 返回的新闻数量

        Returns:
            格式化的新闻结果
        """
        try:
            encoded_query = urllib.parse.quote(query)
            search_url = f"https://www.baidu.com/s?tn=news&wd={encoded_query}&ie=utf-8"

            headers = {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
                'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8',
                'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
                'Accept-Encoding': 'gzip, deflate',
                'Connection': 'keep-alive',
                'Upgrade-Insecure-Requests': '1',
                'Sec-Fetch-Dest': 'document',
                'Sec-Fetch-Mode': 'navigate',
                'Sec-Fetch-Site': 'none',
                'Cache-Control': 'max-age=0',
                'Referer': 'https://www.baidu.com/',
            }

            session = requests.Session()
            session.headers.update(headers)
            try:
                session.get('https://www.baidu.com', timeout=10)
            except Exception:
                pass

            response = session.get(search_url, timeout=15)
            response.raise_for_status()
            logger.info(f"获取到响应，状态码: {response.status_code}, 长度: {len(response.content)}")

            response_text = response.text
            if '安全验证' in response_text:
                logger.warning("百度返回了安全验证页面，尝试使用备用方法")
                search_url = f"https://www.baidu.com/s?ie=utf-8&f=8&rsv_bp=1&tn=news&wd={encoded_query}"
                response = session.get(search_url, timeout=15)
                response_text = response.text

            try:
                soup = BeautifulSoup(response_text, 'html.parser')
            except Exception as e:
                logger.warning(f"使用text解析失败: {e}，尝试使用content")
                response.encoding = 'utf-8'
                soup = BeautifulSoup(response.content, 'html.parser', from_encoding='utf-8')

            title_tag = soup.find('title')
            page_title = title_tag.get_text() if title_tag else '无标题'
            logger.info(f"页面标题: {page_title}")

            if '安全验证' in response.text or 'timeout' in page_title.lower():
                logger.error("百度安全验证无法绕过，返回空结果")
                return "抱歉，百度搜索触发了安全验证，无法获取搜索结果。请稍后重试或使用其他搜索方式。"

            results: List[dict] = []
            seen_titles: set[str] = set()

            all_h3 = soup.find_all('h3')
            title_elements = [
                h3 for h3 in all_h3
                if h3.find('a') and any(
                    kw in ' '.join(str(c) for c in h3.get('class', [])).lower()
                    for kw in ('title', 'news', 'c-title')
                )
            ] or [h3 for h3 in all_h3 if h3.find('a')]
            logger.info(f"找到 {len(all_h3)} 个h3标签，其中 {len(title_elements)} 个可能是新闻标题")

            for title_elem in title_elements[:top_k * 2]:
                try:
                    item = self._extract_news_item(
                        title_elem, title_elem.find_parent(), fallback_parent_text=True,
                    )
                    if item and item['title'] not in seen_titles:
                        seen_titles.add(item['title'])
                        results.append(item)
                        logger.info(f"成功提取新闻: {item['title'][:50]}")
                        if len(results) >= top_k:
                            break
                except Exception as e:
                    logger.warning(f"提取标题时出错: {e}")

            if len(results) < top_k:
                search_results = soup.find_all(['div', 'article'], class_=lambda x: x and any(
                    kw in str(x).lower() for kw in ('result', 'news', 'c-result')
                ))
                for container in search_results[:top_k * 2]:
                    try:
                        title_elem = container.find('h3')
                        if not title_elem:
                            continue
                        item = self._extract_news_item(title_elem, container)
                        if item and item['title'] not in seen_titles:
                            seen_titles.add(item['title'])
                            results.append(item)
                            if len(results) >= top_k:
                                break
                    except Exception as e:
                        logger.warning(f"提取搜索结果时出错: {e}")

            if not results:
                return "未找到相关新闻。"

            output = "找到以下相关新闻：\n\n"
            for i, result in enumerate(results, 1):
                output += f"{i}. {result['title']}\n"
                output += f"   来源: {result['source']}\n"
                if result['content']:
                    content_preview = (
                        result['content'][:300] + "..." if len(result['content']) > 300 else result['content']
                    )
                    output += f"   内容: {content_preview}\n"
                output += f"   风险分析: {result['risk']}\n"
                output += f"   情感分析: {result['sentiment']}\n"
                output += f"   链接: {result['link']}\n\n"
            return output

        except Exception as e:
            logger.error(f"爬取新闻时出错: {e}")
            return f"爬取新闻时出错: {str(e)}"

    def _get_article_content(self, url: str) -> str:
        """获取文章的完整内容。"""
        try:
            headers = {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36'
            }
            response = requests.get(url, headers=headers, timeout=10)
            response.raise_for_status()

            soup = BeautifulSoup(response.content, 'html.parser')
            content_selectors = [
                'article p',
                '.article-content p',
                '.story-content p',
                '.post-content p',
                '.entry-content p',
                'p',
                '.content p',
            ]
            content_parts = []
            for selector in content_selectors:
                paragraphs = soup.select(selector)
                if paragraphs:
                    for p in paragraphs:
                        text = p.get_text(strip=True)
                        if text and len(text) > 30:
                            content_parts.append(text)
                    break
            return ' '.join(content_parts)
        except Exception as e:
            logger.warning(f"获取文章内容时出错: {e}")
            return ""
