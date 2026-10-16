import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { connectSharedTodos } from "./shared-todos-live";

class Socket {
  static instances: Socket[] = [];
  onmessage: ((event: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  send = vi.fn();
  close = vi.fn();
  constructor(public url: URL) { Socket.instances.push(this); }
  snapshot(revision = 1) { this.onmessage?.({ data: JSON.stringify({ revision, tasks: [] }) }); }
}
let stop: (() => void) | undefined;
beforeEach(() => {
  vi.useFakeTimers();
  Socket.instances = [];
  vi.stubGlobal("WebSocket", Socket);
  vi.stubGlobal("window", Object.assign(new EventTarget(), { location: { href: "https://lifeos.test/" } }));
  vi.stubGlobal("document", Object.assign(new EventTarget(), { visibilityState: "visible" }));
});
afterEach(() => { stop?.(); stop = undefined; vi.unstubAllGlobals(); vi.useRealTimers(); });

describe("live task connection", () => {
  it("delivers snapshots immediately without a timer or another request", () => {
    const receive = vi.fn();
    const state = vi.fn();
    stop = connectSharedTodos(receive, state, "joel_workspace_1234", "joel");
    expect(String(Socket.instances[0].url)).toBe("wss://lifeos.test/api/shared-todos/live?workspace=joel_workspace_1234&profile=joel");
    Socket.instances[0].snapshot(7);
    expect(receive).toHaveBeenCalledWith({ revision: 7, tasks: [] });
    expect(state).toHaveBeenLastCalledWith(true);
  });
  it("reconnects after a drop and restores heartbeat monitoring", () => {
    stop = connectSharedTodos(vi.fn(), vi.fn(), "joel_workspace_1234", "joel");
    Socket.instances[0].snapshot();
    Socket.instances[0].onclose?.();
    vi.advanceTimersByTime(500);
    expect(Socket.instances).toHaveLength(2);
    Socket.instances[1].snapshot(2);
    vi.advanceTimersByTime(20000);
    expect(Socket.instances[1].send).toHaveBeenCalledWith("ping");
    vi.advanceTimersByTime(10500);
    expect(Socket.instances).toHaveLength(3);
  });
  it("keeps a healthy idle connection and refreshes when the app resumes", () => {
    stop = connectSharedTodos(vi.fn(), vi.fn(), "joel_workspace_1234", "joel");
    Socket.instances[0].snapshot();
    vi.advanceTimersByTime(20000);
    Socket.instances[0].onmessage?.({ data: "pong" });
    vi.advanceTimersByTime(10000);
    expect(Socket.instances).toHaveLength(1);
    document.dispatchEvent(new Event("visibilitychange"));
    expect(Socket.instances).toHaveLength(2);
  });
  it("cancels retry and heartbeat work on cleanup", () => {
    stop = connectSharedTodos(vi.fn(), vi.fn(), "joel_workspace_1234", "joel");
    Socket.instances[0].onerror?.();
    stop();
    vi.advanceTimersByTime(60000);
    expect(Socket.instances).toHaveLength(1);
    expect(vi.getTimerCount()).toBe(0);
  });
});
