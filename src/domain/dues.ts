import type { Data, Payroll, SalaryPayment } from "../types";
import { round2 } from "./payroll";

// Salary due = what the owner still owes an employee who kept salary with
// them: the held part of every paid month, minus money paid out of it since.

const live = <T extends { deleted?: boolean }>(rows: T[]) => rows.filter((r) => !r.deleted);

export const heldOf = (p: Payroll) => (p.status === "PAID" && !p.deleted ? Math.max(0, p.held || 0) : 0);

export function salaryDue(data: Pick<Data, "payrolls" | "salaryPayments">, employeeId: string): number {
  const held = live(data.payrolls).filter((p) => p.employeeId === employeeId).reduce((s, p) => s + heldOf(p), 0);
  const paid = live(data.salaryPayments).filter((p) => p.employeeId === employeeId).reduce((s, p) => s + p.amount, 0);
  return round2(held - paid);
}

export interface DueMonth { month: string; held: number; remaining: number }

// Which months the balance is made of. Payments clear the oldest month first.
export function dueBreakdown(data: Pick<Data, "payrolls" | "salaryPayments">, employeeId: string): { months: DueMonth[]; payments: SalaryPayment[] } {
  const months = live(data.payrolls)
    .filter((p) => p.employeeId === employeeId && heldOf(p) > 0)
    .sort((a, b) => a.month.localeCompare(b.month))
    .map((p) => ({ month: p.month, held: heldOf(p), remaining: heldOf(p) }));
  const payments = live(data.salaryPayments)
    .filter((p) => p.employeeId === employeeId)
    .sort((a, b) => b.date.localeCompare(a.date) || b.updatedAt.localeCompare(a.updatedAt));
  let paid = payments.reduce((s, p) => s + p.amount, 0);
  for (const m of months) {
    const take = Math.min(m.remaining, paid);
    m.remaining = round2(m.remaining - take);
    paid -= take;
  }
  return { months, payments };
}

// Money handed to someone who has salary due comes out of that first; only
// the part above it is a new advance.
export function splitMoney(amount: number, due: number): { fromDue: number; advance: number } {
  const fromDue = round2(Math.max(0, Math.min(amount, due)));
  return { fromDue, advance: round2(amount - fromDue) };
}
