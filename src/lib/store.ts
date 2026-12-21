export interface Topic {
  id: string;
  base: boolean;
}

export interface IfThenRule {
  id: number;
  ifText: string;
  thenText: string;
}

export interface StudySession {
  id: number;
  at: string;
  topic: string;
  mode: "Soal" | "Materi";
  minutes: number;
  curiosity: string;
  isQuiz: boolean;
  correct: number | null;
  total: number | null;
  accuracy: number | null;
  errorType: string;
  reviewPlan: string;
  takeaway: string;
}

export interface UrgeLog {
  id: number;
  at: string;
  item?: string;
  trigger: string;
  resisted: boolean;
}

export interface BelajarState {
  theme?: "light" | "dark";
  topics: Topic[];
  lastTopic: string;
  lastDuration: number;
  utilityByTopic: Record<string, string>;
  rules: IfThenRule[];
  sessions: StudySession[];
  urges: UrgeLog[];
}

export interface DailyCheck {
  sleep: boolean;
  move: boolean;
  phone: boolean;
  night: boolean;
}

export interface SleepLog {
  bed: string | null;
  wake: string;
  durMin: number | null;
}

export interface Habit {
  id: number;
  name: string;
  anchor?: string;
  min?: string;
  target: 66 | 78;
  days: string[];
}

export interface ScheduleItem {
  id: number;
  label: string;
  start: string; // "HH:MM"
  minutes: number;
  done: boolean;
}

export interface DisiplinState {
  theme?: "light" | "dark";
  checks: Record<string, DailyCheck>;
  pendingBed: string | null;
  sleepLogs: SleepLog[];
  habits: Habit[];
  schedule: ScheduleItem[];
  bundle: string;
  rules: IfThenRule[];
  avoidList: string[];
  urges: UrgeLog[];
}

export const BELAJAR_KEY = "mulai_belajar_v1";
export const DISIPLIN_KEY = "disiplin_harian_v1";
export const THEME_KEY = "mb_theme_v1";

export const DEFAULT_TOPICS: Topic[] = [
  { id: "LBI", base: true },
  { id: "LBE", base: true },
  { id: "PPU", base: true },
  { id: "PBM", base: true },
  { id: "PK", base: false },
  { id: "PM", base: false },
  { id: "PU", base: false }
];

export const DEFAULT_BELAJAR: BelajarState = {
  topics: DEFAULT_TOPICS,
  lastTopic: "LBI",
  lastDuration: 20,
  utilityByTopic: { LBI: "Biar kuat baca teks panjang & nggak kejebak simpulan pas UTBK." },
  rules: [{ id: 1, ifText: "laptop nyala sebelum ngoding", thenText: "buka 1 soal dulu (2 menit)" }],
  sessions: [],
  urges: []
};

export const DEFAULT_AVOID = ["Scroll", "Daydreaming"];

export const DEFAULT_DISIPLIN: DisiplinState = {
  checks: {},
  pendingBed: null,
  sleepLogs: [],
  habits: [
    { id: 1, name: "Tidur tepat waktu", anchor: "malam, lampu mati", min: "HP di charger jauh", target: 66, days: [] },
    { id: 2, name: "Gerak / workout", anchor: "pulang sekolah / pagi", min: "1 set / 5 mnt", target: 78, days: [] },
    { id: 3, name: "HP jauh saat fokus", anchor: "di meja belajar", min: "2 mnt awal", target: 66, days: [] }
  ],
  schedule: [
    { id: 1, label: "Sesi Belajar 1", start: "04:25", minutes: 30, done: false },
    { id: 2, label: "Workout", start: "15:15", minutes: 25, done: false },
    { id: 3, label: "Sesi Belajar 2", start: "18:15", minutes: 30, done: false }
  ],
  bundle: "",
  rules: [
    { id: 1, ifText: "bangun pagi / selesai aktivitas", thenText: "langsung taruh HP jauh sebelum duduk" },
    { id: 2, ifText: "bosen & pengen buka sosmed", thenText: "jalan 5 mnt tanpa HP atau 10 push-up" }
  ],
  avoidList: DEFAULT_AVOID,
  urges: []
};

export function dateKey(d: Date = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function fmtTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

export function fmtClockISO(iso: string): string {
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

export function esc(s: string): string {
  return String(s).replace(/[&<>"']/g, m => (
    { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m] as string
  ));
}

export function getTheme(): "light" | "dark" {
  const t = localStorage.getItem(THEME_KEY);
  return t === "dark" ? "dark" : "light";
}

export function setTheme(theme: "light" | "dark"): void {
  localStorage.setItem(THEME_KEY, theme);
  document.body.classList.toggle("dark", theme === "dark");
}

export function loadBelajar(): BelajarState {
  try {
    const raw = localStorage.getItem(BELAJAR_KEY);
    if (!raw) return structuredClone(DEFAULT_BELAJAR);
    const p = JSON.parse(raw) as Partial<BelajarState>;
    return {
      ...structuredClone(DEFAULT_BELAJAR),
      ...p,
      topics: Array.isArray(p.topics) && p.topics.length ? p.topics : structuredClone(DEFAULT_TOPICS),
      rules: Array.isArray(p.rules) && p.rules.length ? p.rules : structuredClone(DEFAULT_BELAJAR.rules),
      sessions: Array.isArray(p.sessions) ? p.sessions : [],
      urges: Array.isArray(p.urges) ? p.urges : []
    };
  } catch {
    return structuredClone(DEFAULT_BELAJAR);
  }
}

export function saveBelajar(s: BelajarState): void {
  localStorage.setItem(BELAJAR_KEY, JSON.stringify(s));
}

export function loadDisiplin(): DisiplinState {
  try {
    const raw = localStorage.getItem(DISIPLIN_KEY);
    if (!raw) return structuredClone(DEFAULT_DISIPLIN);
    const p = JSON.parse(raw) as Partial<DisiplinState>;
    return {
      ...structuredClone(DEFAULT_DISIPLIN),
      ...p,
      checks: p.checks && typeof p.checks === "object" ? p.checks : {},
      pendingBed: p.pendingBed ?? null,
      sleepLogs: Array.isArray(p.sleepLogs) ? p.sleepLogs : [],
      habits: Array.isArray(p.habits) ? p.habits : structuredClone(DEFAULT_DISIPLIN.habits),
      schedule: Array.isArray(p.schedule) ? p.schedule : structuredClone(DEFAULT_DISIPLIN.schedule),
      rules: Array.isArray(p.rules) ? p.rules : structuredClone(DEFAULT_DISIPLIN.rules),
      avoidList: Array.isArray(p.avoidList) && p.avoidList.length ? p.avoidList : [...DEFAULT_AVOID],
      urges: Array.isArray(p.urges) ? p.urges : []
    };
  } catch {
    return structuredClone(DEFAULT_DISIPLIN);
  }
}

export function saveDisiplin(s: DisiplinState): void {
  localStorage.setItem(DISIPLIN_KEY, JSON.stringify(s));
}

export function todayCheck(d: DisiplinState): DailyCheck {
  const k = dateKey();
  if (!d.checks[k]) d.checks[k] = { sleep: false, move: false, phone: false, night: false };
  return d.checks[k];
}
