"""Exercise the real async SDK with an offline provider and a virtual quota clock."""
import asyncio
import json
import os
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

import httpx

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "agents"))
from src.utils import model_quota as quota
from src.utils.chat_model import ChatOpenAI
from src.utils.workflow_builder import _wrap


def response():
    return httpx.Response(200, json={
        "id": "test", "object": "chat.completion", "created": 1, "model": "gemini-3.5-flash-lite",
        "choices": [{"index": 0, "finish_reason": "stop", "message": {"role": "assistant", "content": "ok"}}],
    })


def limited(message, headers=None):
    return httpx.Response(429, headers=headers, json=[{"error": {
        "code": 429, "message": message, "status": "RESOURCE_EXHAUSTED",
        "details": [{"@type": "type.googleapis.com/google.rpc.RetryInfo", "retryDelay": "1s"}],
    }}])


def model(client, **opts):
    return ChatOpenAI(api_key="test", model="gemini-3.5-flash-lite", http_async_client=client,
                      base_url="https://generativelanguage.googleapis.com/v1beta/openai/", **opts)


class ModelQuotaTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.clock = 0

        async def sleep(delay):
            await asyncio.sleep(0)
            self.clock += delay

        for p in (patch.dict(os.environ, {"GEMINI_REQUESTS_PER_MINUTE": "15"}),
                  patch.object(quota, "monotonic", lambda: self.clock), patch.object(quota, "sleep", sleep)):
            p.start()
            self.addCleanup(p.stop)

    async def test_four_independent_models_share_one_minute_budget(self):
        starts = []

        async def send():
            starts.append(self.clock)
            await asyncio.sleep(0)

        async def analyst():
            for _ in range(5):
                await quota.paced_request("gemini-3.5-flash-lite", send)

        await asyncio.gather(*(analyst() for _ in range(4)))
        self.assertEqual(len(starts), 20)
        self.assertGreaterEqual(starts[15] - starts[0], 60)
        self.assertTrue(all(b - a >= 4 for a, b in zip(starts, starts[1:])))

    async def test_429_waits_and_retries_same_turn_without_sdk_replay(self):
        requests = []

        def send(request):
            requests.append((self.clock, json.loads(request.content)["messages"]))
            if len(requests) == 1:
                return limited("Please retry in 59.634925276s.")
            return response()

        async with httpx.AsyncClient(transport=httpx.MockTransport(send)) as client:
            result = await model(client).ainvoke("keep this evidence")
            self.assertEqual(result.content, "ok")
            await model(client).ainvoke("another agent")
        self.assertEqual(len(requests), 3)
        self.assertEqual(requests[0][1], requests[1][1])
        self.assertGreaterEqual(requests[1][0], 60)
        self.assertGreaterEqual(requests[2][0] - requests[1][0], 4)

    async def test_exhausted_retries_block_replay_and_share_retry_after(self):
        starts = []

        def send(request):
            starts.append(self.clock)
            return limited("limit: 15", {"Retry-After": "20"}) if len(starts) < 4 else response()

        async with httpx.AsyncClient(transport=httpx.MockTransport(send)) as client:
            agent = model(client)

            async def run(state):
                await agent.ainvoke("test")

            result = await _wrap(run, "news", None, None)({})
            self.assertIn(quota.RATE_LIMITED, result["data"]["news_analysis_error"])
            await model(client).ainvoke("another agent")
        self.assertEqual(starts, [0, 21, 42, 63])

    def test_sdk_can_omit_error_body_from_exception_text(self):
        request = httpx.Request("POST", "https://example.invalid")
        daily = {"details": [{"violations": [{"quotaId": "RequestsPerDayPerProject"}]}]}
        for payload, body, expected in (
            ([{"error": {"message": "Requests per day exceeded"}}], None, None),
            ({"error": daily}, None, None),
            (None, {"code": "insufficient_quota"}, None),
            (None, {"details": [{"retryDelay": "12.5s"}]}, 13.5),
            ([{"error": {"message": "Please retry in 59.63s", "details": [{"retryDelay": "59s"}]}}], None, 60.63),
        ):
            with self.subTest(payload=payload, body=body):
                response = httpx.Response(429, request=request, json=payload)
                exc = quota.RateLimitError("Error code: 429", response=response, body=body)
                self.assertEqual(quota.retry_delay(exc), expected)

    def test_text_fallback_for_non_json_errors(self):
        response = httpx.Response(429, request=httpx.Request("POST", "https://example.invalid"), text="busy")
        exc = quota.RateLimitError("Please retry in 8s", response=response, body=None)
        self.assertEqual(quota.retry_delay(exc), 9)

    async def test_permanent_quota_does_not_retry(self):
        calls = []

        def send(request):
            calls.append(1)
            return limited("Requests per day exceeded")

        async with httpx.AsyncClient(transport=httpx.MockTransport(send)) as client:
            with self.assertRaisesRegex(RuntimeError, quota.QUOTA_EXHAUSTED):
                await model(client).ainvoke("test")
        self.assertEqual(len(calls), 1)

    async def test_busy_after_tool_call_retries_only_the_failed_turn(self):
        from langchain_core.tools import tool
        from langgraph.prebuilt import create_react_agent
        requests = []
        lookups = []

        @tool
        def lookup() -> str:
            """Read an offline test value."""
            lookups.append(1)
            return "verified data"

        def send(request):
            requests.append((self.clock, json.loads(request.content)["messages"]))
            if len(requests) == 1:
                payload = response().json()
                payload["choices"][0].update(finish_reason="tool_calls", message={
                    "role": "assistant", "content": None, "tool_calls": [{
                        "id": "a", "type": "function", "function": {"name": "lookup", "arguments": "{}"},
                        "extra_content": {"google": {"thought_signature": "signature"}},
                    }],
                })
                return httpx.Response(200, json=payload)
            if len(requests) in (2, 3):
                return httpx.Response(503, headers={"Retry-After": "7"}, json=[{"error": {
                    "message": "This model is currently experiencing high demand.", "status": "UNAVAILABLE",
                }}])
            return response()

        async with httpx.AsyncClient(transport=httpx.MockTransport(send)) as client:
            graph = create_react_agent(model(client), [lookup])
            result = await graph.ainvoke({"messages": [("user", "lookup")]})
        self.assertEqual(result["messages"][-1].content, "ok")
        self.assertEqual(len(requests), 4)
        self.assertEqual(lookups, [1])
        self.assertEqual(requests[1][1], requests[2][1])
        self.assertEqual(requests[1][1], requests[3][1])
        self.assertGreaterEqual(requests[2][0] - requests[1][0], 7)
        self.assertGreaterEqual(requests[3][0] - requests[2][0], 10)

    async def test_persistent_503_stops_without_restarting_analyst(self):
        attempts = []

        def send(request):
            attempts.append(self.clock)
            return httpx.Response(503, json={"error": {"message": "private server error"}})

        async with httpx.AsyncClient(transport=httpx.MockTransport(send)) as client:
            agent = model(client)

            async def run(state):
                await agent.ainvoke("test")

            result = await _wrap(run, "value", None, None)({})
            self.assertEqual(result["data"]["value_analysis_error"], quota.MODEL_BUSY)
            self.assertEqual(len(attempts), 3)
            with self.assertRaisesRegex(RuntimeError, "503"):
                await model(client, quota_retries=0).ainvoke("single attempt")
            self.assertEqual(len(attempts), 4)
