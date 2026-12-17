// Answers the POST that Android sends to the manifest's share_target action. The request never
// reaches the server: the shared image is put into the pending-share store and the app is opened
// on /share, where the user picks the list. A 303 turns the POST into a GET navigation.

const SHARE_PAGE_PATH = "/share";

function readText(form, name) {
  const value = form.get(name);
  return typeof value === "string" ? value.trim() : "";
}

function firstImage(form) {
  for (const value of form.getAll("image")) {
    if (typeof value !== "string" && value.type.startsWith("image/")) {
      return value;
    }
  }

  return null;
}

/**
 * Creates the workbox route handler for `/share-target`. It always redirects to the share page,
 * which shows an empty state when nothing usable could be stored.
 *
 * @param {{ savePendingShare: (share: { image: Blob | null, title: string, text: string, url: string }) => Promise<void> }} dependencies
 * @returns {(options: { request: Request }) => Promise<Response>}
 */
export function createShareTargetHandler({ savePendingShare }) {
  return async ({ request }) => {
    try {
      const form = await request.formData();
      await savePendingShare({
        image: firstImage(form),
        title: readText(form, "title"),
        text: readText(form, "text"),
        url: readText(form, "url")
      });
    } catch (error) {
      console.error("Failed to keep a shared image.", error);
    }

    return Response.redirect(new URL(SHARE_PAGE_PATH, request.url).href, 303);
  };
}
