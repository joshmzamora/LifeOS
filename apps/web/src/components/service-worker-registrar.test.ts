import { describe, expect, it, vi } from "vitest";
import { retireLifeOSNotifications } from "./service-worker-registrar";

describe("retire legacy LifeOS push notifications", () => {
  it("unsubscribes and closes displayed notifications", async () => {
    const unsubscribe = vi.fn(async () => true);
    const close = vi.fn();
    const registration = {
      pushManager: { getSubscription: vi.fn(async () => ({ unsubscribe })) },
      getNotifications: vi.fn(async () => [{ close }, { close }]),
    } as unknown as ServiceWorkerRegistration;
    await retireLifeOSNotifications(registration);
    expect(unsubscribe).toHaveBeenCalledOnce();
    expect(close).toHaveBeenCalledTimes(2);
  });

  it("does not fail when push is unavailable", async () => {
    const registration = {
      getNotifications: vi.fn(async () => []),
    } as unknown as ServiceWorkerRegistration;
    await expect(retireLifeOSNotifications(registration)).resolves.toBeUndefined();
  });
});
