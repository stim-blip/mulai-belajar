import "./styles/tokens.css";
import "./styles/app.css";
import { animateSvgPaths, installCursorSheen, installFloatingTooltip, installGlobalColorWave, showToast, swapText } from "./lib/fx";
import { dateKey, getTheme, loadBelajar, setTheme } from "./lib/store";
import { mountAnalisis } from "./views/analisis";
import { mountBelajar, type ViewHandle } from "./views/belajar";
import { mountDisiplin } from "./views/disiplin";

type Route = "belajar" | "disiplin" | "analisis";

const app = document.querySelector<HTMLDivElement>("#app")!;
let currentHandle: ViewHandle | null = null;

function readRoute(): Route {
  const h = location.hash.replace("#", "").toLowerCase();
  if (h === "disiplin" || h === "analisis") return h;
  return "belajar";
}

function updateSidebarStatus(): void {
  const b = loadBelajar();
  const today = dateKey();
  const todayMin = b.sessions
    .filter(s => dateKey(new Date(s.at)) === today)
    .reduce((acc, s) => acc + (s.minutes || 0), 0);
  const uniqueDays = new Set(b.sessions.map(s => dateKey(new Date(s.at)))).size;

  const status = app.querySelector("#sideStatus");
  if (status) {
    swapText(status, `<strong>${todayMin} mnt hari ini</strong><span>${uniqueDays} / 66 hari terkumpul</span>`, true);
  }
  const badge = app.querySelector("#navStudyBadge");
  if (badge) swapText(badge, `${uniqueDays}/66`);
}

function renderShell(): void {
  const theme = getTheme();
  setTheme(theme);

  app.innerHTML = `
    <div class="shell">
      <aside class="sidebar">
        <div>
          <h1 class="brand-title">Mulai Belajar</h1>
          <p class="brand-sub">riset · fokus · disiplin</p>
          <nav class="nav-list">
            <a class="nav-item" data-nav="belajar" href="#belajar">
              <span class="nav-item-left">
                <svg class="nav-ico" viewBox="0 0 24 24"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>
                <span>Belajar</span>
              </span>
              <span class="nav-badge" id="navStudyBadge">0/66</span>
            </a>
            <a class="nav-item" data-nav="disiplin" href="#disiplin">
              <span class="nav-item-left">
                <svg class="nav-ico" viewBox="0 0 24 24"><path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>
                <span>Disiplin</span>
              </span>
            </a>
            <a class="nav-item" data-nav="analisis" href="#analisis">
              <span class="nav-item-left">
                <svg class="nav-ico" viewBox="0 0 24 24"><line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/></svg>
                <span>Analisis</span>
              </span>
            </a>
          </nav>
        </div>
        <div class="sidebar-foot">
          <div class="sidebar-status" id="sideStatus"></div>
          <button type="button" id="themeToggleBtn" class="ghost" style="text-align:left">
            ${theme === "dark" ? "Mode Terang (Default)" : "Mode Malam"}
          </button>
        </div>
      </aside>
      <main class="main-area">
        <div class="mobile-topbar">
          <span class="mobile-brand">Mulai Belajar</span>
          <button type="button" id="themeToggleMobile" class="ghost" style="padding:5px 10px; font-size:0.78rem">${theme === "dark" ? "Terang" : "Malam"}</button>
        </div>
        <div class="content" id="viewRoot"></div>
      </main>
    </div>
    <nav class="mobile-nav">
      <a data-nav="belajar" href="#belajar">
        <svg class="nav-ico" viewBox="0 0 24 24"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>
        <span>Belajar</span>
      </a>
      <a data-nav="disiplin" href="#disiplin">
        <svg class="nav-ico" viewBox="0 0 24 24"><path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>
        <span>Disiplin</span>
      </a>
      <a data-nav="analisis" href="#analisis">
        <svg class="nav-ico" viewBox="0 0 24 24"><line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/></svg>
        <span>Analisis</span>
      </a>
    </nav>
  `;

  const toggleTheme = () => {
    const next = getTheme() === "dark" ? "light" : "dark";
    setTheme(next);
    showToast(next === "dark" ? "Mode Malam" : "Mode Terang");
    const desk = app.querySelector("#themeToggleBtn");
    const mob = app.querySelector("#themeToggleMobile");
    if (desk) swapText(desk, next === "dark" ? "Mode Terang (Default)" : "Mode Malam");
    if (mob) swapText(mob, next === "dark" ? "Terang" : "Malam");
  };

  app.querySelector("#themeToggleBtn")?.addEventListener("click", toggleTheme);
  app.querySelector("#themeToggleMobile")?.addEventListener("click", toggleTheme);
  updateSidebarStatus();
}

let routeSwapTimer: number | null = null;
let readyTimer: number | null = null;
let isFirstMount = true;

function mountCurrentRoute(): void {
  const route = readRoute();
  const root = app.querySelector<HTMLElement>("#viewRoot")!;
  app.querySelectorAll("[data-nav]").forEach(el => {
    el.classList.toggle("active", el.getAttribute("data-nav") === route);
  });

  if (routeSwapTimer !== null) {
    clearTimeout(routeSwapTimer);
    routeSwapTimer = null;
  }
  if (readyTimer !== null) {
    clearTimeout(readyTimer);
    readyTimer = null;
  }

  const doMount = () => {
    currentHandle?.destroy();
    root.classList.remove("is-ready");
    root.classList.toggle("wide", route !== "belajar");
    window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior });

    if (route === "disiplin") {
      currentHandle = mountDisiplin(root, updateSidebarStatus);
    } else if (route === "analisis") {
      currentHandle = mountAnalisis(root);
    } else {
      currentHandle = mountBelajar(root, updateSidebarStatus);
    }
    animateSvgPaths(root);
    requestAnimationFrame(() => {
      root.classList.remove("route-exit");
    });
    readyTimer = window.setTimeout(() => {
      root.classList.add("is-ready");
      readyTimer = null;
    }, 680);
  };

  if (isFirstMount || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    isFirstMount = false;
    doMount();
    return;
  }

  root.classList.add("route-exit");
  routeSwapTimer = window.setTimeout(() => {
    routeSwapTimer = null;
    doMount();
  }, 145);
}

document.addEventListener("keydown", e => {
  currentHandle?.onKeyDown(e);
});

window.addEventListener("hashchange", mountCurrentRoute);

installCursorSheen();
installFloatingTooltip();
installGlobalColorWave();
renderShell();
mountCurrentRoute();
