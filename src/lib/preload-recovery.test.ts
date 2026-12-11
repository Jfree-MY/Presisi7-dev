import { describe, expect, it, vi } from "vitest";
import {
  PRELOAD_RELOAD_COOLDOWN_MS,
  PRELOAD_RELOAD_KEY,
  installPreloadRecovery,
  shouldReloadAfterPreloadError,
} from "./preload-recovery";

describe("shouldReloadAfterPreloadError", () => {
  it("reloads when there is no previous reload", () => {
    expect(shouldReloadAfterPreloadError(1000, null)).toBe(true);
  });

  it("blocks a reload inside the cooldown window", () => {
    expect(shouldReloadAfterPreloadError(1000, 1000)).toBe(false);
    expect(shouldReloadAfterPreloadError(1000 + PRELOAD_RELOAD_COOLDOWN_MS - 1, 1000)).toBe(false);
  });

  it("allows a reload after the cooldown window", () => {
    expect(shouldReloadAfterPreloadError(1000 + PRELOAD_RELOAD_COOLDOWN_MS + 1, 1000)).toBe(true);
  });

  it("treats a corrupt timestamp as missing", () => {
    expect(shouldReloadAfterPreloadError(1000, Number.NaN)).toBe(true);
  });
});

describe("installPreloadRecovery", () => {
  function setup(lastReloadAt: string | null) {
    const listeners: Record<string, (event: Event) => void> = {};
    const storage = {
      getItem: vi.fn((key: string) => (key === PRELOAD_RELOAD_KEY ? lastReloadAt : null)),
      setItem: vi.fn(),
    };
    const reload = vi.fn();
    installPreloadRecovery({
      addEventListener: (type, listener) => {
        listeners[type] = listener;
      },
      reload,
      now: () => 50_000,
      storage,
    });
    return { listeners, storage, reload };
  }

  it("prevents the default and reloads on the first preload failure", () => {
    const { listeners, storage, reload } = setup(null);
    const event = { preventDefault: vi.fn() } as unknown as Event;
    listeners["vite:preloadError"]?.(event);
    expect(event.preventDefault).toHaveBeenCalled();
    expect(storage.setItem).toHaveBeenCalledWith(PRELOAD_RELOAD_KEY, "50000");
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("does not loop when the failure repeats inside the cooldown", () => {
    const { listeners, reload } = setup(String(45_000));
    const event = { preventDefault: vi.fn() } as unknown as Event;
    listeners["vite:preloadError"]?.(event);
    expect(event.preventDefault).not.toHaveBeenCalled();
    expect(reload).not.toHaveBeenCalled();
  });
});
