import { HandCoins, PiggyBank, Plus, Trash2 } from "lucide-react";
import { dueBreakdown, salaryDue } from "../domain/dues";
import { useMemo, useState } from "react";
import { todayIso, shortDate, monthLabel } from "../domain/dates";
import { advanceBalance } from "../domain/payroll";
import { newId, remove, save, useStore } from "../store";
import type { Advance, AdvanceKind, Employee } from "../types";
import { Avatar, byName, Empty, Field, liveRows, Modal, num, rupees } from "../ui";

const KIND_LABEL: Record<AdvanceKind, string> = { GIVEN: "Advance given", REPAID: "Paid back", RECOVERED: "Cut from salary" };
const isPayrollEntry = (a: Advance) => a.id.startsWith("rec|") || a.id.startsWith("cf|");

export function AdvanceForm({ employees, employeeId, kind, onClose }: { employees: Employee[]; employeeId?: string; kind: "GIVEN" | "REPAID"; onClose: () => void }) {
  const data = useStore((s) => s.data);
  const advances = data.advances;
  const [emp, setEmp] = useState(employeeId ?? "");
  const [date, setDate] = useState(todayIso());
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [via, setVia] = useState("Cash");
  const balance = emp ? advanceBalance(advances, emp) : 0;
  const amt = num(amount);
  const tooMuch = kind === "REPAID" && amt > balance;
  const person = employees.find((e) => e.id === emp);
  const due = emp && kind === "GIVEN" ? salaryDue(data, emp) : 0;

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
        {emp && kind === "GIVEN" && due > 0 && <p className="muted small">{person?.name}'s kept salary ({rupees(due)}) is not touched. This advance is cut from salary on Payroll.</p>}
        {emp && (kind === "REPAID" || balance > 0) && <p className="muted">Advance owed now: <b>{rupees(balance)}</b></p>}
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

export function PayKeptForm({ employees, employeeId, onClose }: { employees: Employee[]; employeeId?: string; onClose: () => void }) {
  const data = useStore((s) => s.data);
  const withDue = employees.filter((e) => e.id === employeeId || salaryDue(data, e.id) > 0);
  const [emp, setEmp] = useState(employeeId ?? (withDue.length === 1 ? withDue[0].id : ""));
  const [date, setDate] = useState(todayIso());
  const [amount, setAmount] = useState("");
  const [via, setVia] = useState("Cash");
  const [note, setNote] = useState("");
  const due = emp ? salaryDue(data, emp) : 0;
  const amt = num(amount);
  const tooMuch = amt > due;
  const person = employees.find((e) => e.id === emp);
  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!emp || amt <= 0 || tooMuch) return;
    if (!confirm(`Pay ${person?.name} ${rupees(amt)} out of their kept salary? ${rupees(Math.round((due - amt) * 100) / 100)} stays with you.`)) return;
    save("salaryPayments", [{ id: newId("SAL"), updatedAt: "", employeeId: emp, date, amount: amt, via, note: note.trim() }]);
    onClose();
  }
  return (
    <Modal title="Pay out kept salary" onClose={onClose}>
      <form onSubmit={submit} className="form">
        <Field label="Employee">
          <select value={emp} onChange={(e) => setEmp(e.target.value)} required disabled={!!employeeId}>
            <option value="">Choose…</option>
            {withDue.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
          </select>
        </Field>
        {emp && <p className="muted">Kept with you now: <b>{rupees(due)}</b></p>}
        <div className="row2">
          <Field label="Amount (₹)"><input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ""))} required autoFocus /></Field>
          <Field label="Date"><input type="date" value={date} onChange={(e) => setDate(e.target.value)} required /></Field>
        </div>
        {emp && due > 0 && <div className="chips"><button type="button" className="chip" onClick={() => setAmount(String(due))}>All {rupees(due)}</button></div>}
        {tooMuch && <p className="error">Only {rupees(due)} is kept with you. For more, give an advance instead.</p>}
        <Field label="Paid by">
          <div className="seg">{["Cash", "UPI", "Bank"].map((v) => <button type="button" key={v} className={via === v ? "on" : ""} onClick={() => setVia(v)}>{v}</button>)}</div>
        </Field>
        <Field label="Note (optional)"><input value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} /></Field>
        <div className="actions">
          <button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
          <button className="btn primary" disabled={!emp || amt <= 0 || tooMuch}>Save</button>
        </div>
      </form>
    </Modal>
  );
}

export function DueDetail({ employeeId }: { employeeId: string }) {
  const data = useStore((s) => s.data);
  const { months, payments } = dueBreakdown(data, employeeId);
  if (!months.length && !payments.length) return <Empty>No salary kept with you.</Empty>;
  return (
    <ul className="ledger">
      {months.filter((m) => m.remaining > 0).map((m) => (
        <li key={m.month}>
          <div><b>{monthLabel(m.month)} salary kept</b><small>{m.remaining < m.held ? `${rupees(m.held)} kept, ${rupees(m.held - m.remaining)} paid since` : "Not paid out yet"}</small></div>
          <span className="amt neg">{rupees(m.remaining)}</span>
          <span className="icon-btn" />
        </li>
      ))}
      {payments.map((p) => (
        <li key={p.id}>
          <div><b>Paid out of kept salary</b><small>{shortDate(p.date)} · {p.via}{p.note && ` · ${p.note}`}</small></div>
          <span className="amt pos">−{rupees(p.amount)}</span>
          <button className="icon-btn" aria-label="Delete payment" onClick={() => confirm(`Delete this ${rupees(p.amount)} payment? Salary due goes back up.`) && remove("salaryPayments", p)}><Trash2 size={16} /></button>
        </li>
      ))}
    </ul>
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
  const data = useStore((s) => s.data);
  const { employees, advances } = data;
  const [form, setForm] = useState<null | { kind: "GIVEN" | "REPAID"; employeeId?: string }>(null);
  const [openDue, setOpenDue] = useState<string | null>(null);
  const [payKept, setPayKept] = useState<null | { employeeId?: string }>(null);
  const staff = useMemo(() => liveRows(employees).sort(byName), [employees]);
  const balances = staff.map((e) => ({ e, bal: advanceBalance(advances, e.id) })).filter((x) => x.bal !== 0);
  const total = balances.reduce((s, x) => s + x.bal, 0);
  const dues = staff.map((e) => ({ e, due: salaryDue(data, e.id) })).filter((x) => x.due !== 0).sort((a, b) => b.due - a.due);
  const dueTotal = dues.reduce((s, x) => s + x.due, 0);

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>Balances</h1>
          <p className="muted">You owe staff <b>{rupees(dueTotal)}</b> · staff owe you <b>{rupees(total)}</b></p>
        </div>
        <div className="head-actions">
          <button className="btn ghost" onClick={() => setForm({ kind: "REPAID" })}><HandCoins size={18} /> Paid back</button>
          <button className="btn ghost" onClick={() => setPayKept({})} disabled={!dueTotal}><PiggyBank size={18} /> Pay out kept</button>
          <button className="btn primary" onClick={() => setForm({ kind: "GIVEN" })}><Plus size={18} /> Give advance</button>
        </div>
      </header>

      <section className="card">
        <div className="section-head"><h3><PiggyBank size={18} /> Salary kept with you</h3><b>{rupees(dueTotal)}</b></div>
        {dues.length ? (
          <ul className="list">
            {dues.map(({ e, due }) => {
              const months = dueBreakdown(data, e.id).months.filter((m) => m.remaining > 0).map((m) => monthLabel(m.month).slice(0, 3));
              return (
                <li key={e.id} className="col">
                  <div className="row-line clickable" onClick={() => setOpenDue(openDue === e.id ? null : e.id)}>
                    <Avatar name={e.name} />
                    <div className="grow"><b>{e.name}</b><small>{months.length ? months.join(", ") : "—"} · tap for details</small></div>
                    <span className="amt neg">{rupees(due)}</span>
                    <button className="btn small ghost" onClick={(ev) => { ev.stopPropagation(); setPayKept({ employeeId: e.id }); }}>Pay out</button>
                  </div>
                  {openDue === e.id && <div className="indent"><DueDetail employeeId={e.id} /></div>}
                </li>
              );
            })}
          </ul>
        ) : <Empty>No salary kept with you. On Payroll, "Pay salary" with a lower amount keeps the rest here.</Empty>}
      </section>

      <section className="card">
        <h3>Advances owed by staff</h3>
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
        <h3>All advance entries</h3>
        <AdvanceLedger employees={staff} />
      </section>

      {payKept && <PayKeptForm employees={staff} employeeId={payKept.employeeId} onClose={() => setPayKept(null)} />}
      {form && <AdvanceForm employees={staff} kind={form.kind} employeeId={form.employeeId} onClose={() => setForm(null)} />}
    </div>
  );
}
