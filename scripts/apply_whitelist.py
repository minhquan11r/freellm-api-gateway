#!/usr/bin/env python3
"""Apply a curated multi-provider model whitelist and sequential fallback priorities."""

from __future__ import annotations

import argparse
import json
import os
import sqlite3
import sys
from pathlib import Path
from typing import Iterable, Sequence, Tuple

# Default priority-ordered fallback chain across free-tier and custom providers.
DEFAULT_WHITELIST: list[Tuple[str, str]] = [
    # Tier 1: Ultra-low-latency LPUs (Groq, Cerebras)
    ("groq", "qwen/qwen3.8-27b"),
    ("cerebras", "qwen-3.8-27b"),
    ("groq", "openai/gpt-oss-120b"),
    ("cerebras", "gpt-oss-120b"),
    # Tier 2: High-throughput general & coding providers (Mistral, Cloudflare, Cohere)
    ("mistral", "codestral-latest"),
    ("cloudflare", "@cf/meta/llama-3.3-70b-instruct-fp8-fast"),
    ("cloudflare", "@cf/qwen/qwen2.5-coder-32b-instruct"),
    ("cohere", "command-a-03-2025"),
    # Tier 3: Google Gemini Flash series
    ("google", "gemini-3.7-flash"),
    ("google", "gemini-3.5-flash"),
    ("google", "gemini-3-flash-preview"),
    # Tier 4: NVIDIA NIM endpoints
    ("nvidia", "nvidia/nemotron-3.5-super-vl-120b-a12b"),
    ("nvidia", "mistralai/mistral-large-4-1t-a52b"),
    ("nvidia", "minimaxai/minimax-m3.1-flash"),
    ("nvidia", "deepseek-ai/deepseek-v4.1-flash"),
    ("nvidia", "z-ai/glm-5.3-flash"),
    ("nvidia", "nvidia/nemotron-3.5-lightning-30b-a3b"),
    ("nvidia", "poolside/laguna-xs-2.1"),
    # Tier 5: Custom / SambaNova endpoints
    ("custom", "DeepSeek-V3.2"),
    ("custom", "DeepSeek-V3.1"),
    ("custom", "Meta-Llama-3.3-70B-Instruct"),
    # Tier 6: OVH AI endpoints
    ("ovh", "Qwen3.5-397B-A17B"),
    ("ovh", "Qwen3.6-27B"),
    ("ovh", "Meta-Llama-3_3-70B-Instruct"),
    ("ovh", "Mistral-Small-3.2-24B-Instruct-2506"),
    # Tier 7: OpenRouter free-tier models
    ("openrouter", "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free"),
    ("openrouter", "nvidia/nemotron-3.5-lightning:free"),
    ("openrouter", "nvidia/nemotron-3-ultra-550b-a55b:free"),
    ("openrouter", "cohere/north-mini-code:free"),
    # Tier 8: Local / self-hosted GPU fallback
    ("custom", "qwen3.8:latest"),
]


def load_whitelist_file(config_path: str | Path) -> list[Tuple[str, str]]:
    """Load a JSON array of [platform, model_id] or {platform, model_id} entries."""
    raw = json.loads(Path(config_path).read_text(encoding="utf-8"))
    entries: list[Tuple[str, str]] = []
    for item in raw:
        if isinstance(item, dict):
            entries.append((str(item["platform"]), str(item["model_id"])))
        elif isinstance(item, (list, tuple)) and len(item) == 2:
            entries.append((str(item[0]), str(item[1])))
        else:
            raise ValueError(f"Unsupported whitelist entry format: {item!r}")
    return entries


def apply_whitelist(
    db_path: str | Path,
    whitelist: Sequence[Tuple[str, str]] = DEFAULT_WHITELIST,
    dry_run: bool = False,
) -> dict[str, object]:
    """Reset fallback_config and enable only whitelisted models in priority order."""
    conn = sqlite3.connect(str(db_path))
    try:
        cur = conn.cursor()
        matched: list[Tuple[int, str, str, int]] = []
        missing: list[Tuple[str, str]] = []

        for priority, (platform, model_id) in enumerate(whitelist, start=1):
            cur.execute(
                "SELECT id FROM models WHERE platform = ? AND model_id = ?",
                (platform, model_id),
            )
            rows = cur.fetchall()
            if rows:
                for (mid,) in rows:
                    matched.append((mid, platform, model_id, priority))
            else:
                missing.append((platform, model_id))

        if not dry_run:
            # Disable distilled reasoning models from tool-calling paths
            cur.execute(
                "UPDATE models SET supports_tools = 0, enabled = 0 WHERE model_id LIKE ?",
                ("%r1%distill%",),
            )
            cur.execute("UPDATE models SET enabled = 0")
            cur.execute("DELETE FROM fallback_config")

            for mid, _platform, _model_id, priority in matched:
                cur.execute(
                    "UPDATE models SET enabled = 1, supports_tools = 1 WHERE id = ?",
                    (mid,),
                )
                cur.execute(
                    "INSERT OR REPLACE INTO fallback_config (model_db_id, priority, enabled) "
                    "VALUES (?, ?, 1)",
                    (mid, priority),
                )
            conn.commit()

        cur.execute("SELECT count(*) FROM models WHERE enabled = 1")
        enabled_count = int(cur.fetchone()[0])

        return {
            "matched_count": len(matched),
            "missing": missing,
            "enabled_count": enabled_count,
            "dry_run": dry_run,
        }
    finally:
        conn.close()


def parse_args(argv: Iterable[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Apply priority-ordered model whitelist to the gateway SQLite database."
    )
    parser.add_argument(
        "--db",
        default=os.environ.get("GATEWAY_DB_PATH", "./data/freeapi.db"),
        help="Path to the gateway SQLite database (default: $GATEWAY_DB_PATH or ./data/freeapi.db).",
    )
    parser.add_argument(
        "--config",
        default=None,
        help="Optional JSON file overriding the default model whitelist.",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Inspect matches without modifying the database.",
    )
    return parser.parse_args(list(argv) if argv is not None else None)


def main(argv: Iterable[str] | None = None) -> int:
    args = parse_args(argv)
    whitelist = load_whitelist_file(args.config) if args.config else DEFAULT_WHITELIST
    result = apply_whitelist(args.db, whitelist=whitelist, dry_run=args.dry_run)

    for platform, model_id in result["missing"]:
        print(f"Warning: model not found in catalog: {platform} -> {model_id}", file=sys.stderr)

    action = "Dry-run complete" if args.dry_run else "Applied model whitelist"
    print(
        f"{action}. Matched: {result['matched_count']}, "
        f"Missing: {len(result['missing'])}, Enabled: {result['enabled_count']}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
