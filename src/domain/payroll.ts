import type { Adjustment, Advance, Attendance, Data, Employee, Payroll } from "../types";
import { daysInMonth, monthDates } from "./dates";

// Salary rule (agreed with the owner):
//   daily rate      = monthly salary ÷ 30, in every month
//   full month      = monthly salary − unpaid days × daily rate
//   joined/left mid-month = daily rate × (days employed − unpaid days)
//   unpaid days     = Absent + ½ × Half Day. "Paid Off" is the owner's call
//                     to pay for a day off, so it costs nothing.
// There is no weekly off. Days not marked yet are not cut; the payroll
// screen warns about them instead.
export const DAY_BASIS = 30;

export const recoveryId = (month: string, employeeId: string) => `rec|${month}|${employeeId}`;
export const carryId = (month: string, employeeId: string) => `cf|${month}|${employeeId}`;
export const payrollId = (month: string, employeeId: string) => `${month}|${employeeId}`;
export const attendanceId = (employeeId: string, date: string) => `${employeeId}|${date}`;

const live = <T extends { deleted?: boolean }>(rows: T[]) => rows.filter((r) => !r.deleted);
export const round2 = (n: number) => Math.round(n * 100) / 100;

export function employedDates(e: Employee, month: string): string[] {
  return monthDates(month).filter((d) => (!e.joined || d >= e.joined) && (!e.left || d <= e.left));
}

export function isEmployedIn(e: Employee, month: string): boolean {
  return !e.deleted && employedDates(e, month).length > 0;
}

export interface AttendanceSummary {
  present: number;
  half: number;
  paidOff: number;
  absent: number;
  unmarked: number; // employed days up to today with no entry
  unpaidDays: number;
}

export function summarizeAttendance(rows: Attendance[], e: Employee, month: string, today: string): AttendanceSummary {
  const dates = employedDates(e, month);
  const inWindow = new Set(dates);
  const byDate = new Map(live(rows).filter((a) => a.employeeId === e.id && inWindow.has(a.date)).map((a) => [a.date, a]));
  const s: AttendanceSummary = { present: 0, half: 0, paidOff: 0, absent: 0, unmarked: 0, unpaidDays: 0 };
  for (const d of dates) {
    const a = byDate.get(d);
    if (!a) {
      if (d <= today) s.unmarked++;
      continue;
    }
    if (a.status === "Present") s.present++;
    else if (a.status === "Half Day") s.half++;
    else if (a.status === "Paid Off") s.paidOff++;
    else if (a.status === "Absent") s.absent++;
  }
  s.unpaidDays = s.absent + s.half * 0.5;
  return s;
}

// Advance balance the employee still owes. Entries created by this month's
// own payroll are left out, so the payroll screen can show "balance before
// this month's cut" whether or not the month is already paid.
export function advanceBalance(advances: Advance[], employeeId: string, excludeMonth?: string): number {
  let bal = 0;
  for (const a of live(advances)) {
    if (a.employeeId !== employeeId) continue;
    if (excludeMonth && (a.id === recoveryId(excludeMonth, employeeId) || a.id === carryId(excludeMonth, employeeId))) continue;
    bal += a.kind === "GIVEN" ? a.amount : -a.amount;
  }
  return round2(bal);
}

export interface PayFigures {
  employeeId: string;
  month: string;
  salary: number;
  daily: number;
  daysInMonth: number;
  employedDays: number;
  attendance: AttendanceSummary;
  unpaidDays: number;
  earned: number;
  additions: number;
  deductions: number;
  available: number; // earned + additions − deductions
  advanceBefore: number;
  maxRecovery: number;
  recovery: number;
  recoveryChosen: boolean;
  net: number;
  shortfall: number; // when deductions exceed pay: carried into advances
  adjustments: Adjustment[];
}

export function computePay(data: Data, e: Employee, month: string, today: string): PayFigures {
  const total = daysInMonth(month);
  const employedDays = employedDates(e, month).length;
  const daily = e.salary / DAY_BASIS;
  const attendance = summarizeAttendance(data.attendance, e, month, today);
  const unpaid = attendance.unpaidDays;
  const raw = employedDays >= total ? e.salary - unpaid * daily : daily * (employedDays - unpaid);
  const earned = Math.max(0, Math.round(Math.min(e.salary, raw)));
  const adjustments = live(data.adjustments).filter((a) => a.employeeId === e.id && a.month === month);
  const additions = round2(adjustments.filter((a) => a.kind === "ADD").reduce((s, a) => s + a.amount, 0));
  const deductions = round2(adjustments.filter((a) => a.kind === "DEDUCT").reduce((s, a) => s + a.amount, 0));
  const available = round2(earned + additions - deductions);
  const advanceBefore = advanceBalance(data.advances, e.id, month);
  const maxRecovery = Math.max(0, Math.min(advanceBefore, available));
  const draft = live(data.payrolls).find((p) => p.id === payrollId(month, e.id));
  const recoveryChosen = !!draft && draft.recovery >= 0;
  // Default: take back the whole balance (as much as the pay allows). The
  // owner lowers it, even to 0, when the employee asks.
  const recovery = round2(recoveryChosen ? Math.min(draft!.recovery, maxRecovery) : maxRecovery);
  const net = round2(Math.max(0, available - recovery));
  const shortfall = available < 0 ? round2(-available) : 0;
  return {
    employeeId: e.id, month, salary: e.salary, daily: round2(daily), daysInMonth: total, employedDays,
    attendance, unpaidDays: unpaid, earned, additions, deductions, available, advanceBefore,
    maxRecovery, recovery, recoveryChosen, net, shortfall, adjustments,
  };
}

// Records to save when the owner pays a month. The advance cut and any
// shortfall become advance entries, so the balance stays one simple sum.
// paidNow below net keeps the rest with the owner as salary due.
export function markPaidRecords(f: PayFigures, paidOn: string, paidVia: string, now: string, paidNow: number = f.net) {
  const held = round2(Math.max(0, Math.min(f.net, f.net - paidNow)));
  const payroll: Payroll = {
    id: payrollId(f.month, f.employeeId), updatedAt: now, deleted: false,
    month: f.month, employeeId: f.employeeId, status: "PAID", recovery: f.recovery,
    salary: f.salary, daily: f.daily, daysInMonth: f.daysInMonth, employedDays: f.employedDays,
    unpaidDays: f.unpaidDays, earned: f.earned, additions: f.additions, deductions: f.deductions,
    net: f.net, held, paidOn, paidVia: held >= f.net && f.net > 0 ? "" : paidVia, paidAt: now,
  };
  const advances: Advance[] = [];
  if (f.recovery > 0)
    advances.push({ id: recoveryId(f.month, f.employeeId), updatedAt: now, deleted: false, employeeId: f.employeeId, date: paidOn, kind: "RECOVERED", amount: f.recovery, note: "Cut from salary", month: f.month });
  if (f.shortfall > 0)
    advances.push({ id: carryId(f.month, f.employeeId), updatedAt: now, deleted: false, employeeId: f.employeeId, date: paidOn, kind: "GIVEN", amount: f.shortfall, note: "Deductions above salary, carried forward", month: f.month });
  return { payroll, advances };
}

// Undo a payment: back to draft (keeping the recovery choice), and remove the
// advance entries that payment created.
export function undoPaidRecords(p: Payroll, advances: Advance[], now: string) {
  const payroll: Payroll = { ...p, status: "DRAFT", held: 0, paidOn: "", paidVia: "", paidAt: "", updatedAt: now };
  const ids = new Set([recoveryId(p.month, p.employeeId), carryId(p.month, p.employeeId)]);
  const removed = live(advances).filter((a) => ids.has(a.id)).map((a) => ({ ...a, deleted: true, updatedAt: now }));
  return { payroll, advances: removed };
}

// A paid month whose figures no longer match attendance/adjustments edited later.
export function isStale(p: Payroll, f: PayFigures): boolean {
  return p.status === "PAID" && (p.earned !== f.earned || p.additions !== f.additions || p.deductions !== f.deductions);
}
