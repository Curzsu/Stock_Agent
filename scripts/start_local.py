"""Start the local PostgreSQL database and FINEX server."""

import argparse
import os
import secrets
import subprocess
from pathlib import Path

import psycopg
import uvicorn
from dotenv import dotenv_values
from psycopg.conninfo import make_conninfo

from backend.accounts import migrate


ROOT = Path(__file__).resolve().parents[1]


def prepare_database(root: Path) -> str:
    config_path = root / ".env"
    settings = {**dotenv_values(config_path, interpolate=False), **os.environ}
    agent_database = dotenv_values(root / "agents" / ".env").get("DATABASE_URL")
    if agent_database == "":
        raise RuntimeError("请删除 agents/.env 中空的 DATABASE_URL，或填写现有数据库连接。")
    database_url = agent_database or settings.get("DATABASE_URL")
    if not database_url:
        password = settings.get("POSTGRES_PASSWORD")
        if not password:
            try:
                with os.fdopen(os.open(config_path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "w",
                               encoding="utf-8") as config:
                    password = secrets.token_urlsafe(32)
                    config.write(f"POSTGRES_PASSWORD={password}\n")
            except FileExistsError:
                password = dotenv_values(config_path, interpolate=False).get("POSTGRES_PASSWORD")
                if not password:
                    raise RuntimeError("请在项目根目录 .env 中填写 PostgreSQL 的 POSTGRES_PASSWORD。") from None

        postgres = {
            "POSTGRES_DB": settings.get("POSTGRES_DB") or "finex",
            "POSTGRES_USER": settings.get("POSTGRES_USER") or "finex",
            "POSTGRES_PORT": settings.get("POSTGRES_PORT") or "5432",
            "POSTGRES_PASSWORD": password,
        }
        compose_env = {**os.environ, **postgres}
        if settings.get("COMPOSE_PROJECT_NAME"):
            compose_env["COMPOSE_PROJECT_NAME"] = settings["COMPOSE_PROJECT_NAME"]
        try:
            subprocess.run(
                ["docker", "compose", "up", "-d", "--wait", "--wait-timeout", "90", "--no-recreate", "postgres"],
                cwd=root, env=compose_env, check=True,
            )
        except FileNotFoundError:
            raise RuntimeError("未找到 Docker，请安装并启动 Docker Desktop 或 Docker Engine。") from None
        except subprocess.CalledProcessError:
            raise RuntimeError("PostgreSQL 启动失败，请检查 Docker 状态和数据库端口。") from None

        database_url = make_conninfo(host="127.0.0.1", port=postgres["POSTGRES_PORT"],
                                     dbname=postgres["POSTGRES_DB"], user=postgres["POSTGRES_USER"],
                                     password=password)

    try:
        migrate(database_url)
    except psycopg.Error:
        raise RuntimeError("PostgreSQL 连接或迁移失败，请检查数据库配置和原有数据库凭据。") from None
    return database_url


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=8100)
    parser.add_argument("--reload", action="store_true")
    args = parser.parse_args()
    try:
        os.environ["DATABASE_URL"] = prepare_database(ROOT)
    except (OSError, RuntimeError) as exc:
        parser.exit(1, f"FINEX 启动失败。{exc}\n")
    print("PostgreSQL 已就绪，数据库迁移已完成。", flush=True)
    uvicorn.run("backend.server:app", host="127.0.0.1", port=args.port, reload=args.reload)


if __name__ == "__main__":
    main()
