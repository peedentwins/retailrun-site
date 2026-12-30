// Ronin partners: live list of collections boosting today (home + partners
// pages) and the partnership application form (partners page).
(function () {
  'use strict';
  var API = 'https://re-bb44750bd55f4f1ca9f14435a470b105.ecs.us-west-2.on.aws';
  var $ = function (id) { return document.getElementById(id); };

  function mult(m) { return '×' + parseFloat(Number(m || 1).toFixed(2)); }

  var live = $('live-partners');
  if (live) {
    fetch(API + '/v1/partners/live').then(function (r) { return r.ok ? r.json() : null; }).then(function (d) {
      if (!d || !d.collections || !d.collections.length) return; // keep the built-in list
      while (live.firstChild) live.removeChild(live.firstChild);
      d.collections.forEach(function (c) {
        var s = document.createElement('span'); s.textContent = c.name;
        if (c.multiplier > 1) { var b = document.createElement('b'); b.textContent = mult(c.multiplier); s.appendChild(b); }
        live.appendChild(s);
      });
      var n = document.createElement('span'); n.className = 'next'; n.textContent = 'Your game next'; live.appendChild(n);
    }).catch(function () {});
  }

  var form = $('apply-form');
  if (!form) return;
  function err(t) { var e = $('a-err'); e.textContent = t || ''; e.classList.toggle('hidden', !t); }
  form.addEventListener('submit', function (ev) {
    ev.preventDefault(); err('');
    var body = {
      project_name: $('a-project').value.trim(), project_type: $('a-type').value,
      contact_name: $('a-name').value.trim(), role: $('a-role').value.trim() || null,
      email: $('a-email').value.trim(), community_size: $('a-size').value || null,
      links: $('a-links').value.trim() || null, contracts: $('a-contracts').value.trim() || null,
      message: $('a-msg').value.trim() || null, website: $('a-website').value || null,
    };
    if (body.project_name.length < 2) { err('Enter your game or project name.'); $('a-project').focus(); return; }
    if (body.contact_name.length < 2) { err('Enter your name.'); $('a-name').focus(); return; }
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(body.email)) { err('Enter an email we can reply to.'); $('a-email').focus(); return; }
    var b = $('a-btn'); b.disabled = true; b.textContent = 'Sending…';
    fetch(API + '/v1/partners/apply', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (d) {
          if (!r.ok) throw new Error(typeof d.detail === 'string' ? d.detail : 'That didn\u2019t send. Please try again, or email support@retailrun.app.');
        });
      })
      .then(function () { form.classList.add('hidden'); var done = $('apply-done'); done.classList.remove('hidden'); done.focus(); })
      .catch(function (e) { err(e.message || 'That didn\u2019t send. Please try again, or email support@retailrun.app.'); b.disabled = false; b.textContent = 'Send application'; });
  });
})();
