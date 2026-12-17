import { useEffect, useRef } from "react";
import type { ReactElement } from "react";
import { useTranslation } from "react-i18next";
import { Check, Pencil, RotateCcw, X } from "lucide-react";
import { useCloseOnBack } from "../../hooks/useCloseOnBack";
import { useEntryImage } from "../../hooks/useEntryImage";
import type { Entry } from "../../types";
import styles from "./ImageViewerSheet.module.css";

interface ImageViewerSheetProps {
  entry: Entry | null;
  listId: string;
  open: boolean;
  onClose: () => void;
  /** Opens the edit sheet of the entry; replacing or removing the photo happens there. */
  onEdit: (entry: Entry) => void;
  onToggle: (entry: Entry) => void;
}

/**
 * The photo of an entry in full screen, for comparing products in the shop. A modal dialog: the
 * focus starts on the close button and stays inside, Escape and the phone's Back button close it.
 * Checking the entry off closes the viewer as well.
 */
export default function ImageViewerSheet({ entry, listId, open, onClose, onEdit, onToggle }: ImageViewerSheetProps): ReactElement | null {
  const { t } = useTranslation();
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const isOpen = open && Boolean(entry);
  const image = useEntryImage(listId, entry?.id ?? "", isOpen ? entry?.image_updated_at : null);
  const onCloseRef = useRef(onClose);
  useCloseOnBack(isOpen, onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    if (!isOpen) return;

    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeButtonRef.current?.focus();

    function handleKeyDown(event: KeyboardEvent): void {
      if (event.key === "Escape") {
        event.preventDefault();
        onCloseRef.current();
        return;
      }

      if (event.key !== "Tab" || !dialogRef.current) return;

      const focusable = [...dialogRef.current.querySelectorAll<HTMLElement>("button:not([disabled])")];
      const first = focusable[0];
      const last = focusable.at(-1);

      if (!first || !last) return;

      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      previousFocus?.focus?.();
    };
  }, [isOpen]);

  if (!isOpen || !entry) {
    return null;
  }

  const isDone = entry.status === "done";

  return (
    <div ref={dialogRef} aria-label={entry.text} aria-modal="true" className={styles["image-viewer"]} role="dialog">
      <div className={styles["image-viewer-top"]}>
        <button
          ref={closeButtonRef}
          aria-label={t("viewer.close")}
          className={styles["image-viewer-close"]}
          type="button"
          onClick={onClose}
        >
          <X aria-hidden="true" size={22} />
        </button>
      </div>

      <div className={styles["image-viewer-stage"]}>
        {image.url ? (
          <img alt={t("viewer.imageAlt", { name: entry.text })} className={styles["image-viewer-img"]} src={image.url} />
        ) : image.status === "error" ? (
          <p className={styles["image-viewer-message"]} role="alert">{t("viewer.loadError")}</p>
        ) : (
          <span aria-label={t("common.loading")} className={styles["image-viewer-spinner"]} role="status" />
        )}
      </div>

      <div className={styles["image-viewer-info"]}>
        <p className={styles["image-viewer-name"]}>{entry.text}</p>
        {entry.details ? <p className={styles["image-viewer-details"]}>{entry.details}</p> : null}
        <div className={styles["image-viewer-actions"]}>
          <button
            className="eg-btn-primary"
            type="button"
            onClick={() => {
              onToggle(entry);
              onClose();
            }}
          >
            {isDone ? <RotateCcw aria-hidden="true" size={18} /> : <Check aria-hidden="true" size={18} />}
            {isDone ? t("viewer.reopen") : t("viewer.checkOff")}
          </button>
          <button className="eg-btn-ghost" type="button" onClick={() => onEdit(entry)}>
            <Pencil aria-hidden="true" size={18} />
            {t("viewer.edit")}
          </button>
        </div>
      </div>
    </div>
  );
}
