"use client";

import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Eraser,
  FileAudio,
  Highlighter,
  Link2,
  List,
  Mic,
  NotebookPen,
  PenLine,
  Pin,
  Plus,
  Redo2,
  Search,
  Square,
  Trash2,
  Undo2,
  Unlink,
  X,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { WorkerLifeOSRepository } from "@/lib/storage/worker-repository";
import {
  NOTE_PAPER_HEIGHT,
  NOTE_PAPER_WIDTH,
  createHandwritingNote,
  createVoiceNote,
  noteSearchText,
  noteTitleFromTranscript,
  touchNote,
  type InkStroke,
  type InkTool,
  type LifeNote,
  type NoteLink,
} from "@/lib/notes/note-model";
import {
  deleteNote,
  getNoteAudio,
  listNotes,
  saveNote,
  saveNoteAudio,
  syncPendingNotes,
} from "@/lib/notes/notes-repository";
import styles from "./notes-surface.module.css";

type NotesDevice = "ipad" | "phone" | "desktop";
type DrawingTool = InkTool | "eraser";
type SaveState = "saved" | "saving" | "offline";

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionResultListLike {
  length: number;
  [index: number]: SpeechRecognitionResultLike;
}

interface SpeechRecognitionEventLike extends Event {
  results: SpeechRecognitionResultListLike;
}

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

interface SpeechRecognitionConstructorLike {
  new(): SpeechRecognitionLike;
}

declare global {
  interface Window {
    SpeechRecognition?: SpeechRecognitionConstructorLike;
    webkitSpeechRecognition?: SpeechRecognitionConstructorLike;
  }
}

function deviceKind(): NotesDevice {
  const ua = navigator.userAgent;
  const ipad = /iPad/i.test(ua)
    || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  if (ipad) return "ipad";
  if (/iPhone|iPod/i.test(ua) || (navigator.maxTouchPoints > 0 && window.innerWidth <= 720)) return "phone";
  return "desktop";
}

function noteTimestamp(iso: string): string {
  const date = new Date(iso);
  const today = new Date();
  if (date.toDateString() === today.toDateString()) {
    return new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit" }).format(date);
  }
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" }).format(date);
}

function durationLabel(milliseconds: number): string {
  const seconds = Math.max(0, Math.floor(milliseconds / 1000));
  const minutes = Math.floor(seconds / 60);
  return `${minutes}:${String(seconds % 60).padStart(2, "0")}`;
}

function sortedNotes(notes: LifeNote[]): LifeNote[] {
  return [...notes].sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    return b.updatedAt.localeCompare(a.updatedAt);
  });
}

function supportedRecordingType(): string | undefined {
  if (typeof MediaRecorder === "undefined") return undefined;
  const candidates = ["audio/mp4", "audio/webm;codecs=opus", "audio/webm"];
  return candidates.find((type) => MediaRecorder.isTypeSupported(type));
}

function strokeHit(stroke: InkStroke, x: number, y: number): boolean {
  const threshold = stroke.tool === "highlighter" ? 0.028 : 0.018;
  return stroke.points.some((point) => Math.hypot(point.x - x, point.y - y) <= threshold);
}

function drawStroke(context: CanvasRenderingContext2D, stroke: InkStroke): void {
  if (stroke.points.length === 0) return;
  context.save();
  context.lineCap = "round";
  context.lineJoin = "round";
  context.strokeStyle = stroke.tool === "highlighter" ? "#e2ad42" : "#17211e";
  context.fillStyle = context.strokeStyle;
  context.globalAlpha = stroke.tool === "highlighter" ? 0.28 : 0.96;

  if (stroke.points.length === 1) {
    const point = stroke.points[0];
    context.beginPath();
    context.arc(
      point.x * NOTE_PAPER_WIDTH,
      point.y * NOTE_PAPER_HEIGHT,
      Math.max(1.5, stroke.width * Math.max(0.35, point.pressure)),
      0,
      Math.PI * 2,
    );
    context.fill();
    context.restore();
    return;
  }

  for (let index = 1; index < stroke.points.length; index += 1) {
    const previous = stroke.points[index - 1];
    const point = stroke.points[index];
    const pressure = stroke.tool === "highlighter"
      ? 1
      : Math.max(0.28, (previous.pressure + point.pressure) / 2);
    context.lineWidth = stroke.width * pressure;
    context.beginPath();
    context.moveTo(previous.x * NOTE_PAPER_WIDTH, previous.y * NOTE_PAPER_HEIGHT);
    context.lineTo(point.x * NOTE_PAPER_WIDTH, point.y * NOTE_PAPER_HEIGHT);
    context.stroke();
  }
  context.restore();
}

interface InkCanvasProps {
  note: LifeNote;
  pageIndex: number;
  tool: DrawingTool;
  readOnly?: boolean;
  onCommit(strokes: InkStroke[]): void;
}

function InkCanvas({ note, pageIndex, tool, readOnly = false, onCommit }: InkCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const activeStroke = useRef<InkStroke | null>(null);
  const page = note.ink?.pages[pageIndex];

  const paint = useCallback((draft?: InkStroke | null) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const context = canvas.getContext("2d");
    if (!context) return;
    context.clearRect(0, 0, NOTE_PAPER_WIDTH, NOTE_PAPER_HEIGHT);
    for (const stroke of page?.strokes ?? []) drawStroke(context, stroke);
    if (draft) drawStroke(context, draft);
  }, [page?.strokes]);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => paint());
    return () => window.cancelAnimationFrame(frame);
  }, [paint]);

  function coordinates(event: ReactPointerEvent<HTMLCanvasElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height)),
      pressure: event.pointerType === "pen" ? Math.max(0.12, event.pressure || 0.45) : 0.55,
      t: event.timeStamp,
    };
  }

  function eraseAt(event: ReactPointerEvent<HTMLCanvasElement>) {
    if (!page) return;
    const point = coordinates(event);
    const index = page.strokes.findIndex((stroke) => strokeHit(stroke, point.x, point.y));
    if (index < 0) return;
    onCommit(page.strokes.filter((_, strokeIndex) => strokeIndex !== index));
  }

  function pointerDown(event: ReactPointerEvent<HTMLCanvasElement>) {
    if (readOnly || event.pointerType === "touch") return;
    if (tool === "eraser") {
      eraseAt(event);
      return;
    }
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    activeStroke.current = {
      id: crypto.randomUUID(),
      tool,
      width: tool === "highlighter" ? 30 : 7,
      points: [coordinates(event)],
    };
    paint(activeStroke.current);
  }

  function pointerMove(event: ReactPointerEvent<HTMLCanvasElement>) {
    const stroke = activeStroke.current;
    if (!stroke || readOnly) return;
    event.preventDefault();
    const events = typeof event.nativeEvent.getCoalescedEvents === "function"
      ? event.nativeEvent.getCoalescedEvents()
      : [event.nativeEvent];
    const rect = event.currentTarget.getBoundingClientRect();
    for (const nativeEvent of events) {
      stroke.points.push({
        x: Math.max(0, Math.min(1, (nativeEvent.clientX - rect.left) / rect.width)),
        y: Math.max(0, Math.min(1, (nativeEvent.clientY - rect.top) / rect.height)),
        pressure: nativeEvent.pointerType === "pen" ? Math.max(0.12, nativeEvent.pressure || 0.45) : 0.55,
        t: nativeEvent.timeStamp,
      });
    }
    paint(stroke);
  }

  function pointerUp(event: ReactPointerEvent<HTMLCanvasElement>) {
    const stroke = activeStroke.current;
    if (!stroke) return;
    event.preventDefault();
    activeStroke.current = null;
    if (page) onCommit([...page.strokes, stroke]);
  }

  return (
    <canvas
      ref={canvasRef}
      className={styles.inkCanvas}
      width={NOTE_PAPER_WIDTH}
      height={NOTE_PAPER_HEIGHT}
      aria-label={readOnly ? "Handwritten note" : "Apple Pencil writing canvas"}
      onPointerDown={pointerDown}
      onPointerMove={pointerMove}
      onPointerUp={pointerUp}
      onPointerCancel={pointerUp}
      onContextMenu={(event) => event.preventDefault()}
    />
  );
}

interface LinkPickerProps {
  note: LifeNote;
  options: NoteLink[];
  onToggle(link: NoteLink): void;
  onClose(): void;
}

function LinkPicker({ note, options, onToggle, onClose }: LinkPickerProps) {
  return (
    <div className={styles.linkPopover} role="dialog" aria-label="Link note">
      <div className={styles.linkPopoverHeader}>
        <strong>Link note</strong>
        <button type="button" onClick={onClose} aria-label="Close link picker"><X size={17} /></button>
      </div>
      <div className={styles.linkOptions}>
        {options.map((link) => {
          const active = note.links.some((current) => current.kind === link.kind && current.id === link.id);
          return (
            <button key={`${link.kind}:${link.id}`} type="button" data-active={active} onClick={() => onToggle(link)}>
              <span>{active ? <Unlink size={16} /> : <Link2 size={16} />}</span>
              <span><strong>{link.label}</strong><small>{link.kind}</small></span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function NotesSurface() {
  const [open, setOpen] = useState(false);
  const [device, setDevice] = useState<NotesDevice>("desktop");
  const [notes, setNotes] = useState<LifeNote[]>([]);
  const notesRef = useRef<LifeNote[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [saveState, setSaveState] = useState<SaveState>("saved");
  const [search, setSearch] = useState("");
  const [tool, setTool] = useState<DrawingTool>("pen");
  const [pageIndex, setPageIndex] = useState(0);
  const [redoStrokes, setRedoStrokes] = useState<InkStroke[]>([]);
  const [linkPickerOpen, setLinkPickerOpen] = useState(false);
  const [linkOptions, setLinkOptions] = useState<NoteLink[]>([]);
  const [phoneListOpen, setPhoneListOpen] = useState(false);
  const [recordingId, setRecordingId] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [audioLevel, setAudioLevel] = useState(0);
  const [speechAvailable, setSpeechAvailable] = useState(true);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const transcriptRef = useRef("");
  const recordingStartedAtRef = useRef(0);
  const timerRef = useRef<number | null>(null);
  const meterRef = useRef<number | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);

  useEffect(() => {
    notesRef.current = notes;
  }, [notes]);

  useEffect(() => {
    const root = document.documentElement;
    const openNotes = () => {
      window.dispatchEvent(new Event("lifeos:close-gym"));
      setDevice(deviceKind());
      setOpen(true);
    };
    const closeNotes = () => setOpen(false);
    window.addEventListener("lifeos:open-notes", openNotes);
    window.addEventListener("lifeos:close-notes", closeNotes);
    return () => {
      window.removeEventListener("lifeos:open-notes", openNotes);
      window.removeEventListener("lifeos:close-notes", closeNotes);
      delete root.dataset.lifeosNotesView;
    };
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    if (open) root.dataset.lifeosNotesView = "true";
    else delete root.dataset.lifeosNotesView;
    return () => {
      delete root.dataset.lifeosNotesView;
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const closeFromPrimaryNav = (event: Event) => {
      if (event.target instanceof Element && event.target.closest(".sidebar .primary-nav .nav-item")) setOpen(false);
    };
    document.addEventListener("click", closeFromPrimaryNav, true);
    return () => document.removeEventListener("click", closeFromPrimaryNav, true);
  }, [open]);

  const persist = useCallback((next: LifeNote) => {
    setNotes((current) => sortedNotes([
      next,
      ...current.filter((note) => note.id !== next.id),
    ]));
    setSaveState("saving");
    void saveNote(next).then((source) => setSaveState(source === "cloud" ? "saved" : "offline"));
  }, []);

  const updateLocalVoiceTranscript = useCallback((id: string, transcript: string) => {
    setNotes((current) => current.map((note) => {
      if (note.id !== id) return note;
      return {
        ...note,
        transcript,
        title: noteTitleFromTranscript(transcript, note.title),
      };
    }));
  }, []);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const loadingFrame = window.requestAnimationFrame(() => setLoading(true));
    void listNotes().then(async ({ notes: loaded, source }) => {
      if (cancelled) return;
      let next = loaded;
      if (deviceKind() === "ipad" && next.length === 0) {
        const created = createHandwritingNote();
        next = [created];
        await saveNote(created);
      }
      setNotes(sortedNotes(next));
      setSelectedId((current) => current && next.some((note) => note.id === current) ? current : next[0]?.id ?? null);
      setSaveState(source === "cloud" ? "saved" : "offline");
      setLoading(false);
    }).catch(() => {
      if (!cancelled) {
        setLoading(false);
        setSaveState("offline");
      }
    });
    const online = () => void syncPendingNotes().then(() => setSaveState("saved"));
    window.addEventListener("online", online);
    return () => {
      cancelled = true;
      window.cancelAnimationFrame(loadingFrame);
      window.removeEventListener("online", online);
    };
  }, [open]);

  const selectedNote = notes.find((note) => note.id === selectedId) ?? null;

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      setPageIndex(0);
      setRedoStrokes([]);
      setLinkPickerOpen(false);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [selectedId]);

  useEffect(() => {
    if (!selectedNote?.audio?.available) {
      const frame = window.requestAnimationFrame(() => {
        setAudioUrl((current) => {
          if (current) URL.revokeObjectURL(current);
          return null;
        });
      });
      return () => window.cancelAnimationFrame(frame);
    }
    let cancelled = false;
    void getNoteAudio(selectedNote.id).then((blob) => {
      if (!blob || cancelled) return;
      const url = URL.createObjectURL(blob);
      setAudioUrl((current) => {
        if (current) URL.revokeObjectURL(current);
        return url;
      });
    });
    return () => { cancelled = true; };
  }, [selectedNote?.id, selectedNote?.audio?.available]);

  useEffect(() => () => {
    if (audioUrl) URL.revokeObjectURL(audioUrl);
  }, [audioUrl]);

  const filteredNotes = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return notes;
    return notes.filter((note) => noteSearchText(note).includes(query));
  }, [notes, search]);

  const stopMeter = useCallback(() => {
    if (meterRef.current !== null) window.clearInterval(meterRef.current);
    meterRef.current = null;
    setAudioLevel(0);
    void audioContextRef.current?.close().catch(() => undefined);
    audioContextRef.current = null;
  }, []);

  const stopTimer = useCallback(() => {
    if (timerRef.current !== null) window.clearInterval(timerRef.current);
    timerRef.current = null;
  }, []);

  const finishRecording = useCallback(async (id: string, blob: Blob) => {
    const note = notesRef.current.find((item) => item.id === id);
    if (!note) return;
    const durationMs = Math.max(0, Date.now() - recordingStartedAtRef.current);
    const transcript = transcriptRef.current.trim();
    const next = touchNote(note, {
      transcript,
      title: noteTitleFromTranscript(transcript, note.title),
      audio: {
        mimeType: blob.type || "audio/webm",
        durationMs,
        byteLength: blob.size,
        available: blob.size > 0,
      },
    });
    setNotes((current) => sortedNotes([next, ...current.filter((item) => item.id !== id)]));
    setSaveState("saving");
    const [noteSource, audioSource] = await Promise.all([
      saveNote(next),
      blob.size > 0 ? saveNoteAudio(id, blob) : Promise.resolve("cloud" as const),
    ]);
    setSaveState(noteSource === "cloud" && audioSource === "cloud" ? "saved" : "offline");
    if (blob.size > 0) {
      const url = URL.createObjectURL(blob);
      setAudioUrl((current) => {
        if (current) URL.revokeObjectURL(current);
        return url;
      });
    }
  }, []);

  const stopRecording = useCallback(() => {
    if (!recording) return;
    setRecording(false);
    stopTimer();
    stopMeter();
    try { recognitionRef.current?.stop(); } catch { recognitionRef.current?.abort(); }
    recognitionRef.current = null;
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== "inactive") recorder.stop();
  }, [recording, stopMeter, stopTimer]);

  const startRecording = useCallback(async () => {
    if (recording) return;
    const created = createVoiceNote();
    setNotes((current) => sortedNotes([created, ...current]));
    notesRef.current = sortedNotes([created, ...notesRef.current]);
    setSelectedId(created.id);
    setPhoneListOpen(false);
    setRecordingId(created.id);
    transcriptRef.current = "";
    setSaveState("saving");
    await saveNote(created);

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      streamRef.current = stream;
      const mimeType = supportedRecordingType();
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      recorderRef.current = recorder;
      chunksRef.current = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunksRef.current.push(event.data);
      };
      recorder.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || mimeType || "audio/webm" });
        chunksRef.current = [];
        recorderRef.current = null;
        void finishRecording(created.id, blob);
      };

      const Recognition = window.SpeechRecognition ?? window.webkitSpeechRecognition;
      setSpeechAvailable(Boolean(Recognition));
      if (Recognition) {
        const recognition = new Recognition();
        recognition.continuous = true;
        recognition.interimResults = true;
        recognition.lang = "en-US";
        recognition.onresult = (event) => {
          let finalText = "";
          let interimText = "";
          for (let index = 0; index < event.results.length; index += 1) {
            const result = event.results[index];
            const text = result[0]?.transcript ?? "";
            if (result.isFinal) finalText += `${text} `;
            else interimText += text;
          }
          const combined = `${finalText}${interimText}`.replace(/\s+/g, " ").trim();
          transcriptRef.current = combined;
          updateLocalVoiceTranscript(created.id, combined);
        };
        recognition.onerror = () => setSpeechAvailable(false);
        recognition.onend = () => {
          if (!recorderRef.current || recorderRef.current.state === "inactive") return;
          try { recognition.start(); } catch { /* Safari can reject an immediate restart. */ }
        };
        recognitionRef.current = recognition;
        try { recognition.start(); } catch { setSpeechAvailable(false); }
      }

      try {
        const audioContext = new AudioContext();
        const analyser = audioContext.createAnalyser();
        analyser.fftSize = 256;
        audioContext.createMediaStreamSource(stream).connect(analyser);
        audioContextRef.current = audioContext;
        const samples = new Uint8Array(analyser.frequencyBinCount);
        meterRef.current = window.setInterval(() => {
          analyser.getByteTimeDomainData(samples);
          let energy = 0;
          for (const sample of samples) {
            const centered = (sample - 128) / 128;
            energy += centered * centered;
          }
          setAudioLevel(Math.min(1, Math.sqrt(energy / samples.length) * 4.5));
        }, 90);
      } catch {
        // Recording remains functional when Web Audio metering is unavailable.
      }

      const startedAt = Date.now();
      recordingStartedAtRef.current = startedAt;
      setElapsedMs(0);
      timerRef.current = window.setInterval(() => setElapsedMs(Date.now() - startedAt), 250);
      recorder.start(1000);
      setRecording(true);
      setSaveState("saved");
    } catch {
      setRecording(false);
      setSaveState("offline");
      setNotes((current) => current.filter((note) => note.id !== created.id));
      notesRef.current = notesRef.current.filter((note) => note.id !== created.id);
      setSelectedId(notesRef.current[0]?.id ?? null);
      void deleteNote(created.id);
    }
  }, [finishRecording, recording, updateLocalVoiceTranscript]);

  useEffect(() => () => {
    stopTimer();
    stopMeter();
    try { recognitionRef.current?.abort(); } catch { /* no-op */ }
    streamRef.current?.getTracks().forEach((track) => track.stop());
    if (recorderRef.current?.state !== "inactive") recorderRef.current?.stop();
  }, [stopMeter, stopTimer]);

  const createNote = useCallback(() => {
    if (device === "ipad") {
      const note = createHandwritingNote();
      setSelectedId(note.id);
      setPhoneListOpen(false);
      persist(note);
      return;
    }
    void startRecording();
  }, [device, persist, startRecording]);

  const commitInk = useCallback((strokes: InkStroke[], clearRedo = true) => {
    if (!selectedNote?.ink) return;
    const pages = selectedNote.ink.pages.map((page, index) => index === pageIndex ? { ...page, strokes } : page);
    persist(touchNote(selectedNote, { ink: { pages } }));
    if (clearRedo) setRedoStrokes([]);
  }, [pageIndex, persist, selectedNote]);

  function undoInk() {
    if (!selectedNote?.ink) return;
    const page = selectedNote.ink.pages[pageIndex];
    const stroke = page?.strokes[page.strokes.length - 1];
    if (!page || !stroke) return;
    setRedoStrokes((current) => [...current, stroke]);
    commitInk(page.strokes.slice(0, -1), false);
  }

  function redoInk() {
    if (!selectedNote?.ink) return;
    const page = selectedNote.ink.pages[pageIndex];
    const stroke = redoStrokes[redoStrokes.length - 1];
    if (!page || !stroke) return;
    setRedoStrokes((current) => current.slice(0, -1));
    persist(touchNote(selectedNote, {
      ink: {
        pages: selectedNote.ink.pages.map((item, index) => index === pageIndex
          ? { ...item, strokes: [...item.strokes, stroke] }
          : item),
      },
    }));
  }

  function addPage() {
    if (!selectedNote?.ink) return;
    const pages = [...selectedNote.ink.pages, { id: crypto.randomUUID(), strokes: [] }];
    persist(touchNote(selectedNote, { ink: { pages } }));
    setPageIndex(pages.length - 1);
    setRedoStrokes([]);
  }

  function togglePin() {
    if (!selectedNote) return;
    persist(touchNote(selectedNote, { pinned: !selectedNote.pinned }));
  }

  async function removeSelectedNote() {
    if (!selectedNote || recordingId === selectedNote.id) return;
    if (!window.confirm("Delete this note?")) return;
    const id = selectedNote.id;
    const remaining = notes.filter((note) => note.id !== id);
    setNotes(remaining);
    setSelectedId(remaining[0]?.id ?? null);
    setSaveState("saving");
    const source = await deleteNote(id);
    setSaveState(source === "cloud" ? "saved" : "offline");
  }

  async function openLinkPicker() {
    if (!selectedNote) return;
    setLinkPickerOpen(true);
    if (linkOptions.length > 0) return;
    const today = new Date().toISOString().slice(0, 10);
    const options: NoteLink[] = [{ kind: "date", id: today, label: "Today" }];
    try {
      const snapshot = await new WorkerLifeOSRepository().getSnapshot();
      for (const task of snapshot.tasks.slice(0, 6)) {
        options.push({ kind: "task", id: task.id, label: task.title });
      }
      for (const event of snapshot.events.slice(0, 6)) {
        options.push({ kind: "event", id: event.id, label: event.title });
      }
      for (const routine of snapshot.routines.slice(0, 4)) {
        options.push({ kind: "routine", id: routine.id, label: routine.title });
      }
    } catch {
      // Today remains available when the schedule itself is offline.
    }
    setLinkOptions(options);
  }

  function toggleLink(link: NoteLink) {
    if (!selectedNote) return;
    const exists = selectedNote.links.some((current) => current.kind === link.kind && current.id === link.id);
    const links = exists
      ? selectedNote.links.filter((current) => !(current.kind === link.kind && current.id === link.id))
      : [...selectedNote.links, link];
    persist(touchNote(selectedNote, { links }));
  }

  if (!open) return null;

  const isIpad = device === "ipad";
  const pageCount = selectedNote?.ink?.pages.length ?? 0;
  const currentPage = selectedNote?.ink?.pages[pageIndex];
  const showList = device !== "phone" || phoneListOpen || !selectedNote;

  return (
    <section className={styles.surface} data-device={device} aria-label="Notes">
      <header className={styles.topbar}>
        <button type="button" className={styles.closeButton} onClick={() => setOpen(false)} aria-label="Close Notes">
          <X size={20} />
        </button>
        <div className={styles.topbarTitle}>
          <strong>Notes</strong>
          <small data-state={saveState}>{saveState === "saving" ? "Saving…" : saveState === "offline" ? "Saved offline" : "Synced"}</small>
        </div>
        <div className={styles.topbarActions}>
          {device === "phone" && !phoneListOpen && (
            <button type="button" onClick={() => setPhoneListOpen(true)} aria-label="Show notes"><List size={19} /></button>
          )}
          <button type="button" className={styles.newButton} onClick={createNote} disabled={recording}>
            {device === "ipad" ? <Plus size={18} /> : <Mic size={17} />}
            <span>{device === "ipad" ? "New" : "Record"}</span>
          </button>
        </div>
      </header>

      <div className={styles.body} data-list={showList}>
        <aside className={styles.noteList}>
          <div className={styles.listHeader}>
            <div>
              <strong>{isIpad ? "Notebooks" : "Recordings"}</strong>
              <small>{notes.length} {notes.length === 1 ? "note" : "notes"}</small>
            </div>
            {device === "phone" && selectedNote && (
              <button type="button" onClick={() => setPhoneListOpen(false)} aria-label="Back to note"><ArrowLeft size={18} /></button>
            )}
          </div>

          {!isIpad && (
            <label className={styles.searchBox}>
              <Search size={16} aria-hidden="true" />
              <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search transcripts" />
            </label>
          )}

          <div className={styles.noteItems}>
            {loading && <div className={styles.emptyList}>Loading notes…</div>}
            {!loading && filteredNotes.length === 0 && (
              <div className={styles.emptyList}>{isIpad ? "Tap New and start writing." : "Tap Record to make a voice note."}</div>
            )}
            {filteredNotes.map((note) => (
              <button
                key={note.id}
                type="button"
                data-active={note.id === selectedId}
                onClick={() => {
                  setSelectedId(note.id);
                  setPhoneListOpen(false);
                }}
              >
                <span className={styles.noteTypeIcon}>{note.mode === "handwriting" ? <NotebookPen size={18} /> : <FileAudio size={18} />}</span>
                <span className={styles.noteItemCopy}>
                  <strong>{note.title}</strong>
                  <small>{note.mode === "voice" && note.audio ? durationLabel(note.audio.durationMs) : note.mode === "handwriting" ? `${note.ink?.pages.length ?? 1} page${(note.ink?.pages.length ?? 1) === 1 ? "" : "s"}` : "Ready to record"}</small>
                </span>
                <span className={styles.noteItemTime}>{note.pinned && <Pin size={11} />} {noteTimestamp(note.updatedAt)}</span>
              </button>
            ))}
          </div>
        </aside>

        <main className={styles.editor} data-visible={!showList || device !== "phone"}>
          {!selectedNote ? (
            <div className={styles.emptyEditor}>
              {isIpad ? <NotebookPen size={34} /> : <Mic size={34} />}
              <strong>{isIpad ? "New notebook" : "Ready when you are"}</strong>
              <p>{isIpad ? "Apple Pencil is the input. Your finger stays for navigation." : "Record a thought, lecture recap, idea, or reminder."}</p>
              <button type="button" onClick={createNote}>{isIpad ? <Plus size={18} /> : <Mic size={18} />} {isIpad ? "New note" : "Start recording"}</button>
            </div>
          ) : (
            <>
              <div className={styles.editorHeader}>
                <div className={styles.editorIdentity}>
                  <span>{selectedNote.mode === "handwriting" ? <NotebookPen size={19} /> : <FileAudio size={19} />}</span>
                  <div><strong>{selectedNote.title}</strong><small>{noteTimestamp(selectedNote.updatedAt)}</small></div>
                </div>
                <div className={styles.editorActions}>
                  <button type="button" data-active={selectedNote.pinned} onClick={togglePin} aria-label={selectedNote.pinned ? "Unpin note" : "Pin note"}><Pin size={17} /></button>
                  <button type="button" onClick={() => void openLinkPicker()} aria-label="Link note"><Link2 size={17} /></button>
                  <button type="button" onClick={() => void removeSelectedNote()} aria-label="Delete note"><Trash2 size={17} /></button>
                </div>
                {linkPickerOpen && <LinkPicker note={selectedNote} options={linkOptions} onToggle={toggleLink} onClose={() => setLinkPickerOpen(false)} />}
              </div>

              {selectedNote.links.length > 0 && (
                <div className={styles.linkChips}>
                  {selectedNote.links.map((link) => <span key={`${link.kind}:${link.id}`}><Link2 size={12} /> {link.label}</span>)}
                </div>
              )}

              {selectedNote.mode === "handwriting" ? (
                <div className={styles.handwritingArea} data-readonly={!isIpad}>
                  {isIpad && (
                    <div className={styles.pencilToolbar}>
                      <div className={styles.toolGroup}>
                        <button type="button" data-active={tool === "pen"} onClick={() => setTool("pen")} aria-label="Pen"><PenLine size={18} /></button>
                        <button type="button" data-active={tool === "highlighter"} onClick={() => setTool("highlighter")} aria-label="Highlighter"><Highlighter size={18} /></button>
                        <button type="button" data-active={tool === "eraser"} onClick={() => setTool("eraser")} aria-label="Eraser"><Eraser size={18} /></button>
                      </div>
                      <div className={styles.toolGroup}>
                        <button type="button" onClick={undoInk} disabled={!currentPage?.strokes.length} aria-label="Undo"><Undo2 size={18} /></button>
                        <button type="button" onClick={redoInk} disabled={redoStrokes.length === 0} aria-label="Redo"><Redo2 size={18} /></button>
                      </div>
                      <div className={styles.pageControls}>
                        <button type="button" onClick={() => setPageIndex((index) => Math.max(0, index - 1))} disabled={pageIndex === 0}><ChevronLeft size={17} /></button>
                        <span>{pageIndex + 1} / {pageCount}</span>
                        <button type="button" onClick={() => setPageIndex((index) => Math.min(pageCount - 1, index + 1))} disabled={pageIndex >= pageCount - 1}><ChevronRight size={17} /></button>
                        <button type="button" onClick={addPage} aria-label="Add page"><Plus size={17} /></button>
                      </div>
                    </div>
                  )}
                  <div className={styles.paperViewport}>
                    <div className={styles.paper}>
                      <InkCanvas note={selectedNote} pageIndex={pageIndex} tool={tool} readOnly={!isIpad} onCommit={commitInk} />
                    </div>
                  </div>
                  {!isIpad && <div className={styles.readOnlyHint}>Open this note on iPad to write with Apple Pencil.</div>}
                </div>
              ) : isIpad ? (
                <div className={styles.voicePlayback}>
                  <div className={styles.voiceGlyph}><FileAudio size={34} /></div>
                  <strong>{selectedNote.audio ? durationLabel(selectedNote.audio.durationMs) : "Voice note"}</strong>
                  {audioUrl && <audio className={styles.audioPlayer} controls src={audioUrl} />}
                  <div className={styles.transcriptCard}>
                    <span>Transcript</span>
                    <p>{selectedNote.transcript || "No transcript was captured for this recording."}</p>
                  </div>
                  <button type="button" className={styles.primaryAction} onClick={() => {
                    const note = createHandwritingNote();
                    setSelectedId(note.id);
                    persist(note);
                  }}><NotebookPen size={18} /> New handwritten note</button>
                </div>
              ) : (
                <div className={styles.voiceWorkspace}>
                  {recording && recordingId === selectedNote.id ? (
                    <div className={styles.liveRecording}>
                      <div className={styles.recordingStatus}><span className={styles.recordingDot} /> Recording <strong>{durationLabel(elapsedMs)}</strong></div>
                      <div className={styles.waveMeter} aria-hidden="true">
                        {Array.from({ length: 22 }, (_, index) => (
                          <i key={index} style={{ height: `${Math.max(12, 18 + audioLevel * 58 * (0.45 + ((index * 7) % 10) / 16))}%` }} />
                        ))}
                      </div>
                      <button type="button" className={styles.stopButton} onClick={stopRecording}><Square size={19} fill="currentColor" /> Stop</button>
                      <div className={styles.liveTranscript}>
                        <span>Live transcript</span>
                        <p>{selectedNote.transcript || (speechAvailable ? "Listening…" : "Recording audio. Live transcription is not available in this browser.")}</p>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className={styles.voiceHero}>
                        <button type="button" className={styles.recordButton} onClick={() => void startRecording()} disabled={recording} aria-label="Start new voice note"><Mic size={30} /></button>
                        <div><strong>{selectedNote.audio ? durationLabel(selectedNote.audio.durationMs) : "Voice note"}</strong><small>{selectedNote.audio ? "Recording saved" : "Tap record to start a new memo"}</small></div>
                      </div>
                      {audioUrl && <audio className={styles.audioPlayer} controls src={audioUrl} />}
                      <div className={styles.transcriptCard}>
                        <span>Transcript</span>
                        <p>{selectedNote.transcript || "Your live transcript will appear here while you record."}</p>
                      </div>
                    </>
                  )}
                </div>
              )}
            </>
          )}
        </main>
      </div>
    </section>
  );
}
