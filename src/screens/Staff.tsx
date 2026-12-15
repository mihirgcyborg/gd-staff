import { Pencil, Phone, Plus, RotateCcw, Trash2, UserPlus } from "lucide-react";
import { useMemo, useState } from "react";
import { monthOf, todayIso } from "../domain/dates";
import { advanceBalance, summarizeAttendance } from "../domain/payroll";
import { newId, save, useStore } from "../store";
import type { Data, Employee } from "../types";
import { Avatar, byName, Empty, Field, liveRows, Modal, num, rupees } from "../ui";
import { AdvanceForm, AdvanceLedger, DueDetail, PayKeptForm } from "./Advances";
import { LeaveList, LeaveModal } from "./Leave";
import { salaryDue } from "../domain/dues";

export const isCurrent = (e: Employee, today = todayIso()) => !e.deleted && (!e.left || e.left >= today);

function EmployeeForm({ employee, onClose, onDeleted }: { employee?: Employee; onClose: () => void; onDeleted?: () => void }) {
  const data = useStore((s) => s.data);
  const [f, setF] = useState({
    name: employee?.name ?? "", phone: employee?.phone ?? "", role: employee?.role ?? "",
    salary: employee ? String(employee.salary) : "", joined: employee?.joined ?? todayIso(),
    left: employee?.left ?? "", upi: employee?.upi ?? "", notes: employee?.notes ?? "",
  });
  const up = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });
  const salary = num(f.salary);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!f.name.trim() || salary <= 0) return;
    if (employee && employee.salary !== salary && !confirm(`Change ${f.name}'s salary from ${rupees(employee.salary)} to ${rupees(salary)}? Months not yet paid will use the new salary.`)) return;
    if (!employee && !confirm(`Add ${f.name.trim()} with salary ${rupees(salary)} a month?`)) return;
    save("employees", [{
      id: employee?.id ?? newId("EMP"), updatedAt: "", name: f.name.trim(), phone: f.phone.trim(), role: f.role.trim(),
      salary, joined: f.joined, left: f.left, upi: f.upi.trim(), notes: f.notes.trim(),
    }]);
    onClose();
  }

  return (
    <Modal title={employee ? `Edit ${employee.name}` : "Add employee"} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <Field label="Name"><input value={f.name} onChange={up("name")} required autoFocus maxLength={80} /></Field>
        <div className="row2">
          <Field label="Role"><input value={f.role} onChange={up("role")} placeholder="Cook, Waiter…" maxLength={40} list="roles" /></Field>
          <Field label="Phone"><input value={f.phone} onChange={up("phone")} inputMode="tel" maxLength={20} /></Field>
        </div>
        <datalist id="roles">{["Cook", "Helper", "Waiter", "Captain", "Cleaner", "Cashier", "Manager", "Delivery"].map((r) => <option key={r} value={r} />)}</datalist>
        <Field label="Monthly salary (₹)" hint={salary > 0 ? `${rupees(Math.round((salary / 30) * 100) / 100)} per day (salary ÷ 30)` : undefined}>
          <input value={f.salary} onChange={(e) => setF({ ...f, salary: e.target.value.replace(/[^\d.]/g, "") })} inputMode="decimal" required />
        </Field>
        <div className="row2">
          <Field label="Joined on"><input type="date" value={f.joined} onChange={up("joined")} required /></Field>
          <Field label="Left on" hint="Leave empty while working"><input type="date" value={f.left} onChange={up("left")} min={f.joined} /></Field>
        </div>
        <Field label="UPI ID (for salary)"><input value={f.upi} onChange={up("upi")} maxLength={60} /></Field>
        <Field label="Notes"><textarea value={f.notes} onChange={up("notes")} rows={2} maxLength={300} /></Field>
        <div className="actions">
          <button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
          <button className="btn primary">{employee ? "Save" : "Add"}</button>
        </div>
        {employee && (
          <div className="danger-zone">
            <b>Remove from staff</b>
            {!employee.left && (
              <button type="button" className="btn ghost small" onClick={() => markLeft(employee, data, onClose)}>Mark as left today</button>
            )}
            <button type="button" className="btn ghost small danger" onClick={() => deleteEmployee(employee, data, onDeleted ?? onClose)}><Trash2 size={14} /> Delete</button>
            <small>"Left" keeps their history and payslips (best when they worked here). Delete is for someone added by mistake; it can be restored from the Staff list.</small>
          </div>
        )}
      </form>
    </Modal>
  );
}

function EmployeeDetail({ employee, onClose, staff }: { employee: Employee; onClose: () => void; staff: Employee[] }) {
  const data = useStore((s) => s.data);
  const [edit, setEdit] = useState(false);
  const [adv, setAdv] = useState<null | "GIVEN" | "REPAID">(null);
  const [payKept, setPayKept] = useState(false);
  const [leave, setLeave] = useState(false);
  const today = todayIso();
  const month = monthOf(today);
  const a = summarizeAttendance(data.attendance, employee, month, today);
  const balance = advanceBalance(data.advances, employee.id);
  const due = salaryDue(data, employee.id);

  return (
    <Modal title={employee.name} onClose={onClose} wide>
      <div className="detail-top">
        <Avatar name={employee.name} />
        <div className="grow">
          <b>{employee.role || "Staff"}</b>
          <small>{rupees(employee.salary)}/month · joined {employee.joined}{employee.left && ` · left ${employee.left}`}</small>
          {employee.phone && <a className="link" href={`tel:${employee.phone}`}><Phone size={14} /> {employee.phone}</a>}
        </div>
        <button className="btn ghost small" onClick={() => setLeave(true)}>Mark leave</button>
        <button className="btn ghost small" onClick={() => setEdit(true)}><Pencil size={16} /> Edit</button>
      </div>
      <div className="stats">
        <div className="stat"><small>Present</small><b>{a.present}</b></div>
        <div className="stat"><small>Half day</small><b>{a.half}</b></div>
        <div className="stat"><small>Paid off</small><b>{a.paidOff}</b></div>
        <div className="stat"><small>Absent</small><b>{a.absent}</b></div>
      </div>
      <p className="muted small">This month so far{a.unmarked ? ` · ${a.unmarked} day(s) not marked` : ""}</p>
      {due !== 0 && <>
        <div className="section-head">
          <h3>Salary kept with you: <span className="neg">{rupees(due)}</span></h3>
          <button className="btn small ghost" onClick={() => setPayKept(true)} disabled={due <= 0}>Pay out</button>
        </div>
        <DueDetail employeeId={employee.id} />
      </>}
      <div className="section-head">
        <h3>Advance balance: <span className={balance > 0 ? "neg" : ""}>{rupees(balance)}</span></h3>
        <div className="head-actions">
          <button className="btn small ghost" onClick={() => setAdv("REPAID")} disabled={balance <= 0}>Paid back</button>
          <button className="btn small primary" onClick={() => setAdv("GIVEN")}><Plus size={16} /> Give advance</button>
        </div>
      </div>
      <AdvanceLedger employeeId={employee.id} employees={staff} />
      <div className="section-head"><h3>Leave</h3></div>
      <LeaveList employees={staff} employeeId={employee.id} />
      {employee.notes && <p className="muted">{employee.notes}</p>}
      {edit && <EmployeeForm employee={employee} onClose={() => setEdit(false)} onDeleted={onClose} />}
      {leave && <LeaveModal employees={staff} employeeId={employee.id} onClose={() => setLeave(false)} />}
      {payKept && <PayKeptForm employees={staff} employeeId={employee.id} onClose={() => setPayKept(false)} />}
      {adv && <AdvanceForm employees={staff} employeeId={employee.id} kind={adv} onClose={() => setAdv(null)} />}
    </Modal>
  );
}

function moneyBlock(e: Employee, data: Data): string | null {
  const adv = advanceBalance(data.advances, e.id), due = salaryDue(data, e.id);
  if (adv > 0) return `${e.name} still owes an advance of ${rupees(adv)}. Record it as paid back (or cut it from salary) first.`;
  if (due > 0) return `You still have ${rupees(due)} of ${e.name}'s salary kept with you. Pay it out first.`;
  return null;
}

function markLeft(e: Employee, data: Data, done: () => void) {
  const today = todayIso();
  const block = moneyBlock(e, data);
  if (!confirm(`Mark ${e.name} as left today (${today})? They stop showing in attendance from tomorrow. Their history and payslips stay.${block ? `\n\nNote: ${block}` : ""}`)) return;
  save("employees", [{ ...e, left: today }]);
  done();
}

function deleteEmployee(e: Employee, data: Data, done: () => void) {
  const block = moneyBlock(e, data);
  if (block) return alert(`Can't delete yet. ${block}`);
  const paidMonths = data.payrolls.filter((p) => !p.deleted && p.employeeId === e.id && p.status === "PAID").length;
  const msg = paidMonths
    ? `${e.name} has ${paidMonths} paid month(s). Deleting hides them and their payslips everywhere. "Mark as left" is usually better.\n\nDelete ${e.name} anyway? You can restore them later from the Staff list.`
    : `Delete ${e.name}? You can restore them later from the Staff list.`;
  if (!confirm(msg)) return;
  save("employees", [{ ...e, deleted: true }]);
  done();
}

export function Staff() {
  const data = useStore((s) => s.data);
  const { employees, advances } = data;
  const [adding, setAdding] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [showPast, setShowPast] = useState(false);
  const [q, setQ] = useState("");
  const all = useMemo(() => liveRows(employees).sort(byName), [employees]);
  const shown = all.filter((e) => (showPast || isCurrent(e)) && (!q || `${e.name} ${e.role} ${e.phone}`.toLowerCase().includes(q.toLowerCase())));
  const pastCount = all.filter((e) => !isCurrent(e)).length;
  const deletedStaff = employees.filter((e) => e.deleted).sort(byName);
  const [showDeleted, setShowDeleted] = useState(false);
  const open = all.find((e) => e.id === openId);

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>Staff</h1>
          <p className="muted">{all.filter((e) => isCurrent(e)).length} working · monthly salary bill {rupees(all.filter((e) => isCurrent(e)).reduce((s, e) => s + e.salary, 0))}</p>
        </div>
        <button className="btn primary" onClick={() => setAdding(true)}><UserPlus size={18} /> Add</button>
      </header>
      {all.length > 6 && <input className="search" placeholder="Search staff" value={q} onChange={(e) => setQ(e.target.value)} />}
      <section className="card">
        {shown.length ? (
          <ul className="list">
            {shown.map((e) => {
              const bal = advanceBalance(advances, e.id);
              return (
                <li key={e.id} className="clickable" onClick={() => setOpenId(e.id)}>
                  <Avatar name={e.name} />
                  <div className="grow">
                    <b>{e.name}{!isCurrent(e) && <span className="tag">Left</span>}</b>
                    <small>{e.role || "Staff"} · {rupees(e.salary)}/month</small>
                  </div>
                  {salaryDue(data, e.id) > 0 && <span className="tag info">Due {rupees(salaryDue(data, e.id))}</span>}
                  {bal > 0 && <span className="tag warn">Advance {rupees(bal)}</span>}
                </li>
              );
            })}
          </ul>
        ) : <Empty>{all.length ? "No match." : "No staff yet. Tap Add to start."}</Empty>}
      </section>
      {pastCount > 0 && (
        <button className="btn ghost small" onClick={() => setShowPast(!showPast)}>{showPast ? "Hide" : "Show"} {pastCount} past staff</button>
      )}
      {deletedStaff.length > 0 && (
        <button className="btn ghost small" onClick={() => setShowDeleted(!showDeleted)}>{showDeleted ? "Hide" : "Show"} {deletedStaff.length} deleted</button>
      )}
      {showDeleted && deletedStaff.length > 0 && (
        <section className="card">
          <h3>Deleted staff</h3>
          <ul className="list">
            {deletedStaff.map((e) => (
              <li key={e.id}>
                <Avatar name={e.name} />
                <div className="grow"><b>{e.name}</b><small>{e.role || "Staff"} · {rupees(e.salary)}/month</small></div>
                <button className="btn small ghost" onClick={() => confirm(`Restore ${e.name}? Their attendance and payroll history come back too.`) && save("employees", [{ ...e, deleted: false }])}><RotateCcw size={14} /> Restore</button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {adding && <EmployeeForm onClose={() => setAdding(false)} />}
      {open && <EmployeeDetail employee={open} staff={all} onClose={() => setOpenId(null)} />}
    </div>
  );
}
