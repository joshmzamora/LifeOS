import { afterEach, describe, expect, it, vi } from "vitest";
import {
  clearOutlookMailSyncState,
  normalizeOutlookGraphMessage,
  outlookMailUnreadCount,
  readOutlookMailSyncState,
  saveOutlookMailSyncState,
  type OutlookMailSyncState,
} from "./outlook-mail";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Outlook basic mail normalization", () => {
  it("keeps only the Inbox metadata LifeOS is allowed to surface", () => {
    const message = normalizeOutlookGraphMessage({
      id: "immutable-message-1",
      subject: "UTD advising update",
      from: {
        emailAddress: {
          name: "Engineering Advising",
          address: "ecs-advising@example.edu",
        },
      },
      receivedDateTime: "2026-08-18T15:42:00Z",
      isRead: false,
      importance: "high",
      hasAttachments: true,
      webLink: "https://outlook.office.com/mail/deeplink/read/example",
      body: { contentType: "html", content: "This must never enter the LifeOS mail index." },
      bodyPreview: "This must never enter the LifeOS mail index either.",
    });

    expect(message).toEqual({
      id: "immutable-message-1",
      subject: "UTD advising update",
      senderName: "Engineering Advising",
      senderAddress: "ecs-advising@example.edu",
      receivedAt: "2026-08-18T15:42:00.000Z",
      isRead: false,
      importance: "high",
      hasAttachments: true,
      webLink: "https://outlook.office.com/mail/deeplink/read/example",
    });
    expect(message).not.toHaveProperty("body");
    expect(message).not.toHaveProperty("bodyPreview");
  });

  it("rejects messages without a stable id or valid received time", () => {
    expect(normalizeOutlookGraphMessage({
      subject: "Missing id",
      receivedDateTime: "2026-08-18T15:42:00Z",
    })).toBeNull();
    expect(normalizeOutlookGraphMessage({
      id: "message-2",
      subject: "Bad date",
      receivedDateTime: "not-a-date",
    })).toBeNull();
  });

  it("counts unread messages without changing the cached state", () => {
    const state: OutlookMailSyncState = {
      version: 1,
      syncedAt: "2026-08-18T16:00:00.000Z",
      messages: [
        {
          id: "one",
          subject: "One",
          receivedAt: "2026-08-18T15:00:00.000Z",
          isRead: false,
          importance: "normal",
          hasAttachments: false,
        },
        {
          id: "two",
          subject: "Two",
          receivedAt: "2026-08-18T14:00:00.000Z",
          isRead: true,
          importance: "normal",
          hasAttachments: false,
        },
      ],
    };

    expect(outlookMailUnreadCount(state)).toBe(1);
    expect(state.messages).toHaveLength(2);
  });

  it("keeps freshly fetched mail usable when local cache writes are blocked", () => {
    const setItem = vi.fn(() => {
      throw new Error("Storage blocked");
    });
    vi.stubGlobal("window", { localStorage: { setItem } });
    const state: OutlookMailSyncState = {
      version: 1,
      syncedAt: "2026-08-18T16:00:00.000Z",
      messages: [],
    };

    expect(() => saveOutlookMailSyncState(state)).not.toThrow();
    expect(setItem).toHaveBeenCalledOnce();
  });

  it("treats a blocked localStorage getter as an unavailable cache", () => {
    const blockedWindow = Object.defineProperty({}, "localStorage", {
      get() {
        throw new Error("Storage access blocked");
      },
    });
    vi.stubGlobal("window", blockedWindow);

    expect(() => readOutlookMailSyncState()).not.toThrow();
    expect(readOutlookMailSyncState()).toBeNull();
  });

  it("does not let cache cleanup failures break reset flows", () => {
    const removeItem = vi.fn(() => {
      throw new Error("Storage cleanup blocked");
    });
    const dispatchEvent = vi.fn();
    vi.stubGlobal("window", { localStorage: { removeItem }, dispatchEvent });

    expect(() => clearOutlookMailSyncState()).not.toThrow();
    expect(removeItem).toHaveBeenCalledOnce();
    expect(dispatchEvent).toHaveBeenCalledOnce();
  });
});
