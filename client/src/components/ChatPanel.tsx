import { FormEvent, useEffect, useRef, useState } from "react";
import { MessageCircle, Send, Trash2 } from "lucide-react";
import type { ChatMessage } from "../types";
import { initials } from "../utils/media";

interface ChatPanelProps {
  messages: ChatMessage[];
  sessionId: string;
  isOwner: boolean;
  onSend: (content: string) => Promise<{ ok: boolean; message?: string }>;
  onDelete: (messageId: number) => void;
}

function formatTime(value: string): string {
  return new Intl.DateTimeFormat("ru", { hour: "2-digit", minute: "2-digit" }).format(new Date(value));
}

export function ChatPanel(props: ChatPanelProps) {
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [props.messages]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const content = draft.trim();
    if (!content) return;
    if (content.length > 1000) {
      setError("Не более 1000 символов");
      return;
    }
    const result = await props.onSend(content);
    if (result.ok) {
      setDraft("");
      setError("");
    } else setError(result.message ?? "Не удалось отправить сообщение");
  };

  return (
    <aside className="chat-panel">
      <div className="chat-panel__header"><MessageCircle size={18} /><span>Чат комнаты</span></div>
      <div className="chat-messages" aria-live="polite">
        {props.messages.length === 0 && (
          <div className="chat-empty"><MessageCircle size={25} /><span>Сообщений пока нет.<br />Начните разговор.</span></div>
        )}
        {props.messages.map((message, index) => {
          const previous = props.messages[index - 1];
          const grouped = previous?.sessionId === message.sessionId;
          return (
            <div className={`chat-message ${grouped ? "chat-message--grouped" : ""}`} key={message.id}>
              {!grouped && <div className="avatar avatar--chat">{initials(message.displayName)}</div>}
              <div className="chat-message__body">
                {!grouped && <div className="chat-message__meta"><strong>{message.displayName}</strong><time>{formatTime(message.createdAt)}</time></div>}
                <p>{message.content}</p>
              </div>
              {props.isOwner && message.sessionId !== props.sessionId && (
                <button type="button" className="chat-message__delete" onClick={() => props.onDelete(message.id)} aria-label="Удалить сообщение">
                  <Trash2 size={13} />
                </button>
              )}
            </div>
          );
        })}
        <div ref={endRef} />
      </div>
      <form className="chat-form" onSubmit={submit}>
        {error && <span className="chat-form__error">{error}</span>}
        <div className="chat-form__input">
          <textarea
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                event.currentTarget.form?.requestSubmit();
              }
            }}
            placeholder="Написать сообщение…"
            maxLength={1000}
            rows={1}
            aria-label="Сообщение"
          />
          <button type="submit" aria-label="Отправить" disabled={!draft.trim()}><Send size={17} /></button>
        </div>
      </form>
    </aside>
  );
}
