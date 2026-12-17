import { useEffect, useRef, useState } from "react";
import type { ChangeEvent, FocusEvent, FormEvent, KeyboardEvent, ReactElement } from "react";
import { useTranslation } from "react-i18next";
import { ChevronLeft, LayoutGrid } from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { formatIconName, ICON_REGISTRY, ICON_REGISTRY_KEYS, resolveIconName } from "../../data/iconRegistry";
import { useAutocomplete } from "../../hooks/useAutocomplete";
import { useCloseOnBack } from "../../hooks/useCloseOnBack";
import { useIconSuggestion } from "../../hooks/useIconSuggestion";
import { primeIconWorker } from "../../workers/iconWorkerClient";
import AutocompleteSuggestions from "../AutocompleteSuggestions/AutocompleteSuggestions";
import EntryImagePicker from "../EntryImagePicker/EntryImagePicker";
import type { EntryImageChange, ExistingEntryImage } from "../EntryImagePicker/EntryImagePicker";
import BottomSheet from "../ui/BottomSheet/BottomSheet";
import styles from "./AddItemSheet.module.css";

interface AddItemSheetProps {
  initialDetails?: string;
  initialIconName?: string | null;
  /** The photo the entry already has (edit mode). */
  initialImage?: ExistingEntryImage | null;
  initialText?: string;
  listId?: string;
  mode?: "add" | "edit";
  open: boolean;
  /** `image` says what happens to the photo; resolve `false` to keep the sheet's input. */
  onAdd?: (
    text: string,
    iconName: string | null,
    details: string,
    image: EntryImageChange
  ) => Promise<boolean | void> | boolean | void;
  onClose: () => void;
}

const KEEP_IMAGE: EntryImageChange = { kind: "keep" };

function normalizeSearchTerm(value: string): string {
  return value.trim().toLowerCase();
}

export default function AddItemSheet({
  initialDetails = "",
  initialIconName = null,
  initialImage = null,
  initialText = "",
  listId = "",
  mode = "add",
  open,
  onAdd,
  onClose
}: AddItemSheetProps): ReactElement {
  const { t } = useTranslation();
  const { token } = useAuth();
  const [text, setText] = useState(initialText);
  const [details, setDetails] = useState(initialDetails);
  const [imageChange, setImageChange] = useState<EntryImageChange>(KEEP_IMAGE);
  // Saving waits for a photo that is still being compressed, and the photo controls are locked while
  // the entry is saved, so a photo picked meanwhile is neither lost nor left out.
  const [isImageBusy, setIsImageBusy] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const isSubmittingRef = useRef(false);
  const [selectedIconName, setSelectedIconName] = useState(resolveIconName(initialIconName));
  const [showIconBrowser, setShowIconBrowser] = useState(false);
  const [iconBrowserSearchText, setIconBrowserSearchText] = useState("");
  const [showSuggestions, setShowSuggestions] = useState(false);
  const inputAnchorRef = useRef<HTMLDivElement | null>(null);
  const iconSearchRef = useRef<HTMLInputElement | null>(null);
  const backRef = useRef<HTMLButtonElement | null>(null);
  const toggleRef = useRef<HTMLButtonElement | null>(null);
  const wasIconBrowserOpenRef = useRef(false);
  // Set once the user picks an icon themselves; an automatic suggestion must never replace it.
  const manualIconRef = useRef(false);
  const { iconName, topMatches, loading } = useIconSuggestion(text);
  const isEditMode = mode === "edit";
  const { suggestions } = useAutocomplete(listId, isEditMode ? "" : text, token);
  const PreviewIcon = selectedIconName ? ICON_REGISTRY[selectedIconName] : null;
  const suggestedIconNames = [...new Set(topMatches)].filter((candidate) => Boolean(ICON_REGISTRY[candidate]));
  const normalizedIconBrowserSearchText = normalizeSearchTerm(iconBrowserSearchText);
  const visibleIconNames = ICON_REGISTRY_KEYS.filter((candidate) =>
    candidate.toLowerCase().includes(normalizedIconBrowserSearchText)
  );
  const textInputId = isEditMode ? "edit-item-sheet-text" : "add-item-sheet-text";
  const detailsInputId = isEditMode ? "edit-item-sheet-details" : "add-item-sheet-details";
  const iconSearchInputId = isEditMode ? "edit-item-icon-browser-search" : "add-item-icon-browser-search";
  const iconBrowserId = isEditMode ? "edit-item-icon-browser" : "add-item-icon-browser";
  const trimmedText = text.trim();
  // The icon browser is a second view of the sheet: its own title, the item as subtitle, and Back.
  const sheetTitle = showIconBrowser ? t("item.chooseIconTitle") : isEditMode ? t("item.editTitle") : t("item.addTitle");
  const sheetSubtitle = showIconBrowser && trimmedText ? t("item.chooseIconFor", { name: trimmedText }) : undefined;
  const inputLabel = isEditMode ? t("item.editLabel") : t("item.addLabel");
  const submitLabel = isEditMode ? t("item.saveItem") : t("item.addSubmit");
  const getClassName = (...classNames: Array<string | false | undefined>) => classNames.filter(Boolean).join(" ");

  useEffect(() => {
    if (open) {
      primeIconWorker();
    }
  }, [open]);

  useEffect(() => {
    setText(initialText);
    setDetails(initialDetails);
    setImageChange(KEEP_IMAGE);
    setSelectedIconName(resolveIconName(initialIconName));
    manualIconRef.current = false;
    setShowIconBrowser(false);
    setIconBrowserSearchText("");
    setShowSuggestions(false);
  }, [initialDetails, initialIconName, initialText, open]);

  useEffect(() => {
    if (!isEditMode) {
      setSelectedIconName(iconName);
      return;
    }

    // Editing: the stored icon stays until the text changes (the suggestion for the unchanged text
    // would silently swap a custom icon), and an icon picked in this session is never replaced.
    if (manualIconRef.current) {
      return;
    }

    setSelectedIconName(text === initialText ? resolveIconName(initialIconName) : iconName);
  }, [iconName, initialIconName, initialText, isEditMode, text]);

  function chooseIcon(nextIconName: string): void {
    manualIconRef.current = true;
    setSelectedIconName(nextIconName);
  }

  useEffect(() => {
    if (!showSuggestions) {
      return;
    }

    function handlePointerOutside(event: MouseEvent | TouchEvent): void {
      const target = event.target;

      if (inputAnchorRef.current && target instanceof Node && !inputAnchorRef.current.contains(target)) {
        setShowSuggestions(false);
      }
    }

    document.addEventListener("mousedown", handlePointerOutside);
    document.addEventListener("touchstart", handlePointerOutside);

    return () => {
      document.removeEventListener("mousedown", handlePointerOutside);
      document.removeEventListener("touchstart", handlePointerOutside);
    };
  }, [showSuggestions]);

  useEffect(() => {
    if (!showIconBrowser) {
      // Back from the icon view: focus returns to the button that opened it.
      if (wasIconBrowserOpenRef.current) {
        wasIconBrowserOpenRef.current = false;
        toggleRef.current?.focus();
      }
      return;
    }

    wasIconBrowserOpenRef.current = true;
    // On touch screens the keyboard would cover the grid, so focus Back instead of the search.
    const isTouch = window.matchMedia?.("(pointer: coarse)").matches ?? false;
    const timeoutId = window.setTimeout(() => {
      (isTouch ? backRef.current : iconSearchRef.current)?.focus();
    }, 0);

    return () => {
      window.clearTimeout(timeoutId);
    };
  }, [showIconBrowser]);

  function closeIconBrowser(): void {
    setShowIconBrowser(false);
    setIconBrowserSearchText("");
  }

  // Back in the icon view returns to the entry, like the Back button in the sheet header.
  useCloseOnBack(open && showIconBrowser, closeIconBrowser);

  function handleInputChange(event: ChangeEvent<HTMLInputElement>): void {
    const value = event.target.value;

    setText(value);
    setShowSuggestions(value.trim().length >= 2);
  }

  function handleInputFocus(event: FocusEvent<HTMLInputElement>): void {
    event.target.scrollIntoView?.({
      behavior: "smooth",
      block: "nearest"
    });

    if (!isEditMode && text.trim().length >= 2) {
      setShowSuggestions(true);
    }
  }

  function handleInputKeyDown(event: KeyboardEvent<HTMLInputElement>): void {
    if (event.key !== "Enter") {
      return;
    }

    event.preventDefault();
    void handleSubmit();
  }

  async function handleQuickAdd(suggestedText: string, suggestedIconName: string | null): Promise<void> {
    const trimmed = suggestedText.trim();

    if (!trimmed) {
      return;
    }

    // Keep the add sheet open after a successful chip tap so users can continue adding items.
    // A suggestion is added on its own: a photo picked for the typed item stays in the sheet.
    const submitResult = await onAdd?.(trimmed, suggestedIconName, "", KEEP_IMAGE);

    if (submitResult === false) {
      return;
    }

    setShowSuggestions(false);
    setShowIconBrowser(false);
    setIconBrowserSearchText("");
    setDetails("");
    setText("");
    setSelectedIconName(null);
  }

  async function handleSubmit(event?: FormEvent<HTMLFormElement>): Promise<void> {
    event?.preventDefault();

    const trimmed = text.trim();

    if (!trimmed || isImageBusy || isSubmittingRef.current) {
      return;
    }

    isSubmittingRef.current = true;
    setIsSubmitting(true);
    let submitResult: boolean | void | undefined;

    try {
      submitResult = await onAdd?.(trimmed, selectedIconName, details, imageChange);
    } finally {
      isSubmittingRef.current = false;
      setIsSubmitting(false);
    }

    if (submitResult === false) {
      return;
    }

    setShowSuggestions(false);
    setShowIconBrowser(false);
    setIconBrowserSearchText("");

    if (!isEditMode) {
      setDetails("");
      setImageChange(KEEP_IMAGE);
      setText("");
      setSelectedIconName(null);
    }
  }

  const suggestedIcons =
    suggestedIconNames.length > 0 ? (
      <div className={styles["add-item-icon-picker"]} role="group" aria-label={t("item.suggestedIcons")}>
        {suggestedIconNames.map((suggestedIconName) => {
          const SuggestedIcon = ICON_REGISTRY[suggestedIconName];

          return (
            <button
              key={suggestedIconName}
              aria-label={t("item.chooseSpecificIcon", { name: formatIconName(suggestedIconName) })}
              className={getClassName(
                styles["add-item-icon-picker-btn"],
                selectedIconName === suggestedIconName && styles["add-item-icon-picker-btn--selected"]
              )}
              type="button"
              onClick={() => chooseIcon(suggestedIconName)}
            >
              <SuggestedIcon aria-hidden="true" size={20} stroke={1.6} />
            </button>
          );
        })}
      </div>
    ) : null;

  const backButton = showIconBrowser ? (
    <button ref={backRef} aria-label={t("item.backToItem")} className={styles["add-item-back-btn"]} type="button" onClick={closeIconBrowser}>
      <ChevronLeft aria-hidden="true" size={20} />
    </button>
  ) : undefined;

  return (
    <BottomSheet browserOpen={showIconBrowser} leading={backButton} open={open} subtitle={sheetSubtitle} title={sheetTitle} onClose={onClose}>
      <form
        className={getClassName(styles["add-item-form"], showIconBrowser && styles["add-item-form--browser-open"])}
        onSubmit={handleSubmit}
      >
        {/* Hidden, not unmounted, while the icon view is shown, so a picked photo stays. */}
        <div className={styles["add-item-fields"]} hidden={showIconBrowser}>
          <div className="eg-field">
            <label htmlFor={textInputId}>{inputLabel}</label>
            <div className="eg-input-wrap">
              <div className="eg-input-anchor" ref={inputAnchorRef}>
                <input
                  id={textInputId}
                  autoComplete="off"
                  autoFocus
                  className="eg-input"
                  enterKeyHint="done"
                  placeholder={t("item.addPlaceholder")}
                  value={text}
                  onFocus={handleInputFocus}
                  onKeyDown={handleInputKeyDown}
                  onChange={handleInputChange}
                />
                {showSuggestions && !isEditMode ? (
                  <AutocompleteSuggestions suggestions={suggestions} onSelect={handleQuickAdd} />
                ) : null}
              </div>
              {loading ? (
                <div aria-live="polite" className={getClassName(styles["add-item-preview"], styles["add-item-preview-loading"])}>
                  <span aria-label={t("item.loadingIcon")} className={styles["add-item-preview-spinner"]} />
                </div>
              ) : PreviewIcon ? (
                <div aria-live="polite" className={styles["add-item-preview"]} data-testid="add-item-icon-preview">
                  <PreviewIcon aria-hidden="true" className={styles["add-item-preview-svg"]} size={28} stroke={1.6} />
                </div>
              ) : null}
            </div>
          </div>

          <div className={styles["add-item-icon-row"]}>
            {suggestedIcons}
            <button
              ref={toggleRef}
              aria-controls={iconBrowserId}
              aria-expanded={showIconBrowser}
              className={styles["add-item-more-btn"]}
              type="button"
              onClick={() => setShowIconBrowser(true)}
            >
              <LayoutGrid aria-hidden="true" size={16} />
              <span>{t("item.allIcons")}</span>
            </button>
          </div>

          <div className="eg-field">
            <label htmlFor={detailsInputId}>{t("item.detailsLabel")}</label>
            <input
              id={detailsInputId}
              className="eg-input"
              placeholder={t("item.detailsPlaceholder")}
              value={details}
              onChange={(event) => setDetails(event.target.value)}
            />
          </div>

          <EntryImagePicker
            disabled={isSubmitting}
            existing={isEditMode ? initialImage : null}
            value={imageChange}
            onBusyChange={setIsImageBusy}
            onChange={setImageChange}
          />
        </div>

        <div
          className={styles["add-item-icon-browser"]}
          data-testid="add-item-icon-browser"
          hidden={!showIconBrowser}
          id={iconBrowserId}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.stopPropagation();
              closeIconBrowser();
            }
          }}
        >
          <label className="visually-hidden" htmlFor={iconSearchInputId}>
            {t("item.searchIcons")}
          </label>
          <input
            ref={iconSearchRef}
            id={iconSearchInputId}
            className="eg-input"
            placeholder={t("item.searchIcons")}
            value={iconBrowserSearchText}
            onChange={(event) => setIconBrowserSearchText(event.target.value)}
          />

          <div className={styles["add-item-icon-browser-grid"]} data-testid="add-item-icon-browser-grid">
            {visibleIconNames.map((browserIconName) => {
              const BrowserIcon = ICON_REGISTRY[browserIconName];

              return (
                <button
                  key={browserIconName}
                  aria-label={t("item.browseSpecificIcon", { name: formatIconName(browserIconName) })}
                  className={getClassName(
                    styles["add-item-icon-browser-btn"],
                    selectedIconName === browserIconName && styles["add-item-icon-browser-btn--selected"]
                  )}
                  type="button"
                  onClick={() => {
                    chooseIcon(browserIconName);
                    closeIconBrowser();
                  }}
                >
                  <BrowserIcon aria-hidden="true" size={22} stroke={1.6} />
                  <span className={styles["icon-picker-btn-label"]}>{formatIconName(browserIconName)}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="sheet-actions" hidden={showIconBrowser}>
          <button className="eg-btn-ghost" type="button" onClick={onClose}>
            {t("common.cancel")}
          </button>
          <button className="eg-btn-primary" disabled={!trimmedText || isImageBusy || isSubmitting} type="submit">
            {submitLabel}
          </button>
        </div>
      </form>
    </BottomSheet>
  );
}
