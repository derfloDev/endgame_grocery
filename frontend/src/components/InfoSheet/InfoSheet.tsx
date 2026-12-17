/* global __APP_VERSION__ */
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ReactElement } from "react";
import { fetchApiKey, regenerateApiKey } from "../../api/auth";
import { useAuth } from "../../context/AuthContext";
import LanguageSwitcher from "../LanguageSwitcher/LanguageSwitcher";
import BottomSheet from "../ui/BottomSheet/BottomSheet";
import { useConfirmSheet } from "../ui/ConfirmSheet/useConfirmSheet";
import Icon from "../ui/Icon/Icon";
import styles from "./InfoSheet.module.css";

interface InfoSheetProps {
  open: boolean;
  onClose: () => void;
}

function getAppVersion(): string {
  return (globalThis as { __APP_VERSION__?: string }).__APP_VERSION__ ?? (typeof __APP_VERSION__ === "string" ? __APP_VERSION__ : "0.0.0");
}

export default function InfoSheet({ open, onClose }: InfoSheetProps): ReactElement {
  const { t } = useTranslation();
  const { logout, token, user } = useAuth();
  // Hint of the stored key (null when there is none) and the plaintext of a key generated in this
  // session. The server only returns the plaintext once, so it is dropped when the sheet closes.
  const [apiKeyHint, setApiKeyHint] = useState<string | null>(null);
  const [newApiKey, setNewApiKey] = useState<string | null>(null);
  const { confirm, confirmSheet } = useConfirmSheet();
  const [apiKeyLoaded, setApiKeyLoaded] = useState(false);
  const [copySuccess, setCopySuccess] = useState(false);
  const [regenerating, setRegenerating] = useState(false);
  const appVersion = getAppVersion();
  const showUserIdentity = Boolean(user?.display_name || user?.email);

  useEffect(() => {
    if (!open || !token) {
      setNewApiKey(null);
      return;
    }

    let cancelled = false;

    setApiKeyLoaded(false);
    setCopySuccess(false);
    fetchApiKey(token)
      .then((result) => {
        if (!cancelled) {
          setApiKeyHint(result.has_key ? (result.hint ?? "") : null);
          setApiKeyLoaded(true);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setApiKeyHint(null);
          setApiKeyLoaded(true);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [open, token]);

  useEffect(() => {
    if (!copySuccess) {
      return;
    }

    const timeoutId = window.setTimeout(() => {
      setCopySuccess(false);
    }, 1800);

    return () => {
      window.clearTimeout(timeoutId);
    };
  }, [copySuccess]);

  function handleLogout() {
    onClose();
    logout();
  }

  async function handleCopyApiKey() {
    if (!newApiKey) {
      return;
    }

    try {
      await navigator.clipboard.writeText(newApiKey);
      setCopySuccess(true);
    } catch {
      // Clipboard writes can fail in insecure contexts or when permission is denied.
    }
  }

  async function handleRegenerateApiKey() {
    if (!token) {
      return;
    }

    // Replacing a key breaks every client that still uses the old one.
    if (apiKeyHint !== null && !(await confirm({
      title: t("settings.apiKeyRegenerateTitle"),
      message: t("settings.apiKeyRegenerateBody"),
      confirmLabel: t("settings.apiKeyRegenerateAction")
    }))) {
      return;
    }

    setRegenerating(true);
    setCopySuccess(false);
    try {
      const result = await regenerateApiKey(token);
      setNewApiKey(result.api_key);
      setApiKeyHint(result.hint);
      setApiKeyLoaded(true);
    } finally {
      setRegenerating(false);
    }
  }

  return (
    <>
      <BottomSheet open={open} onClose={onClose} title={t("settings.title")}>
        <div className={styles["info-sheet-section"]}>
          <div className={styles["info-sheet-section-label"]}>{t("settings.language")}</div>
          <LanguageSwitcher />
        </div>
        {showUserIdentity ? (
          <div className={styles["info-sheet-section"]}>
            <div className={styles["info-sheet-section-label"]}>{t("settings.account")}</div>
            {user?.display_name ? <div className={styles["info-sheet-user-name"]}>{user.display_name}</div> : null}
            {user?.email ? <div className={styles["info-sheet-user-email"]}>{user.email}</div> : null}
          </div>
        ) : null}
        <div className={`${styles["info-sheet-section"]} ${styles["info-sheet-api-key"]}`}>
          <div className={styles["info-sheet-section-label"]}>{t("settings.apiKey")}</div>
          <p className={styles["info-sheet-api-key-hint"]}>{t("settings.apiKeyHint")}</p>
          {apiKeyHint !== null ? (
            <>
              {newApiKey ? (
                <>
                  <div className={styles["info-sheet-api-key-row"]}>
                    <code className={styles["info-sheet-api-key-value"]}>{newApiKey}</code>
                    <button className="eg-btn-secondary" type="button" onClick={handleCopyApiKey}>
                      {t("settings.apiKeyCopy")}
                    </button>
                  </div>
                  <p className={styles["info-sheet-api-key-warning"]} role="status">
                    {t("settings.apiKeyShownOnce")}
                  </p>
                </>
              ) : (
                <div className={styles["info-sheet-api-key-row"]}>
                  <code className={styles["info-sheet-api-key-value"]}>{`•••• ${apiKeyHint}`}</code>
                </div>
              )}
              {copySuccess ? (
                <span className={styles["info-sheet-api-key-status"]} aria-live="polite">
                  {t("settings.apiKeyCopied")}
                </span>
              ) : null}
              <button
                className={`eg-btn-ghost ${styles["info-sheet-api-key-action"]}`}
                type="button"
                disabled={regenerating}
                onClick={handleRegenerateApiKey}
              >
                <Icon name="refreshCw" size={16} color="currentColor" />
                {t("settings.apiKeyRegenerate")}
              </button>
            </>
          ) : (
            <>
              <p className={styles["info-sheet-api-key-empty"]}>
                {apiKeyLoaded ? t("settings.apiKeyNone") : t("common.loading")}
              </p>
              <button
                className={`eg-btn-secondary ${styles["info-sheet-api-key-action"]}`}
                type="button"
                disabled={!apiKeyLoaded || regenerating}
                onClick={handleRegenerateApiKey}
              >
                <Icon name="key" size={16} color="currentColor" />
                {t("settings.apiKeyGenerate")}
              </button>
            </>
          )}
        </div>
        <div className={`${styles["info-sheet-section"]} ${styles["info-sheet-section--footer"]}`}>
          <button className={`eg-btn eg-btn-danger ${styles["info-sheet-logout"]}`} type="button" onClick={handleLogout}>
            <Icon name="logOut" size={16} color="currentColor" />
            {t("settings.logOut")}
          </button>
        </div>
        <div className={styles["info-sheet-section"]}>
          <div className={styles["info-sheet-meta"]}>
            <span className={styles["info-sheet-label"]}>{t("settings.version")}</span>
            <span className={styles["info-sheet-value"]}>v{appVersion}</span>
          </div>
          <div className={styles["info-sheet-meta"]}>
            <span className={styles["info-sheet-label"]}>{t("settings.license")}</span>
            <a
              className={styles["info-sheet-link"]}
              href="https://www.gnu.org/licenses/gpl-3.0.html"
              rel="noopener noreferrer"
              target="_blank"
            >
              {t("settings.licenseLink")}
            </a>
          </div>
          <div className={styles["info-sheet-donate"]}>
            {/* A local text button: a remote badge image would show as broken offline and cost a third-party request. */}
            <a
              className={styles["info-sheet-donate-link"]}
              href="https://www.buymeacoffee.com/derflodev"
              rel="noopener noreferrer"
              target="_blank"
            >
              <span aria-hidden="true">☕</span>
              {t("settings.donate")}
            </a>
          </div>
        </div>
      </BottomSheet>
      {/* Stacked above this sheet; asked before replacing the API key. */}
      {confirmSheet}
    </>
  );
}
