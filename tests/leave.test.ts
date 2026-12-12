import { describe, expect, it } from "vitest";
import { datesBetween, leaveUntil, planLeave } from "../src/domain/leave";
import { attendanceId, computePay, payrollId } from "../src/domain/payroll";
import type { Attendance, AttendanceStatus, Data, Employee, Payroll } from "../src/types";

const T = "2026-01-01T00:00:00.000Z";
const emp = (id: string, over: Partial<Employee> = {}): Employee => ({ id, updatedAt: T, name: id, phone: "", role: "", salary: 15000, joined: "2026-01-01", left: "", upi: "", notes: "", ...over });
const att = (employeeId: string, date: string, status: AttendanceStatus, reason = ""): Attendance => ({ id: attendanceId(employeeId, date), updatedAt: T, employeeId, date, status, reason });
const data = (over: Partial<Data> = {}): Data => ({ employees: [], attendance: [], advances: [], adjustments: [], payrolls: [], salaryPayments: [], settings: [], ...over });

describe("dates", () => {
  it("lists every day in a range, across months", () => {
    expect(datesBetween("2026-12-30", "2027-01-02")).toEqual(["2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"]);
    expect(datesBetween("2026-12-05", "2026-12-01")).toEqual([]);
  });
});

describe("mark leave", () => {
  it("fills a week of unpaid leave and cuts 7 days from salary", () => {
    const d = data();
    const plan = planLeave(d, [emp("E1")], datesBetween("2026-12-15", "2026-12-21"), "Absent", "Went to village", false);
    expect(plan.newDays).toBe(7);
    d.attendance.push(...plan.records);
    expect(computePay(d, emp("E1"), "2026-12", "2027-01-01").earned).toBe(15000 - 7 * 500);
  });

  it("leaves already-marked days alone unless asked, and never touches a paid month", () => {
    const paid: Payroll = { id: payrollId("2026-11", "E1"), updatedAt: T, month: "2026-11", employeeId: "E1", status: "PAID", recovery: 0, salary: 0, daily: 0, daysInMonth: 0, employedDays: 0, unpaidDays: 0, earned: 0, additions: 0, deductions: 0, net: 0, held: 0, paidOn: "", paidVia: "", paidAt: "" };
    const d = data({ attendance: [att("E1", "2026-12-02", "Present")], payrolls: [paid] });
    const dates = datesBetween("2026-11-29", "2026-12-03"); // 2 Nov days (paid) + 3 Dec days
    const keep = planLeave(d, [emp("E1")], dates, "Paid Off", "Leave", false);
    expect(keep).toMatchObject({ paidMonthDays: 2, newDays: 2, keptDays: 1, changedDays: 0 });
    const over = planLeave(d, [emp("E1")], dates, "Paid Off", "Leave", true);
    expect(over).toMatchObject({ paidMonthDays: 2, newDays: 2, changedDays: 1 });
    expect(over.records.map((r) => r.date)).toEqual(["2026-12-01", "2026-12-02", "2026-12-03"]);
  });
});

describe("holiday", () => {
  it("marks Paid Off for everyone working that day, skipping who isn't employed and who's already marked", () => {
    const staff = [emp("A"), emp("B", { joined: "2026-12-20" }), emp("C")];
    const d = data({ attendance: [att("C", "2026-12-10", "Present")] });
    const plan = planLeave(d, staff, ["2026-12-10"], "Paid Off", "Holiday: Founder's day", false);
    expect(plan.records.map((r) => r.employeeId)).toEqual(["A"]);
    expect(plan).toMatchObject({ notEmployed: 1, keptDays: 1 });
    d.attendance.push(...plan.records);
    expect(computePay(d, staff[0], "2026-12", "2027-01-01").earned).toBe(15000);
  });

  it("running it twice changes nothing", () => {
    const d = data();
    d.attendance.push(...planLeave(d, [emp("A")], ["2026-12-25"], "Paid Off", "Holiday: X", false).records);
    expect(planLeave(d, [emp("A")], ["2026-12-25"], "Paid Off", "Holiday: X", true)).toMatchObject({ records: [], same: 1 });
  });
});

describe("on leave till", () => {
  it("finds the end of today's leave run", () => {
    const rows = ["2026-12-12", "2026-12-13", "2026-12-14"].map((d) => att("E1", d, "Absent")).concat(att("E1", "2026-12-15", "Present"));
    expect(leaveUntil(rows, "E1", "2026-12-12")).toBe("2026-12-14");
    expect(leaveUntil(rows, "E1", "2026-12-15")).toBeNull();
  });
});
