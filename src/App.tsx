import { CalendarCheck2, Cloud, CloudOff, HandCoins, LayoutDashboard, RefreshCw, Settings as Cog, Users, WalletCards } from "lucide-react";
import { useEffect, useState } from "react";
import { syncNow, useStore } from "./store";
import { Advances } from "./screens/Advances";
import { Attendance } from "./screens/Attendance";
import { Dashboard, type Tab } from "./screens/Dashboard";
import { Payroll } from "./screens/Payroll";
import { Settings } from "./screens/Settings";
import { Staff } from "./screens/Staff";

const TABS: { id: Tab; label: string; icon: typeof Users }[] = [
  { id: "home", label: "Home", icon: LayoutDashboard },
  { id: "attendance", label: "Attendance", icon: CalendarCheck2 },
  { id: "payroll", label: "Payroll", icon: WalletCards },
  { id: "advances", label: "Balances", icon: HandCoins },
  { id: "staff", label: "Staff", icon: Users },
  { id: "settings", label: "Settings", icon: Cog },
];

const fromHash = (): Tab => {
  const h = location.hash.slice(1) as Tab;
  return TABS.some((t) => t.id === h) ? h : "home";
};

function SyncBadge() {
  const { conn, sync, syncError, outbox } = useStore((s) => s);
  const pending = Object.keys(outbox).length;
  if (!conn) return <span className="sync local" title="Only on this device. Connect a Google Sheet in Settings."><CloudOff size={16} /> This device only</span>;
  return (
    <button className={`sync ${sync}`} onClick={() => void syncNow()} title={sync === "error" ? syncError : "Sync now"}>
      {sync === "syncing" ? <RefreshCw size={16} className="spin" /> : sync === "error" ? <CloudOff size={16} /> : <Cloud size={16} />}
      {sync === "error" ? "Not synced" : pending ? `${pending} to sync` : "Synced"}
    </button>
  );
}

export function App() {
  const [tab, setTab] = useState<Tab>(fromHash);
  useEffect(() => {
    const on = () => setTab(fromHash());
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  const go = (t: Tab) => { location.hash = t; window.scrollTo(0, 0); };

  return (
    <div className="app">
      <nav className="nav">
        <div className="brand">Staff Payroll</div>
        {TABS.map(({ id, label, icon: Icon }) => (
          <button key={id} className={tab === id ? "on" : ""} onClick={() => go(id)} aria-current={tab === id ? "page" : undefined}>
            <Icon size={20} /><span>{label}</span>
          </button>
        ))}
      </nav>
      <main>
        <div className="topbar"><SyncBadge /></div>
        {tab === "home" && <Dashboard go={go} />}
        {tab === "attendance" && <Attendance />}
        {tab === "payroll" && <Payroll />}
        {tab === "advances" && <Advances />}
        {tab === "staff" && <Staff />}
        {tab === "settings" && <Settings />}
      </main>
    </div>
  );
}
