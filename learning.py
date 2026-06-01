"""
Jarvis — Adaptive Learning System
Extracts facts, preferences, and patterns from conversations.
Gets injected into every prompt so Jarvis improves with each interaction.
"""
import sqlite3
import threading
import time
import logging
from typing import List, Dict, Optional
from config import DB_PATH

log = logging.getLogger("jarvis.learning")
_lock = threading.Lock()


def _connect():
    conn = sqlite3.connect(DB_PATH, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    return conn


def init_learning_db():
    """Create learning tables if they don't exist."""
    with _lock, _connect() as c:
        c.execute("""
            CREATE TABLE IF NOT EXISTS facts (
                id       INTEGER PRIMARY KEY AUTOINCREMENT,
                category TEXT NOT NULL,
                fact     TEXT NOT NULL UNIQUE,
                source   TEXT DEFAULT 'conversation',
                confidence REAL DEFAULT 1.0,
                ts       TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            )
        """)
        c.execute("""
            CREATE TABLE IF NOT EXISTS preferences (
                id       INTEGER PRIMARY KEY AUTOINCREMENT,
                key      TEXT NOT NULL UNIQUE,
                value    TEXT NOT NULL,
                strength INTEGER DEFAULT 1,
                ts       TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            )
        """)
        c.execute("""
            CREATE TABLE IF NOT EXISTS patterns (
                id       INTEGER PRIMARY KEY AUTOINCREMENT,
                pattern  TEXT NOT NULL UNIQUE,
                count    INTEGER DEFAULT 1,
                last_seen TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            )
        """)
        c.commit()


# ── Facts ─────────────────────────────────────────────────────────────────────

def add_fact(category: str, fact: str, source: str = "conversation") -> bool:
    """Store a fact. Returns True if new, False if already known."""
    with _lock, _connect() as c:
        try:
            c.execute(
                "INSERT INTO facts (category, fact, source) VALUES (?, ?, ?)",
                (category, fact, source),
            )
            c.commit()
            log.info("New fact learned [%s]: %s", category, fact)
            return True
        except sqlite3.IntegrityError:
            return False  # already known


def get_facts(limit: int = 30) -> List[Dict]:
    with _lock, _connect() as c:
        rows = c.execute(
            "SELECT category, fact, confidence FROM facts ORDER BY ts DESC LIMIT ?",
            (limit,),
        ).fetchall()
    return [{"category": r["category"], "fact": r["fact"], "confidence": r["confidence"]} for r in rows]


def remove_fact(fact: str) -> bool:
    with _lock, _connect() as c:
        cur = c.execute("DELETE FROM facts WHERE fact = ?", (fact,))
        c.commit()
        return cur.rowcount > 0


# ── Preferences ───────────────────────────────────────────────────────────────

def set_preference(key: str, value: str) -> None:
    """Set or update a preference. Strength increases on repeated setting."""
    with _lock, _connect() as c:
        existing = c.execute("SELECT strength FROM preferences WHERE key = ?", (key,)).fetchone()
        if existing:
            c.execute(
                "UPDATE preferences SET value = ?, strength = strength + 1, ts = CURRENT_TIMESTAMP WHERE key = ?",
                (value, key),
            )
        else:
            c.execute(
                "INSERT INTO preferences (key, value) VALUES (?, ?)",
                (key, value),
            )
        c.commit()
    log.info("Preference set: %s = %s", key, value)


def get_preferences() -> List[Dict]:
    with _lock, _connect() as c:
        rows = c.execute(
            "SELECT key, value, strength FROM preferences ORDER BY strength DESC"
        ).fetchall()
    return [{"key": r["key"], "value": r["value"], "strength": r["strength"]} for r in rows]


# ── Patterns ──────────────────────────────────────────────────────────────────

def record_pattern(pattern: str) -> None:
    """Record a behavioral pattern. Count increases on repeat."""
    with _lock, _connect() as c:
        existing = c.execute("SELECT id FROM patterns WHERE pattern = ?", (pattern,)).fetchone()
        if existing:
            c.execute(
                "UPDATE patterns SET count = count + 1, last_seen = CURRENT_TIMESTAMP WHERE pattern = ?",
                (pattern,),
            )
        else:
            c.execute("INSERT INTO patterns (pattern) VALUES (?)", (pattern,))
        c.commit()


def get_patterns(min_count: int = 2) -> List[Dict]:
    with _lock, _connect() as c:
        rows = c.execute(
            "SELECT pattern, count FROM patterns WHERE count >= ? ORDER BY count DESC LIMIT 20",
            (min_count,),
        ).fetchall()
    return [{"pattern": r["pattern"], "count": r["count"]} for r in rows]


# ── Knowledge injection (goes into system prompt) ─────────────────────────────

def get_knowledge_prompt() -> str:
    """Generate a knowledge block to inject into the system prompt."""
    facts = get_facts(25)
    prefs = get_preferences()
    patterns = get_patterns(2)

    if not facts and not prefs and not patterns:
        return ""

    lines = ["\n\n[LEARNED KNOWLEDGE — things you know about Dev from past conversations]"]

    if facts:
        lines.append("\nFacts:")
        by_cat = {}
        for f in facts:
            by_cat.setdefault(f["category"], []).append(f["fact"])
        for cat, items in by_cat.items():
            lines.append(f"  {cat}: {'; '.join(items)}")

    if prefs:
        lines.append("\nPreferences:")
        for p in prefs:
            lines.append(f"  • {p['key']}: {p['value']}" + (f" (strong, seen {p['strength']}x)" if p['strength'] > 2 else ""))

    if patterns:
        lines.append("\nBehavioral patterns:")
        for p in patterns:
            lines.append(f"  • {p['pattern']} ({p['count']}x)")

    lines.append("\nUse this knowledge naturally. Don't list it back unless asked. Just be smarter because you know these things.")
    return "\n".join(lines)


# ── Extraction prompt (run after conversations) ───────────────────────────────

EXTRACTION_PROMPT = """You are a knowledge extraction module. Analyze this conversation and extract:

1. FACTS — concrete information about the user (projects, tools, people, dates, decisions, goals)
2. PREFERENCES — things the user likes/dislikes, communication style, tool choices
3. PATTERNS — repeated behaviors or routines

Output as JSON:
{
  "facts": [{"category": "work|personal|tech|project|people", "fact": "concise statement"}],
  "preferences": [{"key": "short_key", "value": "what they prefer"}],
  "patterns": ["description of repeated behavior"]
}

Only extract NEW information. If nothing new, return {"facts":[],"preferences":[],"patterns":[]}.
Be concise — each fact should be one sentence max."""


def extract_from_conversation(messages: List[Dict], llm_client, model: str) -> Dict:
    """Run extraction on recent messages. Returns what was learned."""
    if len(messages) < 2:
        return {"facts": 0, "preferences": 0, "patterns": 0}

    # Format last few messages for extraction
    transcript = "\n".join(f"{m['role'].upper()}: {m['content']}" for m in messages[-10:])

    try:
        resp = llm_client.chat.completions.create(
            model=model,
            messages=[
                {"role": "system", "content": EXTRACTION_PROMPT},
                {"role": "user", "content": transcript},
            ],
            max_tokens=500,
            temperature=0.2,
        )
        text = resp.choices[0].message.content.strip()

        # Parse JSON from response
        import json
        # Handle markdown code blocks
        if "```" in text:
            text = text.split("```")[1]
            if text.startswith("json"):
                text = text[4:]
            text = text.strip()

        data = json.loads(text)

        learned = {"facts": 0, "preferences": 0, "patterns": 0}

        for f in data.get("facts", []):
            if add_fact(f.get("category", "general"), f.get("fact", "")):
                learned["facts"] += 1

        for p in data.get("preferences", []):
            if p.get("key") and p.get("value"):
                set_preference(p["key"], p["value"])
                learned["preferences"] += 1

        for pat in data.get("patterns", []):
            if pat:
                record_pattern(pat)
                learned["patterns"] += 1

        if any(v > 0 for v in learned.values()):
            log.info("Learned from conversation: %s", learned)

        return learned

    except Exception as e:
        log.warning("Knowledge extraction failed (non-fatal): %s", e)
        return {"facts": 0, "preferences": 0, "patterns": 0}


# ── Stats ─────────────────────────────────────────────────────────────────────

def stats() -> Dict:
    with _lock, _connect() as c:
        facts_count = c.execute("SELECT COUNT(*) FROM facts").fetchone()[0]
        prefs_count = c.execute("SELECT COUNT(*) FROM preferences").fetchone()[0]
        patterns_count = c.execute("SELECT COUNT(*) FROM patterns").fetchone()[0]
    return {"facts": facts_count, "preferences": prefs_count, "patterns": patterns_count}
