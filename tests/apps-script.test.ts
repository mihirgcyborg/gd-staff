import { readFileSync } from "node:fs";
import vm from "node:vm";
import { beforeEach, describe, expect, it } from "vitest";

// A small in-memory stand-in for the parts of SpreadsheetApp that Code.gs uses.
class FakeSheet {
  cells: unknown[][] = [];
  constructor(public name: string) {}
  getLastRow() { return this.cells.length; }
  getLastColumn() { return this.cells.reduce((m, r) => Math.max(m, r.length), 0); }
  getMaxRows() { return 1000; }
  setFrozenRows() {}
  getRange(row: number, col: number, rows = 1, cols = 1) {
    const sheet = this;
    const range = {
      getValues: () => Array.from({ length: rows }, (_, r) => Array.from({ length: cols }, (_, c) => sheet.cells[row - 1 + r]?.[col - 1 + c] ?? "")),
      setValues: (v: unknown[][]) => {
        v.forEach((line, r) => line.forEach((val, c) => {
          while (sheet.cells.length < row + r) sheet.cells.push([]);
          sheet.cells[row - 1 + r][col - 1 + c] = val;
        }));
        return range;
      },
      setNumberFormat: () => range, setFontWeight: () => range, setBackground: () => range, setFontColor: () => range,
    };
    return range;
  }
}

function load() {
  const sheets = new Map<string, FakeSheet>();
  const props = new Map<string, string>([["STAFF_API_TOKEN", "secret"]]);
  const ctx = {
    SpreadsheetApp: { getActive: () => ({ getSheetByName: (n: string) => sheets.get(n) ?? null, insertSheet: (n: string) => { const s = new FakeSheet(n); sheets.set(n, s); return s; } }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k: string) => props.get(k) ?? null, setProperty: (k: string, v: string) => props.set(k, v), deleteProperty: (k: string) => props.delete(k) }) },
    LockService: { getScriptLock: () => ({ waitLock() {}, hasLock: () => true, releaseLock() {} }) },
    ContentService: { createTextOutput: (t: string) => ({ setMimeType: () => JSON.parse(t) }), MimeType: { JSON: "json" } },
    Utilities: { getUuid: () => "u-u-i-d", formatDate: (d: Date) => d.toISOString().slice(0, 10) },
    Session: { getScriptTimeZone: () => "Asia/Kolkata" },
    Logger: { log() {} },
  };
  vm.createContext(ctx);
  vm.runInContext(readFileSync(new URL("../apps-script/Code.gs", import.meta.url), "utf8"), ctx);
  const post = (body: object) => (ctx as unknown as { doPost: (e: object) => any }).doPost({ postData: { contents: JSON.stringify(body) } });
  return { post, sheets };
}

const emp = (id: string, name: string, updatedAt: string, extra = {}) => ({ id, name, phone: "98", role: "Cook", salary: 12000, joined: "2026-01-01", left: "", upi: "", notes: "", updatedAt, deleted: false, ...extra });

describe("Apps Script backend", () => {
  let api: ReturnType<typeof load>;
  beforeEach(() => { api = load(); });

  it("rejects a wrong token", () => {
    expect(api.post({ token: "nope", action: "load" })).toMatchObject({ ok: false });
  });

  it("stores records and reads them back with types intact", () => {
    const res = api.post({ token: "secret", action: "push", changes: { employees: [emp("E1", "Ravi", "2026-12-01T10:00:00Z")] } });
    expect(res.ok).toBe(true);
    expect(res.data.employees).toEqual([emp("E1", "Ravi", "2026-12-01T10:00:00Z")]);
  });

  it("keeps the newer edit when an older one arrives late", () => {
    api.post({ token: "secret", action: "push", changes: { employees: [emp("E1", "New", "2026-12-02T00:00:00Z")] } });
    const res = api.post({ token: "secret", action: "push", changes: { employees: [emp("E1", "Old", "2026-12-01T00:00:00Z")] } });
    expect(res.data.employees[0].name).toBe("New");
  });

  it("updates in place and appends, without touching other rows", () => {
    api.post({ token: "secret", action: "push", changes: { employees: [emp("E1", "A", "2026-12-01T00:00:00Z"), emp("E2", "B", "2026-12-01T00:00:00Z")] } });
    const res = api.post({ token: "secret", action: "push", changes: { employees: [emp("E2", "B2", "2026-12-02T00:00:00Z"), emp("E3", "C", "2026-12-02T00:00:00Z")] } });
    expect(res.data.employees.map((e: { name: string }) => e.name)).toEqual(["A", "B2", "C"]);
  });

  it("handles the same id twice in one push (last one wins)", () => {
    const res = api.post({ token: "secret", action: "push", changes: { employees: [emp("E1", "first", "2026-12-01T00:00:00Z"), emp("E1", "second", "2026-12-01T00:00:01Z")] } });
    expect(res.data.employees).toHaveLength(1);
    expect(res.data.employees[0].name).toBe("second");
  });

  it("keeps deleted flags and stops text becoming a formula", () => {
    const res = api.post({ token: "secret", action: "push", changes: { employees: [emp("E1", "=HYPERLINK(1)", "2026-12-01T00:00:00Z", { deleted: true })] } });
    expect(res.data.employees[0]).toMatchObject({ name: "=HYPERLINK(1)", deleted: true });
    expect(api.sheets.get("Employees")!.cells[1][1]).toBe("'=HYPERLINK(1)");
  });

  it("refuses bad records and writes nothing", () => {
    const res = api.post({ token: "secret", action: "push", changes: { employees: [emp("E1", "A", "2026-12-01T00:00:00Z"), emp("E2", "B", "2026-12-01T00:00:00Z", { salary: "lots" })] } });
    expect(res.ok).toBe(false);
    expect(api.post({ token: "secret", action: "load" }).data.employees).toEqual([]);
  });

  it("keeps a column the owner added by hand", () => {
    api.post({ token: "secret", action: "push", changes: { employees: [emp("E1", "A", "2026-12-01T00:00:00Z")] } });
    const s = api.sheets.get("Employees")!;
    const col = s.getLastColumn();
    s.cells[0][col] = "Owner note";
    s.cells[1][col] = "good cook";
    api.post({ token: "secret", action: "push", changes: { employees: [emp("E1", "A2", "2026-12-02T00:00:00Z")] } });
    expect(s.cells[1][col]).toBe("good cook");
  });
});

describe("token from Config.gs (clasp setup)", () => {
  it("accepts the Config.gs token when no setup token exists", () => {
    const src = readFileSync(new URL("../apps-script/Code.gs", import.meta.url), "utf8");
    const props = new Map<string, string>();
    const ctx: Record<string, unknown> = {
      STAFF_API_TOKEN_CONFIG: "c".repeat(32),
      PropertiesService: { getScriptProperties: () => ({ getProperty: (k: string) => props.get(k) ?? null }) },
    };
    vm.createContext(ctx);
    vm.runInContext(src, ctx);
    const valid = ctx.validToken_ as (t: unknown) => boolean;
    expect(valid("c".repeat(32))).toBe(true);
    expect(valid("wrong")).toBe(false);
    ctx.STAFF_API_TOKEN_CONFIG = "short";
    expect(valid("short")).toBe(false);
  });
});

describe("salary kept with the owner (sheet)", () => {
  it("stores salary payments and adds the held column to an older Payroll tab", () => {
    const api = load();
    // An older Payroll tab without the "held" column.
    const old = ["id","month","employeeId","status","recovery","salary","daily","daysInMonth","employedDays","unpaidDays","earned","additions","deductions","net","paidOn","paidVia","paidAt","updatedAt","deleted"];
    api.post({ token: "secret", action: "load" });
    const tab = api.sheets.get("Payroll")!;
    tab.cells = [old];
    const p = { id: "2026-11|E1", month: "2026-11", employeeId: "E1", status: "PAID", recovery: 0, salary: 15000, daily: 500, daysInMonth: 30, employedDays: 30, unpaidDays: 0, earned: 15000, additions: 0, deductions: 0, net: 15000, held: 15000, paidOn: "2026-11-30", paidVia: "", paidAt: "x", updatedAt: "2026-12-01T00:00:00Z", deleted: false };
    const s = { id: "SAL-1", employeeId: "E1", date: "2026-12-05", amount: 3000, via: "Cash", note: "", updatedAt: "2026-12-05T00:00:00Z", deleted: false };
    const res = api.post({ token: "secret", action: "push", changes: { payrolls: [p], salaryPayments: [s] } });
    expect(res.ok).toBe(true);
    expect(res.data.payrolls[0].held).toBe(15000);
    expect(res.data.salaryPayments).toEqual([s]);
    expect(tab.cells[0].slice(-1)).toEqual(["held"]);
  });
});
