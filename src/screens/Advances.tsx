import { HandCoins, Plus, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { todayIso, shortDate, monthLabel } from "../domain/dates";
import { advanceBalance } from "../domain/payroll";
import { newId, remove, save, useStore } from "../store";
import type { Advance, AdvanceKind, Employee } from "../types";
import { Avatar, byName, Empty, Field, liveRows, Modal, num, rupees } from "../ui";

const KIND_LABEL: Record<AdvanceKind, string> = { GIVEN: "Advance given", REPAID: "Paid back", RECOVERED: "Cut from salary" };
const isPayrollEntry = (a: Advance) => a.id.startsWith("rec|") || a.id.startsWith("cf|");

export function AdvanceForm({ employees, employeeId, kind, onClose }: { employees: Employee[]; employeeId?: string; kind: "GIVEN" | "REPAID"; onClose: () => void }) {
  const advances = useStore((s) => s.data.advances);
  const [emp, setEmp] = useState(employeeId ?? "");
  const [date, setDate] = useState(todayIso());
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [via, setVia] = useState("Cash");
  const balance = emp ? advanceBalance(advances, emp) : 0;
  const amt = num(amount);
  const tooMuch = kind === "REPAID" && amt > balance;
  const person = employees.find((e) => e.id === emp);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!emp || amt <= 0 || tooMuch) return;
    const verb = kind === "GIVEN" ? `Give ${rupees(amt)} advance to` : `Record ${rupees(amt)} paid back by`;
    if (!confirm(`${verb} ${person?.name}?`)) return;
    save("advances", [{ id: newId("ADV"), updatedAt: "", employeeId: emp, date, kind, amount: amt, note: [via, note.trim()].filter(Boolean).join(" · "), month: "" }]);
    onClose();
  }

  return (
    <Modal title={kind === "GIVEN" ? "Give advance" : "Advance paid back"} onClose={onClose}>
      <form onSubmit={submit} className="form">
        <Field label="Employee">
          <select value={emp} onChange={(e) => setEmp(e.target.value)} required disabled={!!employeeId}>
            <option value="">Choose…</option>
            {employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
          </select>
        </Field>
        {emp && <p className="muted">Advance balance now: <b>{rupees(balance)}</b></p>}
        <div className="row2">
          <Field label="Amount (₹)">
            <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ""))} required autoFocus />
          </Field>
          <Field label="Date"><input type="date" value={date} onChange={(e) => setDate(e.target.value)} required /></Field>
        </div>
        {tooMuch && <p className="error">That's more than the {rupees(balance)} still owed.</p>}
        <Field label={kind === "GIVEN" ? "Given by" : "Paid by"}>
          <div className="seg">
            {["Cash", "UPI"].map((v) => <button type="button" key={v} className={via === v ? "on" : ""} onClick={() => setVia(v)}>{v}</button>)}
          </div>
        </Field>
        <Field label="Note (optional)"><input value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} placeholder={kind === "GIVEN" ? "e.g. family function" : ""} /></Field>
        <div className="actions">
          <button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
          <button className="btn primary" disabled={!emp || amt <= 0 || tooMuch}>Save</button>
        </div>
      </form>
    </Modal>
  );
}

export function AdvanceLedger({ employeeId, employees }: { employeeId?: string; employees: Employee[] }) {
  const advances = useStore((s) => s.data.advances);
  const names = new Map(employees.map((e) => [e.id, e.name]));
  const rows = liveRows(advances)
    .filter((a) => !employeeId || a.employeeId === employeeId)
    .sort((a, b) => b.date.localeCompare(a.date) || b.updatedAt.localeCompare(a.updatedAt));
  if (!rows.length) return <Empty>No advances yet.</Empty>;
  return (
    <ul className="ledger">
      {rows.map((a) => (
        <li key={a.id}>
          <div>
            <b>{KIND_LABEL[a.kind]}{a.kind === "RECOVERED" && a.month ? ` (${monthLabel(a.month)} salary)` : ""}</b>
            <small>{shortDate(a.date)}{!employeeId && ` · ${names.get(a.employeeId) ?? "?"}`}{a.note && ` · ${a.note}`}</small>
          </div>
          <span className={a.kind === "GIVEN" ? "amt neg" : "amt pos"}>{a.kind === "GIVEN" ? "+" : "−"}{rupees(a.amount)}</span>
          {!isPayrollEntry(a) ? (
            <button className="icon-btn" aria-label="Delete entry" onClick={() => confirm(`Delete this entry (${KIND_LABEL[a.kind]} ${rupees(a.amount)})?`) && remove("advances", a)}>
              <Trash2 size={16} />
            </button>
          ) : <span className="icon-btn" title="Undo the payroll payment to change this" />}
        </li>
      ))}
    </ul>
  );
}

export function Advances() {
  const { employees, advances } = useStore((s) => s.data);
  const [form, setForm] = useState<null | { kind: "GIVEN" | "REPAID"; employeeId?: string }>(null);
  const staff = useMemo(() => liveRows(employees).sort(byName), [employees]);
  const balances = staff.map((e) => ({ e, bal: advanceBalance(advances, e.id) })).filter((x) => x.bal !== 0);
  const total = balances.reduce((s, x) => s + x.bal, 0);

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>Advances</h1>
          <p className="muted">Total still owed: <b>{rupees(total)}</b></p>
        </div>
        <div className="head-actions">
          <button className="btn ghost" onClick={() => setForm({ kind: "REPAID" })}><HandCoins size={18} /> Paid back</button>
          <button className="btn primary" onClick={() => setForm({ kind: "GIVEN" })}><Plus size={18} /> Give advance</button>
        </div>
      </header>

      <section className="card">
        <h3>Who owes what</h3>
        {balances.length ? (
          <ul className="list">
            {balances.sort((a, b) => b.bal - a.bal).map(({ e, bal }) => (
              <li key={e.id}>
                <Avatar name={e.name} />
                <div className="grow"><b>{e.name}</b><small>{e.role}</small></div>
                <span className="amt neg">{rupees(bal)}</span>
                <button className="btn small ghost" onClick={() => setForm({ kind: "REPAID", employeeId: e.id })}>Paid back</button>
              </li>
            ))}
          </ul>
        ) : <Empty>Nobody owes an advance.</Empty>}
      </section>

      <section className="card">
        <h3>All entries</h3>
        <AdvanceLedger employees={staff} />
      </section>

      {form && <AdvanceForm employees={staff} kind={form.kind} employeeId={form.employeeId} onClose={() => setForm(null)} />}
    </div>
  );
}
