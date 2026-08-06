import { useEffect, useState } from "react";
import { AudioLines, Headphones, Mic, MicOff, ShieldCheck } from "lucide-react";
import type { SessionInfo } from "../types";

interface PreflightProps {
  roomName: string;
  session: SessionInfo;
  stream: MediaStream | null;
  microphoneEnabled: boolean;
  inputs: MediaDeviceInfo[];
  selectedInput: string;
  error: string;
  busy: boolean;
  onSelectInput: (deviceId: string) => void;
  onToggleMicrophone: () => void;
  onConnect: () => void;
}

export function Preflight(props: PreflightProps) {
  const [level, setLevel] = useState(0);

  useEffect(() => {
    if (!props.stream || !props.microphoneEnabled) {
      setLevel(0);
      return;
    }
    const context = new AudioContext();
    const analyser = context.createAnalyser();
    analyser.fftSize = 256;
    const source = context.createMediaStreamSource(props.stream);
    source.connect(analyser);
    const samples = new Uint8Array(analyser.frequencyBinCount);
    const timer = window.setInterval(() => {
      analyser.getByteFrequencyData(samples);
      const peak = samples.reduce((maximum, value) => Math.max(maximum, value), 0);
      setLevel(Math.min(100, Math.round((peak / 180) * 100)));
    }, 80);
    return () => {
      window.clearInterval(timer);
      source.disconnect();
      void context.close();
    };
  }, [props.microphoneEnabled, props.stream]);

  return (
    <main className="preflight-page">
      <div className="preflight-glow" />
      <section className="preflight-card">
        <div className="eyebrow"><Headphones size={15} /> Перед подключением</div>
        <h1>Настройте звук</h1>
        <p className="muted-copy">Вы входите в «{props.roomName}» как <strong>{props.session.displayName}</strong></p>

        <div className="device-preview">
          <div className={`device-preview__orb ${props.microphoneEnabled ? "is-active" : ""}`}>
            <AudioLines size={38} />
          </div>
          <div className="level-meter" aria-label={`Уровень микрофона ${level}%`}>
            {Array.from({ length: 18 }, (_, index) => (
              <span key={index} className={index < Math.ceil(level / 5.6) ? "is-on" : ""} />
            ))}
          </div>
          <span className="level-caption">
            {props.microphoneEnabled ? "Скажите что-нибудь — индикатор должен двигаться" : "Микрофон выключен"}
          </span>
        </div>

        <label className="field-label" htmlFor="microphone-select">Микрофон</label>
        <select
          id="microphone-select"
          className="select"
          value={props.selectedInput}
          onChange={(event) => props.onSelectInput(event.target.value)}
          disabled={!props.microphoneEnabled || props.inputs.length === 0}
        >
          {props.inputs.length === 0 && <option value="">Включите микрофон для выбора устройства</option>}
          {props.inputs.map((device, index) => (
            <option key={device.deviceId} value={device.deviceId}>{device.label || `Микрофон ${index + 1}`}</option>
          ))}
        </select>

        {props.error && <div className="inline-error" role="alert">{props.error}</div>}

        <div className="preflight-actions">
          <button
            type="button"
            className={`round-action ${props.microphoneEnabled ? "round-action--active" : ""}`}
            onClick={props.onToggleMicrophone}
            disabled={props.busy}
            aria-label={props.microphoneEnabled ? "Выключить микрофон" : "Включить микрофон"}
          >
            {props.microphoneEnabled ? <Mic size={22} /> : <MicOff size={22} />}
          </button>
          <button type="button" className="button button--primary button--wide" onClick={props.onConnect} disabled={props.busy}>
            Подключиться
          </button>
        </div>
        <div className="privacy-note"><ShieldCheck size={15} /> Микрофон включается только после вашего действия</div>
      </section>
    </main>
  );
}
