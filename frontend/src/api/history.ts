import { sendJsonRequest } from "./client";
import type { Suggestion } from "../types";

/** A history item as the API sends it. */
interface HistoryItemResponse extends Omit<Suggestion, "imageEntryId" | "imageUpdatedAt"> {
  image_entry_id?: string | null;
  image_updated_at?: string | null;
}

interface HistoryResponse {
  history: Suggestion[];
  offline?: boolean;
}

/** Maps the API's snake_case image fields; items without a photo get none. */
function toSuggestion({ image_entry_id: imageEntryId, image_updated_at: imageUpdatedAt, ...item }: HistoryItemResponse): Suggestion {
  return imageEntryId && imageUpdatedAt ? { ...item, imageEntryId, imageUpdatedAt } : item;
}

export async function fetchRecentlyUsed(listId: string, token: string): Promise<HistoryResponse> {
  const result = await sendJsonRequest<{ history?: HistoryItemResponse[]; offline?: boolean }>(`/api/lists/${listId}/history`, {
    token
  });

  return { ...result, history: (result?.history ?? []).map(toSuggestion) };
}

export function deleteFromHistory(listId: string, text: string, token: string): Promise<unknown> {
  return sendJsonRequest(`/api/lists/${listId}/history`, {
    method: "DELETE",
    token,
    payload: { text }
  });
}
