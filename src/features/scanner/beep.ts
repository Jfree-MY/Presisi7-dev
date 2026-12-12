type AudioContextConstructor = typeof AudioContext;

let audioContext: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const ctor =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: AudioContextConstructor }).webkitAudioContext;
  if (!ctor) return null;
  if (!audioContext) {
    audioContext = new ctor();
  }
  return audioContext;
}

/** Call from a user gesture so later scan feedback is allowed to play. */
export function unlockScanAudio(): void {
  try {
    const context = getAudioContext();
    if (context && context.state === "suspended") {
      void context.resume();
    }
  } catch {
    // Audio is optional; ignore unsupported browsers.
  }
}

export function playScanFeedback(ok: boolean): void {
  try {
    const context = getAudioContext();
    if (!context) return;
    if (context.state === "suspended") {
      void context.resume();
    }

    const now = context.currentTime;
    const duration = ok ? 0.14 : 0.24;
    const oscillator = context.createOscillator();
    const gain = context.createGain();

    oscillator.type = "sine";
    oscillator.frequency.setValueAtTime(ok ? 880 : 220, now);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.16, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    oscillator.connect(gain);
    gain.connect(context.destination);
    oscillator.start(now);
    oscillator.stop(now + duration + 0.02);
  } catch {
    // Audio is optional; ignore failures.
  }
}
