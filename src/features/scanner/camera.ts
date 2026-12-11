export type CameraOption = {
  id: string;
  label: string;
};

const VIRTUAL_CAMERA_PATTERN =
  /obs|virtual|snap camera|manycam|droidcam|epoccam|iriun|splitcam|vcam|ndi/i;

export function isVirtualCamera(label: string): boolean {
  return VIRTUAL_CAMERA_PATTERN.test(label);
}

/**
 * Prefer a previously selected camera, then a real (non-virtual) camera.
 * The previous implementation fell back to the last device, which often
 * selected a virtual camera on desktop.
 */
export function selectPreferredCamera(
  cameras: CameraOption[],
  storedId?: string | null,
): CameraOption | null {
  if (cameras.length === 0) return null;

  if (storedId) {
    const stored = cameras.find((camera) => camera.id === storedId);
    if (stored) return stored;
  }

  const realCameras = cameras.filter((camera) => !isVirtualCamera(camera.label));
  const candidates = realCameras.length > 0 ? realCameras : cameras;

  const rearFacing = candidates.find((camera) =>
    /back|rear|environment|belakang/i.test(camera.label),
  );
  return rearFacing ?? candidates[0] ?? null;
}

/**
 * Pick the opposite facing camera when labels reveal it, otherwise cycle.
 */
export function pickNextCamera(
  cameras: CameraOption[],
  currentId: string,
): CameraOption | null {
  if (cameras.length < 2) return null;

  const currentIndex = cameras.findIndex((camera) => camera.id === currentId);
  const currentLabel = currentIndex >= 0 ? cameras[currentIndex]?.label ?? "" : "";
  const currentIsBack = /back|rear|environment|belakang/i.test(currentLabel);

  const opposite = cameras.find(
    (camera) =>
      camera.id !== currentId &&
      (currentIsBack
        ? /front|user|depan/i.test(camera.label)
        : /back|rear|environment|belakang/i.test(camera.label)),
  );
  if (opposite) return opposite;

  return cameras[(currentIndex + 1 + cameras.length) % cameras.length] ?? null;
}

