import type { ReactElement } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { useConfirmSheet } from "../../components/ui/ConfirmSheet/useConfirmSheet";
import { deleteOwnList } from "../deleteListAction";
import { leaveSharedList } from "../leaveListAction";

interface ListExitActionsOptions {
  listId: string;
  listName: string;
  token: string;
  onError: (error: unknown) => void;
}

/**
 * Leaving a shared list and deleting an own list from the list options. Both ask in a
 * confirmation sheet (render `confirmSheet`) and return to the overview afterwards.
 */
export function useListExitActions({ listId, listName, token, onError }: ListExitActionsOptions): {
  confirmSheet: ReactElement | null;
  deleteList: () => Promise<void>;
  leaveList: () => Promise<void>;
} {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { confirm, confirmSheet } = useConfirmSheet();

  function leaveList(): Promise<void> {
    return leaveSharedList({
      confirm: () => confirm({
        title: t("list.leaveConfirm"),
        message: t("list.leaveConfirmBody", { name: listName }),
        confirmLabel: t("list.leaveList")
      }),
      listId,
      token,
      onError,
      onSuccess: () => navigate("/")
    });
  }

  function deleteList(): Promise<void> {
    return deleteOwnList({
      confirm: () => confirm({
        title: t("list.deleteConfirm"),
        message: t("list.deleteConfirmBody", { name: listName }),
        confirmLabel: t("list.optionsDelete")
      }),
      listId,
      token,
      onError,
      onSuccess: () => navigate("/", { replace: true, state: { notice: t("detail.listDeleted") } })
    });
  }

  return { confirmSheet, deleteList, leaveList };
}
