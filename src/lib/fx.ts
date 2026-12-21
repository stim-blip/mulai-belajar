let toastTimer: number | null = null;
let currentToast: HTMLDivElement | null = null;

export function showToast(message: string): void {
  if (toastTimer !== null) {
    clearTimeout(toastTimer);
    toastTimer = null;
  }
  if (currentToast) {
    currentToast.remove();
    currentToast = null;
  }
  const el = document.createElement("div");
  el.className = "toast";
  el.textContent = message;
  document.body.appendChild(el);
  currentToast = el;

  toastTimer = window.setTimeout(() => {
    el.classList.add("leaving");
    window.setTimeout(() => {
      if (currentToast === el) currentToast = null;
      el.remove();
    }, 220);
  }, 1600);
}

/**
 * Instant floating hover tooltip for elements with [data-tip].
 */
export function installFloatingTooltip(): void {
  let tipEl: HTMLDivElement | null = null;

  const ensureTip = () => {
    if (!tipEl) {
      tipEl = document.createElement("div");
      tipEl.className = "floating-tip";
      document.body.appendChild(tipEl);
    }
    return tipEl;
  };

  document.addEventListener("pointerover", e => {
    const target = (e.target as HTMLElement | null)?.closest<HTMLElement>("[data-tip]");
    if (!target) return;
    const text = target.getAttribute("data-tip");
    if (!text) return;
    const el = ensureTip();
    el.textContent = text;
    el.classList.add("show");
  });

  document.addEventListener("pointermove", e => {
    if (!tipEl || !tipEl.classList.contains("show")) return;
    const pad = 12;
    const x = Math.min(window.innerWidth - tipEl.offsetWidth - 10, e.clientX + pad);
    const y = Math.max(8, e.clientY - tipEl.offsetHeight - pad);
    tipEl.style.left = `${x}px`;
    tipEl.style.top = `${y}px`;
  }, { passive: true });

  document.addEventListener("pointerout", e => {
    const target = (e.target as HTMLElement | null)?.closest<HTMLElement>("[data-tip]");
    if (!target || !tipEl) return;
    tipEl.classList.remove("show");
  });
}

/**
 * Set exact stroke-dasharray/offset from real SVG path length for crisp draw animation.
 */
export function animateSvgPaths(root: HTMLElement): void {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const els = Array.from(root.querySelectorAll<SVGGeometryElement>(".trend-line, .trend-ols, .spark-svg polyline"));
  els.forEach(el => {
    if (typeof el.getTotalLength !== "function") return;
    const len = el.getTotalLength();
    if (!len || !Number.isFinite(len)) return;
    el.style.transition = "none";
    el.style.strokeDasharray = `${len}`;
    el.style.strokeDashoffset = `${len}`;
  });
  // Trigger all path draws together on the next painted frame (no flash!)
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      els.forEach(el => {
        el.style.transition = "stroke-dashoffset 0.85s cubic-bezier(0.22, 1, 0.36, 1)";
        el.style.strokeDashoffset = "0";
      });
    });
  });
}

/**
 * Cursor-following matte light sheen on cards (Linear/Raycast style, non-neon).
 */
export function installCursorSheen(): void {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  let raf = 0;
  let lastX = 0;
  let lastY = 0;

  document.addEventListener("pointermove", e => {
    lastX = e.clientX;
    lastY = e.clientY;
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      const cards = document.querySelectorAll<HTMLElement>(".card, .bento-card");
      cards.forEach(card => {
        const r = card.getBoundingClientRect();
        const inside = lastX >= r.left - 80 && lastX <= r.right + 80 && lastY >= r.top - 80 && lastY <= r.bottom + 80;
        if (!inside) {
          card.style.setProperty("--sheen-a", "0");
          return;
        }
        card.style.setProperty("--mx", `${lastX - r.left}px`);
        card.style.setProperty("--my", `${lastY - r.top}px`);
        card.style.setProperty("--sheen-a", "1");
      });
    });
  }, { passive: true });
}

/**
 * Localized color spread wave from exact click point inside buttons/chips/pills.
 */
export function spawnColorWave(target: HTMLElement, clientX: number, clientY: number, color = "var(--accent)"): void {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const rect = target.getBoundingClientRect();
  const size = Math.max(rect.width, rect.height) * 2.2;
  const wave = document.createElement("span");
  wave.className = "color-wave";
  wave.style.width = `${size}px`;
  wave.style.height = `${size}px`;
  wave.style.left = `${clientX - rect.left}px`;
  wave.style.top = `${clientY - rect.top}px`;
  wave.style.background = color;
  target.classList.add("wave-host");
  target.appendChild(wave);
  window.setTimeout(() => wave.remove(), 520);
}

export function installGlobalColorWave(): void {
  document.addEventListener("pointerdown", e => {
    const el = (e.target as HTMLElement | null)?.closest<HTMLElement>("button, .check-pill");
    if (!el || (el instanceof HTMLButtonElement && el.disabled)) return;
    const isOk = el.classList.contains("check-pill") || el.hasAttribute("data-mark");
    spawnColorWave(el, e.clientX, e.clientY, isOk ? "rgba(47, 107, 71, 0.28)" : "rgba(44, 94, 90, 0.24)");
  });
}

/**
 * Smooth text exit -> swap -> enter transition (fade + slight blur + vertical glide).
 */
export function swapText(el: Element | null, nextHtml: string, isHtml = false): void {
  if (!el) return;
  const current = isHtml ? el.innerHTML : el.textContent;
  if (current === nextHtml) return;
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    if (isHtml) el.innerHTML = nextHtml;
    else el.textContent = nextHtml;
    return;
  }
  el.classList.add("text-swapping-out");
  window.setTimeout(() => {
    if (isHtml) el.innerHTML = nextHtml;
    else el.textContent = nextHtml;
    el.classList.remove("text-swapping-out");
    el.classList.add("text-swapping-in");
    window.setTimeout(() => el.classList.remove("text-swapping-in"), 260);
  }, 130);
}
/**
 * Completion dissolve/shatter burst of subtle dots from an element's center.
 */
export function burstComplete(el?: Element | null, color = "#2f6b47"): void {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  let cx = window.innerWidth / 2;
  let cy = window.innerHeight / 2;
  if (el) {
    const r = el.getBoundingClientRect();
    cx = r.left + r.width / 2;
    cy = r.top + r.height / 2;
  }

  const count = 18;
  for (let i = 0; i < count; i++) {
    const p = document.createElement("span");
    p.className = "burst-dot";
    const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.35;
    const dist = 34 + Math.random() * 54;
    const dx = Math.cos(angle) * dist;
    const dy = Math.sin(angle) * dist - 8;
    const sz = 4 + Math.random() * 4;
    p.style.left = `${cx}px`;
    p.style.top = `${cy}px`;
    p.style.width = `${sz}px`;
    p.style.height = `${sz}px`;
    p.style.background = i % 3 === 0 ? "#c85a32" : color;
    p.style.setProperty("--dx", `${dx.toFixed(1)}px`);
    p.style.setProperty("--dy", `${dy.toFixed(1)}px`);
    document.body.appendChild(p);
    window.setTimeout(() => p.remove(), 680);
  }
}
