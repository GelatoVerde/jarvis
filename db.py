"""
Jarvis — Persistent memory layer (SQLite)

Stores every user/assistant turn forever. Old turns get rolled into
compact summaries once they pile up so context stays small.
"""
import sqlite3
import threading
from contextlib import contextmanager
from typing import List, Dict, Optional, Tuple

from config import DB_PATH

_lock = threading.Lock()


def _connect() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL")
    return conn


def init_db() -> None:
    with _lock, _connect() as c:
        c.execute("""
            CREATE TABLE IF NOT EXISTS messages (
                id      INTEGER PRIMARY KEY AUTOINCREMENT,
                role    TEXT NOT NULL,
                content TEXT NOT NULL,
                ts      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            )
        """)
        c.execute("""
            CREATE TABLE IF NOT EXISTS summaries (
                id        INTEGER PRIMARY KEY AUTOINCREMENT,
                summary   TEXT NOT NULL,
                up_to_id  INTEGER NOT NULL,
                ts        TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            )
        """)
        c.execute("CREATE INDEX IF NOT EXISTS idx_messages_id ON messages(id)")
        c.commit()


def add_message(role: str, content: str) -> int:
    with _lock, _connect() as c:
        cur = c.execute(
            "INSERT INTO messages (role, content) VALUES (?, ?)",
            (role, content),
        )
        c.commit()
        return cur.lastrowid


def latest_summary() -> Tuple[Optional[str], int]:
    """Returns (summary_text, message_id_it_covers_through). 0 if none."""
    with _lock, _connect() as c:
        row = c.execute(
            "SELECT summary, up_to_id FROM summaries ORDER BY id DESC LIMIT 1"
        ).fetchone()
    if not row:
        return (None, 0)
    return (row["summary"], row["up_to_id"])


def messages_since(message_id: int) -> List[Dict[str, str]]:
    with _lock, _connect() as c:
        rows = c.execute(
            "SELECT id, role, content FROM messages WHERE id > ? ORDER BY id ASC",
            (message_id,),
        ).fetchall()
    return [{"id": r["id"], "role": r["role"], "content": r["content"]} for r in rows]


def recent_messages(n: int) -> List[Dict[str, str]]:
    with _lock, _connect() as c:
        rows = c.execute(
            "SELECT id, role, content, ts FROM messages ORDER BY id DESC LIMIT ?",
            (n,),
        ).fetchall()
    return list(reversed(
        [{"id": r["id"], "role": r["role"], "content": r["content"], "ts": r["ts"]} for r in rows]
    ))


def all_messages() -> List[Dict[str, str]]:
    with _lock, _connect() as c:
        rows = c.execute(
            "SELECT id, role, content, ts FROM messages ORDER BY id ASC"
        ).fetchall()
    return [{"id": r["id"], "role": r["role"], "content": r["content"], "ts": r["ts"]} for r in rows]


def add_summary(summary: str, up_to_id: int) -> None:
    with _lock, _connect() as c:
        c.execute(
            "INSERT INTO summaries (summary, up_to_id) VALUES (?, ?)",
            (summary, up_to_id),
        )
        c.commit()


def clear_history() -> None:
    """Wipe everything. Brutal but useful."""
    with _lock, _connect() as c:
        c.execute("DELETE FROM messages")
        c.execute("DELETE FROM summaries")
        c.commit()


def stats() -> Dict[str, int]:
    with _lock, _connect() as c:
        msg_count = c.execute("SELECT COUNT(*) FROM messages").fetchone()[0]
        sum_count = c.execute("SELECT COUNT(*) FROM summaries").fetchone()[0]
    return {"messages": msg_count, "summaries": sum_count}
