"""Coordinate Gemini requests from independent ReAct loops in one FINEX server."""
import asyncio
from asyncio import sleep
import logging
import os
import random
import re
from time import monotonic
from weakref import WeakKeyDictionary

from openai import APIConnectionError, APIStatusError, RateLimitError

logger = logging.getLogger(__name__)
RATE_LIMITED = "模型请求频率已达上限，请稍后重试。"
QUOTA_EXHAUSTED = "模型配额不足，请检查模型额度或更换配置后重新发起研究。"
MODEL_BUSY = "模型服务暂时繁忙（503），请稍后重试。"
MODEL_UNAVAILABLE = "暂时无法连接模型服务，请稍后重试。"


def provider_message(error):
    # Agents wrap exceptions in strings. Only pass through known, sanitized messages.
    for message in (RATE_LIMITED, QUOTA_EXHAUSTED, MODEL_BUSY, MODEL_UNAVAILABLE):
        if message in str(error):
            return message
    return None


def _error_fields(data):
    """Read both Gemini's array envelope and the SDK's unwrapped error object."""
    if isinstance(data, list):
        for item in data:
            yield from _error_fields(item)
    elif isinstance(data, dict):
        for key, value in data.items():
            if key in {"error", "details", "violations"}:
                yield from _error_fields(value)
            elif key in {"message", "code", "type", "description", "quotaId", "retryDelay"} and isinstance(value, str):
                yield key, value


def retry_delay(exc: APIStatusError, default: float = 60.0) -> float | None:
    """SDK exception text may omit the quota reason and provider retry interval."""
    try:
        fields = list(_error_fields(exc.response.json()))
    except ValueError:
        fields = []
    if not fields:
        fields = list(_error_fields(exc.body))
    messages = [value for key, value in fields if key != "retryDelay"]
    message = (" ".join(messages) or str(exc)).lower()
    if isinstance(exc, RateLimitError) and re.search(r"per day|perday|daily|insufficient_quota|limit:\s*0\b", message):
        return None
    delays = re.findall(r"""(?:retry in\s+|retrydelay['"]?\s*:\s*['"])(\d+(?:\.\d+)?)s""", message)
    header = exc.response.headers.get("retry-after", "").strip()
    for key, value in fields:
        if key == "retryDelay" and re.fullmatch(r"\d+(?:\.\d+)?s", value):
            delays.append(value[:-1])
    if re.fullmatch(r"\d+(?:\.\d+)?", header):
        delays.append(header)
    # RetryInfo truncates fractional seconds. Do not race the provider's reset boundary.
    return max(map(float, delays), default=default) + 1.0


class RequestPacer:
    def __init__(self, rpm: int):
        self.interval = 60 / rpm + 0.05 if rpm > 0 else 0
        self.next_start = 0.0
        self.lock = asyncio.Lock()

    async def acquire(self):
        # FIFO admission only. Never hold the lock during a model or tool call.
        async with self.lock:
            while (delay := self.next_start - monotonic()) > 0:
                await sleep(delay)
            self.next_start = monotonic() + self.interval

    def defer(self, delay):
        self.next_start = max(self.next_start, monotonic() + delay)


_by_loop = WeakKeyDictionary()


def pacer_for(model: str) -> RequestPacer:
    # Different profiles can share the same Google project. Never key on or store credentials.
    model = model.removeprefix("models/").lower()
    pacers = _by_loop.setdefault(asyncio.get_running_loop(), {})
    if model not in pacers:
        default = 15 if model == "gemini-3.5-flash-lite" else 0
        pacers[model] = RequestPacer(int(os.getenv("GEMINI_REQUESTS_PER_MINUTE", default)))
    return pacers[model]


async def paced_request(model, send, *, retries=2):
    pacer = pacer_for(model)
    for attempt in range(retries + 1):
        await pacer.acquire()
        try:
            return await send()
        except RateLimitError as exc:
            delay = retry_delay(exc)
            if delay is None:
                raise RuntimeError(QUOTA_EXHAUSTED) from None
            reason = RATE_LIMITED
        except (APIStatusError, APIConnectionError) as exc:
            # Gemini SDK retries are disabled. Recover the failed turn here so
            # the preceding tool messages and thought signatures stay intact.
            status = getattr(exc, "status_code", None)
            if status is not None and status not in {408, 500, 502, 503, 504}:
                raise
            reason = MODEL_BUSY if status == 503 else MODEL_UNAVAILABLE
            delay = 5 * 2**attempt + random.uniform(0, 1)
            if isinstance(exc, APIStatusError):
                delay = max(delay, retry_delay(exc, default=0))
        pacer.defer(delay)
        if attempt == retries or delay > 120:
            raise RuntimeError(reason)
        logger.warning("%s 等待至少 %.1f 秒后重试当前模型轮次 (%d/%d)", reason, delay, attempt + 1, retries)
