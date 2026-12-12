import { describe, expect, it } from "vitest";
import { dueBreakdown, salaryDue } from "../src/domain/dues";
import { computePay, markPaidRecords, undoPaidRecords } from "../src/domain/payroll";
import type { Data, Employee, SalaryPayment } from "../src/types";

const T = "2026-01-01T00:00:00.000Z";
const emp: Employee = { id: "E1", updatedAt: T, name: "Ravi", phone: "", role: "", salary: 15000, joined: "2026-01-01", left: "", upi: "", notes: "" };
const base = (): Data => ({ employees: [emp], attendance: [], advances: [], adjustments: [], payrolls: [], salaryPayments: [], settings: [] });
const pay = (id: string, date: string, amount: number): SalaryPayment => ({ id, updatedAt: T, employeeId: "E1", date, amount, via: "Cash", note: "" });

function payMonth(d: Data, month: string, paidNow: number) {
  const f = computePay(d, emp, month, "2027-06-01");
  const r = markPaidRecords(f, `${month}-28`, "Cash", T, paidNow);
  d.payrolls.push(r.payroll);
  d.advances.push(...r.advances);
  return r.payroll;
}

describe("salary kept with the owner", () => {
  it("paying in full holds nothing", () => {
    const d = base();
    const p = payMonth(d, "2026-09", 15000);
    expect(p.held).toBe(0);
    expect(salaryDue(d, "E1")).toBe(0);
  });

  it("keeping the whole salary, or part of it, adds to salary due across months", () => {
    const d = base();
    payMonth(d, "2026-09", 0);
    payMonth(d, "2026-10", 5000);
    payMonth(d, "2026-11", 0);
    expect(salaryDue(d, "E1")).toBe(15000 + 10000 + 15000);
  });

  it("money paid out of salary due lowers it and clears the oldest month first", () => {
    const d = base();
    payMonth(d, "2026-09", 0);
    payMonth(d, "2026-10", 0);
    d.salaryPayments.push(pay("s1", "2026-11-05", 4000), pay("s2", "2026-11-20", 13000));
    expect(salaryDue(d, "E1")).toBe(13000);
    const b = dueBreakdown(d, "E1");
    expect(b.months.map((m) => [m.month, m.remaining])).toEqual([["2026-09", 0], ["2026-10", 13000]]);
    expect(b.payments.map((p) => p.id)).toEqual(["s2", "s1"]);
  });

  it("ignores deleted payments and undone months", () => {
    const d = base();
    const p = payMonth(d, "2026-09", 0);
    d.salaryPayments.push({ ...pay("s1", "2026-10-01", 5000), deleted: true });
    expect(salaryDue(d, "E1")).toBe(15000);
    const undone = undoPaidRecords(p, d.advances, T).payroll;
    d.payrolls = [undone];
    expect(undone.held).toBe(0);
    expect(salaryDue(d, "E1")).toBe(0);
  });

  it("an advance stays separate from kept salary and is cut from the next salary", () => {
    const d = base();
    payMonth(d, "2026-09", 10000); // keeps 5,000 with the owner
    d.advances.push({ id: "a1", updatedAt: T, employeeId: "E1", date: "2026-10-10", kind: "GIVEN", amount: 500, note: "", month: "" });
    expect(salaryDue(d, "E1")).toBe(5000); // the 500 advance did not touch it
    const oct = payMonth(d, "2026-10", 9500); // Oct net 14,500 after the 500 cut; keeps 5,000 again
    expect(oct.recovery).toBe(500);
    expect(oct.net).toBe(14500);
    expect(salaryDue(d, "E1")).toBe(10000);
  });

  it("the held amount is after the advance cut", () => {
    const d = base();
    d.advances.push({ id: "a1", updatedAt: T, employeeId: "E1", date: "2026-09-02", kind: "GIVEN", amount: 3000, note: "", month: "" });
    const p = payMonth(d, "2026-09", 0);
    expect(p.net).toBe(12000);
    expect(p.held).toBe(12000);
  });

});
