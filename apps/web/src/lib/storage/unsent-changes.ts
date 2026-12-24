/**
 * Sends everything still waiting on this device before it changes workspace. Each queue keeps its
 * own rules and only answers whether it is empty. Queues belong to one workspace: what is left stays
 * there and is sent when this device uses that workspace again, never to another one.
 */
type SendWaiting = () => Promise<boolean>;
const senders = new Set<SendWaiting>();
const LIMIT_MS = 8_000;

/** `send` resolves to true once nothing is left. Returns the function that removes it. */
export function onLeavingWorkspace(send: SendWaiting): () => void {
  senders.add(send);
  return () => { senders.delete(send); };
}

/** True when every change reached the server. False when something is left, or it takes too long. */
export async function sendWaitingChanges(limitMs = LIMIT_MS): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<boolean>((resolve) => { timer = setTimeout(() => resolve(false), limitMs); });
  const sent = Promise.all([...senders].map(async (send) => send().catch(() => false))).then((results) => results.every(Boolean));
  try {
    return await Promise.race([sent, late]);
  } finally {
    clearTimeout(timer);
  }
}
