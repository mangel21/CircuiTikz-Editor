/** Live link with the local MCP server. Only ever attempted from a page served on this machine. */
import { tr } from "../i18n";
import { TEMPLATES, type SchematicDocument } from "@circuitikz-editor/core";
import { editor, hasUserEdits, isSchematicDocument, normalizeDocument, setDoc } from "./editor";
import { toast, ui } from "./ui";

const LOOPBACK = new Set(["localhost", "127.0.0.1"]);
const DEFAULT_URL = "ws://127.0.0.1:4178/ws";
const BACKOFF = [3_000, 8_000, 20_000, 60_000];
const SEND_DELAY = 120;

function bridgeUrl(): string {
  const custom = new URLSearchParams(window.location.search).get("bridge");
  if (custom) {
    try {
      const u = new URL(custom);
      // The document goes out on this socket, so a crafted link must not be able to point it elsewhere.
      if ((u.protocol === "ws:" || u.protocol === "wss:") && LOOPBACK.has(u.hostname)) return u.href;
    } catch {
      // Not a URL: use the default.
    }
  }
  const { protocol, hostname, port } = window.location;
  if (port && port !== "5173" && port !== "4173") {
    const wsProto = protocol === "https:" ? "wss:" : "ws:";
    return `${wsProto}//${hostname}:${port}/ws`;
  }
  return DEFAULT_URL;
}

const fingerprint = (d: SchematicDocument) => JSON.stringify(d.elements);

/** An empty sheet or an untouched template on the server side carries no work worth keeping. */
function isPlaceholder(d: SchematicDocument): boolean {
  if (d.elements.length === 0) return true;
  const print = fingerprint(d);
  return TEMPLATES.some((t) => fingerprint(t.document) === print);
}

/** Re-applies what the user changed since `base` on top of the remote version, element by element. */
function mergeLocal(base: SchematicDocument, local: SchematicDocument, remote: SchematicDocument): SchematicDocument {
  if (local === base) return remote;
  const before = new Map(base.elements.map((e) => [e.id, e]));
  const kept = new Set(local.elements.map((e) => e.id));
  const mine = new Map(
    local.elements.filter((e) => before.get(e.id) !== e && JSON.stringify(before.get(e.id)) !== JSON.stringify(e)).map((e) => [e.id, e]),
  );
  const removed = base.elements.filter((e) => !kept.has(e.id)).map((e) => e.id);
  if (!mine.size && !removed.length) return remote;
  const elements = remote.elements.filter((e) => !removed.includes(e.id)).map((e) => mine.get(e.id) ?? e);
  const present = new Set(remote.elements.map((e) => e.id));
  return { ...remote, elements: [...elements, ...[...mine.values()].filter((e) => !present.has(e.id))] };
}

export function startBridge(): () => void {
  if (!LOOPBACK.has(window.location.hostname)) return () => {};
  const url = bridgeUrl();
  let socket: WebSocket | null = null;
  let retry = 0;
  let retryTimer = 0;
  let sendTimer = 0;
  let stopped = false;
  let rev = 0;
  /** Last document both sides agree on; anything else in the store is a local edit. */
  let agreed: SchematicDocument | null = null;
  let deferred: SchematicDocument | null = null;

  const connected = () => socket?.readyState === WebSocket.OPEN;

  const send = () => {
    window.clearTimeout(sendTimer);
    sendTimer = 0;
    const { doc } = editor.get();
    if (!connected() || doc === agreed) return;
    agreed = doc;
    socket!.send(JSON.stringify({ type: "doc:update", document: doc }));
  };

  const adopt = (incoming: SchematicDocument) => {
    const { doc: remote, skipped } = normalizeDocument(incoming);
    if (skipped) toast(tr("toast.skipped", { n: skipped }), "error");
    const { doc } = editor.get();
    const merged = agreed ? mergeLocal(agreed, doc, remote) : remote;
    agreed = remote;
    if (JSON.stringify(merged) === JSON.stringify(doc)) {
      if (merged === remote) agreed = doc;
      return;
    }
    // Remote edits enter the history: undo brings back what the agent replaced.
    setDoc(merged, { remote: true });
  };

  const onMessage = (event: MessageEvent) => {
    let msg: { type?: string; document?: unknown; rev?: number };
    try {
      msg = JSON.parse(String(event.data)) as typeof msg;
    } catch {
      return;
    }
    if (msg.type !== "doc:sync" || !isSchematicDocument(msg.document)) return;
    const first = agreed === null;
    if (!first && typeof msg.rev === "number" && msg.rev <= rev) return;
    rev = msg.rev ?? rev + 1;
    if (first && hasUserEdits() && isPlaceholder(msg.document)) {
      // A freshly started server must not wipe the drawing on screen: hand it over instead.
      send();
      return;
    }
    const s = editor.get();
    if (s.busy || s.editing) deferred = msg.document;
    else adopt(msg.document);
  };

  const unsubscribe = editor.subscribe(() => {
    const s = editor.get();
    if (deferred && !s.busy && !s.editing) {
      const doc = deferred;
      deferred = null;
      // Let the gesture finish its own update first.
      queueMicrotask(() => adopt(doc));
      return;
    }
    if (!connected() || agreed === null || s.busy || s.doc === agreed || deferred) return;
    window.clearTimeout(sendTimer);
    sendTimer = window.setTimeout(send, SEND_DELAY);
  });

  const connect = () => {
    if (stopped) return;
    if (document.hidden) {
      // Nobody is looking: wait for the tab instead of knocking in the background.
      document.addEventListener("visibilitychange", connect, { once: true });
      return;
    }
    const ws = new WebSocket(url);
    socket = ws;
    ws.onopen = () => {
      retry = 0;
      rev = 0;
      agreed = null;
      ui.set({ bridgeStatus: "connected", bridgeUrl: url });
    };
    ws.onmessage = onMessage;
    ws.onclose = () => {
      if (socket === ws) socket = null;
      if (ui.get().bridgeStatus !== "offline") ui.set({ bridgeStatus: "offline" });
      if (stopped) return;
      retryTimer = window.setTimeout(connect, BACKOFF[Math.min(retry++, BACKOFF.length - 1)]);
    };
  };
  connect();

  return () => {
    stopped = true;
    unsubscribe();
    window.clearTimeout(retryTimer);
    window.clearTimeout(sendTimer);
    document.removeEventListener("visibilitychange", connect);
    socket?.close();
  };
}
