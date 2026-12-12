import { useSyncExternalStore } from "react";
import { COLLECTIONS, type Base, type Collection, type Data } from "./types";

// All data lives on this device (localStorage) and is mirrored to the Google
// Sheet. Every change goes into an outbox first, so nothing is lost while
// offline: the outbox is sent when the sheet is reachable again.

const K = { data: "gdstaff.data", outbox: "gdstaff.outbox", conn: "gdstaff.conn", lastSync: "gdstaff.lastSync" };

export interface Connection { url: string; token: string }
export type SyncState = "local" | "idle" | "syncing" | "error";
type OutboxEntry = { collection: Collection; record: Base };

export interface State {
  data: Data;
  outbox: Record<string, OutboxEntry>;
  conn: Connection | null;
  sync: SyncState;
  syncError: string;
  lastSync: string;
}

const empty = (): Data => ({ employees: [], attendance: [], advances: [], adjustments: [], payrolls: [], salaryPayments: [], settings: [] });

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

const conn = read<Connection | null>(K.conn, null);
let state: State = {
  data: { ...empty(), ...read<Partial<Data>>(K.data, {}) },
  outbox: read(K.outbox, {}),
  conn,
  sync: conn ? "idle" : "local",
  syncError: "",
  lastSync: read(K.lastSync, ""),
};

const listeners = new Set<() => void>();
function set(patch: Partial<State>) {
  state = { ...state, ...patch };
  if (patch.data) localStorage.setItem(K.data, JSON.stringify(state.data));
  if (patch.outbox) localStorage.setItem(K.outbox, JSON.stringify(state.outbox));
  listeners.forEach((l) => l());
}
const subscribe = (l: () => void) => { listeners.add(l); return () => listeners.delete(l); };
export const getState = () => state;
export function useStore<T>(pick: (s: State) => T): T {
  return useSyncExternalStore(subscribe, () => pick(state));
}

const keyOf = (c: Collection, id: string) => `${c}:${id}`;

function stamp(prev?: string): string {
  const now = new Date();
  // Keep updatedAt strictly increasing for a record edited twice in one ms.
  if (prev && now.toISOString() <= prev) return new Date(Date.parse(prev) + 1).toISOString();
  return now.toISOString();
}

/** Save (insert or replace) records. Returns them with updatedAt set. */
export function save<C extends Collection>(collection: C, records: Data[C][number][]): Data[C][number][] {
  const list = [...(state.data[collection] as Base[])];
  const outbox = { ...state.outbox };
  const out: Base[] = [];
  for (const r of records as Base[]) {
    const i = list.findIndex((x) => x.id === r.id);
    const rec = { ...r, deleted: r.deleted ?? false, updatedAt: stamp(i >= 0 ? list[i].updatedAt : undefined) };
    if (i >= 0) list[i] = rec; else list.push(rec);
    outbox[keyOf(collection, rec.id)] = { collection, record: rec };
    out.push(rec);
  }
  set({ data: { ...state.data, [collection]: list }, outbox });
  schedulePush();
  return out as Data[C][number][];
}

export function remove<C extends Collection>(collection: C, record: Data[C][number]) {
  save(collection, [{ ...record, deleted: true }] as Data[C][number][]);
}

/** Many collections at once (e.g. marking a month paid). */
export function saveMany(batch: { [C in Collection]?: Data[C][number][] }) {
  for (const c of COLLECTIONS) {
    const rows = batch[c];
    if (rows?.length) save(c, rows as never);
  }
}

function merge(remote: Partial<Data>) {
  const data = { ...state.data };
  for (const c of COLLECTIONS) {
    const incoming = (remote[c] ?? []) as Base[];
    if (!incoming.length) continue;
    const byId = new Map((data[c] as Base[]).map((r) => [r.id, r]));
    for (const r of incoming) {
      const pending = state.outbox[keyOf(c, r.id)];
      if (pending && pending.record.updatedAt > r.updatedAt) continue;
      const mine = byId.get(r.id);
      if (!mine || r.updatedAt >= mine.updatedAt) byId.set(r.id, r);
    }
    (data as Record<Collection, Base[]>)[c] = [...byId.values()];
  }
  set({ data });
}

async function call(body: object): Promise<{ data: Partial<Data> }> {
  const c = state.conn;
  if (!c) throw new Error("Not connected");
  // No Content-Type header: a "simple" request, so Apps Script needs no CORS preflight.
  const res = await fetch(c.url, { method: "POST", body: JSON.stringify({ ...body, token: c.token }) });
  if (!res.ok) throw new Error(`Sheet replied ${res.status}`);
  const json = await res.json();
  if (!json.ok) throw new Error(json.error || "Sheet refused the request");
  return json;
}

let pushTimer: ReturnType<typeof setTimeout> | undefined;
let running: Promise<void> | null = null;

function schedulePush() {
  if (!state.conn) return;
  clearTimeout(pushTimer);
  pushTimer = setTimeout(() => void syncNow(), 1200);
}

/** Send the outbox (if any) and pull the latest sheet data. */
export function syncNow(): Promise<void> {
  if (!state.conn) return Promise.resolve();
  if (running) return running.then(() => syncNow());
  running = (async () => {
    set({ sync: "syncing" });
    try {
      const sent = Object.entries(state.outbox);
      let reply;
      if (sent.length) {
        const changes: Partial<Record<Collection, Base[]>> = {};
        for (const [, e] of sent) (changes[e.collection] ??= []).push(e.record);
        reply = await call({ action: "push", changes });
        const outbox = { ...state.outbox };
        for (const [k, e] of sent) if (outbox[k]?.record.updatedAt === e.record.updatedAt) delete outbox[k];
        set({ outbox });
      } else {
        reply = await call({ action: "load" });
      }
      merge(reply.data);
      const lastSync = new Date().toISOString();
      localStorage.setItem(K.lastSync, JSON.stringify(lastSync));
      set({ sync: "idle", syncError: "", lastSync });
    } catch (e) {
      set({ sync: "error", syncError: e instanceof Error ? e.message : String(e) });
    } finally {
      running = null;
    }
  })();
  return running;
}

export async function connect(c: Connection | null): Promise<void> {
  if (c) localStorage.setItem(K.conn, JSON.stringify(c)); else localStorage.removeItem(K.conn);
  set({ conn: c, sync: c ? "idle" : "local", syncError: "" });
  if (c) {
    // Everything already on this device goes up on first connect.
    const outbox = { ...state.outbox };
    for (const col of COLLECTIONS) for (const r of state.data[col] as Base[]) outbox[keyOf(col, r.id)] ??= { collection: col, record: r };
    set({ outbox });
    await syncNow();
  }
}

/** Test a URL + token without saving them. */
export async function testConnection(c: Connection): Promise<void> {
  const res = await fetch(c.url, { method: "POST", body: JSON.stringify({ action: "load", token: c.token }) });
  const json = await res.json().catch(() => ({ ok: false, error: "Not a Staff Payroll web app URL" }));
  if (!json.ok) throw new Error(json.error || "Could not connect");
}

export function exportBackup(): string {
  return JSON.stringify({ app: "gd-staff", exportedAt: new Date().toISOString(), data: state.data }, null, 2);
}

export function importBackup(text: string) {
  const parsed = JSON.parse(text);
  if (parsed?.app !== "gd-staff" || !parsed.data) throw new Error("Not a Staff Payroll backup file");
  merge(parsed.data);
  // Push what came in, so the sheet gets it too.
  const outbox = { ...state.outbox };
  for (const c of COLLECTIONS) for (const r of (parsed.data[c] ?? []) as Base[]) outbox[keyOf(c, r.id)] = { collection: c, record: r };
  set({ outbox });
  schedulePush();
}

export function startAutoSync() {
  if (state.conn) void syncNow();
  setInterval(() => { if (state.conn && document.visibilityState === "visible") void syncNow(); }, 60_000);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && state.conn) void syncNow(); });
  window.addEventListener("online", () => { if (state.conn) void syncNow(); });
}

export const newId = (prefix: string) => `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`.toUpperCase();
