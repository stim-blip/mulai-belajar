import { dateKey, type StudySession } from "./store";

export interface WilsonResult {
  p: number;
  lo: number;
  hi: number;
}

export function median(arr: number[]): number {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

export function wilsonCI(k: number, n: number, z = 1.96): WilsonResult {
  if (n <= 0) return { p: 0, lo: 0, hi: 0 };
  const p = k / n;
  const denom = 1 + (z * z) / n;
  const center = (p + (z * z) / (2 * n)) / denom;
  const half = (z * Math.sqrt((p * (1 - p) + (z * z) / (4 * n)) / n)) / denom;
  return {
    p: Math.round(p * 100),
    lo: Math.max(0, Math.round((center - half) * 100)),
    hi: Math.min(100, Math.round((center + half) * 100))
  };
}

export interface SpreadInfo {
  count: number;
  minLabel: string;
  maxLabel: string;
  spreadMin: number;
  spreadText: string;
  status: "konsisten" | "lumayan" | "masih nyebar";
}

function fmtMinutesClock(m: number): string {
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

export function computeStartSpread(sessions: StudySession[], days = 7): SpreadInfo | null {
  const cutoff = Date.now() - days * 86400000;
  const firstByDay: Record<string, number> = {};
  sessions
    .filter(s => new Date(s.at).getTime() >= cutoff)
    .forEach(s => {
      const dt = new Date(s.at);
      const dk = dateKey(dt);
      const mins = dt.getHours() * 60 + dt.getMinutes();
      if (firstByDay[dk] === undefined || mins < firstByDay[dk]) firstByDay[dk] = mins;
    });
  const starts = Object.values(firstByDay);
  if (!starts.length) return null;
  const minM = Math.min(...starts);
  const maxM = Math.max(...starts);
  const spreadMin = maxM - minM;
  const spreadText = spreadMin >= 60 ? `${(spreadMin / 60).toFixed(1)} jam` : `${spreadMin} mnt`;
  const status: SpreadInfo["status"] = spreadMin <= 60 ? "konsisten" : spreadMin <= 150 ? "lumayan" : "masih nyebar";
  return {
    count: starts.length,
    minLabel: fmtMinutesClock(minM),
    maxLabel: fmtMinutesClock(maxM),
    spreadMin,
    spreadText,
    status
  };
}

export function computeWakeSpread(wakeISOs: string[], days = 7): SpreadInfo | null {
  const cutoff = Date.now() - days * 86400000;
  const mins = wakeISOs
    .filter(iso => new Date(iso).getTime() >= cutoff)
    .map(iso => {
      const d = new Date(iso);
      return d.getHours() * 60 + d.getMinutes();
    });
  if (!mins.length) return null;
  const minM = Math.min(...mins);
  const maxM = Math.max(...mins);
  const spreadMin = maxM - minM;
  const spreadText = spreadMin >= 60 ? `${(spreadMin / 60).toFixed(1)} jam` : `${spreadMin} mnt`;
  const status: SpreadInfo["status"] = spreadMin <= 60 ? "konsisten" : spreadMin <= 120 ? "lumayan" : "masih nyebar";
  return {
    count: mins.length,
    minLabel: fmtMinutesClock(minM),
    maxLabel: fmtMinutesClock(maxM),
    spreadMin,
    spreadText,
    status
  };
}
