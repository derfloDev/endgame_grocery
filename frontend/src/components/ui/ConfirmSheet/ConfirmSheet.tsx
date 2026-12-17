import { useEffect, useId, useRef } from "react";
import type { ReactElement } from "react";
import { useTranslation } from "react-i18next";
import BottomSheet from "../BottomSheet/BottomSheet";
import styles from "./ConfirmSheet.module.css";

export interface ConfirmSheetProps {
  open: boolean;
  /** The question, e.g. "Delete this list?". */
  title: string;
  /** What happens, in plain words; optional for self-explaining questions. */
  message?: string;
  /** Names the action ("Delete list"), never a bare "OK" or "Yes". */
  confirmLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
}

/**
 * A styled, localized confirmation for destructive actions, in place of `window.confirm`.
 * Cancel takes the focus, so Enter right after opening never confirms by accident; Escape and a
 * tap outside cancel. It stacks above other sheets, so it can be asked from inside one.
 */
export default function ConfirmSheet({
  open,
  title,
  message,
  confirmLabel,
  onConfirm,
  onCancel
}: ConfirmSheetProps): ReactElement | null {
  const { t } = useTranslation();
  const messageId = useId();
  const cancelRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) {
      return undefined;
    }

    cancelRef.current?.focus();

    function handleKeyDown(event: KeyboardEvent): void {
      if (event.key === "Escape") {
        onCancel();
      }
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [onCancel, open]);

  return (
    <BottomSheet
      describedBy={message ? messageId : undefined}
      isTopLayer
      open={open}
      role="alertdialog"
      title={title}
      onClose={onCancel}
    >
      {message ? (
        <p className={styles["confirm-sheet-message"]} id={messageId}>
          {message}
        </p>
      ) : null}
      <div className="sheet-actions">
        <button ref={cancelRef} className="eg-btn-ghost" type="button" onClick={onCancel}>
          {t("common.cancel")}
        </button>
        <button className="eg-btn-danger" type="button" onClick={onConfirm}>
          {confirmLabel}
        </button>
      </div>
    </BottomSheet>
  );
}
