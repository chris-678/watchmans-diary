'use strict';
/* Apply the saved theme before first paint (no flash). The per-account
   preference is reconciled by app.js after sign-in; this device-level
   value is what a returning user last chose on this device. */
try {
  var saved = window.localStorage.getItem('wd-theme');
  if (saved === 'light' || saved === 'dark') {
    document.documentElement.setAttribute('data-theme', saved);
  }
} catch (e) { /* storage unavailable: fall back to prefers-color-scheme */ }
