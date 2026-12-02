"use client";

import type { Editor } from "@tiptap/react";
import { useEffect, useRef, useState, type ReactNode } from "react";

export function DocumentMenu({ label, children }: { label: string; children: ReactNode }) {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const close = (event: PointerEvent | KeyboardEvent) => {
      if (event instanceof KeyboardEvent && event.key !== "Tab") return;
      if (ref.current && !ref.current.contains(event.target as Node)) ref.current.open = false;
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keyup", close);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keyup", close);
    };
  }, []);
  return <details className="doc-menu" ref={ref} onKeyDown={event => {
    if (event.key === "Escape" && ref.current) {
      ref.current.open = false;
      ref.current.querySelector("summary")?.focus();
    }
  }}><summary>{label}</summary><div className="doc-menu-popover" onMouseDown={event => event.preventDefault()} onClick={() => { if (ref.current) ref.current.open = false; }}>{children}</div></details>;
}

export function downloadDocument(editor: Editor, title: string, format: "html" | "txt") {
  let content = editor.getText({ blockSeparator: "\n" });
  if (format === "html") {
    const page = document.implementation.createHTMLDocument(title);
    page.documentElement.lang = "en";
    const meta = page.createElement("meta");
    meta.setAttribute("charset", "utf-8");
    page.head.prepend(meta);
    page.body.innerHTML = editor.getHTML();
    const style = page.createElement("style");
    style.textContent = "body{max-width:48rem;margin:3rem auto;padding:0 1rem;font:11pt/1.6 Arial,sans-serif}td,th{border:1px solid #888;padding:.5em}table{border-collapse:collapse}ul[data-type=taskList]{list-style:none}li[data-type=taskItem]>div{display:inline-block}li[data-type=taskItem] p{margin:.25em}";
    page.head.append(style);
    content = "<!doctype html>\n" + page.documentElement.outerHTML;
  }
  const url = URL.createObjectURL(new Blob([content], { type: format === "html" ? "text/html;charset=utf-8" : "text/plain;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = (title.trim() || "Untitled document").replace(/[\\/:*?"<>|]/g, "-") + "." + format;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Combine adjacent text with different marks, without matching across blocks or inline atoms. */
function matches(editor: Editor, query: string) {
  const ranges: { from: number; to: number }[] = [];
  if (!query) return ranges;
  const expression = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi");
  editor.state.doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    let text = "";
    let start = pos + 1;
    const scan = () => {
      for (const match of text.matchAll(expression)) {
        ranges.push({ from: start + match.index, to: start + match.index + match[0].length });
      }
      text = "";
    };
    node.forEach((child, offset) => {
      if (child.isText) {
        if (!text) start = pos + 1 + offset;
        text += child.text;
      } else scan();
    });
    scan();
    return false;
  });
  return ranges;
}

export function FindDocument({ editor, close }: { editor: Editor; close(): void }) {
  const [query, setQuery] = useState("");
  const [replacement, setReplacement] = useState("");
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { input.current?.focus(); }, []);
  const ranges = matches(editor, query);
  function findNext() {
    const next = ranges.find(range => range.from >= editor.state.selection.to) ?? ranges[0];
    if (next) editor.chain().setTextSelection(next).scrollIntoView().run();
  }
  return <div className="doc-find" role="search" aria-label="Find and replace" onKeyDown={event => {
    if (event.key === "Escape") close();
  }}>
    <input ref={input} aria-label="Find text" placeholder="Find" value={query} onChange={e => setQuery(e.target.value)} onKeyDown={e => {
      if (e.key === "Enter") { e.preventDefault(); findNext(); }
    }} />
    <span role="status">{query && `${ranges.length} match${ranges.length === 1 ? "" : "es"}`}</span>
    <button type="button" disabled={!ranges.length} onClick={findNext}>Next</button>
    <input aria-label="Replacement text" placeholder="Replace with" value={replacement} onChange={e => setReplacement(e.target.value)} />
    <button type="button" disabled={!ranges.length} onClick={() => {
      const tr = editor.state.tr;
      for (const range of [...ranges].reverse()) tr.insertText(replacement, range.from, range.to);
      editor.view.dispatch(tr);
    }}>Replace all</button>
    <button type="button" onClick={close}>Done</button>
  </div>;
}

export function LinkForm({ editor, close }: { editor: Editor; close(): void }) {
  const [href, setHref] = useState<string>(editor.getAttributes("link").href ?? "");
  const [error, setError] = useState("");
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { ref.current?.focus(); }, []);
  return <form className="doc-find" aria-label="Insert link" onKeyDown={e => { if (e.key === "Escape") close(); }} onSubmit={event => {
    event.preventDefault();
    const input = href.trim();
    const url = /^[\w+.-]+:/.test(input) ? input : "https://" + input;
    try { if (!["https:", "http:", "mailto:", "tel:"].includes(new URL(url).protocol)) throw new Error(); }
    catch { setError("Enter a web address, email link or phone link."); return; }
    if (!input) return;
    const chain = editor.chain().focus().extendMarkRange("link");
    if (editor.state.selection.empty && !editor.isActive("link")) {
      chain.insertContent({ type: "text", text: input, marks: [{ type: "link", attrs: { href: url } }] }).run();
    } else chain.setLink({ href: url }).run();
    close();
  }}>
    <input ref={ref} aria-label="Link address" placeholder="Paste a link" value={href} onChange={e => setHref(e.target.value)} required />
    <button type="submit">Apply</button>
    {editor.isActive("link") && <button type="button" onClick={() => { editor.chain().focus().extendMarkRange("link").unsetLink().run(); close(); }}>Remove link</button>}
    <button type="button" onClick={close}>Cancel</button>{error && <span role="alert">{error}</span>}
  </form>;
}
