"""Immutable search snapshots for listed Shanghai and Shenzhen A shares."""
import asyncio
import json
import logging
import re
import time
import unicodedata
from pathlib import Path

import baostock as bs
from pypinyin import lazy_pinyin
from rapidfuzz import fuzz, process

from finex_data.baostock_runtime import BaostockDataError, safe_query
from src.utils.stock_extractor import COMPANY_CODE_MAP

logger = logging.getLogger(__name__)
CACHE = Path(__file__).resolve().parents[1] / ".runtime" / "a-shares.json"
DAY = 86400
# Only curated short names may bypass confirmation. Legacy entries such as
# “湖南” or “中金” must compete with other companies sharing that prefix.
TRUSTED_ALIASES = {"茅台", "美的", "伊利", "中石油", "中石化", "中海油", "东鹏饮料集团", "隆基股份"}
# A short name can refer to multiple issuers. Such matches always require a choice.
AMBIGUOUS_NAMES = {"平安": ("601318", "000001"), "东鹏": ("605499", "003012")}


def normalize(text: str) -> str:
    return re.sub(r"\s+", "", unicodedata.normalize("NFKC", text)).upper()


def spelling(name: str) -> str:
    return "".join(lazy_pinyin(name)).lower()


def active_share(fields, row) -> bool:
    return all(row[fields.index(key)] == "1" for key in ("type", "status") if key in fields)


def fetch_shares(**filters) -> dict[str, str]:
    cursor = safe_query(lambda: bs.query_stock_basic(**filters))
    if cursor.error_code != "0" or not {"code", "code_name", "type", "status"} <= set(cursor.fields):
        raise BaostockDataError("证券目录查询失败")
    shares = {}
    while cursor.next():
        row = cursor.get_row_data()
        code = row[cursor.fields.index("code")]
        name = row[cursor.fields.index("code_name")].strip()
        if name and re.fullmatch(r"(sh\.6|sz\.[03])\d{5}", code) and active_share(cursor.fields, row):
            shares[code[3:]] = name
    return shares


class Directory:
    def __init__(self, shares: dict[str, str]):
        self.shares = shares
        self.names: dict[str, list[str]] = {}
        for code, name in shares.items():
            self.names.setdefault(normalize(name), []).append(code)
        self.official = {key: codes.copy() for key, codes in self.names.items()}
        for name, codes in AMBIGUOUS_NAMES.items():
            self.names.setdefault(name, []).extend(code for code in codes if code in shares)
        for alias, code in COMPANY_CODE_MAP.items():
            if code in shares:
                codes = self.names.setdefault(normalize(alias), [])
                if code not in codes:
                    codes.append(code)
        self.spellings = {name: spelling(name) for name in self.names}

    def suggest(self, text: str) -> list[str]:
        if len(text) < 2:
            return []
        prefix = [code for name, codes in self.names.items() if name.startswith(text) for code in codes]
        if prefix:
            # Prefer widely used names in the curated directory over provider row order.
            return sorted(dict.fromkeys(prefix), key=lambda code: self.shares[code] not in COMPANY_CODE_MAP)[:3]
        # Pinyin is indexed at refresh time, not recomputed for each security.
        scores = {}
        literal = process.extract(text, self.names.keys(), scorer=fuzz.ratio, score_cutoff=74, limit=6)
        phonetic = process.extract(spelling(text), self.spellings, scorer=fuzz.ratio, score_cutoff=88, limit=6)
        matches = [(name, score) for name, score, _ in literal]
        matches.extend((key, score) for _, score, key in phonetic)
        for name, score in matches:
            for code in self.names[name]:
                scores[code] = max(scores.get(code, 0), score)
        return sorted(scores, key=scores.get, reverse=True)[:3]


def validate_snapshot(shares):
    # A truncated first page must never replace a usable directory.
    if not isinstance(shares, dict) or len(shares) < 4000 or not all(
        re.fullmatch(r"[036]\d{5}", code) and isinstance(name, str) and name.strip()
        for code, name in shares.items()
    ):
        raise ValueError("证券目录不完整")


class DirectoryCache:
    def __init__(self, path: Path = CACHE):
        self.path = path
        self.index = None
        self.updated = 0

    def load(self):
        try:
            shares = json.loads(self.path.read_text(encoding="utf-8"))
            validate_snapshot(shares)
            self.index = Directory(shares)
            self.updated = self.path.stat().st_mtime
        except FileNotFoundError:
            pass
        except (OSError, ValueError):
            logger.warning("本地证券目录不可用，等待重新同步")

    def refresh(self):
        shares = fetch_shares()
        validate_snapshot(shares)
        if self.index and len(shares) < len(self.index.shares) * 0.95:
            raise ValueError("证券目录异常缩减")
        index = Directory(shares)
        self.path.parent.mkdir(parents=True, exist_ok=True)
        temporary = self.path.with_suffix(".tmp")
        temporary.write_text(json.dumps(shares, ensure_ascii=False), encoding="utf-8")
        temporary.replace(self.path)
        self.index = index
        self.updated = time.time()

    async def maintain(self):
        # Let the home page's initial market request finish before taking the shared provider lease.
        await asyncio.sleep(15)
        while True:
            delay = min(DAY, self.updated + DAY - time.time())
            if delay > 0:
                await asyncio.sleep(delay)
            try:
                await asyncio.to_thread(self.refresh)
            except Exception:
                logger.exception("证券目录更新失败，保留现有快照，一小时后重试")
                await asyncio.sleep(3600)
