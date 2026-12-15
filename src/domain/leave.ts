import type { Attendance, AttendanceStatus, Data, Employee } from "../types";
import { monthOf, shiftDate } from "./dates";
import { attendanceId, payrollId } from "./payroll";

export const HOLIDAY_PREFIX = "Holiday: ";

export function datesBetween(from: string, to: string): string[] {
  if (!from || !to || to < from) return [];
  const out: string[] = [];
  for (let d = from; d <= to && out.length < 400; d = shiftDate(d, 1)) out.push(d);
  return out;
}

const worksOn = (e: Employee, date: string) => !e.deleted && (!e.joined || date >= e.joined) && (!e.left || date <= e.left);

const isPaidMonth = (data: Pick<Data, "payrolls">, employeeId: string, date: string) =>
  data.payrolls.some((p) => !p.deleted && p.id === payrollId(monthOf(date), employeeId) && p.status === "PAID");

export interface LeavePlan {
  records: Attendance[]; // what will be saved
  newDays: number; // were not marked
  changedDays: number; // were marked something else and will be changed
  keptDays: number; // already marked, left as they are (overwrite off)
  paidMonthDays: number; // skipped: that month is already paid
  notEmployed: number; // skipped: before joining / after leaving
  same: number; // already exactly this
}

// Leave for one person, or a holiday for everyone: one attendance entry per
// person per day. Days in a month that's already paid are never touched,
// and days already marked change only when `overwrite` is on.
export function planLeave(
  data: Pick<Data, "attendance" | "payrolls">,
  employees: Employee[],
  dates: string[],
  status: AttendanceStatus,
  reason: string,
  overwrite: boolean,
): LeavePlan {
  const existing = new Map(data.attendance.filter((a) => !a.deleted).map((a) => [a.id, a]));
  const plan: LeavePlan = { records: [], newDays: 0, changedDays: 0, keptDays: 0, paidMonthDays: 0, notEmployed: 0, same: 0 };
  for (const e of employees) {
    for (const date of dates) {
      if (!worksOn(e, date)) { plan.notEmployed++; continue; }
      if (isPaidMonth(data, e.id, date)) { plan.paidMonthDays++; continue; }
      const id = attendanceId(e.id, date);
      const cur = existing.get(id);
      if (cur && cur.status === status && cur.reason === reason) { plan.same++; continue; }
      if (cur && !overwrite) { plan.keptDays++; continue; }
      if (cur) plan.changedDays++; else plan.newDays++;
      plan.records.push({ id, updatedAt: "", employeeId: e.id, date, status, reason });
    }
  }
  return plan;
}

// "On leave till 21 Dec": the last day of the unbroken run of Absent/Paid
// Off days starting today.
export function leaveUntil(attendance: Attendance[], employeeId: string, today: string): string | null {
  const byDate = new Map(attendance.filter((a) => !a.deleted && a.employeeId === employeeId).map((a) => [a.date, a]));
  const away = (d: string) => ["Absent", "Paid Off"].includes(byDate.get(d)?.status ?? "");
  if (!away(today)) return null;
  let d = today;
  while (away(shiftDate(d, 1))) d = shiftDate(d, 1);
  return d;
}

export interface LeaveRun {
  employeeId: string;
  from: string;
  to: string;
  status: AttendanceStatus; // Absent or Paid Off
  reason: string;
  days: Attendance[];
}

// Consecutive Absent / Paid Off days with the same status and reason form
// one leave. Holidays aren't leave and are left out.
export function leaveRuns(attendance: Attendance[], employeeId: string): LeaveRun[] {
  const rows = attendance
    .filter((a) => !a.deleted && a.employeeId === employeeId && (a.status === "Absent" || a.status === "Paid Off") && !a.reason.startsWith(HOLIDAY_PREFIX))
    .sort((a, b) => a.date.localeCompare(b.date));
  const runs: LeaveRun[] = [];
  for (const a of rows) {
    const last = runs[runs.length - 1];
    if (last && last.status === a.status && last.reason === a.reason && shiftDate(last.to, 1) === a.date) {
      last.to = a.date;
      last.days.push(a);
    } else {
      runs.push({ employeeId, from: a.date, to: a.date, status: a.status, reason: a.reason, days: [a] });
    }
  }
  return runs;
}

export interface LeaveEdit extends LeavePlan {
  removed: Attendance[]; // days dropped from the leave
  backToPresent: number; // of those, past days marked Present again
}

// Change an existing leave: new dates / type / reason. Days that drop out of
// the leave become Present if they're already past (the person came back and
// worked) and unmarked if they're still ahead. Paid months are never touched.
export function planLeaveEdit(
  data: Pick<Data, "attendance" | "payrolls">,
  employee: Employee,
  run: LeaveRun,
  from: string,
  to: string,
  status: AttendanceStatus,
  reason: string,
  overwrite: boolean,
  today: string,
): LeaveEdit {
  const dates = datesBetween(from, to);
  const inNew = new Set(dates);
  const runIds = new Set(run.days.map((d) => d.id));
  // The leave's own days are always rewritten; other marked days need `overwrite`.
  const others = { ...data, attendance: data.attendance.filter((a) => !runIds.has(a.id)) };
  const plan = planLeave(others, [employee], dates, status, reason, overwrite);
  // Days of the old leave that stay exactly the same aren't re-saved.
  const unchanged = new Set(run.days.filter((d) => inNew.has(d.date) && d.status === status && d.reason === reason).map((d) => d.id));
  const records = plan.records.filter((r) => !unchanged.has(r.id));
  const removed: Attendance[] = [];
  let backToPresent = 0;
  for (const d of run.days) {
    if (inNew.has(d.date) || isPaidMonth(data, employee.id, d.date)) continue;
    if (d.date <= today) {
      removed.push({ ...d, status: "Present", reason: "", updatedAt: "" });
      backToPresent++;
    } else {
      removed.push({ ...d, deleted: true, updatedAt: "" });
    }
  }
  // Days that were already part of this leave aren't "added".
  const newDays = plan.newDays - run.days.filter((d) => inNew.has(d.date)).length;
  return { ...plan, records, newDays: Math.max(0, newDays), removed, backToPresent };
}
