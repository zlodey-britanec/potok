import { useEffect, useRef, useState } from "react";
import { Crown, Expand, Maximize2, Minimize2, Monitor, Radio } from "lucide-react";
import type { Participant, RoomInfo } from "../types";
import { initials } from "../utils/media";
import { StatusPill } from "./StatusPill";
import type { ConnectionStatus } from "../types";

interface RoomStageProps {
  room: RoomInfo;
  participants: Participant[];
  sessionId: string;
  connectionStatus: ConnectionStatus;
  activeScreenSessionId: string | null;
  screenStream: MediaStream | null;
  onCloseRoom: () => void;
  isOwner: boolean;
}

export function RoomStage(props: RoomStageProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const screenContainerRef = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState(false);
  const sharer = props.participants.find((participant) => participant.id === props.activeScreenSessionId);

  useEffect(() => {
    if (videoRef.current) videoRef.current.srcObject = props.screenStream;
  }, [props.screenStream]);

  const enterFullscreen = async () => {
    if (screenContainerRef.current?.requestFullscreen) await screenContainerRef.current.requestFullscreen();
  };

  return (
    <main className={`room-stage ${expanded ? "room-stage--expanded" : ""}`}>
      <header className="room-stage__header">
        <div>
          <span className="eyebrow">Прямой эфир · WebRTC</span>
          <h2>{props.room.name}</h2>
        </div>
        <div className="room-stage__header-actions">
          <StatusPill status={props.connectionStatus} />
          {props.isOwner && <button type="button" className="button button--danger-ghost" onClick={props.onCloseRoom}>Закрыть комнату</button>}
        </div>
      </header>

      {props.activeScreenSessionId ? (
        <div className="screen-wrap" ref={screenContainerRef}>
          <div className="screen-toolbar">
            <span><Radio size={14} /> Экран: {sharer?.displayName ?? "Участник"}</span>
            <div>
              <button type="button" onClick={() => setExpanded((value) => !value)} aria-label="Изменить размер">
                {expanded ? <Minimize2 size={17} /> : <Expand size={17} />}
              </button>
              <button type="button" onClick={() => void enterFullscreen()} aria-label="Полноэкранный режим"><Maximize2 size={17} /></button>
            </div>
          </div>
          {props.screenStream ? (
            <video ref={videoRef} autoPlay playsInline className="screen-video" />
          ) : (
            <div className="screen-loading"><span className="spinner" /><p>Подключаем демонстрацию…</p></div>
          )}
        </div>
      ) : (
        <div className="idle-stage">
          <div className="idle-stage__message"><Monitor size={22} /><span>Демонстрация экрана не запущена</span></div>
          <div className="participant-cards">
            {props.participants.map((participant) => (
              <article className={`participant-card ${participant.speaking ? "is-speaking" : ""}`} key={participant.id}>
                <div className="avatar avatar--large">{initials(participant.displayName)}</div>
                <div>
                  <strong>{participant.displayName}{participant.id === props.sessionId ? " (вы)" : ""}</strong>
                  <span>{participant.speaking ? "Говорит" : participant.microphoneEnabled ? "В эфире" : "Микрофон выключен"}</span>
                </div>
                {participant.role === "owner" && <Crown size={16} className="owner-icon" />}
              </article>
            ))}
          </div>
        </div>
      )}
    </main>
  );
}
