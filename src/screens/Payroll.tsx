import { AlertTriangle, CheckCircle2, ChevronLeft, ChevronRight, FileText, Minus, PiggyBank, Plus, Trash2, Undo2 } from "lucide-react";
import { salaryDue } from "../domain/dues";
import { Fragment, useMemo, useState } from "react";
import { monthLabel, monthOf, shiftMonth, todayIso } from "../domain/dates";
import { computePay, isEmployedIn, isStale, markPaidRecords, payrollId, undoPaidRecords, type PayFigures } from "../domain/payroll";
import { newId, remove, save, saveMany, useStore } from "../store";
import type { AdjustmentKind, Employee, Payroll as PayrollRec } from "../types";
import { byName, Empty, Field, liveRows, Modal, num, rupees } from "../ui";
import { Payslip } from "./Payslip";

const blankPayroll = (month: string, employeeId: string): PayrollRec => ({
  id: payrollId(month, employeeId), updatedAt: "", month, employeeId, status: "DRAFT", recovery: -1,
  salary: 0, daily: 0, daysInMonth: 0, employedDays: 0, unpaidDays: 0, earned: 0, additions: 0, deductions: 0, net: 0, held: 0, paidOn: "", paidVia: "", paidAt: "",
});

function defaultMonth(): string {
  const t = todayIso();
  // Early in the month the owner is usually paying last month's salary.
  return Number(t.slice(8)) <= 10 ? shiftMonth(monthOf(t), -1) : monthOf(t);
}

function AdjustmentForm({ employee, month, kind, onClose }: { employee: Employee; month: string; kind: AdjustmentKind; onClose: () => void }) {
  const [label, setLabel] = useState("");
  const [amount, setAmount] = useState("");
  const amt = num(amount);
  const presets = kind === "ADD" ? ["Bonus", "Overtime", "Festival", "Incentive"] : ["Food bill", "Damage", "Fine", "Phone recharge"];
  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!label.trim() || amt <= 0) return;
    save("adjustments", [{ id: newId("ADJ"), updatedAt: "", employeeId: employee.id, month, kind, label: label.trim(), amount: amt }]);
    onClose();
  }
  return (
    <Modal title={`${kind === "ADD" ? "Add to" : "Deduct from"} ${employee.name}'s ${monthLabel(month)} salary`} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <Field label="What for"><input value={label} onChange={(e) => setLabel(e.target.value)} required maxLength={80} autoFocus /></Field>
        <div className="chips">{presets.map((p) => <button type="button" key={p} className="chip" onClick={() => setLabel(p)}>{p}</button>)}</div>
        <Field label="Amount (₹)"><input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ""))} required /></Field>
        {kind === "DEDUCT" && <p className="muted small">Advances are cut separately on the payroll card. Use this for other deductions.</p>}
        <div className="actions">
          <button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
          <button className="btn primary" disabled={!label.trim() || amt <= 0}>Save</button>
        </div>
      </form>
    </Modal>
  );
}

function PayModal({ employee, f, onClose }: { employee: Employee; f: PayFigures; onClose: () => void }) {
  const data = useStore((s) => s.data);
  const [paidOn, setPaidOn] = useState(todayIso());
  const [via, setVia] = useState("Cash");
  const [nowText, setNowText] = useState(String(f.net));
  const paidNow = Math.min(f.net, Math.max(0, num(nowText)));
  const held = Math.round((f.net - paidNow) * 100) / 100;
  const dueBefore = salaryDue(data, employee.id);
  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (held > 0 && !confirm(`Keep ${rupees(held)} of ${employee.name}'s ${monthLabel(f.month)} salary with you? Salary due becomes ${rupees(dueBefore + held)}.`)) return;
    const { payroll, advances } = markPaidRecords(f, paidOn, via, new Date().toISOString(), paidNow);
    saveMany({ payrolls: [payroll], advances });
    onClose();
  }
  return (
    <Modal title={`Pay ${employee.name}`} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <div className="pay-summary">
          <div><span>{monthLabel(f.month)} salary</span><b>{rupees(f.available)}</b></div>
          {f.recovery > 0 && <div><span>Advance cut</span><b>−{rupees(f.recovery)}</b></div>}
          <div className="total"><span>Net pay</span><b>{rupees(f.net)}</b></div>
          {f.advanceBefore - f.recovery + f.shortfall > 0 && <div className="muted"><span>Advance still owed after this</span><b>{rupees(f.advanceBefore - f.recovery + f.shortfall)}</b></div>}
        </div>
        {f.attendance.unmarked > 0 && <p className="warn-box"><AlertTriangle size={16} /> {f.attendance.unmarked} day(s) not marked. They are paid as worked.</p>}
        <Field label="Amount paid now (₹)">
          <input inputMode="decimal" value={nowText} onChange={(e) => setNowText(e.target.value.replace(/[^\d.]/g, ""))} />
        </Field>
        <div className="chips">
          <button type="button" className={`chip ${paidNow === f.net ? "on" : ""}`} onClick={() => setNowText(String(f.net))}>Pay full {rupees(f.net)}</button>
          <button type="button" className={`chip ${paidNow === 0 ? "on" : ""}`} onClick={() => setNowText("0")}>Keep all with me</button>
        </div>
        {held > 0 && <p className="info-box"><span>{rupees(held)} stays with you as salary due. {employee.name}'s total salary due becomes <b>{rupees(dueBefore + held)}</b>.</span></p>}
        <div className="row2">
          <Field label={paidNow > 0 ? "Paid on" : "Date"}><input type="date" value={paidOn} onChange={(e) => setPaidOn(e.target.value)} required /></Field>
          {paidNow > 0 && (
            <Field label="Paid by">
              <div className="seg">{["Cash", "UPI", "Bank"].map((v) => <button type="button" key={v} className={via === v ? "on" : ""} onClick={() => setVia(v)}>{v}</button>)}</div>
            </Field>
          )}
        </div>
        {employee.upi && via === "UPI" && paidNow > 0 && <p className="muted small">UPI: <b>{employee.upi}</b></p>}
        <div className="actions">
          <button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
          <button className="btn primary">{paidNow === 0 && f.net > 0 ? "Keep with me" : held > 0 ? "Save part payment" : "Mark paid"}</button>
        </div>
      </form>
    </Modal>
  );
}

function RecoveryInput({ f, record }: { f: PayFigures; record?: PayrollRec }) {
  const [text, setText] = useState<string | null>(null);
  const commit = (v: number) => {
    const val = Math.max(0, Math.min(f.maxRecovery, v));
    save("payrolls", [{ ...(record ?? blankPayroll(f.month, f.employeeId)), recovery: val }]);
    setText(null);
  };
  return (
    <div className="recovery">
      <label>
        <span>Cut from advance</span>
        <input
          inputMode="decimal"
          value={text ?? String(f.recovery)}
          onChange={(e) => setText(e.target.value.replace(/[^\d.]/g, ""))}
          onBlur={() => text !== null && commit(num(text))}
          onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
        />
      </label>
      <div className="chips">
        <button type="button" className={`chip ${f.recovery === 0 ? "on" : ""}`} onClick={() => commit(0)}>Skip this month</button>
        {f.maxRecovery >= 1000 && <button type="button" className="chip" onClick={() => commit(Math.round(f.maxRecovery / 2))}>Half</button>}
        <button type="button" className={`chip ${f.recovery === f.maxRecovery ? "on" : ""}`} onClick={() => commit(f.maxRecovery)}>All {rupees(f.maxRecovery)}</button>
      </div>
    </div>
  );
}

function PayCard({ employee, f, record, onPayslip }: { employee: Employee; f: PayFigures; record?: PayrollRec; onPayslip: () => void }) {
  const data = useStore((s) => s.data);
  const advances = data.advances;
  const [adj, setAdj] = useState<AdjustmentKind | null>(null);
  const [paying, setPaying] = useState(false);
  const paid = record?.status === "PAID";
  const stale = paid && isStale(record!, f);
  const a = f.attendance;

  function undo() {
    const due = salaryDue(data, employee.id);
    if (record!.held > 0 && due - record!.held < 0) {
      alert(`Can't undo: ${rupees(record!.held - due)} of this month's kept salary has already been paid out of salary due. Delete those salary-due payments first (Balances screen).`);
      return;
    }
    if (!confirm(`Undo the ${monthLabel(f.month)} payment to ${employee.name}? The month goes back to unpaid and its advance cut is reversed.`)) return;
    const r = undoPaidRecords(record!, advances, new Date().toISOString());
    saveMany({ payrolls: [r.payroll], advances: r.advances });
  }

  return (
    <article className={`card pay-card ${paid ? "paid" : ""}`}>
      <div className="pay-head">
        <div className="grow"><b>{employee.name}</b><small>{employee.role || "Staff"} · {rupees(employee.salary)}/month</small></div>
        {!paid ? <span className="tag">Not paid</span>
          : record!.held <= 0 ? <span className="tag ok"><CheckCircle2 size={14} /> Paid {record!.paidOn.slice(8)}/{record!.paidOn.slice(5, 7)} · {record!.paidVia}</span>
          : record!.held >= record!.net ? <span className="tag info"><PiggyBank size={14} /> Kept with owner</span>
          : <span className="tag info"><PiggyBank size={14} /> Paid {rupees(record!.net - record!.held)} · kept {rupees(record!.held)}</span>}
      </div>

      <div className="att-summary">
        <span className="pill present">P {a.present}</span>
        <span className="pill half">½ {a.half}</span>
        <span className="pill off">Off {a.paidOff}</span>
        <span className="pill absent">A {a.absent}</span>
        {a.unmarked > 0 && !paid && <span className="pill missing">Not marked {a.unmarked}</span>}
      </div>

      <dl className="figures">
        {f.employedDays < f.daysInMonth && <><dt>Days employed</dt><dd>{f.employedDays} of {f.daysInMonth}</dd></>}
        <dt>Unpaid days</dt><dd>{f.unpaidDays} × {rupees(f.daily)}</dd>
        <dt>Salary earned</dt><dd>{rupees(paid ? record!.earned : f.earned)}</dd>
        {f.adjustments.map((x) => (
          <Fragment key={x.id}>
            <dt>{x.kind === "ADD" ? "+" : "−"} {x.label}</dt>
            <dd>
              {x.kind === "ADD" ? "+" : "−"}{rupees(x.amount)}
              {!paid && <button className="icon-btn tiny" aria-label={`Remove ${x.label}`} onClick={() => confirm(`Remove "${x.label}" ${rupees(x.amount)}?`) && remove("adjustments", x)}><Trash2 size={14} /></button>}
            </dd>
          </Fragment>
        ))}
        {f.advanceBefore > 0 && <><dt>Advance owed</dt><dd>{rupees(f.advanceBefore)}</dd></>}
        {paid && record!.recovery > 0 && <><dt>Advance cut</dt><dd>−{rupees(record!.recovery)}</dd></>}
        {paid && record!.held > 0 && <><dt>Kept with owner</dt><dd>{rupees(record!.held)}</dd></>}
      </dl>

      {!paid && f.maxRecovery > 0 && <RecoveryInput key={`${f.recovery}`} f={f} record={record} />}
      {!paid && f.shortfall > 0 && <p className="warn-box"><AlertTriangle size={16} /> Deductions are {rupees(f.shortfall)} more than the salary. That amount moves to the advance balance when paid.</p>}
      {stale && <p className="warn-box"><AlertTriangle size={16} /> Attendance or extras changed after payment. Now it works out to {rupees(f.net)}. Undo and pay again to fix the payslip.</p>}

      <div className="net"><span>Net pay</span><b>{rupees(paid ? record!.net : f.net)}</b></div>

      <div className="card-actions">
        {!paid && <>
          <button className="btn small ghost" onClick={() => setAdj("ADD")}><Plus size={14} /> Bonus</button>
          <button className="btn small ghost" onClick={() => setAdj("DEDUCT")}><Minus size={14} /> Deduct</button>
        </>}
        <button className="btn small ghost" onClick={onPayslip}><FileText size={14} /> Payslip</button>
        {paid
          ? <button className="btn small ghost" onClick={undo}><Undo2 size={14} /> Undo</button>
          : <button className="btn small primary" onClick={() => setPaying(true)}>Pay salary</button>}
      </div>
      {adj && <AdjustmentForm employee={employee} month={f.month} kind={adj} onClose={() => setAdj(null)} />}
      {paying && <PayModal employee={employee} f={f} onClose={() => setPaying(false)} />}
    </article>
  );
}

export function Payroll() {
  const data = useStore((s) => s.data);
  const [month, setMonth] = useState(defaultMonth);
  const [slipFor, setSlipFor] = useState<string | null>(null);
  const today = todayIso();
  const staff = useMemo(() => liveRows(data.employees).filter((e) => isEmployedIn(e, month)).sort(byName), [data.employees, month]);
  const records = new Map(liveRows(data.payrolls).filter((p) => p.month === month).map((p) => [p.employeeId, p]));
  const rows = staff.map((e) => ({ e, f: computePay(data, e, month, today), r: records.get(e.id) }));
  const netOf = (x: (typeof rows)[number]) => (x.r?.status === "PAID" ? x.r.net : x.f.net);
  const total = rows.reduce((s, x) => s + netOf(x), 0);
  const paidTotal = rows.filter((x) => x.r?.status === "PAID").reduce((s, x) => s + netOf(x), 0);
  const keptTotal = rows.reduce((s, x) => s + (x.r?.status === "PAID" ? x.r.held || 0 : 0), 0);
  const paidCount = rows.filter((x) => x.r?.status === "PAID").length;
  const slip = rows.find((x) => x.e.id === slipFor);

  return (
    <div className="page">
      <header className="page-head">
        <h1>Payroll</h1>
        <div className="date-nav compact">
          <button className="icon-btn" onClick={() => setMonth(shiftMonth(month, -1))} aria-label="Previous month"><ChevronLeft /></button>
          <b>{monthLabel(month)}</b>
          <button className="icon-btn" onClick={() => setMonth(shiftMonth(month, 1))} disabled={month >= monthOf(today)} aria-label="Next month"><ChevronRight /></button>
        </div>
      </header>
      {month === monthOf(today) && <p className="info-box">This month isn't over yet. Figures so far, with unmarked future days not counted.</p>}
      <div className="stats">
        <div className="stat"><small>Total net pay</small><b>{rupees(total)}</b></div>
        <div className="stat"><small>Done</small><b>{paidCount}/{rows.length}</b></div>
        <div className="stat"><small>Not done yet</small><b>{rupees(Math.round((total - paidTotal) * 100) / 100)}</b></div>
        {keptTotal > 0 && <div className="stat"><small>Kept with you</small><b>{rupees(keptTotal)}</b></div>}
      </div>
      {rows.length ? (
        <div className="pay-grid">
          {rows.map(({ e, f, r }) => <PayCard key={e.id} employee={e} f={f} record={r} onPayslip={() => setSlipFor(e.id)} />)}
        </div>
      ) : <Empty>No staff were employed in {monthLabel(month)}.</Empty>}
      {slip && <Payslip employee={slip.e} f={slip.f} record={slip.r} onClose={() => setSlipFor(null)} />}
    </div>
  );
}
