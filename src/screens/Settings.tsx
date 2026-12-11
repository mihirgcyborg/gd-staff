import { Cloud, Download, Upload } from "lucide-react";
import { useRef, useState } from "react";
import { connect, exportBackup, importBackup, save, syncNow, testConnection, useStore } from "../store";
import { Field, rupees, setting } from "../ui";

function Business() {
  const data = useStore((s) => s.data);
  const [f, setF] = useState({ businessName: setting(data, "businessName"), businessAddress: setting(data, "businessAddress"), businessPhone: setting(data, "businessPhone") });
  const [saved, setSaved] = useState(false);
  function submit(e: React.FormEvent) {
    e.preventDefault();
    save("settings", Object.entries(f).map(([id, value]) => ({ id, updatedAt: "", value: value.trim() })));
    setSaved(true);
  }
  return (
    <form className="card form" onSubmit={submit}>
      <h3>Business details (printed on payslips)</h3>
      <Field label="Business name"><input value={f.businessName} onChange={(e) => { setF({ ...f, businessName: e.target.value }); setSaved(false); }} maxLength={100} /></Field>
      <Field label="Address"><textarea rows={2} value={f.businessAddress} onChange={(e) => { setF({ ...f, businessAddress: e.target.value }); setSaved(false); }} maxLength={300} /></Field>
      <Field label="Phone"><input value={f.businessPhone} onChange={(e) => { setF({ ...f, businessPhone: e.target.value }); setSaved(false); }} maxLength={30} /></Field>
      <div className="actions"><button className="btn primary">{saved ? "Saved" : "Save"}</button></div>
    </form>
  );
}

function Connection() {
  const { conn, sync, syncError, lastSync, outbox } = useStore((s) => s);
  const [url, setUrl] = useState(conn?.url ?? "");
  const [token, setToken] = useState(conn?.token ?? "");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const pending = Object.keys(outbox).length;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const c = { url: url.trim(), token: token.trim() };
    if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(c.url)) return setMsg("The URL should look like https://script.google.com/macros/s/…/exec");
    setBusy(true); setMsg("");
    try {
      await testConnection(c);
      if (!confirm("Connect this phone to the Google Sheet? Everything on this phone will be copied to the sheet, and the sheet's data will be loaded here.")) return;
      await connect(c);
      setMsg("Connected.");
    } catch (err) {
      setMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="card form" onSubmit={submit}>
      <h3><Cloud size={18} /> Google Sheet</h3>
      {conn ? (
        <p className="muted">
          Connected · {sync === "syncing" ? "syncing…" : sync === "error" ? <span className="neg">sync failed: {syncError}</span> : lastSync ? `last synced ${new Date(lastSync).toLocaleString("en-IN")}` : "not synced yet"}
          {pending > 0 && ` · ${pending} change(s) waiting to upload`}
        </p>
      ) : <p className="muted">Not connected. Data is only on this device. Connect a Google Sheet so it's backed up and shared between phones (setup steps are in the project README).</p>}
      <Field label="Web app URL"><input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://script.google.com/macros/s/…/exec" /></Field>
      <Field label="Access token"><input value={token} onChange={(e) => setToken(e.target.value)} type="password" autoComplete="off" /></Field>
      {msg && <p className={msg === "Connected." ? "ok" : "error"}>{msg}</p>}
      <div className="actions">
        {conn && <button type="button" className="btn ghost" onClick={() => confirm("Disconnect this phone from the sheet? Data stays on this phone and in the sheet.") && connect(null)}>Disconnect</button>}
        {conn && <button type="button" className="btn ghost" onClick={() => void syncNow()}>Sync now</button>}
        <button className="btn primary" disabled={busy || !url || !token}>{busy ? "Checking…" : conn ? "Update" : "Connect"}</button>
      </div>
    </form>
  );
}

function Backup() {
  const fileRef = useRef<HTMLInputElement>(null);
  const data = useStore((s) => s.data);
  function download() {
    const blob = new Blob([exportBackup()], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `staff-payroll-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  }
  async function restore(file: File) {
    try {
      const text = await file.text();
      if (!confirm(`Restore from ${file.name}? Records in the file are merged in. Newer edits on this phone are kept.`)) return;
      importBackup(text);
      alert("Backup restored.");
    } catch (e) {
      alert(e instanceof Error ? e.message : String(e));
    }
  }
  const salaryBill = data.employees.filter((e) => !e.deleted && !e.left).reduce((s, e) => s + e.salary, 0);
  return (
    <section className="card form">
      <h3>Backup file</h3>
      <p className="muted">{data.employees.filter((e) => !e.deleted).length} staff · {data.attendance.length} attendance entries · salary bill {rupees(salaryBill)}/month</p>
      <div className="actions">
        <button className="btn ghost" onClick={download}><Download size={16} /> Download backup</button>
        <button className="btn ghost" onClick={() => fileRef.current?.click()}><Upload size={16} /> Restore</button>
        <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void restore(f); e.target.value = ""; }} />
      </div>
    </section>
  );
}

export function Settings() {
  return (
    <div className="page">
      <header className="page-head"><h1>Settings</h1></header>
      <Business />
      <Connection />
      <Backup />
      <section className="card">
        <h3>Salary rule</h3>
        <p className="muted">Per day = monthly salary ÷ 30, in every month. A full month pays the full salary minus unpaid days. Absent = no pay, Half Day = half pay, Paid Off = full pay (owner's choice). Advances are cut only as much as you choose each month.</p>
      </section>
    </div>
  );
}
