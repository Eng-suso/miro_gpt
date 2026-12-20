/**
 * Balances markers a streaming reply has opened but not closed yet, so the user sees
 * "**4,51" as bold text instead of raw asterisks. Display only: the stored text is untouched.
 */
export function closeOpenMarkdown(md: string): string {
  const fences = md.match(/^```/gm)?.length ?? 0;
  if (fences % 2) return md + "\n```";

  const prose = md.replace(/```[\s\S]*?```/g, "").replace(/`[^`\n]*`/g, "");
  let out = md;
  if ((prose.match(/`/g)?.length ?? 0) % 2) out += "`";
  if ((prose.match(/\*\*/g)?.length ?? 0) % 2) {
    // A bare "**" at the very end has nothing to make bold yet: drop it.
    out = out.endsWith("**") ? out.slice(0, -2) : out + "**";
  }
  return out;
}

const FENCE = /```[^\n]*\n([\s\S]*?)```/g;

function proseToPlain(text: string): string {
  return text
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/__(.+?)__/g, "$1")
    .replace(/(^|[^\w*])\*(?!\s)([^*\n]+?)\*(?!\w)/g, "$1$2")
    .replace(/`([^`\n]+)`/g, "$1")
    .replace(/!?\[([^\]]*)\]\(([^)\s]+)\)/g, "$1 ($2)")
    .replace(/^>\s?/gm, "")
    .replace(/^\s*\|?[\s:|-]*-{3,}[\s:|-]*(\n|$)/gm, "")
    .replace(/^\|(.*)\|[ \t]*$/gm, (_, row: string) => row.split("|").map((c) => c.trim()).join("\t"))
    .replace(/^(\s*)[-*+]\s+/gm, "$1• ");
}

/** Markdown to text that pastes cleanly into mail or docs. Code blocks keep their content verbatim. */
export function toPlainText(md: string): string {
  let out = "";
  let last = 0;
  for (const m of md.matchAll(FENCE)) {
    out += proseToPlain(md.slice(last, m.index)) + m[1];
    last = m.index! + m[0].length;
  }
  out += proseToPlain(md.slice(last));
  return out.replace(/\n{3,}/g, "\n\n").trim();
}
