/**
 * What a sticker opens: one small page, made by the Worker without the app, plus the requests Pod
 * itself makes about stickers. Everything arrives in one response with no script, font or image to
 * wait for, because this opens in Safari on a phone with little signal.
 *
 * Opening the page never changes anything. Link previews, prefetching, and a tab Safari reloads a
 * week later all open it exactly as a person does, so a chore is only done by a tap on the page.
 */
import { SUITE_WORKSPACE, suiteRoute } from "../lib/storage/shared-suite";
import { STICKERS_API, STICKER_ID, STICKER_PAGE } from "../lib/suite/chore-stickers";
import { SUITE_PEOPLE, isSuitePersonId, personLabel, type SuitePersonId } from "../lib/suite/suite-model";
import { STICKERS_PATH, STICKER_SCAN_PATH, type StickerScan } from "./chore-stickers";

/** Sent with a part of the page, so a network's own login page isn't taken for an answer. */
const PART_HEADER = "x-pod-part";
const WHO_COOKIE = "pod_who";

/**
 * The one place that decides who may do what with stickers. Pod's own requests need what the shared
 * suite needs. A sticker's address needs nothing more: its id can't be guessed and reaches one chore.
 */
export function stickerAccess(request: Request): { to: "manage" } | { to: "scan"; id: string } | null {
  const { pathname } = new URL(request.url);
  if (pathname === STICKERS_API) return suiteRoute(request) ? { to: "manage" } : null;
  return { to: "scan", id: pathname.slice(STICKER_PAGE.length) };
}

/** null when the request isn't about stickers. */
export async function choreStickerResponse(request: Request, env: CloudflareEnv): Promise<Response | null> {
  const { pathname, protocol } = new URL(request.url);
  if (pathname !== STICKERS_API && !pathname.startsWith(STICKER_PAGE)) return null;
  const access = stickerAccess(request);
  if (!access) return Response.json({ error: "A valid suite profile is required." }, { status: 400 });
  const { method } = request;
  if (method !== "POST" && method !== "GET" && method !== "HEAD") return new Response(null, { status: 405 });
  // Another website can't send this type without asking first, and Pod doesn't allow it.
  if (method === "POST" && !request.headers.get("content-type")?.startsWith("application/json")) return new Response(null, { status: 415 });
  const body = method === "POST" ? await request.text() : undefined;
  if (body && body.length > 2000) return new Response(null, { status: 413 });
  const ask = (path: string) => env.LIFEOS_USERS.get(env.LIFEOS_USERS.idFromName(SUITE_WORKSPACE))
    .fetch(`https://lifeos.internal${path}`, body === undefined ? {} : { method, body });

  if (access.to === "manage") return ask(STICKERS_PATH);

  const saved = STICKER_ID.test(access.id) ? await ask(`${STICKER_SCAN_PATH}?id=${access.id}`) : Response.json({ state: "off" });
  if (!saved.ok) return new Response(null, { status: saved.status });
  const scan = await saved.json() as StickerScan;
  const chosen = body === undefined ? new RegExp(`(?:^|;\\s*)${WHO_COOKIE}=(\\w+)`).exec(request.headers.get("cookie") ?? "")?.[1] : sentBy(body);
  const who = isSuitePersonId(chosen) ? chosen : null;
  const headers = new Headers({
    "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex, nofollow",
    "x-content-type-options": "nosniff", "x-frame-options": "DENY", "referrer-policy": "same-origin",
  });
  // A cookie from the server, because Safari forgets what a page saves by itself after a week without a visit.
  if (body !== undefined && who) headers.set("set-cookie", `${WHO_COOKIE}=${who}; Path=${STICKER_PAGE}; Max-Age=34560000; HttpOnly; SameSite=Lax${protocol === "https:" ? "; Secure" : ""}`);
  const part = resultPart(scan, who, new Date());
  if (body !== undefined || request.headers.has(PART_HEADER)) {
    headers.set(PART_HEADER, "1");
    return new Response(part, { headers });
  }
  const nonce = crypto.randomUUID();
  headers.set("content-security-policy", `default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'; img-src data:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`);
  return new Response(method === "HEAD" ? null : page(part, nonce), { headers });
}

function sentBy(body: string): unknown {
  try { return (JSON.parse(body) as { who?: unknown } | null)?.who; } catch { return null; }
}

const escape = (text: string) => text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

const dallas = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", ...options });
const time = dallas({ hour: "numeric", minute: "2-digit" });
const day = dallas({ year: "numeric", month: "long", day: "numeric" });
const weekday = dallas({ weekday: "long" });
const date = dallas({ month: "long", day: "numeric" });

/** "today at 5:02 PM", "on Tuesday at 5:02 PM", "on December 2". */
function whenDone(at: Date, now: Date): string {
  if (day.format(at) === day.format(now)) return `today at ${time.format(at)}`;
  return now.getTime() - at.getTime() < 6 * 86_400_000 ? `on ${weekday.format(at)} at ${time.format(at)}` : `on ${date.format(at)}`;
}

const nameButton = (who: SuitePersonId, main: boolean, label = personLabel(who)) =>
  `<button data-do="done" data-who="${who}"${main ? ' class="main"' : ""}>${label}</button>`;

/** The changing part of the page. The script swaps in a new one after each tap. */
export function resultPart(scan: StickerScan, who: SuitePersonId | null, now: Date): string {
  const ring = { open: '<svg viewBox="0 0 96 96" aria-hidden="true"><circle cx="48" cy="48" r="44"/></svg>', none: "",
    done: '<svg viewBox="0 0 96 96" aria-hidden="true" class="done"><circle cx="48" cy="48" r="44"/><path d="M29 50l13 13 26-29"/></svg>' };
  const result = (heading: string, lines: string[], actions: string, mark: keyof typeof ring) =>
    `<div class="say">${ring[mark]}<h1 tabindex="-1">${heading}</h1>${lines.filter(Boolean).map((line) => `<p>${line}</p>`).join("")}</div>${actions && `<div class="act">${actions}</div>`}`;

  if (scan.state === "off") return result("This sticker is off", ["Someone turned it off in Pod, so it can come down. You can make a new one there: hold the chore, then Make a sticker."], "", "none");
  if (scan.state === "removed") return result("This chore is gone", ["Someone removed it from Pod, so this sticker can come down."], "", "none");

  const title = escape(scan.title);
  if (scan.done) {
    const { by, at } = scan.done;
    const mine = by === who;
    const undo = mine ? `<button data-do="undo" data-who="${by}" data-at="${escape(at)}">Undo</button>` : "";
    if (mine && scan.fresh) return result("Done", [`<b>${title}</b>, by ${personLabel(by)}.`, scan.feedsTide ? `${escape(scan.tide)} got a fish.` : ""], undo, "done");
    return result("Already done", [`<b>${title}</b>`, `${mine ? "You" : personLabel(by)} did it ${whenDone(new Date(at), now)}.${scan.back ? ` It comes back ${scan.back}.` : ""}`], undo, "done");
  }
  const turn = scan.assignee === null ? "Anyone can do this one" : scan.assignee === who ? "Your turn" : `${personLabel(scan.assignee)}’s turn`;
  const lines = [`${scan.undone ? "Undone. " : ""}${turn}${scan.period && scan.assignee ? ` ${scan.period}` : ""}.`];
  if (!who) return result(title, lines, `<h2>Who are you?</h2><p>Your name marks it done. This phone remembers it.</p><div class="names">${SUITE_PEOPLE.map((person) => nameButton(person, false)).join("")}</div>`, "open");
  return result(title, lines, `${nameButton(who, true, "Mark done")}<details><summary>Not ${personLabel(who)}?</summary><p>Your name marks it done. This phone remembers it.</p><div class="names">${
    SUITE_PEOPLE.filter((person) => person !== who).map((person) => nameButton(person, false)).join("")}</div></details>`, "open");
}

/** Pod's own colors, from the tokens in app/lifeos.css. This page can't wait for that stylesheet. */
const STYLE = `
:root{color-scheme:light dark;--bg:#f2f3f6;--text:#17181c;--soft:#62646d;--fill:#fff;--line:rgb(50 54 66/.18);--accent:oklch(.41 .085 161);--on:oklch(.93 .16 124)}
@media(prefers-color-scheme:dark){:root{--bg:#0b0b0d;--text:#f5f5f7;--soft:#a6a6b0;--fill:rgb(255 255 255/.1);--line:rgb(255 255 255/.18);--accent:oklch(.89 .17 124);--on:oklch(.26 .06 160)}}
*{box-sizing:border-box;margin:0}
body{min-height:100dvh;display:grid;grid-template-rows:1fr auto;row-gap:24px;max-width:460px;margin:auto;padding:32px max(20px,env(safe-area-inset-left)) calc(env(safe-area-inset-bottom) + 24px);background:var(--bg);color:var(--text);font:17px/1.4 -apple-system,system-ui,sans-serif;-webkit-text-size-adjust:100%;-webkit-tap-highlight-color:transparent}
main{display:contents}
h1,h2,b,button,summary{font-family:ui-rounded,"SF Pro Rounded",-apple-system,system-ui,sans-serif}
.say{display:grid;justify-items:center;align-content:center;gap:8px;text-align:center;overflow-wrap:anywhere}
p{text-wrap:balance}.say p{color:var(--soft);max-width:22em}.say b{color:var(--text)}
h1{font-size:34px;font-weight:800;line-height:1.12;letter-spacing:-.026em;outline:0;text-wrap:balance}
h2{font-size:22px;line-height:1.2}
svg{width:96px;margin-bottom:12px;fill:none;stroke:var(--line);stroke-width:5}
.done circle{fill:var(--accent);stroke:var(--accent)}
.done path{stroke:var(--on);stroke-width:9;stroke-linecap:round;stroke-linejoin:round;stroke-dasharray:60}
.act,#failed,.names{display:grid;gap:10px;text-align:center}
.act>p,details p,#failed p{color:var(--soft);font-size:15px;margin-bottom:6px}
button{width:100%;min-height:56px;border:0;border-radius:18px;background:var(--fill);color:inherit;font-size:18px;font-weight:650;touch-action:manipulation}
.main,#again{background:var(--accent);color:var(--on)}
button:active{opacity:.7}button:focus-visible,summary:focus-visible{outline:3px solid var(--accent);outline-offset:3px;border-radius:18px}
summary{padding:12px;color:var(--soft);font-size:15px;font-weight:600;text-align:center;list-style:none;cursor:pointer}summary::-webkit-details-marker{display:none}
#failed[hidden]{display:none}#failed p{color:var(--text)}
main[aria-busy=true] .act{opacity:.5;pointer-events:none}
main.stuck .act{display:none}
@media(prefers-reduced-motion:no-preference){.pop svg{animation:pop .5s cubic-bezier(.3,1.35,.5,1)}.pop path{animation:draw .35s .12s both}}
@keyframes pop{from{transform:scale(.6)}}@keyframes draw{from{stroke-dashoffset:60}}
@media(max-height:600px){body{padding-top:16px;row-gap:16px}svg{width:64px;margin:0}.names{grid-auto-flow:column;grid-auto-columns:1fr}}
@media(max-height:420px){svg{width:44px}h1{font-size:26px}.say{gap:4px}}`;

/** One tap is one id and one start time, kept through every retry until the server has answered. */
const SCRIPT = `
const main=document.querySelector("main"),failed=document.getElementById("failed");
let tap=null,busy=false,shown=Date.now();
async function ask(init){
  const r=await fetch(location.pathname,{...init,cache:"no-store",signal:AbortSignal.timeout(1e4),headers:{"content-type":"application/json","${PART_HEADER}":"1"}});
  if(!r.ok||!r.headers.has("${PART_HEADER}"))throw 0;
  return r.text()
}
function show(html,pop){main.innerHTML=html;main.className=pop?"pop":"";failed.hidden=true;shown=Date.now()}
async function send(){
  busy=true;main.setAttribute("aria-busy","true");again.disabled=true;again.textContent="Trying…";
  try{const html=await ask({method:"POST",body:JSON.stringify({...tap,waited:Date.now()-tap.start})});const pop=tap.do==="done";tap=null;show(html,pop);main.querySelector("h1").focus()}
  catch{main.className="stuck";failed.hidden=false}
  busy=false;main.removeAttribute("aria-busy");again.disabled=false;again.textContent="Try again"
}
const again=document.getElementById("again");
document.addEventListener("click",e=>{
  const b=e.target.closest("button");if(!b||busy)return;
  if(b!==again)tap={do:b.dataset.do,who:b.dataset.who,at:b.dataset.at,op:crypto.randomUUID(),start:Date.now()};
  send()
});
document.addEventListener("visibilitychange",()=>{
  if(document.visibilityState==="visible"&&!busy&&!tap&&Date.now()-shown>3e4)ask({}).then(html=>{if(!busy&&!tap)show(html)},()=>{})
});`;

function page(part: string, nonce: string): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Pod chore</title>
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><link rel="icon" href="data:,">
<meta name="theme-color" content="#f2f3f6" media="(prefers-color-scheme:light)"><meta name="theme-color" content="#0b0b0d" media="(prefers-color-scheme:dark)">
<style nonce="${nonce}">${STYLE}</style></head><body><main aria-live="polite">${part}</main>
<div id="failed" role="alert" hidden><p>Not saved yet. Pod couldn’t be reached. Trying again never counts twice.</p><button id="again">Try again</button></div>
<noscript><p>Turn on JavaScript for this page to mark the chore done.</p></noscript>
<script nonce="${nonce}">${SCRIPT}</script></body></html>`;
}
