"""
Jarvis — Daily Briefing System
Gathers weather, news, git status, system health, and reminders
into a concise spoken summary.
"""
import os
import subprocess
import logging
import time
from datetime import datetime, date
from typing import Dict, Optional

import requests

import sysmon
import reminders as rem_module
from config import ROOT_DIR

log = logging.getLogger("jarvis.briefing")

# Track last briefing date to auto-trigger once per day
_last_briefing_date: Optional[date] = None


def should_auto_brief() -> bool:
    """Returns True if we haven't briefed today yet."""
    global _last_briefing_date
    today = date.today()
    if _last_briefing_date != today:
        return True
    return False


def mark_briefed():
    """Mark that today's briefing has been delivered."""
    global _last_briefing_date
    _last_briefing_date = date.today()


def get_weather(lat: float = 40.712, lon: float = -74.006) -> str:
    """Get current weather using Open-Meteo (free, no API key)."""
    try:
        r = requests.get(
            "https://api.open-meteo.com/v1/forecast",
            params={
                "latitude": lat,
                "longitude": lon,
                "current": "temperature_2m,weathercode,windspeed_10m",
                "temperature_unit": "celsius",
                "timezone": "auto",
            },
            timeout=5,
        )
        data = r.json()
        current = data.get("current", {})
        temp = current.get("temperature_2m", "?")
        wind = current.get("windspeed_10m", "?")
        code = current.get("weathercode", 0)

        # Weather code to description
        conditions = {
            0: "clear skies", 1: "mainly clear", 2: "partly cloudy", 3: "overcast",
            45: "foggy", 48: "foggy", 51: "light drizzle", 53: "drizzle",
            55: "heavy drizzle", 61: "light rain", 63: "rain", 65: "heavy rain",
            71: "light snow", 73: "snow", 75: "heavy snow", 80: "rain showers",
            95: "thunderstorm",
        }
        desc = conditions.get(code, "mixed conditions")

        return f"{temp}°C, {desc}, wind {wind} km/h"
    except Exception as e:
        log.warning("Weather fetch failed: %s", e)
        return "weather unavailable"


def get_tech_news() -> str:
    """Get top tech/AI headlines."""
    try:
        r = requests.get(
            "https://api.duckduckgo.com/",
            params={"q": "AI technology news today", "format": "json", "no_html": "1"},
            timeout=5,
        )
        data = r.json()
        topics = data.get("RelatedTopics", [])[:3]
        if topics:
            headlines = []
            for t in topics:
                if isinstance(t, dict) and t.get("Text"):
                    headlines.append(t["Text"][:100])
            if headlines:
                return "; ".join(headlines)
        return "no major headlines"
    except Exception as e:
        log.warning("News fetch failed: %s", e)
        return "news unavailable"


def get_git_status() -> str:
    """Get git status of the Jarvis project and any other repos."""
    results = []

    # Check Jarvis repo
    try:
        result = subprocess.run(
            ["git", "status", "--short"],
            capture_output=True, text=True, timeout=5,
            cwd=ROOT_DIR,
        )
        lines = result.stdout.strip().split("\n") if result.stdout.strip() else []
        if lines:
            results.append(f"Jarvis repo: {len(lines)} uncommitted changes")
        else:
            results.append("Jarvis repo: clean")
    except Exception:
        results.append("Jarvis repo: couldn't check")

    # Check current branch
    try:
        result = subprocess.run(
            ["git", "branch", "--show-current"],
            capture_output=True, text=True, timeout=3,
            cwd=ROOT_DIR,
        )
        branch = result.stdout.strip()
        if branch:
            results.append(f"on branch '{branch}'")
    except Exception:
        pass

    return ", ".join(results)


def get_system_health() -> str:
    """Quick system health summary."""
    stats = sysmon.get_system_stats()
    issues = []

    if stats["cpu_percent"] > 80:
        issues.append(f"CPU high at {stats['cpu_percent']}%")
    if stats["ram_percent"] > 85:
        issues.append(f"RAM high at {stats['ram_percent']}%")
    if stats["disk_percent"] > 90:
        issues.append(f"Disk nearly full at {stats['disk_percent']}%")

    if issues:
        return "Heads up: " + ", ".join(issues)
    return f"System healthy — CPU {stats['cpu_percent']}%, RAM {stats['ram_percent']}%, disk {stats['disk_percent']}%"


def get_pending_reminders() -> str:
    """Check for any pending reminders."""
    pending = rem_module.list_reminders()
    if not pending:
        return ""
    items = [f"{r['message']} (in {r['fires_in_seconds']/60:.0f} min)" for r in pending[:3]]
    return "Pending reminders: " + ", ".join(items)


def get_calendar() -> str:
    """Get today's calendar events from macOS Calendar app."""
    try:
        script = '''
        set today to current date
        set hours of today to 0
        set minutes of today to 0
        set seconds of today to 0
        set tomorrow to today + (1 * days)

        set output to ""
        tell application "Calendar"
            repeat with cal in calendars
                set evts to (every event of cal whose start date >= today and start date < tomorrow)
                repeat with evt in evts
                    set evtStart to start date of evt
                    set evtName to summary of evt
                    set h to hours of evtStart
                    set m to minutes of evtStart
                    set timeStr to (h as text) & ":" & text -2 thru -1 of ("0" & (m as text))
                    set output to output & timeStr & " - " & evtName & linefeed
                end repeat
            end repeat
        end tell
        return output
        '''
        result = subprocess.run(
            ["osascript", "-e", script],
            capture_output=True, text=True, timeout=10,
        )
        events = result.stdout.strip()
        if events:
            lines = [l.strip() for l in events.split("\n") if l.strip()]
            if lines:
                return "Today's calendar: " + "; ".join(lines[:5])
        return "No calendar events today"
    except Exception as e:
        log.warning("Calendar fetch failed: %s", e)
        return "calendar unavailable"


def generate_briefing() -> str:
    """Generate the full daily briefing text for the LLM to speak."""
    now = datetime.now()
    hour = now.hour
    greeting = "Good morning" if hour < 12 else "Good afternoon" if hour < 17 else "Good evening"
    day = now.strftime("%A, %B %d")

    weather = get_weather()
    news = get_tech_news()
    calendar = get_calendar()
    git = get_git_status()
    health = get_system_health()
    reminders_text = get_pending_reminders()

    briefing_parts = [
        f"[DAILY BRIEFING for Dev — {greeting}, it's {day}]",
        f"Weather: {weather}",
        f"Calendar: {calendar}",
        f"Tech news: {news}",
        f"Git: {git}",
        f"System: {health}",
    ]

    if reminders_text:
        briefing_parts.append(reminders_text)

    mark_briefed()
    return "\n".join(briefing_parts)
