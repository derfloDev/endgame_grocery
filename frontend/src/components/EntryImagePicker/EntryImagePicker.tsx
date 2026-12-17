import { useEffect, useId, useRef, useState } from "react";
import type { ChangeEvent, ReactElement } from "react";
import { useTranslation } from "react-i18next";
import { Camera, ClipboardPaste, Image as ImageIcon, X } from "lucide-react";
import { useEntryImage } from "../../hooks/useEntryImage";
import { useIsOffline } from "../../hooks/useIsOffline";
import { compressImage, ImageDecodeError, ImageTooLargeError } from "../../utils/imageCompression";
import styles from "./EntryImagePicker.module.css";

/**
 * What the add/edit sheet does with the photo of an entry: leave it as it is, store a new
 * (already compressed) one, or remove the stored one.
 */
export type EntryImageChange = { kind: "keep" } | { kind: "set"; blob: Blob } | { kind: "remove" };

/** The photo an entry already has, shown while editing it. */
export interface ExistingEntryImage {
  listId: string;
  entryId: string;
  version: string;
}

interface EntryImagePickerProps {
  existing?: ExistingEntryImage | null;
  value: EntryImageChange;
  onChange: (change: EntryImageChange) => void;
  /** Locks every control, e.g. while the sheet saves the entry. */
  disabled?: boolean;
  /** Called with true while a picked photo is being compressed, so the sheet can hold off saving. */
  onBusyChange?: (busy: boolean) => void;
}

type PickerError = "" | "item.imageDecodeError" | "item.imageTooLarge" | "item.imageClipboardEmpty" | "item.imageClipboardDenied";

function hasClipboardRead(): boolean {
  return typeof navigator !== "undefined" && typeof navigator.clipboard?.read === "function";
}

/** The first image file of a paste, if any. */
function getPastedImage(data: DataTransfer | null): File | null {
  const files = [...(data?.files ?? [])];
  const fromFiles = files.find((file) => file.type.startsWith("image/"));

  if (fromFiles) return fromFiles;

  for (const item of [...(data?.items ?? [])]) {
    if (item.kind === "file" && item.type.startsWith("image/")) {
      return item.getAsFile();
    }
  }

  return null;
}

/** An object URL for `blob`, created and revoked by an effect so it never outlives its blob. */
function useObjectUrl(blob: Blob | null): string | null {
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!blob) {
      setUrl(null);
      return;
    }

    const objectUrl = URL.createObjectURL(blob);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [blob]);

  return url;
}

/**
 * Photo of an entry in the add/edit sheet: camera, gallery and clipboard. The picked photo is
 * compressed right away (see `compressImage`), so the sheet only ever holds what will be uploaded.
 * An image pasted anywhere on the page while the sheet is open is taken as well. Offline, the
 * controls are disabled, because photos are never queued.
 */
export default function EntryImagePicker({ existing, value, onChange, disabled = false, onBusyChange }: EntryImagePickerProps): ReactElement {
  const { t } = useTranslation();
  const labelId = useId();
  const isOffline = useIsOffline();
  const [isProcessing, setIsProcessing] = useState(false);
  const [error, setError] = useState<PickerError>("");
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const existingImage = useEntryImage(existing?.listId ?? "", existing?.entryId ?? "", existing?.version ?? null);
  const newBlob = value.kind === "set" ? value.blob : null;
  const newImageUrl = useObjectUrl(newBlob);
  const isDisabled = disabled || isOffline || isProcessing;
  const canPaste = hasClipboardRead();
  const previewUrl = value.kind === "set" ? newImageUrl : value.kind === "keep" ? existingImage.url : null;
  // A stored photo that cannot be loaded must still be removable.
  const isExistingBroken = value.kind === "keep" && Boolean(existing) && existingImage.status === "error";
  const onBusyChangeRef = useRef(onBusyChange);

  useEffect(() => {
    onBusyChangeRef.current = onBusyChange;
  });

  useEffect(() => {
    onBusyChangeRef.current?.(isProcessing);
  }, [isProcessing]);

  // Latest values for the document-wide paste listener, which is registered once.
  const handleImageRef = useRef<(image: Blob) => void>(() => undefined);
  const isDisabledRef = useRef(isDisabled);

  async function handleImage(image: Blob): Promise<void> {
    setError("");
    setIsProcessing(true);

    try {
      onChange({ kind: "set", blob: await compressImage(image) });
    } catch (compressError) {
      if (compressError instanceof ImageTooLargeError) setError("item.imageTooLarge");
      else if (compressError instanceof ImageDecodeError) setError("item.imageDecodeError");
      else setError("item.imageDecodeError");
    } finally {
      setIsProcessing(false);
    }
  }

  useEffect(() => {
    handleImageRef.current = (image) => void handleImage(image);
    isDisabledRef.current = isDisabled;
  });

  useEffect(() => {
    function handlePaste(event: ClipboardEvent): void {
      const image = getPastedImage(event.clipboardData);

      if (!image || isDisabledRef.current) return;
      event.preventDefault();
      handleImageRef.current(image);
    }

    document.addEventListener("paste", handlePaste);
    return () => document.removeEventListener("paste", handlePaste);
  }, []);

  function handleFileChange(event: ChangeEvent<HTMLInputElement>): void {
    const file = event.target.files?.[0];
    // Allow picking the same file again after removing it.
    event.target.value = "";

    if (file) void handleImage(file);
  }

  async function handleClipboardPaste(): Promise<void> {
    setError("");

    try {
      const items = await navigator.clipboard.read();

      for (const item of items) {
        const type = item.types.find((candidate) => candidate.startsWith("image/"));

        if (type) {
          await handleImage(await item.getType(type));
          return;
        }
      }

      setError("item.imageClipboardEmpty");
    } catch {
      setError("item.imageClipboardDenied");
    }
  }

  function handleRemove(): void {
    setError("");
    onChange(existing ? { kind: "remove" } : { kind: "keep" });
  }

  return (
    <div className={`eg-field ${styles["entry-image-picker"]}`} role="group" aria-labelledby={labelId}>
      <span className={styles["entry-image-label"]} id={labelId}>{t("item.imageLabel")}</span>

      {previewUrl || isExistingBroken ? (
        <div className={styles["entry-image-preview"]}>
          {previewUrl ? (
            <img alt={t("item.imagePreview")} className={styles["entry-image-preview-img"]} src={previewUrl} />
          ) : (
            <p className={styles["entry-image-broken"]}>{t("viewer.loadError")}</p>
          )}
          <button
            aria-label={t("item.imageRemove")}
            className={styles["entry-image-remove"]}
            disabled={isDisabled}
            type="button"
            onClick={handleRemove}
          >
            <X aria-hidden="true" size={18} />
          </button>
        </div>
      ) : null}

      <div className={styles["entry-image-actions"]}>
        <button className={styles["entry-image-action"]} disabled={isDisabled} type="button" onClick={() => cameraInputRef.current?.click()}>
          <Camera aria-hidden="true" size={18} />
          <span>{t("item.imageCamera")}</span>
        </button>
        <button className={styles["entry-image-action"]} disabled={isDisabled} type="button" onClick={() => galleryInputRef.current?.click()}>
          <ImageIcon aria-hidden="true" size={18} />
          <span>{t("item.imageGallery")}</span>
        </button>
        {canPaste ? (
          <button className={styles["entry-image-action"]} disabled={isDisabled} type="button" onClick={() => void handleClipboardPaste()}>
            <ClipboardPaste aria-hidden="true" size={18} />
            <span>{t("item.imagePaste")}</span>
          </button>
        ) : null}
      </div>

      <input
        ref={cameraInputRef}
        accept="image/*"
        capture="environment"
        className="visually-hidden"
        data-testid="entry-image-camera-input"
        disabled={isDisabled}
        tabIndex={-1}
        type="file"
        onChange={handleFileChange}
      />
      <input
        ref={galleryInputRef}
        accept="image/*"
        className="visually-hidden"
        data-testid="entry-image-gallery-input"
        disabled={isDisabled}
        tabIndex={-1}
        type="file"
        onChange={handleFileChange}
      />

      {isProcessing ? <p aria-live="polite" className={styles["entry-image-hint"]}>{t("item.imageProcessing")}</p> : null}
      {error ? <p className={styles["entry-image-error"]} role="alert">{t(error)}</p> : null}
      <p className={styles["entry-image-hint"]}>{isOffline ? t("item.imageOffline") : t("item.imageHint")}</p>
    </div>
  );
}
