import { describe, expect, it } from "vitest";
import { advanceBalance, attendanceId, computePay, markPaidRecords, payrollId, undoPaidRecords } from "../src/domain/payroll";
import type { Advance, Attendance, AttendanceStatus, Data, Employee, Payroll } from "../src/types";

const T = "2026-01-01T00:00:00.000Z";
const emp = (over: Partial<Employee> = {}): Employee => ({
  id: "E1", updatedAt: T, name: "Ravi", phone: "", role: "Cook", salary: 15000, joined: "2025-01-01", left: "", upi: "", notes: "", ...over,
});
const att = (date: string, status: AttendanceStatus, employeeId = "E1"): Attendance => ({ id: attendanceId(employeeId, date), updatedAt: T, employeeId, date, status, reason: "" });
const adv = (kind: Advance["kind"], amount: number, id = `a${Math.random()}`): Advance => ({ id, updatedAt: T, employeeId: "E1", date: "2026-11-02", kind, amount, note: "", month: "" });
const data = (over: Partial<Data> = {}): Data => ({ employees: [emp()], attendance: [], advances: [], adjustments: [], payrolls: [], salaryPayments: [], settings: [], ...over });
const draft = (recovery: number): Payroll => ({
  id: payrollId("2026-11", "E1"), updatedAt: T, month: "2026-11", employeeId: "E1", status: "DRAFT", recovery,
  salary: 0, daily: 0, daysInMonth: 0, employedDays: 0, unpaidDays: 0, earned: 0, additions: 0, deductions: 0, net: 0, held: 0, paidOn: "", paidVia: "", paidAt: "",
});
const AFTER = "2027-01-01"; // "today" after the month, so every day counts as past

describe("salary on a 30-day basis", () => {
  it("pays the full salary for a full month in a 31-day and a 28-day month", () => {
    expect(computePay(data(), emp(), "2026-12", AFTER).earned).toBe(15000);
    expect(computePay(data(), emp(), "2026-02", AFTER).earned).toBe(15000);
  });

  it("cuts salary ÷ 30 per absent day and half that per half day", () => {
    const d = data({ attendance: [att("2026-11-03", "Absent"), att("2026-11-04", "Absent"), att("2026-11-05", "Half Day")] });
    const f = computePay(d, emp(), "2026-11", AFTER);
    expect(f.unpaidDays).toBe(2.5);
    expect(f.earned).toBe(15000 - 2.5 * 500);
  });

  it("does not cut a Paid Off day", () => {
    const d = data({ attendance: [att("2026-11-03", "Paid Off")] });
    expect(computePay(d, emp(), "2026-11", AFTER).earned).toBe(15000);
  });

  it("pays a mid-month joiner per day employed", () => {
    const e = emp({ joined: "2026-11-21" }); // 10 days in November
    const d = data({ employees: [e], attendance: [att("2026-11-25", "Absent")] });
    const f = computePay(d, e, "2026-11", AFTER);
    expect(f.employedDays).toBe(10);
    expect(f.earned).toBe(9 * 500);
  });

  it("ignores attendance outside the employment window and counts unmarked past days", () => {
    const e = emp({ left: "2026-11-10" });
    const d = data({ employees: [e], attendance: [att("2026-11-20", "Absent")] });
    const f = computePay(d, e, "2026-11", "2026-11-15");
    expect(f.attendance.absent).toBe(0);
    expect(f.attendance.unmarked).toBe(10);
    expect(f.earned).toBe(5000);
  });

  it("does not count future days as unmarked", () => {
    const f = computePay(data({ attendance: [att("2026-12-01", "Present")] }), emp(), "2026-12", "2026-12-03");
    expect(f.attendance.unmarked).toBe(2);
  });
});

describe("advance recovery", () => {
  it("suggests recovering the whole balance by default", () => {
    const f = computePay(data({ advances: [adv("GIVEN", 5000), adv("REPAID", 1000)] }), emp(), "2026-11", AFTER);
    expect(f.advanceBefore).toBe(4000);
    expect(f.recovery).toBe(4000);
    expect(f.net).toBe(11000);
  });

  it("uses the owner's choice: skip this month, or cut only a part", () => {
    const base = { advances: [adv("GIVEN", 5000)] };
    expect(computePay(data({ ...base, payrolls: [draft(0)] }), emp(), "2026-11", AFTER).net).toBe(15000);
    expect(computePay(data({ ...base, payrolls: [draft(2000)] }), emp(), "2026-11", AFTER).net).toBe(13000);
  });

  it("never recovers more than the balance or the pay", () => {
    const d = data({ advances: [adv("GIVEN", 20000)], payrolls: [draft(99999)] });
    const f = computePay(d, emp(), "2026-11", AFTER);
    expect(f.recovery).toBe(15000);
    expect(f.net).toBe(0);
  });

  it("adds bonuses and subtracts deductions before the advance cut", () => {
    const d = data({
      adjustments: [
        { id: "j1", updatedAt: T, employeeId: "E1", month: "2026-11", kind: "ADD", label: "Diwali bonus", amount: 2000 },
        { id: "j2", updatedAt: T, employeeId: "E1", month: "2026-11", kind: "DEDUCT", label: "Broken plate", amount: 300 },
      ],
      payrolls: [draft(0)],
    });
    expect(computePay(d, emp(), "2026-11", AFTER).net).toBe(16700);
  });

  it("marking paid records the cut, and undo removes it", () => {
    const d = data({ advances: [adv("GIVEN", 5000)], payrolls: [draft(2000)] });
    const f = computePay(d, emp(), "2026-11", AFTER);
    const paid = markPaidRecords(f, "2026-12-01", "Cash", T);
    expect(paid.payroll.status).toBe("PAID");
    expect(paid.payroll.net).toBe(13000);
    const after = [...d.advances, ...paid.advances];
    expect(advanceBalance(after, "E1")).toBe(3000);
    // The month's own entry is excluded when re-showing that month.
    expect(advanceBalance(after, "E1", "2026-11")).toBe(5000);

    const undo = undoPaidRecords(paid.payroll, after, T);
    expect(undo.payroll.status).toBe("DRAFT");
    expect(undo.payroll.recovery).toBe(2000);
    const merged = after.map((a) => undo.advances.find((u) => u.id === a.id) ?? a);
    expect(advanceBalance(merged, "E1")).toBe(5000);
  });

  it("carries deductions that exceed the pay into the advance balance", () => {
    const e = emp({ joined: "2026-11-29" }); // 2 days = 1000
    const d = data({
      employees: [e],
      adjustments: [{ id: "j", updatedAt: T, employeeId: "E1", month: "2026-11", kind: "DEDUCT", label: "Food", amount: 1500 }],
    });
    const f = computePay(d, e, "2026-11", AFTER);
    expect(f.net).toBe(0);
    expect(f.shortfall).toBe(500);
    const paid = markPaidRecords(f, "2026-12-01", "Cash", T);
    expect(advanceBalance(paid.advances, "E1")).toBe(500);
  });
});
