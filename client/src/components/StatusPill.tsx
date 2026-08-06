import { CircleAlert, Cloud, CloudOff, LoaderCircle } from "lucide-react";
import type { ConnectionStatus } from "../types";

const statusContent: Record<ConnectionStatus, { label: string; icon: typeof Cloud }> = {
  connected: { label: "Подключено", icon: Cloud },
  lost: { label: "Соединение потеряно", icon: CloudOff },
  reconnecting: { label: "Переподключение", icon: LoaderCircle },
  failed: { label: "Не удалось подключиться", icon: CircleAlert }
};

export function StatusPill({ status }: { status: ConnectionStatus }) {
  const content = statusContent[status];
  const Icon = content.icon;
  return (
    <div className={`status-pill status-pill--${status}`}>
      <Icon size={14} className={status === "reconnecting" ? "spin" : ""} />
      <span>{content.label}</span>
    </div>
  );
}
