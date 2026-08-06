import type { ApiErrorPayload, BootstrapResponse, IceServerConfig, RoomStatusResponse } from "../types";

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
  const response = await fetch(url, {
    ...options,
    headers: { "Content-Type": "application/json", ...options?.headers },
    credentials: "same-origin"
  });
  const data = await response.json() as T | ApiErrorPayload;
  if (!response.ok) {
    const payload = data as ApiErrorPayload;
    throw new ApiError(payload.error?.code ?? "REQUEST_FAILED", payload.error?.message ?? "Ошибка запроса", response.status);
  }
  return data as T;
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
