import { describe, expect, it } from "vitest";
import { newUuid, uuidV4Fallback } from "./uuid";

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe("uuid helpers", () => {
  it("newUuid returns a UUID v4", () => {
    expect(newUuid()).toMatch(UUID_V4);
  });

  it("fallback returns unique UUID v4 values", () => {
    const first = uuidV4Fallback();
    const second = uuidV4Fallback();
    expect(first).toMatch(UUID_V4);
    expect(second).toMatch(UUID_V4);
    expect(first).not.toBe(second);
  });
});
