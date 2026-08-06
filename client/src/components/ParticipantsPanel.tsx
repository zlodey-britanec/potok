import { Crown, Link2, Lock, Mic, MicOff, MoreHorizontal, Radio, Unlock, UserMinus } from "lucide-react";
import type { Participant, RoomInfo } from "../types";
import { Brand } from "./Brand";
import { initials } from "../utils/media";

interface ParticipantsPanelProps {
  room: RoomInfo;
  participants: Participant[];
  sessionId: string;
  isOwner: boolean;
  activeScreenSessionId: string | null;
  onCopy: () => void;
  onKick: (sessionId: string) => void;
  onStopScreen: (sessionId: string) => void;
  onToggleLock: () => void;
}

export function ParticipantsPanel(props: ParticipantsPanelProps) {
  return (
    <aside className="participants-panel">
      <div className="participants-panel__top">
        <Brand />
        <button type="button" className="icon-button icon-button--subtle" aria-label="Дополнительно"><MoreHorizontal size={18} /></button>
      </div>
      <div className="room-identity">
        <span className="room-identity__label">Голосовая комната</span>
        <h1>{props.room.name}</h1>
        <button type="button" className="invite-chip" onClick={props.onCopy}>
          <Link2 size={14} /> <span>{props.room.inviteCode}</span>
        </button>
      </div>
      <div className="participant-heading">
        <span>В комнате</span><span>{props.participants.length}/{props.room.maxParticipants}</span>
      </div>
      <div className="participant-list">
        {props.participants.map((participant) => (
          <div className={`participant-row ${participant.speaking ? "is-speaking" : ""}`} key={participant.id}>
            <div className="avatar avatar--small">
              {initials(participant.displayName)}
              <span className="avatar__presence" />
            </div>
            <div className="participant-row__name">
              <span>{participant.displayName}{participant.id === props.sessionId ? " (вы)" : ""}</span>
              {props.activeScreenSessionId === participant.id && <small><Radio size={11} /> Показывает экран</small>}
            </div>
            {participant.role === "owner" && <Crown size={15} className="owner-icon" aria-label="Владелец" />}
            {participant.microphoneEnabled ? <Mic size={16} className="mic-on" /> : <MicOff size={16} className="mic-off" />}
            {props.isOwner && participant.id !== props.sessionId && (
              <div className="participant-actions">
                {props.activeScreenSessionId === participant.id && (
                  <button type="button" onClick={() => props.onStopScreen(participant.id)} aria-label="Остановить демонстрацию">
                    <Radio size={14} />
                  </button>
                )}
                <button type="button" onClick={() => props.onKick(participant.id)} aria-label="Удалить участника">
                  <UserMinus size={14} />
                </button>
              </div>
            )}
          </div>
        ))}
      </div>
      {props.isOwner && (
        <button type="button" className={`lock-control ${props.room.isLocked ? "is-locked" : ""}`} onClick={props.onToggleLock}>
          {props.room.isLocked ? <Lock size={16} /> : <Unlock size={16} />}
          <span>{props.room.isLocked ? "Вход заблокирован" : "Вход открыт"}</span>
        </button>
      )}
    </aside>
  );
}
