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
