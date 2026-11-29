import { afterEach, describe, expect, it, vi } from "vitest";
import { API_REQUEST_TIMEOUT_MS, API_TIMEOUT_MESSAGE, ApiError, api } from "../client/src/api/client";

function abortError(): Error {
  const error = new Error("The operation was aborted");
  error.name = "AbortError";
  return error;
}

describe("client API timeout", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("aborts a request when fetch does not return within 15 seconds", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", vi.fn((_input: RequestInfo | URL, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(abortError()), { once: true });
    })));

    const requestPromise = api.getRoom("7KmP4xQ9Ab");
    const rejection = expect(requestPromise).rejects.toMatchObject({
      name: "ApiError",
      code: "SERVER_TIMEOUT",
      message: API_TIMEOUT_MESSAGE,
      status: 0
    });
    await vi.advanceTimersByTimeAsync(API_REQUEST_TIMEOUT_MS);
    await rejection;
  });

  it("times out while the JSON response body is still being read", async () => {
    vi.useFakeTimers();
    const response = {
      ok: true,
      status: 200,
      json: () => new Promise<never>(() => undefined)
    } as Response;
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response));

    const requestPromise = api.getIceServers();
    const rejection = expect(requestPromise).rejects.toEqual(
      expect.objectContaining({ code: "SERVER_TIMEOUT", message: API_TIMEOUT_MESSAGE })
    );
    await vi.advanceTimersByTimeAsync(API_REQUEST_TIMEOUT_MS);
    await rejection;
  });

  it("maps an AbortError to the user-facing server timeout error", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(abortError()));

    await expect(api.getRoom("7KmP4xQ9Ab")).rejects.toEqual(
      expect.objectContaining<ApiError>({
        code: "SERVER_TIMEOUT",
        message: API_TIMEOUT_MESSAGE,
        status: 0
      })
    );
  });

  it("clears the deadline timer after a successful response", async () => {
    vi.useFakeTimers();
    const response = {
      ok: true,
      status: 200,
      json: () => Promise.resolve({ iceServers: [] })
    } as Response;
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response));

    await expect(api.getIceServers()).resolves.toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });
});
