"""
Giọng nói:
- STT (giọng nói -> chữ): faster-whisper (bản Whisper chạy nhanh trên CPU, không cần cài FFmpeg)
- TTS (chữ -> giọng nói): Edge-TTS (giọng Microsoft, miễn phí, cần Internet), mp3 mono ~48 kbps
Ghi âm được lưu dạng nén (webm/opus ~24 kbps, mp3 ~48 kbps): khoảng 0,2–0,4 MB mỗi phút.
"""
import os
import tempfile

from config import WHISPER_MODEL

# Mỗi agent một giọng: (voice, pitch, rate)
VOICES = {
    "vi": {
        "hr": ("vi-VN-HoaiMyNeural", "+0Hz", "+0%"),
        "tech_lead": ("vi-VN-NamMinhNeural", "+0Hz", "+0%"),
        "manager": ("vi-VN-HoaiMyNeural", "-12Hz", "-6%"),  # nữ, trầm hơn HR
        "candidate_f": ("vi-VN-HoaiMyNeural", "+10Hz", "+4%"),  # ứng viên trong buổi phỏng vấn mẫu
        "candidate_m": ("vi-VN-NamMinhNeural", "+10Hz", "+6%"),
    },
    "en": {
        "hr": ("en-US-JennyNeural", "+0Hz", "+0%"),
        "tech_lead": ("en-US-GuyNeural", "+0Hz", "+0%"),
        "manager": ("en-US-AriaNeural", "+0Hz", "+0%"),
        "candidate_f": ("en-US-MichelleNeural", "+0Hz", "+0%"),
        "candidate_m": ("en-US-ChristopherNeural", "+0Hz", "+0%"),
    },
}

_whisper = None


def _get_whisper():
    global _whisper
    if _whisper is None:
        from faster_whisper import WhisperModel  # lần đầu sẽ tự tải model
        _whisper = WhisperModel(WHISPER_MODEL, device="cpu", compute_type="int8")
    return _whisper


def transcribe(data: bytes, filename: str, language: str = "vi") -> str:
    suffix = os.path.splitext(filename or "")[1] or ".webm"
    with tempfile.NamedTemporaryFile(suffix=suffix, delete=False) as f:
        f.write(data)
        path = f.name
    try:
        segments, _ = _get_whisper().transcribe(path, language=language, vad_filter=True)
        return " ".join(s.text.strip() for s in segments).strip()
    finally:
        os.remove(path)


# Giới tính giọng của từng thành viên hội đồng (admin đổi người trên trang quản trị). Trống = giọng mặc định.
GENDER: dict = {}
GENDER_VOICE = {"vi": {"female": "vi-VN-HoaiMyNeural", "male": "vi-VN-NamMinhNeural"},
                "en": {"female": "en-US-JennyNeural", "male": "en-US-GuyNeural"}}


async def synthesize(text: str, agent: str, language: str = "vi") -> bytes:
    import edge_tts

    voice, pitch, rate = VOICES.get(language, VOICES["vi"]).get(agent, VOICES["vi"]["hr"])
    g = GENDER.get(agent)
    voices = GENDER_VOICE.get(language, GENDER_VOICE["vi"])
    if g in voices:
        voice = voices[g]   # giữ độ cao / tốc độ riêng của từng thành viên
    communicate = edge_tts.Communicate(text, voice, rate=rate, pitch=pitch)
    audio = bytearray()
    async for chunk in communicate.stream():
        if chunk["type"] == "audio":
            audio.extend(chunk["data"])
    return bytes(audio)
