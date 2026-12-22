import { formatDateTime } from "../../../../lib/format";
import type { StepState } from "./labels";
import styles from "../transaksi.module.css";

export default function Stepper({ steps, compact = false }: { steps: StepState[]; compact?: boolean }) {
  return (
    <ol className={`${styles.stepper}${compact ? ` ${styles.stepperCompact}` : ""}`} aria-label="Tahap proses pengerjaan">
      {steps.map((step, index) => (
        <li key={step.tahap} className={`${styles.step} ${step.state === "done" ? styles.stepDone : step.state === "active" ? styles.stepActive : ""}`}>
          <div className={styles.stepTop}>
            <span className={styles.stepDot} aria-hidden="true">
              {step.state === "done" ? "✓" : index + 1}
            </span>
            {index < steps.length - 1 ? <span className={styles.stepLine} aria-hidden="true" /> : null}
          </div>
          <div className={styles.stepBody}>
            <span className={styles.stepName}>{step.label}</span>
            {!compact ? (
              <span className={styles.stepTime}>
                {step.waktuSelesai
                  ? formatDateTime(step.waktuSelesai)
                  : step.waktuMulai
                    ? formatDateTime(step.waktuMulai)
                    : step.state === "active"
                      ? "Sedang diproses"
                      : "-"}
              </span>
            ) : null}
          </div>
        </li>
      ))}
    </ol>
  );
}
