"""
Jarvis — Wake word detection using openWakeWord
Lightweight, runs in its own thread, no conflict with Whisper.
Built-in "hey_jarvis" model — no API key needed.
"""
import threading
import time
import numpy as np
import logging
from typing import Callable, Optional

log = logging.getLogger("jarvis.wakeword")

try:
    import sounddevice as sd
except ImportError:
    sd = None

try:
    from openwakeword.model import Model as OWWModel
except ImportError:
    OWWModel = None

# Config
SAMPLE_RATE = 16000
CHUNK_SIZE = 1280  # 80ms chunks (openWakeWord expects 80ms frames at 16kHz)
THRESHOLD = 0.5    # Detection confidence threshold (0-1)

_active = False
_thread: Optional[threading.Thread] = None
_callback: Optional[Callable] = None
_model = None


def is_available() -> bool:
    """Check if openwakeword + sounddevice are installed."""
    return sd is not None and OWWModel is not None


def start(on_wake: Callable[[str], None]) -> bool:
    """Start wake word detection. Calls on_wake("") when 'Hey Jarvis' is detected."""
    global _active, _thread, _callback, _model

    if not is_available():
        log.warning("openwakeword or sounddevice not available — wake word disabled")
        return False

    if _active:
        return True

    # Load the hey_jarvis model
    try:
        _model = OWWModel(wakeword_models=["hey_jarvis"], inference_framework="onnx")
        log.info("openWakeWord model loaded: hey_jarvis (onnx)")
    except Exception as e:
        # Try without specifying framework
        try:
            _model = OWWModel(wakeword_models=["hey_jarvis"])
            log.info("openWakeWord model loaded: hey_jarvis")
        except Exception as e2:
            log.error("Failed to load openWakeWord model: %s", e2)
            return False

    _callback = on_wake
    _active = True
    _thread = threading.Thread(target=_listen_loop, daemon=True)
    _thread.start()
    log.info("Wake word detection started (listening for 'Hey Jarvis')")
    return True


def stop():
    """Stop wake word detection."""
    global _active, _model
    _active = False
    if _thread:
        _thread.join(timeout=2)
    _model = None
    log.info("Wake word detection stopped")


def is_active() -> bool:
    return _active


def _listen_loop():
    """Main listening loop — runs in background thread."""
    global _active

    cooldown_until = 0  # prevent rapid re-triggers

    def audio_callback(indata, frame_count, time_info, status):
        nonlocal cooldown_until

        if not _active or _model is None:
            return

        now = time.time()
        if now < cooldown_until:
            return

        # Convert to int16 as expected by openWakeWord
        audio_int16 = (indata[:, 0] * 32768).astype(np.int16)

        # Feed to model
        prediction = _model.predict(audio_int16)

        # Check all model outputs for detection
        for model_name, score in prediction.items():
            if score > THRESHOLD:
                log.info("Wake word detected! model=%s score=%.3f", model_name, score)
                cooldown_until = now + 2.0  # 2s cooldown to prevent double-trigger
                _model.reset()  # Reset internal state
                if _callback:
                    _callback("")
                return

    try:
        with sd.InputStream(
            samplerate=SAMPLE_RATE,
            channels=1,
            dtype='float32',
            blocksize=CHUNK_SIZE,
            callback=audio_callback,
        ):
            while _active:
                time.sleep(0.1)
    except Exception as e:
        log.error("Wake word listener crashed: %s", e)
        _active = False
