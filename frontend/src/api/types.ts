// Mirrors docs/API.md (v1). Keep in sync with the backend.

export type Role = "user" | "assistant";

export interface Attachment {
  id: string;
  name: string;
  mime: string;
  size: number;
}

export interface Message {
  id: string;
  role: Role;
  content: string;
  attachments: Attachment[];
  created_at: string;
}

export interface Conversation {
  id: string;
  title: string;
  created_at: string;
  updated_at: string;
}

export interface Page<T> {
  items: T[];
  next_cursor?: string | null;
}

export interface SendMessageBody {
  content: string;
  attachment_ids?: string[];
}

export type StreamEvent =
  | { event: "message_start"; data: { user_message: Message | null; assistant_message_id: string } }
  | { event: "token"; data: { delta: string } }
  | { event: "title"; data: { title: string } }
  | { event: "message_end"; data: { message: Message } }
  | { event: "error"; data: { code: string; message: string } };

export interface ChatApi {
  listConversations(): Promise<Page<Conversation>>;
  createConversation(id: string, title?: string): Promise<Conversation>;
  renameConversation(id: string, title: string): Promise<Conversation>;
  /** `keepalive` lets the request outlive the page (used on tab close). */
  deleteConversation(id: string, opts?: { keepalive?: boolean }): Promise<void>;
  listMessages(id: string): Promise<Page<Message>>;
  upload(threadId: string, file: File, signal?: AbortSignal): Promise<Attachment>;
  /** Resolves with the raw `text/event-stream` body. */
  sendMessage(id: string, body: SendMessageBody, signal: AbortSignal): Promise<ReadableStream<Uint8Array>>;
  /** Replaces the reply to the last user message. Same stream, `user_message` is null. */
  regenerate(id: string, signal: AbortSignal): Promise<ReadableStream<Uint8Array>>;
  /** Replaces the last user message's text and streams a new reply. */
  edit(id: string, content: string, signal: AbortSignal): Promise<ReadableStream<Uint8Array>>;
}

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    /** Seconds from `Retry-After`, set on 429. */
    public retryAfter?: number,
  ) {
    super(message);
  }
}

export const UPLOAD_MAX_BYTES = 10 * 1024 * 1024;
export const UPLOAD_TYPES: Record<string, string> = {
  "application/pdf": "PDF",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "DOCX",
  "text/plain": "TXT",
};
export const MESSAGE_MAX_CHARS = 8000;
