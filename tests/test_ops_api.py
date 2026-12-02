import unittest

from fastapi.testclient import TestClient

from backend.server import app


class LocalOpsTest(unittest.TestCase):
    def test_ops_and_compatible_delete_use_the_local_access_boundary(self):
        routes = (
            ("GET", "/ops", {}),
            ("GET", "/api/ops/users", {}),
            ("POST", "/api/ops/users", {"json": {"username": "alice", "password": "private-password"}}),
            ("DELETE", "/api/ops/users/00000000-0000-0000-0000-000000000000", {}),
            ("GET", "/api/ops/tasks", {}),
            ("DELETE", "/api/ops/tasks/missing", {}),
            ("GET", "/api/config/profiles", {}),
            ("DELETE", "/api/history/missing", {}),
            ("DELETE", "/api/analysis/missing", {}),
        )
        for host, peer, headers in (
            ("http://localhost", "203.0.113.4", {}),
            ("http://foreign.test", "127.0.0.1", {}),
            ("http://localhost", "127.0.0.1", {"Origin": "http://foreign.test"}),
        ):
            with TestClient(app, base_url=host, client=(peer, 50101)) as client:
                for method, path, kwargs in routes:
                    with self.subTest(host=host, peer=peer, headers=headers, path=path):
                        self.assertEqual(client.request(method, path, headers=headers, **kwargs).status_code, 403)

    def test_ops_writes_require_origin_and_hide_validation_inputs(self):
        with TestClient(app, base_url="http://localhost", client=("127.0.0.1", 50101)) as client:
            body = {"username": "alice", "password": "private-password"}
            self.assertEqual(client.post("/api/ops/users", json=body).status_code, 403)
            response = client.post("/api/ops/users", headers={"Origin": "http://localhost"}, json={
                **body, "username": "invalid user",
            })
            self.assertEqual(response.status_code, 422)
            self.assertNotIn(body["password"], response.text)
            self.assertEqual(response.headers["Cache-Control"], "no-store")
