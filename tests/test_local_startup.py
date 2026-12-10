import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from dotenv import dotenv_values
from psycopg.conninfo import conninfo_to_dict

from scripts import start_local


class TestLocalStartup(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name)
        environment = patch.dict("os.environ", clear=True)
        self.startup_env = environment.start()
        self.addCleanup(environment.stop)

    def test_first_start_persists_credentials_used_by_subsequent_starts(self):
        with patch.object(start_local, "migrate") as migrate, patch.object(subprocess, "run") as run:
            first = start_local.prepare_database(self.root)
            second = start_local.prepare_database(self.root)

        config = dotenv_values(self.root / ".env")
        self.assertEqual(second, first)
        self.assertGreaterEqual(len(config["POSTGRES_PASSWORD"]), 32)
        self.assertEqual(conninfo_to_dict(first), {
            "host": "127.0.0.1", "port": "5432", "dbname": "finex", "user": "finex",
            "password": config["POSTGRES_PASSWORD"],
        })
        self.assertEqual(run.call_count, 2)
        for call in run.call_args_list:
            self.assertEqual(call.args[0], ["docker", "compose", "up", "-d", "--wait", "--wait-timeout",
                                            "90", "--no-recreate", "postgres"])
            self.assertEqual(call.kwargs["cwd"], self.root)
            self.assertEqual(call.kwargs["env"]["POSTGRES_PASSWORD"], config["POSTGRES_PASSWORD"])
        self.assertEqual(migrate.call_count, 2)
        migrate.assert_called_with(first)

    def test_local_settings_reuse_existing_database_and_port(self):
        config = self.root / ".env"
        content = "COMPOSE_PROJECT_NAME=finex-existing\nPOSTGRES_PORT=55432\nPOSTGRES_PASSWORD='test:#$password'\n"
        config.write_text(content, encoding="utf-8")
        with patch.object(start_local, "migrate"), patch.object(subprocess, "run") as run:
            info = conninfo_to_dict(start_local.prepare_database(self.root))

        self.assertEqual(info["port"], "55432")
        self.assertEqual(info["password"], "test:#$password")
        self.assertEqual(run.call_args.kwargs["env"]["COMPOSE_PROJECT_NAME"], "finex-existing")
        self.assertEqual(config.read_text(encoding="utf-8"), content)

    def test_explicit_connection_is_migrated_without_docker(self):
        self.startup_env["DATABASE_URL"] = "postgresql://example.test/finex"
        with patch.object(start_local, "migrate") as migrate, patch.object(subprocess, "run") as run:
            resolved = start_local.prepare_database(self.root)

        run.assert_not_called()
        migrate.assert_called_once_with(self.startup_env["DATABASE_URL"])
        self.assertEqual(resolved, self.startup_env["DATABASE_URL"])
        self.assertFalse((self.root / ".env").exists())

    def test_compose_failure_stops_before_migration(self):
        failure = subprocess.CalledProcessError(1, ["docker", "compose", "up"])
        with patch.object(start_local, "migrate") as migrate, patch.object(subprocess, "run", side_effect=failure):
            with self.assertRaisesRegex(RuntimeError, "PostgreSQL"):
                start_local.prepare_database(self.root)

        migrate.assert_not_called()
