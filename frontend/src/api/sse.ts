import type { StreamEvent } from "./types";

export async function* readEvents(stream: ReadableStream<Uint8Array>): AsyncGenerator<StreamEvent> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let responseText = "";
  let assistantId = crypto.randomUUID();
  try {
    while (true) {
      const { value, done } = await reader.read();
      buffer += decoder.decode(value, { stream: !done });
      let boundary: number;
      while ((boundary = buffer.indexOf("\n\n")) >= 0) {
        const block = buffer.slice(0, boundary).replace(/\r/g, "");
        buffer = buffer.slice(boundary + 2);
        const line = block.split("\n").find((entry) => entry.startsWith("data: "));
        if (!line) continue;
        const payload = JSON.parse(line.slice(6));
        if (payload.thread_id) {
          yield { event: "message_start", data: { user_message: null, assistant_message_id: assistantId } };
        } else if (typeof payload.token === "string") {
          responseText += payload.token;
          yield { event: "token", data: { delta: payload.token } };
        } else if (typeof payload.title === "string") {
          yield { event: "title", data: { title: payload.title } };
        } else if (payload.error) {
          yield { event: "error", data: { code: "generation_failed", message: payload.error } };
        } else if (payload.done && payload.ok) {
          yield { event: "message_end", data: { message: { id: assistantId, role: "assistant", content: responseText, attachments: [], created_at: new Date().toISOString() } } };
        }
      }
      if (done) break;
    }
  } finally { reader.releaseLock(); }
}
