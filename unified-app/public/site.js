'use strict';
// WCCRM Canada site behaviours: accessible menu, theme toggle, and the
// two-entrance session check (Sign in → Open my diary when signed in).
(function () {
  // --- mobile menu: button + aria-expanded, focus management, Esc to close ---
  var button = document.getElementById('menu-button');
  var nav = document.getElementById('site-nav');
  if (button && nav) {
    var firstLink = function () { return nav.querySelector('a'); };
    var setOpen = function (open, focusTarget) {
      nav.classList.toggle('open', open);
      button.setAttribute('aria-expanded', open ? 'true' : 'false');
      if (open && focusTarget === 'first') { var f = firstLink(); if (f) f.focus(); }
      if (!open && focusTarget === 'button') button.focus();
    };
    button.addEventListener('click', function () {
      var open = button.getAttribute('aria-expanded') !== 'true';
      setOpen(open, open ? 'first' : 'button');
    });
    nav.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') setOpen(false, 'button');
    });
    nav.addEventListener('click', function (e) {
      if (e.target.closest('a')) setOpen(false);
    });
    document.addEventListener('click', function (e) {
      if (nav.classList.contains('open') && !nav.contains(e.target) && e.target !== button) setOpen(false);
    });
    window.addEventListener('resize', function () {
      if (window.innerWidth > 820) setOpen(false);
    });
  }

  // --- theme toggles (masthead + mobile menu): respect prefers-color-scheme
  //     until the visitor chooses; all toggles stay in sync ---
  var toggles = document.querySelectorAll('.theme-toggle');
  if (toggles.length) {
    var current = function () {
      var t = document.documentElement.dataset.theme;
      if (t === 'dark' || t === 'light') return t;
      return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    };
    var paint = function () {
      var dark = current() === 'dark';
      toggles.forEach(function (tg) {
        tg.setAttribute('aria-pressed', dark ? 'true' : 'false');
        tg.textContent = dark ? 'Light mode' : 'Dark mode';
      });
    };
    paint();
    toggles.forEach(function (tg) {
      tg.addEventListener('click', function () {
        var next = current() === 'dark' ? 'light' : 'dark';
        document.documentElement.dataset.theme = next;
        try {
          localStorage.setItem('wccrm-theme', next);
          localStorage.setItem('wd-theme', next); // unified theme: Diary reads either key
        } catch (e) { /* private mode */ }
        paint();
      });
    });
  }

  // --- two entrances: if the visitor is signed in to The Watchman's Diary,
  //     the quiet Sign in link becomes "Open my diary". Any failure (endpoint
  //     not ready, offline, blocked) simply leaves "Sign in" in place. ---
  var signinLinks = document.querySelectorAll('[data-signin-link]');
  if (signinLinks.length && window.fetch) {
    fetch('/api/session-check', {
      credentials: 'same-origin',
      headers: { Accept: 'application/json' },
    }).then(function (r) { return r.ok ? r.json() : null; })
      .then(function (data) {
        if (!data) return;
        var signedIn = data.signed_in === true || data.signedIn === true || data.authenticated === true || Boolean(data.user);
        if (!signedIn) return;
        signinLinks.forEach(function (a) {
          a.textContent = a.classList.contains('signin-link') ? 'Open my diary' : 'Open my diary — The Watchman’s Diary';
        });
      })
      .catch(function () { /* keep "Sign in" */ });
  }
})();
