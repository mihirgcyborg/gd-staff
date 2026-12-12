// Every record carries an id, the time it was last changed, and a deleted
// flag. The sheet keeps the newest version of each record by updatedAt, so
// edits from two phones never wipe each other's other records.
export interface Base {
  id: string;
  updatedAt: string; // ISO timestamp
  deleted?: boolean;
}

export interface Employee extends Base {
  name: string;
  phone: string;
  role: string;
  salary: number; // monthly, rupees
  joined: string; // yyyy-mm-dd
  left: string; // yyyy-mm-dd or ""
  upi: string;
  notes: string;
}

export type AttendanceStatus = "Present" | "Half Day" | "Paid Off" | "Absent";

export interface Attendance extends Base {
  // id = `${employeeId}|${date}`
  employeeId: string;
  date: string;
  status: AttendanceStatus;
  reason: string;
}

// GIVEN: money handed to the employee as advance.
// REPAID: employee paid back in cash/UPI outside payroll.
// RECOVERED: cut from salary when a month's payroll was paid.
export type AdvanceKind = "GIVEN" | "REPAID" | "RECOVERED";

export interface Advance extends Base {
  employeeId: string;
  date: string;
  kind: AdvanceKind;
  amount: number;
  note: string;
  month: string; // yyyy-mm, set for RECOVERED / carry-forward entries
}

export type AdjustmentKind = "ADD" | "DEDUCT";

export interface Adjustment extends Base {
  employeeId: string;
  month: string;
  kind: AdjustmentKind;
  label: string;
  amount: number;
}

export type PayrollStatus = "DRAFT" | "PAID";

// One row per employee per month. While DRAFT it only holds the owner's
// advance-recovery choice; when PAID it freezes every figure on the payslip.
export interface Payroll extends Base {
  // id = `${month}|${employeeId}`
  month: string;
  employeeId: string;
  status: PayrollStatus;
  recovery: number; // owner's chosen advance cut; -1 = not chosen (use default)
  salary: number;
  daily: number;
  daysInMonth: number;
  employedDays: number;
  unpaidDays: number;
  earned: number;
  additions: number;
  deductions: number;
  net: number;
  // Part of net NOT handed over at payment: kept with the owner and added to
  // the employee's salary due. 0 = paid in full.
  held: number;
  paidOn: string;
  paidVia: string; // Cash · UPI · Bank
  paidAt: string;
}

// Money handed to an employee out of salary they kept with the owner.
export interface SalaryPayment extends Base {
  employeeId: string;
  date: string;
  amount: number;
  via: string; // Cash · UPI · Bank
  note: string;
}

export interface Setting extends Base {
  // id = setting key
  value: string;
}

export interface Data {
  employees: Employee[];
  attendance: Attendance[];
  advances: Advance[];
  adjustments: Adjustment[];
  payrolls: Payroll[];
  salaryPayments: SalaryPayment[];
  settings: Setting[];
}

export type Collection = keyof Data;
export const COLLECTIONS: Collection[] = ["employees", "attendance", "advances", "adjustments", "payrolls", "salaryPayments", "settings"];
