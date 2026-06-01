"""
Jarvis — Server-side microphone capture using sounddevice.
Bypasses browser audio capture entirely.
Records directly from the system mic into a WAV buffer.
"""
import io
import wave
import threading
import numpy as np

try:
    import sounddevice as sd
except ImportError:
    sd = None

SAMPLE_RATE = 16000
CHANNELS = 1
DTYPE = "int16"

_recording = False
_frames: list[np.ndarray] = []
_lock = threading.Lock()
_stream = None


def is_available() -> bool:
    """Check if sounddevice is installed and a mic is accessible."""
    if sd is None:
        return False
    try:
        devices = sd.query_devices()
        default_in = sd.query_devices(kind="input")
        return default_in is not None
    except Exception:
        return False


def list_devices() -> list[dict]:
    """List available audio input devices."""
    if sd is None:
        return []
    devices = sd.query_devices()
    result = []
    for i, d in enumerate(devices):
        if d["max_input_channels"] > 0:
            result.append({
                "index": i,
                "name": d["name"],
                "channels": d["max_input_channels"],
                "sample_rate": d["default_samplerate"],
                "is_default": i == sd.default.device[0],
            })
    return result


def start_recording(device_index: int = None) -> bool:
    """Start capturing audio from the mic. Returns True if started."""
    global _recording, _frames, _stream
    if sd is None:
        return False
    with _lock:
        if _recording:
            return True  # already recording
        _frames = []
        _recording = True

    def callback(indata, frames, time_info, status):
        if _recording:
            _frames.append(indata.copy())

    try:
        _stream = sd.InputStream(
            samplerate=SAMPLE_RATE,
            channels=CHANNELS,
            dtype=DTYPE,
            device=device_index,
            callback=callback,
            blocksize=1024,
        )
        _stream.start()
        return True
    except Exception as e:
        _recording = False
        print(f"[mic] Failed to start: {e}")
        return False


def stop_recording() -> bytes:
    """Stop recording and return WAV bytes (16kHz mono 16-bit PCM)."""
    global _recording, _stream
    with _lock:
        _recording = False
    if _stream:
        try:
            _stream.stop()
            _stream.close()
        except Exception:
            pass
        _stream = None

    if not _frames:
        return b""

    audio_data = np.concatenate(_frames, axis=0)
    # Convert to WAV bytes
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(CHANNELS)
        wf.setsampwidth(2)  # 16-bit = 2 bytes
        wf.setframerate(SAMPLE_RATE)
        wf.writeframes(audio_data.tobytes())
    return buf.getvalue()


def get_level() -> float:
    """Get current RMS level (0.0 - 1.0) for visualization. Call while recording."""
    if not _frames:
        return 0.0
    try:
        last = _frames[-1].astype(np.float32) / 32768.0
        rms = np.sqrt(np.mean(last ** 2))
        return min(1.0, rms * 8)
    except Exception:
        return 0.0


def is_recording() -> bool:
    return _recording
