import { Headphones, Mic, X } from "lucide-react";

interface DeviceSettingsProps {
  inputs: MediaDeviceInfo[];
  outputs: MediaDeviceInfo[];
  selectedInput: string;
  selectedOutput: string;
  onInputChange: (deviceId: string) => void;
  onOutputChange: (deviceId: string) => void;
  onClose: () => void;
}

export function DeviceSettings(props: DeviceSettingsProps) {
  const outputSupported = typeof HTMLMediaElement !== "undefined" && "setSinkId" in HTMLMediaElement.prototype;
  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={props.onClose}>
      <section className="settings-modal" role="dialog" aria-modal="true" aria-labelledby="settings-title" onMouseDown={(event) => event.stopPropagation()}>
        <div className="settings-modal__header">
          <div><span className="eyebrow">Устройства</span><h2 id="settings-title">Настройки звука</h2></div>
          <button type="button" className="icon-button" onClick={props.onClose} aria-label="Закрыть"><X size={19} /></button>
        </div>
        <label className="settings-field">
          <span><Mic size={16} /> Микрофон</span>
          <select className="select" value={props.selectedInput} onChange={(event) => props.onInputChange(event.target.value)}>
            {props.inputs.map((device, index) => <option key={device.deviceId} value={device.deviceId}>{device.label || `Микрофон ${index + 1}`}</option>)}
          </select>
        </label>
        <label className="settings-field">
          <span><Headphones size={16} /> Устройство вывода</span>
          <select
            className="select"
            value={props.selectedOutput}
            onChange={(event) => props.onOutputChange(event.target.value)}
            disabled={!outputSupported || props.outputs.length === 0}
          >
            {!outputSupported && <option value="">Выбор не поддерживается браузером</option>}
            {outputSupported && props.outputs.length === 0 && <option value="">Системное устройство</option>}
            {props.outputs.map((device, index) => <option key={device.deviceId} value={device.deviceId}>{device.label || `Динамики ${index + 1}`}</option>)}
          </select>
        </label>
        <p className="settings-note">Выбор динамиков доступен в актуальных версиях Chrome и Edge.</p>
      </section>
    </div>
  );
}
