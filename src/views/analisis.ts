import { computeWakeSpread, median, wilsonCI } from "../lib/stats";
import { dateKey, esc, fmtClockISO, loadBelajar, loadDisiplin } from "../lib/store";
import type { ViewHandle } from "./belajar";

export function mountAnalisis(root: HTMLElement): ViewHandle {
  const b = loadBelajar();
  const d = loadDisiplin();
  const sessions = b.sessions;
  const checks = d.checks;
  const sleepLogs = d.sleepLogs;
  const urges = [...b.urges, ...d.urges];

  const minByDay: Record<string, number> = {};
  sessions.forEach(s => {
    const dk = dateKey(new Date(s.at));
    minByDay[dk] = (minByDay[dk] || 0) + (s.minutes || 0);
  });
  const studyDays = Object.keys(minByDay);
  const checkDays = Object.keys(checks);

  // 1. Base rate + Wilson 95% CI
  const todayK = dateKey();
  const todayChk = checks[todayK];
  const pastCheckDays = checkDays.filter(dk => dk !== todayK);
  let predHtml = "";
  if (pastCheckDays.length < 5) {
    predHtml = `<div class="gate-msg">Belum bisa prediksi. Baru ada <strong>${pastCheckDays.length}</strong> hari cek kondisi lampau (butuh minimal <strong>5</strong> hari biar rentang 95% nggak bohong).</div>`;
  } else {
    const okAll = pastCheckDays.filter(dk => (minByDay[dk] || 0) > 0).length;
    const ciAll = wilsonCI(okAll, pastCheckDays.length);
    predHtml = `
      <div><strong>Base rate belajar jalan:</strong> <span class="mono">${okAll}/${pastCheckDays.length} (${ciAll.p}%)</span></div>
      <div class="ci-wrap">
        <div class="ci-band" style="left:${ciAll.lo}%; width:${Math.max(1, ciAll.hi - ciAll.lo)}%"></div>
        <div class="ci-point" style="left:${ciAll.p}%"></div>
      </div>
      <div class="comp-meta">Rentang keyakinan 95%: ${ciAll.lo}% – ${ciAll.hi}% (makin lebar = makin sedikit data).</div>
    `;
    if (todayChk) {
      const same = pastCheckDays.filter(dk => !!checks[dk]?.sleep === !!todayChk.sleep);
      if (same.length >= 5) {
        const okS = same.filter(dk => (minByDay[dk] || 0) > 0).length;
        const ciS = wilsonCI(okS, same.length);
        predHtml += `
          <div style="margin-top:12px; padding-top:10px; border-top:1px solid var(--border)">
            <div><strong>Hari serupa (${todayChk.sleep ? "tidur cukup" : "kurang tidur"}):</strong> <span class="mono">${okS}/${same.length} (${ciS.p}%)</span></div>
            <div class="ci-wrap">
              <div class="ci-band" style="left:${ciS.lo}%; width:${Math.max(1, ciS.hi - ciS.lo)}%"></div>
              <div class="ci-point" style="left:${ciS.p}%"></div>
            </div>
            <div class="comp-meta">Rentang keyakinan 95%: ${ciS.lo}% – ${ciS.hi}%</div>
          </div>
        `;
      }
    }
  }

  // 2. Conditions comparison
  const factors: Array<{ key: "sleep" | "move" | "phone"; label: string }> = [
    { key: "sleep", label: "Tidur cukup" },
    { key: "move", label: "Sudah gerak / olahraga" },
    { key: "phone", label: "HP jauh saat fokus" }
  ];
  const condHtml = factors.map(f => {
    const yes = checkDays.filter(dk => !!checks[dk]?.[f.key]);
    const no = checkDays.filter(dk => !checks[dk]?.[f.key]);
    if (yes.length < 5 || no.length < 5) {
      return `<div class="comp-row"><strong>${f.label}:</strong> <span class="muted">butuh minimal 5 hari per sisi (sekarang Ya: ${yes.length}, Tidak: ${no.length}).</span></div>`;
    }
    const medYes = Math.round(median(yes.map(dk => minByDay[dk] || 0)));
    const medNo = Math.round(median(no.map(dk => minByDay[dk] || 0)));
    const hitYes = Math.round((yes.filter(dk => (minByDay[dk] || 0) > 0).length / yes.length) * 100);
    const hitNo = Math.round((no.filter(dk => (minByDay[dk] || 0) > 0).length / no.length) * 100);
    return `
      <div class="comp-row">
        <div><strong>${f.label}</strong></div>
        <div class="comp-meta">Ya (n=${yes.length}): median <strong>${medYes} mnt</strong> · jalan ${hitYes}%</div>
        <div class="comp-meta">Tidak (n=${no.length}): median <strong>${medNo} mnt</strong> · jalan ${hitNo}%</div>
      </div>
    `;
  }).join("");

  // 3. 14-day daily chart modeled after pa_wallpaper.py (EWMA + gradient fill + OLS trend + daily dots)
  const days14 = Array.from({ length: 14 }, (_, i) => {
    const dt = new Date();
    dt.setDate(dt.getDate() - (13 - i));
    const dk = dateKey(dt);
    const label = dt.toLocaleDateString("id-ID", { day: "numeric", month: "short" });
    return { dk, label, min: minByDay[dk] || 0 };
  });
  const active14 = days14.filter(x => x.min > 0).length;
  const maxRaw = Math.max(30, ...days14.map(x => x.min));
  const maxMin14 = Math.ceil(maxRaw / 10) * 10;

  // Causal EWMA (alpha = 0.32)
  const alpha = 0.32;
  const ewma: number[] = [];
  days14.forEach((d, i) => {
    ewma.push(i === 0 ? d.min : alpha * d.min + (1 - alpha) * ewma[i - 1]);
  });

  // Simple OLS linear trend (drawn only when >= 5 active days)
  let olsHtml = "";
  if (active14 >= 5) {
    const n = days14.length;
    const meanX = (n - 1) / 2;
    const meanY = days14.reduce((a, x) => a + x.min, 0) / n;
    let num = 0, den = 0;
    days14.forEach((x, i) => {
      num += (i - meanX) * (x.min - meanY);
      den += (i - meanX) * (i - meanX);
    });
    const slope = den > 0 ? num / den : 0;
    const y0 = Math.max(0, Math.min(maxMin14, meanY + slope * (0 - meanX)));
    const y1 = Math.max(0, Math.min(maxMin14, meanY + slope * (n - 1 - meanX)));
    olsHtml = `<line class="trend-ols" x1="${padXVal(0)}" y1="${padYVal(y0)}" x2="${padXVal(n - 1)}" y2="${padYVal(y1)}"/>`;
  }

  const svgW = 580;
  const svgH = 136;
  const padL = 34;
  const padR = 14;
  const padTop = 12;
  const padBot = 24;
  const plotW = svgW - padL - padR;
  const plotH = svgH - padTop - padBot;
  function padXVal(i: number): number { return padL + (i / 13) * plotW; }
  function padYVal(v: number): number { return padTop + plotH - (v / maxMin14) * plotH; }

  const ewmaPts = ewma.map((v, i) => `${padXVal(i).toFixed(1)},${padYVal(v).toFixed(1)}`).join(" ");
  const baseLineY = (padTop + plotH).toFixed(1);
  const areaPoly = `${padXVal(0).toFixed(1)},${baseLineY} ${ewmaPts} ${padXVal(13).toFixed(1)},${baseLineY}`;
  const midVal = Math.round(maxMin14 / 2);

  const gridLines = [0, midVal, maxMin14].map(v => `
    <line x1="${padL}" y1="${padYVal(v).toFixed(1)}" x2="${svgW - padR}" y2="${padYVal(v).toFixed(1)}" stroke="var(--border)" stroke-width="1"/>
    <text x="${padL - 7}" y="${(padYVal(v) + 3.5).toFixed(1)}" text-anchor="end" font-family="var(--font-mono)" font-size="9.5" fill="var(--muted)">${v}</text>
  `).join("");

  const trendChartHtml = `
    <svg class="trend-svg" viewBox="0 0 ${svgW} ${svgH}" preserveAspectRatio="xMidYMid meet">
      <defs>
        <linearGradient id="ewmaAreaGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="var(--accent)" stop-opacity="0.22"/>
          <stop offset="100%" stop-color="var(--accent)" stop-opacity="0.01"/>
        </linearGradient>
      </defs>
      ${gridLines}
      ${active14 >= 1 ? `<polygon class="trend-area" points="${areaPoly}" fill="url(#ewmaAreaGrad)"/>` : ""}
      ${olsHtml}
      ${active14 >= 2 ? `<polyline class="trend-line" points="${ewmaPts}"/>` : ""}
      ${days14.map((x, i) => `<circle class="trend-dot${x.min === 0 ? " zero" : ""}" style="--d:${i}" cx="${padXVal(i).toFixed(1)}" cy="${padYVal(x.min).toFixed(1)}" r="${x.min > 0 ? 3.6 : 2.6}" data-tip="${x.label}: ${x.min} mnt (EWMA ${Math.round(ewma[i])} mnt)"></circle>`).join("")}
      <text x="${padL}" y="${svgH - 5}" text-anchor="start" font-family="var(--font-mono)" font-size="9.5" fill="var(--muted)">${days14[0].label}</text>
      <text x="${padXVal(7).toFixed(1)}" y="${svgH - 5}" text-anchor="middle" font-family="var(--font-mono)" font-size="9.5" fill="var(--muted)">${days14[7].label}</text>
      <text x="${svgW - padR}" y="${svgH - 5}" text-anchor="end" font-family="var(--font-mono)" font-size="9.5" fill="var(--muted)">${days14[13].label}</text>
    </svg>
    <div class="trend-legend">
      <span><i style="width:7px;height:7px;border-radius:50%;background:var(--accent)"></i>titik harian</span>
      <span><i style="width:14px;height:2px;background:var(--accent)"></i>EWMA (halus)</span>
      <span><i style="width:14px;height:0;border-top:1.8px dashed var(--warn)"></i>tren linear ${active14 >= 5 ? "(aktif)" : "(butuh ≥5 hr aktif)"}</span>
    </div>
  `;

  // 3b. Kurva Konsistensi & Prakiraan 7 hari ke depan (pa_wallpaper style, strictly gated)
  const habits = d.habits;
  const totalHabitSlots = 1 + habits.length; // 1 for study session + custom habits
  const consDays = Array.from({ length: 14 }, (_, i) => {
    const dt = new Date();
    dt.setDate(dt.getDate() - (13 - i));
    const dk = dateKey(dt);
    const studyDone = (minByDay[dk] || 0) > 0 ? 1 : 0;
    const habitDone = habits.filter(h => h.days.includes(dk)).length;
    const ratio = totalHabitSlots > 0 ? (studyDone + habitDone) / totalHabitSlots : 0;
    return { dk, label: dt.toLocaleDateString("id-ID", { day: "numeric", month: "short" }), ratio };
  });
  const consActive = consDays.filter(x => x.ratio > 0).length;
  const cAlpha = 0.30;
  const cEwma: number[] = [];
  consDays.forEach((x, i) => cEwma.push(i === 0 ? x.ratio : cAlpha * x.ratio + (1 - cAlpha) * cEwma[i - 1]));

  const cW = 580, cH = 140, cL = 38, cR = 14, cT = 14, cB = 24;
  const cPW = cW - cL - cR, cPH = cH - cT - cB;
  const totalPts = 14 + (consActive >= 5 ? 7 : 0);
  const cX = (i: number) => cL + (i / Math.max(1, totalPts - 1)) * cPW;
  const cY = (r: number) => cT + cPH - Math.max(0, Math.min(1, r)) * cPH;

  const cEwPts = cEwma.map((v, i) => `${cX(i).toFixed(1)},${cY(v).toFixed(1)}`).join(" ");
  const cBaseY = (cT + cPH).toFixed(1);
  const cArea = `${cX(0).toFixed(1)},${cBaseY} ${cEwPts} ${cX(13).toFixed(1)},${cBaseY}`;

  let forecastHtml = "";
  if (consActive >= 5) {
    const recentVals = consDays.slice(-7).map(x => x.ratio);
    const mu = cEwma[cEwma.length - 1];
    const mean = recentVals.reduce((a, b) => a + b, 0) / recentVals.length;
    const variance = recentVals.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, recentVals.length - 1);
    const sd = Math.sqrt(variance);
    const hiPts: string[] = [];
    const loPts: string[] = [];
    const midPts: string[] = [`${cX(13).toFixed(1)},${cY(mu).toFixed(1)}`];
    for (let k = 1; k <= 7; k++) {
      const spread = Math.min(0.45, sd * (0.55 + k * 0.08));
      const idx = 13 + k;
      hiPts.push(`${cX(idx).toFixed(1)},${cY(Math.min(1, mu + spread)).toFixed(1)}`);
      loPts.unshift(`${cX(idx).toFixed(1)},${cY(Math.max(0, mu - spread)).toFixed(1)}`);
      midPts.push(`${cX(idx).toFixed(1)},${cY(mu).toFixed(1)}`);
    }
    const bandPoly = [...hiPts, ...loPts].join(" ");
    const tx = cX(13.5);
    forecastHtml = `
      <polygon class="trend-area" points="${bandPoly}" fill="var(--accent)" opacity="0.14"/>
      <polyline class="trend-line" style="stroke-dasharray:5 4; stroke-width:1.7" points="${midPts.join(" ")}"/>
      <line x1="${tx.toFixed(1)}" y1="${cT}" x2="${tx.toFixed(1)}" y2="${cT + cPH}" stroke="var(--border-strong)" stroke-dasharray="2 3"/>
      <text x="${(tx + 5).toFixed(1)}" y="${cT + 10}" font-family="var(--font-mono)" font-size="9" fill="var(--muted)">prakiraan</text>
    `;
  }

  const consGrid = [0, 0.5, 1].map(v => `
    <line x1="${cL}" y1="${cY(v).toFixed(1)}" x2="${cW - cR}" y2="${cY(v).toFixed(1)}" stroke="var(--border)" stroke-width="1"/>
    <text x="${cL - 7}" y="${(cY(v) + 3.5).toFixed(1)}" text-anchor="end" font-family="var(--font-mono)" font-size="9.5" fill="var(--muted)">${Math.round(v * 100)}%</text>
  `).join("");

  const konsistensiHtml = `
    <svg class="trend-svg" viewBox="0 0 ${cW} ${cH}" preserveAspectRatio="xMidYMid meet">
      <defs>
        <linearGradient id="consFill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="var(--ok)" stop-opacity="0.22"/>
          <stop offset="100%" stop-color="var(--ok)" stop-opacity="0.01"/>
        </linearGradient>
      </defs>
      ${consGrid}
      ${consActive >= 1 ? `<polygon class="trend-area" points="${cArea}" fill="url(#consFill)"/>` : ""}
      ${forecastHtml}
      ${consActive >= 2 ? `<polyline class="trend-line" style="stroke:var(--ok)" points="${cEwPts}"/>` : ""}
      ${consDays.map((x, i) => `<circle class="trend-dot${x.ratio === 0 ? " zero" : ""}" style="--d:${i}; fill:${x.ratio >= 0.5 ? "var(--ok)" : x.ratio > 0 ? "var(--warn)" : "var(--muted)"}" cx="${cX(i).toFixed(1)}" cy="${cY(x.ratio).toFixed(1)}" r="${x.ratio > 0 ? 3.5 : 2.5}" data-tip="${x.label}: ${Math.round(x.ratio * 100)}%"></circle>`).join("")}
      <text x="${cL}" y="${cH - 5}" text-anchor="start" font-family="var(--font-mono)" font-size="9.5" fill="var(--muted)">${consDays[0].label}</text>
      <text x="${cX(13).toFixed(1)}" y="${cH - 5}" text-anchor="${consActive >= 5 ? "middle" : "end"}" font-family="var(--font-mono)" font-size="9.5" fill="var(--muted)">hari ini</text>
      ${consActive >= 5 ? `<text x="${cW - cR}" y="${cH - 5}" text-anchor="end" font-family="var(--font-mono)" font-size="9.5" fill="var(--muted)">+7 hr</text>` : ""}
    </svg>
    <div class="trend-legend">
      <span><i style="width:7px;height:7px;border-radius:50%;background:var(--ok)"></i>≥50% harian</span>
      <span><i style="width:14px;height:2px;background:var(--ok)"></i>kurva EWMA</span>
      <span><i style="width:14px;height:0;border-top:1.8px dashed var(--accent)"></i>prakiraan ±SE ${consActive >= 5 ? "(aktif)" : `(butuh ≥5 hr aktif, sekarang ${consActive})`}</span>
    </div>
  `;

  // 3c. Peta Habit × Hari (14 hari terakhir)
  const matrixRows = [
    { name: "Sesi belajar", check: (dk: string) => (minByDay[dk] || 0) > 0 },
    ...habits.map(h => ({ name: h.name, check: (dk: string) => h.days.includes(dk) }))
  ];
  const matrixCols = `128px repeat(14, minmax(16px, 1fr))`;
  const matrixHtml = `
    <div class="matrix-wrap">
      <div class="matrix-grid" style="grid-template-columns:${matrixCols}">
        <div></div>
        ${consDays.map((x, ci) => `<div class="matrix-day-lbl${ci < 7 ? " m-hide" : ""}">${new Date(x.dk + "T00:00:00").getDate()}</div>`).join("")}
        ${matrixRows.map((row, ri) => `
          <div class="matrix-row-lbl" title="${esc(row.name)}">${esc(row.name)}</div>
          ${consDays.map((x, ci) => `<div class="matrix-cell${row.check(x.dk) ? " done" : ""}${ci < 7 ? " m-hide" : ""}" style="--d:${ri * 2 + ci}" data-tip="${esc(row.name)} · ${x.label}: ${row.check(x.dk) ? "✓" : "belum"}"></div>`).join("")}
        `).join("")}
      </div>
    </div>
  `;

  // 3d. Analisis Jam Tidur (14 malam terakhir)
  const sleepRecent = sleepLogs.filter(x => x.durMin !== null).slice(0, 14).reverse();
  const wakeSpread = computeWakeSpread(sleepLogs.map(x => x.wake), 7);
  let sleepChartHtml = "";
  if (sleepRecent.length === 0) {
    sleepChartHtml = `<div class="gate-msg">Belum ada log tidur lengkap (klik <strong>Mau tidur</strong> &amp; <strong>Bangun</strong> di halaman Disiplin).</div>`;
  } else {
    const avgDur = sleepRecent.reduce((a, x) => a + (x.durMin as number), 0) / sleepRecent.length / 60;
    const sW = 580, sH = 122, sL = 32, sR = 12, sT = 12, sB = 22;
    const sPW = sW - sL - sR, sPH = sH - sT - sB;
    const sMax = Math.max(9, ...sleepRecent.map(x => Math.ceil((x.durMin as number) / 60)));
    const sY = (h: number) => sT + sPH - (h / sMax) * sPH;
    const slotW = sPW / Math.max(sleepRecent.length, 7);
    const barW = Math.min(28, slotW * 0.62);
    const bars = sleepRecent.map((x, i) => {
      const hrs = (x.durMin as number) / 60;
      const bx = sL + i * slotW + (slotW - barW) / 2;
      const by = sY(hrs);
      const bh = Math.max(3, sT + sPH - by);
      const col = hrs >= 7 ? "var(--ok)" : hrs >= 6 ? "var(--warn)" : "var(--low)";
      const lbl = `${fmtClockISO(x.wake)} (${hrs.toFixed(1)} jam)`;
      return `<rect class="sleep-bar-rect" style="--d:${i}" x="${bx.toFixed(1)}" y="${by.toFixed(1)}" width="${barW.toFixed(1)}" height="${bh.toFixed(1)}" rx="3" fill="${col}" opacity="0.88"><title>${lbl}</title></rect>`;
    }).join("");
    const y7 = sY(7);
    sleepChartHtml = `
      <svg class="sleep-bar-svg" viewBox="0 0 ${sW} ${sH}" preserveAspectRatio="xMidYMid meet">
        <line x1="${sL}" y1="${(sT + sPH).toFixed(1)}" x2="${sW - sR}" y2="${(sT + sPH).toFixed(1)}" stroke="var(--border)" stroke-width="1"/>
        <line x1="${sL}" y1="${y7.toFixed(1)}" x2="${sW - sR}" y2="${y7.toFixed(1)}" stroke="var(--warn)" stroke-width="1.2" stroke-dasharray="4 4"/>
        <text x="${sL - 6}" y="${(y7 + 3.5).toFixed(1)}" text-anchor="end" font-family="var(--font-mono)" font-size="9.5" fill="var(--warn)">7j</text>
        <text x="${sL - 6}" y="${(sT + sPH + 3).toFixed(1)}" text-anchor="end" font-family="var(--font-mono)" font-size="9.5" fill="var(--muted)">0</text>
        <text x="${sL - 6}" y="${(sT + 4).toFixed(1)}" text-anchor="end" font-family="var(--font-mono)" font-size="9.5" fill="var(--muted)">${sMax}j</text>
        ${bars}
      </svg>
      <div class="comp-meta">Rata-rata <strong>${avgDur.toFixed(1)} jam</strong> dari ${sleepRecent.length} malam${wakeSpread && wakeSpread.count >= 2 ? ` · bangun 7 hr: <strong>${wakeSpread.minLabel}–${wakeSpread.maxLabel}</strong> (${wakeSpread.status})` : ""}.</div>
    `;
  }

  // 3f. Kurva Bunga Majemuk (30 hari terakhir — ilustrasi 1.01x/hari aktif vs garis datar 1.00x)
  const days30 = Array.from({ length: 30 }, (_, i) => {
    const dt = new Date();
    dt.setDate(dt.getDate() - (29 - i));
    const dk = dateKey(dt);
    const studyDone = (minByDay[dk] || 0) > 0;
    const habitDone = habits.some(h => h.days.includes(dk));
    return { dk, label: dt.toLocaleDateString("id-ID", { day: "numeric", month: "short" }), active: studyDone || habitDone };
  });
  const realCompound: number[] = [];
  const idealCompound: number[] = [];
  days30.forEach((x, i) => {
    const prevR = i === 0 ? 1 : realCompound[i - 1];
    realCompound.push(x.active ? prevR * 1.01 : prevR * 0.998);
    idealCompound.push(Math.pow(1.01, i + 1));
  });
  const maxC = Math.max(1.36, ...realCompound, ...idealCompound);
  const minC = Math.min(0.92, ...realCompound);
  const mW = 580, mH = 132, mL = 40, mR = 14, mT = 12, mB = 22;
  const mPW = mW - mL - mR, mPH = mH - mT - mB;
  const mX = (i: number) => mL + (i / 29) * mPW;
  const mY = (v: number) => mT + mPH - ((v - minC) / Math.max(0.01, maxC - minC)) * mPH;
  const realPts = realCompound.map((v, i) => `${mX(i).toFixed(1)},${mY(v).toFixed(1)}`).join(" ");
  const idealPts = idealCompound.map((v, i) => `${mX(i).toFixed(1)},${mY(v).toFixed(1)}`).join(" ");
  const curIdx = realCompound[realCompound.length - 1];
  const pctDelta = ((curIdx - 1) * 100);
  const active30 = days30.filter(x => x.active).length;
  const mArea = `${mX(0).toFixed(1)},${mY(minC).toFixed(1)} ${realPts} ${mX(29).toFixed(1)},${mY(minC).toFixed(1)}`;
  const majemukHtml = `
    <svg class="trend-svg" viewBox="0 0 ${mW} ${mH}" preserveAspectRatio="xMidYMid meet">
      <defs>
        <linearGradient id="compFill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="var(--accent)" stop-opacity="0.20"/>
          <stop offset="100%" stop-color="var(--accent)" stop-opacity="0.01"/>
        </linearGradient>
      </defs>
      <line x1="${mL}" y1="${mY(1).toFixed(1)}" x2="${mW - mR}" y2="${mY(1).toFixed(1)}" stroke="var(--border-strong)" stroke-width="1" stroke-dasharray="3 3"/>
      <text x="${mL - 6}" y="${(mY(1) + 3.5).toFixed(1)}" text-anchor="end" font-family="var(--font-mono)" font-size="9.5" fill="var(--muted)">1.00</text>
      <text x="${mL - 6}" y="${(mY(maxC) + 4).toFixed(1)}" text-anchor="end" font-family="var(--font-mono)" font-size="9.5" fill="var(--muted)">${maxC.toFixed(2)}</text>
      <polygon class="trend-area" points="${mArea}" fill="url(#compFill)"/>
      <polyline class="trend-line" style="stroke:var(--warn); stroke-dasharray:5 4; stroke-width:1.4; opacity:0.75" points="${idealPts}"/>
      <polyline class="trend-line" points="${realPts}"/>
      <circle class="trend-dot" style="--d:6" cx="${mX(29).toFixed(1)}" cy="${mY(curIdx).toFixed(1)}" r="4" data-tip="Hari ini: ${curIdx.toFixed(3)}× (${pctDelta >= 0 ? "+" : ""}${pctDelta.toFixed(1)}%)"></circle>
      <text x="${mL}" y="${mH - 4}" text-anchor="start" font-family="var(--font-mono)" font-size="9.5" fill="var(--muted)">${days30[0].label}</text>
      <text x="${mW - mR}" y="${mH - 4}" text-anchor="end" font-family="var(--font-mono)" font-size="9.5" fill="var(--muted)">${days30[29].label}</text>
    </svg>
    <div class="trend-legend">
      <span><i style="width:14px;height:2px;background:var(--accent)"></i>nyata: <strong>${curIdx.toFixed(3)}×</strong> (${pctDelta >= 0 ? "+" : ""}${pctDelta.toFixed(1)}% · ${active30}/30 hr aktif)</span>
      <span><i style="width:14px;height:0;border-top:1.8px dashed var(--warn)"></i>ideal 1.01³⁰ (1.35×)</span>
      <span>model ilustrasi, bukan prediksi skor ujian</span>
    </div>
  `;

  // 3e. Trend 7d vs prev 7d
  const now = Date.now();
  const msDay = 86400000;
  const cur = sessions.filter(s => (now - new Date(s.at).getTime()) <= 7 * msDay);
  const prev = sessions.filter(s => {
    const diff = now - new Date(s.at).getTime();
    return diff > 7 * msDay && diff <= 14 * msDay;
  });
  const curDays = new Set(cur.map(s => dateKey(new Date(s.at)))).size;
  const prevDays = new Set(prev.map(s => dateKey(new Date(s.at)))).size;
  let trendHtml = "";
  if (curDays < 3 || prevDays < 3) {
    trendHtml = `<div class="gate-msg">Data belum cukup buat tren (hari aktif minggu ini: <strong>${curDays}</strong>, lalu: <strong>${prevDays}</strong>; minimal 3 hari per rentang).</div>`;
  } else {
    const curMin = cur.reduce((a, x) => a + (x.minutes || 0), 0);
    const prevMin = prev.reduce((a, x) => a + (x.minutes || 0), 0);
    const avg = (arr: number[]) => arr.length ? `${Math.round(arr.reduce((a, b) => a + b, 0) / arr.length)}%` : "—";
    const curAcc = cur.filter(x => x.isQuiz && x.accuracy !== null).map(x => x.accuracy as number);
    const prevAcc = prev.filter(x => x.isQuiz && x.accuracy !== null).map(x => x.accuracy as number);
    trendHtml = `
      <div class="comp-row">
        <strong>Menit belajar:</strong> <span class="mono">${curMin} mnt</span> vs minggu lalu <span class="mono">${prevMin} mnt</span>
        <div class="comp-meta">Hari aktif: ${curDays} vs ${prevDays} · akurasi soal: ${avg(curAcc)} vs ${avg(prevAcc)}</div>
      </div>
    `;
  }

  // 4. Urge buckets
  let urgeHtml = "";
  if (urges.length < 10) {
    urgeHtml = `<div class="gate-msg">Baru ada <strong>${urges.length}</strong> log dorongan (butuh minimal <strong>10</strong> log biar pola jam rawan kelihatan jujur).</div>`;
  } else {
    const buckets = [
      { name: "Pagi (04–10)", check: (h: number) => h >= 4 && h < 10, items: [] as typeof urges },
      { name: "Siang (10–15)", check: (h: number) => h >= 10 && h < 15, items: [] as typeof urges },
      { name: "Sore (15–19)", check: (h: number) => h >= 15 && h < 19, items: [] as typeof urges },
      { name: "Malam (19–04)", check: (h: number) => h >= 19 || h < 4, items: [] as typeof urges }
    ];
    urges.forEach(u => {
      const h = new Date(u.at).getHours();
      buckets.find(x => x.check(h))?.items.push(u);
    });
    urgeHtml = buckets.map(bk => {
      const pct = Math.round((bk.items.length / urges.length) * 100);
      const ok = bk.items.filter(x => x.resisted).length;
      return `
        <div class="comp-row">
          <div style="display:flex; justify-content:space-between">
            <strong>${bk.name}</strong>
            <span class="mono">${bk.items.length}× (${pct}%)${bk.items.length ? ` · tahan ${ok}/${bk.items.length}` : ""}</span>
          </div>
          <div class="bar-track"><div class="bar-fill" style="width:${pct}%"></div></div>
        </div>
      `;
    }).join("");
  }

  // 4b. Rincian per kebiasaan buruk (n >= 5 log total)
  let avoidBreakdownHtml = "";
  if (urges.length < 5) {
    avoidBreakdownHtml = `<div class="gate-msg">Baru ada <strong>${urges.length}</strong> log kebiasaan buruk (butuh minimal <strong>5</strong> log untuk rincian jujur).</div>`;
  } else {
    const byItem: Record<string, typeof urges> = {};
    urges.forEach(u => {
      const name = u.item || "Scroll";
      if (!byItem[name]) byItem[name] = [];
      byItem[name].push(u);
    });
    avoidBreakdownHtml = Object.entries(byItem)
      .sort((a, b) => b[1].length - a[1].length)
      .map(([name, arr]) => {
        const ok = arr.filter(x => x.resisted).length;
        const holdPct = Math.round((ok / arr.length) * 100);
        const trigCnt: Record<string, number> = {};
        arr.forEach(x => { trigCnt[x.trigger] = (trigCnt[x.trigger] || 0) + 1; });
        const topTrig = Object.entries(trigCnt).sort((a, b) => b[1] - a[1])[0];
        return `
          <div class="comp-row">
            <div style="display:flex; justify-content:space-between">
              <strong>${esc(name)}</strong>
              <span class="mono">tahan ${ok}/${arr.length} (${holdPct}%)</span>
            </div>
            <div class="bar-track"><div class="bar-fill" style="width:${holdPct}%; background:${holdPct >= 60 ? "var(--ok)" : "var(--low)"}"></div></div>
            <div class="comp-meta">Pemicu tersering: <strong>${esc(topTrig[0])}</strong> (${topTrig[1]}×)</div>
          </div>
        `;
      }).join("");
  }

  // 5. Error diagnosis
  const errSessions = sessions.filter(s => s.isQuiz && s.errorType && s.errorType !== "Nggak ada");
  let errHtml = "";
  if (errSessions.length < 5) {
    errHtml = `<div class="gate-msg">Baru ada <strong>${errSessions.length}</strong> sesi soal dengan diagnosa kesalahan (butuh minimal <strong>5</strong> sesi).</div>`;
  } else {
    const cnt: Record<string, number> = {};
    errSessions.forEach(s => { cnt[s.errorType] = (cnt[s.errorType] || 0) + 1; });
    errHtml = Object.entries(cnt).sort((a, b) => b[1] - a[1]).map(([k, v]) => {
      const pct = Math.round((v / errSessions.length) * 100);
      return `
        <div class="comp-row">
          <div style="display:flex; justify-content:space-between">
            <strong>${esc(k)}</strong>
            <span class="mono">${v}× (${pct}%)</span>
          </div>
          <div class="bar-track"><div class="bar-fill" style="width:${pct}%"></div></div>
        </div>
      `;
    }).join("");
  }

  // Build honest "Recent Insights" list strictly from validated gates
  const insights: Array<{ cls: string; icon: string; text: string; sub: string }> = [];
  if (pastCheckDays.length >= 5) {
    const okAll = pastCheckDays.filter(dk => (minByDay[dk] || 0) > 0).length;
    const ci = wilsonCI(okAll, pastCheckDays.length);
    insights.push({
      cls: ci.p >= 70 ? "ok" : "warn",
      icon: "P",
      text: `Base rate belajar jalan ${ci.p}% (rentang ${ci.lo}–${ci.hi}%)`,
      sub: `dari ${pastCheckDays.length} hari cek kondisi lampau`
    });
  } else {
    insights.push({
      cls: "",
      icon: "i",
      text: `Kumpulkan ${Math.max(0, 5 - pastCheckDays.length)} hari lagi untuk membuka prediksi base rate`,
      sub: "anti-overfit aktif"
    });
  }
  if (errSessions.length >= 5) {
    const cnt: Record<string, number> = {};
    errSessions.forEach(s => { cnt[s.errorType] = (cnt[s.errorType] || 0) + 1; });
    const top = Object.entries(cnt).sort((a, b) => b[1] - a[1])[0];
    insights.push({
      cls: "warn",
      icon: "!",
      text: `Pola salah tersering: ${top[0]} (${top[1]}/${errSessions.length})`,
      sub: "dari diagnosa sesi soal"
    });
  }
  if (urges.length >= 10) {
    const ok = urges.filter(u => u.resisted).length;
    insights.push({
      cls: ok / urges.length >= 0.6 ? "ok" : "low",
      icon: "R",
      text: `${ok}/${urges.length} dorongan negatif berhasil ditahan`,
      sub: "cek peta jam rawan di bawah"
    });
  }

  root.innerHTML = `
    <div class="page-head">
      <h2>Analisis Jujur</h2>
      <span class="sub">anti-overfit · tanpa larping angka</span>
    </div>

    <div class="bento-2">
      <section class="bento-card wash-sage enter" style="--i:0">
        <div class="tag"><span>Status Data</span><span class="sub">syarat minimum n</span></div>
        <div class="stat-grid" style="grid-template-columns:repeat(2,1fr)">
          <div class="stat-box"><div class="stat-num">${studyDays.length}</div><div class="stat-lbl">hari belajar</div></div>
          <div class="stat-box"><div class="stat-num">${checkDays.length}</div><div class="stat-lbl">hari cek</div></div>
          <div class="stat-box"><div class="stat-num">${sleepLogs.length}</div><div class="stat-lbl">log tidur</div></div>
          <div class="stat-box"><div class="stat-num">${urges.length}</div><div class="stat-lbl">log dorongan</div></div>
        </div>
      </section>

      <section class="bento-card wash-amber top-align enter" style="--i:1">
        <div class="tag"><span>Recent Insights</span><span class="sub">hanya yang lolos n</span></div>
        ${insights.map(ins => `
          <div class="insight-row">
            <div class="insight-dot ${ins.cls}">${ins.icon}</div>
            <div>
              <div style="font-weight:600; font-size:0.84rem">${esc(ins.text)}</div>
              <div class="muted" style="font-size:0.74rem">${esc(ins.sub)}</div>
            </div>
          </div>
        `).join("")}
      </section>
    </div>

    <section class="card wash-lavender enter" style="--i:2">
      <div class="tag"><span>Kurva Konsistensi &amp; Prakiraan</span><span class="sub">EWMA · proyeksi ±SE 7 hari</span></div>
      ${konsistensiHtml}
    </section>

    <section class="card wash-sage enter" style="--i:3">
      <div class="tag"><span>Peta Habit × Hari (14 Hari)</span><span class="sub">belajar + kebiasaan disiplin</span></div>
      ${matrixHtml}
    </section>

    <div class="bento-2">
      <section class="card wash-sky enter" style="--i:4; margin-bottom:0">
        <div class="tag"><span>Tren Harian Belajar (14 Hari)</span><span class="sub">EWMA + OLS + titik asli</span></div>
        ${trendChartHtml}
      </section>

      <section class="card wash-lavender enter" style="--i:5; margin-bottom:0">
        <div class="tag"><span>Analisis Jam Tidur</span><span class="sub">patokan ≥ 7 jam</span></div>
        ${sleepChartHtml}
      </section>
    </div>

    <section class="card wash-amber enter" style="--i:6; margin-top:16px">
      <div class="tag"><span>Kurva Bunga Majemuk (30 Hari)</span><span class="sub">ilustrasi 1.01×/hr aktif · bolong nggak reset ke 0</span></div>
      ${majemukHtml}
    </section>

    <section class="card wash-sky enter" style="--i:7">
      <div class="tag"><span>Prediksi Base Rate (Wilson 95% CI)</span><span class="sub">n ≥ 5 hari lampau</span></div>
      ${predHtml}
    </section>

    <div class="bento-2">
      <section class="card enter" style="--i:3; margin-bottom:0">
        <div class="tag"><span>Kondisi vs Belajar</span><span class="sub">n ≥ 5 per sisi</span></div>
        ${condHtml}
      </section>

      <section class="card enter" style="--i:4; margin-bottom:0">
        <div class="tag"><span>Tren 7 Hari vs Sebelumnya</span><span class="sub">≥ 3 hari aktif</span></div>
        ${trendHtml}
      </section>
    </div>

    <div class="bento-2" style="margin-top:14px">
      <section class="card enter" style="--i:9; margin-bottom:0">
        <div class="tag"><span>Peta Jam Rawan Dorongan</span><span class="sub">n ≥ 10 log</span></div>
        ${urgeHtml}
      </section>

      <section class="card wash-rose enter" style="--i:10; margin-bottom:0">
        <div class="tag"><span>Rincian Kebiasaan Buruk</span><span class="sub">n ≥ 5 log · tahan &amp; pemicu</span></div>
        ${avoidBreakdownHtml}
      </section>
    </div>

    <section class="card enter" style="--i:11; margin-top:14px">
      <div class="tag"><span>Diagnosa Kesalahan Soal</span><span class="sub">n ≥ 5 sesi soal</span></div>
      ${errHtml}
    </section>
  `;

  return { destroy: () => {}, onKeyDown: () => {} };
}
