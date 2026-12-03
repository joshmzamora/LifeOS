"use client";

import { EditorContent, useEditor, type Editor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Collaboration from "@tiptap/extension-collaboration";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import { TextStyleKit } from "@tiptap/extension-text-style";
import TextAlign from "@tiptap/extension-text-align";
import Highlight from "@tiptap/extension-highlight";
import { TableKit } from "@tiptap/extension-table";
import {
  AlignCenter, AlignLeft, AlignRight, Bold, CheckCheck, CloudCheck, CloudUpload, FileText, Highlighter,
  Italic, Link2, List, ListChecks, ListOrdered, Printer, Redo2, RemoveFormatting, Underline, Undo2, type LucideIcon,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { Task } from "@lifeos/core";
import { profileLocalStorage } from "@/lib/storage/profile-storage";
import { loadAcademicWorkspace } from "@/lib/academics/academic-workspace";
import { readCustomTodoCourses } from "@/lib/todos/simple-todo-persistence";
import { documentTaskSections } from "@/lib/todos/todo-document-import";
import { type DocumentSession, openTodoDocument } from "@/lib/todos/todo-document-session";
import { DocumentMenu, downloadDocument, FindDocument, LinkForm } from "./todo-document-tools";

const fontSizes = [8, 9, 10, 11, 12, 14, 16, 18, 24, 30, 36, 48, 60, 72];
const fonts = ["Arial", "Georgia", "Times New Roman", "Verdana", "Courier New"];
type Panel = "find" | "link" | null;

function Tool({ icon: Icon, label, active, disabled, onClick }: {
  icon: LucideIcon; label: string; active?: boolean; disabled?: boolean; onClick(): void;
}) {
  return <button type="button" className="doc-tool" aria-label={label} title={label} aria-pressed={active} disabled={disabled}
    onMouseDown={event => event.preventDefault()} onClick={onClick}><Icon size={17} aria-hidden="true" /></button>;
}

function FormatBar({ editor, showLink }: { editor: Editor; showLink(): void }) {
  const run = () => editor.chain().focus();
  const level = editor.isActive("heading") ? editor.getAttributes("heading").level : 0;
  const style = editor.getAttributes("textStyle");
  return <div className="doc-toolbar" role="toolbar" aria-label="Document formatting">
    <Tool icon={Undo2} label="Undo" disabled={!editor.can().undo()} onClick={() => run().undo().run()} />
    <Tool icon={Redo2} label="Redo" disabled={!editor.can().redo()} onClick={() => run().redo().run()} />
    <Tool icon={Printer} label="Print" onClick={() => window.print()} />
    <i />
    <select aria-label="Paragraph style" value={level} onChange={e => {
      const value = Number(e.target.value);
      if (value) run().setHeading({ level: value as 1 | 2 | 3 | 4 }).run();
      else run().setParagraph().run();
    }}><option value="0">Normal text</option>{[1,2,3,4].map(n => <option key={n} value={n}>Heading {n}</option>)}</select>
    <select aria-label="Font" value={style.fontFamily ?? "Arial"} onChange={e => run().setFontFamily(e.target.value).run()}>
      {fonts.map(font => <option key={font}>{font}</option>)}</select>
    <select aria-label="Font size" value={style.fontSize ?? "11pt"} onChange={e => run().setFontSize(e.target.value).run()}>
      {fontSizes.map(n => <option key={n} value={n + "pt"}>{n}</option>)}</select>
    <i />
    <Tool icon={Bold} label="Bold" active={editor.isActive("bold")} onClick={() => run().toggleBold().run()} />
    <Tool icon={Italic} label="Italic" active={editor.isActive("italic")} onClick={() => run().toggleItalic().run()} />
    <Tool icon={Underline} label="Underline" active={editor.isActive("underline")} onClick={() => run().toggleUnderline().run()} />
    <label className="doc-color" title="Text color"><span aria-hidden="true" style={{ borderColor: style.color ?? "currentColor" }}>A</span>
      <input type="color" aria-label="Text color" value={/^#[\da-f]{6}$/i.test(style.color ?? "") ? style.color : "#222222"} onChange={e => run().setColor(e.target.value).run()} /></label>
    <Tool icon={Highlighter} label="Highlight" active={editor.isActive("highlight")} onClick={() => run().toggleHighlight().run()} />
    <Tool icon={Link2} label="Insert link" active={editor.isActive("link")} onClick={showLink} />
    <i />
    <Tool icon={AlignLeft} label="Align left" active={editor.isActive({ textAlign: "left" })} onClick={() => run().setTextAlign("left").run()} />
    <Tool icon={AlignCenter} label="Align center" active={editor.isActive({ textAlign: "center" })} onClick={() => run().setTextAlign("center").run()} />
    <Tool icon={AlignRight} label="Align right" active={editor.isActive({ textAlign: "right" })} onClick={() => run().setTextAlign("right").run()} />
    <i />
    <Tool icon={ListChecks} label="Checklist" active={editor.isActive("taskList")} onClick={() => run().toggleTaskList().run()} />
    <Tool icon={List} label="Bulleted list" active={editor.isActive("bulletList")} onClick={() => run().toggleBulletList().run()} />
    <Tool icon={ListOrdered} label="Numbered list" active={editor.isActive("orderedList")} onClick={() => run().toggleOrderedList().run()} />
    <Tool icon={RemoveFormatting} label="Clear formatting" onClick={() => run().unsetAllMarks().clearNodes().run()} />
  </div>;
}

function DocumentPage({ session, openTasks }: { session: DocumentSession; openTasks(): void }) {
  const status = useSyncExternalStore(session.subscribe, session.getStatus, session.getStatus);
  const meta = session.doc.getMap<string>("meta");
  const observeTitle = useMemo(() => (notify: () => void) => {
    meta.observe(notify);
    return () => meta.unobserve(notify);
  }, [meta]);
  const title = useSyncExternalStore(observeTitle, () => meta.get("title") ?? "To Do", () => "To Do");
  const titleInput = useRef<HTMLInputElement>(null);
  const [panel, setPanel] = useState<Panel>(null);
  const [outline, setOutline] = useState(false);
  const [count, setCount] = useState(false);
  const editor = useEditor({
    immediatelyRender: false, shouldRerenderOnTransaction: true,
    extensions: [
      StarterKit.configure({ undoRedo: false, heading: { levels: [1,2,3,4] }, link: { openOnClick: false, defaultProtocol: "https" } }),
      Collaboration.configure({ document: session.doc, field: "body" }),
      TaskList, TaskItem.configure({ nested: true }), TextStyleKit,
      TextAlign.configure({ types: ["heading", "paragraph"] }), Highlight, TableKit,
    ],
    editorProps: { attributes: { class: "doc-body", role: "textbox", "aria-multiline": "true", "aria-label": "Document body", spellcheck: "true" } },
  }, [session]);

  useEffect(() => {
    if (!editor) return;
    const focus = () => editor.commands.focus("end");
    const keyboard = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || !(event.target instanceof HTMLElement)
        || !event.target.closest(".todo-doc")) return;
      const key = event.key.toLowerCase();
      if (!["f", "h", "k", "s"].includes(key)) return;
      event.preventDefault();
      if (key === "s") session.refresh();
      else setPanel(key === "k" ? "link" : "find");
    };
    window.addEventListener("lifeos:focus-todo-composer", focus);
    window.addEventListener("keydown", keyboard);
    return () => {
      window.removeEventListener("lifeos:focus-todo-composer", focus);
      window.removeEventListener("keydown", keyboard);
    };
  }, [editor, session]);

  const doc = editor?.state.doc;
  const headings = useMemo(() => {
    const items: { text: string; pos: number; level: number }[] = [];
    if (outline) doc?.descendants((node, pos) => {
      if (node.type.name === "heading" && node.textContent) items.push({ text: node.textContent, pos: pos + 1, level: node.attrs.level });
    });
    return items;
  }, [doc, outline]);
  const words = useMemo(() => count ? (doc?.textBetween(0, doc.content.size, " ").match(/\S+/g)?.length ?? 0) : 0, [doc, count]);

  if (!editor) return <p role="status">Opening document…</p>;
  const run = () => editor.chain().focus();
  const closePanel = () => { setPanel(null); editor.commands.focus(); };
  return <section className="view todo-doc" aria-label="To Do document">
    <header className="doc-chrome">
      <div className="doc-heading">
        <span className="doc-file-icon" aria-hidden="true"><FileText size={23} /></span>
        <input ref={titleInput} className="doc-title" aria-label="Document title" value={title} placeholder="Untitled document" maxLength={180}
          onChange={e => meta.set("title", e.target.value)} onBlur={() => { if (!title.trim()) meta.set("title", "Untitled document"); }}
          onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); editor.commands.focus(); } }} />
        <button className="doc-save" type="button" onClick={session.refresh} title="Check document sync" aria-label={`Document sync: ${status}`}>
          {status === "Saved" ? <CloudCheck size={17} /> : <CloudUpload size={17} />}<span role="status">{status}</span>
        </button>
      </div>
      <nav className="doc-menus" aria-label="Document menus">
        <DocumentMenu label="File">
          <button onClick={() => { titleInput.current?.focus(); titleInput.current?.select(); }}>Rename</button>
          <button onClick={() => downloadDocument(editor, title, "html")}>Download as HTML</button>
          <button onClick={() => downloadDocument(editor, title, "txt")}>Download as text</button>
          <button onClick={() => window.print()}>Print</button>
          <button onClick={openTasks}>Open task lists</button>
        </DocumentMenu>
        <DocumentMenu label="Edit">
          <button disabled={!editor.can().undo()} onClick={() => run().undo().run()}>Undo</button>
          <button disabled={!editor.can().redo()} onClick={() => run().redo().run()}>Redo</button>
          <button onClick={() => run().selectAll().run()}>Select all</button>
          <button onClick={() => setPanel("find")}>Find and replace</button>
        </DocumentMenu>
        <DocumentMenu label="View">
          <button onClick={() => setOutline(!outline)}>{outline ? "Hide" : "Show"} document outline</button>
          <button onClick={() => setCount(!count)}>{count ? "Hide" : "Show"} word count</button>
        </DocumentMenu>
        <DocumentMenu label="Insert">
          <button onClick={() => setPanel("link")}>Link</button>
          <button onClick={() => run().toggleTaskList().run()}>Checklist</button>
          <button onClick={() => run().setHorizontalRule().run()}>Horizontal line</button>
          <button onClick={() => run().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()}>Table (3 × 3)</button>
          {editor.isActive("table") && <>
            <button onClick={() => run().addRowAfter().run()}>Add row below</button>
            <button onClick={() => run().addColumnAfter().run()}>Add column after</button>
            <button onClick={() => run().deleteRow().run()}>Delete row</button>
            <button onClick={() => run().deleteColumn().run()}>Delete column</button>
            <button onClick={() => run().deleteTable().run()}>Delete table</button>
          </>}
        </DocumentMenu>
        <DocumentMenu label="Format">
          <button onClick={() => run().toggleStrike().run()}>Strikethrough</button>
          <button onClick={() => run().toggleBlockquote().run()}>Block quote</button>
          <button onClick={() => run().setTextAlign("justify").run()}>Justify</button>
          <button onClick={() => run().unsetAllMarks().clearNodes().run()}>Clear formatting</button>
        </DocumentMenu>
      </nav>
      <FormatBar editor={editor} showLink={() => setPanel("link")} />
      {panel === "find" && <FindDocument editor={editor} close={closePanel} />}
      {panel === "link" && <LinkForm editor={editor} close={closePanel} />}
    </header>
    <div className="doc-desk">
      {outline && <aside className="doc-outline" aria-label="Document outline"><h2>Document outline</h2>
        {headings.length ? headings.map(h => <button key={h.pos} data-level={h.level} onClick={() => run().setTextSelection(h.pos).scrollIntoView().run()}>{h.text}</button>) : <p>Add a heading to see it here.</p>}
      </aside>}
      <article className="doc-paper"><EditorContent editor={editor} /></article>
    </div>
    {count && <output className="doc-count"><CheckCheck size={14} aria-hidden="true" /> {words} {words === 1 ? "word" : "words"}</output>}
  </section>;
}

export function TodoDocumentEditor({ openTasks, originalTasks }: { openTasks(): void; originalTasks?: Task[] }) {
  const [session, setSession] = useState<DocumentSession | null>(null);
  useEffect(() => {
    const next = openTodoDocument();
    let active = true;
    void next.ready.then(() => { if (active) setSession(next); });
    return () => { active = false; };
  }, []);
  useEffect(() => {
    if (!session || !originalTasks?.length) return;
    session.offerTaskLists(() => {
      const storage = profileLocalStorage();
      const courses = [...loadAcademicWorkspace(storage).courses, ...readCustomTodoCourses(storage)];
      return documentTaskSections(originalTasks, courses);
    });
  }, [session, originalTasks]);
  return session ? <DocumentPage session={session} openTasks={openTasks} /> : <p role="status">Opening document…</p>;
}
