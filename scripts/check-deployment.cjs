const assert = require("node:assert/strict");
const { io } = require("socket.io-client");

const timeoutMs = 8_000;

async function http(origin, path, label, status, options) {
  const response = await fetch(origin + path, {
    ...options,
    redirect: "error",
    signal: AbortSignal.timeout(timeoutMs)
  });
  assert.equal(response.status, status, label);
  return response;
}

async function createSession(origin, path, body) {
  const response = await http(origin, path, "Room API creates a session", 201, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
  const [cookie, ...attributes] = (response.headers.get("set-cookie") ?? "").split("; ");
  assert.match(cookie, /^voice_session=.+/);
  for (const attribute of ["Secure", "HttpOnly", "SameSite=Lax", "Path=/"]) {
    assert.ok(attributes.includes(attribute), `Session cookie is missing ${attribute}`);
  }
  assert.ok(!attributes.some((attribute) => /^Domain=/i.test(attribute)), "Session cookie is scoped to the host");
  return { cookie, data: await response.json() };
}

function waitForEvent(socket, eventName) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(eventName, onEvent);
      reject(new Error("Timed out waiting for " + eventName));
    }, timeoutMs);
    function onEvent(value) {
      clearTimeout(timer);
      resolve(value);
    }
    socket.once(eventName, onEvent);
  });
}

function join(socket, inviteCode) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => finish(new Error("Timed out joining a room")), timeoutMs);
    function finish(error, value) {
      clearTimeout(timer);
      socket.off("connect", onConnect);
      socket.off("connect_error", onError);
      socket.off("system:error", onRoomError);
      socket.off("room:joined", onJoined);
      if (error) reject(error);
      else resolve(value);
    }
    const onConnect = () => socket.emit("room:join", { inviteCode });
    const onError = (error) => finish(new Error("Socket.IO connection failed: " + error.message));
    const onRoomError = (error) => finish(new Error("Room rejected the session: " + error.code));
    const onJoined = (room) => finish(null, room);
    socket.once("connect", onConnect);
    socket.once("connect_error", onError);
    socket.once("system:error", onRoomError);
    socket.once("room:joined", onJoined);
    socket.connect();
  });
}

function client(origin, cookie, transport) {
  const originHeaders = transport === "polling"
    ? { "Sec-Fetch-Site": "same-origin" }
    : { Origin: origin };
  return io(origin, {
    transports: [transport],
    extraHeaders: { ...originHeaders, Cookie: cookie },
    autoConnect: false,
    reconnection: false,
    timeout: timeoutMs
  });
}

async function checkPage(origin, path) {
  const response = await http(origin, path, `Frontend route ${path}`, 200);
  assert.match(await response.text(), /<div id="root"><\/div>/);
}

async function checkRoom(origin, transport) {
  const ownerSession = await createSession(origin, "/api/rooms", { name: "Potok deployment check" });
  const { inviteCode } = ownerSession.data.room;
  assert.match(inviteCode, /^[A-Za-z0-9]{8,32}$/, "A valid invite was generated");
  const roomPath = "/api/rooms/" + inviteCode;
  const owner = client(origin, ownerSession.cookie, transport);
  let guest;

  try {
    await checkPage(origin, "/join/" + inviteCode);
    await checkPage(origin, "/room/" + inviteCode);
    const guestSession = await createSession(origin, roomPath + "/join", { displayName: "Проверка" });
    guest = client(origin, guestSession.cookie, transport);
    const [ownerRoom, guestRoom] = await Promise.all([join(owner, inviteCode), join(guest, inviteCode)]);
    assert.equal(owner.io.engine.transport.name, transport);
    assert.equal(guest.io.engine.transport.name, transport);
    const status = await http(origin, roomPath, "REST responds with two live connections", 200);
    assert.equal((await status.json()).room.activeParticipants, 2, "Both clients see the same room");

    const messageReceived = waitForEvent(owner, "chat:message");
    const sent = guest.timeout(timeoutMs).emitWithAck("chat:send", { content: "Проверка чата" });
    const [ack, message] = await Promise.all([sent, messageReceived]);
    assert.equal(ack.ok, true, "The server acknowledged the message");
    assert.equal(message.content, "Проверка чата");

    const offer = { type: "offer", sdp: "deployment-check-offer" };
    const receivedOffer = waitForEvent(guest, "peer:offer");
    owner.emit("peer:offer", { targetSessionId: guestRoom.sessionId, description: offer });
    assert.deepEqual(await receivedOffer, { senderSessionId: ownerRoom.sessionId, description: offer });

    const answer = { type: "answer", sdp: "deployment-check-answer" };
    const receivedAnswer = waitForEvent(owner, "peer:answer");
    guest.emit("peer:answer", { targetSessionId: ownerRoom.sessionId, description: answer });
    assert.deepEqual(await receivedAnswer, { senderSessionId: guestRoom.sessionId, description: answer });

    const candidate = { candidate: "candidate:deployment-check", sdpMid: "0", sdpMLineIndex: 0 };
    const receivedCandidate = waitForEvent(guest, "peer:ice-candidate");
    owner.emit("peer:ice-candidate", { targetSessionId: guestRoom.sessionId, candidate });
    assert.deepEqual(await receivedCandidate, { senderSessionId: ownerRoom.sessionId, candidate });
    console.log(transport + ": two participants, concurrent REST, chat and signaling OK");
  } finally {
    try {
      assert.ok(owner.connected);
      assert.equal((await owner.timeout(timeoutMs).emitWithAck("room:closed")).ok, true);
    } catch {
      console.warn("The synthetic room will expire by TTL.");
    } finally {
      guest?.disconnect();
      owner.disconnect();
    }
  }
}

async function main() {
  if (!process.argv[2]) throw new Error("Usage: node scripts/check-deployment.cjs https://<pilot-host>");
  const url = new URL(process.argv[2]);
  const loopbackHttp = url.protocol === "http:" && url.hostname === "127.0.0.1";
  if ((!loopbackHttp && url.protocol !== "https:") || (url.href !== url.origin + "/")) {
    throw new Error("Provide an HTTPS origin or an HTTP origin on 127.0.0.1.");
  }
  const origin = url.origin;
  await http(origin, "/api/health", "Process health", 200);
  await http(origin, "/api/ready", "Database readiness", 200);
  await checkPage(origin, "/");
  await http(origin, "/socket.io/?EIO=4&transport=polling", "Untrusted origin is rejected", 403, {
    headers: { Origin: "https://origin-check.invalid" }
  });
  for (const transport of ["websocket", "polling"]) await checkRoom(origin, transport);
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
