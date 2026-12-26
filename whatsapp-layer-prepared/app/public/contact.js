'use strict';
// Contact form: posts to /api/contact; message is stored for office review.
// The permission box governs follow-up beyond replying to the message.
(function () {
  var form = document.getElementById('contact-form');
  if (!form) return;
  var alertBox = document.getElementById('contact-alert');
  function setAlert(kind, text) {
    alertBox.innerHTML = text ? '<div class="alert ' + kind + '" role="alert">' + text + '</div>' : '';
  }
  form.addEventListener('submit', function (e) {
    e.preventDefault();
    var btn = document.getElementById('cf-submit');
    var body = {
      name: document.getElementById('cf-name').value.trim(),
      email: document.getElementById('cf-email').value.trim(),
      phone: document.getElementById('cf-phone').value.trim(),
      topic: document.getElementById('cf-topic').value,
      message: document.getElementById('cf-message').value.trim(),
      permission: document.getElementById('cf-permission').checked,
      website: document.getElementById('cf-website').value,
    };
    if (!body.name || !body.email || body.message.length < 3) {
      setAlert('error', 'Please give your name, a valid email, and a message.');
      return;
    }
    btn.disabled = true;
    fetch('/api/contact', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok && j.ok, message: j.message }; }); })
      .then(function (r) {
        if (r.ok) { form.reset(); setAlert('ok', r.message || 'Thank you — your message has been received.'); }
        else setAlert('error', r.message || 'Your message could not be sent. Please try again or call the church office.');
      })
      .catch(function () { setAlert('error', 'Your message could not be sent. Please try again or call the church office.'); })
      .finally(function () { btn.disabled = false; });
  });
})();
