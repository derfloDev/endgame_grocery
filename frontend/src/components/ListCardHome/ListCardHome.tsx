import { useState } from "react";
import type { KeyboardEvent, ReactElement } from "react";
import { useTranslation } from "react-i18next";
import type { List } from "../../types";
import Icon from "../ui/Icon/Icon";
import styles from "./ListCardHome.module.css";

interface HomeList extends List {
  name: string;
  owner_name?: string;
  is_pending_sync?: boolean;
  changed_count?: number;
}

interface ListCardHomeProps {
  list: HomeList;
  onOpen?: () => void;
  onRename?: (name: string) => void;
  onDelete?: () => void;
  onLeave?: () => void;
}

export default function ListCardHome({ list, onOpen, onRename, onDelete, onLeave }: ListCardHomeProps): ReactElement {
  const { t } = useTranslation();
  const [menuOpen, setMenuOpen] = useState(false);
  const [renamingMode, setRenamingMode] = useState(false);
  const [renameValue, setRenameValue] = useState(list.name);
  const changedCount = list.changed_count ?? 0;
  // Ownership is the default, so an own list nobody else uses carries no chip. Sharing is what the
  // user needs to know at a glance: who owns a list shared with them, or how many others use theirs.
  const otherMemberCount = Math.max((list.member_count ?? 1) - 1, 0);
  const sharingLabel = !list.is_owner
    ? `${t("common.shared")} · ${list.owner_name ?? t("common.anotherMember")}`
    : otherMemberCount > 0
      ? t("listCard.sharedWith", { count: otherMemberCount })
      : "";

  function closeMenu(): void {
    setMenuOpen(false);
    setRenamingMode(false);
  }

  function submitRename(): void {
    const trimmed = renameValue.trim();

    if (!trimmed) {
      return;
    }

    onRename?.(trimmed);
    closeMenu();
  }

  return (
    <article className={`eg-card ${styles["list-card-home"]}`}>
      <div className="eg-card-overlay" />
      <div
        className={styles["list-card-row"]}
        role="button"
        tabIndex={0}
        onClick={onOpen}
        onKeyDown={(event: KeyboardEvent<HTMLDivElement>) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            onOpen?.();
          }
        }}
      >
        <div className={styles["list-card-info"]}>
          <div className={`eg-orbitron ${styles["list-card-name"]}`}>{list.name}</div>
          {typeof list.open_count === "number" ? (
            <p className={styles["list-card-summary"]}>{t("listCard.openCount", { count: list.open_count })}</p>
          ) : null}
          {sharingLabel || list.is_pending_sync ? (
            <div className="list-card-chips">
              {sharingLabel ? <span className="eg-chip-cyan">{sharingLabel}</span> : null}
              {list.is_pending_sync ? <span className="eg-chip-queued">{t("common.queued")}</span> : null}
            </div>
          ) : null}
        </div>
        {changedCount > 0 ? (
          <span
            aria-label={t("list.changedCount", { count: changedCount })}
            className={styles["list-card-change-badge"]}
          >
            {changedCount}
          </span>
        ) : null}
        {list.is_owner || onLeave ? (
          <button
            aria-label={t("list.actionsFor", { name: list.name })}
            className="eg-icon-btn"
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              setMenuOpen((current) => !current);
              setRenamingMode(false);
              setRenameValue(list.name);
            }}
          >
            <Icon name="moreVertical" color="var(--text-secondary)" size={18} />
          </button>
        ) : null}
      </div>

      {menuOpen && !renamingMode ? (
        <div className={styles["list-card-menu"]} onClick={(event) => event.stopPropagation()}>
          {list.is_owner ? (
            <>
              <button
                className={`eg-btn-ghost ${styles["list-card-menu-btn"]}`}
                type="button"
                onClick={() => {
                  setRenamingMode(true);
                  setRenameValue(list.name);
                }}
              >
                {t("common.rename")}
              </button>
              <button
                className={`eg-btn-danger ${styles["list-card-menu-btn"]}`}
                type="button"
                onClick={() => {
                  closeMenu();
                  onDelete?.();
                }}
              >
                {t("common.delete")}
              </button>
            </>
          ) : (
            <button
              className={`eg-btn-danger ${styles["list-card-menu-btn"]}`}
              type="button"
              onClick={() => {
                closeMenu();
                onLeave?.();
              }}
            >
              {t("list.leaveList")}
            </button>
          )}
        </div>
      ) : null}

      {menuOpen && renamingMode ? (
        <div className={styles["list-card-menu"]} onClick={(event) => event.stopPropagation()}>
          <label className="visually-hidden" htmlFor={`rename-${list.id}`}>
            {t("list.renameList")}
          </label>
          <input
            id={`rename-${list.id}`}
            autoFocus
            className="eg-input"
            value={renameValue}
            onChange={(event) => setRenameValue(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                submitRename();
              }

              if (event.key === "Escape") {
                closeMenu();
              }
            }}
          />
          <div className={`button-row ${styles["list-card-menu-actions"]}`}>
            <button className="eg-btn-ghost" type="button" onClick={closeMenu}>
              {t("common.cancel")}
            </button>
            <button className="eg-btn-secondary" type="button" onClick={submitRename}>
              {t("listCard.saveName")}
            </button>
          </div>
        </div>
      ) : null}
    </article>
  );
}
