import { useMemo, useState } from "react";
import { dateLabel, shortDate, todayIso } from "../domain/dates";
import { datesBetween, HOLIDAY_PREFIX, planLeave } from "../domain/leave";
import { DAY_BASIS } from "../domain/payroll";
import { save, useStore } from "../store";
import type { AttendanceStatus, Employee } from "../types";
import { Field, Modal, rupees } from "../ui";

function Summary({ plan, what }: { plan: ReturnType<typeof planLeave>; what: string }) {
  const parts = [
    plan.paidMonthDays && `${plan.paidMonthDays} day(s) skipped: that month is already paid`,
    plan.notEmployed && `${plan.notEmployed} skipped: not working then`,
    plan.same && `${plan.same} already marked this way`,
  ].filter(Boolean);
  return (
    <div className="pay-summary">
      <div className="total"><span>{what}</span><b>{plan.records.length}</b></div>
      {parts.map((p) => <small key={String(p)}>{p}</small>)}
    </div>
  );
}

export function LeaveModal({ employees, employeeId, onClose }: { employees: Employee[]; employeeId?: string; onClose: () => void }) {
  const data = useStore((s) => s.data);
  const [emp, setEmp] = useState(employeeId ?? "");
  const [from, setFrom] = useState(todayIso());
  const [to, setTo] = useState(todayIso());
  const [status, setStatus] = useState<AttendanceStatus>("Absent");
  const [reason, setReason] = useState("");
  const [overwrite, setOverwrite] = useState(false);
  const person = employees.find((e) => e.id === emp);
  const dates = datesBetween(from, to);
  const plan = useMemo(() => planLeave(data, person ? [person] : [], dates, status, reason.trim(), overwrite), [data, person, from, to, status, reason, overwrite]);
  const marked = overwrite ? plan.changedDays : plan.keptDays;
  const cut = status === "Absent" && person ? (person.salary / DAY_BASIS) * plan.records.length : 0;

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!person || !plan.records.length || !reason.trim()) return;
    const msg = `Mark ${person.name} ${status === "Absent" ? "Absent (no pay)" : "Paid Off"} for ${plan.records.length} day(s), ${shortDate(from)} to ${shortDate(to)}?`
      + (plan.changedDays ? ` ${plan.changedDays} already-marked day(s) will change.` : "")
      + (cut ? ` About ${rupees(Math.round(cut))} will be cut from salary.` : "");
    if (!confirm(msg)) return;
    save("attendance", plan.records);
    onClose();
  }

  return (
    <Modal title="Mark leave" onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <Field label="Employee">
          <select value={emp} onChange={(e) => setEmp(e.target.value)} required disabled={!!employeeId}>
            <option value="">Choose…</option>
            {employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
          </select>
        </Field>
        <div className="row2">
          <Field label="From"><input type="date" value={from} onChange={(e) => { setFrom(e.target.value); if (e.target.value > to) setTo(e.target.value); }} required /></Field>
          <Field label="To (last day of leave)"><input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} required /></Field>
        </div>
        <Field label="Pay for these days">
          <div className="seg">
            <button type="button" className={status === "Absent" ? "on" : ""} onClick={() => setStatus("Absent")}>Absent · no pay</button>
            <button type="button" className={status === "Paid Off" ? "on" : ""} onClick={() => setStatus("Paid Off")}>Paid Off · full pay</button>
          </div>
        </Field>
        <Field label="Reason">
          <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} required placeholder="e.g. went to village, wedding, sick" />
        </Field>
        <div className="chips">{["Went to village", "Family function", "Sick", "Festival"].map((r) => <button type="button" key={r} className="chip" onClick={() => setReason(r)}>{r}</button>)}</div>
        {person && dates.length > 0 && (
          <>
            <Summary plan={plan} what={`${dates.length} day(s) · will mark`} />
            {marked > 0 && (
              <label className="check">
                <input type="checkbox" checked={overwrite} onChange={(e) => setOverwrite(e.target.checked)} />
                <span>{overwrite ? `Changing ${marked} day(s) already marked` : `${marked} day(s) already marked are kept as they are. Tick to change them too.`}</span>
              </label>
            )}
            {cut > 0 && <p className="muted small">About {rupees(Math.round(cut))} will be cut from salary ({plan.records.length} × {rupees(Math.round((person.salary / DAY_BASIS) * 100) / 100)}).</p>}
          </>
        )}
        <div className="actions">
          <button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
          <button className="btn primary" disabled={!person || !plan.records.length || !reason.trim()}>Save leave</button>
        </div>
      </form>
    </Modal>
  );
}

export function HolidayModal({ employees, onClose }: { employees: Employee[]; onClose: () => void }) {
  const data = useStore((s) => s.data);
  const [from, setFrom] = useState(todayIso());
  const [to, setTo] = useState(todayIso());
  const [name, setName] = useState("");
  const dates = datesBetween(from, to);
  const reason = `${HOLIDAY_PREFIX}${name.trim()}`;
  const plan = useMemo(() => planLeave(data, employees, dates, "Paid Off", reason, false), [data, employees, from, to, reason]);
  const people = new Set(plan.records.map((r) => r.employeeId)).size;

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim() || !plan.records.length) return;
    if (!confirm(`Mark ${name.trim()} as a paid holiday${dates.length > 1 ? ` (${dates.length} days)` : ` on ${dateLabel(from)}`} for ${people} staff?`)) return;
    save("attendance", plan.records);
    onClose();
  }

  return (
    <Modal title="Holiday for everyone" onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <p className="muted">Everyone working on these days is marked <b>Paid Off</b> (full pay).</p>
        <Field label="Holiday name"><input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required autoFocus placeholder="e.g. Diwali" /></Field>
        <div className="chips">{["Diwali", "Holi", "Ganesh Chaturthi", "Restaurant closed"].map((r) => <button type="button" key={r} className="chip" onClick={() => setName(r)}>{r}</button>)}</div>
        <div className="row2">
          <Field label="From"><input type="date" value={from} onChange={(e) => { setFrom(e.target.value); if (e.target.value > to) setTo(e.target.value); }} required /></Field>
          <Field label="To"><input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} required /></Field>
        </div>
        {dates.length > 0 && <Summary plan={plan} what={`${people} staff · days to mark`} />}
        {plan.keptDays > 0 && <p className="muted small">{plan.keptDays} day(s) already marked are kept, so anyone marked Present who worked the holiday stays Present.</p>}
        <div className="actions">
          <button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
          <button className="btn primary" disabled={!name.trim() || !plan.records.length}>Mark holiday</button>
        </div>
      </form>
    </Modal>
  );
}
