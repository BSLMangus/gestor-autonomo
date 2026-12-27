import json
import re
import subprocess
from pathlib import Path
from faster_whisper import WhisperModel

BASE = Path("marketing/instagram_lanzamiento")


def normalize_audio(src: Path, dst: Path) -> float:
    p1 = subprocess.run(
        [
            "ffmpeg",
            "-hide_banner",
            "-i",
            str(src),
            "-af",
            "highpass=f=80,loudnorm=I=-15:TP=-1.5:LRA=7:print_format=json",
            "-f",
            "null",
            "-",
        ],
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
    )
    m = re.search(r"\{[\s\S]*\}", p1.stderr)
    if not m:
        raise RuntimeError(f"No JSON in pass 1 for {src}: {p1.stderr[-600:]}")
    stats = json.loads(m.group(0))
    print(
        f"PASS1 {src.name}: I={stats['input_i']} TP={stats['input_tp']} "
        f"LRA={stats['input_lra']} thresh={stats['input_thresh']} offset={stats['target_offset']}"
    )

    af = (
        "highpass=f=80,loudnorm=I=-15:TP=-1.5:LRA=7:"
        f"measured_I={stats['input_i']}:"
        f"measured_TP={stats['input_tp']}:"
        f"measured_LRA={stats['input_lra']}:"
        f"measured_thresh={stats['input_thresh']}:"
        f"offset={stats['target_offset']}:linear=true:print_format=summary"
    )
    p2 = subprocess.run(
        [
            "ffmpeg",
            "-y",
            "-hide_banner",
            "-i",
            str(src),
            "-af",
            af,
            "-ar",
            "48000",
            "-ac",
            "2",
            "-c:a",
            "pcm_s16le",
            str(dst),
        ],
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
    )
    if p2.returncode != 0:
        raise RuntimeError(f"Pass 2 failed for {dst}: {p2.stderr[-600:]}")

    p3 = subprocess.run(
        [
            "ffmpeg",
            "-hide_banner",
            "-i",
            str(dst),
            "-af",
            "loudnorm=I=-15:TP=-1.5:LRA=7:print_format=json",
            "-f",
            "null",
            "-",
        ],
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
    )
    m3 = re.search(r"\{[\s\S]*\}", p3.stderr)
    s3 = json.loads(m3.group(0))
    dur = float(
        subprocess.check_output(
            [
                "ffprobe",
                "-v",
                "error",
                "-show_entries",
                "format=duration",
                "-of",
                "default=noprint_wrappers=1:nokey=1",
                str(dst),
            ],
            text=True,
        ).strip()
    )
    print(
        f"VERIFY {dst}: dur={dur:.3f}s I={s3['input_i']} TP={s3['input_tp']} LRA={s3['input_lra']}"
    )
    return dur


def transcribe_words(wav_path: Path, json_out: Path, model: WhisperModel, dur: float):
    segments, info = model.transcribe(
        str(wav_path),
        language="es",
        word_timestamps=True,
        vad_filter=True,
    )
    words = []
    full_text_parts = []
    for seg in segments:
        full_text_parts.append(seg.text.strip())
        if seg.words:
            for w in seg.words:
                txt = w.word.strip()
                if not txt:
                    continue
                words.append(
                    {
                        "id": f"w{len(words)}",
                        "word": txt,
                        "start": round(float(w.start), 3),
                        "end": round(float(w.end), 3),
                        "start_ms": int(round(float(w.start) * 1000)),
                        "end_ms": int(round(float(w.end) * 1000)),
                    }
                )
    payload = {
        "file": str(wav_path).replace("\\", "/"),
        "duration": round(dur, 3),
        "duration_ms": int(round(dur * 1000)),
        "language": info.language,
        "text": " ".join(full_text_parts),
        "word_count": len(words),
        "words": words,
    }
    json_out.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"\n=== TRANSCRIPT {json_out.name} ({len(words)} words, {dur:.3f}s) ===")
    print(payload["text"])
    print("--- WORDS ---")
    for w in words:
        print(f"  {w['id']:>4}  [{w['start_ms']:>6} - {w['end_ms']:>6} ms]  {w['word']}")


def main():
    r2_dur = normalize_audio(
        BASE / "input_audio/reel_02_studio.mp3",
        BASE / "post_02/voiceover_es.wav",
    )
    r4_dur = normalize_audio(
        BASE / "input_audio/reel_04_studio.mp3",
        BASE / "post_04/voiceover_es.wav",
    )

    print("\nLoading local faster-whisper small model...")
    model = WhisperModel("small", device="cpu", compute_type="int8", local_files_only=True)
    transcribe_words(
        BASE / "post_02/voiceover_es.wav",
        BASE / "post_02/voiceover_words.json",
        model,
        r2_dur,
    )
    transcribe_words(
        BASE / "post_04/voiceover_es.wav",
        BASE / "post_04/voiceover_words.json",
        model,
        r4_dur,
    )


if __name__ == "__main__":
    main()
