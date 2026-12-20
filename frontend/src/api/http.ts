import { ApiError, type ChatApi, type Conversation } from "./types";

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init);
  if (!response.ok) {
    let detail = response.statusText;
    try { detail = (await response.json()).detail ?? detail; } catch { /* non-JSON error */ }
    throw new ApiError(response.status, "request_failed", detail);
  }
  return response.json() as Promise<T>;
}

export const httpApi: ChatApi = {
  async listConversations() {
    const data = await request<{ conversations: Array<Conversation & { thread_id: string }> }>("/conversations");
    return { items: data.conversations.map(({ thread_id, ...c }) => ({ ...c, id: thread_id })) };
  },
  async createConversation(id, title = "New Chat") {
    const now = new Date().toISOString();
    return { id, title, created_at: now, updated_at: now };
  },
  async renameConversation(id, title) {
    await request(`/conversations/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title }) });
    return { id, title, created_at: new Date().toISOString(), updated_at: new Date().toISOString() };
  },
  async deleteConversation(id, opts) {
    const response = await fetch(`/conversations/${id}`, { method: "DELETE", keepalive: opts?.keepalive });
    if (!response.ok) throw new ApiError(response.status, "delete_failed", "Impossibile eliminare la chat.");
  },
  async listMessages(id) {
    const data = await request<{ messages: Array<{ role: "user" | "assistant"; content: string }> }>(`/history/${id}`);
    return { items: data.messages.map((m, i) => ({ ...m, id: `${id}-${i}`, attachments: [], created_at: new Date().toISOString() })) };
  },
  async upload(threadId, file, signal) {
    const body = new FormData(); body.append("file", file); body.append("thread_id", threadId);
    await request<{ success: boolean; chunks: number }>("/upload", { method: "POST", body, signal });
    return { id: crypto.randomUUID(), name: file.name, mime: file.type, size: file.size };
  },
  async sendMessage(id, body, signal) {
    const response = await fetch("/chat/stream", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ message: body.content, thread_id: id }), signal });
    if (!response.ok || !response.body) throw new ApiError(response.status, "chat_failed", "Invio del messaggio non riuscito.");
    return response.body;
  },
  async regenerate() { throw new ApiError(501, "unsupported", "Rigenerazione non ancora supportata dal backend."); },
  async edit() { throw new ApiError(501, "unsupported", "Modifica non ancora supportata dal backend."); },
};
