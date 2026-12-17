import { leaveList } from "../api/sharing";

interface LeaveSharedListOptions {
  /** Asks the user (a confirmation sheet); resolves true to go ahead. */
  confirm: () => Promise<boolean>;
  listId: string;
  token: string;
  onError: (error: unknown) => void;
  onSuccess: () => void | Promise<void>;
}

export async function leaveSharedList({
  confirm,
  listId,
  token,
  onError,
  onSuccess
}: LeaveSharedListOptions): Promise<void> {
  if (!(await confirm())) {
    return;
  }

  try {
    await leaveList(listId, token);
    await onSuccess();
  } catch (error) {
    onError(error);
  }
}
