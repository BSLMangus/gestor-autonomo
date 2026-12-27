import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

/**
 * Grabador de vídeo retina nítido usando CDP `Page.startScreencast` + FFmpeg.
 * Evita el bug de Playwright #37701 (recordVideo + deviceScaleFactor > 1 pinta 1/4 de pantalla con fondo gris).
 */
export function createCdpRecorder(page, { width = 780, height = 1688, quality = 92, tmpDir }) {
  fs.mkdirSync(tmpDir, { recursive: true });
  const frames = [];
  let client = null;
  let startAt = 0;
  let stopped = false;
  let frameIndex = 0;
  let writeChain = Promise.resolve();

  const onScreencastFrame = (ev) => {
    if (stopped || !client) return;
    const tMs = Math.max(0, Math.round(performance.now() - startAt));
    const filePath = path.join(tmpDir, `frame_${String(frameIndex++).padStart(5, "0")}.jpg`);
    const buf = Buffer.from(ev.data, "base64");
    frames.push({ filePath, tMs });
    fs.writeFileSync(filePath, buf);
    writeChain = writeChain.then(() =>
      client.send("Page.screencastFrameAck", { sessionId: ev.sessionId }).catch(() => {})
    );
  };

  async function captureManualFrame(tMs) {
    if (!client) return;
    const res = await client.send("Page.captureScreenshot", {
      format: "jpeg",
      quality,
    });
    const filePath = path.join(tmpDir, `frame_${String(frameIndex++).padStart(5, "0")}.jpg`);
    fs.writeFileSync(filePath, Buffer.from(res.data, "base64"));
    frames.push({ filePath, tMs });
  }

  async function start() {
    client = await page.context().newCDPSession(page);
    startAt = performance.now();
    // Frame inicial garantizado en t=0 (viewport ya pintado)
    await captureManualFrame(0);
    client.on("Page.screencastFrame", onScreencastFrame);
    await client.send("Page.startScreencast", {
      format: "jpeg",
      quality,
      maxWidth: width,
      maxHeight: height,
      everyNthFrame: 1,
    });
  }

  async function stopAndEncode(outWebmPath, finalDurationMs) {
    if (stopped) return null;
    stopped = true;
    const elapsedMs = Math.max(finalDurationMs ?? 0, Math.round(performance.now() - startAt));

    try {
      await client?.send("Page.stopScreencast");
    } catch {
      // ignore
    }
    client?.off("Page.screencastFrame", onScreencastFrame);
    await writeChain;

    // Frame de cierre si ha pasado tiempo desde el último screencast
    try {
      if (frames.length === 0 || elapsedMs - frames[frames.length - 1].tMs > 120) {
        await captureManualFrame(elapsedMs);
      }
    } catch {
      // ignore
    }

    try {
      await client?.detach();
    } catch {
      // ignore
    }

    if (frames.length === 0) {
      throw new Error("CDP screencast no capturó ningún frame.");
    }

    // Ordenar y garantizar marcas monotónicas
    frames.sort((a, b) => a.tMs - b.tMs);
    const lines = [];
    for (let i = 0; i < frames.length; i++) {
      const f = frames[i];
      const nextT = i + 1 < frames.length ? frames[i + 1].tMs : elapsedMs;
      const durSec = Math.max(0.015, (nextT - f.tMs) / 1000);
      const safePath = f.filePath.replace(/\\/g, "/").replace(/'/g, "'\\''");
      lines.push(`file '${safePath}'`);
      lines.push(`duration ${durSec.toFixed(4)}`);
    }
    // El demuxer concat de FFmpeg exige repetir el último archivo
    const lastPath = frames[frames.length - 1].filePath.replace(/\\/g, "/").replace(/'/g, "'\\''");
    lines.push(`file '${lastPath}'`);

    const listPath = path.join(tmpDir, "frames.txt");
    fs.writeFileSync(listPath, lines.join("\n") + "\n", "utf-8");

    fs.mkdirSync(path.dirname(outWebmPath), { recursive: true });
    const isMp4 = path.extname(outWebmPath).toLowerCase() === ".mp4";
    const codecArgs = isMp4
      ? [
          "-c:v", "libx264",
          "-pix_fmt", "yuv420p",
          "-crf", "20",
          "-preset", "medium",
          "-movflags", "+faststart",
        ]
      : [
          "-c:v", "libvpx-vp9",
          "-crf", "24",
          "-b:v", "0",
          "-cpu-used", "5",
          "-row-mt", "1",
          "-pix_fmt", "yuv420p",
        ];

    const ffArgs = [
      "-y",
      "-f", "concat",
      "-safe", "0",
      "-i", listPath,
      "-vf", `fps=30,scale=${width}:${height}:flags=lanczos:in_range=full:out_range=limited,format=yuv420p`,
      "-t", (elapsedMs / 1000).toFixed(3),
      ...codecArgs,
      "-an",
      outWebmPath,
    ];
    const res = spawnSync("ffmpeg", ffArgs, { encoding: "utf-8" });
    if (res.status !== 0) {
      throw new Error(`FFmpeg falló al ensamblar ${outWebmPath}:\n${res.stderr}`);
    }

    fs.rmSync(tmpDir, { recursive: true, force: true });
    return {
      frameCount: frames.length,
      durationMs: elapsedMs,
    };
  }

  return {
    start,
    stopAndEncode,
    getElapsedMs: () => Math.max(0, Math.round(performance.now() - startAt)),
  };
}
