import type { ApiErrorPayload, BootstrapResponse, IceServerConfig, RoomStatusResponse } from "../types";

export const API_REQUEST_TIMEOUT_MS = 15_000;
export const API_TIMEOUT_MESSAGE = "Сервер не отвечает. Проверьте подключение или перезапустите ссылку";

export class ApiError extends Error {
  public constructor(
    public readonly code: string,
    message: string,
    public readonly status: number
  ) {
    super(message);
    this.name = "ApiError";
  }
}

async function request<T>(url: string, options?: RequestInit): Promise<T> {
  const controller = new AbortController();
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timeoutId = setTimeout(() => {
      controller.abort();
      reject(new ApiError("SERVER_TIMEOUT", API_TIMEOUT_MESSAGE, 0));
    }, API_REQUEST_TIMEOUT_MS);
  });

  try {
    const response = await Promise.race([
      fetch(url, {
        ...options,
        headers: { "Content-Type": "application/json", ...options?.headers },
        credentials: "same-origin",
        signal: controller.signal
      }),
      timeout
    ]);
    const data = await Promise.race([
      response.json() as Promise<T | ApiErrorPayload>,
      timeout
    ]);
    if (!response.ok) {
      const payload = data as ApiErrorPayload;
      throw new ApiError(payload.error?.code ?? "REQUEST_FAILED", payload.error?.message ?? "Ошибка запроса", response.status);
    }
    return data as T;
  } catch (error) {
    const isAbortError = error instanceof Error && error.name === "AbortError";
    if (controller.signal.aborted || isAbortError) {
      throw new ApiError("SERVER_TIMEOUT", API_TIMEOUT_MESSAGE, 0);
    }
    throw error;
  } finally {
    if (timeoutId !== undefined) clearTimeout(timeoutId);
  }
}

export const api = {
  createRoom(name?: string): Promise<{ room: { inviteCode: string; name: string; role: "owner" } }> {
    return request("/api/rooms", { method: "POST", body: JSON.stringify(name ? { name } : {}) });
  },
  getRoom(inviteCode: string): Promise<RoomStatusResponse> {
    return request(`/api/rooms/${encodeURIComponent(inviteCode)}`);
  },
  joinRoom(inviteCode: string, displayName: string): Promise<{ session: { id: string }; room: RoomStatusResponse["room"] }> {
    return request(`/api/rooms/${encodeURIComponent(inviteCode)}/join`, {
      method: "POST",
      body: JSON.stringify({ displayName })
    });
  },
  bootstrap(inviteCode: string): Promise<BootstrapResponse> {
    return request(`/api/rooms/${encodeURIComponent(inviteCode)}/bootstrap`);
  },
  async getIceServers(): Promise<IceServerConfig[]> {
    const result = await request<{ iceServers: IceServerConfig[] }>("/api/config");
    return result.iceServers;
  }
};
