import { playChime } from "../lib/audio";
import { burstComplete, showToast, swapText } from "../lib/fx";
import {
  BELAJAR_KEY,
  dateKey,
  esc,
  fmtTime,
  loadBelajar,
  loadDisiplin,
  saveBelajar,
  saveDisiplin,
  type BelajarState
} from "../lib/store";

const DURS = [2, 10, 20, 30, 45];
const ERROR_TYPES = ["Kurang konsep", "Ketipu kalimat", "Buru-buru", "Nggak ada"];
const REVIEW_PLANS = ["Ulang 2 hari", "Pindah ke Anki", "Aman"];
const LAZY_TRIGGERS = [
  { id: "Bosen", swap: "Ganti ke Anki 10 kartu cepat atau 1 soal yang lu lumayan bisa." },
  { id: "Mentok", swap: "Turunin level soal 1 tingkat atau pecah jadi 1 pertanyaan kecil." },
  { id: "Capek", swap: "Jangan scroll (bikin makin capek). Jeda beneran 10–20 mnt tanpa layar." },
  { id: "Bentar doang", swap: "Jebakan klasik. Jalanin timer 2 mnt dulu, habis itu bebas pilih." },
  { id: "Makan", swap: "Putar Spotify/podcast aja, jauhkan HP dari video." }
];

const RING_CIRC = 2 * Math.PI * 94;

function dialTicksMarkup(): string {
  const parts: string[] = [];
  for (let i = 0; i < 60; i++) {
    const angle = (i * 6 * Math.PI) / 180;
    const isMajor = i % 5 === 0;
    const r1 = isMajor ? 105 : 109;
    const r2 = 115;
    const x1 = (122 + r1 * Math.cos(angle)).toFixed(2);
    const y1 = (122 + r1 * Math.sin(angle)).toFixed(2);
    const x2 = (122 + r2 * Math.cos(angle)).toFixed(2);
    const y2 = (122 + r2 * Math.sin(angle)).toFixed(2);
    parts.push(`<line class="dial-tick${isMajor ? " major" : ""}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" />`);
  }
  return parts.join("");
}

const DIAL_TICKS = dialTicksMarkup();

export interface ViewHandle {
  destroy: () => void;
  onKeyDown: (e: KeyboardEvent) => void;
}

export function mountBelajar(root: HTMLElement, onDataChange: () => void): ViewHandle {
  let state: BelajarState = loadBelajar();
  let phase: "ready" | "lazy" | "run" | "close" | "break" = "ready";

  let topic = state.topics.some(t => t.id === state.lastTopic) ? state.lastTopic : state.topics[0].id;
  let durationMin = DURS.includes(state.lastDuration) ? state.lastDuration : 20;
  let curiosity = "";
  let isQuiz = true;
  let correct = 7;
  let total = 10;
  let errorType = "";
  let reviewPlan = "";
  let elapsedSec = 0;

  let focusTotal = durationMin * 60;
  let focusLeft = focusTotal;
  let focusTimer: number | null = null;

  let breakTotal = 5 * 60;
  let breakLeft = breakTotal;
  let breakTimer: number | null = null;

  let lazyUrge: string | null = null;
  let lazyLeft = 60;
  let lazyTimer: number | null = null;

  function clearAllTimers(): void {
    if (focusTimer !== null) { clearInterval(focusTimer); focusTimer = null; }
    if (breakTimer !== null) { clearInterval(breakTimer); breakTimer = null; }
    if (lazyTimer !== null) { clearInterval(lazyTimer); lazyTimer = null; }
    document.title = "Mulai Belajar";
  }

  function setTitle(): void {
    if (focusTimer !== null) document.title = `(${fmtTime(focusLeft)}) ${topic}`;
    else if (breakTimer !== null) document.title = `(Jeda ${fmtTime(breakLeft)}) Mulai Belajar`;
    else document.title = "Mulai Belajar";
  }

  function ringMarkup(idTime: string, idArc: string, idTip: string, idSub: string, mode: "focus" | "break" | "lazy", initTime: string, initSub: string): string {
    const halo = mode === "lazy" ? `<div class="breath-halo low"></div>` : mode === "break" ? `<div class="breath-halo ok"></div>` : "";
    const cls = mode === "lazy" ? " low" : mode === "break" ? " ok" : "";
    return `
      <div class="ring-stage">
        ${halo}
        <svg class="ring-svg" viewBox="0 0 244 244">
          ${DIAL_TICKS}
          <circle class="ring-track" cx="122" cy="122" r="94"></circle>
          <circle id="${idArc}" class="ring-progress${cls}" cx="122" cy="122" r="94"
            stroke-dasharray="${RING_CIRC.toFixed(2)}" stroke-dashoffset="0"></circle>
          <circle id="${idTip}" class="ring-tip${cls}" cx="216" cy="122" r="4.5"></circle>
        </svg>
        <div class="ring-center">
          <div id="${idTime}" class="ring-time">${initTime}</div>
          <div id="${idSub}" class="ring-sub">${initSub}</div>
        </div>
      </div>
    `;
  }

  function updateArc(idArc: string, idTip: string, left: number, totalSec: number): void {
    const el = root.querySelector<SVGCircleElement>(`#${idArc}`);
    const tip = root.querySelector<SVGCircleElement>(`#${idTip}`);
    const ratio = totalSec > 0 ? Math.max(0, Math.min(1, left / totalSec)) : 0;
    if (el) el.style.strokeDashoffset = (RING_CIRC * (1 - ratio)).toFixed(2);
    if (tip) {
      const rad = ratio * Math.PI * 2;
      tip.setAttribute("cx", (122 + 94 * Math.cos(rad)).toFixed(2));
      tip.setAttribute("cy", (122 + 94 * Math.sin(rad)).toFixed(2));
    }
  }

  function render(): void {
    const disp = loadDisiplin();
    const todayChk = disp.checks[dateKey()];
    const hasDisp = Object.keys(disp.checks).length > 0;
    const sleepWhisper = hasDisp && (!todayChk || !todayChk.sleep)
      ? `<div class="muted" style="margin-top:8px; font-size:0.78rem; color:var(--warn)">Info dari Disiplin: tidur belum dicentang hari ini → mulai ringan 2–10 mnt.</div>`
      : "";

    let cardHtml = "";

    if (phase === "ready") {
      // Single source of truth: primary If-Then rule lives in disiplin_harian_v1.rules[0]
      const rule = disp.rules[0] || state.rules[0];
      cardHtml = `
        <div class="card wash-sky enter">
          <div class="tag"><span>SIAP</span><span class="sub">10 detik sebelum mulai</span></div>

          <label class="lbl">Subtes / topik</label>
          <div class="chips chips-scroll" id="topicChips">
            ${state.topics.map(t => `<button type="button" class="chip${topic === t.id ? " active" : ""}" data-topic="${esc(t.id)}">${esc(t.id)}${t.base ? "<small>dasar</small>" : ""}</button>`).join("")}
            <button type="button" class="chip" id="toggleAddTopic" title="Tambah topik">+</button>
          </div>
          <div class="row-2 hidden" id="addTopicRow">
            <input id="customTopicInput" type="text" placeholder="Nama topik..." />
            <button type="button" id="saveTopicBtn">Tambah</button>
          </div>

          <label class="lbl">Durasi</label>
          <div class="chips chips-scroll">
            ${DURS.map(d => `<button type="button" class="chip${durationMin === d ? " active" : ""}" data-dur="${d}">${d} mnt</button>`).join("")}
          </div>

          <label class="lbl" for="curiosityInput">1 pertanyaan / tebakan awal (opsional)</label>
          <input id="curiosityInput" type="text" value="${esc(curiosity)}" placeholder="Bikin otak penasaran dulu sebelum baca materi..." />

          <label class="lbl" for="utilityInput">Buat apa belajar <strong>${esc(topic)}</strong>? (tersimpan otomatis)</label>
          <input id="utilityInput" type="text" value="${esc(state.utilityByTopic[topic] || "")}" placeholder="Kaitin ke tujuan nyata lu..." />

          <div class="if-line" id="ifThenLine">
            ${rule ? `<strong>Aturan mulai:</strong> Kalau ${esc(rule.ifText)}, maka ${esc(rule.thenText)}.` : `<strong>Aturan mulai:</strong> klik buat bikin "Kalau X, maka Y".`}
          </div>
          <div id="ifThenEdit" class="hidden" style="margin-top:8px">
            <div class="row-2">
              <input id="ifEdit" type="text" placeholder="Kalau [pemicu]..." value="${esc(rule?.ifText || "")}" />
              <input id="thenEdit" type="text" placeholder="Maka [aksi 2 mnt]..." value="${esc(rule?.thenText || "")}" />
            </div>
            <div style="margin-top:6px; display:flex; gap:6px">
              <button type="button" id="saveIfBtn" class="primary" style="padding:5px 10px; font-size:0.8rem">Simpan</button>
              <button type="button" id="cancelIfBtn" class="ghost">Batal</button>
            </div>
          </div>
          ${sleepWhisper}

          <div class="actions">
            <button type="button" id="openLazyBtn" class="link-low">Lagi males / pengen scroll?</button>
            <button type="button" id="startBtn" class="primary">Mulai →</button>
          </div>
        </div>
      `;
    } else if (phase === "lazy") {
      const trigObj = LAZY_TRIGGERS.find(t => t.id === lazyUrge);
      cardHtml = `
        <div class="card wash-rose enter">
          <div class="tag"><span style="color:var(--low)">TAHAN 60 DETIK</span><span class="sub">bukan kurang niat — cek pemicunya</span></div>
          <label class="lbl">Apa yang bikin pengen scroll / males?</label>
          <div class="chips">
            ${LAZY_TRIGGERS.map(t => `<button type="button" class="chip${lazyUrge === t.id ? " active" : ""}" data-lazy="${esc(t.id)}">${esc(t.id)}</button>`).join("")}
          </div>
          ${trigObj ? `
            <div class="reminder" style="border-left:3px solid var(--accent)"><strong>Pengganti langsung:</strong> ${esc(trigObj.swap)}</div>
            ${ringMarkup("lazyTime", "lazyArc", "lazyTip", "lazySub", "lazy", fmtTime(lazyLeft), "tarik napas pelan")}
            <div class="center-btns">
              <button type="button" class="primary" id="lazyResistBtn">Tahan &amp; mulai 2 mnt</button>
              <button type="button" id="lazySlipBtn">Kejebak (catat jujur)</button>
            </div>
          ` : ""}
          <div class="actions">
            <button type="button" id="lazyBackBtn" class="ghost">← Balik ke Siap</button>
          </div>
        </div>
      `;
    } else if (phase === "run") {
      const bun = disp.bundle?.trim() || "";
      const util = (state.utilityByTopic[topic] || "").trim();
      const cur = curiosity.trim();
      cardHtml = `
        <div class="card wash-sage enter">
          <div class="tag"><span>${focusTimer !== null ? `<span class="live-dot"></span>` : ""}JALAN</span><span class="sub">${esc(topic)} · ${durationMin} mnt</span></div>
          ${ringMarkup("focusTime", "focusArc", "focusTip", "focusSub", "focus", fmtTime(focusLeft), focusTimer !== null ? "Space buat jeda" : "dijeda")}
          <div class="center-btns">
            <button type="button" id="focusToggleBtn" class="primary">${focusTimer !== null ? "Pause" : "Lanjut"}</button>
            <button type="button" id="focusDoneBtn">Selesai</button>
          </div>
          ${(cur || util || bun) ? `
            <div class="reminder">
              ${cur ? `<div><strong>Tebakan awal:</strong> ${esc(cur)}</div>` : ""}
              ${util ? `<div><strong>Buat apa:</strong> ${esc(util)}</div>` : ""}
              ${bun ? `<div><strong>Bonus sesi ini (dari Disiplin):</strong> ${esc(bun)}</div>` : ""}
            </div>
          ` : ""}
        </div>
      `;
    } else if (phase === "close") {
      const mins = Math.max(1, Math.round(elapsedSec / 60) || durationMin);
      const pct = Math.round((Math.min(correct, total) / Math.max(1, total)) * 100);
      const fCls = pct < 65 ? "low" : pct <= 85 ? "ok" : "warn";
      const fText = pct < 65
        ? "Terlalu berat — turunin level atau pecah konsep dulu."
        : pct <= 85
          ? "Zona optimal (70–80%) — progres terasa nyata."
          : "Sudah nyaman — sesi depan naikin kesulitan / tempo.";
      cardHtml = `
        <div class="card wash-amber enter">
          <div class="tag"><span>TUTUP</span><span class="sub">${esc(topic)} · ${mins} mnt</span></div>
          <div class="chips" style="margin-bottom:10px">
            <button type="button" class="chip${isQuiz ? " active" : ""}" id="modeQuizBtn">Ada soal / hitungan</button>
            <button type="button" class="chip${!isQuiz ? " active" : ""}" id="modeReadBtn">Baca / materi aja</button>
          </div>
          ${isQuiz ? `
            <div class="score-grid">
              <div><label class="lbl" for="correctIn">Benar</label><input id="correctIn" type="number" min="0" value="${correct}" /></div>
              <div><label class="lbl" for="totalIn">Total soal</label><input id="totalIn" type="number" min="1" value="${total}" /></div>
            </div>
            <div class="feedback ${fCls}" id="calibBox"><span class="pct">${pct}%</span>${fText}</div>
            <label class="lbl">Kalau ada yang salah, paling sering gara-gara apa?</label>
            <div class="chips">
              ${ERROR_TYPES.map(et => `<button type="button" class="chip${errorType === et ? " active" : ""}" data-err="${esc(et)}">${esc(et)}</button>`).join("")}
            </div>
          ` : ""}
          ${curiosity.trim() ? `<div class="reminder"><strong>Cek ulang tebakan awal:</strong> "${esc(curiosity.trim())}"</div>` : ""}
          <label class="lbl" for="takeawayIn">Jelaskan ulang singkat seolah ngajarin ade (g ≈ 0.48, opsional)</label>
          <input id="takeawayIn" type="text" placeholder="Inti materi ini gampangnya..." />
          <label class="lbl">Kapan mau diulang? (spaced repetition)</label>
          <div class="chips">
            ${REVIEW_PLANS.map(rp => `<button type="button" class="chip${reviewPlan === rp ? " active" : ""}" data-rev="${esc(rp)}">${esc(rp)}</button>`).join("")}
          </div>
          <div class="actions">
            <button type="button" id="backToRunBtn" class="ghost">← Balik timer</button>
            <button type="button" id="saveBreakBtn" class="primary">Simpan &amp; mulai jeda →</button>
          </div>
        </div>
      `;
    } else if (phase === "break") {
      cardHtml = `
        <div class="card wash-sage enter">
          <div class="tag"><span style="color:var(--ok)">JEDA</span><span class="sub">sesi tersimpan · berhenti sesuai jadwal bukan kabur</span></div>
          <div class="chips" style="justify-content:center; margin-bottom:6px">
            ${[5, 10, 20].map(m => `<button type="button" class="chip${breakTotal === m * 60 ? " active" : ""}" data-brk="${m}">${m} mnt</button>`).join("")}
          </div>
          ${ringMarkup("breakTime", "breakArc", "breakTip", "breakSub", "break", fmtTime(breakLeft), "lepas layar sebentar")}
          <div class="center-btns">
            <button type="button" id="breakToggleBtn" class="primary">${breakTimer !== null ? "Pause jeda" : "Lanjut jeda"}</button>
            <button type="button" id="newSessionBtn">Sesi baru</button>
          </div>
        </div>
      `;
    }

    const weekAgo = Date.now() - 7 * 86400000;
    const recent = state.sessions.filter(s => new Date(s.at).getTime() >= weekAgo);
    const totalMin = recent.reduce((a, b) => a + (b.minutes || 0), 0);

    const stepIdx = phase === "run" ? 1 : (phase === "close" || phase === "break") ? 2 : 0;
    const phaseRail = `
      <div class="phase-rail">
        <div class="phase-step${stepIdx === 0 ? " active" : stepIdx > 0 ? " done" : ""}">01 SIAP</div>
        <div class="phase-step${stepIdx === 1 ? " active" : stepIdx > 1 ? " done" : ""}">02 JALAN</div>
        <div class="phase-step${stepIdx === 2 ? " active" : ""}">03 TUTUP &amp; JEDA</div>
      </div>
    `;

    root.innerHTML = `
      <div class="page-head">
        <h2>Belajar</h2>
        <span class="sub">tenang · terukur · offline</span>
      </div>
      ${phaseRail}
      ${cardHtml}
      <details>
        <summary>
          <span>Riwayat 7 hari &amp; backup</span>
          <span class="mono" style="font-size:0.74rem">${recent.length} sesi · ${totalMin} mnt</span>
        </summary>
        ${state.sessions.length ? state.sessions.slice(0, 15).map(s => {
          const dt = new Date(s.at).toLocaleString("id-ID", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
          return `
            <div class="habit-row" style="padding:9px 0">
              <div>
                <div style="font-size:0.86rem"><strong>${esc(s.topic)}</strong> · ${s.minutes} mnt${s.isQuiz ? ` · ${s.correct}/${s.total} (${s.accuracy}%)` : ""}</div>
                ${s.takeaway ? `<div style="font-size:0.82rem; margin-top:2px">${esc(s.takeaway)}</div>` : ""}
                <div class="habit-meta">${dt}${s.errorType && s.errorType !== "Nggak ada" ? ` · salah: ${esc(s.errorType)}` : ""}${s.reviewPlan ? ` · ${esc(s.reviewPlan)}` : ""}</div>
              </div>
              <button type="button" class="ghost" data-del-session="${s.id}" style="font-size:0.74rem; padding:3px 6px">Hapus</button>
            </div>
          `;
        }).join("") : `<p class="muted" style="margin:4px 0 0">Belum ada sesi tersimpan.</p>`}
        <div style="display:flex; gap:8px; margin-top:12px; padding-top:10px; border-top:1px solid var(--border)">
          <button type="button" id="exportBelajarBtn" style="font-size:0.8rem">Export JSON</button>
          <button type="button" id="importBelajarBtn" style="font-size:0.8rem">Import JSON</button>
          <input id="importBelajarFile" type="file" accept=".json,application/json" class="hidden" />
        </div>
      </details>
      <details>
        <summary><span>Kenapa alur ini? (ringkasan riset)</span><span class="mono" style="font-size:0.74rem">2021–2026</span></summary>
        <ul class="cite-list">
          <li><strong>Autonomy &amp; Competence (g = 1.14 / 0.48–0.58):</strong> Wang et al. (2024, <em>Learning &amp; Motivation</em>, N = 9.433).</li>
          <li><strong>Curiosity / Tebakan awal (g = 0.44–0.57):</strong> Radhakrishna &amp; Padakannaya (2026, <em>Psychon. Bull. Rev.</em>, 47 studi).</li>
          <li><strong>If-Then (d = 0.61–0.65):</strong> Gollwitzer &amp; Sheeran (2006, 94 uji).</li>
          <li><strong>Utility Value (PNAS 2023):</strong> Asher et al. (N = 2.505).</li>
          <li><strong>Micro-break (d = 0.35–0.36):</strong> Albulescu et al. (2022, <em>PLOS ONE</em>, N = 2.335).</li>
        </ul>
      </details>
    `;

    bind();
    if (phase === "run") updateArc("focusArc", "focusTip", focusLeft, focusTotal);
    if (phase === "break") updateArc("breakArc", "breakTip", breakLeft, breakTotal);
    if (phase === "lazy" && lazyUrge) updateArc("lazyArc", "lazyTip", lazyLeft, 60);
  }

  function startFocus(mins: number): void {
    clearAllTimers();
    durationMin = mins;
    elapsedSec = 0;
    focusTotal = mins * 60;
    focusLeft = focusTotal;
    phase = "run";
    runFocusLoop();
    render();
  }

  function runFocusLoop(): void {
    if (focusTimer !== null) return;
    focusTimer = window.setInterval(() => {
      if (focusLeft > 0) {
        focusLeft--;
        elapsedSec++;
        const t = root.querySelector("#focusTime");
        if (t) t.textContent = fmtTime(focusLeft);
        updateArc("focusArc", "focusTip", focusLeft, focusTotal);
        setTitle();
      } else {
        clearAllTimers();
        playChime();
        burstComplete(root.querySelector(".ring-stage"), "#2c5e5a");
        phase = "close";
        render();
      }
    }, 1000);
    setTitle();
  }

  function stopFocus(): void {
    if (focusTimer !== null) { clearInterval(focusTimer); focusTimer = null; }
    setTitle();
    render();
  }

  function startBreak(mins: number): void {
    clearAllTimers();
    breakTotal = mins * 60;
    breakLeft = breakTotal;
    phase = "break";
    runBreakLoop();
    render();
  }

  function runBreakLoop(): void {
    if (breakTimer !== null) return;
    breakTimer = window.setInterval(() => {
      if (breakLeft > 0) {
        breakLeft--;
        const t = root.querySelector("#breakTime");
        if (t) t.textContent = fmtTime(breakLeft);
        updateArc("breakArc", "breakTip", breakLeft, breakTotal);
        setTitle();
      } else {
        clearAllTimers();
        playChime();
        swapText(root.querySelector("#breakSub"), "jeda selesai");
      }
    }, 1000);
    setTitle();
  }

  function startLazyTimer(): void {
    if (lazyTimer !== null) { clearInterval(lazyTimer); lazyTimer = null; }
    lazyLeft = 60;
    lazyTimer = window.setInterval(() => {
      if (lazyLeft > 0) {
        lazyLeft--;
        const t = root.querySelector("#lazyTime");
        if (t) t.textContent = fmtTime(lazyLeft);
        updateArc("lazyArc", "lazyTip", lazyLeft, 60);
      } else {
        if (lazyTimer !== null) { clearInterval(lazyTimer); lazyTimer = null; }
        playChime();
      }
    }, 1000);
  }

  function bind(): void {
    root.querySelectorAll<HTMLButtonElement>("[data-topic]").forEach(b => {
      b.addEventListener("click", () => {
        topic = b.dataset.topic!;
        state.lastTopic = topic;
        saveBelajar(state);
        render();
      });
    });

    root.querySelector("#toggleAddTopic")?.addEventListener("click", () => {
      root.querySelector("#addTopicRow")?.classList.toggle("hidden");
      root.querySelector<HTMLInputElement>("#customTopicInput")?.focus();
    });

    root.querySelector("#saveTopicBtn")?.addEventListener("click", () => {
      const val = root.querySelector<HTMLInputElement>("#customTopicInput")?.value.trim();
      if (!val) return;
      if (!state.topics.some(t => t.id.toLowerCase() === val.toLowerCase())) {
        state.topics.push({ id: val, base: false });
      }
      topic = val;
      state.lastTopic = val;
      saveBelajar(state);
      render();
    });

    root.querySelectorAll<HTMLButtonElement>("[data-dur]").forEach(b => {
      b.addEventListener("click", () => {
        durationMin = Number(b.dataset.dur);
        state.lastDuration = durationMin;
        saveBelajar(state);
        render();
      });
    });

    root.querySelector<HTMLInputElement>("#curiosityInput")?.addEventListener("input", e => {
      curiosity = (e.target as HTMLInputElement).value;
    });

    root.querySelector<HTMLInputElement>("#utilityInput")?.addEventListener("input", e => {
      state.utilityByTopic[topic] = (e.target as HTMLInputElement).value;
      saveBelajar(state);
    });

    root.querySelector("#ifThenLine")?.addEventListener("click", () => {
      root.querySelector("#ifThenEdit")?.classList.toggle("hidden");
    });

    root.querySelector("#cancelIfBtn")?.addEventListener("click", () => {
      root.querySelector("#ifThenEdit")?.classList.add("hidden");
    });

    root.querySelector("#saveIfBtn")?.addEventListener("click", () => {
      const ifText = root.querySelector<HTMLInputElement>("#ifEdit")?.value.trim() || "";
      const thenText = root.querySelector<HTMLInputElement>("#thenEdit")?.value.trim() || "";
      if (ifText && thenText) {
        const d = loadDisiplin();
        if (d.rules.length) d.rules[0] = { ...d.rules[0], ifText, thenText };
        else d.rules.unshift({ id: Date.now(), ifText, thenText });
        saveDisiplin(d);
        showToast("Aturan disimpan (sinkron Disiplin)");
      }
      render();
    });

    root.querySelector("#startBtn")?.addEventListener("click", () => startFocus(durationMin));

    root.querySelector("#openLazyBtn")?.addEventListener("click", () => {
      lazyUrge = null;
      phase = "lazy";
      render();
    });

    root.querySelectorAll<HTMLButtonElement>("[data-lazy]").forEach(b => {
      b.addEventListener("click", () => {
        lazyUrge = b.dataset.lazy!;
        render();
        startLazyTimer();
      });
    });

    root.querySelector("#lazyBackBtn")?.addEventListener("click", () => {
      clearAllTimers();
      phase = "ready";
      render();
    });

    root.querySelector("#lazyResistBtn")?.addEventListener("click", () => {
      if (lazyUrge) {
        const d = loadDisiplin();
        d.urges.unshift({ id: Date.now(), at: new Date().toISOString(), item: "Scroll", trigger: lazyUrge, resisted: true });
        saveDisiplin(d);
        showToast("Berhasil ditahan ✓");
      }
      startFocus(2);
    });

    root.querySelector("#lazySlipBtn")?.addEventListener("click", () => {
      if (lazyUrge) {
        const d = loadDisiplin();
        d.urges.unshift({ id: Date.now(), at: new Date().toISOString(), item: "Scroll", trigger: lazyUrge, resisted: false });
        saveDisiplin(d);
        showToast("Dicatat ke Disiplin");
      }
      clearAllTimers();
      phase = "ready";
      render();
    });

    root.querySelector("#focusToggleBtn")?.addEventListener("click", () => {
      if (focusTimer !== null) stopFocus();
      else { runFocusLoop(); render(); }
    });

    root.querySelector("#focusDoneBtn")?.addEventListener("click", () => {
      clearAllTimers();
      phase = "close";
      render();
    });

    root.querySelector("#modeQuizBtn")?.addEventListener("click", () => { isQuiz = true; render(); });
    root.querySelector("#modeReadBtn")?.addEventListener("click", () => { isQuiz = false; render(); });

    const updateCalibLive = () => {
      const c = Math.max(0, Number(root.querySelector<HTMLInputElement>("#correctIn")?.value) || 0);
      const t = Math.max(1, Number(root.querySelector<HTMLInputElement>("#totalIn")?.value) || 1);
      correct = Math.min(c, t);
      total = t;
      const pct = Math.round((correct / total) * 100);
      const box = root.querySelector("#calibBox");
      if (!box) return;
      box.className = `feedback ${pct < 65 ? "low" : pct <= 85 ? "ok" : "warn"}`;
      swapText(box, `<span class="pct">${pct}%</span>${pct < 65 ? "Terlalu berat — turunin level atau pecah konsep dulu." : pct <= 85 ? "Zona optimal (70–80%) — progres terasa nyata." : "Sudah nyaman — sesi depan naikin kesulitan / tempo."}`, true);
    };

    root.querySelector("#correctIn")?.addEventListener("input", updateCalibLive);
    root.querySelector("#totalIn")?.addEventListener("input", updateCalibLive);

    root.querySelectorAll<HTMLButtonElement>("[data-err]").forEach(b => {
      b.addEventListener("click", () => {
        errorType = errorType === b.dataset.err ? "" : b.dataset.err!;
        render();
      });
    });

    root.querySelectorAll<HTMLButtonElement>("[data-rev]").forEach(b => {
      b.addEventListener("click", () => {
        reviewPlan = reviewPlan === b.dataset.rev ? "" : b.dataset.rev!;
        render();
      });
    });

    root.querySelector("#backToRunBtn")?.addEventListener("click", () => { phase = "run"; render(); });

    root.querySelector("#saveBreakBtn")?.addEventListener("click", () => {
      const minutes = Math.max(1, Math.round(elapsedSec / 60) || durationMin);
      const takeaway = root.querySelector<HTMLInputElement>("#takeawayIn")?.value.trim() || "";
      state.sessions.unshift({
        id: Date.now(),
        at: new Date().toISOString(),
        topic,
        mode: isQuiz ? "Soal" : "Materi",
        minutes,
        curiosity: curiosity.trim(),
        isQuiz,
        correct: isQuiz ? correct : null,
        total: isQuiz ? total : null,
        accuracy: isQuiz ? Math.round((correct / total) * 100) : null,
        errorType: isQuiz ? errorType : "",
        reviewPlan,
        takeaway
      });
      saveBelajar(state);
      burstComplete(root.querySelector("#saveBreakBtn"), "#2f6b47");
      showToast("Sesi tersimpan ✓");
      onDataChange();
      startBreak(5);
    });

    root.querySelectorAll<HTMLButtonElement>("[data-brk]").forEach(b => {
      b.addEventListener("click", () => startBreak(Number(b.dataset.brk)));
    });

    root.querySelector("#breakToggleBtn")?.addEventListener("click", () => {
      if (breakTimer !== null) {
        clearInterval(breakTimer);
        breakTimer = null;
        setTitle();
        render();
      } else {
        runBreakLoop();
        render();
      }
    });

    root.querySelector("#newSessionBtn")?.addEventListener("click", () => {
      clearAllTimers();
      curiosity = "";
      elapsedSec = 0;
      errorType = "";
      reviewPlan = "";
      phase = "ready";
      render();
    });

    root.querySelectorAll<HTMLButtonElement>("[data-del-session]").forEach(b => {
      b.addEventListener("click", () => {
        const id = Number(b.dataset.delSession);
        state.sessions = state.sessions.filter(s => s.id !== id);
        saveBelajar(state);
        onDataChange();
        render();
      });
    });

    root.querySelector("#exportBelajarBtn")?.addEventListener("click", () => {
      const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "mulai-belajar-backup.json";
      a.click();
      URL.revokeObjectURL(url);
    });

    root.querySelector("#importBelajarBtn")?.addEventListener("click", () => {
      root.querySelector<HTMLInputElement>("#importBelajarFile")?.click();
    });

    root.querySelector<HTMLInputElement>("#importBelajarFile")?.addEventListener("change", e => {
      const file = (e.target as HTMLInputElement).files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = JSON.parse(String(reader.result));
          if (!parsed || typeof parsed !== "object") throw new Error("bad");
          localStorage.setItem(BELAJAR_KEY, JSON.stringify(parsed));
          state = loadBelajar();
          onDataChange();
          render();
        } catch {
          alert("File JSON tidak valid.");
        }
      };
      reader.readAsText(file);
    });
  }

  render();

  return {
    destroy: clearAllTimers,
    onKeyDown: (e: KeyboardEvent) => {
      const tag = document.activeElement?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      if (e.key === "Escape" && phase === "lazy") {
        clearAllTimers();
        phase = "ready";
        render();
      } else if (e.code === "Space") {
        if (phase === "run") {
          e.preventDefault();
          if (focusTimer !== null) stopFocus();
          else { runFocusLoop(); render(); }
        } else if (phase === "break") {
          e.preventDefault();
          if (breakTimer !== null) {
            clearInterval(breakTimer);
            breakTimer = null;
            render();
          } else {
            runBreakLoop();
            render();
          }
        }
      }
    }
  };
}
