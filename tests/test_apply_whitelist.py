"""Unit tests for scripts/apply_whitelist.py."""

from __future__ import annotations

import json
import sqlite3
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))

import apply_whitelist  # noqa: E402


def _seed_db(db_path: Path) -> None:
    conn = sqlite3.connect(str(db_path))
    cur = conn.cursor()
    cur.execute(
        """
        CREATE TABLE models (
            id INTEGER PRIMARY KEY,
            platform TEXT NOT NULL,
            model_id TEXT NOT NULL,
            enabled INTEGER NOT NULL DEFAULT 1,
            supports_tools INTEGER NOT NULL DEFAULT 0
        )
        """
    )
    cur.execute(
        """
        CREATE TABLE fallback_config (
            model_db_id INTEGER PRIMARY KEY,
            priority INTEGER NOT NULL,
            enabled INTEGER NOT NULL DEFAULT 1
        )
        """
    )
    cur.executemany(
        "INSERT INTO models (id, platform, model_id, enabled, supports_tools) VALUES (?, ?, ?, ?, ?)",
        [
            (1, "groq", "qwen/qwen3.8-27b", 0, 0),
            (2, "cerebras", "gpt-oss-120b", 0, 0),
            (3, "groq", "deepseek-r1-distill-llama-70b", 1, 1),
            (4, "google", "legacy-unused-model", 1, 1),
        ],
    )
    cur.execute("INSERT INTO fallback_config (model_db_id, priority, enabled) VALUES (4, 1, 1)")
    conn.commit()
    conn.close()


class ApplyWhitelistTests(unittest.TestCase):
    def test_apply_whitelist_sets_sequential_priorities_and_disables_others(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            db_path = Path(tmp) / "freeapi.db"
            _seed_db(db_path)

            whitelist = [
                ("groq", "qwen/qwen3.8-27b"),
                ("cerebras", "gpt-oss-120b"),
                ("nvidia", "non-existent-model"),
            ]
            result = apply_whitelist.apply_whitelist(db_path, whitelist=whitelist)

            self.assertEqual(result["matched_count"], 2)
            self.assertEqual(result["enabled_count"], 2)
            self.assertEqual(result["missing"], [("nvidia", "non-existent-model")])

            conn = sqlite3.connect(str(db_path))
            cur = conn.cursor()
            cur.execute("SELECT id, enabled, supports_tools FROM models ORDER BY id")
            self.assertEqual(
                cur.fetchall(),
                [
                    (1, 1, 1),
                    (2, 1, 1),
                    (3, 0, 0),  # r1-distill disabled and tools cleared
                    (4, 0, 1),  # non-whitelisted model disabled
                ],
            )
            cur.execute("SELECT model_db_id, priority, enabled FROM fallback_config ORDER BY priority")
            self.assertEqual(cur.fetchall(), [(1, 1, 1), (2, 2, 1)])
            conn.close()

    def test_dry_run_does_not_mutate_database(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            db_path = Path(tmp) / "freeapi.db"
            _seed_db(db_path)

            result = apply_whitelist.apply_whitelist(
                db_path,
                whitelist=[("groq", "qwen/qwen3.8-27b")],
                dry_run=True,
            )
            self.assertTrue(result["dry_run"])
            self.assertEqual(result["matched_count"], 1)
            self.assertEqual(result["enabled_count"], 2)  # original rows 3 & 4 unchanged

    def test_load_whitelist_file_supports_dicts_and_lists(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            cfg = Path(tmp) / "wl.json"
            cfg.write_text(
                json.dumps(
                    [
                        ["groq", "qwen/qwen3.8-27b"],
                        {"platform": "mistral", "model_id": "codestral-latest"},
                    ]
                ),
                encoding="utf-8",
            )
            loaded = apply_whitelist.load_whitelist_file(cfg)
            self.assertEqual(
                loaded,
                [("groq", "qwen/qwen3.8-27b"), ("mistral", "codestral-latest")],
            )


if __name__ == "__main__":
    unittest.main()
