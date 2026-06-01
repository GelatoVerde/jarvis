"""
Jarvis — System monitoring + event log
Real CPU, RAM, disk, network stats + live event feed.
"""
import time
import threading
from collections import deque
from typing import Dict, List

try:
    import psutil
except ImportError:
    psutil = None

# ── Event log (ring buffer of last 50 events) ────────────────────────────────
_events: deque = deque(maxlen=50)
_lock = threading.Lock()


def log_event(msg: str) -> None:
    """Add an event to the live log."""
    with _lock:
        _events.append({"ts": time.time(), "msg": msg})


def get_events(n: int = 10) -> List[Dict]:
    """Get last N events."""
    with _lock:
        return list(_events)[-n:]


# ── System stats ──────────────────────────────────────────────────────────────

def get_system_stats() -> Dict:
    """Get real system metrics."""
    if psutil is None:
        return {
            "cpu_percent": 0,
            "ram_percent": 0,
            "ram_used_gb": 0,
            "ram_total_gb": 0,
            "disk_percent": 0,
            "disk_used_gb": 0,
            "disk_total_gb": 0,
            "uptime_hours": 0,
            "net_sent_mb": 0,
            "net_recv_mb": 0,
        }

    mem = psutil.virtual_memory()
    disk = psutil.disk_usage("/")
    net = psutil.net_io_counters()
    boot_time = psutil.boot_time()
    uptime_s = time.time() - boot_time

    return {
        "cpu_percent": float(psutil.cpu_percent(interval=None)),
        "ram_percent": float(mem.percent),
        "ram_used_gb": round(float(mem.used) / (1024**3), 1),
        "ram_total_gb": round(float(mem.total) / (1024**3), 1),
        "disk_percent": float(disk.percent),
        "disk_used_gb": round(float(disk.used) / (1024**3), 1),
        "disk_total_gb": round(float(disk.total) / (1024**3), 1),
        "uptime_hours": round(float(uptime_s) / 3600, 1),
        "net_sent_mb": round(float(net.bytes_sent) / (1024**2), 1),
        "net_recv_mb": round(float(net.bytes_recv) / (1024**2), 1),
    }


# ── Service health checks ─────────────────────────────────────────────────────

_service_status: Dict[str, str] = {
    "freellm": "UNKNOWN",
    "whisper": "UNKNOWN",
    "tts": "UNKNOWN",
    "api": "ONLINE",
}


def set_service_status(name: str, status: str) -> None:
    _service_status[name] = status


def get_service_status() -> Dict[str, str]:
    return dict(_service_status)


# ── Request timing ────────────────────────────────────────────────────────────

_timings: Dict[str, float] = {
    "last_stt_ms": 0,
    "last_llm_ms": 0,
    "last_tts_ms": 0,
}


def record_timing(key: str, ms: float) -> None:
    _timings[key] = round(ms, 1)


def get_timings() -> Dict[str, float]:
    return dict(_timings)


# ── Initialize CPU sampling (non-blocking) ────────────────────────────────────
if psutil:
    # First call to cpu_percent returns 0, so prime it
    psutil.cpu_percent(interval=None)
