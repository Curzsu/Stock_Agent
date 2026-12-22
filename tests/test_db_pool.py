import os
import tempfile
import unittest
from contextlib import contextmanager
from unittest.mock import MagicMock, patch

from fastapi import HTTPException
from fastapi.testclient import TestClient
import psycopg
from psycopg.rows import dict_row, tuple_row
from psycopg_pool import ConnectionPool, PoolTimeout

from backend import accounts, db, server
from backend.tasks import TaskDatabaseError, TaskStore


class FakeConn:
    def __init__(self, row_factory=tuple_row):
        self.row_factory = row_factory
        self.entered_tx = False
        self.exited_tx = False

    @contextmanager
    def transaction(self):
        self.entered_tx = True
        try:
            yield self
        finally:
            self.exited_tx = True


class FakePool:
    def __init__(self, conninfo="", **kwargs):
        self.conninfo = conninfo
        self.kwargs = kwargs
        self.closed = False
        self.conn = FakeConn()
        self.close_calls = 0

    @contextmanager
    def connection(self):
        yield self.conn

    def close(self):
        self.closed = True
        self.close_calls += 1


class TestDatabasePool(unittest.TestCase):
    def tearDown(self):
        db.close_connection_pools()

    def test_pool_settings_defaults_and_overrides(self):
        with patch.dict(os.environ, {}, clear=True):
            self.assertEqual(db.pool_settings(), (1, 10, 10.0))
        with patch.dict(os.environ, {
            "FINEX_DB_POOL_MIN_SIZE": "2",
            "FINEX_DB_POOL_MAX_SIZE": "16",
            "FINEX_DB_POOL_TIMEOUT": "7.5",
        }):
            self.assertEqual(db.pool_settings(), (2, 16, 7.5))
        with patch.dict(os.environ, {
            "FINEX_DB_POOL_MIN_SIZE": "0",
            "FINEX_DB_POOL_MAX_SIZE": "1",
        }):
            self.assertEqual(db.pool_settings(), (0, 1, 10.0))

    def test_pool_settings_rejects_invalid_values(self):
        cases = (
            {"FINEX_DB_POOL_MIN_SIZE": "-1"},
            {"FINEX_DB_POOL_MAX_SIZE": "0"},
            {"FINEX_DB_POOL_MIN_SIZE": "5", "FINEX_DB_POOL_MAX_SIZE": "4"},
            {"FINEX_DB_POOL_TIMEOUT": "0"},
            {"FINEX_DB_POOL_TIMEOUT": "-1"},
            {"FINEX_DB_POOL_TIMEOUT": "nan"},
            {"FINEX_DB_POOL_TIMEOUT": "inf"},
        )
        for overrides in cases:
            with self.subTest(overrides=overrides), patch.dict(os.environ, overrides):
                with self.assertRaises(ValueError):
                    db.pool_settings()

    def test_pool_is_reused_per_url_and_recreated_after_close(self):
        created = []

        def make_pool(conninfo, **kwargs):
            pool = FakePool(conninfo, **kwargs)
            created.append(pool)
            return pool

        with patch.object(db, "ConnectionPool", side_effect=make_pool) as pool_cls:
            pool_cls.check_connection = ConnectionPool.check_connection
            first = db.get_connection_pool("postgresql://one/db")
            same = db.get_connection_pool("postgresql://one/db")
            second = db.get_connection_pool("postgresql://two/db")
            self.assertIs(first, same)
            self.assertIsNot(first, second)
            self.assertEqual(first.kwargs["min_size"], 1)
            self.assertEqual(first.kwargs["max_size"], 10)
            self.assertEqual(first.kwargs["timeout"], 10.0)
            self.assertEqual(first.kwargs["kwargs"], {"connect_timeout": db.CONNECT_TIMEOUT_SECONDS})
            self.assertIs(first.kwargs["check"], ConnectionPool.check_connection)
            self.assertTrue(first.kwargs["open"])

            db.close_connection_pools("postgresql://one/db")
            self.assertEqual(first.close_calls, 1)
            self.assertEqual(second.close_calls, 0)
            reopened = db.get_connection_pool("postgresql://one/db")
            self.assertIsNot(reopened, first)

            db.close_connection_pools()
            self.assertEqual(reopened.close_calls, 1)
            self.assertEqual(second.close_calls, 1)
        self.assertEqual(len(created), 3)

    def test_connection_restores_row_factory_on_success_and_error(self):
        fake_pool = FakePool()
        with patch.object(db, "ConnectionPool", return_value=fake_pool):
            with db.connection("postgresql://one/db", row_factory=dict_row) as conn:
                self.assertIs(conn.row_factory, dict_row)
            self.assertIs(fake_pool.conn.row_factory, tuple_row)

            with self.assertRaisesRegex(RuntimeError, "boom"):
                with db.connection("postgresql://one/db", row_factory=dict_row) as conn:
                    self.assertIs(conn.row_factory, dict_row)
                    raise RuntimeError("boom")
            self.assertIs(fake_pool.conn.row_factory, tuple_row)

    def test_account_db_uses_pool_and_maps_pool_timeout_to_503(self):
        fake_pool = FakePool()
        with patch.dict(os.environ, {"DATABASE_URL": "postgresql://accounts/db"}), \
                patch.object(db, "ConnectionPool", return_value=fake_pool), \
                patch.object(accounts.psycopg, "connect", side_effect=AssertionError("should not connect directly")):
            with accounts.account_db() as conn:
                self.assertIs(conn, fake_pool.conn)

        with patch.dict(os.environ, {"DATABASE_URL": "postgresql://accounts/db"}), \
                patch.object(accounts, "connection", side_effect=PoolTimeout("exhausted")):
            with self.assertRaises(HTTPException) as rejected:
                with accounts.account_db():
                    pass
        self.assertEqual(rejected.exception.status_code, 503)

    def test_task_store_uses_pooled_dict_row_and_maps_pool_timeout_to_503(self):
        fake_pool = FakePool()
        with tempfile.TemporaryDirectory() as report_dir:
            store = TaskStore("postgresql://tasks/db", report_dir, "")
            with patch.object(db, "ConnectionPool", return_value=fake_pool), \
                    patch("backend.tasks.psycopg.connect", side_effect=AssertionError("should not connect directly")):
                with store.transaction(startup=True) as conn:
                    self.assertIs(conn, fake_pool.conn)
                    self.assertIs(conn.row_factory, dict_row)
                    self.assertTrue(conn.entered_tx)
                self.assertTrue(fake_pool.conn.exited_tx)
                self.assertIs(fake_pool.conn.row_factory, tuple_row)

            with patch("backend.tasks.connection", side_effect=PoolTimeout("exhausted")):
                with self.assertRaises(TaskDatabaseError) as rejected:
                    with store.transaction(startup=True):
                        pass
        self.assertEqual(rejected.exception.status_code, 503)
        self.assertTrue(rejected.exception.retryable)

    def test_lifespan_closes_pools_on_shutdown(self):
        with patch.dict(os.environ, {}, clear=True), \
                patch.object(server, "close_connection_pools") as close_pools:
            with TestClient(server.app, base_url="http://localhost", client=("127.0.0.1", 50100)):
                pass
        close_pools.assert_called_once_with()

    def test_lifespan_closes_pools_when_startup_recovery_fails(self):
        fake_store = MagicMock()
        fake_runner = MagicMock()
        fake_store.claim_runner.return_value = fake_runner
        fake_store.recover.side_effect = RuntimeError("recover failed")
        with patch.dict(os.environ, {"DATABASE_URL": "postgresql://tasks/db"}), \
                patch.object(server.TaskStore, "from_environment", return_value=fake_store), \
                patch.object(server, "close_connection_pools") as close_pools:
            with self.assertRaisesRegex(RuntimeError, "recover failed"):
                with TestClient(server.app, base_url="http://localhost", client=("127.0.0.1", 50100)):
                    pass
        fake_runner.close.assert_called_once_with()
        close_pools.assert_called_once_with()


@unittest.skipUnless(os.getenv("FINEX_TEST_DATABASE_URL"), "Requires FINEX_TEST_DATABASE_URL")
class TestPostgresPoolIntegration(unittest.TestCase):
    def tearDown(self):
        db.close_connection_pools()

    def test_account_db_and_task_store_share_pool_and_preserve_row_factories(self):
        database_url = os.environ["FINEX_TEST_DATABASE_URL"]
        with tempfile.TemporaryDirectory() as report_dir, \
                patch.dict(os.environ, {
                    "DATABASE_URL": database_url,
                    "FINEX_DB_POOL_MIN_SIZE": "1",
                    "FINEX_DB_POOL_MAX_SIZE": "1",
                }):
            store = TaskStore(database_url, report_dir, "")
            with accounts.account_db() as conn:
                first_row = conn.execute("SELECT pg_backend_pid() AS pid").fetchone()
            with store.transaction(startup=True) as conn:
                dict_result = conn.execute("SELECT pg_backend_pid() AS pid").fetchone()
            with accounts.account_db() as conn:
                last_row = conn.execute("SELECT pg_backend_pid() AS pid").fetchone()

            self.assertIsInstance(first_row, tuple)
            self.assertIsInstance(dict_result, dict)
            self.assertIsInstance(last_row, tuple)
            self.assertEqual(first_row[0], dict_result["pid"])
            self.assertEqual(first_row[0], last_row[0])

            pool = db.get_connection_pool(database_url)
            db.close_connection_pools(database_url)
            self.assertTrue(pool.closed)
            with psycopg.connect(database_url) as conn:
                self.assertEqual(conn.execute("SELECT 1").fetchone(), (1,))
