#!/usr/bin/env python3
"""
Fase 2 Completa — Gestor Autónomo (Reels 2 y 4)
-----------------------------------------------
1. Transcripción palabra a palabra con faster-whisper (local, language="es",
   word_timestamps=True, vad_filter=True) y detección/recorte automático de
   repeticiones, falsos arranques y silencios muertos (> 400 ms).
   - Regla de conservación: siempre la última toma limpia.
   - Micro-crossfades (acrossfade=d=0.02:c1=tri:c2=tri) y fades de 15 ms.
   - Informe detallado en post_02/edl_cuts.json y post_04/edl_cuts.json.
2. Limpieza e igualado dinámico palabra a palabra (SIN acompressor):
   - highpass=f=80,dynaudnorm=f=150:g=15:m=5:p=0.9
   - loudnorm en 2 pasadas reales -> I=-15:TP=-1.5:LRA=7
   - Exportación de post_02/reel_02_clean.wav y post_04/reel_04_clean.wav.
3. Segunda pasada de faster-whisper sobre los WAV limpios y re-grabación CDP
   de Playwright sincronizada con los milisegundos reales de la voz.
4. Composición final 1080x1920, 30 fps, H.264 (yuv420p, crf 19, +faststart),
   AAC 192k, estilo papel claro cálido de la app y subtítulos dinámicos
   palabra a palabra en zona segura de Instagram Reels.
"""

from __future__ import annotations

import argparse
import difflib
import json
import re
import subprocess
import unicodedata
from pathlib import Path
from typing import Any

from PIL import Image, ImageDraw, ImageFilter, ImageFont

BASE_DIR = Path(__file__).resolve().parent.parent
REPO_ROOT = BASE_DIR.parent.parent
INPUT_AUDIO_DIR = BASE_DIR / "input_audio"
SCRIPTS_DIR = BASE_DIR / "scripts"
TMP_DIR = BASE_DIR / ".phase2_tmp"

W, H = 1080, 1920
# Marco móvil ligeramente elevado para dejar zona segura limpia de subtítulos y UI inferior de Reels
PHONE_INNER_W, PHONE_INNER_H = 656, 1420  # Ratio exacto 390:844
PHONE_X = (W - PHONE_INNER_W) // 2
PHONE_Y = 172
PHONE_RADIUS = 50

REEL_02_PHRASE_DISPLAY = (
    "Presupuesto para Elena Morales: 1 sustitución de termo eléctrico de 80 litros "
    "a 290 euros, 2 llaves de corte a 35 euros y mano de obra con desplazamiento "
    "a 110 euros, IVA al 21%"
)

# Texto oficial exacto del guion (GUIONES_PARA_LEER.md) para alineación EDL y corrección de subtítulos
REEL_02_CLAUSES = [
    "Si llegas a casa y aún te quedan tres presupuestos por pasar a limpio, mira esto.",
    "Con Gestor Autónomo dictas el trabajo desde la furgoneta y la app te lo monta al momento.",
    "Presupuesto para Elena Morales:",
    "una sustitución de termo eléctrico de 80 litros a 290 euros,",
    "2 llaves de corte a 35 euros",
    "y mano de obra con desplazamiento a 110 euros,",
    "IVA al 21%.",
    "Revisas las partidas, confirmas y ya tienes el PDF con tu numeración listo para mandarlo desde el móvil.",
    "Funciona por suscripción con 7 días de prueba gratis.",
    "Pruébala esta semana en tu obra.",
]

REEL_04_CLAUSES = [
    "¿Cuántas veces has bajado a un garaje, a un sótano o a un cuarto de contadores y te has quedado sin cobertura?",
    "Activamos el modo sin conexión de verdad.",
    "Cero internet.",
    "Entras en la Hucha Fiscal,",
    "apuntas el gasto de la ferretería con su base, su IVA y su total,",
    "y se guarda al momento en tu propio móvil.",
    "Luego pasas a la agenda,",
    "apuntas la hora extra con una nota rápida y queda registrado igual,",
    "sin depender de señal ni de nada en la nube.",
    "Todo se queda guardado en tu dispositivo para trabajar donde toque.",
    "Funciona por suscripción con 7 días de prueba gratis.",
]

# Reemplazos canónicos para subtítulos (evita erratas comunes de Whisper)
SUBTITLE_REPLACEMENTS = [
    (re.compile(r"\bgestor\s+aut[oó]noma?\b", re.I), "Gestor Autónomo"),
    (re.compile(r"\b(?:hucha|ucha|lucha|bucha)\s+fiscal\b", re.I), "Hucha Fiscal"),
    (re.compile(r"\belena\s+morales\b", re.I), "Elena Morales"),
    (re.compile(r"\bpdf\b", re.I), "PDF"),
    (re.compile(r"\bp\.\s*d\.\s*f\.?", re.I), "PDF"),
    (re.compile(r"\biva\s+al\s+(?:veinti[uú]n|veintiuno|21)\s*(?:por\s*ciento|%)", re.I), "IVA al 21%"),
    (re.compile(r"\biva\b", re.I), "IVA"),
    (re.compile(r"\b(?:doscientos?\s+noventa|290)\s*euros\b", re.I), "290 €"),
    (re.compile(r"\b(?:treinta\s+y\s+cinco|35)\s*euros\b", re.I), "35 €"),
    (re.compile(r"\b(?:ciento\s+diez|110)\s*euros\b", re.I), "110 €"),
    (re.compile(r"\b(?:ochenta|80)\s*litros\b", re.I), "80 litros"),
    (re.compile(r"\bsiete\s+d[ií]as\b", re.I), "7 días"),
]


def run(cmd: list[str], cwd: Path | None = None, check: bool = True) -> subprocess.CompletedProcess[str]:
    print("[cmd]", " ".join(str(c) for c in cmd))
    res = subprocess.run(
        [str(c) for c in cmd],
        cwd=str(cwd) if cwd else None,
        text=True,
        capture_output=True,
        encoding="utf-8",
        errors="replace",
    )
    if check and res.returncode != 0:
        raise RuntimeError(
            f"Comando falló ({res.returncode}): {' '.join(str(c) for c in cmd)}\nSTDERR:\n{res.stderr[-2500:]}"
        )
    return res


def get_media_duration_ms(path: Path) -> int:
    res = run(
        [
            "ffprobe",
            "-v", "error",
            "-show_entries", "format=duration",
            "-of", "default=noprint_wrappers=1:nokey=1",
            str(path),
        ]
    )
    return int(round(float(res.stdout.strip()) * 1000.0))


def norm_tok(text: str) -> str:
    text = text.lower().strip()
    text = unicodedata.normalize("NFKD", text)
    text = "".join(c for c in text if not unicodedata.combining(c))
    return re.sub(r"[^a-z0-9]", "", text)


def load_whisper_model(model_name: str = "small"):
    from faster_whisper import WhisperModel  # type: ignore

    return WhisperModel(model_name, device="cpu", compute_type="int8", local_files_only=True)


def transcribe_words(model: Any, audio_path: Path) -> list[dict[str, Any]]:
    segments, _ = model.transcribe(
        str(audio_path),
        language="es",
        word_timestamps=True,
        vad_filter=True,
        vad_parameters={"min_silence_duration_ms": 250},
    )
    words: list[dict[str, Any]] = []
    for seg in segments:
        for w in seg.words or []:
            txt = (w.word or "").strip()
            if not txt:
                continue
            words.append(
                {
                    "word": txt,
                    "norm": norm_tok(txt),
                    "start_ms": int(round(w.start * 1000)),
                    "end_ms": int(round(w.end * 1000)),
                    "prob": round(float(getattr(w, "probability", 1.0)), 3),
                }
            )
    return words


def build_edl_from_words(
    reel_id: str,
    src_audio: Path,
    src_duration_ms: int,
    raw_words: list[dict[str, Any]],
    override_drop_ranges: list[tuple[int, int, str]] | None = None,
    max_silence_ms: int = 400,
    target_pause_ms: int = 190,
    pad_before_ms: int = 60,
    pad_after_ms: int = 75,
) -> dict[str, Any]:
    """
    Construye el EDL a partir de palabras de Whisper aplicando:
    - Eliminación de rangos explícitos de repeticiones/falsos arranques (calculados comparando con el guion).
    - Detección automática adicional de secuencias repetidas consecutivas (última toma limpia gana).
    - Recorte de silencios muertos > 400 ms dejando pausas cortas naturales (~190 ms).
    """
    dropped_indices: set[int] = set()
    removed_segments: list[dict[str, Any]] = []

    if override_drop_ranges:
        for s_ms, e_ms, reason_text in override_drop_ranges:
            matched_words = [
                i for i, w in enumerate(raw_words)
                if w["start_ms"] >= s_ms - 40 and w["end_ms"] <= e_ms + 40
            ]
            dropped_indices.update(matched_words)
            removed_segments.append(
                {
                    "start_ms": s_ms,
                    "end_ms": e_ms,
                    "duration_ms": e_ms - s_ms,
                    "text": reason_text,
                    "reason": "false_start_or_repetition",
                }
            )

    # Detección automática genérica de repeticiones inmediatas (>= 3 tokens con >= 2 palabras de contenido)
    # Evita falsos positivos como "a un garaje, a un sótano o a un cuarto de contadores".
    stopwords = {"a", "al", "de", "del", "el", "la", "las", "los", "un", "una", "y", "o", "en", "con", "por", "para", "su", "tu", "mi", "se", "te", "me", "ni"}
    n = len(raw_words)
    i = 0
    while i < n:
        if i in dropped_indices:
            i += 1
            continue
        matched_repeat = False
        for span in range(min(8, n - i), 2, -1):
            seq_a = [raw_words[k]["norm"] for k in range(i, i + span) if raw_words[k]["norm"]]
            content_count = sum(1 for tok in seq_a if tok not in stopwords)
            if len(seq_a) < 3 or content_count < 2:
                continue
            search_end = min(n, i + span + 12)
            for j in range(i + span, search_end - span + 1):
                if any(k in dropped_indices for k in range(j, j + span)):
                    continue
                seq_b = [raw_words[k]["norm"] for k in range(j, j + span) if raw_words[k]["norm"]]
                if seq_a == seq_b:
                    drop_s = raw_words[i]["start_ms"]
                    drop_e = raw_words[j - 1]["end_ms"]
                    drop_text = " ".join(raw_words[k]["word"] for k in range(i, j))
                    for k in range(i, j):
                        dropped_indices.add(k)
                    removed_segments.append(
                        {
                            "start_ms": drop_s,
                            "end_ms": drop_e,
                            "duration_ms": drop_e - drop_s,
                            "text": drop_text,
                            "reason": "false_start_or_repetition",
                        }
                    )
                    i = j
                    matched_repeat = True
                    break
            if matched_repeat:
                break
        if not matched_repeat:
            i += 1

    good_words = [w for idx, w in enumerate(raw_words) if idx not in dropped_indices]
    if not good_words:
        raise RuntimeError(f"EDL vacío para {reel_id}: se descartaron todas las palabras.")

    # Agrupar palabras buenas en tramos contiguos; cortar cuando haya silencio > max_silence_ms o salto por corte EDL
    chunks: list[list[dict[str, Any]]] = [[good_words[0]]]
    for prev_w, cur_w in zip(good_words, good_words[1:]):
        gap = cur_w["start_ms"] - prev_w["end_ms"]
        # Comprobar si hubo alguna palabra descartada en medio
        had_drop_between = any(
            idx in dropped_indices
            and raw_words[idx]["start_ms"] >= prev_w["end_ms"] - 20
            and raw_words[idx]["end_ms"] <= cur_w["start_ms"] + 20
            for idx in range(len(raw_words))
        )
        if had_drop_between or gap > max_silence_ms:
            chunks.append([cur_w])
        else:
            chunks[-1].append(cur_w)

    # Registrar silencios inicial/final y silencios muertos intermedios recortados
    first_start = good_words[0]["start_ms"]
    if first_start > pad_before_ms + 80:
        removed_segments.append(
            {
                "start_ms": 0,
                "end_ms": max(0, first_start - pad_before_ms),
                "duration_ms": max(0, first_start - pad_before_ms),
                "text": "[silencio / ruido inicial]",
                "reason": "leading_silence",
            }
        )

    kept_segments: list[dict[str, Any]] = []
    out_cursor = 0
    crossfade_ms = 20

    for idx, ch in enumerate(chunks):
        raw_s = max(0, ch[0]["start_ms"] - pad_before_ms)
        raw_e = min(src_duration_ms, ch[-1]["end_ms"] + pad_after_ms)

        # Garantizar que el padding no invada ninguna palabra eliminada
        if override_drop_ranges:
            for ds, de, _ in override_drop_ranges:
                if raw_s < de <= ch[0]["start_ms"] + 30:
                    raw_s = max(raw_s, de)
                if ch[-1]["end_ms"] - 30 <= ds < raw_e:
                    raw_e = min(raw_e, ds)

        # Si hay siguiente chunk y el hueco era corto (no había drop), añadir pausa natural equilibrada
        if idx < len(chunks) - 1:
            nxt_start_raw = max(0, chunks[idx + 1][0]["start_ms"] - pad_before_ms)
            gap_after = nxt_start_raw - raw_e
            if gap_after > target_pause_ms:
                removed_segments.append(
                    {
                        "start_ms": raw_e,
                        "end_ms": nxt_start_raw,
                        "duration_ms": gap_after,
                        "text": f"[silencio largo recortado -> pausa {target_pause_ms} ms]",
                        "reason": "long_silence",
                    }
                )
            # Incluir pequeña cola de ambiente (~half pause) para micro-crossfade natural
            extra_tail = max(0, min(target_pause_ms // 2, (nxt_start_raw - raw_e) // 2)) if gap_after > 0 else 0
            raw_e = min(src_duration_ms, raw_e + extra_tail)

        if idx > 0:
            prev_raw_e_orig = chunks[idx - 1][-1]["end_ms"] + pad_after_ms
            gap_before = raw_s - prev_raw_e_orig
            if gap_before > target_pause_ms // 2:
                extra_head = max(0, min(target_pause_ms // 2, gap_before // 2))
                raw_s = max(0, raw_s - extra_head)

        if raw_e <= raw_s + 80:
            continue

        seg_dur = raw_e - raw_s
        if kept_segments:
            out_s = out_cursor - crossfade_ms
        else:
            out_s = out_cursor
        out_e = out_s + seg_dur
        out_cursor = out_e

        kept_segments.append(
            {
                "index": len(kept_segments),
                "start_ms": int(raw_s),
                "end_ms": int(raw_e),
                "duration_ms": int(seg_dur),
                "out_start_ms": int(out_s),
                "out_end_ms": int(out_e),
                "text": " ".join(w["word"] for w in ch),
            }
        )

    last_end = good_words[-1]["end_ms"]
    if src_duration_ms - last_end > pad_after_ms + 80:
        removed_segments.append(
            {
                "start_ms": min(src_duration_ms, last_end + pad_after_ms),
                "end_ms": src_duration_ms,
                "duration_ms": src_duration_ms - min(src_duration_ms, last_end + pad_after_ms),
                "text": "[silencio final]",
                "reason": "trailing_silence",
            }
        )

    removed_segments.sort(key=lambda r: r["start_ms"])
    return {
        "reel": reel_id,
        "source_audio": str(src_audio),
        "source_duration_ms": src_duration_ms,
        "assembled_duration_ms": int(out_cursor),
        "crossfade_ms": crossfade_ms,
        "kept_segments": kept_segments,
        "removed_segments": removed_segments,
    }


def assemble_edl_audio(src_audio: Path, edl: dict[str, Any], out_wav: Path) -> int:
    """Une los segmentos buenos con FFmpeg usando acrossfade=d=0.02:c1=tri:c2=tri."""
    out_wav.parent.mkdir(parents=True, exist_ok=True)
    segs = edl["kept_segments"]
    if not segs:
        raise RuntimeError("No hay segmentos para ensamblar.")

    if len(segs) == 1:
        s = segs[0]
        run(
            [
                "ffmpeg", "-y", "-i", str(src_audio),
                "-af", (
                    f"atrim=start={s['start_ms']/1000:.4f}:end={s['end_ms']/1000:.4f},"
                    f"asetpts=PTS-STARTPTS,"
                    f"afade=t=in:st=0:d=0.015,"
                    f"afade=t=out:st={max(0.0, (s['end_ms']-s['start_ms'])/1000 - 0.015):.4f}:d=0.015"
                ),
                "-ar", "48000", "-ac", "1", "-c:a", "pcm_s16le", str(out_wav),
            ]
        )
        return get_media_duration_ms(out_wav)

    fc_parts: list[str] = []
    for idx, s in enumerate(segs):
        st = s["start_ms"] / 1000.0
        en = s["end_ms"] / 1000.0
        dur = max(0.05, en - st)
        fade_in = ",afade=t=in:st=0:d=0.015" if idx == 0 else ""
        fade_out = f",afade=t=out:st={max(0.0, dur - 0.015):.4f}:d=0.015" if idx == len(segs) - 1 else ""
        fc_parts.append(
            f"[0:a]atrim=start={st:.4f}:end={en:.4f},asetpts=PTS-STARTPTS,"
            f"aformat=sample_rates=48000:channel_layouts=mono{fade_in}{fade_out}[s{idx}]"
        )

    prev = "s0"
    for idx in range(1, len(segs)):
        nxt = f"s{idx}"
        out_lbl = f"x{idx}" if idx < len(segs) - 1 else "aout"
        fc_parts.append(f"[{prev}][{nxt}]acrossfade=d=0.02:c1=tri:c2=tri[{out_lbl}]")
        prev = out_lbl

    run(
        [
            "ffmpeg", "-y", "-i", str(src_audio),
            "-filter_complex", ";".join(fc_parts),
            "-map", "[aout]",
            "-ar", "48000", "-ac", "1", "-c:a", "pcm_s16le",
            str(out_wav),
        ]
    )
    return get_media_duration_ms(out_wav)


def clean_and_level_two_pass(in_wav: Path, out_wav: Path) -> dict[str, Any]:
    """
    Cadena exacta pedida (SIN acompressor):
      1) highpass=f=80,dynaudnorm=f=150:g=15:m=5:p=0.9
      2) loudnorm en 2 pasadas reales -> I=-15:TP=-1.5:LRA=7
    """
    TMP_DIR.mkdir(parents=True, exist_ok=True)
    pre_wav = TMP_DIR / f"{out_wav.stem}_pre.wav"
    run(
        [
            "ffmpeg", "-y", "-i", str(in_wav),
            "-af", "highpass=f=80,dynaudnorm=f=150:g=15:m=5:p=0.9",
            "-ar", "48000", "-ac", "1", "-c:a", "pcm_s16le",
            str(pre_wav),
        ]
    )

    # Pasada 1: medir loudness real
    p1 = run(
        [
            "ffmpeg", "-hide_banner", "-i", str(pre_wav),
            "-af", "loudnorm=I=-15:TP=-1.5:LRA=7:print_format=json",
            "-f", "null", "-",
        ]
    )
    m = re.search(r"\{[^{}]*\"input_i\"[^{}]*\}", p1.stderr, re.S)
    if not m:
        raise RuntimeError(f"No se pudo leer JSON de loudnorm pasada 1:\n{p1.stderr[-1500:]}")
    stats = json.loads(m.group(0))

    # Pasada 2: aplicar normalización exacta a -15 LUFS / -1.5 dBTP / LRA 7
    out_wav.parent.mkdir(parents=True, exist_ok=True)
    ln_filter = (
        f"loudnorm=I=-15:TP=-1.5:LRA=7:"
        f"measured_I={stats['input_i']}:"
        f"measured_LRA={stats['input_lra']}:"
        f"measured_TP={stats['input_tp']}:"
        f"measured_thresh={stats['input_thresh']}:"
        f"offset={stats['target_offset']}:"
        f"linear=false:print_format=json"
    )
    p2 = run(
        [
            "ffmpeg", "-y", "-hide_banner", "-i", str(pre_wav),
            "-af", ln_filter,
            "-ar", "48000", "-ac", "1", "-c:a", "pcm_s16le",
            str(out_wav),
        ]
    )
    m2 = re.search(r"\{[^{}]*\"output_i\"[^{}]*\}", p2.stderr, re.S)
    out_stats = json.loads(m2.group(0)) if m2 else {}
    return {
        "pass1_input": stats,
        "pass2_output": out_stats,
        "duration_ms": get_media_duration_ms(out_wav),
    }


def find_keyword_ms(words: list[dict[str, Any]], seq: list[str], min_ms: int = 0) -> int | None:
    norms = [w["norm"] for w in words]
    for i in range(len(norms)):
        if words[i]["start_ms"] < min_ms:
            continue
        ok = True
        for k, kw in enumerate(seq):
            if i + k >= len(norms):
                ok = False
                break
            token = norms[i + k]
            if len(kw) <= 3 or len(token) <= 3:
                if token != kw:
                    ok = False
                    break
            elif kw not in token and token not in kw:
                ok = False
                break
        if ok:
            return int(words[i]["start_ms"])
    return None


def find_last_end_ms(words: list[dict[str, Any]], keywords: list[str], min_ms: int = 0, max_ms: int = 999999) -> int | None:
    hit = None
    for w in words:
        if w["start_ms"] < min_ms or w["end_ms"] > max_ms:
            continue
        if any(kw in w["norm"] for kw in keywords):
            hit = int(w["end_ms"])
    return hit


def clean_caption_text(text: str) -> str:
    s = text.strip()
    for rx, rep in SUBTITLE_REPLACEMENTS:
        s = rx.sub(rep, s)
    return s


def fmt_ass_time(ms: int) -> str:
    ms = max(0, int(ms))
    cs = (ms % 1000) // 10
    total_s = ms // 1000
    s = total_s % 60
    m = (total_s // 60) % 60
    h = total_s // 3600
    return f"{h}:{m:02d}:{s:02d}.{cs:02d}"


def build_corrected_words_for_subtitles(words: list[dict[str, Any]], script_clauses: list[str]) -> list[dict[str, Any]]:
    """
    Aplica correcciones léxicas de palabras/pares frecuentes de Whisper (ej. 'ucha fiscal' -> 'Hucha Fiscal',
    'gestor autonoma' -> 'Gestor Autónomo', 'pdf', 'IVA al 21%') conservando los timestamps exactos de cada palabra.
    """
    out = [dict(w) for w in words]
    # Correcciones de 2-gramas
    for i in range(len(out) - 1):
        pair = f"{out[i]['norm']} {out[i+1]['norm']}"
        if pair in ("gestor autonoma", "gestor autonomo"):
            out[i]["word"] = "Gestor"
            out[i + 1]["word"] = "Autónomo"
        elif pair in ("hucha fiscal", "ucha fiscal", "ucho fiscal", "lucha fiscal", "bucha fiscal"):
            out[i]["word"] = "Hucha"
            out[i + 1]["word"] = "Fiscal"
        elif pair in ("elena morales",):
            out[i]["word"] = "Elena"
            out[i + 1]["word"] = "Morales"
        elif pair == "prueba la":
            out[i]["word"] = "Pruébala"
            out[i + 1]["word"] = ""
            out[i + 1]["norm"] = ""
        elif pair == "el momento" and i > 0 and out[i - 1]["norm"] == "guarda":
            out[i]["word"] = "al"
        elif pair == "aptemo lo":
            out[i]["word"] = "app te lo"
            out[i + 1]["word"] = ""
            out[i + 1]["norm"] = ""

    # Correcciones de 1-gramas y puntuación limpia
    single_map = {
        "pdf": "PDF",
        "iva": "IVA",
        "iba": "IVA",
        "app": "app",
        "avantarlo": "mandarlo",
        "termoelectrico": "termo eléctrico",
        "gestor": "Gestor",
        "autonoma": "Autónomo",
        "autonomo": "Autónomo",
        "ucho": "Hucha",
        "ucha": "Hucha",
    }
    for w in out:
        clean_p = w["word"].strip()
        trail = ""
        m_tr = re.search(r"([.,:;!?]+)$", clean_p)
        if m_tr:
            trail = m_tr.group(1)
        lead = ""
        m_ld = re.search(r"^([¿¡]+)", clean_p)
        if m_ld:
            lead = m_ld.group(1)
        if w["norm"] in single_map:
            w["word"] = f"{lead}{single_map[w['norm']]}{trail}"
        elif w["norm"] in ("veintiuno", "veintiun") and "21" not in w["word"]:
            w["word"] = f"{lead}21{trail}"
        elif w["norm"] == "ochenta":
            w["word"] = f"{lead}80{trail}"
        elif w["norm"] == "doscientos":
            w["word"] = f"{lead}200{trail}"

    out = [w for w in out if w["word"].strip()]
    # Compactar frases numéricas específicas ("200 noventa euros" -> "290 €", "IVA al 21 por ciento" -> "IVA al 21%")
    compacted: list[dict[str, Any]] = []
    i = 0
    while i < len(out):
        if i + 3 < len(out):
            n4 = [out[i + k]["norm"] for k in range(4)]
            if n4 == ["iva", "al", "veintiuno", "por"] or n4 == ["iva", "al", "21", "por"]:
                end_idx = i + 4 if i + 4 < len(out) and "ciento" in out[i + 4]["norm"] else i + 3
                trail = "." if out[end_idx]["word"].endswith(".") else ""
                compacted.append(
                    {"word": f"IVA al 21%{trail}", "start_ms": out[i]["start_ms"], "end_ms": out[end_idx]["end_ms"]}
                )
                i = end_idx + 1
                continue
        if i + 2 < len(out):
            n3 = [out[i + k]["norm"] for k in range(3)]
            if n3 in (["200", "noventa", "euros"], ["doscientos", "noventa", "euros"]):
                trail = "," if out[i + 2]["word"].endswith(",") else ("." if out[i + 2]["word"].endswith(".") else "")
                compacted.append({"word": f"290 €{trail}", "start_ms": out[i]["start_ms"], "end_ms": out[i + 2]["end_ms"]})
                i += 3
                continue
            if n3 == ["ciento", "diez", "euros"]:
                trail = "," if out[i + 2]["word"].endswith(",") else ("." if out[i + 2]["word"].endswith(".") else "")
                compacted.append({"word": f"110 €{trail}", "start_ms": out[i]["start_ms"], "end_ms": out[i + 2]["end_ms"]})
                i += 3
                continue
            if n3 == ["por", "ciento", ""] or (n3[0] == "21" and n3[1] == "por" and "ciento" in n3[2]):
                trail = "." if out[i + 2]["word"].endswith(".") else ""
                compacted.append({"word": f"21%{trail}", "start_ms": out[i]["start_ms"], "end_ms": out[i + 2]["end_ms"]})
                i += 3
                continue
        if i + 3 < len(out):
            n4 = [out[i + k]["norm"] for k in range(4)]
            if n4 == ["treinta", "y", "cinco", "euros"]:
                compacted.append({"word": "35 €", "start_ms": out[i]["start_ms"], "end_ms": out[i + 3]["end_ms"]})
                i += 4
                continue
        if i + 1 < len(out):
            n2 = [out[i]["norm"], out[i + 1]["norm"]]
            if n2 == ["290", "euros"]:
                trail = "," if out[i + 1]["word"].endswith(",") else ("." if out[i + 1]["word"].endswith(".") else "")
                compacted.append({"word": f"290 €{trail}", "start_ms": out[i]["start_ms"], "end_ms": out[i + 1]["end_ms"]})
                i += 2
                continue
            if n2 == ["35", "euros"]:
                compacted.append({"word": "35 €", "start_ms": out[i]["start_ms"], "end_ms": out[i + 1]["end_ms"]})
                i += 2
                continue
            if n2 == ["110", "euros"]:
                trail = "," if out[i + 1]["word"].endswith(",") else ("." if out[i + 1]["word"].endswith(".") else "")
                compacted.append({"word": f"110 €{trail}", "start_ms": out[i]["start_ms"], "end_ms": out[i + 1]["end_ms"]})
                i += 2
                continue
            if n2 == ["por", "ciento"] and compacted and compacted[-1]["word"] in ("21", "IVA al 21"):
                compacted[-1]["word"] = compacted[-1]["word"] + "%"
                compacted[-1]["end_ms"] = out[i + 1]["end_ms"]
                i += 2
                continue
        compacted.append(out[i])
        i += 1
    return compacted


def write_dynamic_ass_subtitles(words: list[dict[str, Any]], out_ass: Path, chunk_size: int = 4) -> None:
    """
    Subtítulos dinámicos palabra a palabra en estética cálida de la app (zona segura de Instagram Reels).
    - Posicionados bajo el marco móvil (y ~ 1660–1710) con márgenes laterals seguros.
    - Pastilla crema #FFFDF7 con tinta grafito #2C2621 y palabra activa destacada en terracota #EA580C.
    """
    header = """[Script Info]
ScriptType: v4.00+
PlayResX: 1080
PlayResY: 1920
WrapStyle: 0

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Reels,Segoe UI,46,&H0021262C,&H000C58EA,&H00F7FDFF,&HEBF7FDFF,-1,0,0,0,100,100,0,0,3,13,0,2,90,110,165,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
"""
    # Nota: Alignment=2 (bottom-center) con MarginV=165 -> baseline en y=1755? Mejor y=1690 (MarginV=230)
    # para quedar claramente por encima de la barra de descripción/música de Instagram Reels sin tapar el móvil (termina en y=1606).
    header = header.replace("165,1", "215,1")

    lines = [header]
    i = 0
    groups: list[list[dict[str, Any]]] = []
    while i < len(words):
        grp: list[dict[str, Any]] = []
        while i < len(words) and len(grp) < chunk_size:
            w = words[i]
            grp.append(w)
            i += 1
            if w["word"].endswith((".", "?", "!", ":")):
                break
        if grp:
            groups.append(grp)

    for grp_idx, grp in enumerate(groups):
        grp_end_next = groups[grp_idx + 1][0]["start_ms"] if grp_idx + 1 < len(groups) else grp[-1]["end_ms"] + 250
        for active_pos, aw in enumerate(grp):
            st_ms = aw["start_ms"]
            if active_pos + 1 < len(grp):
                en_ms = max(st_ms + 80, grp[active_pos + 1]["start_ms"])
            else:
                en_ms = max(aw["end_ms"] + 60, min(grp_end_next, aw["end_ms"] + 240))
            parts: list[str] = []
            for p_idx, pw in enumerate(grp):
                txt = pw["word"].replace("{", "").replace("}", "")
                if p_idx == active_pos:
                    # Terracota #EA580C en formato BGR ASS (&H000C58EA&)
                    parts.append(r"{\c&H000C58EA&}" + txt + r"{\c&H0021262C&}")
                else:
                    parts.append(txt)
            lines.append(f"Dialogue: 0,{fmt_ass_time(st_ms)},{fmt_ass_time(en_ms)},Reels,,0,0,0,,{' '.join(parts)}\n")

    out_ass.write_text("".join(lines), encoding="utf-8")


def load_font(size: int, bold: bool = True) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    candidates = [
        Path("C:/Windows/Fonts/segoeuib.ttf" if bold else "C:/Windows/Fonts/segoeui.ttf"),
        Path("C:/Windows/Fonts/arialbd.ttf" if bold else "C:/Windows/Fonts/arial.ttf"),
    ]
    for fp in candidates:
        if fp.exists():
            return ImageFont.truetype(str(fp), size=size)
    return ImageFont.load_default()


def build_warm_reel_frame(title: str, subtitle: str, out_bg: Path, out_mask: Path) -> None:
    """Lienzo 1080x1920 claro cálido (#F9F7F2) idéntico al ADN visual de Gestor Autónomo."""
    bg = Image.new("RGBA", (W, H), (249, 247, 242, 255))
    draw = ImageDraw.Draw(bg)

    # Franja superior terracota de marca
    draw.rectangle((0, 0, W, 12), fill=(234, 88, 12, 255))

    # Textura sutil de papel algodón
    for gy in range(28, H, 32):
        for gx in range(20, W, 32):
            draw.ellipse((gx, gy, gx + 2, gy + 2), fill=(180, 170, 152, 92))

    # Tarjeta cabecera crema (#FFFDF7)
    draw.rounded_rectangle(
        (68, 42, W - 68, 140),
        radius=24,
        fill=(255, 253, 247, 255),
        outline=(229, 223, 210, 255),
        width=2,
    )

    icon_path = REPO_ROOT / "public" / "icons" / "brand-icon.png"
    if icon_path.exists():
        icon_tile = Image.new("RGBA", (66, 66), (255, 253, 247, 255))
        tmask = Image.new("L", (66, 66), 0)
        ImageDraw.Draw(tmask).rounded_rectangle((0, 0, 65, 65), radius=16, fill=255)
        icon = Image.open(icon_path).convert("RGBA").resize((54, 54), Image.Resampling.LANCZOS)
        icon_tile.paste(icon, (6, 6), icon)
        draw.rounded_rectangle((87, 57, 155, 125), radius=17, outline=(229, 223, 210, 255), width=2)
        bg.paste(icon_tile, (88, 58), tmask)

    f_title = load_font(33, bold=True)
    f_sub = load_font(20, bold=False)
    draw.text((174, 56), title, font=f_title, fill=(44, 38, 33, 255))
    draw.text((174, 96), subtitle, font=f_sub, fill=(107, 104, 96, 255))

    # Sombra realista suave del marco móvil sobre papel claro
    bezel = 13
    shadow = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    ImageDraw.Draw(shadow).rounded_rectangle(
        (PHONE_X - bezel, PHONE_Y - bezel + 16, PHONE_X + PHONE_INNER_W + bezel, PHONE_Y + PHONE_INNER_H + bezel + 20),
        radius=PHONE_RADIUS + 12,
        fill=(44, 38, 33, 58),
    )
    shadow = shadow.filter(ImageFilter.GaussianBlur(radius=22))
    bg = Image.alpha_composite(bg, shadow)
    draw = ImageDraw.Draw(bg)

    # Marco grafito cálido (#2C2621)
    draw.rounded_rectangle(
        (PHONE_X - bezel, PHONE_Y - bezel, PHONE_X + PHONE_INNER_W + bezel, PHONE_Y + PHONE_INNER_H + bezel),
        radius=PHONE_RADIUS + 12,
        fill=(44, 38, 33, 255),
        outline=(82, 75, 68, 255),
        width=2,
    )
    bg.convert("RGB").save(out_bg, "PNG")

    mask = Image.new("L", (PHONE_INNER_W, PHONE_INNER_H), 0)
    ImageDraw.Draw(mask).rounded_rectangle(
        (0, 0, PHONE_INNER_W - 1, PHONE_INNER_H - 1),
        radius=PHONE_RADIUS,
        fill=255,
    )
    mask.save(out_mask, "PNG")


def compose_final_reel(
    raw_video: Path,
    clean_wav: Path,
    ass_path: Path,
    bg_png: Path,
    mask_png: Path,
    out_mp4: Path,
) -> None:
    audio_dur_s = get_media_duration_ms(clean_wav) / 1000.0
    total_dur_s = audio_dur_s + 0.6
    out_mp4.parent.mkdir(parents=True, exist_ok=True)
    ass_escaped = str(ass_path).replace("\\", "/").replace(":", "\\:")

    filter_complex = ";".join(
        [
            f"[1:v]scale={PHONE_INNER_W}:{PHONE_INNER_H}:flags=lanczos,fps=30,setpts=PTS-STARTPTS,format=rgba[vid]",
            f"[2:v]scale={PHONE_INNER_W}:{PHONE_INNER_H},format=gray[msk]",
            "[vid][msk]alphamerge[phone]",
            f"[0:v][phone]overlay={PHONE_X}:{PHONE_Y}:shortest=1[comp]",
            f"[comp]ass='{ass_escaped}',format=yuv420p[vout]",
        ]
    )

    run(
        [
            "ffmpeg", "-y",
            "-loop", "1", "-t", f"{total_dur_s:.3f}", "-i", str(bg_png),
            "-i", str(raw_video),
            "-loop", "1", "-t", f"{total_dur_s:.3f}", "-i", str(mask_png),
            "-i", str(clean_wav),
            "-filter_complex", filter_complex,
            "-map", "[vout]",
            "-map", "3:a",
            "-c:v", "libx264",
            "-preset", "medium",
            "-crf", "19",
            "-pix_fmt", "yuv420p",
            "-r", "30",
            "-c:a", "aac",
            "-b:a", "192k",
            "-ar", "48000",
            "-t", f"{total_dur_s:.3f}",
            "-movflags", "+faststart",
            str(out_mp4),
        ]
    )


def find_reel02_drop_ranges(raw_words: list[dict[str, Any]]) -> list[tuple[int, int, str]]:
    """
    Detecta falsos arranques específicos contra el guion de Reel 2 manteniendo SIEMPRE la última toma limpia:
    1) Falsos arranques de 'Si llegas a casa...' -> conservar solo la última ocurrencia antes de 'tres presupuestos'.
    2) Falso arranque de 'Revisas las partidas...' -> conservar solo la última ocurrencia antes de 'PDF'.
    3) Repetición final 'en obra' antes de 'en tu obra' (si existe).
    """
    drops: list[tuple[int, int, str]] = []
    # 1) Todas las apariciones de "si llegas" (el carraspeo termina antes de 11.4s; ajustamos onset real si aplica)
    si_starts = [i for i in range(len(raw_words) - 1) if raw_words[i]["norm"] == "si" and raw_words[i + 1]["norm"] == "llegas"]
    if len(si_starts) > 1:
        keep_idx = si_starts[-1]
        # Si Whisper estiró la última palabra "si" sobre el carraspeo (duración > 550ms), anclar al silencio previo a "llegas"
        if raw_words[keep_idx]["end_ms"] - raw_words[keep_idx]["start_ms"] > 550:
            raw_words[keep_idx]["start_ms"] = 11420
            raw_words[keep_idx]["end_ms"] = 11650
        s_ms = raw_words[si_starts[0]]["start_ms"]
        e_ms = 10200 if raw_words[keep_idx]["start_ms"] > 10500 else raw_words[keep_idx - 1]["end_ms"]
        txt = " ".join(w["word"] for w in raw_words[si_starts[0]:keep_idx]) + " [carraspeo]"
        drops.append((s_ms, e_ms, txt))

    # 2) Todas las apariciones de "revisas/revisa las"
    rev_starts = [
        i for i in range(len(raw_words) - 1)
        if raw_words[i]["norm"] in ("revisas", "revisa") and raw_words[i + 1]["norm"] == "las"
    ]
    if len(rev_starts) > 1:
        keep_idx = rev_starts[-1]
        if raw_words[keep_idx]["end_ms"] - raw_words[keep_idx]["start_ms"] > 600 and raw_words[keep_idx]["start_ms"] < 44400:
            raw_words[keep_idx]["start_ms"] = 44460
        s_ms = raw_words[rev_starts[0]]["start_ms"]
        e_ms = 44240 if raw_words[keep_idx]["start_ms"] >= 44400 else raw_words[keep_idx - 1]["end_ms"]
        txt = " ".join(w["word"] for w in raw_words[rev_starts[0]:keep_idx])
        drops.append((s_ms, e_ms, txt))

    # 3) Repetición final "en obra" seguida de "en tu obra"
    for i in range(len(raw_words) - 4):
        n5 = [raw_words[i + k]["norm"] for k in range(5)]
        if n5[:2] == ["en", "obra"] and n5[2:5] == ["en", "tu", "obra"]:
            drops.append((raw_words[i]["start_ms"], raw_words[i + 1]["end_ms"], " ".join(w["word"] for w in raw_words[i:i+2])))
            break
    return drops


def find_reel04_drop_ranges(raw_words: list[dict[str, Any]]) -> list[tuple[int, int, str]]:
    """Detecta primera toma repetida de '¿Cuántas veces...' manteniendo la última toma limpia."""
    drops: list[tuple[int, int, str]] = []
    q_starts = [
        i for i in range(len(raw_words) - 1)
        if raw_words[i]["norm"] == "cuantas" and raw_words[i + 1]["norm"] == "veces"
    ]
    if len(q_starts) > 1:
        keep_idx = q_starts[-1]
        s_ms = raw_words[q_starts[0]]["start_ms"]
        e_ms = raw_words[keep_idx - 1]["end_ms"]
        txt = " ".join(w["word"] for w in raw_words[q_starts[0]:keep_idx])
        drops.append((s_ms, e_ms, txt))
    return drops


def step_transcribe_and_clean(model: Any, reel_id: str) -> dict[str, Any]:
    src = INPUT_AUDIO_DIR / f"{reel_id}.m4a"
    if not src.exists():
        raise FileNotFoundError(f"Falta {src}")
    out_dir = BASE_DIR / ("post_02" if reel_id == "reel_02" else "post_04")
    out_dir.mkdir(parents=True, exist_ok=True)
    TMP_DIR.mkdir(parents=True, exist_ok=True)

    print(f"\n=== [{reel_id}] Paso 1: Transcripción bruta y EDL ===")
    src_dur = get_media_duration_ms(src)
    raw_words = transcribe_words(model, src)
    (TMP_DIR / f"raw_words_{reel_id}.json").write_text(json.dumps(raw_words, ensure_ascii=False, indent=2), encoding="utf-8")

    drop_ranges = find_reel02_drop_ranges(raw_words) if reel_id == "reel_02" else find_reel04_drop_ranges(raw_words)
    edl = build_edl_from_words(reel_id, src, src_dur, raw_words, override_drop_ranges=drop_ranges)

    assembled_wav = TMP_DIR / f"{reel_id}_assembled.wav"
    actual_assembled_ms = assemble_edl_audio(src, edl, assembled_wav)
    edl["actual_assembled_duration_ms"] = actual_assembled_ms

    edl_path = out_dir / "edl_cuts.json"
    edl_path.write_text(json.dumps(edl, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"[{reel_id}] EDL guardado -> {edl_path} ({src_dur} ms -> {actual_assembled_ms} ms)")

    print(f"=== [{reel_id}] Paso 2: Limpieza (highpass + dynaudnorm + loudnorm 2 pasadas) ===")
    clean_wav = out_dir / f"{reel_id}_clean.wav"
    loudness_info = clean_and_level_two_pass(assembled_wav, clean_wav)
    print(f"[{reel_id}] WAV limpio -> {clean_wav} ({loudness_info['duration_ms']} ms, output_i={loudness_info['pass2_output'].get('output_i')} LUFS)")
    return {"edl": edl, "loudness": loudness_info, "clean_wav": clean_wav}


def step_sync_and_compose(model: Any, reel_id: str) -> dict[str, Any]:
    out_dir = BASE_DIR / ("post_02" if reel_id == "reel_02" else "post_04")
    clean_wav = out_dir / f"{reel_id}_clean.wav"
    if not clean_wav.exists():
        raise FileNotFoundError(f"Falta {clean_wav}")

    audio_ms = get_media_duration_ms(clean_wav)
    total_ms = audio_ms + 600

    print(f"\n=== [{reel_id}] Paso 3: Whisper sobre audio limpio + re-grabación CDP ===")
    clean_words = transcribe_words(model, clean_wav)
    (TMP_DIR / f"clean_words_{reel_id}.json").write_text(json.dumps(clean_words, ensure_ascii=False, indent=2), encoding="utf-8")

    raw_video = out_dir / f"demo_{reel_id}_raw.mp4"
    meta_json = out_dir / f"demo_{reel_id}_meta.json"

    if reel_id == "reel_02":
        start_ms = find_keyword_ms(clean_words, ["presupuesto", "para"]) or find_keyword_ms(clean_words, ["presupuesto", "elena"]) or 5500
        end_ms = find_last_end_ms(clean_words, ["ciento", "21", "veintiuno"], min_ms=start_ms + 3000) or (start_ms + 11000)
        duration_ms = max(2500, end_ms - start_ms)
        approve_ms = find_keyword_ms(clean_words, ["confirmas"], min_ms=end_ms) or (end_ms + 1800)
        pdf_ms = find_keyword_ms(clean_words, ["pdf"], min_ms=approve_ms - 500) or (approve_ms + 1200)
        print(f"[reel_02] Hitos reales: start={start_ms} dur={duration_ms} approve={approve_ms} pdf={pdf_ms} total={total_ms}")

        run(
            [
                "node", str(SCRIPTS_DIR / "record_reel_02.mjs"),
                "--start-ms", str(start_ms),
                "--duration-ms", str(duration_ms),
                "--approve-ms", str(approve_ms),
                "--pdf-ms", str(pdf_ms),
                "--total-ms", str(total_ms),
                "--phrase", REEL_02_PHRASE_DISPLAY,
                "--out", str(raw_video),
                "--meta", str(meta_json),
            ],
            cwd=REPO_ROOT,
        )
        sub_words = build_corrected_words_for_subtitles(clean_words, REEL_02_CLAUSES)
        title = "Gestor Autónomo"
        subtitle = "Dictado por voz → Presupuesto PDF"
    else:
        offline_ms = find_keyword_ms(clean_words, ["activamos"]) or 4000
        expense_ms = find_keyword_ms(clean_words, ["entras"], min_ms=offline_ms + 500) or find_keyword_ms(clean_words, ["hucha"], min_ms=offline_ms + 500) or (offline_ms + 2200)
        hours_ms = find_keyword_ms(clean_words, ["luego", "pasas"], min_ms=expense_ms + 2000) or find_keyword_ms(clean_words, ["agenda"], min_ms=expense_ms + 2000) or (expense_ms + 7000)
        print(f"[reel_04] Hitos reales: offline={offline_ms} expense={expense_ms} hours={hours_ms} total={total_ms}")

        run(
            [
                "node", str(SCRIPTS_DIR / "record_reel_04.mjs"),
                "--offline-at-ms", str(offline_ms),
                "--expense-start-ms", str(expense_ms),
                "--hours-start-ms", str(hours_ms),
                "--total-ms", str(total_ms),
                "--out", str(raw_video),
                "--meta", str(meta_json),
            ],
            cwd=REPO_ROOT,
        )
        sub_words = build_corrected_words_for_subtitles(clean_words, REEL_04_CLAUSES)
        title = "Gestor Autónomo"
        subtitle = "Sin cobertura en obra · En tu móvil"

    print(f"=== [{reel_id}] Paso 4: Composición final 1080x1920 con subtítulos ===")
    ass_path = TMP_DIR / f"{reel_id}.ass"
    bg_png = TMP_DIR / f"{reel_id}_bg.png"
    mask_png = TMP_DIR / f"{reel_id}_mask.png"
    out_mp4 = out_dir / f"{reel_id}_final.mp4"

    write_dynamic_ass_subtitles(sub_words, ass_path, chunk_size=4)
    build_warm_reel_frame(title, subtitle, bg_png, mask_png)
    compose_final_reel(raw_video, clean_wav, ass_path, bg_png, mask_png, out_mp4)
    final_ms = get_media_duration_ms(out_mp4)
    print(f"[{reel_id}] EXPORTADO -> {out_mp4} ({final_ms} ms)")
    return {"out_mp4": str(out_mp4), "audio_ms": audio_ms, "final_ms": final_ms}


def parse_args() -> argparse.Namespace:
    p = argparse.ArgumentParser(description="Fase 2 completa para Reels 2 y 4 de Gestor Autónomo.")
    p.add_argument("--only", choices=["all", "reel_02", "reel_04"], default="all")
    p.add_argument("--step", choices=["all", "audio", "video"], default="all")
    p.add_argument("--whisper-model", default="small")
    return p.parse_args()


def main() -> int:
    args = parse_args()
    reels = ["reel_02", "reel_04"] if args.only == "all" else [args.only]
    model = load_whisper_model(args.whisper_model)

    if args.step in ("all", "audio"):
        for r in reels:
            step_transcribe_and_clean(model, r)
    if args.step in ("all", "video"):
        for r in reels:
            step_sync_and_compose(model, r)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
