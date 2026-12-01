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
