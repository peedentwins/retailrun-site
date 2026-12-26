// RetailRun order link page: order from a runner's link with no app.
// Uses the same API endpoints as the app, so prices, the card hold and the
// runner's payout work exactly the same way.
(function () {
  'use strict';
  // AUDIT FIX (Dec 2026): never run inside someone else's frame, so another
  // site can't overlay this page and trick a click.
  if (window.top !== window.self) { document.documentElement.style.display = 'none'; return; }
  var API = 'https://re-bb44750bd55f4f1ca9f14435a470b105.ecs.us-west-2.on.aws';
  var $ = function (id) { return document.getElementById(id); };
  function show(id, on) { $(id).classList.toggle('hidden', !on); }
  function money(v) { return '$' + Number(v || 0).toFixed(2); }
  function each(sel, fn) { Array.prototype.forEach.call(document.querySelectorAll(sel), fn); }
  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, String(v)); } catch (e) {} }
  function el(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
  function clear(n) { while (n.firstChild) n.removeChild(n.firstChild); return n; }
  function err(id, msg) { var n = $(id); n.textContent = msg || ''; n.classList.toggle('hidden', !msg); }

  // A random id for this browser, so the steps of one visit can be tied
  // together. It holds nothing about the person.
  var vid = lsGet('rr_vid');
  if (!vid || !/^[A-Za-z0-9_-]{8,40}$/.test(vid)) {
    var a = new Uint8Array(15);
    (window.crypto || window.msCrypto).getRandomValues(a);
    vid = Array.prototype.map.call(a, function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
    lsSet('rr_vid', vid);
  }
  var token = lsGet('rr_web_token');
  var me = null;
  var m = /[?&]c=([a-z0-9]{6,16})/i.exec(location.search);
  var code = m ? m[1].toLowerCase() : '';
  var run = null, chosen = {}, tip = 15, quote = null, order = null;
  var pollTimer = null, stripe = null, elements = null, mode = 'new', started = false, quoteSeq = 0;
  var isAndroid = /Android/i.test(navigator.userAgent);

  function req(path, opts) {
    opts = opts || {};
    var h = { 'Content-Type': 'application/json' };
    if (opts.auth && token) h.Authorization = 'Bearer ' + token;
    return fetch(API + path, { method: opts.method || 'GET', headers: h,
      body: opts.body ? JSON.stringify(opts.body) : undefined })
      .then(function (r) {
        return r.text().then(function (t) {
          var d = null;
          try { d = t ? JSON.parse(t) : null; } catch (e) {}
          if (!r.ok) {
            var msg = d && typeof d.detail === 'string' ? d.detail
              : (r.status === 422 ? 'Please check the details you entered.' : 'Something went wrong (' + r.status + '). Please try again.');
            var e2 = new Error(msg); e2.status = r.status; throw e2;
          }
          return d;
        });
      });
  }
  function ev(kind, orderId) {
    var b = { visitor_id: vid, kind: kind };
    if (orderId) b.order_id = orderId;
    return req('/v1/r/' + code + '/events', { method: 'POST', body: b, auth: !!token }).catch(function () {});
  }
  function runnerName() { return (run && run.runner && run.runner.first_name) || 'Your friend'; }

  // ── Load the run ──────────────────────────────────────────────────────────
  if (!code) { show('loading', false); show('s-bad', true); return; }
  req('/v1/r/' + code + '?v=' + encodeURIComponent(vid)).then(function (d) {
    run = d;
    show('loading', false);
    each('.js-runner', function (n) { n.textContent = runnerName(); });
    var storeName = d.store ? d.store.name : 'the store';
    $('head-title').textContent = runnerName() + ' is at ' + storeName;
    var sub = d.store && d.store.address ? d.store.address : '';
    if (d.open && d.closes_at) {
      var t = new Date(d.closes_at);
      sub += (sub ? ' · ' : '') + 'Taking orders until ' + t.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    }
    $('head-sub').textContent = sub;
    if (d.note) { $('head-note').textContent = '“' + d.note + '”'; show('head-note', true); }
    show('head', true);
    setupApp();
    if (token) req('/v1/auth/me', { auth: true }).then(function (u) { me = u; })
      .catch(function (e) { if (e.status === 401) { token = null; lsSet('rr_web_token', null); } });
    var pending = lsGet('rr_order_' + code);
    if (pending && token) { resumeOrder(Number(pending)); return; }
    if (!d.open) {
      $('head-eyebrow').textContent = 'Run ended';
      $('closed-sub').textContent = runnerName() + "'s run at " + storeName +
        " isn't taking orders anymore. With the app you hear about their next run the moment it starts.";
      show('s-closed', true); show('s-app', true);
      return;
    }
    renderItems();
    show('s-pick', true);
  }).catch(function (e) {
    show('loading', false);
    if (e.status !== 404) $('bad-sub').textContent = 'The connection failed. Check your signal and reload the page.';
    show('s-bad', true);
  });

  // ── 1. Pick items and tip ─────────────────────────────────────────────────
  function renderItems() {
    var box = clear($('items'));
    if (!run.items.length) { show('items-empty', true); return; }
    run.items.forEach(function (it) {
      var row = el('label', 'item');
      var cb = document.createElement('input'); cb.type = 'checkbox';
      cb.addEventListener('change', function () {
        if (cb.checked) chosen[it.id] = it; else delete chosen[it.id];
        if (!started) { started = true; ev('checkout_start'); }
        requote();
      });
      var n = el('span', 'n', it.name);
      if (it.is_estimate) { n.appendChild(document.createElement('br')); n.appendChild(el('span', 'est', 'Price is an estimate')); }
      row.appendChild(cb); row.appendChild(n); row.appendChild(el('span', 'p', money(it.price)));
      box.appendChild(row);
    });
  }
  each('#tips button', function (b) {
    b.addEventListener('click', function () {
      tip = Number(b.getAttribute('data-t'));
      each('#tips button', function (x) { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); });
      requote();
    });
  });
  function ids() { return Object.keys(chosen).map(Number); }
  function requote() {
    var list = ids();
    var btn = $('to-account');
    if (!list.length) {
      quote = null; show('quote', false); btn.disabled = true; btn.textContent = 'Choose items to continue'; return;
    }
    var mySeq = ++quoteSeq;
    btn.disabled = true;
    req('/v1/price/quote', { method: 'POST', body: { store_id: run.store.id, item_ids: list, tip_percent: tip } })
      .then(function (q) {
        if (mySeq !== quoteSeq) return;
        quote = q; renderQuote($('quote'), q); show('quote', true);
        btn.disabled = false; btn.textContent = 'Continue · ' + money(q.total);
        err('pick-err', '');
      })
      .catch(function (e) { if (mySeq === quoteSeq) err('pick-err', e.message); });
  }
  function renderQuote(box, q) {
    clear(box);
    function line(k, v, cls) { var r = el('div', 'row' + (cls ? ' ' + cls : '')); r.appendChild(el('span', '', k)); r.appendChild(el('span', '', v)); box.appendChild(r); }
    line('Items', money(q.subtotal));
    line('Estimated sales tax', money(q.tax_amount));
    line('Tip for ' + runnerName(), money(q.tip_amount));
    if (q.service_fee) line('RetailRun service fee', money(q.service_fee));
    if (q.processing_fee) line('Card processing', money(q.processing_fee));
    line('Total', money(q.total), 'total');
  }
  $('to-account').addEventListener('click', function () {
    if (!quote) return;
    show('s-pick', false); show('s-account', true);
    if (token) {
      req('/v1/auth/me', { auth: true }).then(function (u) { me = u; knownUser(); })
        .catch(function () { token = null; lsSet('rr_web_token', null); showForm(); });
    } else { showForm(); }
    window.scrollTo(0, 0);
  });
  $('back-pick').addEventListener('click', function () { show('s-account', false); show('s-pick', true); });

  // ── 2. Account ────────────────────────────────────────────────────────────
  function knownUser() { $('who-name').textContent = me.display_name || me.email; show('who-known', true); show('who-form', false); }
  function showForm() { show('who-known', false); show('who-form', true); }
  $('not-me').addEventListener('click', function () { token = null; me = null; lsSet('rr_web_token', null); showForm(); });
  each('#mode button', function (b) {
    b.addEventListener('click', function () {
      mode = b.getAttribute('data-m');
      each('#mode button', function (x) { x.classList.toggle('on', x === b); });
      show('f-name', mode === 'new');
      $('pw').setAttribute('autocomplete', mode === 'new' ? 'new-password' : 'current-password');
      $('pw-hint').textContent = mode === 'new' ? '(8 or more characters)' : '';
      err('acct-err', '');
    });
  });
  $('to-pay').addEventListener('click', function () {
    var btn = $('to-pay');
    err('acct-err', '');
    var signIn;
    if (me && token) {
      signIn = Promise.resolve();
    } else {
      var email = $('email').value.trim(), pw = $('pw').value, name = $('name').value.trim();
      if (!/^\S+@\S+\.\S+$/.test(email)) { err('acct-err', 'Enter your email address.'); return; }
      if (mode === 'new' && !name) { err('acct-err', 'Enter your name so ' + runnerName() + ' knows whose order it is.'); return; }
      if (mode === 'new' && pw.length < 8) { err('acct-err', 'Choose a password of 8 or more characters.'); return; }
      if (!pw) { err('acct-err', 'Enter your password.'); return; }
      signIn = (mode === 'new'
        ? req('/v1/auth/register', { method: 'POST', body: { email: email, password: pw, display_name: name } })
        : req('/v1/auth/login', { method: 'POST', body: { email: email, password: pw } }))
        .then(function (t) {
          token = t.access_token; lsSet('rr_web_token', token);
          return req('/v1/auth/me', { auth: true });
        })
        .then(function (u) { me = u; })
        .catch(function (e) {
          if (e.status === 409) throw new Error('That email already has an account. Tap "I have an account" and sign in.');
          throw e;
        });
    }
    btn.disabled = true; btn.textContent = 'One moment…';
    signIn
      .then(function () {
        return req('/v1/r/' + code + '/claim', { method: 'POST', auth: true,
          body: { visitor_id: vid, connect: $('connect').checked } });
      })
      .then(function () { return createOrder(); })
      .catch(function (e) { err('acct-err', e.message); })
      .then(function () { btn.disabled = false; btn.textContent = 'Continue to payment'; });
  });

  // ── 3. Order and pay ──────────────────────────────────────────────────────
  function createOrder() {
    return req('/v1/orders', { method: 'POST', auth: true, body: {
      store_id: run.store.id, item_ids: ids(), requester_id: me.id,
      announcement_id: run.announcement_id, tip_percent: tip, pay_method: 'card' } })
      .then(function (o) {
        order = o;
        lsSet('rr_order_' + code, o.id);
        if (!o.payment_client_secret) {           // no card step (payments off)
          ev('order_placed', o.id);
          return goStatus();
        }
        return req('/v1/payments/config').then(function (cfg) {
          if (!cfg || !cfg.publishable_key || !window.Stripe) throw new Error("Card payments aren't available right now. Please try again shortly.");
          stripe = window.Stripe(cfg.publishable_key);
          elements = stripe.elements({ clientSecret: o.payment_client_secret, appearance: {
            theme: 'night', variables: { colorPrimary: '#99d63a', colorBackground: '#171722',
              colorText: '#F5F7FB', borderRadius: '12px', fontFamily: 'Instrument Sans, system-ui, sans-serif' } } });
          elements.create('payment', { layout: 'tabs' }).mount('#pay-el');
          renderQuote($('pay-summary'), o);
          $('hold-note').textContent = 'We hold up to ' + money(o.authorized_total || o.total) + ' on your card. You are only charged the real total once ' +
            runnerName() + ' buys your items, and anything they can’t get comes off.';
          $('pay-btn').textContent = 'Place order · ' + money(o.total);
          show('s-account', false); show('s-pay', true); window.scrollTo(0, 0);
        });
      });
  }
  $('pay-btn').addEventListener('click', function () {
    var btn = $('pay-btn');
    if (!stripe || !elements || !order) return;
    btn.disabled = true; err('pay-err', '');
    stripe.confirmPayment({ elements: elements, redirect: 'if_required',
      confirmParams: { return_url: location.href.split('#')[0] } })
      .then(function (res) {
        if (res.error) { err('pay-err', res.error.message || 'Your card was not accepted.'); btn.disabled = false; return; }
        ev('order_placed', order.id);
        goStatus();
      });
  });

  // ── 4. Status ─────────────────────────────────────────────────────────────
  var STEPS = [['requested', 'Order sent'], ['accepted', 'Runner on it'], ['purchased', 'Bought'],
               ['delivered', 'Dropped off'], ['completed', 'Done']];
  function resumeOrder(id) {
    req('/v1/orders/' + id, { auth: true }).then(function (o) {
      order = o;
      if (o.payment_status === 'requires_payment') {
        // Started but never paid: tidy it away and start fresh.
        lsSet('rr_order_' + code, null);
        req('/v1/orders/' + id + '/cancel', { method: 'POST', auth: true, body: { actor_id: o.requester_id } }).catch(function () {});
        if (run.open) { renderItems(); show('s-pick', true); } else { show('s-closed', true); show('s-app', true); }
        return;
      }
      goStatus();
    }).catch(function () { lsSet('rr_order_' + code, null); if (run.open) { renderItems(); show('s-pick', true); } });
  }
  function goStatus() {
    ['s-pick', 's-account', 's-pay', 's-closed'].forEach(function (s) { show(s, false); });
    show('s-status', true); show('s-app', true);
    $('head-eyebrow').textContent = 'Your order';
    renderStatus();
    clearInterval(pollTimer);
    pollTimer = setInterval(function () {
      req('/v1/orders/' + order.id, { auth: true }).then(function (o) { order = o; renderStatus(); }).catch(function () {});
    }, 15000);
    window.scrollTo(0, 0);
  }
  function renderStatus() {
    var s = order.status, who = runnerName();
    var titles = { requested: 'Order sent to ' + who, accepted: who + ' is on it', purchased: who + ' bought your order',
      delivered: who + ' dropped it off', completed: 'All done. Thanks!', cancelled: 'Order cancelled' };
    var subs = { requested: 'We’ll update this page as it moves. Keep it open, or come back to this link any time.',
      accepted: 'They’ll buy your items next.', purchased: 'Your card is charged the real total now. On the way to you.',
      delivered: 'Got it? Confirm below so ' + who + ' gets paid and you both earn Run Points.',
      completed: 'Your Run Points are saved to your account.', cancelled: 'Nothing was charged.' };
    $('st-title').textContent = titles[s] || 'Your order';
    $('st-sub').textContent = subs[s] || '';
    var ul = clear($('st-steps')), idx = -1;
    STEPS.forEach(function (st, i) { if (st[0] === s) idx = i; });
    if (s !== 'cancelled') STEPS.forEach(function (st, i) {
      var li = el('li', i < idx || s === 'completed' ? 'done' : (i === idx ? 'now' : ''));
      li.appendChild(el('span', 'd')); li.appendChild(el('span', '', st[1])); ul.appendChild(li);
    });
    show('st-confirm', s === 'delivered');
    show('st-cancel', s === 'requested' || s === 'accepted');
    var locDone = lsGet('rr_loc_' + order.id);
    show('st-loc', !locDone && ['requested', 'accepted', 'purchased'].indexOf(s) >= 0);
    if (s === 'completed' || s === 'cancelled') { clearInterval(pollTimer); lsSet('rr_order_' + code, null); }
  }
  $('st-confirm').addEventListener('click', function () {
    var b = $('st-confirm'); b.disabled = true; err('st-err', '');
    req('/v1/orders/' + order.id + '/complete', { method: 'POST', auth: true, body: { actor_id: order.requester_id } })
      .then(function (o) { order = o; renderStatus(); })
      .catch(function (e) { err('st-err', e.status === 401 ? 'Please reopen this link and sign in again.' : e.message); })
      .then(function () { b.disabled = false; });
  });
  $('st-cancel').addEventListener('click', function () {
    if (!window.confirm('Cancel this order? Nothing will be charged.')) return;
    req('/v1/orders/' + order.id + '/cancel', { method: 'POST', auth: true, body: { actor_id: order.requester_id } })
      .then(function (o) { order = o; renderStatus(); })
      .catch(function (e) { err('st-err', e.message); });
  });
  $('st-loc').addEventListener('click', function () {
    if (!navigator.geolocation) { err('st-err', 'This browser can’t share location.'); return; }
    navigator.geolocation.getCurrentPosition(function (p) {
      req('/v1/me/location', { method: 'POST', auth: true, body: { lat: p.coords.latitude, lng: p.coords.longitude } })
        .then(function () {
          lsSet('rr_loc_' + order.id, '1'); ev('location_shared');
          show('st-loc', false);
          $('st-loc-done').textContent = 'Location shared, so ' + runnerName() + ' can find you for the drop-off.';
          show('st-loc-done', true);
        })
        .catch(function (e) { err('st-err', e.message); });
    }, function () { err('st-err', 'Location wasn’t shared. You can text ' + runnerName() + ' where to meet instead.'); },
    { enableHighAccuracy: true, timeout: 15000 });
  });

  // ── Get the app ───────────────────────────────────────────────────────────
  function setupApp() {
    var r = run.rewards || {};
    $('perk-bonus').textContent = '+' + (r.app_bonus_points || 0);
    $('perk-req').textContent = '+' + (r.request_points || 0);
    if (r.first_request_points) $('perk-first').textContent = ', plus ' + r.first_request_points + ' on your first';
    if (!r.app_bonus_points) $('perk-bonus').parentNode.classList.add('hidden');
    if (isAndroid) {
      $('app-android').textContent = 'RetailRun for Android is on the way. Your points and orders are already saved to your account.';
    } else if (run.download_url) {
      var a = $('app-get');
      if (/^https:\/\//i.test(String(run.download_url))) { a.href = run.download_url; show('app-get', true); }
      a.addEventListener('click', function () { ev('download_click'); });
    } else {
      show('app-invite', true);
      $('app-android').textContent = 'The iPhone app is in private beta. Request an invite and we’ll email you when it’s ready.';
    }
  }
  $('app-invite').addEventListener('click', function () {
    ev('invite_request');
    if (!me) {   // no account on this browser: ask by email instead
      location.href = 'mailto:support@retailrun.app?subject=' + encodeURIComponent('iPhone beta invite') +
        '&body=' + encodeURIComponent('Hi! I’d like an invite to the RetailRun iPhone beta.');
      return;
    }
    show('app-invite', false);
    $('app-invite-done').textContent = 'Thanks! We’ll email ' + (me && me.email ? me.email : 'you') + ' when your iPhone invite is ready.';
    show('app-invite-done', true); show('app-android', false);
  });
  var pointsLogged = false;
  $('how-points').addEventListener('toggle', function () {
    if ($('how-points').open && !pointsLogged) { pointsLogged = true; ev('rewards_view'); }
  });
})();
