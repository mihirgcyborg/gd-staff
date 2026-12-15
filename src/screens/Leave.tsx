import { useMemo, useState } from "react";
import { dateLabel, shiftDate, shortDate, todayIso } from "../domain/dates";
import { datesBetween, HOLIDAY_PREFIX, leaveRuns, planLeave, planLeaveEdit, type LeaveRun } from "../domain/leave";
import { DAY_BASIS } from "../domain/payroll";
import { save, useStore } from "../store";
import type { AttendanceStatus, Employee } from "../types";
import { Empty, Field, liveRows, Modal, rupees } from "../ui";
import { Pencil } from "lucide-react";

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

export function LeaveModal({ employees, employeeId, run, onClose }: { employees: Employee[]; employeeId?: string; run?: LeaveRun; onClose: () => void }) {
  const data = useStore((s) => s.data);
  const today = todayIso();
  const [emp, setEmp] = useState(run?.employeeId ?? employeeId ?? "");
  const [from, setFrom] = useState(run?.from ?? today);
  const [to, setTo] = useState(run?.to ?? today);
  const [status, setStatus] = useState<AttendanceStatus>(run?.status ?? "Absent");
  const [reason, setReason] = useState(run?.reason ?? "");
  const [overwrite, setOverwrite] = useState(false);
  const person = employees.find((e) => e.id === emp);
  const dates = datesBetween(from, to);
  const plan = useMemo(
    () => (run && person ? planLeaveEdit(data, person, run, from, to, status, reason.trim(), overwrite, today)
      : { ...planLeave(data, person ? [person] : [], dates, status, reason.trim(), overwrite), removed: [], backToPresent: 0 }),
    [data, person, run, from, to, status, reason, overwrite, today],
  );
  const marked = overwrite ? plan.changedDays : plan.keptDays;
  const cut = status === "Absent" && person ? (person.salary / DAY_BASIS) * (run ? dates.length - plan.paidMonthDays : plan.records.length) : 0;
  const hasChanges = plan.records.length > 0 || plan.removed.length > 0;

  function cancelLeave() {
    if (!run || !person) return;
    const all = planLeaveEdit(data, person, run, run.from, "", status, reason, false, today);
    const past = all.backToPresent, future = all.removed.length - past;
    if (!all.removed.length) return alert("This leave is in a month that's already paid, so it can't be changed.");
    if (!confirm(`Cancel ${person.name}'s leave (${shortDate(run.from)} to ${shortDate(run.to)})?${past ? ` ${past} past day(s) become Present.` : ""}${future ? ` ${future} upcoming day(s) become unmarked.` : ""}`)) return;
    save("attendance", all.removed);
    onClose();
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!person || !hasChanges || !reason.trim()) return;
    if (run) {
      const bits = [
        plan.newDays && `${plan.newDays} day(s) added`,
        plan.backToPresent && `${plan.backToPresent} past day(s) back to Present`,
        plan.removed.length - plan.backToPresent && `${plan.removed.length - plan.backToPresent} upcoming day(s) removed`,
        plan.changedDays && `${plan.changedDays} other marked day(s) changed`,
      ].filter(Boolean);
      if (!confirm(`Change ${person.name}'s leave to ${shortDate(from)} – ${shortDate(to)} (${status === "Absent" ? "no pay" : "paid"})?${bits.length ? `\n${bits.join(", ")}.` : ""}`)) return;
      save("attendance", [...plan.records, ...plan.removed]);
      onClose();
      return;
    }
    if (!plan.records.length) return;
    const msg = `Mark ${person.name} ${status === "Absent" ? "Absent (no pay)" : "Paid Off"} for ${plan.records.length} day(s), ${shortDate(from)} to ${shortDate(to)}?`
      + (plan.changedDays ? ` ${plan.changedDays} already-marked day(s) will change.` : "")
      + (cut ? ` About ${rupees(Math.round(cut))} will be cut from salary.` : "");
    if (!confirm(msg)) return;
    save("attendance", plan.records);
    onClose();
  }

  return (
    <Modal title={run ? "Edit leave" : "Mark leave"} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <Field label="Employee">
          <select value={emp} onChange={(e) => setEmp(e.target.value)} required disabled={!!employeeId || !!run}>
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
        {run && person && (
          <div className="pay-summary">
            <div className="total"><span>{dates.length} day(s) of leave</span><b>{shortDate(from)} – {shortDate(to)}</b></div>
            {plan.newDays > 0 && <small>+{plan.newDays} day(s) added</small>}
            {plan.backToPresent > 0 && <small>{plan.backToPresent} past day(s) go back to Present</small>}
            {plan.removed.length - plan.backToPresent > 0 && <small>{plan.removed.length - plan.backToPresent} upcoming day(s) removed</small>}
            {plan.paidMonthDays > 0 && <small>{plan.paidMonthDays} day(s) in a paid month are not changed</small>}
            {!hasChanges && <small>No changes yet. Change the dates, pay or reason.</small>}
          </div>
        )}
        {run && person && marked > 0 && (
          <label className="check">
            <input type="checkbox" checked={overwrite} onChange={(e) => setOverwrite(e.target.checked)} />
            <span>{overwrite ? `Changing ${marked} other day(s) already marked` : `${marked} other day(s) in this range are already marked (e.g. Present) and are kept. Tick to change them too.`}</span>
          </label>
        )}
        {run && cut > 0 && <p className="muted small">With this leave, about {rupees(Math.round(cut))} is cut from salary ({dates.length - plan.paidMonthDays} × {rupees(Math.round((person!.salary / DAY_BASIS) * 100) / 100)}).</p>}
        {!run && person && dates.length > 0 && (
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
          {run && <button type="button" className="btn ghost danger" onClick={cancelLeave}>Cancel this leave</button>}
          <button type="button" className="btn ghost" onClick={onClose}>Close</button>
          <button className="btn primary" disabled={!person || !hasChanges || !reason.trim()}>{run ? "Save changes" : "Save leave"}</button>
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

// Leaves to show: every leave of one person, or everyone's current and
// upcoming leave. Tap one to extend, shorten, change or cancel it.
export function LeaveList({ employees, employeeId, upcomingOnly }: { employees: Employee[]; employeeId?: string; upcomingOnly?: boolean }) {
  const data = useStore((s) => s.data);
  const [editing, setEditing] = useState<LeaveRun | null>(null);
  const today = todayIso();
  const names = new Map(employees.map((e) => [e.id, e.name]));
  const runs = employees
    .filter((e) => !employeeId || e.id === employeeId)
    .flatMap((e) => leaveRuns(liveRows(data.attendance), e.id))
    .filter((r) => !upcomingOnly || r.to >= today)
    .filter((r) => upcomingOnly || r.to >= shiftDate(today, -92))
    .sort((a, b) => (upcomingOnly ? a.from.localeCompare(b.from) : b.from.localeCompare(a.from)));
  if (!runs.length) return <Empty>{upcomingOnly ? "Nobody is on leave or has leave coming up." : "No leave in the last 3 months."}</Empty>;
  return (
    <>
      <ul className="ledger">
        {runs.map((r) => {
          const n = r.days.length;
          const now = r.from <= today && r.to >= today;
          return (
            <li key={`${r.employeeId}|${r.from}`} className="clickable" onClick={() => setEditing(r)}>
              <div>
                <b>{!employeeId && `${names.get(r.employeeId)} · `}{shortDate(r.from)}{r.to !== r.from && ` – ${shortDate(r.to)}`}</b>
                <small>{n} day{n > 1 ? "s" : ""} · {r.status === "Absent" ? "no pay" : "paid"}{r.reason && ` · ${r.reason}`}</small>
              </div>
              {now ? <span className="tag info">On leave</span> : r.from > today ? <span className="tag">Upcoming</span> : null}
              <span className="icon-btn" aria-hidden><Pencil size={16} /></span>
            </li>
          );
        })}
      </ul>
      {editing && <LeaveModal employees={employees} run={editing} onClose={() => setEditing(null)} />}
    </>
  );
}

