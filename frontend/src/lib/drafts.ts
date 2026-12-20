// Unsent composer text per conversation ("new" for a chat not created yet).
// Kept in localStorage so a reload doesn't lose what the user was typing.
const KEY = "drafts-v1";

function read(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "{}");
  } catch {
    return {};
  }
}

const drafts = read();

export function getDraft(key: string): string {
  return drafts[key] ?? "";
}

export function setDraft(key: string, text: string) {
  if (text) drafts[key] = text;
  else delete drafts[key];
  try {
    localStorage.setItem(KEY, JSON.stringify(drafts));
  } catch {
    /* storage unavailable: keep in memory only */
  }
}
