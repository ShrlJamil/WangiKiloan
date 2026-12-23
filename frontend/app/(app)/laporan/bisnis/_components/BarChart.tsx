"use client";

import { dayOfMonth, formatDateLong, formatRupiahTight } from "./format";
import type { AnalyticsDailyPoint } from "./types";
import styles from "../laporan-bisnis.module.css";

// Langkah sumbu Y yang bulat supaya label grafik enak dibaca.
function niceStep(raw: number): number {
  if (!Number.isFinite(raw) || raw <= 0) return 1;
  const pow = Math.pow(10, Math.floor(Math.log10(raw)));
  const norm = raw / pow;
  const factor = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10;
  return factor * pow;
}

export default function BarChart({ points }: { points: AnalyticsDailyPoint[] }) {
  const maxValue = points.reduce(
    (max, point) => Math.max(max, point.pendapatan),
    0,
  );
  const step = niceStep(Math.max(maxValue, 4000) / 4);
  const top = step * 4;
  const ticks = [0, 1, 2, 3, 4].map((index) => step * index);
  const total = points.reduce((sum, point) => sum + point.pendapatan, 0);
  const minWidth = Math.max(360, points.length * 26 + 24);

  return (
    <div
      className={styles.chartLayout}
      role="img"
      aria-label={`Grafik pendapatan harian, total ${formatRupiahTight(total)}`}
    >
      <div className={styles.chartYAxis} aria-hidden="true">
        {ticks.map((tick, index) => (
          <span key={tick} style={{ bottom: `${(index / 4) * 100}%` }}>
            {formatRupiahTight(tick)}
          </span>
        ))}
      </div>
      <div className={styles.chartScroll}>
        <div className={styles.chartInner} style={{ minWidth }}>
          <div className={styles.chartPlot} aria-hidden="true">
            {[0, 1, 2, 3, 4].map((index) => (
              <span
                key={index}
                className={styles.gridLine}
                style={{ bottom: `${index * 25}%` }}
              />
            ))}
            <div className={styles.chartBars}>
              {points.map((point) => {
                const percent = top > 0 ? (point.pendapatan / top) * 100 : 0;
                return (
                  <div
                    key={point.tanggal}
                    className={styles.chartBarCol}
                    title={`${formatDateLong(point.tanggal)}: ${formatRupiahTight(
                      point.pendapatan,
                    )} dari ${point.jumlahTransaksi} transaksi`}
                  >
                    <span
                      className={styles.chartBar}
                      style={{
                        height:
                          point.pendapatan > 0
                            ? `${Math.max(1.5, percent)}%`
                            : 0,
                      }}
                    />
                  </div>
                );
              })}
            </div>
          </div>
          <div className={styles.chartXLabels} aria-hidden="true">
            {points.map((point) => (
              <span key={point.tanggal}>{dayOfMonth(point.tanggal)}</span>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
