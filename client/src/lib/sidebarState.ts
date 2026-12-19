export const SIDEBAR_EXPANDED_GROUP_KEY = "tamam_sidebar_expanded_group";

/**
 * Clears the persisted expanded sidebar group so all collapsible main sections
 * start collapsed when the user opens the site or logs in.
 */
export function clearSidebarExpandedGroup(): void {
  try {
    sessionStorage.removeItem(SIDEBAR_EXPANDED_GROUP_KEY);
  } catch {
    // Ignore storage access errors (e.g., restricted environments)
  }
}
