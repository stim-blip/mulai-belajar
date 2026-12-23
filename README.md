# Mulai Belajar

Offline-first focus timer, non-reset habit system, and statistical self-analytics web application built with Vite, TypeScript, and vanilla CSS (zero runtime dependencies).

**Live:** https://stim-blip.github.io/mulai-belajar/

## Overview

- **Focus (`Belajar`):** 60-tick analog dial with a structured session flow (`Ready -> Active -> Wrap-up & Break`) designed to reduce friction and avoid passive over-scheduling.
- **Discipline (`Disiplin`):** Daily timeline, 66/78-day non-reset habit tracking, and trigger logging for avoidance habits.
- **Analytics (`Analisis`):** Anti-overfit progress tracking featuring Wilson 95% confidence intervals, EWMA consistency curves with standard-error bands, habit-by-day heatmaps, sleep tracking, and compound progress curves.
- **Privacy:** 100% client-side; all state is persisted locally in `localStorage`.

## Development

```bash
npm install
npm run dev
npm run build
```
