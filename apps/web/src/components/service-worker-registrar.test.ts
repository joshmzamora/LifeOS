import { describe, expect, it, vi } from "vitest";
import { installServiceWorkerReconciliation } from "./service-worker-registrar";

describe("service worker reconciliation lifecycle", () => {
  it("reconciles after registration, visible resume, pageshow, and subscription replacement", async () => {
    const serviceWorkerEvents = new EventTarget();
    const documentEvents = new EventTarget();
    const windowEvents = new EventTarget();
    let visibilityState: DocumentVisibilityState = "hidden";
    Object.defineProperty(documentEvents, "visibilityState", { get: () => visibilityState });
    const register = vi.fn(async () => ({} as ServiceWorkerRegistration));
    const reconcile = vi.fn(async () => undefined);
    const cleanup = installServiceWorkerReconciliation({
      serviceWorker: Object.assign(serviceWorkerEvents, { register }) as unknown as Pick<
        ServiceWorkerContainer,
        "addEventListener" | "removeEventListener" | "register"
      >,
      documentTarget: documentEvents as unknown as Pick<
        Document,
        "addEventListener" | "removeEventListener" | "visibilityState"
      >,
      windowTarget: windowEvents as unknown as Pick<Window, "addEventListener" | "removeEventListener">,
      reconcile,
    });

    await vi.waitFor(() => expect(reconcile).toHaveBeenCalledTimes(1));
    expect(register).toHaveBeenCalledWith("/sw.js", { updateViaCache: "none" });

    documentEvents.dispatchEvent(new Event("visibilitychange"));
    await Promise.resolve();
    expect(reconcile).toHaveBeenCalledTimes(1);

    visibilityState = "visible";
    documentEvents.dispatchEvent(new Event("visibilitychange"));
    await vi.waitFor(() => expect(reconcile).toHaveBeenCalledTimes(2));

    windowEvents.dispatchEvent(new Event("pageshow"));
    await vi.waitFor(() => expect(reconcile).toHaveBeenCalledTimes(3));

    const replacement = new Event("message");
    Object.defineProperty(replacement, "data", { value: { type: "lifeos-push-subscription-changed" } });
    serviceWorkerEvents.dispatchEvent(replacement);
    await vi.waitFor(() => expect(reconcile).toHaveBeenCalledTimes(4));

    cleanup();
    documentEvents.dispatchEvent(new Event("visibilitychange"));
    windowEvents.dispatchEvent(new Event("pageshow"));
    await Promise.resolve();
    expect(reconcile).toHaveBeenCalledTimes(4);
  });

  it("retries service worker registration on resume after a transient failure", async () => {
    const serviceWorkerEvents = new EventTarget();
    const documentEvents = new EventTarget();
    const windowEvents = new EventTarget();
    Object.defineProperty(documentEvents, "visibilityState", { value: "visible" });
    const register = vi.fn()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValue({} as ServiceWorkerRegistration);
    const reconcile = vi.fn(async () => undefined);
    const cleanup = installServiceWorkerReconciliation({
      serviceWorker: Object.assign(serviceWorkerEvents, { register }) as unknown as Pick<
        ServiceWorkerContainer,
        "addEventListener" | "removeEventListener" | "register"
      >,
      documentTarget: documentEvents as unknown as Pick<
        Document,
        "addEventListener" | "removeEventListener" | "visibilityState"
      >,
      windowTarget: windowEvents as unknown as Pick<Window, "addEventListener" | "removeEventListener">,
      reconcile,
    });

    await vi.waitFor(() => expect(register).toHaveBeenCalledTimes(1));
    expect(reconcile).not.toHaveBeenCalled();

    windowEvents.dispatchEvent(new Event("pageshow"));
    await vi.waitFor(() => expect(reconcile).toHaveBeenCalledTimes(1));
    expect(register).toHaveBeenCalledTimes(2);
    cleanup();
  });
});
