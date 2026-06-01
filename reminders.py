"""
Jarvis — Reminders system
Set timers and reminders by voice. Stored in memory, fires via callback.
"""
import threading
import time
import logging
from typing import Callable, Optional, List, Dict

log = logging.getLogger("jarvis.reminders")

_reminders: List[Dict] = []
_lock = threading.Lock()
_callback: Optional[Callable] = None
_checker_thread: Optional[threading.Thread] = None
_active = False


def start(on_reminder: Callable[[str], None]):
    """Start the reminder checker. Calls on_reminder(message) when one fires."""
    global _callback, _active, _checker_thread
    _callback = on_reminder
    _active = True
    _checker_thread = threading.Thread(target=_check_loop, daemon=True)
    _checker_thread.start()
    log.info("Reminder system started")


def stop():
    global _active
    _active = False


def add_reminder(message: str, seconds: float) -> str:
    """Add a reminder that fires after `seconds` seconds."""
    fire_at = time.time() + seconds
    with _lock:
        _reminders.append({
            "message": message,
            "fire_at": fire_at,
            "created": time.time(),
            "fired": False,
        })
    minutes = seconds / 60
    if minutes >= 1:
        return f"Reminder set: '{message}' in {minutes:.0f} minute{'s' if minutes != 1 else ''}."
    else:
        return f"Reminder set: '{message}' in {seconds:.0f} seconds."


def list_reminders() -> List[Dict]:
    """List all pending reminders."""
    now = time.time()
    with _lock:
        return [
            {
                "message": r["message"],
                "fires_in_seconds": max(0, r["fire_at"] - now),
            }
            for r in _reminders if not r["fired"]
        ]


def clear_reminders() -> str:
    """Clear all pending reminders."""
    with _lock:
        _reminders.clear()
    return "All reminders cleared."


def _check_loop():
    """Background loop that fires reminders when their time comes."""
    while _active:
        now = time.time()
        with _lock:
            for r in _reminders:
                if not r["fired"] and now >= r["fire_at"]:
                    r["fired"] = True
                    if _callback:
                        try:
                            _callback(r["message"])
                        except Exception as e:
                            log.warning("Reminder callback failed: %s", e)
        time.sleep(1)
