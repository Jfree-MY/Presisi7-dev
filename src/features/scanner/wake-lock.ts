type WakeLockSentinelLike = {
  released: boolean;
  release: () => Promise<void>;
  addEventListener: (type: "release", listener: () => void) => void;
};

type WakeLockNavigator = Navigator & {
  wakeLock?: {
    request: (type: "screen") => Promise<WakeLockSentinelLike>;
  };
};

let sentinel: WakeLockSentinelLike | null = null;

export async function requestScreenWakeLock(): Promise<void> {
  try {
    const wakeLock = (navigator as WakeLockNavigator).wakeLock;
    if (!wakeLock) return;
    if (sentinel && !sentinel.released) return;
    sentinel = await wakeLock.request("screen");
    sentinel.addEventListener("release", () => {
      sentinel = null;
    });
  } catch {
    // Wake lock is optional; some browsers deny it outside fullscreen.
  }
}

export function releaseScreenWakeLock(): void {
  const current = sentinel;
  sentinel = null;
  if (!current) return;
  try {
    void current.release();
  } catch {
    // Ignore release failures.
  }
}
