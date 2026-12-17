import { useTranslation } from "react-i18next";
import type { ReactElement } from "react";
import BottomSheet from "../ui/BottomSheet/BottomSheet";
import Icon from "../ui/Icon/Icon";
import styles from "./ListOptionsSheet.module.css";

/** Push notifications of a shared list; absent when the list is not shared or the browser cannot do push. */
export interface ListOptionsNotifications {
  /** Localized error of the last attempt, or "". */
  error: string;
  isDisabled: boolean;
  isPending: boolean;
  isSubscribed: boolean;
  onToggle: () => void;
}

interface ListOptionsSheetProps {
  open: boolean;
  onClose: () => void;
  isOwner: boolean;
  notifications?: ListOptionsNotifications;
  onDeleteSelect?: () => void;
  onLeaveSelect?: () => void;
  onRenameSelect?: () => void;
  onShareSelect?: () => void;
}

export default function ListOptionsSheet({
  open,
  onClose,
  isOwner,
  notifications,
  onDeleteSelect,
  onLeaveSelect,
  onRenameSelect,
  onShareSelect
}: ListOptionsSheetProps): ReactElement | null {
  const { t } = useTranslation();

  if (!open) {
    return null;
  }

  // The toggle stays in the sheet, so the user sees the new state (and any error) right away.
  const notificationRow = notifications ? (
    <>
      <button
        aria-describedby="list-option-notifications-desc"
        aria-label={notifications.isPending
          ? t("detail.notificationsPending")
          : t(notifications.isSubscribed ? "detail.notificationsOff" : "detail.notificationsOn")}
        className={styles["list-option-row"]}
        disabled={notifications.isDisabled}
        type="button"
        onClick={notifications.onToggle}
      >
        <div className={`${styles["list-option-icon"]} ${styles["list-option-icon-notify"]}`}>
          <Icon color="var(--color-warning)" name={notifications.isSubscribed ? "bellOff" : "bell"} size={22} />
        </div>
        <div className={styles["list-option-text"]}>
          <span className={styles["list-option-label"]}>
            {notifications.isPending
              ? t("detail.notificationsPending")
              : t(notifications.isSubscribed ? "detail.notificationsOff" : "detail.notificationsOn")}
          </span>
          <span className={styles["list-option-desc"]} id="list-option-notifications-desc">
            {t(notifications.isSubscribed ? "list.optionsNotificationsOnDesc" : "list.optionsNotificationsDesc")}
          </span>
        </div>
      </button>
      {notifications.error ? (
        <p className={`eg-error-banner ${styles["list-option-error"]}`} role="alert">{notifications.error}</p>
      ) : null}
    </>
  ) : null;

  return (
    <BottomSheet open={open} title={t("list.optionsTitle")} onClose={onClose}>
      <div className={styles["list-options-sheet"]}>
        {isOwner ? (
          <>
            <button
              className={styles["list-option-row"]}
              type="button"
              onClick={() => {
                onClose();
                onRenameSelect?.();
              }}
            >
              <div className={`${styles["list-option-icon"]} ${styles["list-option-icon-edit"]}`}>
                <Icon color="var(--neon-violet)" name="edit" size={22} />
              </div>
              <div className={styles["list-option-text"]}>
                <span className={styles["list-option-label"]}>{t("list.optionsRename")}</span>
                <span className={styles["list-option-desc"]}>{t("list.optionsRenameDesc")}</span>
              </div>
              <Icon color="var(--text-disabled)" name="chevronRight" size={16} />
            </button>

            <button
              className={styles["list-option-row"]}
              type="button"
              onClick={() => {
                onClose();
                onShareSelect?.();
              }}
            >
              <div className={`${styles["list-option-icon"]} ${styles["list-option-icon-share"]}`}>
                <Icon color="var(--neon-cyan)" name="share" size={22} />
              </div>
              <div className={styles["list-option-text"]}>
                <span className={styles["list-option-label"]}>{t("list.optionsShare")}</span>
                <span className={styles["list-option-desc"]}>{t("list.optionsShareDesc")}</span>
              </div>
              <Icon color="var(--text-disabled)" name="chevronRight" size={16} />
            </button>

            {notificationRow}

            {/* Destructive and rarely needed, so it comes last. */}
            <button
              className={`${styles["list-option-row"]} ${styles["list-option-row-danger"]}`}
              type="button"
              onClick={() => {
                onClose();
                onDeleteSelect?.();
              }}
            >
              <div className={`${styles["list-option-icon"]} ${styles["list-option-icon-leave"]}`}>
                <Icon color="var(--color-error)" name="trash" size={22} />
              </div>
              <div className={styles["list-option-text"]}>
                <span className={styles["list-option-label"]}>{t("list.optionsDelete")}</span>
                <span className={styles["list-option-desc"]}>{t("list.optionsDeleteDesc")}</span>
              </div>
              <Icon color="var(--text-disabled)" name="chevronRight" size={16} />
            </button>
          </>
        ) : (
          <>
            {notificationRow}
            <button
              className={styles["list-option-row"]}
              type="button"
              onClick={() => {
                onClose();
                onLeaveSelect?.();
              }}
            >
              <div className={`${styles["list-option-icon"]} ${styles["list-option-icon-leave"]}`}>
                <Icon color="var(--color-error)" name="logOut" size={22} />
              </div>
              <div className={styles["list-option-text"]}>
                <span className={styles["list-option-label"]}>{t("list.leaveList")}</span>
                <span className={styles["list-option-desc"]}>{t("list.leaveListDesc")}</span>
              </div>
              <Icon color="var(--text-disabled)" name="chevronRight" size={16} />
            </button>
          </>
        )}
      </div>
    </BottomSheet>
  );
}
