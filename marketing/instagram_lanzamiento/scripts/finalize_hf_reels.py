import json
import re
import subprocess
from pathlib import Path

BASE = Path("marketing/instagram_lanzamiento")


def probe_video(path: Path) -> dict:
    raw = subprocess.check_output(
        [
            "ffprobe",
            "-v",
            "error",
            "-print_format",
            "json",
            "-show_streams",
            "-show_format",
            str(path),
        ],
        text=True,
    )
    return json.loads(raw)


def measure_loudness(path: Path) -> dict:
    p = subprocess.run(
        [
            "ffmpeg",
            "-hide_banner",
            "-i",
            str(path),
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
    m = re.search(r"\{[\s\S]*\}", p.stderr)
    if not m:
        raise RuntimeError(f"Could not parse loudnorm JSON for {path}: {p.stderr[-500:]}")
    return json.loads(m.group(0))


def finalize_reel(src: Path, dst: Path, timestamps, sheet_out: Path):
    info = probe_video(src)
    vstream = next(s for s in info["streams"] if s["codec_type"] == "video")
    w, h = int(vstream["width"]), int(vstream["height"])
    codec = vstream["codec_name"]
    pix = vstream.get("pix_fmt")
    rfr = vstream.get("r_frame_rate")

    copy_video = w == 1080 and h == 1920 and codec == "h264" and pix == "yuv420p" and rfr in ("30/1", "30000/1000")
    stats = measure_loudness(src)
    measured_i = float(stats["input_i"])
    delta_db = -15.0 - measured_i
    print(f"SRC {src.name}: {w}x{h} {codec} {pix} {rfr} | copy_video={copy_video} | I={measured_i:.2f} LUFS TP={stats['input_tp']} | gain={delta_db:+.2f} dB")

    v_args = ["-c:v", "copy"] if copy_video else ["-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "19", "-r", "30"]
    cmd = [
        "ffmpeg",
        "-y",
        "-hide_banner",
        "-i",
        str(src),
        *v_args,
        "-af",
        f"volume={delta_db:.2f}dB,alimiter=limit=-1.5dB:level=false",
        "-c:a",
        "aac",
        "-b:a",
        "192k",
        "-ar",
        "48000",
        "-ac",
        "2",
        "-movflags",
        "+faststart",
        str(dst),
    ]
    res = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace")
    if res.returncode != 0:
        raise RuntimeError(f"FFmpeg finalize failed for {dst}: {res.stderr[-600:]}")

    out_info = probe_video(dst)
    ov = next(s for s in out_info["streams"] if s["codec_type"] == "video")
    oa = next(s for s in out_info["streams"] if s["codec_type"] == "audio")
    out_loud = measure_loudness(dst)
    dur = float(out_info["format"]["duration"])
    size_mb = int(out_info["format"]["size"]) / (1024 * 1024)
    print(
        f"FINAL {dst.name}: {ov['width']}x{ov['height']} {ov['codec_name']} {ov['pix_fmt']} {ov['r_frame_rate']} | "
        f"audio={oa['codec_name']} {oa['sample_rate']}Hz {int(oa.get('bit_rate', 0))//1000}kbps | "
        f"dur={dur:.3f}s size={size_mb:.2f}MB | I={out_loud['input_i']} LUFS TP={out_loud['input_tp']} dBTP"
    )

    # Extract 8 exact frames and tile 4x2 into a high-res contact sheet
    tmp_dir = dst.parent / "_tmp_sheet"
    tmp_dir.mkdir(exist_ok=True)
    frame_paths = []
    for idx, t in enumerate(timestamps):
        fp = tmp_dir / f"f_{idx}.png"
        subprocess.run(
            [
                "ffmpeg",
                "-y",
                "-hide_banner",
                "-loglevel",
                "error",
                "-ss",
                f"{t:.3f}",
                "-i",
                str(dst),
                "-frames:v",
                "1",
                "-vf",
                "scale=360:640",
                str(fp),
            ],
            check=True,
        )
        frame_paths.append(fp)

    inputs = []
    for fp in frame_paths:
        inputs.extend(["-i", str(fp)])
    filter_complex = "".join(f"[{i}:v]" for i in range(8)) + "xstack=inputs=8:layout=0_0|w0_0|w0+w1_0|w0+w1+w2_0|0_h0|w0_h0|w0+w1_h0|w0+w1+w2_h0[out]"
    subprocess.run(
        [
            "ffmpeg",
            "-y",
            "-hide_banner",
            "-loglevel",
            "error",
            *inputs,
            "-filter_complex",
            filter_complex,
            "-map",
            "[out]",
            str(sheet_out),
        ],
        check=True,
    )
    for fp in frame_paths:
        fp.unlink(missing_ok=True)
    tmp_dir.rmdir()
    print(f"SHEET {sheet_out.name} written cleanly.")


def main():
    finalize_reel(
        BASE / "post_02/reel_02_hf_raw.mp4",
        BASE / "post_02/reel_02_final.mp4",
        [0.2, 2.8, 12.5, 25.5, 27.1, 27.8, 29.8, 34.5],
        BASE / "post_02/contact_sheet_reel_02.png",
    )
    finalize_reel(
        BASE / "post_04/reel_04_hf_raw.mp4",
        BASE / "post_04/reel_04_final.mp4",
        [0.2, 2.8, 8.5, 13.5, 16.5, 22.5, 26.0, 34.5],
        BASE / "post_04/contact_sheet_reel_04.png",
    )


if __name__ == "__main__":
    main()
