const PIN_STORAGE_KEY = '24s20-admin-pin';

export interface StoredPinConfig {
  salt: string;
  hash: string;
  autoLock: boolean;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function generateSalt(): string {
  try {
    const arr = new Uint8Array(16);
    crypto.getRandomValues(arr);
    return bytesToHex(arr);
  } catch {
    return `${Date.now().toString(16)}${Math.random().toString(16).slice(2)}`;
  }
}

export async function hashPin(pin: string, salt: string): Promise<string> {
  const input = `${salt}:${pin}:24s20-admin`;
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const enc = new TextEncoder();
    const digest = await crypto.subtle.digest('SHA-256', enc.encode(input));
    return bytesToHex(new Uint8Array(digest));
  }
  // Fallback for non-secure local previews where SubtleCrypto may be unavailable
  let h1 = 0xdeadbeef ^ input.length;
  let h2 = 0x41c6ce57 ^ input.length;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `${(h2 >>> 0).toString(16).padStart(8, '0')}${(h1 >>> 0).toString(16).padStart(8, '0')}`;
}

export function loadPinConfig(): StoredPinConfig | null {
  try {
    const raw = localStorage.getItem(PIN_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredPinConfig;
    if (!parsed?.hash || !parsed?.salt) return null;
    return {
      salt: parsed.salt,
      hash: parsed.hash,
      autoLock: parsed.autoLock !== false,
    };
  } catch {
    return null;
  }
}

export function savePinConfig(config: StoredPinConfig | null): void {
  try {
    if (!config) {
      localStorage.removeItem(PIN_STORAGE_KEY);
    } else {
      localStorage.setItem(PIN_STORAGE_KEY, JSON.stringify(config));
    }
  } catch {
    // ignore storage errors
  }
}

export async function createPinConfig(pin: string, autoLock = true): Promise<StoredPinConfig> {
  const salt = generateSalt();
  const hash = await hashPin(pin, salt);
  return { salt, hash, autoLock };
}

export async function verifyPin(pin: string, config: StoredPinConfig): Promise<boolean> {
  const candidate = await hashPin(pin, config.salt);
  return candidate === config.hash;
}
