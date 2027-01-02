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
  var mc = /[?&]credit=([A-Za-z0-9_]{6,120})/.exec(location.search);
  var creditReturn = mc ? mc[1] : '';
  var LABELS = { apple_cash: 'Apple Cash', venmo: 'Venmo', cashapp: 'Cash App', zelle: 'Zelle', paypal: 'PayPal' };
  var notes = {};   // build 148: how they want each item
  var prefs = {}; try { prefs = JSON.parse(lsGet('rr_checkout') || '{}') || {}; } catch (e) { prefs = {}; }
  function savePref(k, v) { prefs[k] = v; lsSet('rr_checkout', JSON.stringify(prefs)); }
  var payChoice = 'direct', runDirect = null, dpInfo = null, writeIns = [], cpInfo = null, overOk = 5, apStripe = null, apElements = null;
  // Apple Cash can't be sent from an Android phone.
  function usable(list) { return (list || []).filter(function (m) { return !(isAndroid && m === 'apple_cash'); }); }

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
    if (!code) return Promise.resolve();
    var b = { visitor_id: vid, kind: kind };
    if (orderId) b.order_id = orderId;
    return req('/v1/r/' + code + '/events', { method: 'POST', body: b, auth: !!token }).catch(function () {});
  }
  function runnerName() { return (run && run.runner && run.runner.first_name) || 'Your friend'; }

  // ── Load the run ──────────────────────────────────────────────────────────
  // Jan 1 2027: ?o=<order id> opens one of your orders from your account page
  // (orders placed in the app too), to track it, pay, approve or confirm.
  // Runs at the end of this script, once every button is wired up.
  var mo = /[?&]o=(\d{1,10})/.exec(location.search);
  var orderMode = !code && !!mo;
  function openOrderById() {
    if (!token) { location.href = '/account/?next=' + encodeURIComponent(location.pathname + location.search); return; }
    req('/v1/orders/' + mo[1], { auth: true }).then(function (o) {
      order = o;
      var first = String(o.runner_name || 'Your runner').split(' ')[0];
      run = { runner: { first_name: first }, store: { name: o.store_name || 'the store' }, rewards: {}, open: false };
      show('loading', false);
      each('.js-runner', function (n) { n.textContent = first; });
      $('head-title').textContent = o.store_name ? ('Your order from ' + o.store_name) : 'Your order';
      $('head-sub').textContent = 'Order #' + o.id;
      show('head', true);
      setupApp();
      req('/v1/auth/me', { auth: true }).then(function (u) { me = u; }).catch(function () {});
      goStatus();
    }).catch(function (e) {
      show('loading', false);
      if (e.status === 401) { location.href = '/account/?next=' + encodeURIComponent(location.pathname + location.search); return; }
      show('s-bad', true);
    });
  }
  if (!code && !orderMode) { show('loading', false); show('s-bad', true); return; }
  if (code) req('/v1/r/' + code + '?v=' + encodeURIComponent(vid)).then(function (d) {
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
    var saved = null;
    try { saved = JSON.parse(lsGet('rr_resume_' + code) || 'null'); } catch (e) { saved = null; }
    if (creditReturn) { try { history.replaceState(null, '', location.pathname + '?c=' + code); } catch (e) {} }
    if (saved && token && d.open) { resumeCheckout(saved); return; }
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

  // Build 148: last time's tip, "if it costs more" and pay method.
  function applyPrefs() {
    if ([0, 10, 15, 20].indexOf(Number(prefs.tip)) >= 0) {
      tip = Number(prefs.tip);
      each('#tips button', function (x) { var on = Number(x.getAttribute('data-t')) === tip; x.classList.toggle('on', on); x.setAttribute('aria-pressed', on ? 'true' : 'false'); });
    }
    if ([0, 5, 10].indexOf(Number(prefs.room)) >= 0) {
      overOk = Number(prefs.room);
      each('#room button', function (x) { var on = Number(x.getAttribute('data-o')) === overOk; x.classList.toggle('on', on); x.setAttribute('aria-pressed', on ? 'true' : 'false'); });
    }
    if (['direct', 'card', 'crypto'].indexOf(prefs.pay) >= 0) payChoice = prefs.pay;
  }
  applyPrefs();

  // ── 1. Pick items and tip ─────────────────────────────────────────────────
  function renderItems() {
    var box = clear($('items'));
    renderWriteIns();
    if (!run.items.length) { show('items-empty', true); return; }
    run.items.forEach(function (it) {
      var row = el('label', 'item');
      var cb = document.createElement('input'); cb.type = 'checkbox'; cb.checked = !!chosen[it.id];
      var ni = el('input', 'note-in'); ni.type = 'text'; ni.maxLength = 140;
      ni.placeholder = 'How do you want it? e.g. oat milk, no ice (optional)';
      ni.setAttribute('aria-label', 'How you want ' + it.name);
      ni.value = notes[it.id] || '';
      ni.classList.toggle('hidden', !cb.checked);
      ni.addEventListener('input', function () { notes[it.id] = ni.value; });
      cb.addEventListener('change', function () {
        if (cb.checked) chosen[it.id] = it; else delete chosen[it.id];
        ni.classList.toggle('hidden', !cb.checked);
        if (cb.checked) ni.focus();
        if (!started) { started = true; ev('checkout_start'); }
        requote();
      });
      var n = el('span', 'n', it.name);
      if (it.is_estimate) { n.appendChild(document.createElement('br')); n.appendChild(el('span', 'est', 'Price is an estimate')); }
      row.appendChild(cb); row.appendChild(n); row.appendChild(el('span', 'p', money(it.price)));
      box.appendChild(row); box.appendChild(ni);
    });
  }
  each('#tips button', function (b) {
    b.addEventListener('click', function () {
      tip = Number(b.getAttribute('data-t')); savePref('tip', tip);
      each('#tips button', function (x) { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); });
      requote();
    });
  });
  function ids() { return Object.keys(chosen).map(Number); }
  function itemNotes() { return ids().map(function (i) { var v = (notes[i] || '').replace(/\s+/g, ' ').trim(); return v ? v.slice(0, 140) : null; }); }
  // Typed-in items (not on the menu): name + a guess at the price.
  function renderWriteIns() {
    var box = clear($('wi-list'));
    writeIns.forEach(function (w, i) {
      var row = el('div', 'wi');
      var n = el('span', 'n', w.name); n.appendChild(el('small', '', 'Typed in \u00b7 about ' + money(w.price) + (w.note ? ' \u00b7 ' + w.note : '')));
      var x = el('button', '', '\u00d7'); x.type = 'button'; x.setAttribute('aria-label', 'Remove ' + w.name);
      x.addEventListener('click', function () { writeIns.splice(i, 1); renderWriteIns(); requote(); });
      row.appendChild(n); row.appendChild(x); box.appendChild(row);
    });
  }
  function addWriteIn() {
    var name = $('wi-name').value.replace(/\s+/g, ' ').trim(), price = Number($('wi-price').value);
    if (name.length < 2) { err('pick-err', 'Type the name of what you want, like \u201crotisserie chicken\u201d.'); return; }
    if (!(price > 0) || price > 200) { err('pick-err', 'Add your best guess at the price, so ' + runnerName() + ' knows what to expect.'); return; }
    if (writeIns.length >= 10) { err('pick-err', 'That\u2019s 10 typed-in items, the most for one order.'); return; }
    var wn = $('wi-note').value.replace(/\s+/g, ' ').trim().slice(0, 140);
    writeIns.push({ name: name.slice(0, 80), price: Math.round(price * 100) / 100, note: wn || null });
    $('wi-name').value = ''; $('wi-price').value = ''; $('wi-note').value = ''; err('pick-err', ''); show('wi-hint', false); estFor = ''; autoPrice = false;
    if (!started) { started = true; ev('checkout_start'); }
    renderWriteIns(); requote();
  }
  $('wi-btn').addEventListener('click', addWriteIn);
  // Jan 1 2027: an estimate for this store fills in as they type the name.
  var estTimer = null, estFor = '', autoPrice = false;
  $('wi-name').addEventListener('input', function () {
    clearTimeout(estTimer);
    var name = $('wi-name').value.replace(/\s+/g, ' ').trim();
    if (name.length < 3) { show('wi-hint', false); return; }
    estTimer = setTimeout(function () {
      if (name === estFor) return;
      estFor = name;
      $('wi-hint').textContent = 'Looking up a price\u2026'; show('wi-hint', true);
      req('/v1/r/' + encodeURIComponent(code) + '/estimate', { method: 'POST', body: { names: [name] } }).then(function (d) {
        if ($('wi-name').value.replace(/\s+/g, ' ').trim() !== name) return;
        var it = (d.items || [])[0];
        if (it && it.price) {
          if (!$('wi-price').value || autoPrice) { $('wi-price').value = Number(it.price).toFixed(2); autoPrice = true; }
          $('wi-hint').textContent = (it.source === 'menu' ? 'On ' + run.store.name + '\u2019s menu at ' : 'Estimated ') + money(it.price) +
            (it.source === 'menu' ? '.' : ' at ' + run.store.name + '. Change it if you know better. ' + runnerName() + ' enters the real price.');
        } else {
          $('wi-hint').textContent = 'No estimate for that one. Add your best guess.';
        }
      }).catch(function () { show('wi-hint', false); });
    }, 700);
  });
  $('wi-price').addEventListener('input', function () { autoPrice = false; });
  $('wi-price').addEventListener('keydown', function (e) { if (e.key === 'Enter') addWriteIn(); });
  function picks() { return ids().length + writeIns.length; }
  each('#room button', function (b) {
    b.addEventListener('click', function () {
      overOk = Number(b.getAttribute('data-o')); savePref('room', overOk);
      each('#room button', function (x) { var on = x === b; x.classList.toggle('on', on); x.setAttribute('aria-pressed', on ? 'true' : 'false'); });
    });
  });
  function requote() {
    var list = ids();
    var btn = $('to-account');
    if (!picks()) {
      quote = null; show('quote', false); btn.disabled = true; btn.textContent = 'Choose items to continue'; return Promise.resolve();
    }
    var mySeq = ++quoteSeq;
    btn.disabled = true;
    return req('/v1/price/quote', { method: 'POST', body: { store_id: run.store.id, item_ids: list, write_ins: writeIns, tip_percent: tip } })
      .then(function (q) {
        if (mySeq !== quoteSeq) return;
        // An older server ignores typed-in items; never let one be dropped silently.
        if (writeIns.length && !(q.items || []).some(function (i) { return i.id < 0; })) {
          writeIns = []; renderWriteIns();
          err('pick-err', 'Typing in items isn\u2019t switched on yet. Pick from the menu, or text ' + runnerName() + ' what you want.');
          return requote();
        }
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
      $('pw-hint').textContent = mode === 'new' ? '(optional: skip it and you stay signed in on this phone)' : '';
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
      if (mode === 'new' && pw && pw.length < 8) { err('acct-err', 'Passwords need 8 or more characters, or leave it blank for now.'); return; }
      if (mode !== 'new' && !pw) { err('acct-err', 'Enter your password.'); return; }
      // Build 148: new here? Name and email are enough; a password can wait.
      signIn = (mode === 'new'
        ? (pw ? req('/v1/auth/register', { method: 'POST', body: { email: email, password: pw, display_name: name } })
              : req('/v1/auth/quick', { method: 'POST', body: { email: email, display_name: name } }))
        : req('/v1/auth/login', { method: 'POST', body: { email: email, password: pw } }))
        .then(function (t) {
          token = t.access_token; lsSet('rr_web_token', token);
          return req('/v1/auth/me', { auth: true });
        })
        .then(function (u) { me = u; })
        .catch(function (e) {
          // Older server without quick sign-up: ask for a password instead.
          if (e.status === 404 && !$('pw').value) throw new Error('Choose a password of 8 or more characters to continue.');
          if (e.status === 409) {
            var have = document.querySelector('#mode button[data-m="have"]'); if (have) have.click();
            throw new Error('That email already has a RetailRun account. Enter your password to sign in.');
          }
          throw e;
        });
    }
    btn.disabled = true; btn.textContent = 'One moment…';
    signIn
      .then(function () {
        return req('/v1/r/' + code + '/claim', { method: 'POST', auth: true,
          body: { visitor_id: vid, connect: $('connect').checked } });
      })
      .then(function () { return chooseMethod(); })
      .catch(function (e) { err('acct-err', e.message); })
      .then(function () { btn.disabled = false; btn.textContent = 'Continue to payment'; });
  });

  // ── 2b. Pay the runner directly, or by card ──────────────────────────────
  function directOk() { return runDirect && runDirect.accepts_direct && !runDirect.blocked && apps().length > 0; }
  function cryptoOk() { return runDirect && runDirect.accepts_crypto; }
  function apps() {
    return ((runDirect && runDirect.app_labels) || (runDirect && runDirect.apps || []).map(function (m) { return { method: m, label: LABELS[m] || m }; }))
      .filter(function (a) { return !(isAndroid && a.method === 'apple_cash'); });
  }
  function chooseMethod() {
    return req('/v1/runs/' + run.announcement_id + '/direct', { auth: true }).then(function (d) {
      runDirect = d;
      if (!directOk() && !cryptoOk()) { payChoice = 'card'; return createOrder(); }
      if (payChoice === 'direct' && !directOk()) payChoice = cryptoOk() ? 'crypto' : 'card';
      if (payChoice === 'crypto' && !cryptoOk()) payChoice = directOk() ? 'direct' : 'card';
      show('s-account', false); show('s-method', true); window.scrollTo(0, 0);
      renderMethod();
    }, function () { payChoice = 'card'; return createOrder(); });
  }
  function credit() { return (runDirect && runDirect.credit && runDirect.credit.balance) || 0; }
  function fee() { return (quote && quote.service_fee) || 0; }
  function renderMethod() {
    show('opt-direct', directOk()); show('opt-crypto', cryptoOk());
    $('opt-direct-sub').textContent = 'With ' + apps().map(function (a) { return a.label; }).join(', ') + '. No card fee. RetailRun\u2019s ' + money(fee()) +
      ' fee comes from your credit (you have ' + money(credit()) + ').';
    $('opt-crypto-sub').textContent = 'Once ' + runnerName() + ' buys your items, send the final amount in USDC from your Ronin wallet. No card fee.';
    $('opt-crypto').setAttribute('aria-pressed', payChoice === 'crypto' ? 'true' : 'false');
    var cardTotal = quote ? quote.total : 0;
    $('opt-card-sub').textContent = money(cardTotal) + ' total, including card processing. Charged only once ' + runnerName() + ' buys your items.';
    $('opt-direct').setAttribute('aria-pressed', payChoice === 'direct' ? 'true' : 'false');
    $('opt-card').setAttribute('aria-pressed', payChoice === 'card' ? 'true' : 'false');
    var box = clear($('m-summary'));
    if ((payChoice === 'direct' || payChoice === 'crypto') && quote) {
      var toRunner = Math.round(((quote.subtotal || 0) + (quote.tax_amount || 0) + (quote.tip_amount || 0)) * 100) / 100;
      function line(k, v, cls) { var r = el('div', 'row' + (cls ? ' ' + cls : '')); r.appendChild(el('span', '', k)); r.appendChild(el('span', '', v)); box.appendChild(r); }
      line('Items', money(quote.subtotal)); line('Estimated sales tax', money(quote.tax_amount));
      line('Tip for ' + runnerName(), money(quote.tip_amount));
      if (payChoice === 'direct') {
        line('RetailRun fee, from your credit', money(fee()));
        line('You pay ' + runnerName() + ' (about)', money(toRunner), 'total');
      } else {
        line('RetailRun fee, in USDC', money(fee()));
        line('You send in USDC (about)', money(toRunner + fee()), 'total');
      }
      box.appendChild(el('p', 'muted small', 'You pay the final amount after ' + runnerName() + ' buys your items, so anything they can\u2019t get comes off.'));
    } else if (quote) { renderQuote(box, quote); }
    var short = payChoice === 'direct' && credit() + 1e-9 < fee();
    show('credit-box', short);
    if (short) $('credit-msg').textContent = 'You need ' + money(fee()) + ' of credit to pay ' + runnerName() + ' directly. Add some and you\u2019ll come right back here.';
    var go = $('m-go');
    go.disabled = short;
    go.textContent = short ? 'Add credit above, or pay another way' : (payChoice === 'card' ? 'Continue to card' : 'Place order');
    err('m-err', '');
  }
  $('opt-direct').addEventListener('click', function () { payChoice = 'direct'; savePref('pay', 'direct'); renderMethod(); });
  $('opt-card').addEventListener('click', function () { payChoice = 'card'; savePref('pay', 'card'); renderMethod(); });
  $('opt-crypto').addEventListener('click', function () { payChoice = 'crypto'; savePref('pay', 'crypto'); renderMethod(); });
  $('back-acct').addEventListener('click', function () { show('s-method', false); show('s-account', true); });
  each('#credit-box .amts button', function (b) {
    b.addEventListener('click', function () {
      var amt = Number(b.getAttribute('data-a'));
      each('#credit-box .amts button', function (x) { x.disabled = true; });
      lsSet('rr_resume_' + code, JSON.stringify({ ids: ids(), notes: notes, wi: writeIns, tip: tip, room: overOk, choice: 'direct', at: Date.now() }));
      ev('credit_start');
      req('/v1/credit/checkout', { method: 'POST', auth: true, body: { amount_dollars: amt, return_code: code } })
        .then(function (d) { location.href = d.checkout_url; })
        .catch(function (e) { err('m-err', e.message); each('#credit-box .amts button', function (x) { x.disabled = false; }); });
    });
  });
  $('m-go').addEventListener('click', function () {
    var b = $('m-go'); b.disabled = true; err('m-err', '');
    var p = payChoice === 'direct' ? createDirectOrder('direct') : payChoice === 'crypto' ? createDirectOrder('crypto') : createOrder();
    p.catch(function (e) {
      err('m-err', e.message);
      if (e.status === 402) req('/v1/runs/' + run.announcement_id + '/direct', { auth: true }).then(function (d) { runDirect = d; renderMethod(); });
    }).then(function () { b.disabled = false; });
  });
  function createDirectOrder(method) {
    return req('/v1/orders', { method: 'POST', auth: true, body: {
      store_id: run.store.id, item_ids: ids(), item_notes: itemNotes(), write_ins: writeIns, requester_id: me.id,
      announcement_id: run.announcement_id, tip_percent: tip, over_ok: overOk, pay_method: method || 'direct' } })
      .then(function (o) {
        order = o; lsSet('rr_order_' + code, o.id); lsSet('rr_resume_' + code, null);
        ev('order_placed', o.id);
        goStatus();
      });
  }
  // Back from Stripe's credit page: add the credit, put the order back as it was.
  function resumeCheckout(saved) {
    lsSet('rr_resume_' + code, null);
    if (!saved || Date.now() - (saved.at || 0) > 3 * 3600 * 1000) { renderItems(); show('s-pick', true); return; }
    (saved.ids || []).forEach(function (i) { run.items.forEach(function (it) { if (it.id === i) chosen[it.id] = it; }); });
    writeIns = (saved.wi || []).slice(0, 10);
    notes = saved.notes || {};
    if (saved.room != null) {
      overOk = Number(saved.room);
      each('#room button', function (x) { var on = Number(x.getAttribute('data-o')) === overOk; x.classList.toggle('on', on); x.setAttribute('aria-pressed', on ? 'true' : 'false'); });
    }
    tip = Number(saved.tip) || tip; started = true;
    each('#tips button', function (x) { var on = Number(x.getAttribute('data-t')) === tip; x.classList.toggle('on', on); x.setAttribute('aria-pressed', on ? 'true' : 'false'); });
    renderItems();
    var added = /^cs_/.test(creditReturn)
      ? req('/v1/credit/checkout/confirm', { method: 'POST', auth: true, body: { session_id: creditReturn } }).catch(function () { return null; })
      : Promise.resolve(null);
    Promise.all([added, req('/v1/auth/me', { auth: true }), requote()]).then(function (res) {
      me = res[1]; payChoice = saved.choice || 'direct';
      if (!picks() || !quote) { show('s-pick', true); return; }
      return chooseMethod().then(function () {
        if (res[0] && res[0].paid) { $('credit-msg').textContent = ''; }
        if (res[0] && !res[0].paid) err('m-err', 'Stripe hasn\u2019t confirmed your credit yet. Give it a moment and tap Place order again.');
        if (creditReturn === 'cancelled') err('m-err', 'No credit was added. You can add some, or pay by card.');
      });
    }).catch(function () { token = null; lsSet('rr_web_token', null); show('s-pick', true); });
  }

  // ── 3. Order and pay ──────────────────────────────────────────────────────
  function createOrder() {
    return req('/v1/orders', { method: 'POST', auth: true, body: {
      store_id: run.store.id, item_ids: ids(), item_notes: itemNotes(), write_ins: writeIns, requester_id: me.id,
      announcement_id: run.announcement_id, tip_percent: tip, over_ok: overOk, pay_method: 'card' } })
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
          show('s-account', false); show('s-method', false); show('s-pay', true); window.scrollTo(0, 0);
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
  $('setpw-btn').addEventListener('click', function () {
    var pw = $('setpw-in').value; err('setpw-err', '');
    if (pw.length < 8) { err('setpw-err', 'Use 8 or more characters.'); return; }
    $('setpw-btn').disabled = true;
    req('/v1/auth/set-password', { method: 'POST', auth: true, body: { new_password: pw } }).then(function (d) {
      if (d.access_token) { token = d.access_token; lsSet('rr_web_token', token); }
      if (me) me.password_set = true;
      $('setpw-in').value = '';
      $('setpw-done').textContent = 'Saved. Sign in with ' + ((me && me.email) || 'your email') + ' and this password anywhere.';
      show('setpw-done', true); show('setpw-in', false); show('setpw-btn', false);
    }).catch(function (e) { err('setpw-err', e.message); }).then(function () { $('setpw-btn').disabled = false; });
  });
  function goStatus() {
    ['s-pick', 's-account', 's-method', 's-pay', 's-closed'].forEach(function (s) { show(s, false); });
    show('s-status', true); show('s-app', !orderMode);
    $('head-eyebrow').textContent = 'Your order';
    renderStatus();
    clearInterval(pollTimer);
    pollTimer = setInterval(function () {
      req('/v1/orders/' + order.id, { auth: true }).then(function (o) { order = o; renderStatus(); }).catch(function () {});
    }, 12000);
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
    var direct = order.pay_method === 'direct';
    if (direct) {
      subs.requested = 'When ' + who + ' buys your items, you\u2019ll pay them right here with the final amount.';
      subs.accepted = subs.requested;
      subs.purchased = 'Pay ' + who + ' below, then tell them how you paid.';
      subs.delivered = 'Got it? Confirm below so you both earn Run Points.';
      subs.cancelled = 'Nothing to pay. RetailRun\u2019s fee went back to your credit.';
    }
    var crypto = order.pay_method === 'crypto', cPaid = order.payment_status === 'crypto_paid';
    if (crypto) {
      subs.requested = 'When ' + who + ' buys your items, you\u2019ll pay the final amount in USDC right here.';
      subs.accepted = subs.requested;
      subs.purchased = cPaid ? 'Paid in USDC. ' + who + ' is on the way.' : 'Pay ' + who + ' in USDC below.';
      subs.delivered = cPaid ? 'Got it? Confirm below so you both earn Run Points.' : 'Pay in USDC below, then confirm you got it.';
    }
    show('setpw', !!(me && me.password_set === false) && !$('setpw-done').textContent);
    // Jan 1 2027: the runner tapped "I'm here".
    var here = s === 'purchased' && order.runner_here_at && (Date.now() - new Date(order.runner_here_at).getTime() < 30 * 60 * 1000);
    if (here) { titles.purchased = who + ' is outside'; subs.purchased = 'Head out to meet them. They have your order.' + (direct || crypto ? ' ' + subs.purchased : ''); }
    $('st-title').classList.toggle('here', !!here);
    $('st-title').textContent = titles[s] || 'Your order';
    $('st-sub').textContent = subs[s] || '';
    var waiting = order.approval_status === 'pending' && s === 'accepted';
    if (waiting) $('st-sub').textContent = who + ' needs your OK on the new total.';
    renderApproval(waiting);
    var ch = order.price_changes || [];
    show('st-changes', ch.length > 0 && ['purchased', 'delivered', 'completed'].indexOf(s) >= 0);
    var chl = clear($('ch-lines'));
    ch.forEach(function (c) {
      chl.appendChild(el('li', '', c.missing ? c.name + ': not available, not charged'
        : c.name + ': ' + (c.write_in ? 'estimated ' : '') + money(c.estimate) + ' \u2192 paid ' + money(c.paid)));
    });
    var cStep = crypto && !cPaid && (s === 'purchased' || s === 'delivered');
    show('st-crypto', cStep && !!cpInfo);
    if (cStep && !cpInfo) loadCrypto();
    var payStep = direct && (s === 'purchased' || s === 'delivered');
    show('st-direct', payStep && !!dpInfo);
    if (payStep) loadDirect();
    var ul = clear($('st-steps')), idx = -1;
    STEPS.forEach(function (st, i) { if (st[0] === s) idx = i; });
    if (s !== 'cancelled') STEPS.forEach(function (st, i) {
      var li = el('li', i < idx || s === 'completed' ? 'done' : (i === idx ? 'now' : ''));
      li.appendChild(el('span', 'd')); li.appendChild(el('span', '', st[1])); ul.appendChild(li);
    });
    show('st-confirm', s === 'delivered' && (!direct || (dpInfo && dpInfo.pay_status === 'received')) && (!crypto || cPaid));
    show('st-cancel', s === 'requested' || s === 'accepted');
    var locDone = lsGet('rr_loc_' + order.id);
    show('st-loc', !locDone && ['requested', 'accepted', 'purchased'].indexOf(s) >= 0);
    if (s === 'completed' || s === 'cancelled') { clearInterval(pollTimer); lsSet('rr_order_' + code, null); }
  }
  $('st-confirm').addEventListener('click', function () {
    var b = $('st-confirm'); b.disabled = true; err('st-err', '');
    // Where you are when you confirm shows you met your runner, which is how
    // runs earn Run Points. If location is off, the order still completes.
    here().then(function (p) {
      var body = { actor_id: order.requester_id };
      if (p) { body.lat = p.lat; body.lng = p.lng; }
      return req('/v1/orders/' + order.id + '/complete', { method: 'POST', auth: true, body: body });
    })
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

  function here() {
    return new Promise(function (resolve) {
      if (!navigator.geolocation) return resolve(null);
      navigator.geolocation.getCurrentPosition(function (p) { resolve({ lat: p.coords.latitude, lng: p.coords.longitude }); },
        function () { resolve(null); }, { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 });
    });
  }
  var dpBusy = false;
  function loadDirect() {
    if (dpBusy) return; dpBusy = true;
    req('/v1/orders/' + order.id + '/direct', { auth: true })
      .then(function (d) {
        var first = !dpInfo; dpInfo = d; renderDirect();
        if (first || d.pay_status === 'received') { show('st-direct', true); show('st-confirm', order.status === 'delivered' && d.pay_status === 'received'); }
      })
      .catch(function () {}).then(function () { dpBusy = false; });
  }
  function renderDirect() {
    var d = dpInfo, who = runnerName();
    $('dp-due').textContent = money(d.amount_due);
    var opts = (d.options || []).filter(function (o) { return !(isAndroid && o.method === 'apple_cash'); });
    var box = clear($('dp-opts')), hows = [];
    opts.forEach(function (o) {
      var r = el('div', 'payrow'), w = el('div', 'who');
      w.appendChild(el('b', '', o.label)); w.appendChild(el('span', '', o.display));
      r.appendChild(w);
      if (o.url && /^(https:|sms:)/.test(o.url)) {
        var a = el('a', '', 'Open ' + o.label); a.href = o.url; a.target = '_blank'; a.rel = 'noopener';
        r.appendChild(a);
      } else if (o.copy) {
        var cbtn = el('button', '', 'Copy'); cbtn.type = 'button';
        cbtn.addEventListener('click', function () {
          try { navigator.clipboard.writeText(o.copy); cbtn.textContent = 'Copied'; } catch (e) { cbtn.textContent = o.copy; }
        });
        r.appendChild(cbtn);
      }
      if (o.how) hows.push(o.how);
      box.appendChild(r);
    });
    $('dp-how').textContent = hows.join(' ');
    var paid = clear($('dp-paid'));
    opts.forEach(function (o) {
      var b = el('button', '', o.label); b.type = 'button';
      b.addEventListener('click', function () {
        b.disabled = true;
        req('/v1/orders/' + order.id + '/direct/paid', { method: 'POST', auth: true, body: { method: o.method } })
          .then(function () { dpInfo.pay_status = 'sent'; dpInfo.pay_via = o.method; renderDirect(); })
          .catch(function (e) { err('st-err', e.message); b.disabled = false; });
      });
      paid.appendChild(b);
    });
    var st = d.pay_status, state = $('dp-state'), msg = '';
    if (st === 'sent') msg = d.pay_via === 'cash' ? 'You\u2019ll pay ' + who + ' in cash at drop-off. They tap Got it once they have it.'
      : 'You said you paid with ' + (d.pay_via_label || LABELS[d.pay_via] || 'your app') + '. Waiting for ' + who + ' to confirm they got it.';
    else if (st === 'received') msg = who + ' got your payment. Thanks!';
    else if (st === 'disputed') msg = who + ' says the payment hasn\u2019t arrived. Check with them, or email support@retailrun.app.';
    state.textContent = msg; state.className = 'small' + (st === 'received' ? ' ok' : '') + (msg ? '' : ' hidden');
    var open = st !== 'sent' && st !== 'received';
    show('dp-opts', open); show('dp-mark', open); show('dp-how', open && hows.length > 0);
    show('dp-due', st !== 'received');
  }

  // ── Approve a higher total (Jan 1 2027) ───────────────────────────────────
  function renderApproval(on) {
    show('st-approve', on);
    if (!on) { show('ap-pay', false); return; }
    var who = runnerName();
    $('ap-msg').textContent = who + ' says your order comes to ' + money(order.approval_total) + '. You said OK up to ' + money(order.price_limit) + '.';
    var ul = clear($('ap-lines'));
    (order.approval_changes || []).forEach(function (l) { ul.appendChild(el('li', '', l)); });
    $('ap-yes').textContent = 'Approve ' + money(order.approval_total);
  }
  function afterApproval(o) { order = o; show('ap-pay', false); show('ap-btns', true); renderStatus(); }
  $('ap-yes').addEventListener('click', function () {
    var b = $('ap-yes'); b.disabled = true; err('st-err', '');
    req('/v1/orders/' + order.id + '/approval/approve', { method: 'POST', auth: true }).then(function (r) {
      if (!r.needs_card) return afterApproval(r.order);
      // Card: a new hold for the new total, confirmed here.
      return req('/v1/payments/config').then(function (cfg) {
        if (!cfg || !cfg.publishable_key || !window.Stripe) throw new Error('Card payments aren\u2019t available right now.');
        apStripe = window.Stripe(cfg.publishable_key);
        apElements = apStripe.elements({ clientSecret: r.client_secret, appearance: { theme: 'night',
          variables: { colorPrimary: '#99d63a', colorBackground: '#171722', colorText: '#F5F7FB', borderRadius: '12px' } } });
        clear($('ap-pay-el'));
        apElements.create('payment', { layout: 'tabs' }).mount('#ap-pay-el');
        $('ap-card').textContent = 'Hold ' + money(r.amount) + ' on my card';
        show('ap-btns', false); show('ap-pay', true);
      });
    }).catch(function (e) { err('st-err', e.message); }).then(function () { b.disabled = false; });
  });
  $('ap-card').addEventListener('click', function () {
    var b = $('ap-card'); if (!apStripe || !apElements) return;
    b.disabled = true; err('st-err', '');
    apStripe.confirmPayment({ elements: apElements, redirect: 'if_required', confirmParams: { return_url: location.href.split('#')[0] } })
      .then(function (res) {
        if (res.error) throw new Error(res.error.message || 'Your card was not accepted.');
        return req('/v1/orders/' + order.id + '/approval/card-confirmed', { method: 'POST', auth: true });
      })
      .then(afterApproval)
      .catch(function (e) { err('st-err', e.message); })
      .then(function () { b.disabled = false; });
  });
  $('ap-no').addEventListener('click', function () {
    var b = $('ap-no'); b.disabled = true;
    req('/v1/orders/' + order.id + '/approval/decline', { method: 'POST', auth: true }).then(afterApproval)
      .catch(function (e) { err('st-err', e.message); }).then(function () { b.disabled = false; });
  });

  // ── Pay in USDC (Ronin) ───────────────────────────────────────────────────
  // Inside the Ronin Wallet app's browser (or with its desktop extension) the
  // page can ask the wallet to send both payments. Anywhere else, the person
  // sends them from their wallet and pastes the two transaction hashes.
  function wallet() {
    if (window.ronin && window.ronin.provider && window.ronin.provider.request) return window.ronin.provider;
    if (window.ethereum && window.ethereum.request) return window.ethereum;
    return null;
  }
  function shortAddr(a) { return a ? a.slice(0, 8) + '\u2026' + a.slice(-6) : ''; }
  function usd(v) { return Number(v || 0).toFixed(2) + ' USDC'; }
  // Jan 1 2027: pay in USDC, RON or ETH (whatever's live), through RetailRunPay
  // in one step when it's switched on, the same way the app does.
  var cpToken = null, cpTokens = null;
  function loadTokens() {
    if (cpTokens) return Promise.resolve(cpTokens);
    return req('/v1/orders/crypto/tokens').then(function (l) {
      cpTokens = (l || []).filter(function (t) { return t.enabled && t.symbol !== 'RUN'; });
      if (!cpTokens.length) cpTokens = [{ symbol: 'USDC', name: 'USD Coin' }];
      var saved = prefs.cpToken;
      cpToken = cpTokens.some(function (t) { return t.symbol === saved; }) ? saved
        : (cpTokens.some(function (t) { return t.symbol === 'USDC'; }) ? 'USDC' : cpTokens[0].symbol);
      var box = clear($('cp-tokens'));
      cpTokens.forEach(function (t) {
        var b = el('button', '', t.symbol); b.type = 'button'; b.setAttribute('data-t', t.symbol);
        b.addEventListener('click', function () {
          if (cpToken === t.symbol) return;
          cpToken = t.symbol; savePref('cpToken', cpToken); markTokens(); cpInfo = null; loadCrypto();
        });
        box.appendChild(b);
      });
      markTokens();
      show('cp-tokens', cpTokens.length > 1);
      return cpTokens;
    }).catch(function () { cpTokens = [{ symbol: 'USDC' }]; cpToken = 'USDC'; return cpTokens; });
  }
  function markTokens() {
    each('#cp-tokens button', function (x) { var on = x.getAttribute('data-t') === cpToken; x.classList.toggle('on', on); x.setAttribute('aria-pressed', on ? 'true' : 'false'); });
  }
  function fmtUnits(units, dec) {
    var s = BigInt(units).toString().padStart(dec + 1, '0');
    var whole = s.slice(0, s.length - dec), frac = s.slice(s.length - dec).replace(/0+$/, '').slice(0, 6);
    return whole + (frac ? '.' + frac : '');
  }
  function loadCrypto() {
    return loadTokens().then(function () {
      return req('/v1/orders/' + order.id + '/crypto-quote?token=' + encodeURIComponent(cpToken || 'USDC'), { auth: true });
    }).then(function (q) {
      cpInfo = q; renderCrypto(); show('st-crypto', true); return q;
    }).catch(function (e) { err('st-err', e.message); });
  }
  function feeOnly() { return order.payment_status === 'crypto_fee_due'; }
  function renderCrypto() {
    var q = cpInfo, who = runnerName();
    var units = feeOnly() ? BigInt(q.fee_units) : BigInt(q.runner_units) + BigInt(q.fee_units || 0);
    $('cp-due').textContent = usd(feeOnly() ? q.fee_usd : q.total_usd) +
      (q.token !== 'USDC' ? ' \u00b7 ' + fmtUnits(units, q.decimals) + ' ' + q.token : '');
    $('cp-wallet').textContent = 'Pay ' + q.token + ' with Ronin Wallet';
    var box = clear($('cp-legs'));
    function leg(label, amt, addr, u) {
      var r = el('div', 'payrow'), w = el('div', 'who');
      var shown = q.token === 'USDC' ? usd(amt) : fmtUnits(BigInt(u), q.decimals) + ' ' + q.token + ' (' + usd(amt) + ')';
      w.appendChild(el('b', '', label + ': ' + shown)); w.appendChild(el('span', '', addr));
      var b = el('button', '', 'Copy'); b.type = 'button';
      b.addEventListener('click', function () { try { navigator.clipboard.writeText(addr); b.textContent = 'Copied'; } catch (e) { b.textContent = shortAddr(addr); } });
      r.appendChild(w); r.appendChild(b); box.appendChild(r);
    }
    if (!feeOnly()) leg('To ' + who, q.runner_usd, q.runner_wallet, q.runner_units);
    if (Number(q.fee_units) > 0) leg('To RetailRun (fee)', q.fee_usd, q.fee_wallet, q.fee_units);
    show('cp-wallet', !!wallet());
    $('cp-manual').querySelector('p:nth-of-type(2)').textContent = (q.splitter && !feeOnly())
      ? 'Or pay from another device: send both amounts yourself from your Ronin wallet, then paste each transaction hash:'
      : 'Or send both amounts yourself from your Ronin wallet, then paste each transaction hash:';
    show('cp-manual', true);
    show('cp-tx1', !feeOnly());
    $('cp-tx2').placeholder = 'Transaction to RetailRun (0x\u2026)';
  }
  function hex64(v) { var h = v.replace(/^0x/, ''); return ('0'.repeat(64) + h).slice(-64); }
  function transferTx(from, q, to, units) {
    if (q.token_address) {
      return { from: from, to: q.token_address, value: '0x0',
        data: '0xa9059cbb' + hex64(to.toLowerCase()) + hex64(BigInt(units).toString(16)) };
    }
    return { from: from, to: to, value: '0x' + BigInt(units).toString(16) };
  }
  function cState(msg, ok) { var n = $('cp-state'); n.textContent = msg || ''; n.className = 'small' + (ok ? ' ok' : '') + (msg ? '' : ' hidden'); }
  function reportCrypto(runnerTx, feeTx, tries, payTx) {
    var q = cpInfo;
    var body = { token: q.token, quote_blob: q.quote_blob, quote_sig: q.quote_sig };
    if (payTx) body.pay_tx = payTx; else { body.runner_tx = runnerTx || null; body.fee_tx = feeTx || null; }
    return req('/v1/orders/' + order.id + '/crypto-paid', { method: 'POST', auth: true, body: body })
      .then(function (o) { order = o; cState('Paid in ' + q.token + '. Thanks!', true); cpInfo = null; renderStatus(); })
      .catch(function (e) {
        if (/confirming/i.test(e.message) && (tries || 0) < 15) {
          cState('Confirming on the Ronin network\u2026');
          return new Promise(function (r) { setTimeout(r, 4000); }).then(function () { return reportCrypto(runnerTx, feeTx, (tries || 0) + 1, payTx); });
        }
        throw e;
      });
  }
  // RetailRunPay: one transaction pays the fee to RetailRun and the rest to the
  // runner, or neither. Selectors match the app (and the contract's tests).
  function payNativeTx(from, q) {
    var total = BigInt(q.runner_units) + BigInt(q.fee_units || 0);
    return { from: from, to: q.splitter, value: '0x' + total.toString(16),
      data: '0xcc644b5c' + hex64(BigInt(order.id).toString(16)) + hex64(q.runner_wallet.toLowerCase())
        + hex64(BigInt(q.runner_units).toString(16)) + hex64((q.fee_wallet || '0x0').toLowerCase())
        + hex64(BigInt(q.fee_units || 0).toString(16)) };
  }
  function approveTx(from, q, units) {
    return { from: from, to: q.token_address, value: '0x0',
      data: '0x095ea7b3' + hex64(q.splitter.toLowerCase()) + hex64(BigInt(units).toString(16)) };
  }
  function payTokenTx(from, q) {
    return { from: from, to: q.splitter, value: '0x0',
      data: '0xdc618e3a' + hex64(BigInt(order.id).toString(16)) + hex64(q.token_address.toLowerCase())
        + hex64(q.runner_wallet.toLowerCase()) + hex64(BigInt(q.runner_units).toString(16))
        + hex64((q.fee_wallet || '0x0').toLowerCase()) + hex64(BigInt(q.fee_units || 0).toString(16)) };
  }
  function waitMined(p, tx, tries) {
    return p.request({ method: 'eth_getTransactionReceipt', params: [tx] }).then(function (r) {
      if (r && r.status != null) {
        if (String(r.status) === '0x0' || r.status === 0) throw new Error('Your wallet approval didn\u2019t go through. Try again.');
        return r;
      }
      if ((tries || 0) > 45) throw new Error('The network is slow to confirm. Tap Pay again in a minute; you won\u2019t be asked to approve twice.');
      return new Promise(function (res) { setTimeout(res, 2000); }).then(function () { return waitMined(p, tx, (tries || 0) + 1); });
    });
  }
  $('cp-wallet').addEventListener('click', function () {
    var b = $('cp-wallet'), p = wallet(); if (!p) return;
    b.disabled = true; err('st-err', '');
    var from, runnerTx = null, q;
    (cpInfo && cpInfo.expires_at * 1000 > Date.now() + 30000 ? Promise.resolve(cpInfo) : loadCrypto())
      .then(function (qq) { q = qq; return p.request({ method: 'eth_requestAccounts' }); })
      .then(function (acc) {
        from = acc && acc[0]; if (!from) throw new Error('Connect your Ronin wallet to pay.');
        return p.request({ method: 'eth_chainId' });
      })
      .then(function (cid) {
        var want = '0x' + Number(runDirect && runDirect.chain_id || 2020).toString(16);
        if (String(cid).toLowerCase() !== want) {
          return p.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: want }] });
        }
      })
      .then(function () {
        // One step through RetailRunPay when it's live (and the runner isn't already paid).
        if (q.splitter && !feeOnly()) {
          var total = BigInt(q.runner_units) + BigInt(q.fee_units || 0);
          var step = Promise.resolve();
          if (q.token_address) {
            var key = 'rr_approve_' + order.id + '_' + q.token, prior = lsGet(key);
            if (!(prior && BigInt(prior) >= total)) {
              cState('Step 1 of 2: in Ronin Wallet, allow RetailRunPay to use exactly ' + fmtUnits(total, q.decimals) + ' ' + q.token + '.');
              step = p.request({ method: 'eth_sendTransaction', params: [approveTx(from, q, total)] })
                .then(function (ax) { cState('Waiting for the network to confirm that\u2026'); return waitMined(p, ax); })
                .then(function () { lsSet(key, total.toString()); });
            }
          }
          return step.then(function () {
            cState((q.token_address ? 'Step 2 of 2: ' : '') + 'Confirm the payment in Ronin Wallet. It pays ' + runnerName() + ' and RetailRun\u2019s fee together.');
            return p.request({ method: 'eth_sendTransaction', params: [q.token_address ? payTokenTx(from, q) : payNativeTx(from, q)] });
          }).then(function (payTx) { cState('Checking your payment on the Ronin network\u2026'); return reportCrypto(null, null, 0, payTx); })
            .then(function () { return 'done'; });
        }
        if (feeOnly()) return null;
        cState('Approve the payment to ' + runnerName() + ' in Ronin Wallet.');
        return p.request({ method: 'eth_sendTransaction', params: [transferTx(from, q, q.runner_wallet, q.runner_units)] });
      })
      .then(function (tx) {
        if (tx === 'done') return 'done';
        runnerTx = tx;
        if (!(Number(q.fee_units) > 0)) return null;
        cState('Now approve RetailRun\u2019s fee.');
        return p.request({ method: 'eth_sendTransaction', params: [transferTx(from, q, q.fee_wallet, q.fee_units)] });
      })
      .then(function (feeTx) {
        if (feeTx === 'done') return;
        cState('Checking your payment on the Ronin network\u2026'); return reportCrypto(runnerTx, feeTx);
      })
      .catch(function (e) {
        var m = String((e && e.message) || e);
        cState('');
        err('st-err', /reject|denied|cancel/i.test(m) ? 'Payment cancelled in your wallet.' : m);
      })
      .then(function () { b.disabled = false; });
  });
  $('cp-submit').addEventListener('click', function () {
    var t1 = $('cp-tx1').value.trim(), t2 = $('cp-tx2').value.trim(), re = /^0x[0-9a-fA-F]{64}$/;
    if (!feeOnly() && !re.test(t1)) return err('st-err', 'Paste the transaction hash for the payment to ' + runnerName() + ' (starts with 0x, 66 characters).');
    if (cpInfo && Number(cpInfo.fee_units) > 0 && !re.test(t2)) return err('st-err', 'Paste the transaction hash for the RetailRun fee too.');
    err('st-err', ''); $('cp-submit').disabled = true;
    reportCrypto(feeOnly() ? null : t1, t2 || null).catch(function (e) { err('st-err', e.message); })
      .then(function () { $('cp-submit').disabled = false; });
  });
  $('cp-copylink').addEventListener('click', function () {
    try { navigator.clipboard.writeText(location.href); $('cp-copylink').textContent = 'Copied'; } catch (e) { $('cp-copylink').textContent = location.href; }
  });

  // ── Get the app ───────────────────────────────────────────────────────────
  function setupApp() {
    var r = run.rewards || {};
    $('perk-bonus').textContent = '+' + (r.app_bonus_points || 0);
    $('perk-req').textContent = '+' + (r.request_points || 0);
    if (r.first_request_points) $('perk-first').textContent = ', plus ' + r.first_request_points + ' on your first';
    if (!r.app_bonus_points) $('perk-bonus').parentNode.classList.add('hidden');
    if (isAndroid) {
      $('app-android').textContent = 'RetailRun for Android is on the way. Until then, order from your friends\u2019 links like this one, or run for your own people at retailrun.app/run. Your Run Points, orders and credit are all saved to your account.';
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
  if (orderMode) openOrderById();
})();
