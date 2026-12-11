export const PRELOAD_RELOAD_COOLDOWN_MS = 10_000;
export const PRELOAD_RELOAD_KEY = "presisi7:preload-reload-at";

export function shouldReloadAfterPreloadError(
  now: number,
  lastReloadAt: number | null,
): boolean {
  if (lastReloadAt === null || Number.isNaN(lastReloadAt)) return true;
  return now - lastReloadAt > PRELOAD_RELOAD_COOLDOWN_MS;
}

type InstallOptions = {
  addEventListener?: (type: string, listener: (event: Event) => void) => void;
  reload?: () => void;
  now?: () => number;
  storage?: Pick<Storage, "getItem" | "setItem">;
};

export function installPreloadRecovery(options: InstallOptions = {}): void {
  const addEventListener =
    options.addEventListener ??
    ((type, listener) => window.addEventListener(type, listener));
  const reload = options.reload ?? (() => window.location.reload());
  const now = options.now ?? (() => Date.now());
  const storage = options.storage ?? window.sessionStorage;

  addEventListener("vite:preloadError", (event) => {
    let lastReloadAt: number | null = null;
    try {
      const raw = storage.getItem(PRELOAD_RELOAD_KEY);
      lastReloadAt = raw === null ? null : Number(raw);
    } catch {
      lastReloadAt = null;
    }

    const timestamp = now();
    if (!shouldReloadAfterPreloadError(timestamp, lastReloadAt)) return;

    event.preventDefault();
    try {
      storage.setItem(PRELOAD_RELOAD_KEY, String(timestamp));
    } catch {
      // Storage can be unavailable; a single reload is still safe.
    }
    reload();
  });
}
