import { MessageCircle, Printer } from "lucide-react";
import { dateLabel, monthLabel, shortDate } from "../domain/dates";
import { advanceBalance, type PayFigures } from "../domain/payroll";
import { salaryDue } from "../domain/dues";
import { useStore } from "../store";
import type { Employee, Payroll } from "../types";
import { liveRows, Modal, rupees, setting } from "../ui";

export function Payslip({ employee, f, record, onClose }: { employee: Employee; f: PayFigures; record?: Payroll; onClose: () => void }) {
  const data = useStore((s) => s.data);
  const paid = record?.status === "PAID";
  // A paid month shows the figures frozen at payment time.
  const earned = paid ? record!.earned : f.earned;
  const recovery = paid ? record!.recovery : f.recovery;
  const net = paid ? record!.net : f.net;
  const unpaidDays = paid ? record!.unpaidDays : f.unpaidDays;
  const held = paid ? record!.held || 0 : 0;
  const dueTotal = salaryDue(data, employee.id);
  const balanceAfter = paid ? advanceBalance(data.advances, employee.id) : f.advanceBefore - f.recovery + f.shortfall;
  const absences = liveRows(data.attendance)
    .filter((a) => a.employeeId === employee.id && a.date.startsWith(f.month) && (a.status === "Absent" || a.status === "Half Day" || a.status === "Paid Off"))
    .sort((a, b) => a.date.localeCompare(b.date));
  const biz = setting(data, "businessName") || "Your business name";
  const addr = setting(data, "businessAddress");
  const phone = setting(data, "businessPhone");

  const lines = [
    `*${biz}* · Salary ${monthLabel(f.month)}`,
    `${employee.name}`,
    `Salary: ${rupees(employee.salary)}`,
    `Unpaid days: ${unpaidDays}`,
    `Earned: ${rupees(earned)}`,
    ...f.adjustments.map((x) => `${x.kind === "ADD" ? "+" : "−"} ${x.label}: ${rupees(x.amount)}`),
    ...(recovery > 0 ? [`Advance cut: −${rupees(recovery)}`] : []),
    `*Net pay: ${rupees(net)}*`,
    ...(paid && held < net ? [`Paid ${rupees(net - held)} on ${record!.paidOn} by ${record!.paidVia}`] : []),
    ...(held > 0 ? [`Kept with owner: ${rupees(held)}`, `Total salary due to you: ${rupees(dueTotal)}`] : []),
    ...(balanceAfter > 0 ? [`Advance still owed: ${rupees(balanceAfter)}`] : []),
  ];
  const digits = employee.phone.replace(/\D/g, "");
  const wa = `https://wa.me/${digits.length === 10 ? `91${digits}` : digits}?text=${encodeURIComponent(lines.join("\n"))}`;

  return (
    <Modal title="Payslip" onClose={onClose} wide>
      <div className="slip-actions no-print">
        <button className="btn primary" onClick={() => window.print()}><Printer size={16} /> Print / Save PDF</button>
        <a className="btn ghost" href={wa} target="_blank" rel="noreferrer"><MessageCircle size={16} /> WhatsApp</a>
      </div>
      <div className="payslip print-area">
        {!paid && <div className="watermark">NOT PAID YET</div>}
        <header>
          <h2>{biz}</h2>
          {addr && <p>{addr}</p>}
          {phone && <p>Phone: {phone}</p>}
          <h3>Salary slip · {monthLabel(f.month)}</h3>
        </header>
        <table className="slip-meta">
          <tbody>
            <tr><th>Name</th><td>{employee.name}</td><th>Role</th><td>{employee.role || "—"}</td></tr>
            <tr><th>Monthly salary</th><td>{rupees(employee.salary)}</td><th>Per day (÷30)</th><td>{rupees(f.daily)}</td></tr>
            <tr><th>Present</th><td>{f.attendance.present}</td><th>Half days</th><td>{f.attendance.half}</td></tr>
            <tr><th>Paid offs</th><td>{f.attendance.paidOff}</td><th>Absent</th><td>{f.attendance.absent}</td></tr>
          </tbody>
        </table>
        <table className="slip-money">
          <tbody>
            {f.employedDays < f.daysInMonth && <tr><td>Days employed</td><td>{f.employedDays} of {f.daysInMonth}</td></tr>}
            {unpaidDays > 0 && <tr><td>Unpaid days ({unpaidDays} × {rupees(f.daily)})</td><td>−{rupees(Math.round(unpaidDays * f.daily))}</td></tr>}
            <tr className="sub"><td>Salary earned</td><td>{rupees(earned)}</td></tr>
            {f.adjustments.map((x) => <tr key={x.id}><td>{x.label}</td><td>{x.kind === "ADD" ? "+" : "−"}{rupees(x.amount)}</td></tr>)}
            {recovery > 0 && <tr><td>Advance recovered</td><td>−{rupees(recovery)}</td></tr>}
            <tr className="total"><td>Net pay</td><td>{rupees(net)}</td></tr>
          </tbody>
        </table>
        <p>
          {!paid ? "Not paid yet."
            : held <= 0 ? <>Paid on <b>{dateLabel(record!.paidOn)}</b> by <b>{record!.paidVia}</b>.</>
            : held >= net ? <>Whole amount kept with the owner ({dateLabel(record!.paidOn)}).</>
            : <>Paid <b>{rupees(net - held)}</b> on <b>{dateLabel(record!.paidOn)}</b> by <b>{record!.paidVia}</b>; <b>{rupees(held)}</b> kept with the owner.</>}
          {held > 0 && <> Total salary due to employee now: <b>{rupees(dueTotal)}</b>.</>}
          {balanceAfter > 0 && <> Advance still owed: <b>{rupees(balanceAfter)}</b>.</>}
        </p>
        {absences.length > 0 && (
          <>
            <h4>Days not worked fully</h4>
            <table className="slip-days">
              <tbody>
                {absences.map((a) => <tr key={a.id}><td>{shortDate(a.date)}</td><td>{a.status}</td><td>{a.reason}</td></tr>)}
              </tbody>
            </table>
          </>
        )}
        <div className="signs"><span>Employee signature</span><span>For {biz}</span></div>
      </div>
    </Modal>
  );
}
