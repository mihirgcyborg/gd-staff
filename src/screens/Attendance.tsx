import { CalendarDays, CheckCheck, ChevronLeft, ChevronRight, List } from "lucide-react";
import { useMemo, useState } from "react";
import { dateLabel, monthDates, monthLabel, monthOf, shiftDate, shiftMonth, todayIso } from "../domain/dates";
import { attendanceId, employedDates, isEmployedIn } from "../domain/payroll";
import { save, useStore } from "../store";
import type { Attendance as Att, AttendanceStatus, Employee } from "../types";
import { Avatar, byName, Empty, Field, liveRows, Modal } from "../ui";

const STATUSES: { s: AttendanceStatus; short: string; cls: string }[] = [
  { s: "Present", short: "P", cls: "present" },
  { s: "Half Day", short: "½", cls: "half" },
  { s: "Paid Off", short: "Off", cls: "off" },
  { s: "Absent", short: "A", cls: "absent" },
];
const CLS: Record<AttendanceStatus, string> = { Present: "present", "Half Day": "half", "Paid Off": "off", Absent: "absent" };

function ReasonModal({ employee, date, current, onClose }: { employee: Employee; date: string; current?: Att; onClose: () => void }) {
  const [reason, setReason] = useState(current?.status === "Absent" ? current.reason : "");
  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!reason.trim()) return;
    save("attendance", [{ id: attendanceId(employee.id, date), updatedAt: "", employeeId: employee.id, date, status: "Absent", reason: reason.trim() }]);
    onClose();
  }
  return (
    <Modal title={`${employee.name} absent`} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <p className="muted">{dateLabel(date)} · unpaid day. If the owner is paying for this day, choose <b>Paid Off</b> instead.</p>
        <Field label="Reason">
          <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} autoFocus required placeholder="e.g. sick, went home, no information" />
        </Field>
        <div className="chips">
          {["Sick", "Went to village", "No information", "Personal work"].map((r) => <button type="button" key={r} className="chip" onClick={() => setReason(r)}>{r}</button>)}
        </div>
        <div className="actions">
          <button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
          <button className="btn primary" disabled={!reason.trim()}>Mark absent</button>
        </div>
      </form>
    </Modal>
  );
}

function DayView({ date, setDate, staff, attendance }: { date: string; setDate: (d: string) => void; staff: Employee[]; attendance: Att[] }) {
  const [absentFor, setAbsentFor] = useState<Employee | null>(null);
  const today = todayIso();
  const working = staff.filter((e) => (!e.joined || e.joined <= date) && (!e.left || e.left >= date));
  const byEmp = new Map(liveRows(attendance).filter((a) => a.date === date).map((a) => [a.employeeId, a]));
  const unmarked = working.filter((e) => !byEmp.has(e.id));
  const counts = STATUSES.map((x) => ({ ...x, n: working.filter((e) => byEmp.get(e.id)?.status === x.s).length }));

  function mark(e: Employee, status: AttendanceStatus) {
    const cur = byEmp.get(e.id);
    if (status === "Absent") return setAbsentFor(e);
    if (cur?.status === status) return;
    if (cur && !confirm(`Change ${e.name} on ${dateLabel(date)} from ${cur.status} to ${status}?`)) return;
    save("attendance", [{ id: attendanceId(e.id, date), updatedAt: "", employeeId: e.id, date, status, reason: "" }]);
  }

  function allPresent() {
    if (!confirm(`Mark ${unmarked.length} unmarked staff Present on ${dateLabel(date)}?`)) return;
    save("attendance", unmarked.map((e) => ({ id: attendanceId(e.id, date), updatedAt: "", employeeId: e.id, date, status: "Present" as const, reason: "" })));
  }

  return (
    <>
      <div className="date-nav">
        <button className="icon-btn" onClick={() => setDate(shiftDate(date, -1))} aria-label="Previous day"><ChevronLeft /></button>
        <label className="date-pick">
          <b>{date === today ? "Today" : dateLabel(date)}</b>
          {date === today && <small>{dateLabel(date)}</small>}
          <input type="date" value={date} max={today} onChange={(e) => e.target.value && setDate(e.target.value)} />
        </label>
        <button className="icon-btn" onClick={() => setDate(shiftDate(date, 1))} disabled={date >= today} aria-label="Next day"><ChevronRight /></button>
      </div>
      <div className="count-row">
        {counts.map((c) => <span key={c.s} className={`pill ${c.cls}`}>{c.s} {c.n}</span>)}
        {unmarked.length > 0 && <span className="pill">Not marked {unmarked.length}</span>}
      </div>
      <section className="card">
        {working.length ? (
          <ul className="list att-list">
            {working.map((e) => {
              const cur = byEmp.get(e.id);
              return (
                <li key={e.id}>
                  <Avatar name={e.name} />
                  <div className="grow">
                    <b>{e.name}</b>
                    <small>{cur?.status === "Absent" ? <button className="link" onClick={() => setAbsentFor(e)}>{cur.reason || "No reason"} · edit</button> : e.role}</small>
                  </div>
                  <div className="att-btns" role="group" aria-label={`Attendance for ${e.name}`}>
                    {STATUSES.map((x) => (
                      <button key={x.s} title={x.s} aria-pressed={cur?.status === x.s} className={cur?.status === x.s ? `on ${x.cls}` : ""} onClick={() => mark(e, x.s)}>{x.short}</button>
                    ))}
                  </div>
                </li>
              );
            })}
          </ul>
        ) : <Empty>Nobody was working on this date.</Empty>}
      </section>
      {unmarked.length > 0 && (
        <button className="btn primary block" onClick={allPresent}><CheckCheck size={18} /> Mark the other {unmarked.length} Present</button>
      )}
      <p className="muted small legend">P Present · ½ Half day (half pay) · Off Paid off (full pay) · A Absent (no pay)</p>
      {absentFor && <ReasonModal employee={absentFor} date={date} current={byEmp.get(absentFor.id)} onClose={() => setAbsentFor(null)} />}
    </>
  );
}

function MonthView({ month, setMonth, staff, attendance, openDay }: { month: string; setMonth: (m: string) => void; staff: Employee[]; attendance: Att[]; openDay: (d: string) => void }) {
  const today = todayIso();
  const dates = monthDates(month);
  const people = staff.filter((e) => isEmployedIn(e, month));
  const map = new Map(liveRows(attendance).filter((a) => monthOf(a.date) === month).map((a) => [`${a.employeeId}|${a.date}`, a]));
  return (
    <>
      <div className="date-nav">
        <button className="icon-btn" onClick={() => setMonth(shiftMonth(month, -1))} aria-label="Previous month"><ChevronLeft /></button>
        <b>{monthLabel(month)}</b>
        <button className="icon-btn" onClick={() => setMonth(shiftMonth(month, 1))} disabled={month >= monthOf(today)} aria-label="Next month"><ChevronRight /></button>
      </div>
      <section className="card scroll-x">
        {people.length ? (
          <table className="grid">
            <thead>
              <tr><th className="sticky">Name</th>{dates.map((d) => <th key={d} className={d === today ? "today" : ""}><button className="link" onClick={() => openDay(d)} disabled={d > today}>{Number(d.slice(8))}</button></th>)}</tr>
            </thead>
            <tbody>
              {people.map((e) => {
                const emp = new Set(employedDates(e, month));
                return (
                  <tr key={e.id}>
                    <th className="sticky">{e.name}</th>
                    {dates.map((d) => {
                      const a = map.get(`${e.id}|${d}`);
                      const short = a ? STATUSES.find((x) => x.s === a.status)!.short : "";
                      return <td key={d} title={a ? `${a.status}${a.reason ? `: ${a.reason}` : ""}` : ""} className={!emp.has(d) ? "na" : a ? CLS[a.status] : d <= today ? "missing" : ""}>{emp.has(d) ? short : ""}</td>;
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : <Empty>No staff this month.</Empty>}
      </section>
      <p className="muted small legend">Tap a date to mark that day. Red outline = not marked yet.</p>
    </>
  );
}

export function Attendance() {
  const { employees, attendance } = useStore((s) => s.data);
  const [view, setView] = useState<"day" | "month">("day");
  const [date, setDate] = useState(todayIso());
  const [month, setMonth] = useState(monthOf(todayIso()));
  const staff = useMemo(() => liveRows(employees).sort(byName), [employees]);
  return (
    <div className="page">
      <header className="page-head">
        <h1>Attendance</h1>
        <div className="seg">
          <button className={view === "day" ? "on" : ""} onClick={() => setView("day")}><List size={16} /> Day</button>
          <button className={view === "month" ? "on" : ""} onClick={() => { setMonth(monthOf(date)); setView("month"); }}><CalendarDays size={16} /> Month</button>
        </div>
      </header>
      {view === "day"
        ? <DayView date={date} setDate={setDate} staff={staff} attendance={attendance} />
        : <MonthView month={month} setMonth={setMonth} staff={staff} attendance={attendance} openDay={(d) => { setDate(d); setView("day"); }} />}
    </div>
  );
}
