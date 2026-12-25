/**
 * Pod's server for one visitor, in memory. It answers the app's own requests with the app's own rules
 * (projectSuite, projectTodo), so the demo behaves like Pod without a line of Pod's code knowing about it.
 * The page's policy (next.config.ts) blocks real requests, whatever is added to the app later.
 */
import { EMPTY_SNAPSHOT } from "@lifeos/core";
import type { Deed } from "@/lib/demo/demo-messages";
import { sampleCampus, sampleDining, sampleEvents, sampleMenu } from "@/lib/demo/demo-campus";
import { demoTasks } from "@/lib/demo/demo-profile";
import { VISITOR, demoSuite, nextFromRoommate, roommatePlan } from "@/lib/demo/demo-suite";
import type { UtdEventCandidate } from "@/lib/integrations/utd/localist";
import { parseSuiteOperation, projectSuite, type SuiteOperationDraft } from "@/lib/storage/shared-suite";
import { parseTodoOperation, projectTodo, type TodoSnapshot } from "@/lib/storage/shared-todos";

/** How long the app waits for the real calendar before it shows samples. */
const CALENDAR_MS = 3_000;
/** A roommate finishes a chore this long after the suite is first shown. */
const ROOMMATE_MS = 5_200;

export interface DemoServer {
  /** The real calendar, or an empty list when there is none. */
  setEvents(events: UtdEventCandidate[]): void;
  setModel(bytes: ArrayBuffer | null): void;
  /** The visitor can see it now. */
  arrive(): void;
}

export function openDemoServer(did: (deed: Deed) => void): DemoServer {
  let suite = demoSuite(new Date());
  let todos: TodoSnapshot = { revision: 1, tasks: demoTasks(new Date()) };
  const suiteLines = new Set<DemoSocket>();

  let giveModel: (bytes: ArrayBuffer | null) => void = () => undefined;
  const model = new Promise<ArrayBuffer | null>((resolve) => { giveModel = resolve; });
  let giveEvents: (events: UtdEventCandidate[]) => void = () => undefined;
  const events = new Promise<UtdEventCandidate[]>((resolve) => { giveEvents = resolve; });
  let calendar: Promise<UtdEventCandidate[]> | undefined;
  const wholeCalendar = () => calendar ??= Promise.race([events, new Promise<UtdEventCandidate[]>((resolve) => window.setTimeout(resolve, CALENDAR_MS, []))]).then((real) => {
    const list = real.length > 5 ? real : sampleEvents(new Date());
    const plan = roommatePlan(list, new Date());
    if (plan) change({ kind: "join-plan", ...plan });
    return list;
  });

  function change(draft: SuiteOperationDraft): boolean {
    const op = parseSuiteOperation({ ...draft, id: draft.id ?? crypto.randomUUID() });
    if (!op) return false;
    suite = { ...suite, ...projectSuite(suite, op, new Date().toISOString()), revision: suite.revision + 1 };
    for (const line of suiteLines) line.say(suite);
    if ("actor" in op && op.actor === VISITOR) {
      if (op.kind === "complete-instance" || op.kind === "complete-chore") did("chore");
      if (op.kind === "join-plan") did("event");
    }
    return true;
  }

  class DemoSocket extends EventTarget {
    onmessage: ((event: { data: string }) => void) | null = null;
    onclose: (() => void) | null = null;
    onerror: (() => void) | null = null;
    constructor(address: string | URL) {
      super();
      const shared = String(address).includes("/shared-suite/");
      if (shared) suiteLines.add(this);
      queueMicrotask(() => this.say(shared ? suite : todos));
    }
    say(value: unknown) { this.onmessage?.({ data: typeof value === "string" ? value : JSON.stringify(value) }); }
    send() { queueMicrotask(() => this.say("pong")); }
    close() { suiteLines.delete(this); }
  }

  let document: Promise<{ read(): Uint8Array<ArrayBuffer>; write(update: Uint8Array): void }> | undefined;
  /** The private page, kept by the same library as the real one and only loaded with it. */
  const privatePage = () => document ??= Promise.all([import("yjs"), import("@/lib/todos/todo-document-import")]).then(([Y, { TASK_LIST_IMPORT }]) => {
    const page = new Y.Doc();
    page.getMap("meta").set(TASK_LIST_IMPORT, true);
    return { read: () => new Uint8Array(Y.encodeStateAsUpdate(page)), write: (update) => Y.applyUpdate(page, update) };
  });

  async function answer(request: Request): Promise<Response> {
    const { pathname, searchParams } = new URL(request.url);
    const sent = request.method === "POST";
    const body = async () => JSON.parse(await request.text()) as unknown;
    switch (pathname) {
      case "/tide-v1.glb": {
        const bytes = await model;
        return bytes ? new Response(bytes) : new Response(null, { status: 503 });
      }
      case "/api/shared-suite":
        if (sent && !change(await body() as SuiteOperationDraft)) return Response.json({ error: "Not a suite change." }, { status: 400 });
        return Response.json(suite);
      case "/api/shared-todos":
        if (sent) {
          const op = parseTodoOperation(await body());
          if (!op) return Response.json({ error: "Not a task." }, { status: 400 });
          todos = { revision: todos.revision + 1, tasks: projectTodo(todos.tasks, op, new Date().toISOString()) };
          if (op.kind === "create") did("todo");
        }
        return Response.json(todos);
      case "/api/todo-document": {
        const page = await privatePage();
        if (sent) page.write(new Uint8Array(await request.arrayBuffer()));
        return new Response(page.read());
      }
      case "/api/data": return Response.json(EMPTY_SNAPSHOT);
      case "/api/events/dallas": return Response.json({ events: await wholeCalendar() });
      case "/api/integrations/utd/events":
      case "/api/upcoming/events": return Response.json({ events: [] });
      case "/api/integrations/utd/dining": return Response.json(sampleDining(new Date()));
      case "/api/integrations/utd/dining/menu": return Response.json(sampleMenu(searchParams.get("date") ?? ""));
      case "/api/integrations/utd/campus-status": return Response.json(sampleCampus(new Date()));
      default: return Response.json({ error: "This part needs the real Pod." }, { status: 404 });
    }
  }

  window.fetch = (input, init) => answer(input instanceof Request ? input : new Request(new URL(String(input), window.location.href), init));
  window.WebSocket = DemoSocket as unknown as typeof WebSocket;

  let arrived = false;
  return {
    setEvents: giveEvents, setModel: giveModel,
    arrive() {
      if (arrived) return;
      arrived = true;
      window.setTimeout(() => {
        const chore = nextFromRoommate(suite, new Date());
        if (chore) change({ kind: "complete-instance", instanceId: chore.id, actor: chore.assignee });
      }, ROOMMATE_MS);
    },
  };
}
