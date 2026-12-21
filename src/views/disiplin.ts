import { playChime } from "../lib/audio";
import { burstComplete, showToast } from "../lib/fx";
import { computeStartSpread, computeWakeSpread } from "../lib/stats";
import {
  DISIPLIN_KEY,
  dateKey,
  esc,
  fmtClockISO,
  fmtTime,
  loadBelajar,
  loadDisiplin,
  saveDisiplin,
  todayCheck,
  type DisiplinState
} from "../lib/store";
import type { ViewHandle } from "./belajar";

const URGES = [
  { id: "Bosen", swap: "Competing response: ganti ke aksi fisik/ringan 5 mnt (rapihin meja / 10 kartu / jalan)." },
  { id: "Stres / mentok", swap: "Pecah tugas jadi 1 langkah paling kecil, tulis di kertas, atau cuci muka." },
  { id: "Capek", swap: "Istirahat beneran 10–20 mnt tanpa layar (pelarian bikin makin lelah)." },
  { id: "Rebahan / sendirian", swap: "Langsung berdiri, pindah ruangan, atau taruh HP di luar jangkauan." },
  { id: "Makan", swap: "Putar audio/podcast aja, jauhkan HP dari video." }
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

export function mountDisiplin(root: HTMLElement, onDataChange: () => void): ViewHandle {
  let state: DisiplinState = loadDisiplin();
  let selAvoid = state.avoidList[0] || "Scroll";
  let selUrge: string | null = null;
  let urgeLeft = 60;
  let urgeTimer: number | null = null;

  function stopUrgeTimer(): void {
    if (urgeTimer !== null) { clearInterval(urgeTimer); urgeTimer = null; }
  }

  function updateArc(): void {
    const el = root.querySelector<SVGCircleElement>("#urgeArc");
    const tip = root.querySelector<SVGCircleElement>("#urgeTip");
    const ratio = Math.max(0, urgeLeft / 60);
    if (el) el.style.strokeDashoffset = (RING_CIRC * (1 - ratio)).toFixed(2);
    if (tip) tip.style.transform = `rotate(${(ratio * 360).toFixed(2)}deg)`;
  }

  function render(): void {
    const today = dateKey();
    const chk = todayCheck(state);
    const belajar = loadBelajar();
    const sessions = belajar.sessions;

    // 7-day checks summary
    let sC = 0, mC = 0, pC = 0, nC = 0;
    for (let i = 0; i < 7; i++) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const rec = state.checks[dateKey(d)];
      if (rec) {
        if (rec.sleep) sC++;
        if (rec.move) mC++;
        if (rec.phone) pC++;
        if (rec.night) nC++;
      }
    }

    // Sleep summary
    const lastSleep = state.sleepLogs[0];
    const wakeSpread = computeWakeSpread(state.sleepLogs.map(x => x.wake), 7);
    const sleepParts: string[] = [];
    if (lastSleep && lastSleep.durMin != null) {
      sleepParts.push(`Terakhir: ${(lastSleep.durMin / 60).toFixed(1)} jam (${lastSleep.bed ? fmtClockISO(lastSleep.bed) : "?"}→${fmtClockISO(lastSleep.wake)})`);
    }
    if (wakeSpread && wakeSpread.count >= 2) {
      sleepParts.push(`Bangun 7 hr: ${wakeSpread.minLabel}–${wakeSpread.maxLabel} (${wakeSpread.status})`);
    }

    // Schedule status pill colors fixed (Terlewat = muted/missed, Berikutnya = neutral, Sedang jalan = warn, Selesai = ok)
    const statusPillClass = (done: boolean, isNow: boolean, missed: boolean) =>
      done ? "" : isNow ? " warn" : missed ? " missed" : " neutral";
    // Bridge from Belajar (also merge legacy belajar.urges so old logs stay visible)
    const allUrges = [...state.urges, ...belajar.urges].sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());
    const uniqueStudyDays = new Set(sessions.map(s => dateKey(new Date(s.at))));
    const todaySessions = sessions.filter(s => dateKey(new Date(s.at)) === today);
    const todayMin = todaySessions.reduce((a, b) => a + (b.minutes || 0), 0);
    const studySpread = computeStartSpread(sessions, 7);
    const studyDots = Array.from({ length: 66 }, (_, idx) => `<span class="dot${idx < uniqueStudyDays.size ? " filled" : ""}"></span>`).join("");

    // 7-day study mini bars
    const last7Study = Array.from({ length: 7 }, (_, i) => {
      const d = new Date();
      d.setDate(d.getDate() - (6 - i));
      const dk = dateKey(d);
      return sessions.filter(s => dateKey(new Date(s.at)) === dk).reduce((a, b) => a + (b.minutes || 0), 0);
    });
    const maxStudyBar = Math.max(20, ...last7Study);
    const miniBarsHtml = last7Study.map(m => {
      const h = m > 0 ? Math.max(16, Math.round((m / maxStudyBar) * 100)) : 8;
      return `<div class="mini-bar-col"><div class="mini-bar-fill${m > 0 ? " active" : ""}" style="height:${h}%" title="${m} mnt"></div></div>`;
    }).join("");

    // 7-day sleep sparkline SVG
    const sleepSeries = state.sleepLogs.slice(0, 7).reverse().map(x => (x.durMin != null ? x.durMin / 60 : 0));
    let sleepSparkHtml = `<div class="muted" style="height:44px; display:flex; align-items:center; margin-top:10px; font-size:0.74rem">Catat ≥ 2 malam buat grafik</div>`;
    if (sleepSeries.length >= 2) {
      const maxS = Math.max(9, ...sleepSeries);
      const minS = Math.min(4, ...sleepSeries);
      const span = Math.max(1, maxS - minS);
      const pts = sleepSeries.map((v, i) => {
        const x = (i / (sleepSeries.length - 1)) * 180;
        const y = 38 - ((v - minS) / span) * 30;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      }).join(" ");
      sleepSparkHtml = `<svg class="spark-svg" viewBox="0 0 180 44" preserveAspectRatio="none"><polyline fill="none" stroke="var(--ok)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" points="${pts}"/></svg>`;
    }

    // Horizontal Today's Timeline (03:00 -> 21:00: exact 18h = 6 equal 3h intervals)
    const tlStart = 3 * 60;
    const tlEnd = 21 * 60;
    const tlSpan = tlEnd - tlStart;
    const toPct = (mins: number) => Math.max(0, Math.min(100, ((mins - tlStart) / tlSpan) * 100));
    const tlTicks = [3, 6, 9, 12, 15, 18, 21];
    const tlTickLines = tlTicks
      .map(h => `<span class="timeline-tick" style="left:${toPct(h * 60).toFixed(2)}%"></span>`)
      .join("");
    const tlAxisLabels = tlTicks
      .map(h => `<span style="left:${toPct(h * 60).toFixed(2)}%">${String(h).padStart(2, "0")}:00</span>`)
      .join("");
    const nowDate = new Date();
    const nowMin = nowDate.getHours() * 60 + nowDate.getMinutes() + nowDate.getSeconds() / 60;
    const nowPct = toPct(nowMin);
    const tlBlocks: string[] = [];
    const parseClockMin = (hhmm: string) => {
      const [hh, mm] = hhmm.split(":").map(Number);
      return (Number.isFinite(hh) ? hh : 0) * 60 + (Number.isFinite(mm) ? mm : 0);
    };
    const fmtEndClock = (startMin: number, dur: number) => {
      const tot = (startMin + dur) % (24 * 60);
      return `${String(Math.floor(tot / 60)).padStart(2, "0")}:${String(tot % 60).padStart(2, "0")}`;
    };

    // Planned schedule blocks (outlined until done)
    const sortedSchedule = [...state.schedule].sort((a, b) => parseClockMin(a.start) - parseClockMin(b.start));
    sortedSchedule.forEach(item => {
      const sM = parseClockMin(item.start);
      const eM = sM + (item.minutes || 15);
      const left = toPct(sM);
      const width = Math.max(1.4, toPct(eM) - left);
      tlBlocks.push(`<div class="timeline-block plan${item.done ? " done" : ""}" style="left:${left.toFixed(2)}%; width:${width.toFixed(2)}%" title="Jadwal: ${esc(item.label)} (${item.start}–${fmtEndClock(sM, item.minutes)})"></div>`);
    });

    todaySessions.forEach(s => {
      const dt = new Date(s.at);
      const endM = dt.getHours() * 60 + dt.getMinutes() + dt.getSeconds() / 60;
      const startM = endM - (s.minutes || 10);
      const rightPct = toPct(endM);
      const leftPct = Math.max(0, Math.min(rightPct - 0.35, toPct(startM)));
      const widthPct = Math.max(0.35, rightPct - leftPct);
      tlBlocks.push(`<div class="timeline-block" style="left:${leftPct.toFixed(2)}%; width:${widthPct.toFixed(2)}%" title="${esc(s.topic)} (${s.minutes} mnt · selesai ${fmtClockISO(s.at)})"></div>`);
    });
    allUrges.filter(u => dateKey(new Date(u.at)) === today).forEach(u => {
      const dt = new Date(u.at);
      const left = toPct(dt.getHours() * 60 + dt.getMinutes() + dt.getSeconds() / 60);
      tlBlocks.push(`<div class="timeline-block urge" style="left:${left.toFixed(2)}%" data-tip="Dorongan: ${esc(u.item || "Scroll")} (${fmtClockISO(u.at)})"></div>`);
    });
    const lastWakeToday = state.sleepLogs.find(x => dateKey(new Date(x.wake)) === today);
    if (lastWakeToday) {
      const wD = new Date(lastWakeToday.wake);
      const wM = wD.getHours() * 60 + wD.getMinutes() + wD.getSeconds() / 60;
      if (wM > tlStart) {
        tlBlocks.push(`<div class="timeline-block sleep" style="left:0%; width:${toPct(wM).toFixed(2)}%" title="Tidur sampai ${fmtClockISO(lastWakeToday.wake)}"></div>`);
      }
    }
    const nowLabel = `${String(nowDate.getHours()).padStart(2, "0")}:${String(nowDate.getMinutes()).padStart(2, "0")}`;

    // Anti-guilt check
    let latestDay = "";
    state.habits.forEach(h => h.days.forEach(d => { if (!latestDay || d > latestDay) latestDay = d; }));
    let antiGuilt = "";
    if (latestDay && latestDay < today) {
      const gap = Math.round((new Date(today + "T00:00:00").getTime() - new Date(latestDay + "T00:00:00").getTime()) / 86400000);
      if (gap >= 2) {
        antiGuilt = `<div class="anti-guilt enter"><strong>Kelewat ${gap} hari? Biasa.</strong> Menyalahkan diri sendiri justru memperpanjang kambuh (Sirois 2014). Progres semua habit tetap aman — tandai 1 kecil hari ini.</div>`;
      }
    }

    // Urge summary
    const weekAgo = Date.now() - 7 * 86400000;
    const recentUrges = allUrges.filter(u => new Date(u.at).getTime() >= weekAgo);
    const okUrges = recentUrges.filter(u => u.resisted).length;
    let patternText = "";
    if (recentUrges.length) {
      const tc: Record<string, number> = {};
      const ic: Record<string, number> = {};
      recentUrges.forEach(u => {
        tc[u.trigger] = (tc[u.trigger] || 0) + 1;
        const k = u.item || "Scroll";
        ic[k] = (ic[k] || 0) + 1;
      });
      const topT = Object.entries(tc).sort((a, b) => b[1] - a[1])[0];
      const topI = Object.entries(ic).sort((a, b) => b[1] - a[1])[0];
      patternText = `Pola 7 hari: tersering "${topI[0]}" (${topI[1]}×) · pemicu utama "${topT[0]}" (${topT[1]}×).`;
    }
    const trigObj = URGES.find(u => u.id === selUrge);

    root.innerHTML = `
      <div class="page-head">
        <h2>Disiplin</h2>
        <span class="sub">${new Date().toLocaleDateString("id-ID", { weekday: "short", day: "numeric", month: "short" })}</span>
      </div>
      ${antiGuilt}

      <!-- 1. BENTO RINGKASAN + TOMBOL TIDUR/BANGUN LANGSUNG -->
      <div class="bento-3 enter" style="--i:0">
        <div class="bento-card wash-sage">
          <div class="bento-label"><span>Tidur terakhir</span><span class="pill-soft${lastSleep && lastSleep.durMin != null && lastSleep.durMin >= 420 ? "" : " warn"}">${lastSleep && lastSleep.durMin != null ? (lastSleep.durMin >= 420 ? "Cukup" : "Kurang") : "—"}</span></div>
          <div class="bento-val">${lastSleep && lastSleep.durMin != null ? (lastSleep.durMin / 60).toFixed(1) : "—"}<span class="bento-unit">jam</span></div>
          ${sleepSparkHtml}
          <div style="display:flex; gap:6px; margin-top:8px">
            <button type="button" id="bedBtn" style="font-size:0.74rem; padding:4px 8px; flex:1">${state.pendingBed ? `Tidur ${fmtClockISO(state.pendingBed)}` : "Mau tidur"}</button>
            <button type="button" id="wakeBtn" style="font-size:0.74rem; padding:4px 8px; flex:1">Bangun</button>
          </div>
          <div class="bento-foot"><span>${wakeSpread && wakeSpread.count >= 2 ? `${wakeSpread.minLabel}–${wakeSpread.maxLabel}` : "target ≥ 7 jam"}</span><span>${sC}/7</span></div>
        </div>
        <div class="bento-card wash-amber">
          <div class="bento-label"><span>Belajar hari ini</span><span class="pill-soft${todayMin > 0 ? "" : " warn"}">${todaySessions.length} sesi</span></div>
          <div class="bento-val">${todayMin}<span class="bento-unit">mnt</span></div>
          <div class="mini-bars">${miniBarsHtml}</div>
          <div class="bento-foot"><span>${studySpread ? studySpread.status : "7 hari terakhir"}</span><span>${uniqueStudyDays.size}/66</span></div>
        </div>
        <div class="bento-card wash-rose">
          <div class="bento-label"><span>Dorongan 7 hr</span><span class="pill-soft${recentUrges.length && okUrges / recentUrges.length >= 0.6 ? "" : " low"}">${recentUrges.length ? `${Math.round((okUrges / recentUrges.length) * 100)}%` : "—"}</span></div>
          <div class="bento-val">${okUrges}<span class="bento-unit">/ ${recentUrges.length}</span></div>
          <div style="height:44px; display:flex; align-items:center; margin-top:10px; font-size:0.78rem; color:var(--muted)">
            ${patternText ? esc(patternText) : "Belum ada log dorongan minggu ini."}
          </div>
          <div class="bento-foot"><span>ditahan</span><span>log pemicu</span></div>
        </div>
      </div>

      ${!chk.sleep ? `<div class="sleep-note" style="margin:-6px 0 12px 2px">Tidur belum tercapai ≥ 7 jam hari ini — jaga target tetap ringan.</div>` : ""}

      <!-- 2. SATU TEMPAT JADWAL & TIMELINE -->
      <section class="bento-card wash-sky enter" style="--i:1; margin-bottom:16px">
        <div class="bento-label">
          <span>Timeline &amp; Jadwal Hari Ini</span>
          <div style="display:flex; align-items:center; gap:8px">
            <span class="mono" style="font-size:0.7rem; font-weight:400">kotak jadwal · solid selesai · putih sekarang</span>
            <button type="button" id="toggleSchedBtn" class="chip" style="padding:2px 8px; font-size:0.76rem" title="Tambah jadwal">+</button>
          </div>
        </div>
        <div class="timeline-track">
          ${tlTickLines}
          ${tlBlocks.join("")}
          ${nowMin >= tlStart && nowMin <= tlEnd ? `<div class="timeline-now" style="left:${nowPct.toFixed(2)}%"><span class="timeline-now-tag">${nowLabel}</span></div>` : ""}
        </div>
        <div class="timeline-axis">${tlAxisLabels}</div>

        <div class="sched-list">
          ${sortedSchedule.length ? sortedSchedule.map(item => {
            const sM = parseClockMin(item.start);
            const eM = sM + (item.minutes || 15);
            const isNow = !item.done && nowMin >= sM && nowMin <= eM;
            const isMissed = !item.done && nowMin > eM;
            const statusText = item.done ? "Selesai" : isNow ? "Sedang jalan" : (isMissed ? "Terlewat" : "Berikutnya");
            const pillCls = statusPillClass(item.done, isNow, isMissed);
            return `
              <div class="sched-row">
                <label class="sched-left">
                  <span class="sched-dot${item.done ? " done" : isNow ? " active" : ""}"></span>
                  <input type="checkbox" data-sched-done="${item.id}" ${item.done ? "checked" : ""} style="accent-color:var(--accent); margin:0" />
                  <span style="${item.done ? "text-decoration:line-through; color:var(--muted)" : "font-weight:600"}">${esc(item.label)}</span>
                  <span class="sched-time">${esc(item.start)}–${fmtEndClock(sM, item.minutes)}</span>
                </label>
                <div style="display:flex; align-items:center; gap:6px">
                  <span class="pill-soft${pillCls}">${statusText}</span>
                  <button type="button" class="ghost" data-sched-del="${item.id}" style="padding:2px 6px; font-size:0.74rem">×</button>
                </div>
              </div>
            `;
          }).join("") : `<div class="muted" style="font-size:0.78rem">Belum ada jadwal hari ini — klik <strong>+</strong> untuk menambah blok waktu.</div>`}
        </div>

        <div id="addSchedRow" class="row-2 hidden" style="margin-top:10px; padding-top:10px; border-top:1px solid var(--border); flex-wrap:wrap">
          <input id="schedTimeIn" type="time" value="16:30" />
          <input id="schedMinIn" type="number" min="5" max="240" value="30" style="width:76px; flex:none" title="Durasi (menit)" />
          <input id="schedLabelIn" type="text" placeholder="Nama jadwal (mis. TKA 3)" />
          <button type="button" id="saveSchedBtn" class="primary" style="font-size:0.8rem">Tambah</button>
        </div>
      </section>

      <!-- 3. SATU TEMPAT KEBIASAAN JANGKA PANJANG (66 / 78 HARI) -->
      <section class="card wash-sage enter" style="--i:2">
        <div class="tag"><span>Kebiasaan 66 / 78 Hari</span><span class="sub">tidak reset kalau bolong</span></div>
        <div class="habit-row" style="padding-top:0">
          <div style="flex:1">
            <div class="habit-title">Sesi belajar harian <span class="muted" style="font-weight:400; font-size:0.74rem">(otomatis dari Belajar)</span></div>
            <div class="habit-anchor">${todaySessions.length ? `Hari ini: ${todaySessions.length} sesi (${todayMin} mnt)` : "Belum ada sesi hari ini"}</div>
            <div class="dot-grid">${studyDots}</div>
            <div class="habit-bar-mobile"><div class="bar-fill" style="width:${Math.min(100, Math.round((uniqueStudyDays.size / 66) * 100))}%; background:var(--ok)"></div></div>
            <div class="habit-meta">${uniqueStudyDays.size} / 66 hari terkumpul${studySpread ? ` · mulai 7 hr: ${studySpread.minLabel}–${studySpread.maxLabel} (${studySpread.status})` : ""}</div>
          </div>
          <a href="#belajar" style="font-size:0.78rem; color:var(--accent); text-decoration:none; white-space:nowrap">Buka →</a>
        </div>

        ${state.habits.map(h => {
          const doneToday = h.days.includes(today);
          const count = h.days.length;
          const dots = Array.from({ length: h.target }, (_, idx) => `<span class="dot${idx < count ? " filled" : ""}"></span>`).join("");
          const anchorLine = [h.anchor, h.min ? `min: ${h.min}` : ""].filter(Boolean).join(" · ");
          return `
            <div class="habit-row">
              <div style="flex:1">
                <div class="habit-title">${esc(h.name)}</div>
                ${anchorLine ? `<div class="habit-anchor">${esc(anchorLine)}</div>` : ""}
                <div class="dot-grid${h.target === 78 ? " t78" : ""}">${dots}</div>
                <div class="habit-bar-mobile"><div class="bar-fill" style="width:${Math.min(100, Math.round((count / h.target) * 100))}%; background:var(--ok)"></div></div>
                <div class="habit-meta">${count} / ${h.target} hari terkumpul</div>
              </div>
              <div style="display:flex; gap:4px; align-items:center">
                <button type="button" class="${doneToday ? "" : "primary"}" data-mark="${h.id}" style="font-size:0.78rem; padding:5px 10px">${doneToday ? "✓ Hari ini" : "Tandai"}</button>
                <button type="button" class="ghost" data-tgt="${h.id}" style="font-size:0.74rem; padding:4px 6px">${h.target}h</button>
                <button type="button" class="ghost" data-del-h="${h.id}" style="font-size:0.74rem; padding:4px 6px">×</button>
              </div>
            </div>
          `;
        }).join("")}

        <label class="lbl">Tambah kebiasaan baru</label>
        <div class="row-2">
          <input id="newHabitName" type="text" placeholder="Nama kebiasaan..." />
          <input id="newHabitAnchor" type="text" placeholder="Kapan/di mana" />
        </div>
        <div class="row-2">
          <input id="newHabitMin" type="text" placeholder="Versi minimal (mis. 1 set / 2 mnt)" />
          <button type="button" id="addHabitBtn" class="primary">Tambah</button>
        </div>
      </section>

      <!-- 4. ATURAN & LOG PEMICU (BERSEBELAHAN RAPI) -->
      <div class="bento-2">
        <section class="card wash-amber enter" style="--i:3; margin-bottom:0">
          <div class="tag"><span>Pengunci Rutinitas</span><span class="sub">If-Then + Bundling</span></div>
          <label class="lbl" for="bundleInput">Temptation bundling:</label>
          <input id="bundleInput" type="text" value="${esc(state.bundle)}" placeholder="Kopi / playlist lo-fi / podcast..." />
          <label class="lbl">Aturan If-Then (d = 0.61–0.65):</label>
          <div class="row-2">
            <input id="ifIn" type="text" placeholder="Kalau [pemicu]..." />
            <input id="thenIn" type="text" placeholder="Maka [aksi kecil]..." />
          </div>
          <div style="margin-top:8px"><button type="button" id="addRuleBtn" style="font-size:0.82rem">Tambah Aturan</button></div>
          <div style="margin-top:10px">
            ${state.rules.map(r => `
              <div class="habit-row" style="padding:7px 0">
                <div style="font-size:0.84rem"><strong>Kalau</strong> ${esc(r.ifText)}, <strong>maka</strong> ${esc(r.thenText)}.</div>
                <button type="button" class="ghost" data-del-rule="${r.id}" style="font-size:0.74rem; padding:3px 6px">×</button>
              </div>
            `).join("")}
          </div>
        </section>

        <section class="card wash-rose enter" style="--i:4; margin-bottom:0">
          <div class="tag"><span style="color:var(--low)">Hindari (Log Pemicu)</span><span class="sub">${recentUrges.length ? `7 hari: ${okUrges}/${recentUrges.length} ditahan` : "catat pas muncul aja"}</span></div>
        <label class="lbl" style="margin-top:0">Kebiasaan yang mau dikurangi (bebas pakai inisial):</label>
        <div class="chips">
          ${state.avoidList.map(a => `<button type="button" class="chip${selAvoid === a ? " active" : ""}" data-avoid="${esc(a)}">${esc(a)}</button>`).join("")}
          <button type="button" class="chip" id="toggleAvoidBtn">+</button>
        </div>
        <div class="row-2 hidden" id="addAvoidRow">
          <input id="newAvoidIn" type="text" placeholder="Tambah (mis. Daydreaming, Rokok, atau inisial)..." />
          <button type="button" id="saveAvoidBtn">Tambah</button>
        </div>

        <label class="lbl">Pemicu barusan:</label>
        <div class="chips">
          ${URGES.map(u => `<button type="button" class="chip${selUrge === u.id ? " active" : ""}" data-urge="${esc(u.id)}">${esc(u.id)}</button>`).join("")}
        </div>

        ${trigObj ? `
          <div class="reminder" style="border-left:3px solid var(--accent)"><strong>Pengganti (${esc(selAvoid)}):</strong> ${esc(trigObj.swap)}</div>
          <div class="ring-stage">
            <div class="breath-halo low"></div>
            <svg class="ring-svg" viewBox="0 0 244 244">
              ${DIAL_TICKS}
              <circle class="ring-track" cx="122" cy="122" r="94"></circle>
              <circle id="urgeArc" class="ring-progress low" cx="122" cy="122" r="94" stroke-dasharray="${RING_CIRC.toFixed(2)}" stroke-dashoffset="0"></circle>
              <circle id="urgeTip" class="ring-tip low" cx="216" cy="122" r="4.5"></circle>
            </svg>
            <div class="ring-center">
              <div id="urgeTime" class="ring-time">${fmtTime(urgeLeft)}</div>
              <div class="ring-sub">dorongan akan lewat</div>
            </div>
          </div>
          <div class="center-btns">
            <button type="button" class="primary" id="urgeOkBtn">Berhasil tahan</button>
            <button type="button" id="urgeSlipBtn">Kejadian (catat jujur)</button>
          </div>
        ` : ""}
        ${patternText ? `<div class="habit-meta" style="margin-top:10px">${esc(patternText)}</div>` : ""}
      </section>
      </div>

      <details>
        <summary>
          <span>Log terakhir (hapus salah pencet)</span>
          <span class="mono" style="font-size:0.74rem">${state.sleepLogs.length} tidur · ${state.urges.length} dorongan</span>
        </summary>
        ${state.pendingBed ? `
          <div class="habit-row" style="padding:7px 0">
            <div style="font-size:0.84rem"><strong>Mau tidur aktif:</strong> ${fmtClockISO(state.pendingBed)}</div>
            <button type="button" class="ghost" id="cancelBedBtn" style="font-size:0.74rem; padding:3px 6px">Batal</button>
          </div>
        ` : ""}
        ${state.sleepLogs.slice(0, 10).map((s, idx) => `
          <div class="habit-row" style="padding:7px 0">
            <div style="font-size:0.83rem"><strong>Tidur</strong> · ${s.durMin != null ? `${(s.durMin / 60).toFixed(1)} jam` : "tanpa jam mulai"} <span class="habit-meta">(${s.bed ? fmtClockISO(s.bed) + "→" : ""}${fmtClockISO(s.wake)})</span></div>
            <button type="button" class="ghost" data-del-sleep="${idx}" style="font-size:0.74rem; padding:3px 6px">Hapus</button>
          </div>
        `).join("")}
        ${state.urges.slice(0, 10).map(u => `
          <div class="habit-row" style="padding:7px 0">
            <div style="font-size:0.83rem"><strong>${esc(u.item || "Scroll")}</strong> · ${esc(u.trigger)} · ${u.resisted ? "ditahan" : "kejadian"} <span class="habit-meta">(${fmtClockISO(u.at)})</span></div>
            <button type="button" class="ghost" data-del-urge="${u.id}" style="font-size:0.74rem; padding:3px 6px">Hapus</button>
          </div>
        `).join("")}
        ${(!state.pendingBed && !state.sleepLogs.length && !state.urges.length) ? `<div class="muted" style="font-size:0.8rem">Belum ada log tidur atau dorongan.</div>` : ""}
      </details>

      <div style="display:flex; gap:8px; justify-content:flex-end; flex-wrap:wrap; margin-top:12px">
        <button type="button" id="exportDispBtn" style="font-size:0.8rem">Export JSON</button>
        <button type="button" id="importDispBtn" style="font-size:0.8rem">Import JSON</button>
        <input id="importDispFile" type="file" accept=".json,application/json" class="hidden" />
      </div>
    `;

    bind();
    if (selUrge) updateArc();
  }

  function startUrgeTimer(): void {
    stopUrgeTimer();
    urgeLeft = 60;
    urgeTimer = window.setInterval(() => {
      if (urgeLeft > 0) {
        urgeLeft--;
        const t = root.querySelector("#urgeTime");
        if (t) t.textContent = fmtTime(urgeLeft);
        updateArc();
      } else {
        stopUrgeTimer();
        playChime();
      }
    }, 1000);
  }

  function bind(): void {
    root.querySelector("#toggleSchedBtn")?.addEventListener("click", () => {
      root.querySelector("#addSchedRow")?.classList.toggle("hidden");
      root.querySelector<HTMLInputElement>("#schedLabelIn")?.focus();
    });

    root.querySelector("#saveSchedBtn")?.addEventListener("click", () => {
      const start = root.querySelector<HTMLInputElement>("#schedTimeIn")?.value || "16:30";
      const minutes = Math.max(5, Math.min(240, Number(root.querySelector<HTMLInputElement>("#schedMinIn")?.value) || 30));
      const label = root.querySelector<HTMLInputElement>("#schedLabelIn")?.value.trim();
      if (!label) return;
      state.schedule.push({ id: Date.now(), label, start, minutes, done: false });
      saveDisiplin(state);
      showToast("Jadwal ditambah");
      render();
    });

    root.querySelectorAll<HTMLInputElement>("[data-sched-done]").forEach(inp => {
      inp.addEventListener("change", () => {
        const item = state.schedule.find(x => x.id === Number(inp.dataset.schedDone));
        if (!item) return;
        item.done = inp.checked;
        if (item.done) burstComplete(inp, "#2f6b47");
        saveDisiplin(state);
        showToast(item.done ? "Jadwal selesai ✓" : "Dibuka ulang");
        render();
      });
    });

    root.querySelectorAll<HTMLButtonElement>("[data-sched-del]").forEach(b => {
      b.addEventListener("click", () => {
        state.schedule = state.schedule.filter(x => x.id !== Number(b.dataset.schedDel));
        saveDisiplin(state);
        render();
      });
    });

    root.querySelectorAll<HTMLInputElement>("[data-chk]").forEach(inp => {
      inp.addEventListener("change", () => {
        const key = inp.dataset.chk as "sleep" | "move" | "phone" | "night";
        todayCheck(state)[key] = inp.checked;
        saveDisiplin(state);
        showToast(inp.checked ? "Dicentang ✓" : "Dibatalkan");
        onDataChange();
        render();
      });
    });

    root.querySelector("#bedBtn")?.addEventListener("click", () => {
      state.pendingBed = new Date().toISOString();
      saveDisiplin(state);
      showToast("Jam tidur dicatat");
      render();
    });

    root.querySelector("#wakeBtn")?.addEventListener("click", () => {
      const wake = new Date();
      let durMin: number | null = null;
      let bed = state.pendingBed;
      if (bed) {
        const diff = Math.round((wake.getTime() - new Date(bed).getTime()) / 60000);
        if (diff > 0 && diff <= 18 * 60) durMin = diff;
        else bed = null;
      }
      state.sleepLogs.unshift({ bed, wake: wake.toISOString(), durMin });
      state.pendingBed = null;
      if (durMin !== null && durMin >= 420) todayCheck(state).sleep = true;
      saveDisiplin(state);
      showToast(durMin !== null ? `Bangun (${(durMin / 60).toFixed(1)} jam)` : "Jam bangun dicatat");
      onDataChange();
      render();
    });

    root.querySelectorAll<HTMLButtonElement>("[data-mark]").forEach(b => {
      b.addEventListener("click", () => {
        const id = Number(b.dataset.mark);
        const h = state.habits.find(x => x.id === id);
        if (!h) return;
        const today = dateKey();
        const adding = !h.days.includes(today);
        if (!adding) h.days = h.days.filter(d => d !== today);
        else {
          h.days.push(today);
          burstComplete(b, "#2f6b47");
        }
        saveDisiplin(state);
        showToast(adding ? "+1 hari terkumpul" : "Dibatalkan");
        render();
      });
    });

    root.querySelectorAll<HTMLButtonElement>("[data-tgt]").forEach(b => {
      b.addEventListener("click", () => {
        const h = state.habits.find(x => x.id === Number(b.dataset.tgt));
        if (!h) return;
        h.target = h.target === 66 ? 78 : 66;
        saveDisiplin(state);
        render();
      });
    });

    root.querySelectorAll<HTMLButtonElement>("[data-del-h]").forEach(b => {
      b.addEventListener("click", () => {
        state.habits = state.habits.filter(x => x.id !== Number(b.dataset.delH));
        saveDisiplin(state);
        render();
      });
    });

    root.querySelector("#addHabitBtn")?.addEventListener("click", () => {
      const name = root.querySelector<HTMLInputElement>("#newHabitName")?.value.trim();
      if (!name) return;
      const anchor = root.querySelector<HTMLInputElement>("#newHabitAnchor")?.value.trim() || "";
      const min = root.querySelector<HTMLInputElement>("#newHabitMin")?.value.trim() || "";
      state.habits.push({ id: Date.now(), name, anchor, min, target: 66, days: [] });
      saveDisiplin(state);
      render();
    });

    root.querySelector<HTMLInputElement>("#bundleInput")?.addEventListener("input", e => {
      state.bundle = (e.target as HTMLInputElement).value;
      saveDisiplin(state);
    });

    root.querySelector("#addRuleBtn")?.addEventListener("click", () => {
      const ifText = root.querySelector<HTMLInputElement>("#ifIn")?.value.trim();
      const thenText = root.querySelector<HTMLInputElement>("#thenIn")?.value.trim();
      if (!ifText || !thenText) return;
      state.rules.unshift({ id: Date.now(), ifText, thenText });
      saveDisiplin(state);
      render();
    });

    root.querySelectorAll<HTMLButtonElement>("[data-del-rule]").forEach(b => {
      b.addEventListener("click", () => {
        state.rules = state.rules.filter(r => r.id !== Number(b.dataset.delRule));
        saveDisiplin(state);
        render();
      });
    });

    root.querySelectorAll<HTMLButtonElement>("[data-avoid]").forEach(b => {
      b.addEventListener("click", () => { selAvoid = b.dataset.avoid!; render(); });
    });

    root.querySelector("#toggleAvoidBtn")?.addEventListener("click", () => {
      root.querySelector("#addAvoidRow")?.classList.toggle("hidden");
      root.querySelector<HTMLInputElement>("#newAvoidIn")?.focus();
    });

    root.querySelector("#saveAvoidBtn")?.addEventListener("click", () => {
      const val = root.querySelector<HTMLInputElement>("#newAvoidIn")?.value.trim();
      if (!val) return;
      if (!state.avoidList.includes(val)) state.avoidList.push(val);
      selAvoid = val;
      saveDisiplin(state);
      render();
    });

    root.querySelectorAll<HTMLButtonElement>("[data-urge]").forEach(b => {
      b.addEventListener("click", () => {
        selUrge = b.dataset.urge!;
        render();
        startUrgeTimer();
      });
    });

    const recordUrge = (resisted: boolean) => {
      stopUrgeTimer();
      if (selUrge) {
        state.urges.unshift({ id: Date.now(), at: new Date().toISOString(), item: selAvoid, trigger: selUrge, resisted });
        saveDisiplin(state);
        if (resisted) burstComplete(root.querySelector("#urgeOkBtn"), "#2f6b47");
        showToast(resisted ? "Berhasil ditahan ✓" : "Dicatat jujur");
      }
      selUrge = null;
      render();
    };

    root.querySelector("#urgeOkBtn")?.addEventListener("click", () => recordUrge(true));
    root.querySelector("#urgeSlipBtn")?.addEventListener("click", () => recordUrge(false));

    root.querySelector("#cancelBedBtn")?.addEventListener("click", () => {
      state.pendingBed = null;
      saveDisiplin(state);
      showToast("Log mau tidur dibatalkan");
      render();
    });

    root.querySelectorAll<HTMLButtonElement>("[data-del-sleep]").forEach(b => {
      b.addEventListener("click", () => {
        const idx = Number(b.dataset.delSleep);
        state.sleepLogs.splice(idx, 1);
        saveDisiplin(state);
        showToast("Log tidur dihapus");
        onDataChange();
        render();
      });
    });

    root.querySelectorAll<HTMLButtonElement>("[data-del-urge]").forEach(b => {
      b.addEventListener("click", () => {
        const id = Number(b.dataset.delUrge);
        state.urges = state.urges.filter(u => u.id !== id);
        saveDisiplin(state);
        showToast("Log dorongan dihapus");
        onDataChange();
        render();
      });
    });

    root.querySelector("#exportDispBtn")?.addEventListener("click", () => {
      const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "disiplin-backup.json";
      a.click();
      URL.revokeObjectURL(url);
    });

    root.querySelector("#importDispBtn")?.addEventListener("click", () => {
      root.querySelector<HTMLInputElement>("#importDispFile")?.click();
    });

    root.querySelector<HTMLInputElement>("#importDispFile")?.addEventListener("change", e => {
      const file = (e.target as HTMLInputElement).files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = JSON.parse(String(reader.result));
          if (!parsed || typeof parsed !== "object") throw new Error("bad");
          localStorage.setItem(DISIPLIN_KEY, JSON.stringify(parsed));
          state = loadDisiplin();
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
    destroy: stopUrgeTimer,
    onKeyDown: (e: KeyboardEvent) => {
      if (e.key === "Escape" && selUrge) {
        stopUrgeTimer();
        selUrge = null;
        render();
      }
    }
  };
}
