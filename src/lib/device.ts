export type StoredDevice = {
  id: string;
  name: string;
  secret: string;
};

const DEVICE_ID_KEY = "presisi7.device.id";
const DEVICE_NAME_KEY = "presisi7.device.name";
const DEVICE_SECRET_KEY = "presisi7.device.secret";

export function getStoredDevice(): StoredDevice | null {
  try {
    const id = window.localStorage.getItem(DEVICE_ID_KEY);
    const name = window.localStorage.getItem(DEVICE_NAME_KEY);
    const secret = window.localStorage.getItem(DEVICE_SECRET_KEY);
    if (!id || !name || !secret) return null;
    return { id, name, secret };
  } catch {
    return null;
  }
}

export function saveStoredDevice(device: StoredDevice): void {
  window.localStorage.setItem(DEVICE_ID_KEY, device.id);
  window.localStorage.setItem(DEVICE_NAME_KEY, device.name);
  window.localStorage.setItem(DEVICE_SECRET_KEY, device.secret);
}

export function clearStoredDevice(): void {
  window.localStorage.removeItem(DEVICE_ID_KEY);
  window.localStorage.removeItem(DEVICE_NAME_KEY);
  window.localStorage.removeItem(DEVICE_SECRET_KEY);
}
