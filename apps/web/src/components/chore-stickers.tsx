"use client";

/**
 * Stickers for chores: the list, one sticker with its code, and the page to print, in one sheet.
 * Opened from a chore's hold menu (that chore) or from the bottom of Chores (all of them). What a
 * sticker opens is worker/chore-sticker-page.ts.
 */
import { ChevronLeft, ChevronRight, Copy, Plus, Printer, QrCode } from "lucide-react";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ModalSheet } from "@/components/modal-sheet";
import { askStickers, stickerUrl, type StickerAnswer } from "@/lib/suite/chore-stickers-client";
import type { ChoreSticker } from "@/lib/suite/chore-stickers";
import { QR_QUIET, qrCode, qrPath } from "@/lib/suite/qr-code";
import { makeStickerPages } from "@/lib/suite/sticker-paper";

export interface StickerChoice { key: string; title: string }
type Screen = { name: "list" } | { name: "one"; id: string } | { name: "print"; id?: string } | { name: "off"; id: string };

export function ChoreStickers({ make, chores, onClose }: {
  /** The chore to make one for, or null for the list. */
  make: string | null;
  /** What a sticker can be made for now. */
  chores: StickerChoice[];
  onClose(): void;
}) {
  const [stickers, setStickers] = useState<ChoreSticker[] | null>(null);
  const [screen, setScreen] = useState<Screen>({ name: "list" });
  const [problem, setProblem] = useState<string | null>(null);
  /** It opens by asking. */
  const [busy, setBusy] = useState(true);
  const open = useRef(true);

  function load(change?: Parameters<typeof askStickers>[0], next?: (answer: StickerAnswer) => Screen): Promise<void> {
    return askStickers(change).then((answer) => {
      if (!open.current) return;
      setStickers(answer.stickers);
      if (next) setScreen(next(answer));
    }, (error: Error) => {
      if (open.current) setProblem(error.message);
    }).finally(() => { if (open.current) setBusy(false); });
  }
  function ask(...request: Parameters<typeof load>) {
    setBusy(true);
    setProblem(null);
    void load(...request);
  }
  const making = (chore: string) => [{ action: "make" as const, chore }, (answer: StickerAnswer): Screen => ({ name: "one", id: answer.id! })] as const;
  const makeFor = (chore: string) => ask(...making(chore));
  const start = useEffectEvent(() => { void (make ? load(...making(make)) : load()); });
  useEffect(() => {
    open.current = true;
    start();
    return () => { open.current = false; };
  }, []);

  // Each screen starts at its top, and the keyboard stays in the sheet when the button it pressed is gone.
  const top = useRef<HTMLSpanElement>(null);
  const shown = `${screen.name} ${"id" in screen ? screen.id : ""}`;
  const first = useRef(shown);
  useEffect(() => {
    if (first.current === shown) return;
    first.current = shown;
    const dialog = top.current?.closest("dialog");
    dialog?.focus({ preventScroll: true });
    dialog?.scrollTo(0, 0);
  }, [shown]);

  const sticker = "id" in screen ? stickers?.find((item) => item.id === screen.id) : undefined;
  const list = () => { setProblem(null); setScreen({ name: "list" }); };
  const back = <button type="button" className="lifeos-back-link" onClick={list}><ChevronLeft size={18} aria-hidden="true" />Stickers</button>;
  const alert = problem && <p className="chore-board_message" role="alert">{problem}</p>;

  function content() {
    if (!stickers) {
      return <>
        <h2>{make ? "Make a sticker" : "Stickers"}</h2>
        {problem && !busy ? <>{alert}<button type="button" className="lifeos-action button-primary" onClick={() => make ? makeFor(make) : ask()}>Try again</button></>
          : <div className="suite-skeleton" role="status" aria-label="Loading stickers"><span /><span /></div>}
      </>;
    }
    if (screen.name === "print") {
      return <>{back}<h2>Print</h2><PrintStickers stickers={stickers.filter((item) => !item.removed)} only={screen.id} /></>;
    }
    if (screen.name === "off" && sticker) {
      return <>
        <h2>Turn off this sticker?</h2>
        <p>Scanning it will do nothing, for everyone. To have one for {sticker.title} again, you make a new one and replace it.</p>
        {alert}
        <div className="chore-form_actions">
          <button type="button" className="lifeos-action" disabled={busy} onClick={() => setScreen({ name: "one", id: sticker.id })}>Keep it</button>
          <button type="button" className="lifeos-action sticker-off" disabled={busy} onClick={() => ask({ action: "off", id: sticker.id }, () => ({ name: "list" }))}>{busy ? "Turning off…" : "Turn off"}</button>
        </div>
      </>;
    }
    if (screen.name === "one" && sticker) {
      return <>{back}<OneSticker key={sticker.id} sticker={sticker} onPrint={() => setScreen({ name: "print", id: sticker.id })} onOff={() => setScreen({ name: "off", id: sticker.id })} /></>;
    }
    const without = chores.filter(({ key }) => !stickers.some((item) => item.chore === key));
    return <>
      <h2>Stickers</h2>
      <p>Put one where the chore happens. Scan it when you’re done, and it’s done for everyone.</p>
      {alert}
      {stickers.length > 0 && <>
        <nav className="simple-list simple-links" aria-label="Your stickers">
          {stickers.map((item) => (
            <button type="button" key={item.id} onClick={() => setScreen({ name: "one", id: item.id })}>
              <span>{item.title}{item.removed && <small>This chore was removed</small>}</span><ChevronRight size={17} aria-hidden="true" />
            </button>
          ))}
        </nav>
        {stickers.some((item) => !item.removed) && <button type="button" className="lifeos-action button-primary" onClick={() => setScreen({ name: "print" })}><Printer size={17} aria-hidden="true" />Print</button>}
      </>}
      {without.length > 0 && <section className="simple-group" aria-label="Make a sticker for">
        <h3>Make one for</h3>
        <div className="simple-list simple-links">
          {without.map(({ key, title }) => <button type="button" key={key} disabled={busy} onClick={() => makeFor(key)}><span>{title}</span><Plus size={18} aria-hidden="true" /></button>)}
        </div>
      </section>}
    </>;
  }

  return <ModalSheet label="Chore stickers" className="chore-stickers" onClose={onClose} calm><span ref={top} hidden />{content()}</ModalSheet>;
}

function OneSticker({ sticker, onPrint, onOff }: { sticker: ChoreSticker; onPrint(): void; onOff(): void }) {
  const [copied, setCopied] = useState<"" | "yes" | "no">("");
  const url = stickerUrl(sticker);
  const off = <button type="button" className="sticker-turn-off" onClick={onOff}>Turn off</button>;
  if (sticker.removed) return <><h2>{sticker.title}</h2><p>This chore was removed from Pod, so its sticker does nothing. It can come down.</p>{off}</>;
  const modules = qrCode(url);
  const size = modules.length + QR_QUIET * 2;
  async function copy() {
    try { await navigator.clipboard.writeText(url); setCopied("yes"); } catch { setCopied("no"); }
  }
  return <>
    <h2>{sticker.title}</h2>
    <svg className="sticker-code" viewBox={`0 0 ${size} ${size}`} shapeRendering="crispEdges" role="img" aria-label={`Code for ${sticker.title}`}><path d={qrPath(modules)} /></svg>
    <div className="chore-form_actions">
      <button type="button" className="lifeos-action" onClick={() => void copy()}><Copy size={17} aria-hidden="true" /><span aria-live="polite">{copied === "yes" ? "Copied" : "Copy link"}</span></button>
      <button type="button" className="lifeos-action button-primary" onClick={onPrint}><Printer size={17} aria-hidden="true" />Print</button>
    </div>
    {copied === "no" && <input className="lifeos-field" aria-label="Sticker link" readOnly value={url} onFocus={(event) => event.currentTarget.select()} />}
    <div className="simple-list">
      <details className="simple-person">
        <summary><strong>Use an NFC sticker instead</strong><ChevronRight size={17} aria-hidden="true" /></summary>
        <ol className="sticker-steps">
          <li>Get blank NTAG213 stickers. For a metal can, get ones made for metal.</li>
          <li>Tap Copy link here, then open NFC Tools, a free app from the App Store.</li>
          <li>Tap Write, Add a record, then URL / URI. Paste the link and tap OK.</li>
          <li>Tap Write and hold the top of your iPhone on the sticker until it says done.</li>
          <li>To use it, wake your iPhone, touch its top to the sticker and tap the banner.</li>
        </ol>
      </details>
    </div>
    {off}
  </>;
}

/** Printing does nothing in an app on the Home Screen, but its share sheet has Print. */
const sharesToPrint = (files: File[]) => document.documentElement.dataset.lifeosStandalone === "true" && matchMedia("(pointer: coarse)").matches
  && navigator.canShare?.({ files }) === true;

function PrintStickers({ stickers, only }: { stickers: ChoreSticker[]; only?: string }) {
  const [chosen, setChosen] = useState<ReadonlySet<string>>(() => new Set(stickers.filter((item) => !only || item.id === only).map((item) => item.id)));
  const [pages, setPages] = useState<Array<{ file: File; url: string }>>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const paper = useRef<HTMLDivElement>(null);
  const picked = stickers.filter((item) => chosen.has(item.id));
  const drawn = JSON.stringify(picked.map((item) => ({ title: item.title, url: stickerUrl(item) })));

  useEffect(() => {
    let current = true;
    let urls: string[] = [];
    makeStickerPages(JSON.parse(drawn)).then((files) => {
      if (!current) return;
      const made = files.map((file) => ({ file, url: URL.createObjectURL(file) }));
      urls = made.map(({ url }) => url);
      setPages(made);
    }, (error: Error) => { if (current) setProblem(error.message); });
    return () => { current = false; urls.forEach((url) => URL.revokeObjectURL(url)); };
  }, [drawn]);

  const files = pages.map(({ file }) => file);
  const share = files.length > 0 && sharesToPrint(files);
  async function print() {
    setProblem(null);
    if (share) {
      await navigator.share({ files }).catch((error: Error) => { if (error.name !== "AbortError") setProblem("The share sheet couldn’t open. Try again."); });
      return;
    }
    await Promise.all([...paper.current?.querySelectorAll("img") ?? []].map((image) => image.decode().catch(() => undefined)));
    window.print();
  }
  function toggle(id: string) {
    const next = new Set(chosen);
    if (!next.delete(id)) next.add(id);
    setChosen(next);
  }

  return <>
    {/* eslint-disable-next-line @next/next/no-img-element -- made on this device */}
    {pages.length > 0 && <div className="sticker-preview">{pages.map(({ url }, index) => <img key={url} src={url} alt={`Page ${index + 1} of ${pages.length}`} />)}</div>}
    <p>{share ? "Choose Print in the share sheet, or send the page to someone with a printer." : "Print at full size and cut along the lines."} Clear tape over it keeps it dry.</p>
    {problem && <p className="chore-board_message" role="alert">{problem}</p>}
    <button type="button" className="lifeos-action button-primary" disabled={!pages.length} onClick={() => void print()}><Printer size={17} aria-hidden="true" />{share ? "Share to print" : "Print"}</button>
    {stickers.length > 1 && <div className="simple-choices" role="group" aria-label="Stickers to print">
      {stickers.map((item) => <button type="button" key={item.id} aria-pressed={chosen.has(item.id)} onClick={() => toggle(item.id)}>{item.title}</button>)}
    </div>}
    {/* eslint-disable-next-line @next/next/no-img-element -- made on this device */}
    {createPortal(<div ref={paper} className="sticker-paper" aria-hidden="true">{pages.map(({ url }) => <img key={url} src={url} alt="" />)}</div>, document.body)}
  </>;
}

/** The quiet way in, at the end of Chores. */
export function StickersLink({ onOpen }: { onOpen(): void }) {
  return <nav className="simple-list simple-links" aria-label="Stickers">
    <button type="button" onClick={onOpen}><QrCode size={18} aria-hidden="true" /><span>Stickers</span><ChevronRight size={17} aria-hidden="true" /></button>
  </nav>;
}
