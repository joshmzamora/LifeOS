const ALIASES: Record<string, string> = {
  dhw: "dining hall west", rcw: "rec center west", ac: "activity center",
  gym: "recreation", food: "dining", mcd: "mcdermott",
};

export function matchesCampusPlace(query: string, text: string): boolean {
  const normalize = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const needle = normalize(query);
  const expanded = ALIASES[needle] ?? needle;
  const haystack = normalize(text);
  return expanded.split(" ").every((word) => haystack.includes(word));
}
