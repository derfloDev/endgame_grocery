import { useTranslation } from "react-i18next";
import type { ReactElement, ReactNode } from "react";
import { useCloseOnBack } from "../../../hooks/useCloseOnBack";
import styles from "./BottomSheet.module.css";

interface BottomSheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  browserOpen?: boolean;
  className?: string;
  children?: ReactNode;
  /** `alertdialog` for questions that need an answer, such as a confirmation. */
  role?: "dialog" | "alertdialog";
  /** Id of the element that describes the sheet (read out with the title). */
  describedBy?: string;
  /** Stacks the sheet above other open sheets, e.g. a confirmation asked from a sheet. */
  isTopLayer?: boolean;
  /** A control before the title, such as a Back button of a sheet's second view. */
  leading?: ReactNode;
  /** A short line under the title. */
  subtitle?: string;
}

export default function BottomSheet({
  open,
  onClose,
  title,
  browserOpen = false,
  className = "",
  children,
  role = "dialog",
  describedBy,
  isTopLayer = false,
  leading,
  subtitle
}: BottomSheetProps): ReactElement | null {
  const { t } = useTranslation();
  // The phone's Back button closes the sheet instead of leaving the page.
  useCloseOnBack(open, onClose);

  if (!open) {
    return null;
  }

  const resolvedClassName = [
    styles["bottom-sheet"],
    browserOpen && styles["bottom-sheet--browser-open"],
    isTopLayer && styles["bottom-sheet--top"],
    className
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <>
      <button
        aria-label={t("sheet.close")}
        className={[styles["bottom-sheet-backdrop"], isTopLayer && styles["bottom-sheet-backdrop--top"]].filter(Boolean).join(" ")}
        type="button"
        onClick={onClose}
      />
      <div aria-describedby={describedBy} aria-label={title} aria-modal="true" className={resolvedClassName} role={role}>
        <div className={styles["bottom-sheet-handle"]} />
        {leading || subtitle ? (
          <div className={styles["bottom-sheet-header"]}>
            {leading}
            <div className={styles["bottom-sheet-heading"]}>
              <div className={styles["bottom-sheet-title"]}>{title}</div>
              {subtitle ? <div className={styles["bottom-sheet-subtitle"]}>{subtitle}</div> : null}
            </div>
          </div>
        ) : (
          <div className={styles["bottom-sheet-title"]}>{title}</div>
        )}
        {children}
      </div>
    </>
  );
}
