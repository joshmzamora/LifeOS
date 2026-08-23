"use client";

import { CalendarPlus, Check, UsersRound, X } from "lucide-react";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { requestApplyLifeChangeProposal, requestManualProposal } from "@/lib/commands/life-change-client";
import type { EventInput } from "@/lib/items/item-operations";
import { resolvePersonalProfile } from "@/lib/personalization/personal-profile";
import { getWorkspaceId, WORKSPACE_ID_PATTERN } from "@/lib/storage/workspace";
import styles from "./shared-calendar-event.module.css";

type ProfileId = "josh" | "joel" | "arav";

type Profile = {
  id: ProfileId;
  label: string;
  initial: string;
};

const PROFILES: Profile[] = [
  { id: "josh", label: "Josh", initial: "J" },
  { id: "joel", label: "Joel", initial: "J" },
  { id: "arav", label: "Arav", initial: "A" },
];

function workspaceKey(profileId: ProfileId): string {
  return `lifeos.profile-workspace.${profileId}.v1`;
}

function currentProfileId(): ProfileId {
  try {
    const id = resolvePersonalProfile(window.localStorage)?.id;
    return id === "joel" || id === "arav" ? id : "josh";
  } catch {
    return "josh";
  }
}

function rememberCurrentWorkspace(profileId: ProfileId): string {
  const workspaceId = getWorkspaceId();
  try {
    const key = workspaceKey(profileId);
    const stored = window.localStorage.getItem(key);
    if (!stored || !WORKSPACE_ID_PATTERN.test(stored)) {
      window.localStorage.setItem(key, workspaceId);
    }
  } catch {
    // The active workspace can still be used when storage is restricted.
  }
  return workspaceId;
}

function workspaceForProfile(profileId: ProfileId, activeProfile: ProfileId): string {
  if (profileId === activeProfile) return rememberCurrentWorkspace(activeProfile);
  try {
    const key = workspaceKey(profileId);
    const stored = window.localStorage.getItem(key);
    if (stored && WORKSPACE_ID_PATTERN.test(stored)) return stored;
    const created = crypto.randomUUID();
    window.localStorage.setItem(key, created);
    return created;
  } catch {
    return crypto.randomUUID();
  }
}

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

function dateValue(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function timeValue(date: Date): string {
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function nextHalfHour(): Date {
  const next = new Date();
  next.setSeconds(0, 0);
  const minutes = next.getMinutes();
  const rounded = Math.ceil((minutes + 1) / 30) * 30;
  next.setMinutes(rounded);
  return next;
}

function localDateTime(date: string, time: string): string {
  return new Date(`${date}T${time}:00`).toISOString();
}

async function addEventToWorkspace(
  input: EventInput,
  profile: Profile,
  workspaceId: string,
): Promise<void> {
  const proposal = await requestManualProposal(
    { kind: "create_event", event: input },
    `Add shared event “${input.title}” to ${profile.label}'s calendar.`,
    { workspaceId },
  );
  await requestApplyLifeChangeProposal(proposal.id, { workspaceId });
}

export function SharedCalendarEvent() {
  const [host, setHost] = useState<HTMLElement | null>(null);
  const [open, setOpen] = useState(false);
  const [activeProfile, setActiveProfile] = useState<ProfileId>("josh");
  const [selectedProfiles, setSelectedProfiles] = useState<ProfileId[]>(["josh"]);
  const [savedProfiles, setSavedProfiles] = useState<ProfileId[]>([]);
  const [frozenInput, setFrozenInput] = useState<EventInput | null>(null);
  const [title, setTitle] = useState("");
  const [date, setDate] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [category, setCategory] = useState("Personal");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [tone, setTone] = useState<"success" | "error" | "neutral">("neutral");

  useEffect(() => {
    let frame = 0;
    const syncHost = () => {
      frame = 0;
      const toolbar = document.querySelector<HTMLElement>(".lifeos-outlook-calendar-toolbar");
      if (!toolbar) {
        setHost(null);
        return;
      }
      let nextHost = toolbar.querySelector<HTMLElement>("[data-lifeos-shared-event-host]");
      if (!nextHost) {
        nextHost = document.createElement("span");
        nextHost.dataset.lifeosSharedEventHost = "true";
        nextHost.className = "lifeos-shared-event-host";
        const newEvent = toolbar.querySelector<HTMLElement>(".lifeos-outlook-new-event");
        if (newEvent) newEvent.insertAdjacentElement("afterend", nextHost);
        else toolbar.prepend(nextHost);
      }
      setHost((current) => current === nextHost ? current : nextHost);
    };
    const schedule = () => {
      if (!frame) frame = window.requestAnimationFrame(syncHost);
    };
    const observer = new MutationObserver(schedule);
    observer.observe(document.body, { childList: true, subtree: true });
    window.addEventListener("resize", schedule);
    schedule();
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", schedule);
      if (frame) window.cancelAnimationFrame(frame);
      document.querySelector<HTMLElement>("[data-lifeos-shared-event-host]")?.remove();
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busy) setOpen(false);
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [busy, open]);

  const allSaved = selectedProfiles.length > 0 && selectedProfiles.every((id) => savedProfiles.includes(id));
  const locked = savedProfiles.length > 0;
  const selectedLabels = useMemo(
    () => PROFILES.filter((profile) => selectedProfiles.includes(profile.id)).map((profile) => profile.label),
    [selectedProfiles],
  );

  const openComposer = () => {
    const profileId = currentProfileId();
    rememberCurrentWorkspace(profileId);
    const startAt = nextHalfHour();
    const endAt = new Date(startAt.getTime() + 60 * 60_000);
    setActiveProfile(profileId);
    setSelectedProfiles([profileId]);
    setSavedProfiles([]);
    setFrozenInput(null);
    setTitle("");
    setDate(dateValue(startAt));
    setStart(timeValue(startAt));
    setEnd(timeValue(endAt));
    setCategory("Personal");
    setNotes("");
    setMessage(null);
    setTone("neutral");
    setBusy(false);
    setOpen(true);
  };

  const closeComposer = () => {
    if (busy) return;
    setOpen(false);
  };

  const toggleProfile = (profileId: ProfileId) => {
    if (busy || locked) return;
    setSelectedProfiles((current) => current.includes(profileId)
      ? current.filter((id) => id !== profileId)
      : [...current, profileId]);
    setMessage(null);
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy || allSaved) return;
    if (!selectedProfiles.length) {
      setTone("error");
      setMessage("Choose at least one calendar.");
      return;
    }
    if (!title.trim() || !date || !start || !end) {
      setTone("error");
      setMessage("Add a title, date, start time, and end time.");
      return;
    }

    let input = frozenInput;
    if (!input) {
      const startIso = localDateTime(date, start);
      let endIso = localDateTime(date, end);
      if (new Date(endIso) <= new Date(startIso)) {
        const nextDay = new Date(endIso);
        nextDay.setDate(nextDay.getDate() + 1);
        endIso = nextDay.toISOString();
      }
      input = {
        title: title.trim(),
        start: startIso,
        end: endIso,
        category: category.trim() || "Personal",
        schedulingType: "fixed",
        notes: notes.trim() || undefined,
        recurrence: undefined,
      };
    }

    const pending = selectedProfiles.filter((profileId) => !savedProfiles.includes(profileId));
    if (!pending.length) return;

    setBusy(true);
    setMessage(`Adding to ${pending.length === 1 ? "calendar" : `${pending.length} calendars`}…`);
    setTone("neutral");

    const results = await Promise.allSettled(pending.map(async (profileId) => {
      const profile = PROFILES.find((candidate) => candidate.id === profileId);
      if (!profile) throw new Error("Unknown calendar profile.");
      const workspaceId = workspaceForProfile(profileId, activeProfile);
      await addEventToWorkspace(input, profile, workspaceId);
      return profileId;
    }));

    const succeeded = results.flatMap((result) => result.status === "fulfilled" ? [result.value] : []);
    const failed = pending.filter((profileId) => !succeeded.includes(profileId));
    const nextSaved = Array.from(new Set([...savedProfiles, ...succeeded]));
    setSavedProfiles(nextSaved);
    if (succeeded.length) setFrozenInput(input);

    if (succeeded.length) {
      window.dispatchEvent(new Event("pageshow"));
      window.dispatchEvent(new CustomEvent("lifeos:shared-calendar-event-created", {
        detail: { profiles: succeeded, title: input.title },
      }));
    }

    if (!failed.length && selectedProfiles.every((profileId) => nextSaved.includes(profileId))) {
      setTone("success");
      setMessage(`Added to ${selectedLabels.join(selectedLabels.length > 1 ? " and " : "")}.`);
    } else if (failed.length) {
      const failedNames = PROFILES.filter((profile) => failed.includes(profile.id)).map((profile) => profile.label);
      setTone("error");
      setMessage(
        succeeded.length || savedProfiles.length
          ? `Saved to the other selected calendars, but ${failedNames.join(" and ")} failed. Retry the remaining calendar${failedNames.length === 1 ? "" : "s"}.`
          : `Could not add the event to ${failedNames.join(" and ")}. Try again.`,
      );
      if (!succeeded.length && !savedProfiles.length) setFrozenInput(null);
    }
    setBusy(false);
  };

  const launcher = host ? createPortal(
    <button
      type="button"
      className={styles.launcher}
      aria-label="Add one event to multiple calendars"
      onClick={openComposer}
    >
      <UsersRound aria-hidden="true" size={14} />
      <span>Share event</span>
    </button>,
    host,
  ) : null;

  if (!open) return launcher;

  const modal = createPortal(
    <>
      <button className={styles.backdrop} type="button" aria-label="Close shared event" onClick={closeComposer} />
      <section className={styles.dialog} role="dialog" aria-modal="true" aria-labelledby="shared-event-title">
        <header className={styles.header}>
          <div className={styles.heading}>
            <span className={styles.icon}><CalendarPlus aria-hidden="true" size={18} /></span>
            <div>
              <h2 id="shared-event-title">Add shared event</h2>
              <p>Put the same event on your calendar and a friend&apos;s calendar.</p>
            </div>
          </div>
          <button className={styles.close} type="button" aria-label="Close" onClick={closeComposer} disabled={busy}>
            <X aria-hidden="true" size={19} />
          </button>
        </header>

        <form className={styles.form} onSubmit={submit}>
          <div className={styles.fields}>
            <label className={styles.fullField}>
              <span>Event</span>
              <input
                autoFocus
                type="text"
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                placeholder="Dinner, study session, game night…"
                disabled={busy || locked}
              />
            </label>

            <label>
              <span>Date</span>
              <input type="date" value={date} onChange={(event) => setDate(event.target.value)} disabled={busy || locked} />
            </label>
            <label>
              <span>Category</span>
              <input type="text" value={category} onChange={(event) => setCategory(event.target.value)} disabled={busy || locked} />
            </label>
            <label>
              <span>Starts</span>
              <input type="time" value={start} onChange={(event) => setStart(event.target.value)} disabled={busy || locked} />
            </label>
            <label>
              <span>Ends</span>
              <input type="time" value={end} onChange={(event) => setEnd(event.target.value)} disabled={busy || locked} />
            </label>
            <label className={styles.fullField}>
              <span>Notes</span>
              <textarea
                rows={3}
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
                placeholder="Location or anything everyone should know"
                disabled={busy || locked}
              />
            </label>
          </div>

          <fieldset className={styles.calendars} disabled={busy || locked}>
            <legend>Add to calendars</legend>
            <div className={styles.profileList}>
              {PROFILES.map((profile) => {
                const selected = selectedProfiles.includes(profile.id);
                const saved = savedProfiles.includes(profile.id);
                const current = profile.id === activeProfile;
                return (
                  <label className={styles.profile} data-selected={selected} data-saved={saved} key={profile.id}>
                    <input
                      type="checkbox"
                      checked={selected}
                      onChange={() => toggleProfile(profile.id)}
                    />
                    <span className={styles.avatar} data-profile={profile.id} aria-hidden="true">{profile.initial}</span>
                    <span className={styles.profileCopy}>
                      <strong>{profile.label}{current ? " · You" : ""}</strong>
                      <small>{saved ? "Added" : current ? "Your calendar" : "Friend calendar"}</small>
                    </span>
                    <span className={styles.check} aria-hidden="true">{selected ? <Check size={16} /> : null}</span>
                  </label>
                );
              })}
            </div>
          </fieldset>

          <p className={styles.explainer}>Each calendar gets its own copy, so anyone can edit their copy later without changing everyone else&apos;s.</p>
          {message && <p className={styles.message} data-tone={tone} role="status">{message}</p>}

          <footer className={styles.footer}>
            <button className={styles.secondary} type="button" onClick={closeComposer} disabled={busy}>Cancel</button>
            {allSaved ? (
              <button className={styles.primary} type="button" onClick={closeComposer}>Done</button>
            ) : (
              <button className={styles.primary} type="submit" disabled={busy || selectedProfiles.length === 0}>
                {busy ? "Adding…" : savedProfiles.length > 0 ? "Retry remaining" : selectedProfiles.length > 1 ? `Add to ${selectedProfiles.length} calendars` : "Add event"}
              </button>
            )}
          </footer>
        </form>
      </section>
    </>,
    document.body,
  );

  return <>{launcher}{modal}</>;
}
