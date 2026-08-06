import {
  Copy,
  Headphones,
  HeadphonesIcon,
  LogOut,
  Mic,
  MicOff,
  MonitorUp,
  ScreenShareOff,
  Settings2,
  VolumeX
} from "lucide-react";

interface ControlBarProps {
  microphoneEnabled: boolean;
  appMuted: boolean;
  isSharing: boolean;
  canShare: boolean;
  shareBusy: boolean;
  onToggleMicrophone: () => void;
  onToggleAppMuted: () => void;
  onToggleScreen: () => void;
  onSettings: () => void;
  onCopy: () => void;
  onLeave: () => void;
}

function ControlButton({ label, active, danger, disabled, onClick, children }: {
  label: string;
  active?: boolean;
  danger?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      className={`control-button ${active ? "is-active" : ""} ${danger ? "is-danger" : ""}`}
      onClick={onClick}
      disabled={disabled}
      title={label}
    >
      <span>{children}</span><small>{label}</small>
    </button>
  );
}

export function ControlBar(props: ControlBarProps) {
  return (
    <div className="control-bar">
      <ControlButton label={props.microphoneEnabled ? "Микрофон" : "Микрофон выкл."} active={props.microphoneEnabled} onClick={props.onToggleMicrophone}>
        {props.microphoneEnabled ? <Mic size={20} /> : <MicOff size={20} />}
      </ControlButton>
      <ControlButton label={props.appMuted ? "Включить звук" : "Звук приложения"} active={!props.appMuted} onClick={props.onToggleAppMuted}>
        {props.appMuted ? <VolumeX size={20} /> : <Headphones size={20} />}
      </ControlButton>
      <div className="control-bar__separator" />
      <ControlButton
        label={props.isSharing ? "Остановить экран" : "Показать экран"}
        active={props.isSharing}
        disabled={!props.canShare || props.shareBusy}
        onClick={props.onToggleScreen}
      >
        {props.isSharing ? <ScreenShareOff size={20} /> : <MonitorUp size={20} />}
      </ControlButton>
      <ControlButton label="Устройства" onClick={props.onSettings}><Settings2 size={20} /></ControlButton>
      <ControlButton label="Скопировать ссылку" onClick={props.onCopy}><Copy size={20} /></ControlButton>
      <div className="control-bar__separator" />
      <ControlButton label="Выйти" danger onClick={props.onLeave}><LogOut size={20} /></ControlButton>
    </div>
  );
}
