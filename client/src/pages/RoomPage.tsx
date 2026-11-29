import { useCallback, useEffect, useRef, useState } from "react";
import { MessageCircle, RefreshCw, Users, X } from "lucide-react";
import { useNavigate, useParams } from "react-router-dom";
import { api } from "../api/client";
import { ChatPanel } from "../components/ChatPanel";
import { ControlBar } from "../components/ControlBar";
import { DeviceSettings } from "../components/DeviceSettings";
import { ParticipantsPanel } from "../components/ParticipantsPanel";
import { Preflight } from "../components/Preflight";
import { RoomStage } from "../components/RoomStage";
import { useVoiceRoom } from "../hooks/useVoiceRoom";
import type { BootstrapResponse, IceServerConfig } from "../types";
import { listAudioDevices, microphoneConstraints, microphoneErrorMessage } from "../utils/media";

interface DeviceState {
  inputs: MediaDeviceInfo[];
  outputs: MediaDeviceInfo[];
}

export function RoomPage() {
  const { inviteCode = "" } = useParams();
  const navigate = useNavigate();
  const [bootstrap, setBootstrap] = useState<BootstrapResponse | null>(null);
  const [iceServers, setIceServers] = useState<IceServerConfig[]>([]);
  const [loading, setLoading] = useState(true);
  const [pageError, setPageError] = useState("");
  const [stream, setStream] = useState<MediaStream | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [microphoneEnabled, setMicrophoneEnabled] = useState(false);
  const [selectedInput, setSelectedInput] = useState("");
  const [devices, setDevices] = useState<DeviceState>({ inputs: [], outputs: [] });
  const [mediaBusy, setMediaBusy] = useState(false);
  const [mediaError, setMediaError] = useState("");
  const [connected, setConnected] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setPageError("");
    setBootstrap(null);
    setIceServers([]);
    void Promise.all([api.bootstrap(inviteCode), api.getIceServers()])
      .then(([bootstrapResult, servers]) => {
        if (!active) return;
        setBootstrap(bootstrapResult);
        setIceServers(servers);
      })
      .catch((caught: unknown) => {
        if (!active) return;
        setPageError(caught instanceof Error ? caught.message : "Не удалось открыть комнату");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
      for (const track of streamRef.current?.getTracks() ?? []) track.stop();
    };
  }, [inviteCode, loadAttempt]);

  const updateStream = (nextStream: MediaStream | null) => {
    streamRef.current = nextStream;
    setStream(nextStream);
  };

  const acquireMicrophone = async (deviceId?: string): Promise<MediaStream | null> => {
    setMediaBusy(true);
    setMediaError("");
    try {
      const nextStream = await navigator.mediaDevices.getUserMedia(microphoneConstraints(deviceId));
      for (const track of streamRef.current?.getTracks() ?? []) track.stop();
      nextStream.getAudioTracks().forEach((track) => { track.enabled = true; });
      updateStream(nextStream);
      setMicrophoneEnabled(true);
      const nextDevices = await listAudioDevices();
      setDevices(nextDevices);
      const actualId = nextStream.getAudioTracks()[0]?.getSettings().deviceId ?? deviceId ?? "";
      setSelectedInput(actualId);
      return nextStream;
    } catch (caught) {
      setMediaError(microphoneErrorMessage(caught));
      setMicrophoneEnabled(false);
      return null;
    } finally {
      setMediaBusy(false);
    }
  };

  const togglePreflightMicrophone = () => {
    if (microphoneEnabled) {
      for (const track of stream?.getAudioTracks() ?? []) track.enabled = false;
      setMicrophoneEnabled(false);
    } else if (stream?.getAudioTracks().some((track) => track.readyState === "live")) {
      for (const track of stream.getAudioTracks()) track.enabled = true;
      setMicrophoneEnabled(true);
    } else {
      void acquireMicrophone(selectedInput || undefined);
    }
  };

  if (loading) return <main className="loading-page"><span className="spinner" /><p>Открываем комнату…</p></main>;
  if (!bootstrap || pageError) {
    return (
      <main className="loading-page">
        <div className="inline-error">{pageError || "Комната не найдена"}</div>
        <button type="button" className="button button--primary" onClick={() => setLoadAttempt((attempt) => attempt + 1)}>
          <RefreshCw size={16} /> Повторить
        </button>
        <button type="button" className="button button--secondary" onClick={() => navigate(`/join/${inviteCode}`)}>Вернуться ко входу</button>
      </main>
    );
  }
  if (!connected) {
    return (
      <Preflight
        roomName={bootstrap.room.name}
        session={bootstrap.session}
        stream={stream}
        microphoneEnabled={microphoneEnabled}
        inputs={devices.inputs}
        selectedInput={selectedInput}
        error={mediaError}
        busy={mediaBusy}
        onSelectInput={(deviceId) => void acquireMicrophone(deviceId)}
        onToggleMicrophone={togglePreflightMicrophone}
        onConnect={() => setConnected(true)}
      />
    );
  }
  return (
    <LiveRoom
      inviteCode={inviteCode}
      bootstrap={bootstrap}
      iceServers={iceServers}
      initialStream={stream}
      initialMicrophoneEnabled={microphoneEnabled}
      initialDevices={devices}
      initialInput={selectedInput}
    />
  );
}

interface LiveRoomProps {
  inviteCode: string;
  bootstrap: BootstrapResponse;
  iceServers: IceServerConfig[];
  initialStream: MediaStream | null;
  initialMicrophoneEnabled: boolean;
  initialDevices: DeviceState;
  initialInput: string;
}

function LiveRoom(props: LiveRoomProps) {
  const navigate = useNavigate();
  const [localStream, setLocalStream] = useState(props.initialStream);
  const localStreamRef = useRef(props.initialStream);
  const [devices, setDevices] = useState(props.initialDevices);
  const [selectedInput, setSelectedInput] = useState(props.initialInput);
  const [selectedOutput, setSelectedOutput] = useState("");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [shareBusy, setShareBusy] = useState(false);
  const [toast, setToast] = useState("");
  const [mobilePanel, setMobilePanel] = useState<"participants" | "chat" | null>(null);

  const handleClosed = useCallback(() => navigate("/?notice=closed", { replace: true }), [navigate]);
  const handleKicked = useCallback(() => navigate("/?notice=kicked", { replace: true }), [navigate]);
  const voice = useVoiceRoom({
    inviteCode: props.inviteCode,
    localStream,
    initialMicrophoneEnabled: props.initialMicrophoneEnabled,
    iceServers: props.iceServers,
    outputDeviceId: selectedOutput,
    onClosed: handleClosed,
    onKicked: handleKicked
  });

  useEffect(() => {
    const refresh = () => void listAudioDevices().then(setDevices).catch(() => undefined);
    refresh();
    navigator.mediaDevices?.addEventListener("devicechange", refresh);
    return () => navigator.mediaDevices?.removeEventListener("devicechange", refresh);
  }, []);

  useEffect(() => () => {
    for (const track of localStreamRef.current?.getTracks() ?? []) track.stop();
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(""), 2400);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const room = voice.room ?? props.bootstrap.room;
  const isOwner = props.bootstrap.session.role === "owner";
  const inviteUrl = `${window.location.origin}/join/${props.inviteCode}`;

  const copyInvite = async () => {
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setToast("Ссылка скопирована");
    } catch {
      voice.setError("Не удалось скопировать ссылку");
    }
  };

  const changeMicrophone = async (deviceId: string): Promise<boolean> => {
    try {
      const nextStream = await navigator.mediaDevices.getUserMedia(microphoneConstraints(deviceId || undefined));
      nextStream.getAudioTracks().forEach((track) => { track.enabled = true; });
      for (const track of localStreamRef.current?.getTracks() ?? []) track.stop();
      localStreamRef.current = nextStream;
      setLocalStream(nextStream);
      setSelectedInput(nextStream.getAudioTracks()[0]?.getSettings().deviceId ?? deviceId);
      voice.setMicrophoneEnabled(true);
      setDevices(await listAudioDevices());
      return true;
    } catch (caught) {
      voice.setError(microphoneErrorMessage(caught));
      return false;
    }
  };

  const toggleMicrophone = () => {
    if (voice.microphoneEnabled) {
      voice.setMicrophoneEnabled(false);
      return;
    }
    const hasLiveTrack = localStream?.getAudioTracks().some((track) => track.readyState === "live");
    if (hasLiveTrack) voice.setMicrophoneEnabled(true);
    else void changeMicrophone(selectedInput);
  };

  const toggleScreen = async () => {
    if (voice.isLocalScreen) {
      voice.stopScreenShare();
      return;
    }
    setShareBusy(true);
    const result = await voice.startScreenShare();
    if (!result.ok) voice.setError(result.message ?? "Не удалось запустить демонстрацию");
    setShareBusy(false);
  };

  const perform = async (action: () => Promise<{ ok: boolean; message?: string }>) => {
    const result = await action();
    if (!result.ok) voice.setError(result.message ?? "Не удалось выполнить действие");
  };

  const closeRoom = () => {
    if (window.confirm("Закрыть комнату для всех? Ссылка перестанет работать.")) void perform(voice.closeRoom);
  };

  const leave = () => {
    voice.leaveRoom();
    navigate("/?notice=left");
  };

  const canShare = Boolean(navigator.mediaDevices?.getDisplayMedia)
    && (!voice.activeScreenSessionId || voice.isLocalScreen);

  return (
    <div className="room-page">
      <div className={`mobile-drawer mobile-drawer--left ${mobilePanel === "participants" ? "is-open" : ""}`}>
        <button className="mobile-drawer__close" onClick={() => setMobilePanel(null)} aria-label="Закрыть"><X size={18} /></button>
        <ParticipantsPanel
          room={room}
          participants={voice.participants}
          sessionId={voice.sessionId}
          isOwner={isOwner}
          activeScreenSessionId={voice.activeScreenSessionId}
          onCopy={() => void copyInvite()}
          onKick={(targetId) => {
            if (window.confirm("Удалить участника из комнаты?")) void perform(() => voice.kickParticipant(targetId));
          }}
          onStopScreen={(targetId) => void perform(() => voice.stopParticipantScreen(targetId))}
          onToggleLock={() => void perform(() => voice.setRoomLocked(!room.isLocked))}
        />
      </div>

      <div className="room-center">
        <div className="mobile-room-nav">
          <button type="button" onClick={() => setMobilePanel("participants")}><Users size={18} /> {voice.participants.length}</button>
          <span>{room.name}</span>
          <button type="button" onClick={() => setMobilePanel("chat")}><MessageCircle size={18} /></button>
        </div>
        <RoomStage
          room={room}
          participants={voice.participants}
          sessionId={voice.sessionId}
          connectionStatus={voice.connectionStatus}
          activeScreenSessionId={voice.activeScreenSessionId}
          screenStream={voice.screenStream}
          onCloseRoom={closeRoom}
          isOwner={isOwner}
        />
        <ControlBar
          microphoneEnabled={voice.microphoneEnabled}
          appMuted={voice.appMuted}
          isSharing={voice.isLocalScreen}
          canShare={canShare}
          shareBusy={shareBusy}
          onToggleMicrophone={toggleMicrophone}
          onToggleAppMuted={() => voice.setAppMuted(!voice.appMuted)}
          onToggleScreen={() => void toggleScreen()}
          onSettings={() => setSettingsOpen(true)}
          onCopy={() => void copyInvite()}
          onLeave={leave}
        />
      </div>

      <div className={`mobile-drawer mobile-drawer--right ${mobilePanel === "chat" ? "is-open" : ""}`}>
        <button className="mobile-drawer__close" onClick={() => setMobilePanel(null)} aria-label="Закрыть"><X size={18} /></button>
        <ChatPanel
          messages={voice.messages}
          sessionId={voice.sessionId}
          isOwner={isOwner}
          onSend={voice.sendMessage}
          onDelete={(messageId) => void perform(() => voice.deleteMessage(messageId))}
        />
      </div>

      {(voice.error || toast) && (
        <button type="button" className={`toast ${voice.error ? "toast--error" : ""}`} onClick={() => { voice.setError(null); setToast(""); }}>
          {voice.error || toast}
        </button>
      )}
      {settingsOpen && (
        <DeviceSettings
          inputs={devices.inputs}
          outputs={devices.outputs}
          selectedInput={selectedInput}
          selectedOutput={selectedOutput}
          onInputChange={(deviceId) => void changeMicrophone(deviceId)}
          onOutputChange={setSelectedOutput}
          onClose={() => setSettingsOpen(false)}
        />
      )}
    </div>
  );
}
