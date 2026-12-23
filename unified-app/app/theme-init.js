'use strict';
/* Apply the saved theme before first paint (no flash). Unified theme:
   read the public site's device key first, then the Diary device key,
   so a choice made on / carries into /app and vice versa. The
   per-account preference is reconciled by app.js after sign-in. */
try {
  var saved = window.localStorage.getItem('wccrm-theme');
  if (saved !== 'light' && saved !== 'dark') saved = window.localStorage.getItem('wd-theme');
  if (saved === 'light' || saved === 'dark') {
    document.documentElement.setAttribute('data-theme', saved);
  }
} catch (e) { /* storage unavailable: fall back to prefers-color-scheme */ }
