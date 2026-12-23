'use strict';
/* Apply the saved theme before first paint (no flash). Unified theme:
   read this site's device key first, then the Diary device key, so a
   choice made in /app carries back to the public pages. External file
   so the public CSP can keep script-src 'self' with no inline scripts. */
try {
  var t = localStorage.getItem('wccrm-theme');
  if (t !== 'dark' && t !== 'light') t = localStorage.getItem('wd-theme');
  if (t === 'dark' || t === 'light') document.documentElement.dataset.theme = t;
} catch (e) { /* storage unavailable: fall back to prefers-color-scheme */ }
