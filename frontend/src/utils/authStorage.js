// Tab-isolated session storage for authentication & active property state.
// Uses sessionStorage so:
// - Opening another tab/window asks for login independently (two different users on the same machine).
// - Pressing F5 keeps the current tab logged in.
// - Closing the tab/browser clears the session and requires a fresh login next time.

const AUTH_KEYS = [
  'frontdesk_jwt_token',
  'frontdesk_active_firm_id',
  'frontdesk_cached_manager',
  'frontdesk_cached_properties',
  'super_admin_original_token',
];

export const purgeLegacyLocalAuth = () => {
  if (typeof window === 'undefined') return;
  try {
    AUTH_KEYS.forEach((key) => window.localStorage.removeItem(key));
  } catch (_) {}
};

// Clear any leftover localStorage credentials from older builds immediately
purgeLegacyLocalAuth();

export const getSessionItem = (key) => {
  if (typeof window === 'undefined') return null;
  try {
    return window.sessionStorage.getItem(key);
  } catch (_) {
    return null;
  }
};

export const setSessionItem = (key, value) => {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(key, value);
  } catch (_) {}
};

export const removeSessionItem = (key) => {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(key);
  } catch (_) {}
};

export const clearAuthSession = () => {
  if (typeof window === 'undefined') return;
  try {
    AUTH_KEYS.forEach((key) => window.sessionStorage.removeItem(key));
  } catch (_) {}
  purgeLegacyLocalAuth();
};
