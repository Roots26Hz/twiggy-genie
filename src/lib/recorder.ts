const RATE = 16_000;
const MAX_MS = 20_000;
const NO_SPEECH_MS = 8_000;
const PAUSE_MS = 1_300;

export type Recording = { wav: Blob; peak: number };

export interface Recorder {
  stop(): void;
  cancel(): void;
  /** Resolves when the speaker pauses or presses stop. Null if cancelled. */
  done: Promise<Recording | null>;
}

/** Records one utterance from the microphone. Works in any current browser, unlike speech recognition. */
export async function record(context: AudioContext): Promise<Recorder> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  await context.resume();
  const analyser = context.createAnalyser();
  analyser.fftSize = 2048;
  context.createMediaStreamSource(stream).connect(analyser);
  const media = new MediaRecorder(stream);
  const chunks: Blob[] = [];
  media.ondataavailable = (e) => chunks.push(e.data);

  const samples = new Float32Array(analyser.fftSize);
  const started = performance.now();
  let peak = 0;
  let floor = Infinity;
  let lastVoice = 0;
  let loudTicks = 0;
  let cancelled = false;
  const stop = () => {
    if (media.state !== "inactive") media.stop();
  };
  const timer = setInterval(() => {
    analyser.getFloatTimeDomainData(samples);
    const level = Math.sqrt(samples.reduce((n, s) => n + s * s, 0) / samples.length);
    const now = performance.now();
    peak = Math.max(peak, level);
    // The quietest moment so far is the room. Speech stands well above it.
    if (level > 0) floor = Math.min(floor, level);
    const loud = level > Math.max(0.01, Math.min(floor * 3, 0.05));
    loudTicks = loud ? loudTicks + 1 : 0;
    if (loudTicks >= 2) lastVoice = now;
    const paused = lastVoice > 0 && now - lastVoice > PAUSE_MS;
    const silent = lastVoice === 0 && now - started > NO_SPEECH_MS;
    if (paused || silent || now - started > MAX_MS) stop();
  }, 80);

  const done = new Promise<Recording | null>((resolve, reject) => {
    media.onstop = async () => {
      clearInterval(timer);
      stream.getTracks().forEach((t) => t.stop());
      try {
        resolve(cancelled ? null : { wav: await toWav(new Blob(chunks, { type: media.mimeType }), context), peak });
      } catch (error) {
        reject(error);
      } finally {
        void context.close().catch(() => undefined);
      }
    };
  });
  media.start();
  return {
    stop,
    cancel: () => {
      cancelled = true;
      stop();
    },
    done,
  };
}

/** Browsers record in different formats. 16 kHz mono WAV is small and every service reads it. */
async function toWav(recording: Blob, context: AudioContext): Promise<Blob> {
  const decoded = await context.decodeAudioData(await recording.arrayBuffer());
  const offline = new OfflineAudioContext(1, Math.max(1, Math.ceil(decoded.duration * RATE)), RATE);
  const source = offline.createBufferSource();
  source.buffer = decoded;
  source.connect(offline.destination);
  source.start();
  return encodeWav((await offline.startRendering()).getChannelData(0));
}

export function encodeWav(samples: Float32Array): Blob {
  const view = new DataView(new ArrayBuffer(44 + samples.length * 2));
  const text = (at: number, s: string) => [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  text(0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  text(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, RATE, true);
  view.setUint32(28, RATE * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, "data");
  view.setUint32(40, samples.length * 2, true);
  samples.forEach((s, i) => view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, s)) * 0x7fff, true));
  return new Blob([view.buffer], { type: "audio/wav" });
}
