'use strict';
// Prayer request form: posts to /api/prayer. Name and contact are optional;
// follow-up happens only when the permission box is ticked.
(function () {
  var form = document.getElementById('prayer-form');
  if (!form) return;
  var alertBox = document.getElementById('prayer-alert');
  function setAlert(kind, text) {
    alertBox.innerHTML = text ? '<div class="alert ' + kind + '" role="alert">' + text + '</div>' : '';
  }
  form.addEventListener('submit', function (e) {
    e.preventDefault();
    var btn = document.getElementById('pf-submit');
    var body = {
      name: document.getElementById('pf-name').value.trim(),
      contact: document.getElementById('pf-contact').value.trim(),
      message: document.getElementById('pf-message').value.trim(),
      permission: document.getElementById('pf-permission').checked,
      website: document.getElementById('pf-website').value,
    };
    if (body.message.length < 3) {
      setAlert('error', 'Please write your prayer request, then send.');
      document.getElementById('pf-message').focus();
      return;
    }
    btn.disabled = true;
    fetch('/api/prayer', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok && j.ok, message: j.message }; }); })
      .then(function (r) {
        if (r.ok) { form.reset(); setAlert('ok', r.message || 'Thank you — your prayer request has been received.'); }
        else setAlert('error', r.message || 'Your request could not be sent. Please try again or call the church office.');
      })
      .catch(function () { setAlert('error', 'Your request could not be sent. Please try again or call the church office.'); })
      .finally(function () { btn.disabled = false; });
  });
})();
