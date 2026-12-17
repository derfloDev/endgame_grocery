import { useEffect, useState } from "react";
import type { FormEvent, ReactElement } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { createEntry, fetchEntries } from "../../api/entries";
import { uploadEntryImage } from "../../api/entryImages";
import { getErrorMessage } from "../../api/errors";
import { fetchLists } from "../../api/lists";
import EmptyState from "../../components/ui/EmptyState/EmptyState";
import LoadingState from "../../components/ui/LoadingState/LoadingState";
import TopBar from "../../components/ui/TopBar/TopBar";
import { useAuth } from "../../context/AuthContext";
import { useIsOffline } from "../../hooks/useIsOffline";
import { clearPendingShare, readPendingShare } from "../../shareTarget/pendingShareStore.js";
import { compressImage, ImageTooLargeError } from "../../utils/imageCompression";
import type { Entry, List } from "../../types";
import styles from "./SharePage.module.css";

type SaveMode = "new" | "attach";

type PageState =
  | { kind: "loading" }
  | { kind: "empty" }
  | { kind: "unreadable"; messageKey: string }
  | { kind: "ready"; image: Blob };

/** Details come from the shared message: its text, else its title, else its link. */
function detailsFromShare(share: { title: string; text: string; url: string }): string {
  return [share.text, share.title, share.url].map((value) => value.trim()).find(Boolean) ?? "";
}

/** An object URL for `blob`, revoked when it changes or the page closes. */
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
 * Where an image shared from another Android app lands (manifest `share_target`, see
 * `sw/shareTargetHandler.js`). The image waits in the pending-share store, also across a login,
 * until it is saved as a new entry or attached to an open entry of a list, or discarded. Saving
 * needs a connection, because photos are never queued.
 */
export default function SharePage(): ReactElement {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { token } = useAuth();
  const isOffline = useIsOffline();
  const [page, setPage] = useState<PageState>({ kind: "loading" });
  const [lists, setLists] = useState<List[] | null>(null);
  const [listId, setListId] = useState("");
  const [mode, setMode] = useState<SaveMode>("new");
  const [text, setText] = useState("");
  const [details, setDetails] = useState("");
  const [openEntries, setOpenEntries] = useState<Entry[] | null>(null);
  const [entryId, setEntryId] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState("");
  const previewUrl = useObjectUrl(page.kind === "ready" ? page.image : null);

  useEffect(() => {
    let isActive = true;

    async function loadShare(): Promise<void> {
      const share = await readPendingShare().catch(() => null);

      if (!isActive) return;

      if (!share?.image) {
        setPage({ kind: "empty" });
        return;
      }

      setDetails(detailsFromShare(share));

      try {
        const image = await compressImage(share.image);
        if (isActive) setPage({ kind: "ready", image });
      } catch (compressError) {
        if (isActive) {
          setPage({
            kind: "unreadable",
            messageKey: compressError instanceof ImageTooLargeError ? "item.imageTooLarge" : "item.imageDecodeError"
          });
        }
      }
    }

    void loadShare();
    return () => {
      isActive = false;
    };
  }, []);

  useEffect(() => {
    let isActive = true;

    fetchLists(token).then(
      (result) => {
        if (!isActive) return;
        setLists(result.lists);
        setListId((current) => current || result.lists[0]?.id || "");
      },
      (loadError: unknown) => {
        if (isActive) setError(getErrorMessage(loadError, t));
      }
    );

    return () => {
      isActive = false;
    };
  }, [t, token]);

  useEffect(() => {
    if (!listId) return;

    let isActive = true;
    // An entry picked in the previous list must not be saved to while this one loads.
    setOpenEntries(null);
    setEntryId("");

    fetchEntries(listId, token).then(
      (result) => {
        if (!isActive) return;
        const open = result.entries.filter((entry) => entry.status === "open");
        setOpenEntries(open);
        // Without open entries only a new entry is possible; stay there after the next list change.
        if (open.length === 0) setMode("new");
      },
      () => {
        if (isActive) setOpenEntries([]);
      }
    );

    return () => {
      isActive = false;
    };
  }, [listId, token]);

  const hasOpenEntries = Boolean(openEntries && openEntries.length > 0);
  const effectiveMode: SaveMode = mode === "attach" && openEntries !== null && !hasOpenEntries ? "new" : mode;
  const canSave =
    page.kind === "ready" &&
    Boolean(listId) &&
    !isOffline &&
    !isSaving &&
    (effectiveMode === "new" ? Boolean(text.trim()) : Boolean(openEntries?.some((entry) => entry.id === entryId)));

  function leave(target: string): void {
    void clearPendingShare().catch(() => undefined);
    navigate(target, { replace: true });
  }

  async function attachImage(image: Blob, targetEntryId: string): Promise<void> {
    await uploadEntryImage(listId, targetEntryId, image, token);
    leave(`/lists/${listId}`);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();

    if (!canSave || page.kind !== "ready") return;

    setIsSaving(true);
    setError("");

    let createdEntryId = "";

    try {
      if (effectiveMode === "attach") {
        await attachImage(page.image, entryId);
        return;
      }

      const result = await createEntry(listId, token, { text: text.trim(), icon: null, details });

      if (!("entry" in result) || !result.entry) {
        // A create only queues while offline; the photo could not follow it.
        throw new Error(t("shareTarget.saveNeedsConnection"));
      }

      createdEntryId = result.entry.id;
      await attachImage(page.image, createdEntryId);
    } catch (saveError) {
      if (createdEntryId) {
        // The entry exists now: offer to attach the photo to it instead of creating another one.
        setError(t("shareTarget.uploadFailed"));
        setMode("attach");
        setEntryId(createdEntryId);
        setOpenEntries((current) =>
          current?.some((entry) => entry.id === createdEntryId)
            ? current
            : [...(current ?? []), { id: createdEntryId, text: text.trim(), status: "open" } as Entry]
        );
      } else {
        setError(getErrorMessage(saveError, t));
      }
    } finally {
      setIsSaving(false);
    }
  }

  if (page.kind === "loading") {
    return (
      <div>
        <TopBar title={t("shareTarget.title")} />
        <LoadingState />
      </div>
    );
  }

  if (page.kind === "empty") {
    return (
      <div>
        <TopBar title={t("shareTarget.title")} />
        <EmptyState
          action={t("shareTarget.emptyAction")}
          body={t("shareTarget.emptyBody")}
          title={t("shareTarget.emptyTitle")}
          onAction={() => leave("/")}
        />
      </div>
    );
  }

  return (
    <div>
      <TopBar title={t("shareTarget.title")} />
      <form className={styles["share-content"]} onSubmit={(event) => void handleSubmit(event)}>
        {page.kind === "ready" ? (
          <div className={styles["share-preview"]}>
            {previewUrl ? <img alt={t("shareTarget.previewAlt")} className={styles["share-preview-img"]} src={previewUrl} /> : null}
            <p className={styles["share-hint"]}>{t("shareTarget.previewHint")}</p>
          </div>
        ) : (
          <p className="eg-error-banner">{t(page.messageKey)}</p>
        )}

        <fieldset className={styles["share-group"]}>
          <legend className="detail-section-label">{t("shareTarget.saveAs")}</legend>
          <div className={styles["share-toggle"]}>
            <label className={styles["share-option"]}>
              <input checked={effectiveMode === "new"} name="share-mode" type="radio" onChange={() => setMode("new")} />
              <span>{t("shareTarget.modeNew")}</span>
            </label>
            <label className={styles["share-option"]}>
              <input
                aria-describedby={openEntries !== null && !hasOpenEntries ? "share-no-open-entries" : undefined}
                checked={effectiveMode === "attach"}
                disabled={!hasOpenEntries}
                name="share-mode"
                type="radio"
                onChange={() => setMode("attach")}
              />
              <span>{t("shareTarget.modeAttach")}</span>
            </label>
          </div>
        </fieldset>

        <fieldset className={styles["share-group"]}>
          <legend className="detail-section-label">{t("shareTarget.listLabel")}</legend>
          {lists && lists.length === 0 ? <p className={styles["share-hint"]}>{t("shareTarget.noLists")}</p> : null}
          <div className={styles["share-chips"]}>
            {(lists ?? []).map((list) => (
              <label key={list.id} className={styles["share-chip"]}>
                <input checked={listId === list.id} name="share-list" type="radio" onChange={() => setListId(list.id)} />
                <span>{list.name}</span>
              </label>
            ))}
          </div>
          {openEntries !== null && !hasOpenEntries ? (
            <p className={styles["share-hint"]} id="share-no-open-entries">{t("shareTarget.noOpenEntries")}</p>
          ) : null}
        </fieldset>

        {effectiveMode === "new" ? (
          <>
            <div className="eg-field">
              <label htmlFor="share-entry-text">{t("shareTarget.textLabel")}</label>
              <input
                id="share-entry-text"
                autoComplete="off"
                className="eg-input"
                enterKeyHint="done"
                placeholder={t("shareTarget.textPlaceholder")}
                value={text}
                onChange={(event) => setText(event.target.value)}
              />
            </div>
            <div className="eg-field">
              <label htmlFor="share-entry-details">{t("shareTarget.detailsLabel")}</label>
              <textarea
                id="share-entry-details"
                className={`eg-input ${styles["share-details"]}`}
                rows={3}
                value={details}
                onChange={(event) => setDetails(event.target.value)}
              />
            </div>
          </>
        ) : (
          <fieldset className={styles["share-group"]}>
            <legend className="detail-section-label">{t("shareTarget.entriesLabel")}</legend>
            <div className={styles["share-entries"]}>
              {(openEntries ?? []).map((entry) => (
                <label key={entry.id} className={styles["share-entry"]}>
                  <input checked={entryId === entry.id} name="share-entry" type="radio" onChange={() => setEntryId(entry.id)} />
                  <span className={styles["share-entry-text"]}>{entry.text}</span>
                  {entry.image_updated_at ? <span className="eg-chip-queued">{t("shareTarget.replacesImage")}</span> : null}
                </label>
              ))}
            </div>
          </fieldset>
        )}

        {error ? <p className="eg-error-banner" role="alert">{error}</p> : null}
        {isOffline ? <p className={styles["share-hint"]}>{t("shareTarget.offline")}</p> : null}

        <div className={styles["share-actions"]}>
          <button className="eg-btn-secondary" type="button" onClick={() => leave("/")}>
            {t("shareTarget.cancel")}
          </button>
          <button className="eg-btn-primary" disabled={!canSave} type="submit">
            {t("shareTarget.save")}
          </button>
        </div>
      </form>
    </div>
  );
}
