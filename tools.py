"""
Jarvis — Tool layer
Web search, news, browser control.
The LLM calls these via function-calling style dispatch.
"""
import os
import json
import subprocess
import webbrowser
import logging
from typing import Optional
import requests

log = logging.getLogger("jarvis.tools")

# ── Web Search (DuckDuckGo — no API key needed) ──────────────────────────────

def web_search(query: str, num_results: int = 5) -> str:
    """Search the web using DuckDuckGo instant answer + HTML scrape fallback."""
    try:
        # DuckDuckGo Instant Answer API
        r = requests.get(
            "https://api.duckduckgo.com/",
            params={"q": query, "format": "json", "no_html": "1", "skip_disambig": "1"},
            timeout=8,
        )
        data = r.json()

        results = []

        # Abstract (Wikipedia-style summary)
        if data.get("Abstract"):
            results.append(f"Summary: {data['Abstract']}")

        # Related topics
        for topic in data.get("RelatedTopics", [])[:num_results]:
            if isinstance(topic, dict) and topic.get("Text"):
                results.append(f"• {topic['Text']}")

        # If we got results, return them
        if results:
            return "\n".join(results)

        # Fallback: use DuckDuckGo HTML search
        return _ddg_html_search(query, num_results)

    except Exception as e:
        log.warning("Web search failed: %s", e)
        return f"Search failed: {e}"


def _ddg_html_search(query: str, num_results: int = 5) -> str:
    """Scrape DuckDuckGo lite for search results."""
    try:
        r = requests.get(
            "https://lite.duckduckgo.com/lite/",
            params={"q": query},
            headers={"User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)"},
            timeout=8,
        )
        # Simple extraction of result snippets from the HTML
        from html.parser import HTMLParser

        class DDGParser(HTMLParser):
            def __init__(self):
                super().__init__()
                self.results = []
                self.in_snippet = False
                self.current = ""

            def handle_starttag(self, tag, attrs):
                attrs_dict = dict(attrs)
                if tag == "td" and attrs_dict.get("class") == "result-snippet":
                    self.in_snippet = True
                    self.current = ""

            def handle_endtag(self, tag):
                if tag == "td" and self.in_snippet:
                    self.in_snippet = False
                    if self.current.strip():
                        self.results.append(self.current.strip())

            def handle_data(self, data):
                if self.in_snippet:
                    self.current += data

        parser = DDGParser()
        parser.feed(r.text)

        if parser.results:
            return "\n".join(f"• {r}" for r in parser.results[:num_results])
        return "No results found."
    except Exception as e:
        return f"Search failed: {e}"


# ── News ──────────────────────────────────────────────────────────────────────

def get_news(topic: Optional[str] = None, num_results: int = 5) -> str:
    """Get top news headlines. Uses DuckDuckGo news."""
    query = topic if topic else "top news today"
    try:
        r = requests.get(
            "https://lite.duckduckgo.com/lite/",
            params={"q": f"{query} news", "kl": "us-en"},
            headers={"User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)"},
            timeout=8,
        )
        # Extract snippets
        from html.parser import HTMLParser

        class NewsParser(HTMLParser):
            def __init__(self):
                super().__init__()
                self.results = []
                self.in_link = False
                self.current = ""
                self.in_snippet = False
                self.snippet = ""

            def handle_starttag(self, tag, attrs):
                attrs_dict = dict(attrs)
                if tag == "a" and "result-link" in attrs_dict.get("class", ""):
                    self.in_link = True
                    self.current = ""
                if tag == "td" and attrs_dict.get("class") == "result-snippet":
                    self.in_snippet = True
                    self.snippet = ""

            def handle_endtag(self, tag):
                if tag == "a" and self.in_link:
                    self.in_link = False
                    if self.current.strip():
                        self.results.append({"title": self.current.strip(), "snippet": ""})
                if tag == "td" and self.in_snippet:
                    self.in_snippet = False
                    if self.results and self.snippet.strip():
                        self.results[-1]["snippet"] = self.snippet.strip()

            def handle_data(self, data):
                if self.in_link:
                    self.current += data
                if self.in_snippet:
                    self.snippet += data

        parser = NewsParser()
        parser.feed(r.text)

        if parser.results:
            lines = []
            for item in parser.results[:num_results]:
                line = f"• {item['title']}"
                if item.get("snippet"):
                    line += f" — {item['snippet']}"
                lines.append(line)
            return "\n".join(lines)

        # Fallback to regular search
        return web_search(f"{query} latest news", num_results)
    except Exception as e:
        log.warning("News fetch failed: %s", e)
        return f"News fetch failed: {e}"


# ── Browser Control ───────────────────────────────────────────────────────────

def open_browser(url: str) -> str:
    """Open a URL in the default browser."""
    try:
        if not url.startswith("http"):
            url = "https://" + url
        webbrowser.open(url)
        return f"Opened {url} in your browser."
    except Exception as e:
        return f"Failed to open browser: {e}"


def google_search(query: str) -> str:
    """Open a Google search in the browser."""
    import urllib.parse
    url = f"https://www.google.com/search?q={urllib.parse.quote(query)}"
    webbrowser.open(url)
    return f"Opened Google search for: {query}"


def open_app(app_name: str) -> str:
    """Open a macOS application by name."""
    try:
        subprocess.Popen(["open", "-a", app_name], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        return f"Opened {app_name}."
    except Exception as e:
        return f"Failed to open {app_name}: {e}"


def set_reminder(message: str, minutes: float = 0, seconds: float = 0) -> str:
    """Set a reminder. Specify minutes or seconds."""
    import reminders
    total_seconds = minutes * 60 + seconds
    if total_seconds <= 0:
        total_seconds = 60  # default 1 minute
    return reminders.add_reminder(message, total_seconds)


def list_active_reminders() -> str:
    """List all pending reminders."""
    import reminders
    pending = reminders.list_reminders()
    if not pending:
        return "No pending reminders."
    lines = []
    for r in pending:
        mins = r["fires_in_seconds"] / 60
        if mins >= 1:
            lines.append(f"• {r['message']} (in {mins:.0f} min)")
        else:
            lines.append(f"• {r['message']} (in {r['fires_in_seconds']:.0f}s)")
    return "\n".join(lines)


def get_context() -> str:
    """Get current system context — time, active app, recent activity."""
    import datetime
    now = datetime.datetime.now()
    time_str = now.strftime("%I:%M %p on %A, %B %d")
    hour = now.hour

    if hour < 6:
        period = "late night"
    elif hour < 12:
        period = "morning"
    elif hour < 17:
        period = "afternoon"
    elif hour < 21:
        period = "evening"
    else:
        period = "night"

    # Get active app on macOS
    active_app = "unknown"
    try:
        result = subprocess.run(
            ['osascript', '-e', 'tell application "System Events" to get name of first application process whose frontmost is true'],
            capture_output=True, text=True, timeout=3
        )
        if result.returncode == 0:
            active_app = result.stdout.strip()
    except Exception:
        pass

    return f"Time: {time_str} ({period}). Active app: {active_app}."


# ── Tool Registry ─────────────────────────────────────────────────────────────

TOOLS = {
    "web_search": {
        "fn": web_search,
        "description": "Search the web for information. Use when the user asks a factual question, wants current info, or asks you to look something up.",
        "params": {"query": "search query string", "num_results": "number of results (default 5)"},
    },
    "get_news": {
        "fn": get_news,
        "description": "Get latest news headlines. Use when the user asks about news, current events, or what's happening.",
        "params": {"topic": "optional topic to filter news", "num_results": "number of results (default 5)"},
    },
    "open_browser": {
        "fn": open_browser,
        "description": "Open a URL in the user's browser. Use when asked to open a website or navigate to a page.",
        "params": {"url": "the URL to open"},
    },
    "google_search": {
        "fn": google_search,
        "description": "Open a Google search in the browser. Use when asked to Google something or search for something visually.",
        "params": {"query": "what to search for"},
    },
    "open_app": {
        "fn": open_app,
        "description": "Open a macOS application. Use when asked to open an app like Safari, Chrome, Slack, Spotify, etc.",
        "params": {"app_name": "name of the application"},
    },
    "set_reminder": {
        "fn": set_reminder,
        "description": "Set a timed reminder. Use when the user says 'remind me in X minutes' or 'set a timer'.",
        "params": {"message": "what to remind about", "minutes": "minutes from now (default 0)", "seconds": "seconds from now (default 0)"},
    },
    "list_active_reminders": {
        "fn": list_active_reminders,
        "description": "List all pending reminders. Use when asked 'what reminders do I have' or 'any timers running'.",
        "params": {},
    },
    "get_context": {
        "fn": get_context,
        "description": "Get current context — time of day, active application, system state. Use to be contextually aware in responses.",
        "params": {},
    },
    "daily_briefing": {
        "fn": lambda: __import__('briefing').generate_briefing(),
        "description": "Generate a daily briefing with weather, news, git status, system health. Use when the user asks for their briefing, morning update, or 'what's happening today'.",
        "params": {},
    },
}


def get_tools_prompt() -> str:
    """Generate the tools description to inject into the system prompt."""
    lines = [
        "\n\nYou have access to these tools. To use one, respond with a JSON block like:",
        '```tool',
        '{"tool": "tool_name", "args": {"param": "value"}}',
        '```',
        "",
        "Available tools:",
    ]
    for name, info in TOOLS.items():
        params_str = ", ".join(f"{k}: {v}" for k, v in info["params"].items())
        lines.append(f"• {name}({params_str}) — {info['description']}")

    lines.append("")
    lines.append("If you don't need a tool, just respond normally. Only use a tool when the user's request requires external information or action.")
    lines.append("After using a tool, incorporate the results naturally into your spoken response. Don't just dump raw data.")
    return "\n".join(lines)


def extract_tool_call(text: str) -> Optional[dict]:
    """Extract a tool call from the LLM response if present."""
    import re
    # Look for ```tool ... ``` blocks
    match = re.search(r'```tool\s*\n?(.*?)\n?```', text, re.DOTALL)
    if match:
        try:
            return json.loads(match.group(1).strip())
        except json.JSONDecodeError:
            pass

    # Also try inline JSON with "tool" key
    match = re.search(r'\{[^{}]*"tool"\s*:', text)
    if match:
        # Find the matching closing brace
        start = match.start()
        depth = 0
        for i in range(start, len(text)):
            if text[i] == '{':
                depth += 1
            elif text[i] == '}':
                depth -= 1
                if depth == 0:
                    try:
                        return json.loads(text[start:i+1])
                    except json.JSONDecodeError:
                        break
    return None


def execute_tool(tool_call: dict) -> str:
    """Execute a tool call and return the result."""
    name = tool_call.get("tool", "")
    args = tool_call.get("args", {})

    if name not in TOOLS:
        return f"Unknown tool: {name}"

    fn = TOOLS[name]["fn"]
    try:
        result = fn(**args)
        log.info("Tool %s(%s) → %s", name, args, result[:200] if result else "empty")
        return result
    except Exception as e:
        log.warning("Tool %s failed: %s", name, e)
        return f"Tool error: {e}"
