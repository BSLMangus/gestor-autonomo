export const TARGET_WHISPER_SAMPLE_RATE = 16000;

/**
 * Mezcla canales a mono y remuestrea linealmente a 16 kHz.
 * Función pura (sin APIs DOM) reutilizada como fallback y en tests unitarios.
 */
export function resampleChannelsTo16kMono(
  channels: Float32Array[],
  sourceSampleRate: number,
  targetSampleRate: number = TARGET_WHISPER_SAMPLE_RATE
): Float32Array {
  const firstChannel = channels[0];
  if (!firstChannel || firstChannel.length === 0 || sourceSampleRate <= 0) {
    return new Float32Array(0);
  }

  const inputLength = firstChannel.length;
  const numChannels = channels.length;
  const mono = new Float32Array(inputLength);

  if (numChannels === 1) {
    mono.set(firstChannel);
  } else {
    for (let i = 0; i < inputLength; i += 1) {
      let sum = 0;
      for (let c = 0; c < numChannels; c += 1) {
        sum += channels[c]?.[i] ?? 0;
      }
      mono[i] = sum / numChannels;
    }
  }

  if (sourceSampleRate === targetSampleRate) {
    return mono;
  }

  const ratio = sourceSampleRate / targetSampleRate;
  const outputLength = Math.max(1, Math.round(inputLength / ratio));
  const output = new Float32Array(outputLength);

  for (let i = 0; i < outputLength; i += 1) {
    const srcPos = i * ratio;
    const leftIdx = Math.floor(srcPos);
    const rightIdx = Math.min(leftIdx + 1, inputLength - 1);
    const frac = srcPos - leftIdx;
    const left = mono[leftIdx] ?? 0;
    const right = mono[rightIdx] ?? left;
    output[i] = left + (right - left) * frac;
  }

  return output;
}

function getAudioContextCtor(): (new () => AudioContext) | null {
  if (typeof window === "undefined") return null;
  const win = window as unknown as {
    AudioContext?: new () => AudioContext;
    webkitAudioContext?: new () => AudioContext;
  };
  return win.AudioContext ?? win.webkitAudioContext ?? null;
}

function getOfflineAudioContextCtor():
  | (new (numberOfChannels: number, length: number, sampleRate: number) => OfflineAudioContext)
  | null {
  if (typeof window === "undefined") return null;
  const win = window as unknown as {
    OfflineAudioContext?: new (
      numberOfChannels: number,
      length: number,
      sampleRate: number
    ) => OfflineAudioContext;
    webkitOfflineAudioContext?: new (
      numberOfChannels: number,
      length: number,
      sampleRate: number
    ) => OfflineAudioContext;
  };
  return win.OfflineAudioContext ?? win.webkitOfflineAudioContext ?? null;
}

/**
 * Decodifica un Blob de audio (webm/opus, mp4/aac, ogg/opus) a PCM Float32 mono 16 kHz.
 * Cierra siempre el AudioContext en `finally` para evitar fugas en Safari iOS.
 */
export async function decodeAudioBlobToPcm16k(blob: Blob): Promise<Float32Array> {
  const AudioCtx = getAudioContextCtor();
  if (!AudioCtx) {
    throw new Error("Este navegador no soporta decodificación de audio local (AudioContext).");
  }

  const audioCtx = new AudioCtx();
  try {
    const arrayBuffer = await blob.arrayBuffer();
    const decoded = await audioCtx.decodeAudioData(arrayBuffer.slice(0));

    if (decoded.sampleRate === TARGET_WHISPER_SAMPLE_RATE && decoded.numberOfChannels === 1) {
      return decoded.getChannelData(0).slice();
    }

    const OfflineCtx = getOfflineAudioContextCtor();
    if (OfflineCtx) {
      try {
        const targetLength = Math.max(1, Math.ceil(decoded.duration * TARGET_WHISPER_SAMPLE_RATE));
        const offlineCtx = new OfflineCtx(1, targetLength, TARGET_WHISPER_SAMPLE_RATE);
        const source = offlineCtx.createBufferSource();
        source.buffer = decoded;
        source.connect(offlineCtx.destination);
        source.start(0);
        const rendered = await offlineCtx.startRendering();
        return rendered.getChannelData(0).slice();
      } catch {
        // Fallback a resampleo lineal puro si OfflineAudioContext no soporta 16 kHz en algún dispositivo
      }
    }

    const channels: Float32Array[] = [];
    for (let c = 0; c < decoded.numberOfChannels; c += 1) {
      channels.push(decoded.getChannelData(c));
    }
    return resampleChannelsTo16kMono(channels, decoded.sampleRate, TARGET_WHISPER_SAMPLE_RATE);
  } finally {
    await audioCtx.close().catch(() => undefined);
  }
}
