import { describe, expect, it } from "vitest";
import { isVirtualCamera, selectPreferredCamera, type CameraOption } from "./camera";

const cameras: CameraOption[] = [
  { id: "1", label: "OBS Virtual Camera" },
  { id: "2", label: "Integrated Camera" },
  { id: "3", label: "USB Camera" },
];

describe("isVirtualCamera", () => {
  it("detects common virtual camera labels", () => {
    expect(isVirtualCamera("OBS Virtual Camera")).toBe(true);
    expect(isVirtualCamera("Snap Camera")).toBe(true);
    expect(isVirtualCamera("Integrated Camera")).toBe(false);
  });
});

describe("selectPreferredCamera", () => {
  it("returns null for an empty list", () => {
    expect(selectPreferredCamera([])).toBeNull();
  });

  it("uses the stored camera when it still exists", () => {
    expect(selectPreferredCamera(cameras, "3")?.id).toBe("3");
  });

  it("skips virtual cameras by default", () => {
    expect(selectPreferredCamera(cameras)?.id).toBe("2");
  });

  it("prefers a rear/environment camera", () => {
    const list: CameraOption[] = [
      { id: "front", label: "Front Camera" },
      { id: "rear", label: "Back Camera" },
    ];
    expect(selectPreferredCamera(list)?.id).toBe("rear");
  });

  it("falls back to the first camera instead of the last", () => {
    const list: CameraOption[] = [
      { id: "first", label: "" },
      { id: "second", label: "" },
    ];
    expect(selectPreferredCamera(list)?.id).toBe("first");
  });

  it("uses virtual cameras when no real camera exists", () => {
    const list: CameraOption[] = [
      { id: "v1", label: "OBS Virtual Camera" },
      { id: "v2", label: "Snap Camera" },
    ];
    expect(selectPreferredCamera(list)?.id).toBe("v1");
  });
});
