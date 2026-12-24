// Five random bits per character. Leave out letters that resemble digits.
export const DEVICE_LINK_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
const codePattern = /^[2-9A-HJ-NP-Z]{16}$/;

export function normalizeDeviceLinkCode(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const code = value.replace(/[\s-]/g, "").toUpperCase();
  return codePattern.test(code) ? code : null;
}

export function deviceLinkFromHash(hash: string): string | null {
  return normalizeDeviceLinkCode(new URLSearchParams(hash.slice(1)).get("pair"));
}

/** Whose workspace a pairing link opens. Links made before 2026-12-24 don't say. */
export function deviceLinkProfileFromHash(hash: string): string | null {
  const profile = new URLSearchParams(hash.slice(1)).get("profile");
  return profile !== null && ["josh", "joel", "arav", "none"].includes(profile) ? profile : null;
}
