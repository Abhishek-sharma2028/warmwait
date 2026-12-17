import { useEffect, useState, type ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";
import {
  ArrowLeft,
  ArrowUpRight,
  CircleAlert,
  CloudOff,
  Flame,
  LoaderCircle,
} from "lucide-react";
import { RequestError } from "./api";
import type { Window } from "../../../packages/shared/model";

export function Wordmark({ footer = false }: { footer?: boolean }) {
  return (
    <Link
      className={"wordmark " + (footer ? "foot-mark" : "")}
      to="/"
      aria-label="WarmWait home"
    >
      <span className="brand-icon">
        <Flame size={20} fill="currentColor" strokeWidth={1.5} />
      </span>
      <span>
        Warm<span className="brand-wait">Wait</span>
      </span>
    </Link>
  );
}
export function Offline() {
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    const refresh = () => setOnline(navigator.onLine);
    window.addEventListener("online", refresh);
    window.addEventListener("offline", refresh);
    return () => {
      window.removeEventListener("online", refresh);
      window.removeEventListener("offline", refresh);
    };
  }, []);
  return !online ? (
    <div className="offline" role="alert">
      <CloudOff size={17} /> Offline · live queue updates and changes are
      paused.
    </div>
  ) : null;
}
export function useOnline() {
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);
  return online;
}
export function Header() {
  const location = useLocation();
  const is = (path: string) =>
    location.pathname.startsWith(path) ? "page" : undefined;
  return (
    <header className="topbar">
      <div className="wrap topbar-inner">
        <Wordmark />
        <nav aria-label="Main navigation">
          <Link to="/about" aria-current={is("/about")}>
            How it works
          </Link>
          <Link to="/simulation" aria-current={is("/simulation")}>
            Simulation Lab
          </Link>
        </nav>
        <Link className="top-staff" to="/staff/login">
          Staff portal <ArrowUpRight size={16} />
        </Link>
      </div>
    </header>
  );
}
export function Footer() {
  return (
    <footer className="footer">
      <div className="wrap footer-inner">
        <Wordmark footer />
        <span>Team Zero Kelvin · AWS Winter Hacks 2026</span>
        <Link to="/about">
          About the project <ArrowUpRight size={14} />
        </Link>
      </div>
    </footer>
  );
}
export const Busy = ({ text = "Loading…" }: { text?: string }) => (
  <div className="state muted" role="status">
    <LoaderCircle size={19} className="spin" /> {text}
  </div>
);
export const Empty = ({ children }: { children: ReactNode }) => (
  <div className="state muted">{children}</div>
);
export function Problem({
  error,
  fallback,
}: {
  error: unknown;
  fallback?: string;
}) {
  if (!error) return null;
  const message =
    fallback ?? (error instanceof Error ? error.message : "Please try again.");
  return (
    <div className="problem" role="alert">
      <CircleAlert size={18} />
      <span>
        {message}
        {error instanceof RequestError &&
        error.status >= 500 &&
        error.requestId ? (
          <small> Reference {error.requestId}</small>
        ) : null}
      </span>
    </div>
  );
}
export function Back({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link className="back-link" to={to}>
      <ArrowLeft size={17} /> {children}
    </Link>
  );
}
export function SectionHead({
  eyebrow,
  title,
  children,
}: {
  eyebrow?: string;
  title: string;
  children?: ReactNode;
}) {
  return (
    <div className="section-head">
      {eyebrow && <span className="eyebrow">{eyebrow}</span>}
      <h1>{title}</h1>
      {children && <p>{children}</p>}
    </div>
  );
}
export function Status({
  value,
  children,
}: {
  value: string;
  children?: ReactNode;
}) {
  return (
    <span
      className={"status status-" + value.toLowerCase().replace(/[^a-z-]/g, "")}
    >
      <span />
      {children ?? value.replace(/-/g, " ")}
    </span>
  );
}
export function Metric({
  label,
  value,
  detail,
}: {
  label: string;
  value: ReactNode;
  detail?: string;
}) {
  return (
    <div className="metric">
      <span>{label}</span>
      <strong>{value ?? "—"}</strong>
      {detail && <small>{detail}</small>}
    </div>
  );
}
export const formatTime = (value: number, lang = "en-IN") =>
  new Intl.DateTimeFormat(lang, {
    hour: "numeric",
    minute: "2-digit",
    timeZone: "Asia/Kolkata",
  }).format(value);
export const formatWindow = (value: Window | undefined, lang?: string) =>
  value
    ? formatTime(value.start, lang) + " – " + formatTime(value.end, lang)
    : "—";
