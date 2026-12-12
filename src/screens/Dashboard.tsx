import { AlertTriangle, CalendarCheck2, HandCoins, Users, WalletCards } from "lucide-react";
import { monthLabel, monthOf, shiftMonth, todayIso } from "../domain/dates";
import { advanceBalance, computePay, isEmployedIn } from "../domain/payroll";
import { salaryDue } from "../domain/dues";
import { leaveUntil } from "../domain/leave";
import { shortDate } from "../domain/dates";
import { useStore } from "../store";
import { Avatar, byName, Empty, liveRows, rupees, setting } from "../ui";
import { isCurrent } from "./Staff";

export type Tab = "home" | "attendance" | "staff" | "advances" | "payroll" | "settings";

export function Dashboard({ go }: { go: (t: Tab) => void }) {
  const data = useStore((s) => s.data);
  const today = todayIso();
  const month = monthOf(today);
  const lastMonth = shiftMonth(month, -1);
  const staff = liveRows(data.employees).filter((e) => isCurrent(e)).sort(byName);
  const todays = new Map(liveRows(data.attendance).filter((a) => a.date === today).map((a) => [a.employeeId, a]));
  const working = staff.filter((e) => !e.joined || e.joined <= today);
  const unmarked = working.filter((e) => !todays.has(e.id));
  const away = working.filter((e) => ["Absent", "Paid Off"].includes(todays.get(e.id)?.status ?? ""));
  const owing = liveRows(data.employees).map((e) => ({ e, bal: advanceBalance(data.advances, e.id) })).filter((x) => x.bal > 0).sort((a, b) => b.bal - a.bal);
  const advTotal = owing.reduce((s, x) => s + x.bal, 0);
  const dues = liveRows(data.employees).map((e) => ({ e, due: salaryDue(data, e.id) })).filter((x) => x.due > 0).sort((a, b) => b.due - a.due);
  const dueTotal = dues.reduce((s, x) => s + x.due, 0);
  const sofar = staff.filter((e) => isEmployedIn(e, month)).reduce((s, e) => s + computePay(data, e, month, today).earned, 0);
  const lastStaff = liveRows(data.employees).filter((e) => isEmployedIn(e, lastMonth));
  const paidIds = new Set(liveRows(data.payrolls).filter((p) => p.month === lastMonth && p.status === "PAID").map((p) => p.employeeId));
  const unpaidLast = lastStaff.filter((e) => !paidIds.has(e.id));
  const biz = setting(data, "businessName");

  if (!liveRows(data.employees).length) {
    return (
      <div className="page">
        <header className="page-head"><h1>Welcome</h1></header>
        <section className="card welcome">
          <p>Start by adding your staff with their monthly salary. Then mark attendance every day. Payroll works out the salary on a 30-day basis and cuts advances the way you choose.</p>
          <div className="head-actions">
            <button className="btn primary" onClick={() => go("staff")}><Users size={18} /> Add staff</button>
            <button className="btn ghost" onClick={() => go("settings")}>Connect Google Sheet</button>
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="page">
      <header className="page-head">
        <div><h1>{biz || "Staff Payroll"}</h1><p className="muted">{new Date().toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" })}</p></div>
      </header>

      {unmarked.length > 0 && (
        <button className="alert-card" onClick={() => go("attendance")}>
          <CalendarCheck2 /> <span><b>Today's attendance:</b> {unmarked.length} of {working.length} not marked yet</span>
        </button>
      )}
      {unpaidLast.length > 0 && (
        <button className="alert-card warn" onClick={() => go("payroll")}>
          <AlertTriangle /> <span><b>{monthLabel(lastMonth)} salary:</b> {unpaidLast.length} not paid yet</span>
        </button>
      )}

      <div className="stats">
        <button className="stat" onClick={() => go("attendance")}><small>Working today</small><b>{working.length - away.length}/{working.length}</b></button>
        <button className="stat" onClick={() => go("payroll")}><small>{monthLabel(month)} salary (if no more leave)</small><b>{rupees(sofar)}</b></button>
        <button className="stat" onClick={() => go("advances")}><small>Salary kept with you</small><b>{rupees(dueTotal)}</b></button>
        <button className="stat" onClick={() => go("advances")}><small>Advances owed</small><b>{rupees(advTotal)}</b></button>
      </div>

      <section className="card">
        <div className="section-head"><h3>Away today</h3></div>
        {away.length ? (
          <ul className="list">
            {away.map((e) => {
              const a = todays.get(e.id)!;
              const till = leaveUntil(data.attendance, e.id, today);
              return <li key={e.id}><Avatar name={e.name} /><div className="grow"><b>{e.name}</b><small>{a.status}{a.reason ? ` · ${a.reason}` : ""}</small></div>{till && till > today && <span className="tag info">Till {shortDate(till)}</span>}</li>;
            })}
          </ul>
        ) : <Empty>{unmarked.length === working.length ? "Attendance not marked yet." : "Everyone marked is working."}</Empty>}
      </section>

      {dues.length > 0 && (
        <section className="card">
          <div className="section-head"><h3>Salary kept with you</h3><b>{rupees(dueTotal)}</b></div>
          <ul className="list">
            {dues.slice(0, 6).map(({ e, due }) => <li key={e.id} className="clickable" onClick={() => go("advances")}><Avatar name={e.name} /><div className="grow"><b>{e.name}</b><small>{e.role}</small></div><span className="amt neg">{rupees(due)}</span></li>)}
          </ul>
        </section>
      )}

      <section className="card">
        <div className="section-head"><h3>Advances owed</h3><button className="btn small ghost" onClick={() => go("advances")}><HandCoins size={14} /> Open</button></div>
        {owing.length ? (
          <ul className="list">
            {owing.slice(0, 6).map(({ e, bal }) => <li key={e.id}><Avatar name={e.name} /><div className="grow"><b>{e.name}</b><small>{e.role}</small></div><span className="amt neg">{rupees(bal)}</span></li>)}
          </ul>
        ) : <Empty>No advances owed.</Empty>}
      </section>

      <button className="btn ghost block" onClick={() => go("payroll")}><WalletCards size={18} /> Go to payroll</button>
    </div>
  );
}
