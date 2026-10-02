import type { TodoSnapshot } from "./shared-todos";

/** Push committed snapshots; HTTP remains the durable write/recovery path. */
export function connectSharedTodos(
  onSnapshot: (snapshot: TodoSnapshot) => void,
  onConnection: (live: boolean) => void,
  workspaceId: string,
  profileId: string,
) {
  let socket: WebSocket | undefined;
  let stopped = false;
  let retryDelay = 500;
  let reconnect: ReturnType<typeof setTimeout> | undefined;
  let heartbeat: ReturnType<typeof setInterval> | undefined;
  let deadline: ReturnType<typeof setTimeout> | undefined;

  function disconnect() {
    clearInterval(heartbeat);
    heartbeat = undefined;
    clearTimeout(deadline);
    if (socket) {
      socket.onclose = socket.onerror = socket.onmessage = null;
      socket.close();
      socket = undefined;
    }
    onConnection(false);
  }

  function retry() {
    disconnect();
    if (stopped || reconnect !== undefined) return;
    reconnect = setTimeout(() => { reconnect = undefined; connect(); }, retryDelay);
    retryDelay = Math.min(retryDelay * 2, 10000);
  }

  function connect() {
    if (stopped || socket) return;
    try {
      const url = new URL("/api/shared-todos/live", window.location.href);
      url.searchParams.set("workspace", workspaceId);
      url.searchParams.set("profile", profileId);
      url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
      socket = new WebSocket(url);
      // A connection that never delivers its initial snapshot is not live.
      deadline = setTimeout(retry, 10000);
      socket.onmessage = event => {
        if (event.data === "pong") { clearTimeout(deadline); return; }
        try {
          const snapshot = JSON.parse(event.data) as TodoSnapshot;
          if (!Number.isSafeInteger(snapshot.revision) || !Array.isArray(snapshot.tasks)) return;
          clearTimeout(deadline);
          retryDelay = 500;
          onSnapshot(snapshot);
          onConnection(true);
          if (heartbeat === undefined) heartbeat = setInterval(() => {
            try { socket?.send("ping"); deadline = setTimeout(retry, 10000); }
            catch { retry(); }
          }, 20000);
        } catch { /* Ignore invalid frames; heartbeat recovers a broken connection. */ }
      };
      socket.onclose = socket.onerror = retry;
    } catch { retry(); }
  }

  function resume() {
    if (document.visibilityState !== "visible") return;
    clearTimeout(reconnect);
    reconnect = undefined;
    disconnect();
    heartbeat = undefined;
    connect();
  }
  window.addEventListener("online", resume);
  document.addEventListener("visibilitychange", resume);
  connect();
  return () => {
    stopped = true;
    clearTimeout(reconnect);
    disconnect();
    window.removeEventListener("online", resume);
    document.removeEventListener("visibilitychange", resume);
  };
}
