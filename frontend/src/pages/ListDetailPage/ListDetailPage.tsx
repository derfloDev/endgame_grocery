import { useCallback, useEffect, useRef, useState } from "react";
import type { FormEvent, ReactElement } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate, useParams } from "react-router-dom";
import { getErrorMessage } from "../../api/errors";
import { SSE_EVENTS } from "../../api/sseEvents";
import EntryTile from "../../components/EntryTile/EntryTile";
import RecentlyUsedSection from "../../components/RecentlyUsedSection/RecentlyUsedSection";
import DeferredSheet from "../../components/ui/DeferredSheet/DeferredSheet";
import EmptyState from "../../components/ui/EmptyState/EmptyState";
import FAB from "../../components/ui/FAB/FAB";
import Icon from "../../components/ui/Icon/Icon";
import LoadingState from "../../components/ui/LoadingState/LoadingState";
import TopBar from "../../components/ui/TopBar/TopBar";
import { useAuth } from "../../context/AuthContext";
import { useEventSource } from "../../context/EventSourceContext";
import { useListEvents } from "../../hooks/useListEvents";
import { useOfflineQueue } from "../../hooks/useOfflineQueue";
import { usePushNotifications } from "../../hooks/usePushNotifications";
import { getRecentlyUsedDisplayState } from "../recentlyUsedState";
import { deleteOwnList } from "../deleteListAction";
import { leaveSharedList } from "../leaveListAction";
import styles from "./ListDetailPage.module.css";
import { getListDetailErrorText, isSessionExpiredError } from "./listDetailErrors";
import { getChangeKind, getInitials } from "./listDetailUtils";
import { useEntryTiles } from "./useEntryTiles";
import { useListDetailData } from "./useListDetailData";
import { useListLifecycleEvents } from "./useListLifecycleEvents";
import { AddItemSheet, ImageViewerSheet, ListOptionsSheet, RenameListSheet, ShareListSheet } from "./lazySheets";
import type { Entry } from "../../types";

export default function ListDetailPage(): ReactElement {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { id } = useParams<{ id: string }>();
  const listId = id ?? "";
  const { token, user } = useAuth();
  const { resolvedIds, syncVersion } = useOfflineQueue();
  const { resyncVersion } = useEventSource();
  const lastResyncRef = useRef(resyncVersion);
  const [shareEmail, setShareEmail] = useState<string>("");
  const [shareError, setShareError] = useState<string>("");
  const [shareNotice, setShareNotice] = useState<string>("");
  const [isShareSubmitting, setIsShareSubmitting] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [showAddItem, setShowAddItem] = useState<boolean>(false);
  const [editingEntry, setEditingEntry] = useState<Entry | null>(null);
  const [viewingEntryId, setViewingEntryId] = useState<string | null>(null);
  const [showOptions, setShowOptions] = useState<boolean>(false);
  const [showRename, setShowRename] = useState<boolean>(false);
  const [showShare, setShowShare] = useState<boolean>(false);
  const resetShareFeedback = useCallback(() => { setShareError(""); setShareNotice(""); }, []);
  const closeOwnerOnlySheets = useCallback(() => {
    setShowOptions(false);
    setShowRename(false);
    setShowShare(false);
  }, []);
  const {
    addEntry,
    addRecentlyUsedEntry,
    dismissRecentlyUsedEntry,
    editEntry,
    entries,
    error,
    handleEntryCreated,
    handleEntryDeleted,
    handleEntryUpdated,
    handleHistoryChange,
    handleMemberChange,
    isLoading,
    isSharingLoading,
    list,
    members,
    recentlyUsed,
    refreshList,
    renameList,
    reportError,
    resync,
    revokeMember,
    shareWithMember,
    toggleEntry
  } = useListDetailData({
    currentUserId: user?.id,
    listId,
    onLoadStart: resetShareFeedback,
    onNonOwnerList: closeOwnerOnlySheets,
    resolvedIds,
    syncVersion,
    token
  });
  const shouldShowPushToggle = list !== null && (!list.is_owner || members.length > 1);
  const {
    isReady: isPushReady,
    isPending: isPushPending,
    error: pushError,
    isSubscribed,
    isSupported: isPushSupported,
    subscribe,
    unsubscribe
  } = usePushNotifications({
    enabled: shouldShowPushToggle,
    token
  });

  useEffect(() => {
    // Mount already loads the page; later versions refresh in place. A lower counter = token change reset.
    if (resyncVersion < lastResyncRef.current) lastResyncRef.current = resyncVersion;
    if (lastResyncRef.current === resyncVersion || isLoading) return;
    lastResyncRef.current = resyncVersion;
    void resync();
  }, [resyncVersion, isLoading, resync]);

  // Entry events patch the local entries from their payload; no entries request per event.
  useListEvents(SSE_EVENTS.entryCreated, listId, handleEntryCreated);
  useListEvents(SSE_EVENTS.entryUpdated, listId, handleEntryUpdated);
  useListEvents(SSE_EVENTS.entryDeleted, listId, handleEntryDeleted);
  useListEvents(SSE_EVENTS.historyUpdated, listId, handleHistoryChange);
  useListEvents(SSE_EVENTS.memberAdded, listId, handleMemberChange);
  // Deleted list, own removal (back to the overview with a notice) and rename (title in place).
  useListLifecycleEvents({ currentUserId: user?.id, listId, onOtherMemberRemoved: handleMemberChange, refreshList });

  async function handleShareSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();

    if (!shareEmail.trim()) {
      return;
    }

    try {
      setIsShareSubmitting(true);
      setShareError("");
      setShareNotice("");
      const result = await shareWithMember(shareEmail);

      if (result?.queued) {
        setShareNotice(t("share.inviteQueued", { email: shareEmail.trim() }));
      } else if (result?.invite?.invited_email) {
        setShareNotice(t("share.inviteSent", { email: result.invite.invited_email }));
      }

      setShareEmail("");
    } catch (submitError) {
      setShareError(getErrorMessage(submitError, t));
    } finally {
      setIsShareSubmitting(false);
    }
  }

  async function handleRevokeMember(memberId: string): Promise<void> {
    try {
      setShareError("");
      await revokeMember(memberId);
    } catch (submitError) {
      setShareError(getErrorMessage(submitError, t));
    }
  }

  async function handleLeave(): Promise<void> {
    await leaveSharedList({
      confirmMessage: t("list.leaveConfirm"),
      listId,
      token,
      onError: reportError,
      onSuccess: () => navigate("/")
    });
  }

  const { handleEdit, handleToggle, handleViewImage, normalizedSearchQuery, openEntries, visibleEntries } = useEntryTiles({
    entries,
    onEdit: setEditingEntry,
    onToggle: (entry) => void toggleEntry(entry),
    onViewImage: (entry) => setViewingEntryId(entry.id),
    searchQuery
  });
  // Looked up by id, so the viewer follows live changes (a new photo, a status change elsewhere).
  // The viewer closes by itself when the entry or its photo is gone, e.g. removed by another member.
  const viewingEntry = viewingEntryId
    ? (entries.find((entry) => entry.id === viewingEntryId && entry.image_updated_at) ?? null)
    : null;
  const isViewingGone = viewingEntryId !== null && viewingEntry === null;

  useEffect(() => {
    // Forget the closed viewer, so a photo added again later does not reopen it.
    if (isViewingGone) setViewingEntryId(null);
  }, [isViewingGone]);
  const { changedDoneTexts, visibleRecentlyUsed } = getRecentlyUsedDisplayState(recentlyUsed, entries, openEntries);
  const visibleMemberBadges = list?.is_owner ? members.filter((member) => !member.is_owner) : [];
  const shouldSuppressEntryError = isSessionExpiredError(error);

  return (
    <div>
      <TopBar
        actions={
          list
            ? [
                {
                  ariaLabel: t("list.optionsAction"),
                  icon: <Icon color="var(--text-secondary)" name="moreVertical" size={20} />,
                  onClick: () => setShowOptions(true)
                }
              ]
            : []
        }
        title={list?.name ?? t("list.fallbackTitle")}
        onBack={() => navigate("/")}
      />

      <div className={styles["detail-content"]}>
        {list ? (
          <div className={styles["detail-meta"]}>
            {/* As on the overview card, an own list needs no ownership chip; initials show who else uses it. */}
            {!list.is_owner || list.is_pending_sync || visibleMemberBadges.length > 0 ? (
              <div className="list-card-chips">
                {!list.is_owner ? (
                  <span className="eg-chip-cyan">{`${t("common.shared")} · ${list.owner_name ?? t("common.anotherMember")}`}</span>
                ) : null}
                {list.is_pending_sync ? <span className="eg-chip-queued">{t("common.queued")}</span> : null}
                {visibleMemberBadges.length > 0 ? (
                  <div className={styles["detail-member-badges"]}>
                    {visibleMemberBadges.map((member) => (
                      <span key={member.user_id} aria-label={member.display_name} className="eg-chip-member-initial"
                        role="img" title={member.display_name}>
                        {getInitials(member.display_name)}
                      </span>
                    ))}
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : null}

        {error && !shouldSuppressEntryError ? (
          <div className="detail-banner eg-error-banner" role="alert">{getListDetailErrorText(error, t)}</div>
        ) : null}
        {isLoading ? <LoadingState rows={4} /> : null}

        {!isLoading ? (
          <>
            <section className="entry-section">
              <div className="entry-section-header">
                <span className="detail-section-label">{t("detail.openItems").toUpperCase()}</span>
                <span className="eg-chip-purple">{openEntries.length}</span>
              </div>

              {/* Searching an empty list finds nothing; the field returns with the first open entry. */}
              {openEntries.length > 0 || searchQuery ? (
                <input
                  aria-label={t("detail.searchPlaceholder")}
                  className={styles["detail-search"]}
                  placeholder={t("detail.searchPlaceholder")}
                  type="search"
                  value={searchQuery}
                  onChange={(event) => setSearchQuery(event.target.value)}
                />
              ) : null}

              {visibleEntries.length === 0 ? (
                normalizedSearchQuery ? (
                  <EmptyState body={t("detail.noSearchResults")} title={t("detail.noSearchResultsTitle")} />
                ) : (
                  <EmptyState body={t("detail.noOpenItems")} title={t("detail.allClearTitle")} />
                )
              ) : (
                <div className={styles["entry-tile-grid"]} data-testid="entry-tile-grid">
                  {visibleEntries.map((entry) => (
                    <EntryTile
                      key={entry.id}
                      changeKind={getChangeKind(entry)}
                      entry={entry}
                      listId={listId}
                      onEdit={handleEdit}
                      onToggle={handleToggle}
                      onViewImage={handleViewImage}
                    />
                  ))}
                </div>
              )}
            </section>

            <RecentlyUsedSection
              changedDoneTexts={changedDoneTexts}
              items={visibleRecentlyUsed}
              listId={listId}
              onAdd={(text, icon, details) => void addRecentlyUsedEntry(text, icon, details)}
              onDismiss={dismissRecentlyUsedEntry}
            />
          </>
        ) : null}
      </div>

      {list ? <FAB onClick={() => setShowAddItem(true)} /> : null}
      <DeferredSheet open={showAddItem}>
        <AddItemSheet
          listId={listId}
          open={showAddItem}
          onAdd={(text, icon, details, image) => addEntry(text, icon, details, image)}
          onClose={() => setShowAddItem(false)}
        />
      </DeferredSheet>
      <DeferredSheet open={Boolean(editingEntry)}>
        <AddItemSheet
          initialDetails={editingEntry?.details ?? ""}
          initialIconName={editingEntry?.icon ?? null}
          initialImage={
            editingEntry?.image_updated_at
              ? { listId, entryId: editingEntry.id, version: editingEntry.image_updated_at }
              : null
          }
          initialText={editingEntry?.text ?? ""}
          listId={listId}
          mode="edit"
          open={Boolean(editingEntry)}
          onAdd={async (text, icon, details, image) => {
            if (!editingEntry) {
              return false;
            }

            const didSaveEntry = await editEntry(editingEntry.id, text, icon, details, image);
            if (didSaveEntry) {
              setEditingEntry(null);
            }

            return didSaveEntry;
          }}
          onClose={() => setEditingEntry(null)}
        />
      </DeferredSheet>
      <DeferredSheet open={Boolean(viewingEntry)}>
        <ImageViewerSheet
          entry={viewingEntry}
          listId={listId}
          open={Boolean(viewingEntry)}
          onClose={() => setViewingEntryId(null)}
          onEdit={(entry) => {
            setViewingEntryId(null);
            setEditingEntry(entry);
          }}
          onToggle={(entry) => void toggleEntry(entry)}
        />
      </DeferredSheet>
      <DeferredSheet open={showOptions}>
        <ListOptionsSheet
          isOwner={list?.is_owner ?? false}
          // Notifications only make sense for a list someone else uses, and only where push works.
          notifications={shouldShowPushToggle && isPushSupported ? {
            error: pushError ? t(`detail.pushErrors.${pushError}`) : "",
            isDisabled: !isPushReady || isPushPending,
            isPending: isPushPending,
            isSubscribed,
            onToggle: () => void (isSubscribed ? unsubscribe() : subscribe())
          } : undefined}
          open={showOptions}
          onClose={() => setShowOptions(false)}
          onDeleteSelect={() => void deleteOwnList({
            confirmMessage: t("list.deleteConfirm"),
            listId,
            token,
            onError: reportError,
            onSuccess: () => navigate("/", { replace: true, state: { notice: t("detail.listDeleted") } })
          })}
          onLeaveSelect={() => void handleLeave()}
          onRenameSelect={() => setShowRename(true)}
          onShareSelect={() => setShowShare(true)}
        />
      </DeferredSheet>
      <DeferredSheet open={showRename}>
        <RenameListSheet
          currentName={list?.name ?? ""}
          open={showRename}
          onClose={() => setShowRename(false)}
          onRename={renameList}
        />
      </DeferredSheet>
      <DeferredSheet open={showShare}>
        <ShareListSheet
          isSharingLoading={isSharingLoading}
          isSubmitting={isShareSubmitting}
          members={members}
          open={showShare}
          shareEmail={shareEmail}
          shareError={shareError}
          shareNotice={shareNotice}
          onClose={() => setShowShare(false)}
          onEmailChange={setShareEmail}
          onRevoke={handleRevokeMember}
          onShareSubmit={handleShareSubmit}
        />
      </DeferredSheet>
    </div>
  );
}
