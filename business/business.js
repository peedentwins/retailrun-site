// RetailRun for business: claim a store, set its menu, feature products,
// add budget, see results. Same API and sign-in as the app and /account.
(function () {
  'use strict';
  if (window.top !== window.self) { document.documentElement.style.display = 'none'; return; }
  var API = 'https://re-bb44750bd55f4f1ca9f14435a470b105.ecs.us-west-2.on.aws';
  var $ = function (id) { return document.getElementById(id); };
  function show(id, on) { $(id).classList.toggle('hidden', !on); }
  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, String(v)); } catch (e) {} }
  function el(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
  function clear(n) { while (n.firstChild) n.removeChild(n.firstChild); return n; }
  function msg(id, text) { var n = $(id); n.textContent = text || ''; n.classList.toggle('hidden', !text); }
  function money(v) { return '$' + Number(v || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  function num(v) { return Number(v || 0).toLocaleString(); }
  function when(iso) { return iso ? new Date(iso).toLocaleDateString() : ''; }
  var toastTimer = null;
  function toast(text, bad) {
    var t = $('toast'); t.textContent = text; t.className = 'toast' + (bad ? ' bad' : '');
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.className = 'toast hidden'; }, 4200);
  }

  document.body.classList.add('wide');
  var token = lsGet('rr_web_token');
  var data = null;          // /business/me
  var menus = {};           // store_id -> items
  var areaStore = null, claimStore = null;

  function req(path, opts) {
    opts = opts || {};
    var h = { 'Content-Type': 'application/json' };
    if (token) h.Authorization = 'Bearer ' + token;
    return fetch(API + path, { method: opts.method || 'GET', headers: h, body: opts.body ? JSON.stringify(opts.body) : undefined })
      .then(function (r) {
        return r.text().then(function (t) {
          var d = null; try { d = t ? JSON.parse(t) : null; } catch (e) {}
          if (!r.ok) {
            if (r.status === 401 && path.indexOf('/v1/auth/') !== 0) signOut();
            var m = d && typeof d.detail === 'string' ? d.detail
              : (r.status === 422 ? 'Please check what you entered.' : 'Something went wrong (' + r.status + '). Please try again.');
            var e2 = new Error(m); e2.status = r.status; throw e2;
          }
          return d;
        });
      });
  }

  function view(which) {
    ['loading', 'signin', 'setup', 'dash'].forEach(function (id) { show(id, id === which); });
    show('signout', which === 'dash' || which === 'setup');
  }
  function signOut() { token = null; data = null; lsSet('rr_web_token', null); view('signin'); }
  $('signout').addEventListener('click', signOut);

  // ── Sign in / create account ──────────────────────────────────────────────
  var creating = false;
  $('auth-switch').addEventListener('click', function () {
    creating = !creating;
    $('auth-title').textContent = creating ? 'Create your account' : 'Sign in';
    $('auth-sub').textContent = creating ? 'This is a normal RetailRun account. You can use it in the app too.' : 'Use your RetailRun email and password.';
    $('signin-btn').textContent = creating ? 'Create account' : 'Sign in';
    $('auth-switch').textContent = creating ? 'Already have an account? Sign in' : 'New to RetailRun? Create an account';
    $('password').setAttribute('autocomplete', creating ? 'new-password' : 'current-password');
    show('name-wrap', creating); msg('signin-err', '');
  });
  $('signin-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var email = $('email').value.trim(), pw = $('password').value, name = $('name').value.trim();
    if (!email || !pw) { msg('signin-err', 'Enter your email and password.'); return; }
    if (creating && !name) { msg('signin-err', 'Enter your name.'); return; }
    if (creating && pw.length < 8) { msg('signin-err', 'Use at least 8 characters for your password.'); return; }
    msg('signin-err', ''); var b = $('signin-btn'), label = b.textContent; b.disabled = true; b.textContent = 'One moment…';
    var call = creating
      ? req('/v1/auth/register', { method: 'POST', body: { email: email, password: pw, display_name: name } })
      : req('/v1/auth/login', { method: 'POST', body: { email: email, password: pw } });
    call.then(function (t) { token = t.access_token; lsSet('rr_web_token', token); $('password').value = ''; return load(); })
      .catch(function (err) { msg('signin-err', err.message); })
      .then(function () { b.disabled = false; b.textContent = label; });
  });

  // ── Setup ─────────────────────────────────────────────────────────────────
  $('setup-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var kind = (document.querySelector('input[name="kind"]:checked') || {}).value || 'store';
    var name = $('bname').value.trim();
    if (name.length < 2) { msg('setup-err', 'Enter your business name.'); return; }
    var b = $('setup-btn'); b.disabled = true;
    req('/v1/business/signup', { method: 'POST', body: { kind: kind, business_name: name, website: $('bsite').value.trim() || null, phone: $('bphone').value.trim() || null } })
      .then(function () { return load(kind === 'store' ? 'stores' : 'campaigns'); })
      .catch(function (err) { msg('setup-err', err.message); })
      .then(function () { b.disabled = false; });
  });

  // ── Load ──────────────────────────────────────────────────────────────────
  function load(tab) {
    view('loading');
    return req('/v1/business/me').then(function (d) {
      data = d;
      var p = d.prices || {};
      $('price-blurb').textContent = money(p.per_tap) + ' per tap or ' + money(p.per_1000_views) + ' per 1,000 views, from a budget you add by card. No contracts.';
      if (!d.advertiser) { view('setup'); return; }
      render();
      view('dash');
      openTab(tab || (location.hash || '').replace('#', ''));
      handleReturn();
    }).catch(function (e) { if (e.status !== 401) toast(e.message, true); signOut(); });
  }

  function statusPill(s) {
    var map = { active: ['Running', 'ok'], pending_review: ['In review', 'wait'], paused: ['Paused', ''],
      out_of_budget: ['Out of budget', 'wait'], rejected: ['Not approved', 'bad'], ended: ['Ended', ''],
      pending: ['In review', 'wait'], approved: ['Approved', 'ok'], revoked: ['Removed', 'bad'] };
    var m = map[s] || [s, ''];
    return el('span', 'pill ' + m[1], m[0]);
  }

  function render() {
    var a = data.advertiser, p = data.prices || {};
    var isStore = a.kind === 'store';
    $('biz-name').textContent = a.business_name;
    $('biz-sub').textContent = (isStore ? 'Store account' : 'Brand account') + ', signed in as ' + data.user.email;
    show('tab-stores', isStore);
    $('ov-balance').textContent = money(a.balance);
    $('ov-balance-note').textContent = a.balance > 0 ? 'Campaigns spend from this as people tap or view your products.' : 'Add budget so approved campaigns can start showing.';
    $('p-tap').textContent = money(p.per_tap); $('p-view').textContent = money(p.per_1000_views);
    $('c-tap-price').textContent = money(p.per_tap) + ' per tap'; $('c-view-price').textContent = money(p.per_1000_views) + ' per 1,000 views';
    $('t-amount').min = p.min_topup; $('t-amount').max = p.max_topup;
    var tv = 0, tt = 0, to = 0, ts = 0;
    data.campaigns.forEach(function (c) { tv += c.stats.views; tt += c.stats.taps; to += c.stats.orders_after_tap; ts += c.stats.spent; });
    $('k-views').textContent = num(tv); $('k-taps').textContent = num(tt); $('k-orders').textContent = num(to); $('k-spent').textContent = money(ts);
    renderTodo(); renderCamps(); renderCampForm(); renderClaims(); renderPayments();
  }

  function renderTodo() {
    var box = clear($('ov-todo')), n = 0;
    data.claims.filter(function (c) { return c.status === 'pending'; }).forEach(function (c) {
      n++; var r = el('div', 'row'); var t = el('div', 'n'); t.appendChild(el('b', null, 'Store claim: ' + (c.store ? c.store.name : ''))); t.appendChild(el('span', null, 'We\u2019re reviewing your proof.')); r.appendChild(t); r.appendChild(statusPill('pending')); box.appendChild(r);
    });
    data.campaigns.filter(function (c) { return c.status === 'pending_review' || c.status === 'out_of_budget'; }).forEach(function (c) {
      n++; var r = el('div', 'row'); var t = el('div', 'n'); t.appendChild(el('b', null, c.name));
      t.appendChild(el('span', null, c.status === 'pending_review' ? 'We\u2019re reviewing this campaign.' : 'Add budget to start it again.'));
      r.appendChild(t); r.appendChild(statusPill(c.status)); box.appendChild(r);
    });
    if (data.advertiser.kind === 'store' && !data.claims.some(function (c) { return c.status === 'approved' || c.status === 'pending'; })) {
      n++; var r = el('div', 'row'); var t = el('div', 'n'); t.appendChild(el('b', null, 'Claim your store')); t.appendChild(el('span', null, 'Needed before you can edit your menu or feature items.'));
      r.appendChild(t); var b = el('button', 'btn btn-ghost btn-sm', 'Claim'); b.type = 'button'; b.addEventListener('click', function () { openTab('stores', true); }); r.appendChild(b); box.appendChild(r);
    }
    if (!n) box.appendChild(el('p', 'small muted', 'Nothing right now.'));
  }

  function campRow(c, withActions) {
    var w = el('div', 'camp');
    var h = el('div', 'camp-h'); h.appendChild(el('b', null, c.name)); h.appendChild(statusPill(c.status)); w.appendChild(h);
    var where = (c.placements.indexOf('menu') >= 0 ? 'store menus' : '') + (c.placements.length > 1 ? ' and ' : '') + (c.placements.indexOf('ask') >= 0 ? 'Ask for something' : '');
    w.appendChild(el('p', 'camp-meta', c.product_name + ' on ' + where + (c.store ? ' at ' + c.store.name : '') + (c.area && !c.store ? ', ' + c.area.toLowerCase() : '') + '. Pays per ' + c.bill_on + '.'));
    if (c.review_note && (c.status === 'rejected' || c.status === 'pending_review')) w.appendChild(el('p', 'small err', c.review_note));
    var s = c.stats, m = el('div', 'mini');
    [['Views', num(s.views)], ['Taps', num(s.taps)], ['Tap rate', s.tap_rate + '%'], ['Orders after a tap', num(s.orders_after_tap)], ['Spent', money(s.spent) + ' of ' + money(s.budget)]].forEach(function (x) {
      var sp = el('span', null, x[0] + ' '); sp.appendChild(el('b', null, x[1])); m.appendChild(sp);
    });
    w.appendChild(m);
    if (s.budget > 0) { var bar = el('div', 'bar'); bar.style.marginTop = '8px'; var f = el('span'); f.style.width = Math.min(100, s.spent / s.budget * 100) + '%'; bar.appendChild(f); w.appendChild(bar); }
    if (withActions && c.status !== 'ended' && c.status !== 'rejected') {
      var acts = el('div', 'acts');
      function act(label, body, confirmText) {
        var b = el('button', 'btn btn-ghost btn-sm', label); b.type = 'button';
        b.addEventListener('click', function () {
          if (confirmText && !window.confirm(confirmText)) return;
          if (body.action === 'add_budget') {
            var v = window.prompt('Add how much to this campaign\u2019s budget? ($)', '25');
            if (!v) return; body = { action: 'add_budget', amount_dollars: Number(v) };
          }
          b.disabled = true;
          req('/v1/business/campaigns/' + c.id + '/action', { method: 'POST', body: body })
            .then(function () { toast('Saved.'); return refresh(); })
            .catch(function (e) { toast(e.message, true); b.disabled = false; });
        });
        acts.appendChild(b);
      }
      if (c.status === 'active') act('Pause', { action: 'pause' });
      if (c.status === 'paused' || c.status === 'out_of_budget') act('Resume', { action: 'resume' });
      act('Add to budget', { action: 'add_budget' });
      act('End campaign', { action: 'end' }, 'End "' + c.name + '"? It stops showing and can\u2019t be restarted.');
      w.appendChild(acts);
    }
    return w;
  }

  function renderCamps() {
    var list = clear($('camp-list')), ov = clear($('ov-camps'));
    if (!data.campaigns.length) {
      list.appendChild(el('p', 'small muted', 'No campaigns yet. Create one with the form.'));
      ov.appendChild(el('p', 'small muted', 'No campaigns yet.'));
      return;
    }
    data.campaigns.forEach(function (c) { list.appendChild(campRow(c, true)); });
    data.campaigns.filter(function (c) { return c.status !== 'ended'; }).slice(0, 4).forEach(function (c) { ov.appendChild(campRow(c, false)); });
  }

  // ── Campaign form ─────────────────────────────────────────────────────────
  function approvedStores() { return data.claims.filter(function (c) { return c.status === 'approved' && c.store; }).map(function (c) { return c.store; }); }

  function loadMenu(storeId) {
    if (menus[storeId]) return Promise.resolve(menus[storeId]);
    return req('/v1/business/stores/' + storeId + '/menu').then(function (d) { menus[storeId] = d.items; return d.items; });
  }

  function fillItems() {
    var sid = $('c-store').value, sel = clear($('c-item'));
    if (!sid) return;
    loadMenu(sid).then(function (items) {
      if (!items.length) { var o = el('option', null, 'Add items to your menu first (Your stores tab)'); o.value = ''; sel.appendChild(o); return; }
      items.forEach(function (it) { var o = el('option', null, it.name + ' ($' + it.price.toFixed(2) + ')'); o.value = it.id; sel.appendChild(o); });
    }).catch(function (e) { toast(e.message, true); });
  }

  function renderCampForm() {
    var isStore = data.advertiser.kind === 'store';
    show('c-store-fields', isStore); show('c-brand-fields', !isStore);
    if (isStore) {
      var stores = approvedStores(), sel = clear($('c-store'));
      if (!stores.length) { var o = el('option', null, 'Claim a store first'); o.value = ''; sel.appendChild(o); clear($('c-item')); $('c-btn').disabled = true; }
      else { $('c-btn').disabled = false; stores.forEach(function (s) { var o = el('option', null, s.name); o.value = s.id; sel.appendChild(o); }); fillItems(); }
    }
  }
  $('c-store').addEventListener('change', fillItems);
  Array.prototype.forEach.call(document.querySelectorAll('input[name="c-area"]'), function (r) {
    r.addEventListener('change', function () { show('c-near', r.value === 'near' && r.checked); });
  });

  // Store search (used by the area picker and the claim form)
  function storeSearch(inputId, pickId, onPick) {
    var t = null;
    $(inputId).addEventListener('input', function () {
      clearTimeout(t); var q = this.value.trim(), box = clear($(pickId));
      if (q.length < 2) return;
      t = setTimeout(function () {
        req('/v1/store-search?q=' + encodeURIComponent(q) + '&limit=12').then(function (d) {
          var list = clear($(pickId)), wrap = el('div', 'pick');
          if (!d.stores.length) { list.appendChild(el('p', 'small muted', 'No RetailRun stores match. Try the store name and town.')); return; }
          d.stores.forEach(function (s) {
            var b = el('button', null, s.name); b.type = 'button'; b.appendChild(el('span', null, s.address || ''));
            b.addEventListener('click', function () {
              onPick(s); clear($(pickId));
              var c = el('div', 'chosen'); var tx = el('div'); tx.appendChild(el('b', null, s.name)); tx.appendChild(el('div', 'small muted', s.address || '')); c.appendChild(tx);
              var x = el('button', 'btn btn-ghost btn-sm', 'Change'); x.type = 'button';
              x.addEventListener('click', function () { onPick(null); clear($(pickId)); $(inputId).value = ''; $(inputId).focus(); });
              c.appendChild(x); $(pickId).appendChild(c);
            });
            wrap.appendChild(b);
          });
          list.appendChild(wrap);
        }).catch(function () {});
      }, 300);
    });
  }
  storeSearch('c-area-q', 'c-area-pick', function (s) { areaStore = s; });
  storeSearch('cl-q', 'cl-pick', function (s) { claimStore = s; });

  $('camp-form').addEventListener('submit', function (e) {
    e.preventDefault(); msg('c-err', '');
    var isStore = data.advertiser.kind === 'store';
    var body = {
      name: $('c-name').value.trim(), kind: isStore ? 'store_item' : 'brand',
      headline: $('c-headline').value.trim() || null,
      bill_on: (document.querySelector('input[name="c-bill"]:checked') || {}).value || 'tap',
      budget_dollars: Number($('c-budget').value),
    };
    if (body.name.length < 2) { msg('c-err', 'Give the campaign a name.'); return; }
    if (!(body.budget_dollars >= 5)) { msg('c-err', 'The budget must be at least $5.'); return; }
    if (isStore) {
      body.store_id = Number($('c-store').value); body.menu_item_id = Number($('c-item').value); body.placements = ['menu'];
      if (!body.store_id || !body.menu_item_id) { msg('c-err', 'Pick your store and an item from its menu.'); return; }
    } else {
      body.product_name = $('c-product').value.trim(); body.match_terms = $('c-terms').value.trim() || body.product_name;
      body.placements = []; if ($('c-pl-menu').checked) body.placements.push('menu'); if ($('c-pl-ask').checked) body.placements.push('ask');
      if (!body.product_name) { msg('c-err', 'Enter the product name.'); return; }
      if (!body.placements.length) { msg('c-err', 'Pick at least one place for it to show.'); return; }
      var near = (document.querySelector('input[name="c-area"]:checked') || {}).value === 'near';
      if (near) {
        if (!areaStore) { msg('c-err', 'Pick a store to center your area on.'); return; }
        body.area_store_id = areaStore.id; body.radius_miles = Number($('c-radius').value);
        if (!(body.radius_miles >= 1)) { msg('c-err', 'Enter a radius of at least 1 mile.'); return; }
      }
    }
    var b = $('c-btn'); b.disabled = true;
    req('/v1/business/campaigns', { method: 'POST', body: body })
      .then(function () { toast('Sent for review. We\u2019ll let you know when it\u2019s approved.'); $('camp-form').reset(); show('c-near', false); areaStore = null; clear($('c-area-pick')); return refresh(); })
      .catch(function (err) { msg('c-err', err.message); })
      .then(function () { b.disabled = false; });
  });

  // ── Stores: claims + menu ─────────────────────────────────────────────────
  function renderClaims() {
    var list = clear($('claim-list'));
    if (!data.claims.length) list.appendChild(el('p', 'small muted', 'You haven\u2019t claimed a store yet. Use the form to claim yours.'));
    data.claims.forEach(function (c) {
      var r = el('div', 'row'); var t = el('div', 'n'); t.appendChild(el('b', null, c.store ? c.store.name : 'Store'));
      t.appendChild(el('span', null, (c.store && c.store.address ? c.store.address + '. ' : '') + (c.review_note && c.status === 'rejected' ? c.review_note : 'Sent ' + when(c.created_at))));
      r.appendChild(t); r.appendChild(statusPill(c.status)); list.appendChild(r);
    });
    var stores = approvedStores();
    show('menu-card', stores.length > 0);
    if (stores.length) {
      var sel = $('menu-store'), cur = sel.value; clear(sel);
      stores.forEach(function (s) { var o = el('option', null, s.name); o.value = s.id; sel.appendChild(o); });
      if (cur && stores.some(function (s) { return String(s.id) === cur; })) sel.value = cur;
      renderMenu();
    }
  }

  function renderMenu() {
    var sid = $('menu-store').value, box = clear($('menu-list'));
    box.appendChild(el('p', 'small muted', 'Loading…'));
    delete menus[sid];
    loadMenu(sid).then(function (items) {
      clear(box);
      if (!items.length) { box.appendChild(el('p', 'small muted', 'No items yet. Add your first one below.')); return; }
      items.forEach(function (it) {
        var r = el('div', 'menu-row'), nm = el('div', 'nm'); nm.appendChild(el('b', null, it.name));
        nm.appendChild(el('span', null, it.set_by_store ? 'Set by your store' : 'Added by runners'));
        r.appendChild(nm);
        var inp = el('input'); inp.type = 'number'; inp.min = '0.01'; inp.step = '0.01'; inp.value = it.price.toFixed(2); inp.setAttribute('aria-label', 'Price for ' + it.name);
        r.appendChild(inp);
        var save = el('button', 'btn btn-go btn-sm', 'Save'); save.type = 'button';
        save.addEventListener('click', function () {
          var v = Number(inp.value); if (!(v > 0)) { toast('Enter a price.', true); return; }
          save.disabled = true;
          req('/v1/business/stores/' + sid + '/items', { method: 'POST', body: { name: it.name, price: v } })
            .then(function () { toast('Saved: ' + it.name + ' $' + v.toFixed(2)); renderMenu(); })
            .catch(function (e) { toast(e.message, true); save.disabled = false; });
        });
        r.appendChild(save);
        var del = el('button', 'btn btn-ghost btn-sm', 'Remove'); del.type = 'button';
        del.addEventListener('click', function () {
          if (!window.confirm('Remove ' + it.name + ' from your menu?')) return;
          req('/v1/business/items/' + it.id, { method: 'DELETE' }).then(function () { toast('Removed.'); renderMenu(); renderCampForm(); }).catch(function (e) { toast(e.message, true); });
        });
        r.appendChild(del);
        box.appendChild(r);
      });
    }).catch(function (e) { clear(box).appendChild(el('p', 'small err', e.message)); });
  }
  $('menu-store').addEventListener('change', renderMenu);
  $('menu-add').addEventListener('submit', function (e) {
    e.preventDefault();
    var sid = $('menu-store').value, name = $('m-name').value.trim(), price = Number($('m-price').value);
    if (!name || !(price > 0)) { toast('Enter an item name and price.', true); return; }
    req('/v1/business/stores/' + sid + '/items', { method: 'POST', body: { name: name, price: price } })
      .then(function () { $('m-name').value = ''; $('m-price').value = ''; toast('Added ' + name + '.'); delete menus[sid]; renderMenu(); renderCampForm(); })
      .catch(function (err) { toast(err.message, true); });
  });

  $('claim-form').addEventListener('submit', function (e) {
    e.preventDefault(); msg('cl-err', '');
    if (!claimStore) { msg('cl-err', 'Find and pick your store first.'); return; }
    var f = $('cl-proof').files && $('cl-proof').files[0];
    if (!f) { msg('cl-err', 'Add a photo or PDF of your proof.'); return; }
    if (f.size > 4 * 1024 * 1024) { msg('cl-err', 'That file is over 4 MB. Try a smaller photo.'); return; }
    var b = $('cl-btn'); b.disabled = true; b.textContent = 'Sending…';
    var rd = new FileReader();
    rd.onload = function () {
      req('/v1/business/claims', { method: 'POST', body: { store_id: claimStore.id, role: $('cl-role').value,
        contact_name: $('cl-contact').value.trim() || null, note: $('cl-note').value.trim() || null, proof: rd.result } })
        .then(function () { toast('Claim sent. We\u2019ll review it, usually within a day.'); $('claim-form').reset(); claimStore = null; clear($('cl-pick')); return refresh(); })
        .catch(function (err) { msg('cl-err', err.message); })
        .then(function () { b.disabled = false; b.textContent = 'Send claim for review'; });
    };
    rd.onerror = function () { msg('cl-err', 'We couldn\u2019t read that file.'); b.disabled = false; b.textContent = 'Send claim for review'; };
    rd.readAsDataURL(f);
  });

  // ── Billing ───────────────────────────────────────────────────────────────
  function renderPayments() {
    var box = clear($('pay-list'));
    if (!data.payments.length) { box.appendChild(el('p', 'small muted', 'No payments yet.')); return; }
    data.payments.forEach(function (p) {
      var r = el('div', 'row'); var t = el('div', 'n'); t.appendChild(el('b', null, 'Budget added')); t.appendChild(el('span', null, when(p.paid_at)));
      r.appendChild(t); r.appendChild(el('span', 'pts', money(p.amount))); box.appendChild(r);
    });
  }
  Array.prototype.forEach.call(document.querySelectorAll('[data-amt]'), function (b) {
    b.addEventListener('click', function () { $('t-amount').value = b.getAttribute('data-amt'); });
  });
  $('topup-form').addEventListener('submit', function (e) {
    e.preventDefault(); msg('t-err', '');
    var p = data.prices, amt = Math.round(Number($('t-amount').value));
    if (!(amt >= p.min_topup && amt <= p.max_topup)) { msg('t-err', 'Add between $' + p.min_topup + ' and $' + p.max_topup + '.'); return; }
    var b = $('t-btn'); b.disabled = true; b.textContent = 'Opening Stripe…';
    req('/v1/business/topup', { method: 'POST', body: { amount_dollars: amt } })
      .then(function (d) {
        if (!d || !/^https:\/\/checkout\.stripe\.com\//.test(d.checkout_url || '')) throw new Error('We couldn\u2019t open the payment page. Please try again.');
        location.href = d.checkout_url;
      })
      .catch(function (err) { msg('t-err', err.message); b.disabled = false; b.textContent = 'Continue to payment'; });
  });

  // Back from Stripe: ?paid=<session id> or ?paid=cancelled
  function handleReturn() {
    var m = /[?&]paid=([^&#]+)/.exec(location.search);
    if (!m) return;
    var sid = decodeURIComponent(m[1]);
    try { history.replaceState(null, '', location.pathname + '#billing'); } catch (e) {}
    openTab('billing');
    if (sid === 'cancelled') { toast('Payment cancelled. Nothing was charged.'); return; }
    req('/v1/business/topup/confirm', { method: 'POST', body: { session_id: sid } })
      .then(function (d) { toast(d.paid ? 'Budget added. Your balance is ' + money(d.balance) + '.' : 'Stripe hasn\u2019t confirmed the payment yet. Refresh in a minute.'); return refresh(); })
      .catch(function (e) { toast(e.message, true); });
  }

  function refresh() {
    return req('/v1/business/me').then(function (d) { data = d; render(); });
  }

  // ── Tabs ──────────────────────────────────────────────────────────────────
  var TABS = ['overview', 'campaigns', 'stores', 'billing'];
  function openTab(name, focus) {
    var allowed = TABS.filter(function (t) { return !(t === 'stores' && data && data.advertiser && data.advertiser.kind !== 'store'); });
    if (allowed.indexOf(name) < 0) name = 'overview';
    TABS.forEach(function (t) {
      var on = t === name;
      $('tab-' + t).setAttribute('aria-selected', on ? 'true' : 'false');
      $('tab-' + t).tabIndex = on ? 0 : -1;
      show('panel-' + t, on);
    });
    try { history.replaceState(null, '', location.pathname + location.search + '#' + name); } catch (e) {}
    if (window.scrollY > $('dash').offsetTop + 200) window.scrollTo(0, $('dash').offsetTop);
    if (focus) $('tab-' + name).focus();
  }
  TABS.forEach(function (t, i) {
    $('tab-' + t).addEventListener('click', function () { openTab(t); });
    $('tab-' + t).addEventListener('keydown', function (e) {
      var vis = TABS.filter(function (x) { return !$('tab-' + x).classList.contains('hidden'); });
      var j = vis.indexOf(t), n = null;
      if (e.key === 'ArrowRight') n = vis[(j + 1) % vis.length];
      else if (e.key === 'ArrowLeft') n = vis[(j - 1 + vis.length) % vis.length];
      if (n) { e.preventDefault(); openTab(n, true); }
    });
  });
  Array.prototype.forEach.call(document.querySelectorAll('[data-goto]'), function (b) {
    b.addEventListener('click', function () { openTab(b.getAttribute('data-goto'), true); });
  });

  if (token) load(); else view('signin');
})();
