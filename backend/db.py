"""Shared psycopg_pool connection pool lifecycle for PostgreSQL access."""

import atexit
import math
import os
import threading
from contextlib import contextmanager

from psycopg_pool import ConnectionPool


CONNECT_TIMEOUT_SECONDS = 5
MAX_IDLE_SECONDS = 300.0
MAX_LIFETIME_SECONDS = 3600.0

_pools: dict[str, ConnectionPool] = {}
_pools_lock = threading.Lock()


def pool_settings() -> tuple[int, int, float]:
    """Read and validate connection-pool bounds from environment variables."""
    min_size = int(os.getenv("FINEX_DB_POOL_MIN_SIZE", "1"))
    max_size = int(os.getenv("FINEX_DB_POOL_MAX_SIZE", "10"))
    timeout = float(os.getenv("FINEX_DB_POOL_TIMEOUT", "10"))
    if min_size < 0:
        raise ValueError("FINEX_DB_POOL_MIN_SIZE 不能小于 0")
    if max_size < max(min_size, 1):
        raise ValueError("FINEX_DB_POOL_MAX_SIZE 必须大于等于 FINEX_DB_POOL_MIN_SIZE 且至少为 1")
    if not math.isfinite(timeout) or timeout <= 0:
        raise ValueError("FINEX_DB_POOL_TIMEOUT 必须是大于 0 的有限秒数")
    return min_size, max_size, timeout


def get_connection_pool(database_url: str) -> ConnectionPool:
    """Return the open shared connection pool for the given database URL."""
    with _pools_lock:
        pool = _pools.get(database_url)
        if pool is not None and not pool.closed:
            return pool
        min_size, max_size, timeout = pool_settings()
        pool = ConnectionPool(
            database_url,
            min_size=min_size,
            max_size=max_size,
            timeout=timeout,
            max_idle=MAX_IDLE_SECONDS,
            max_lifetime=MAX_LIFETIME_SECONDS,
            kwargs={"connect_timeout": CONNECT_TIMEOUT_SECONDS},
            check=ConnectionPool.check_connection,
            name="finex",
            open=True,
        )
        _pools[database_url] = pool
        return pool


@contextmanager
def connection(database_url: str, *, row_factory=None):
    """Borrow a pooled connection and restore its row_factory on return."""
    pool = get_connection_pool(database_url)
    with pool.connection() as conn:
        if row_factory is None:
            yield conn
            return
        previous_factory = conn.row_factory
        conn.row_factory = row_factory
        try:
            yield conn
        finally:
            conn.row_factory = previous_factory


def close_connection_pools(database_url: str | None = None) -> None:
    """Close one or all cached connection pools outside the registry lock."""
    with _pools_lock:
        if database_url is None:
            pools = list(_pools.values())
            _pools.clear()
        else:
            pool = _pools.pop(database_url, None)
            pools = [pool] if pool is not None else []
    for pool in pools:
        pool.close()


atexit.register(close_connection_pools)
