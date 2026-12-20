/** Short title from the first user message: first six words, sentence case. */
export function titleFrom(text: string): string {
  const clean = text.replace(/\s+/g, " ").trim();
  const words = clean.split(" ").slice(0, 6).join(" ");
  const t = (words.length < clean.length ? words + "…" : words).slice(0, 120);
  return t.charAt(0).toUpperCase() + t.slice(1);
}
