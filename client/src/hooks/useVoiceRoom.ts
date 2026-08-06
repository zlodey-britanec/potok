import { useCallback, useEffect, useRef, useState } from "react";
import type {
  ChatMessage,
  ConnectionStatus,
  IceServerConfig,
  Participant,
  RoomInfo
} from "../types";
import type { SocketErrorPayload } from "../types/socket";
import { createVoiceSocket, type VoiceSocket } from "../socket/createSocket";

interface PeerState {
  connection: RTCPeerConnection;
  makingOffer: boolean;
  ignoreOffer: boolean;
  isSettingRemoteAnswerPending: boolean;
  polite: boolean;
  microphoneSender: RTCRtpSender | null;
  screenSenders: RTCRtpSender[];
  audioStream: MediaStream;
  audioElement: HTMLAudioElement;
}

interface RemoteScreen {
  sessionId: string;
  stream: MediaStream;
}

interface UseVoiceRoomOptions {
  inviteCode: string;
  localStream: MediaStream | null;
  initialMicrophoneEnabled: boolean;
  iceServers: IceServerConfig[];
  outputDeviceId: string;
  onClosed: () => void;
  onKicked: (message: string) => void;
}

interface ActionResult {
  ok: boolean;
  message?: string;
}

export interface VoiceRoomState {
  room: RoomInfo | null;
  sessionId: string;
  participants: Participant[];
  messages: ChatMessage[];
  connectionStatus: ConnectionStatus;
  microphoneEnabled: boolean;
  appMuted: boolean;
  activeScreenSessionId: string | null;
  screenStream: MediaStream | null;
  isLocalScreen: boolean;
  error: string | null;
  setError: (message: string | null) => void;
  setMicrophoneEnabled: (enabled: boolean) => void;
  setAppMuted: (muted: boolean) => void;
  startScreenShare: () => Promise<ActionResult>;
  stopScreenShare: () => void;
  sendMessage: (content: string) => Promise<ActionResult>;
  deleteMessage: (messageId: number) => Promise<ActionResult>;
  kickParticipant: (sessionId: string) => Promise<ActionResult>;
  stopParticipantScreen: (sessionId: string) => Promise<ActionResult>;
  setRoomLocked: (locked: boolean) => Promise<ActionResult>;
  closeRoom: () => Promise<ActionResult>;
  leaveRoom: () => void;
}

export function useVoiceRoom(options: UseVoiceRoomOptions): VoiceRoomState {
  const [room, setRoom] = useState<RoomInfo | null>(null);
  const [sessionId, setSessionId] = useState("");
  const [participants, setParticipants] = useState<Participant[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>("reconnecting");
  const [microphoneEnabled, setMicrophoneEnabledState] = useState(options.initialMicrophoneEnabled);
  const [appMuted, setAppMutedState] = useState(false);
  const [activeScreenSessionId, setActiveScreenSessionId] = useState<string | null>(null);
  const [localScreenStream, setLocalScreenStream] = useState<MediaStream | null>(null);
  const [remoteScreen, setRemoteScreen] = useState<RemoteScreen | null>(null);
  const [error, setError] = useState<string | null>(null);

  const socketRef = useRef<VoiceSocket | null>(null);
  const peersRef = useRef(new Map<string, PeerState>());
  const sessionIdRef = useRef("");
  const roomRef = useRef<RoomInfo | null>(null);
  const localStreamRef = useRef<MediaStream | null>(options.localStream);
  const localScreenRef = useRef<MediaStream | null>(null);
  const microphoneEnabledRef = useRef(options.initialMicrophoneEnabled);
  const appMutedRef = useRef(false);
  const activeScreenSessionIdRef = useRef<string | null>(null);
  const outputDeviceIdRef = useRef(options.outputDeviceId);
  const callbacksRef = useRef({ onClosed: options.onClosed, onKicked: options.onKicked });

  callbacksRef.current = { onClosed: options.onClosed, onKicked: options.onKicked };

  const closePeer = useCallback((remoteSessionId: string) => {
    const peer = peersRef.current.get(remoteSessionId);
    if (!peer) return;
    peer.connection.ontrack = null;
    peer.connection.onicecandidate = null;
    peer.connection.onnegotiationneeded = null;
    peer.connection.close();
    peer.audioElement.pause();
    peer.audioElement.srcObject = null;
    peersRef.current.delete(remoteSessionId);
    setRemoteScreen((current) => current?.sessionId === remoteSessionId ? null : current);
  }, []);

  const stopLocalScreen = useCallback((notifyServer: boolean) => {
    const stream = localScreenRef.current;
    if (!stream) return;
    for (const track of stream.getTracks()) {
      track.onended = null;
      track.stop();
    }
    for (const peer of peersRef.current.values()) {
      for (const sender of peer.screenSenders) peer.connection.removeTrack(sender);
      peer.screenSenders = [];
    }
    localScreenRef.current = null;
    setLocalScreenStream(null);
    if (activeScreenSessionIdRef.current === sessionIdRef.current) {
      activeScreenSessionIdRef.current = null;
      setActiveScreenSessionId(null);
    }
    if (notifyServer) socketRef.current?.emit("screen:stopped");
  }, []);

  useEffect(() => {
    const socket = createVoiceSocket();
    socketRef.current = socket;

    const ensurePeer = (remoteSessionId: string): PeerState | null => {
      if (!sessionIdRef.current || remoteSessionId === sessionIdRef.current) return null;
      const existing = peersRef.current.get(remoteSessionId);
      if (existing) return existing;

      const connection = new RTCPeerConnection({ iceServers: options.iceServers });
      const audioStream = new MediaStream();
      const audioElement = document.createElement("audio");
      audioElement.autoplay = true;
      audioElement.muted = appMutedRef.current;
      audioElement.srcObject = audioStream;
      if (outputDeviceIdRef.current && typeof audioElement.setSinkId === "function") {
        void audioElement.setSinkId(outputDeviceIdRef.current).catch(() => undefined);
      }

      const peer: PeerState = {
        connection,
        makingOffer: false,
        ignoreOffer: false,
        isSettingRemoteAnswerPending: false,
        polite: sessionIdRef.current > remoteSessionId,
        microphoneSender: null,
        screenSenders: [],
        audioStream,
        audioElement
      };
      peersRef.current.set(remoteSessionId, peer);

      connection.onicecandidate = (event) => {
        if (event.candidate) {
          socket.emit("peer:ice-candidate", {
            targetSessionId: remoteSessionId,
            candidate: event.candidate.toJSON()
          });
        }
      };

      connection.ontrack = (event) => {
        const track = event.track;
        if (track.kind === "audio") {
          if (!audioStream.getTracks().some((item) => item.id === track.id)) audioStream.addTrack(track);
          void audioElement.play().catch(() => undefined);
        }
        if (track.kind === "video") {
          const sourceStream = event.streams[0] ?? new MediaStream([track]);
          setRemoteScreen({ sessionId: remoteSessionId, stream: sourceStream });
          track.onended = () => {
            setRemoteScreen((current) => current?.sessionId === remoteSessionId ? null : current);
          };
        }
      };

      connection.onconnectionstatechange = () => {
        if (connection.connectionState === "failed") {
          connection.restartIce();
          setError("Не удалось установить голосовое соединение. Выполняется повторная попытка");
        }
      };

      connection.onnegotiationneeded = async () => {
        try {
          peer.makingOffer = true;
          await connection.setLocalDescription();
          if (connection.localDescription) {
            socket.emit("peer:offer", {
              targetSessionId: remoteSessionId,
              description: connection.localDescription.toJSON()
            });
          }
        } catch {
          setError("Не удалось установить голосовое соединение");
        } finally {
          peer.makingOffer = false;
        }
      };

      const microphoneTrack = localStreamRef.current?.getAudioTracks()[0];
      if (microphoneTrack && localStreamRef.current) {
        microphoneTrack.enabled = microphoneEnabledRef.current;
        peer.microphoneSender = connection.addTrack(microphoneTrack, localStreamRef.current);
      }
      const screenStream = localScreenRef.current;
      if (screenStream) {
        peer.screenSenders = screenStream.getTracks().map((track) => connection.addTrack(track, screenStream));
      }
      return peer;
    };

    socket.on("connect", () => {
      setConnectionStatus("reconnecting");
      socket.emit("room:join", { inviteCode: options.inviteCode });
    });

    socket.io.on("reconnect_attempt", () => setConnectionStatus("reconnecting"));
    socket.io.on("reconnect_failed", () => setConnectionStatus("failed"));
    socket.io.on("error", () => setConnectionStatus("lost"));

    socket.on("disconnect", (reason) => {
      if (reason !== "io client disconnect") setConnectionStatus(socket.active ? "lost" : "failed");
    });

    socket.on("room:joined", (payload) => {
      for (const remoteId of [...peersRef.current.keys()]) closePeer(remoteId);
      sessionIdRef.current = payload.sessionId;
      setSessionId(payload.sessionId);
      roomRef.current = payload.room;
      setRoom(payload.room);
      setParticipants(payload.participants);
      setMessages(payload.messages);
      activeScreenSessionIdRef.current = payload.activeScreenSessionId;
      setActiveScreenSessionId(payload.activeScreenSessionId);
      setConnectionStatus("connected");
      setError(null);
      for (const participant of payload.participants) ensurePeer(participant.id);
      socket.emit("media:microphone-state", { enabled: microphoneEnabledRef.current });
    });

    socket.on("room:participant-joined", (participant) => {
      setParticipants((current) => current.some((item) => item.id === participant.id)
        ? current
        : [...current, participant]);
      closePeer(participant.id);
      ensurePeer(participant.id);
    });

    socket.on("room:participant-left", ({ sessionId: leftSessionId }) => {
      closePeer(leftSessionId);
      setParticipants((current) => current.filter((participant) => participant.id !== leftSessionId));
      if (activeScreenSessionIdRef.current === leftSessionId) {
        activeScreenSessionIdRef.current = null;
        setActiveScreenSessionId(null);
      }
    });

    socket.on("room:participants", (nextParticipants) => {
      setParticipants(nextParticipants);
      const activeIds = new Set(nextParticipants.map((participant) => participant.id));
      for (const remoteId of peersRef.current.keys()) if (!activeIds.has(remoteId)) closePeer(remoteId);
      for (const participant of nextParticipants) ensurePeer(participant.id);
    });

    socket.on("room:locked", () => {
      setRoom((current) => current ? { ...current, isLocked: true } : current);
      if (roomRef.current) roomRef.current = { ...roomRef.current, isLocked: true };
    });
    socket.on("room:unlocked", () => {
      setRoom((current) => current ? { ...current, isLocked: false } : current);
      if (roomRef.current) roomRef.current = { ...roomRef.current, isLocked: false };
    });
    socket.on("room:closed", () => {
      for (const remoteId of [...peersRef.current.keys()]) closePeer(remoteId);
      stopLocalScreen(false);
      callbacksRef.current.onClosed();
    });

    socket.on("peer:offer", async ({ senderSessionId, description }) => {
      const peer = ensurePeer(senderSessionId);
      if (!peer) return;
      const connection = peer.connection;
      const readyForOffer = !peer.makingOffer && (connection.signalingState === "stable" || peer.isSettingRemoteAnswerPending);
      const offerCollision = description.type === "offer" && !readyForOffer;
      peer.ignoreOffer = !peer.polite && offerCollision;
      if (peer.ignoreOffer) return;
      try {
        await connection.setRemoteDescription(description);
        await connection.setLocalDescription(await connection.createAnswer());
        if (connection.localDescription) {
          socket.emit("peer:answer", {
            targetSessionId: senderSessionId,
            description: connection.localDescription.toJSON()
          });
        }
      } catch {
        setError("Не удалось установить голосовое соединение");
      }
    });

    socket.on("peer:answer", async ({ senderSessionId, description }) => {
      const peer = peersRef.current.get(senderSessionId);
      if (!peer) return;
      try {
        peer.isSettingRemoteAnswerPending = true;
        await peer.connection.setRemoteDescription(description);
      } catch {
        setError("Не удалось установить голосовое соединение");
      } finally {
        peer.isSettingRemoteAnswerPending = false;
      }
    });

    socket.on("peer:ice-candidate", async ({ senderSessionId, candidate }) => {
      const peer = peersRef.current.get(senderSessionId) ?? ensurePeer(senderSessionId);
      if (!peer) return;
      try {
        await peer.connection.addIceCandidate(candidate);
      } catch {
        if (!peer.ignoreOffer) setError("Не удалось установить голосовое соединение");
      }
    });

    socket.on("media:microphone-state", ({ sessionId: participantId, enabled }) => {
      setParticipants((current) => current.map((participant) =>
        participant.id === participantId
          ? { ...participant, microphoneEnabled: enabled, speaking: enabled && participant.speaking }
          : participant
      ));
    });
    socket.on("media:speaking-state", ({ sessionId: participantId, speaking }) => {
      setParticipants((current) => current.map((participant) =>
        participant.id === participantId ? { ...participant, speaking } : participant
      ));
    });

    socket.on("screen:started", ({ sessionId: sharingSessionId }) => {
      activeScreenSessionIdRef.current = sharingSessionId;
      setActiveScreenSessionId(sharingSessionId);
    });
    socket.on("screen:stopped", ({ sessionId: sharingSessionId }) => {
      if (sharingSessionId === sessionIdRef.current) stopLocalScreen(false);
      if (activeScreenSessionIdRef.current === sharingSessionId) {
        activeScreenSessionIdRef.current = null;
        setActiveScreenSessionId(null);
      }
      setRemoteScreen((current) => current?.sessionId === sharingSessionId ? null : current);
    });
    socket.on("screen:share-denied", (payload) => setError(payload.message));

    socket.on("chat:message", (message) => setMessages((current) => [...current, message].slice(-50)));
    socket.on("chat:delete", ({ messageId }) => setMessages((current) => current.filter((message) => message.id !== messageId)));
    socket.on("moderation:kick", ({ message }) => {
      for (const remoteId of [...peersRef.current.keys()]) closePeer(remoteId);
      callbacksRef.current.onKicked(message);
    });
    socket.on("system:error", (payload: SocketErrorPayload) => {
      setError(payload.message);
      if (["ROOM_CLOSED", "SESSION_BLOCKED", "UNAUTHORIZED"].includes(payload.code)) setConnectionStatus("failed");
    });

    socket.connect();
    return () => {
      socket.removeAllListeners();
      socket.io.removeAllListeners();
      socket.disconnect();
      for (const remoteId of [...peersRef.current.keys()]) closePeer(remoteId);
      socketRef.current = null;
    };
  }, [closePeer, options.iceServers, options.inviteCode, stopLocalScreen]);

  useEffect(() => {
    localStreamRef.current = options.localStream;
    const nextTrack = options.localStream?.getAudioTracks()[0] ?? null;
    if (nextTrack) {
      nextTrack.enabled = microphoneEnabledRef.current;
      nextTrack.onended = () => {
        microphoneEnabledRef.current = false;
        setMicrophoneEnabledState(false);
        socketRef.current?.emit("media:microphone-state", { enabled: false });
        setError("Микрофон отключён от устройства");
      };
    }
    for (const peer of peersRef.current.values()) {
      if (peer.microphoneSender) {
        void peer.microphoneSender.replaceTrack(nextTrack).catch(() => setError("Не удалось сменить микрофон"));
      } else if (nextTrack && options.localStream) {
        peer.microphoneSender = peer.connection.addTrack(nextTrack, options.localStream);
      }
    }
  }, [options.localStream]);

  useEffect(() => {
    outputDeviceIdRef.current = options.outputDeviceId;
    for (const peer of peersRef.current.values()) {
      const audio = peer.audioElement;
      if (options.outputDeviceId && typeof audio.setSinkId === "function") {
        void audio.setSinkId(options.outputDeviceId).catch(() => setError("Браузер не смог сменить устройство вывода"));
      }
    }
  }, [options.outputDeviceId]);

  useEffect(() => {
    const stream = options.localStream;
    if (!stream || !microphoneEnabled) {
      socketRef.current?.emit("media:speaking-state", { speaking: false });
      return;
    }
    const AudioContextConstructor = window.AudioContext;
    const context = new AudioContextConstructor();
    const analyser = context.createAnalyser();
    analyser.fftSize = 512;
    const source = context.createMediaStreamSource(stream);
    source.connect(analyser);
    const data = new Uint8Array(analyser.fftSize);
    let lastSpeaking = false;
    const timer = window.setInterval(() => {
      analyser.getByteTimeDomainData(data);
      let sum = 0;
      for (const value of data) {
        const normalized = (value - 128) / 128;
        sum += normalized * normalized;
      }
      const speaking = Math.sqrt(sum / data.length) > 0.035;
      if (speaking !== lastSpeaking) {
        lastSpeaking = speaking;
        socketRef.current?.emit("media:speaking-state", { speaking });
      }
    }, 160);
    return () => {
      window.clearInterval(timer);
      source.disconnect();
      void context.close();
      if (lastSpeaking) socketRef.current?.emit("media:speaking-state", { speaking: false });
    };
  }, [microphoneEnabled, options.localStream]);

  const setMicrophoneEnabled = useCallback((enabled: boolean) => {
    microphoneEnabledRef.current = enabled;
    setMicrophoneEnabledState(enabled);
    for (const track of localStreamRef.current?.getAudioTracks() ?? []) track.enabled = enabled;
    socketRef.current?.emit("media:microphone-state", { enabled });
  }, []);

  const setAppMuted = useCallback((muted: boolean) => {
    appMutedRef.current = muted;
    setAppMutedState(muted);
    for (const peer of peersRef.current.values()) peer.audioElement.muted = muted;
  }, []);

  const startScreenShare = useCallback(async (): Promise<ActionResult> => {
    if (!navigator.mediaDevices?.getDisplayMedia) return { ok: false, message: "Демонстрация экрана не поддерживается" };
    if (activeScreenSessionIdRef.current && activeScreenSessionIdRef.current !== sessionIdRef.current) {
      return { ok: false, message: "Другой участник уже демонстрирует экран" };
    }
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
      const socket = socketRef.current;
      if (!socket) {
        for (const track of stream.getTracks()) track.stop();
        return { ok: false, message: "Соединение с сервером потеряно" };
      }
      const granted = await new Promise<ActionResult>((resolve) => {
        socket.emit("screen:start-request", (result) => {
          if (result.ok) resolve({ ok: true });
          else resolve({ ok: false, message: result.error.message });
        });
      });
      if (!granted.ok) {
        for (const track of stream.getTracks()) track.stop();
        return granted;
      }
      localScreenRef.current = stream;
      setLocalScreenStream(stream);
      activeScreenSessionIdRef.current = sessionIdRef.current;
      setActiveScreenSessionId(sessionIdRef.current);
      for (const peer of peersRef.current.values()) {
        peer.screenSenders = stream.getTracks().map((track) => peer.connection.addTrack(track, stream));
      }
      for (const track of stream.getTracks()) track.onended = () => stopLocalScreen(true);
      return { ok: true };
    } catch (caught) {
      const message = caught instanceof DOMException && caught.name === "NotAllowedError"
        ? "Демонстрация экрана отменена"
        : "Не удалось запустить демонстрацию экрана";
      return { ok: false, message };
    }
  }, [stopLocalScreen]);

  const emitAction = useCallback(<T,>(emit: (socket: VoiceSocket, done: (result: ActionResult) => void) => T): Promise<ActionResult> => {
    const socket = socketRef.current;
    if (!socket?.connected) return Promise.resolve({ ok: false, message: "Соединение с сервером потеряно" });
    return new Promise((resolve) => {
      emit(socket, (result) => resolve(result));
    });
  }, []);

  const sendMessage = useCallback((content: string) => emitAction((_socket, done) => {
    _socket.emit("chat:send", { content }, (result) => done(result.ok ? { ok: true } : { ok: false, message: result.error.message }));
  }), [emitAction]);

  const deleteMessage = useCallback((messageId: number) => emitAction((_socket, done) => {
    _socket.emit("chat:delete", { messageId }, (result) => done(result.ok ? { ok: true } : { ok: false, message: result.error.message }));
  }), [emitAction]);

  const kickParticipant = useCallback((targetSessionId: string) => emitAction((_socket, done) => {
    _socket.emit("moderation:kick", { targetSessionId }, (result) => done(result.ok ? { ok: true } : { ok: false, message: result.error.message }));
  }), [emitAction]);

  const stopParticipantScreen = useCallback((targetSessionId: string) => emitAction((_socket, done) => {
    _socket.emit("moderation:stop-screen", { targetSessionId }, (result) => done(result.ok ? { ok: true } : { ok: false, message: result.error.message }));
  }), [emitAction]);

  const setRoomLocked = useCallback((locked: boolean) => emitAction((_socket, done) => {
    _socket.emit(locked ? "room:locked" : "room:unlocked", (result) => done(result.ok ? { ok: true } : { ok: false, message: result.error.message }));
  }), [emitAction]);

  const closeRoom = useCallback(() => emitAction((_socket, done) => {
    _socket.emit("room:closed", (result) => done(result.ok ? { ok: true } : { ok: false, message: result.error.message }));
  }), [emitAction]);

  const leaveRoom = useCallback(() => {
    socketRef.current?.emit("room:leave");
    for (const remoteId of [...peersRef.current.keys()]) closePeer(remoteId);
    stopLocalScreen(false);
  }, [closePeer, stopLocalScreen]);

  return {
    room,
    sessionId,
    participants,
    messages,
    connectionStatus,
    microphoneEnabled,
    appMuted,
    activeScreenSessionId,
    screenStream: localScreenStream ?? remoteScreen?.stream ?? null,
    isLocalScreen: activeScreenSessionId === sessionId,
    error,
    setError,
    setMicrophoneEnabled,
    setAppMuted,
    startScreenShare,
    stopScreenShare: () => stopLocalScreen(true),
    sendMessage,
    deleteMessage,
    kickParticipant,
    stopParticipantScreen,
    setRoomLocked,
    closeRoom,
    leaveRoom
  };
}
