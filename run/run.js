// RetailRun: run for your circle from a phone's browser (Dec 31 2026).
// For Android and anyone without the iPhone app. Uses the same API as the app:
// announce, take orders, Bought it (with location), Delivered, direct pay.
(function () {
  'use strict';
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
  function utc(ts) { if (!ts) return null; var s = String(ts); if (!/Z$|[+-]\d\d:\d\d$/.test(s)) s += 'Z'; return new Date(s); }
  function clock(d) { return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); }
  var LABELS = { apple_cash: 'Apple Cash', venmo: 'Venmo', cashapp: 'Cash App', zelle: 'Zelle', paypal: 'PayPal' };

  var token = lsGet('rr_web_token'), me = null, mode = 'have';
  var store = null, win = 10, run = null, orders = [], seen = {}, edits = {}, direct = {}, link = null;
  var timer = null, lastPos = null;

  function req(path, opts) {
    opts = opts || {};
    var h = {};
    if (!opts.form) h['Content-Type'] = 'application/json';
    if (token) h.Authorization = 'Bearer ' + token;
    if (opts.web) h['X-App-Build'] = 'web';
    return fetch(API + path, { method: opts.method || 'GET', headers: h,
      body: opts.form ? opts.form : (opts.body ? JSON.stringify(opts.body) : undefined) })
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
  function here() {
    return new Promise(function (resolve) {
      if (!navigator.geolocation) return resolve(null);
      navigator.geolocation.getCurrentPosition(function (p) {
        lastPos = { lat: p.coords.latitude, lng: p.coords.longitude }; resolve(lastPos);
      }, function () { resolve(null); }, { enableHighAccuracy: true, timeout: 12000, maximumAge: 30000 });
    });
  }

  // ── Start ────────────────────────────────────────────────────────────────
  function boot() {
    if (!token) { show('loading', false); show('s-signin', true); return; }
    req('/v1/auth/me').then(function (u) { me = u; return findRun(); })
      .catch(function (e) {
        if (e.status === 401) { token = null; lsSet('rr_web_token', null); }
        show('loading', false); show('s-signin', true);
      });
  }
  // Pick up a run that's still going (this browser or the app).
  function findRun() {
    return Promise.all([req('/v1/runs/announce/mine'), req('/v1/orders?limit=100')]).then(function (res) {
      var latest = (res[0].announcements || [])[0];
      orders = res[1].orders || [];
      show('loading', false);
      if (latest && active(latest)) { run = latest; return openRun(); }
      openStart();
    });
  }
  function active(a) {
    var now = Date.now(), closes = utc(a.closes_at), made = utc(a.created_at);
    if (closes && closes.getTime() > now) return true;
    if (!closes && made && now - made.getTime() < 2 * 3600 * 1000) return true;
    return orders.some(function (o) { return o.announcement_id === a.announcement_id && open(o); });
  }
  function open(o) { return ['completed', 'cancelled', 'declined'].indexOf(o.status) < 0; }

  // ── Sign in ──────────────────────────────────────────────────────────────
  each('#mode button', function (b) {
    b.addEventListener('click', function () {
      mode = b.getAttribute('data-m');
      each('#mode button', function (x) { x.classList.toggle('on', x === b); });
      show('f-name', mode === 'new');
      $('pw').setAttribute('autocomplete', mode === 'new' ? 'new-password' : 'current-password');
    });
  });
  $('signin').addEventListener('click', function () {
    var email = $('email').value.trim(), pw = $('pw').value, name = $('name').value.trim(), b = $('signin');
    err('in-err', '');
    if (!/^\S+@\S+\.\S+$/.test(email)) return err('in-err', 'Enter your email address.');
    if (mode === 'new' && !name) return err('in-err', 'Enter your name so your friends know who\u2019s running.');
    if (mode === 'new' && pw.length < 8) return err('in-err', 'Choose a password of 8 or more characters.');
    if (!pw) return err('in-err', 'Enter your password.');
    b.disabled = true;
    (mode === 'new'
      ? req('/v1/auth/register', { method: 'POST', body: { email: email, password: pw, display_name: name } })
      : req('/v1/auth/login', { method: 'POST', body: { email: email, password: pw } }))
      .then(function (t) { token = t.access_token; lsSet('rr_web_token', token); return req('/v1/auth/me'); })
      .then(function (u) { me = u; show('s-signin', false); show('loading', true); return findRun(); })
      .catch(function (e) { err('in-err', e.status === 409 ? 'That email already has an account. Tap "I have an account".' : e.message); })
      .then(function () { b.disabled = false; });
  });

  // ── Start a run: store ───────────────────────────────────────────────────
  function openStart() {
    run = null; store = null; link = null;
    clearInterval(timer);
    ['s-run', 's-signin'].forEach(function (s) { show(s, false); });
    show('s-start', true);
    clear($('stores')); show('stores-none', false); updateGo();
    loadPeople();
    window.scrollTo(0, 0);
  }
  // Stores: RetailRun's own first, then places from OpenStreetMap that aren't
  // in RetailRun yet (picking one adds it). Works anywhere in the world.
  function sameStore(a, b) {
    var n = function (x) { return String(x || '').toLowerCase().replace(/[^a-z0-9]/g, ''); };
    var dl = (a.lat - b.lat) * 111000, dg = (a.lng - b.lng) * 111000 * Math.cos(a.lat * Math.PI / 180);
    return n(a.name) === n(b.name) && Math.sqrt(dl * dl + dg * dg) < 150;
  }
  $('near').addEventListener('click', function () {
    var btn = $('near'); btn.disabled = true; btn.textContent = 'Finding stores near you\u2026';
    here().then(function (p) {
      if (!p) { err('start-err', 'Location is off for this site. Allow it in your browser, or search for the store.'); return; }
      err('start-err', '');
      req('/v1/me/location', { method: 'POST', body: { lat: p.lat, lng: p.lng } }).catch(function () {});
      return Promise.all([
        req('/v1/gps/nearby-store', { method: 'POST', body: { lat: p.lat, lng: p.lng, radius_km: 3, limit: 12 } }),
        req('/v1/places/nearby?lat=' + p.lat + '&lng=' + p.lng).catch(function () { return { places: [] }; })
      ]).then(function (res) {
        listStores(res[0].stores || [], res[1].places || [], res[1].attribution,
          'No stores found near you. Try searching by name, like "Stater Bros Perris".');
      });
    }).catch(function (e) { err('start-err', e.message); })
      .then(function () { btn.disabled = false; btn.textContent = 'Stores near me'; });
  });
  var qTimer = null;
  $('q').addEventListener('input', function () {
    clearTimeout(qTimer);
    var q = $('q').value.trim();
    if (q.length < 2) return;
    qTimer = setTimeout(function () {
      var at = lastPos ? '&lat=' + lastPos.lat + '&lng=' + lastPos.lng : '';
      req('/v1/store-search?q=' + encodeURIComponent(q) + at).then(function (d) {
        var ours = d.stores || [];
        listStores(ours, [], null, '');
        // Not (enough) in RetailRun? Look it up on the map too.
        if (ours.length < 3 && q.length >= 3) {
          return req('/v1/places/search?q=' + encodeURIComponent(q) + at).then(function (m) {
            listStores(ours, m.places || [], m.attribution, 'Nothing matches that. Try the store name and town, like "Jollibee Makati".');
          }).catch(function () { if (!ours.length) listStores([], [], null, 'No RetailRun stores match that. Try the store name and town.'); });
        }
      }).catch(function (e) { err('start-err', e.message); });
    }, 600);
  });
  function storeButton(label, info, onPick) {
    var b = el('button', 'store'); b.type = 'button'; b.setAttribute('aria-pressed', 'false');
    b.appendChild(el('span', '', label)); b.appendChild(info);
    b.addEventListener('click', function () {
      each('#stores .store', function (x) { x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); });
      onPick(b);
    });
    return b;
  }
  function listStores(list, mapPlaces, attribution, none) {
    var box = clear($('stores'));
    var extra = (mapPlaces || []).filter(function (p) { return !list.some(function (s) { return sameStore(s, p); }); }).slice(0, 12);
    show('stores-none', !list.length && !extra.length); $('stores-none').textContent = none;
    list.forEach(function (st) {
      var info = el('small');
      var menu = (st.menu_items || 0) > 0;
      info.appendChild(el('span', menu ? 'menu' : 'nomenu', menu ? 'Menu available' : 'No menu yet'));
      var bits = [];
      if (st.distance_m != null) bits.push((st.distance_m / 1609.34).toFixed(1) + ' mi');
      if (st.address) bits.push(st.address);
      if (bits.length) info.appendChild(document.createTextNode(' \u00b7 ' + bits.join(' \u00b7 ')));
      box.appendChild(storeButton(st.name, info, function () { pickStore(st, menu); }));
    });
    if (extra.length) {
      box.appendChild(el('p', 'tag', 'Not in RetailRun yet'));
      extra.forEach(function (pl) {
        var info = el('small');
        info.appendChild(el('span', 'nomenu', 'Tap to add'));
        var bits = [];
        if (pl.distance_m != null) bits.push((pl.distance_m / 1609.34).toFixed(1) + ' mi');
        var addr = [pl.street, pl.city].filter(Boolean).join(', ');
        if (addr) bits.push(addr);
        if (bits.length) info.appendChild(document.createTextNode(' \u00b7 ' + bits.join(' \u00b7 ')));
        box.appendChild(storeButton(pl.name, info, function (b) {
          b.disabled = true; err('start-err', '');
          var planned = !!(lastPos && pl.distance_m > 1500);
          req('/v1/stores/from-map', { method: 'POST', body: { name: pl.name, lat: pl.lat, lng: pl.lng, category: pl.category,
            street: pl.street, city: pl.city, state: pl.state, zip: pl.zip, planned: planned } })
            .then(function (st) { pickStore(st, false); })
            .catch(function (e) { err('start-err', e.message); b.setAttribute('aria-pressed', 'false'); })
            .then(function () { b.disabled = false; });
        }));
      });
      if (attribution) box.appendChild(el('p', 'muted small', attribution));
    }
  }
  function pickStore(st, hasMenu) {
    store = st; store.hasMenu = hasMenu;
    updateGo();
    req('/v1/runs/announce/preview', { method: 'POST', body: { store_id: store.id } }).then(function (d) {
      var reasons = {};
      (d.candidates || []).forEach(function (c) { if (c.suggested) picked[c.user_id] = true; if (c.reason) reasons[c.user_id] = c.reason; });
      renderPeople(reasons);
    }).catch(function () {});
  }
  function updateGo() {
    var b = $('go');
    if (!store) { b.disabled = true; b.textContent = 'Pick a store'; err('start-err', ''); return; }
    err('start-err', '');
    b.disabled = false; b.textContent = 'Start run at ' + store.name;
  }

  // ── The store's menu (optional) ──────────────────────────────────────────
  // Friends can always type in what they want; items here just make it a tap.
  // Only on the "Your run" screen, folded away: starting a run never asks
  // the runner to pick products.
  function menuStoreId() { return run && run.store_id; }
  function loadMenu() {
    if (!menuStoreId()) return;
    show('menu-card', true);
    $('menu-title').textContent = run.store_name || 'this store';
    req('/v1/stores/' + menuStoreId() + '/menu').then(function (d) { renderMenu(d.items || []); })
      .catch(function () { renderMenu([]); });
  }
  function renderMenu(items) {
    var box = clear($('menu-items'));
    $('menu-sub').textContent = items.length
      ? 'Friends pick from these ' + items.length + ' item' + (items.length === 1 ? '' : 's') + ' or type in anything else. Fix a price or add what people usually get.'
      : 'Friends can type in anything they want, and whatever you buy is added here automatically. Add a few favorites now to make them one tap.';
    items.forEach(function (it) {
      var row = el('div', 'li2');
      row.appendChild(el('span', 'nm', it.name));
      var pr = document.createElement('input'); pr.type = 'number'; pr.step = '0.01'; pr.min = '0.01'; pr.className = 'pr';
      pr.value = Number(it.price).toFixed(2); pr.setAttribute('aria-label', 'Price of ' + it.name);
      pr.disabled = !!it.set_by_store;
      pr.addEventListener('change', function () {
        var v = Number(pr.value); if (!(v > 0)) return;
        saveItem(it.name, v).then(function () { pr.classList.add('hit'); });
      });
      row.appendChild(pr); box.appendChild(row);
    });
  }
  function saveItem(name, price) {
    err('menu-err', '');
    return req('/v1/stores/' + menuStoreId() + '/items', { method: 'POST', body: { name: name, price: price, runner_id: me.id } })
      .catch(function (e) { err('menu-err', e.message); throw e; });
  }
  $('menu-add').addEventListener('click', function () {
    var n = $('menu-name').value.replace(/\s+/g, ' ').trim(), v = Number($('menu-price').value);
    if (n.length < 2 || !(v > 0)) { err('menu-err', 'Add the item\u2019s name and price.'); return; }
    saveItem(n, v).then(function () { $('menu-name').value = ''; $('menu-price').value = ''; loadMenu(); }).catch(function () {});
  });

  // ── Start a run: people ──────────────────────────────────────────────────
  var people = [], picked = {};
  function loadPeople() {
    Promise.all([req('/v1/connections'), req('/v1/circles')]).then(function (res) {
      people = res[0].connections || [];
      picked = {};
      show('people-none', !people.length);
      var chips = clear($('circles'));
      (res[1].circles || []).filter(function (c) { return c.member_count > 0; }).forEach(function (c) {
        var b = el('button', '', (c.emoji ? c.emoji + ' ' : '') + c.name); b.type = 'button';
        b.addEventListener('click', function () {
          var on = !b.classList.contains('on');
          b.classList.toggle('on', on);
          req('/v1/circles/' + c.id).then(function (d) {
            (d.members || []).forEach(function (m) { if (on) picked[m.user_id] = true; else delete picked[m.user_id]; });
            renderPeople();
          });
        });
        chips.appendChild(b);
      });
      if (people.length) {
        var all = el('button', '', 'Everyone'); all.type = 'button';
        all.addEventListener('click', function () {
          var on = !all.classList.contains('on'); all.classList.toggle('on', on);
          people.forEach(function (p) { if (on) picked[p.user_id] = true; else delete picked[p.user_id]; });
          renderPeople();
        });
        chips.appendChild(all);
      }
      renderPeople();
    }).catch(function () {});
  }
  function renderPeople(reasons) {
    var box = clear($('people'));
    people.forEach(function (p) {
      var row = el('label', 'person');
      var cb = document.createElement('input'); cb.type = 'checkbox'; cb.checked = !!picked[p.user_id];
      cb.addEventListener('change', function () { if (cb.checked) picked[p.user_id] = true; else delete picked[p.user_id]; });
      row.appendChild(cb); row.appendChild(el('span', '', p.display_name));
      var why = (reasons || {})[p.user_id];
      if (why) row.appendChild(el('span', 'why', why));
      box.appendChild(row);
    });
  }
  each('#window button', function (b) {
    b.addEventListener('click', function () {
      win = Number(b.getAttribute('data-w'));
      each('#window button', function (x) { x.classList.toggle('on', x === b); });
    });
  });
  $('go').addEventListener('click', function () {
    var b = $('go'); b.disabled = true; err('start-err', '');
    var ids = Object.keys(picked).map(Number);
    req('/v1/runs/announce', { method: 'POST', body: { store_id: store.id, recipient_user_ids: ids,
      note: $('note').value.trim() || null, closes_in_minutes: win, heading: $('heading').checked } })
      .then(function (a) {
        run = { announcement_id: a.announcement_id, store_id: a.store_id, store_name: a.store_name,
                closes_at: a.closes_at, created_at: new Date().toISOString(), notified_count: a.notified_count };
        orders = [];
        $('note').value = '';
        openRun(a.notified_count);
      })
      .catch(function (e) { err('start-err', e.message); b.disabled = false; });
  });

  // ── Your run ─────────────────────────────────────────────────────────────
  function openRun(notified) {
    ['s-start', 's-signin'].forEach(function (s) { show(s, false); });
    show('s-run', true);
    $('run-title').textContent = 'You\u2019re running ' + (run.store_name || 'a run');
    if (notified != null) {
      $('share-msg').textContent = notified ? 'Sent to ' + notified + (notified === 1 ? ' person' : ' people') + '. Text your link to anyone else.'
        : 'Nobody was notified, so text your order link to get orders.';
      show('share-msg', true);
    }
    renderRun();
    $('menu-card').open = false; loadMenu();
    req('/v1/me/payment-methods').then(function (m) { show('pay-setup', !(m && m.accepts_direct)); }).catch(function () {});
    clearInterval(timer);
    timer = setInterval(refresh, 8000);
    window.scrollTo(0, 0);
  }
  var cardOnlyLoaded = false;
  function refresh() {
    if (!run) return;
    if (!cardOnlyLoaded) { cardOnlyLoaded = true; loadCardOnly(); }
    Promise.all([req('/v1/orders?limit=100'), req('/v1/runs/announce/mine')]).then(function (res) {
      orders = res[0].orders || [];
      // Recheck payment on direct orders each time, so "they say they paid" shows up fast.
      Object.keys(direct).forEach(function (k) { if (direct[k] && direct[k].pay_status !== 'received') delete direct[k]; });
      var a = (res[1].announcements || []).filter(function (x) { return x.announcement_id === run.announcement_id; })[0];
      if (a) run.closes_at = a.closes_at;
      renderRun();
    }).catch(function (e) { if (e.status === 401) location.reload(); });
  }
  function mine() { return orders.filter(function (o) { return o.announcement_id === run.announcement_id; }); }
  function taking() { var c = utc(run.closes_at); return !c || c.getTime() > Date.now(); }
  function renderRun() {
    var list = mine(), isOpen = taking(), c = utc(run.closes_at);
    $('run-eyebrow').textContent = isOpen ? 'Taking orders' : 'Orders closed';
    show('live-dot', isOpen);
    $('run-sub').textContent = isOpen ? (c ? 'Taking orders until ' + clock(c) + '.' : 'Taking orders.') : 'No new orders. Finish the ones below.';
    show('close', isOpen);
    show('share', isOpen);
    var fresh = 0;
    list.forEach(function (o) { if (!seen[o.id]) { seen[o.id] = true; if (o.status === 'requested') fresh++; } });
    if (fresh && document.readyState === 'complete') {
      try { if (navigator.vibrate) navigator.vibrate([200, 100, 200]); } catch (e) {}
    }
    var waiting = list.filter(function (o) { return o.status === 'requested'; }).length;
    document.title = (waiting ? '(' + waiting + ') ' : '') + 'Your run | RetailRun';
    var box = clear($('orders'));
    show('no-orders', !list.length);
    show('scan-card', list.some(function (o) { return o.status === 'accepted'; }));
    list.slice().reverse().forEach(function (o) { box.appendChild(card(o)); });
    renderBatch(list);
    var allDone = list.length > 0 && !list.some(open);
    show('new-run', !isOpen && (allDone || !list.length));
    show('keep-open', isOpen || list.some(open));
  }

  function card(o) {
    var d = el('div', 'ord' + (o.status === 'requested' ? ' new' : ''));
    var h = el('div', 'ord-h');
    h.appendChild(el('b', '', o.requester_name || 'Someone'));
    var tags = { requested: 'New order', accepted: 'To buy', purchased: 'Bought', delivered: 'Dropped off', completed: 'Done', cancelled: 'Cancelled', declined: 'Declined' };
    h.appendChild(el('span', 'tag', (tags[o.status] || o.status) + (o.pay_method === 'direct' ? ' \u00b7 pays you directly' : '')));
    d.appendChild(h);
    var items = o.items || [];
    if (o.status === 'accepted') {
      var ed = edits[o.id] || (edits[o.id] = { off: {}, price: {} });
      items.forEach(function (it) {
        var row = el('div', 'li2' + (ed.off[it.id] ? ' off' : ''));
        var cb = document.createElement('input'); cb.type = 'checkbox'; cb.checked = !ed.off[it.id];
        cb.setAttribute('aria-label', 'Got ' + it.name);
        cb.addEventListener('change', function () { if (cb.checked) delete ed.off[it.id]; else ed.off[it.id] = true; row.classList.toggle('off', !cb.checked); });
        var pr = document.createElement('input'); pr.type = 'number'; pr.step = '0.01'; pr.min = '0.01'; pr.className = 'pr' + (ed.hit && ed.hit[it.id] ? ' hit' : '');
        pr.value = Number(ed.price[it.id] != null ? ed.price[it.id] : it.price).toFixed(2);
        pr.setAttribute('aria-label', 'Price paid for ' + it.name);
        pr.addEventListener('input', function () { var v = Number(pr.value); if (v > 0) ed.price[it.id] = v; });
        var nm = el('span', 'nm', it.name);
        if (it.note) nm.appendChild(el('span', 'inote', '\u201c' + it.note + '\u201d'));
        if (it.write_in) nm.appendChild(el('span', 'wtag', 'Typed in, their guess. Enter what you really paid.'));
        row.appendChild(cb); row.appendChild(nm); row.appendChild(pr);
        d.appendChild(row);
      });
      d.appendChild(el('p', 'muted small', 'Untick anything the store didn\u2019t have. Change a price if the receipt says something different.'));
    } else {
      items.forEach(function (it) {
        var row = el('div', 'li2' + (it.unavailable ? ' off' : ''));
        var nm2 = el('span', 'nm', it.name);
        if (it.note) nm2.appendChild(el('span', 'inote', '\u201c' + it.note + '\u201d'));
        if (it.write_in && o.status === 'requested') nm2.appendChild(el('span', 'wtag', 'Typed in (not on the menu). Price is their guess.'));
        row.appendChild(nm2);
        row.appendChild(el('span', '', money(it.actual_price != null ? it.actual_price : it.price)));
        d.appendChild(row);
      });
    }
    var dp = direct[o.id];
    var line = el('p', 'small', '');
    line.style.margin = '10px 0 0';
    if (o.status === 'requested') line.textContent = 'Tip ' + money(o.tip_amount) + '. Accept to add it to your run.';
    else if (o.status === 'accepted' && o.approval_status === 'pending') line.textContent = 'Waiting for ' + (o.requester_name || 'them') + ' to OK ' + money(o.approval_total) + '. You\u2019ll get a buzz when they answer.';
    else if (o.status === 'accepted' && o.approval_status === 'declined') line.textContent = (o.requester_name || 'They') + ' said no to ' + money(o.approval_total) + '. Untick what went up, then tap Bought it (up to ' + money(o.price_limit) + ').';
    else if (o.status === 'accepted' && (edits[o.id] || {}).over) line.textContent = 'That comes to more than ' + (o.requester_name || 'they') + ' said is OK (up to ' + money(o.price_limit) + '). Ask them to approve, or untick what went up.';
    else if (o.status === 'accepted') line.textContent = 'OK up to ' + money(o.price_limit) + ' without asking.';
    else if (o.status === 'purchased' && o.pay_method === 'direct') {
      if (!dp) loadDirect(o.id);
      var due = dp ? money(dp.amount_due) : '';
      if (!dp || dp.pay_status === 'pending') line.textContent = 'Waiting for them to pay you ' + due + '.';
      else if (dp.pay_status === 'sent' && dp.pay_via === 'cash') line.textContent = 'They\u2019ll pay you ' + due + ' in cash. Tap Got it once you have it.';
      else if (dp.pay_status === 'sent') line.textContent = 'They say they paid ' + due + ' with ' + (dp.pay_via_label || LABELS[dp.pay_via] || 'their app') + '. Check, then tap Got it.';
      else if (dp.pay_status === 'received') line.textContent = 'Paid. Hand it over, then tap Delivered.';
      else if (dp.pay_status === 'disputed') line.textContent = 'You said the payment didn\u2019t arrive. RetailRun support will sort it out.';
    } else if (o.status === 'purchased' && o.pay_method === 'crypto') {
      line.textContent = o.payment_status === 'crypto_paid' ? 'Paid in USDC. Drop it off, then tap Delivered.' : 'They pay you in USDC now that you\u2019ve bought it. Drop it off, then tap Delivered.';
    } else if (o.status === 'purchased') line.textContent = 'Their card is charged the real total. Drop it off, then tap Delivered.';
    else if (o.status === 'delivered') line.textContent = 'Waiting for them to confirm they got it.';
    else if (o.status === 'completed') line.textContent = 'Done. Your Run Points are on the way.';
    if (line.textContent) d.appendChild(line);

    var acts = el('div', 'acts');
    function btn(label, cls, fn) { var b = el('button', 'btn ' + cls, label); b.type = 'button'; b.addEventListener('click', function () { b.disabled = true; fn(b).then(function () { b.disabled = false; }, function () { b.disabled = false; }); }); acts.appendChild(b); }
    var actor = { actor_id: me.id };
    if (o.status === 'requested') {
      btn('Accept', 'btn-go', function () { return act(o, 'accept', actor); });
      btn('Decline', 'btn-ghost', function () { return window.confirm('Decline ' + (o.requester_name || 'this') + '\u2019s order?') ? act(o, 'decline', actor) : Promise.resolve(); });
    } else if (o.status === 'accepted') {
      btn('Bought it', 'btn-go', function () { return bought(o); });
      if ((edits[o.id] || {}).over && o.approval_status !== 'pending') {
        btn('Ask ' + String(o.requester_name || 'them').split(' ')[0] + ' to approve', 'btn-ghost', function () { return askApproval(o); });
      }
      btn('Can\u2019t get this', 'btn-ghost', function () {
        return window.confirm('Tell ' + (o.requester_name || 'them') + ' you can\u2019t get this order? Nothing is charged.') ? act(o, 'decline', actor) : Promise.resolve();
      });
    } else if (o.status === 'purchased') {
      if (o.pay_method === 'direct' && dp && (dp.pay_status === 'sent' || dp.pay_status === 'pending')) {
        btn('Got it', 'btn-go', function () { return req('/v1/orders/' + o.id + '/direct/received', { method: 'POST' }).then(function () { delete direct[o.id]; refresh(); }).catch(fail); });
        if (dp.pay_status === 'sent' && dp.pay_via !== 'cash') btn('It didn\u2019t arrive', 'btn-ghost', function () {
          if (!window.confirm('Tell RetailRun the payment never arrived?')) return Promise.resolve();
          return req('/v1/orders/' + o.id + '/direct/not-paid', { method: 'POST', body: {} }).then(function () { delete direct[o.id]; refresh(); }).catch(fail);
        });
      } else if (o.pay_method !== 'direct' || (dp && dp.pay_status === 'received') || o.payment_status === 'direct_paid') {
        btn('Delivered', 'btn-go', function () { return delivered(o); });
      }
      if (owes(o) && !(dp && dp.pay_status === 'sent')) {
        btn('Remind ' + String(o.requester_name || 'them').split(' ')[0] + ' to pay', 'btn-ghost', function () { return remind([o]); });
        if (!cardOnly[o.requester_id]) {
          btn('Card only for ' + first(o) + ' from now on', 'btn-ghost', function () { return makeCardOnly(o); });
        }
      }
    }
    if (acts.childNodes.length) d.appendChild(acts);
    return d;
  }
  // Build 148: one tap for the whole run. Each order still goes through its own checks.
  function owes(o) {
    return o.status === 'purchased' && ((o.pay_method === 'direct' && o.payment_status !== 'direct_paid') ||
      (o.pay_method === 'crypto' && !o.crypto_tx && o.payment_status !== 'crypto_paid'));
  }
  function first(o) { return String(o.requester_name || 'someone').split(' ')[0]; }
  // Jan 1 2027: the runner decides who can pay them directly.
  var cardOnly = {};
  function loadCardOnly() {
    return req('/v1/me/direct-people').then(function (d) {
      cardOnly = {}; (d.people || []).forEach(function (p) { if (!p.pays_directly) cardOnly[p.user_id] = true; });
    }, function () {});
  }
  function makeCardOnly(o) {
    if (!window.confirm('On your runs, ' + first(o) + ' will pay by card, so you\u2019re paid automatically. ' +
        'Orders they already placed aren\u2019t changed, and RetailRun doesn\u2019t tell them why. Switch ' + first(o) + ' to card?')) return Promise.resolve();
    return req('/v1/me/direct-people/' + o.requester_id, { method: 'PUT', body: { pays_directly: false } }).then(function () {
      cardOnly[o.requester_id] = true;
      batchMsg(first(o) + ' pays by card on your runs from now on. Change it any time in the app under Profile.');
      renderRun();
    });
  }
  function batchLists(list) {
    return {
      buy: list.filter(function (o) { return o.status === 'accepted' && o.approval_status !== 'pending' && !(edits[o.id] || {}).over; }),
      drop: list.filter(function (o) { return o.status === 'purchased' && !owes(o); }),
      unpaid: list.filter(function (o) { return owes(o) && !(direct[o.id] && direct[o.id].pay_status === 'sent'); })
    };
  }
  function renderBatch(list) {
    var b = batchLists(list), any = false;
    var okBuy = b.buy.length >= 2, okDrop = b.drop.length >= 2, okRem = b.unpaid.length >= 2;
    show('b-bought', okBuy); show('b-drop', okDrop); show('b-remind', okRem);
    if (okBuy) { $('b-bought').textContent = 'Bought everything \u00b7 ' + b.buy.length + ' orders'; any = true; }
    if (okDrop) { $('b-drop').textContent = 'Dropped off all \u00b7 ' + b.drop.map(first).join(', '); any = true; }
    if (okRem) { $('b-remind').textContent = 'Remind all ' + b.unpaid.length + ' to pay you'; any = true; }
    var sub = b.unpaid.length ? 'Still to pay you back: ' + b.unpaid.map(first).join(', ') + '. Hand theirs over once it arrives.' : '';
    $('batch-sub').textContent = sub; show('batch-sub', !!sub && any);
    show('batch', any || !!$('batch-msg').textContent);
  }
  var bmTimer = null;
  function batchMsg(t) {
    $('batch-msg').textContent = t; show('batch-msg', !!t); if (t) show('batch', true);
    clearTimeout(bmTimer);
    if (t && t !== 'Working\u2026') bmTimer = setTimeout(function () { batchMsg(''); renderBatch(mine()); }, 20000);
  }
  function inSeq(list, fn) {
    return list.reduce(function (p, o) { return p.then(function () { return fn(o).then(function () { return true; }, function () { return false; }); }); }, Promise.resolve());
  }
  $('b-bought').addEventListener('click', function () {
    var list = batchLists(mine()).buy;
    if (!list.length) return;
    if (!window.confirm('Mark ' + list.length + ' orders bought at the prices shown? Untick anything out of stock first.')) return;
    var btn = $('b-bought'); btn.disabled = true; batchMsg('Working\u2026'); err('run-err', '');
    var done = [];
    inSeq(list, function (o) { return bought(o).then(function () { if (!(edits[o.id] || {}).over) done.push(first(o)); }); }).then(function () {
      var over = list.filter(function (o) { return (edits[o.id] || {}).over; }).map(first);
      batchMsg((done.length ? 'Marked bought: ' + done.join(', ') + '. ' : '') +
        (over.length ? over.join(', ') + ' came to more than they said is OK. Tap \u201cAsk to approve\u201d on their order.' : ''));
      btn.disabled = false; refresh();
    });
  });
  $('b-drop').addEventListener('click', function () {
    var list = batchLists(mine()).drop;
    if (!list.length) return;
    var btn = $('b-drop'); btn.disabled = true; batchMsg('Working\u2026'); err('run-err', '');
    var done = [];
    inSeq(list, function (o) { return delivered(o).then(function () { done.push(first(o)); }); }).then(function () {
      batchMsg(done.length ? 'Dropped off: ' + done.join(', ') + '.' : '');
      btn.disabled = false; refresh();
    });
  });
  $('b-remind').addEventListener('click', function () { remind(batchLists(mine()).unpaid); });
  function remind(list) {
    err('run-err', '');
    return Promise.all(list.map(function (o) {
      return req('/v1/orders/' + o.id + '/remind-pay', { method: 'POST' }).then(function () { return true; }, function (e) { return e.message; });
    })).then(function (r) {
      var n = r.filter(function (x) { return x === true; }).length;
      var why = r.filter(function (x) { return x !== true; })[0];
      batchMsg(n ? 'Reminded ' + n + (n === 1 ? ' person' : ' people') + ' to pay you back.' : (why || 'Nothing to remind them about.'));
      if (!n) window.scrollTo(0, 0);
    });
  }
  function fail(e) { err('run-err', e.message); window.scrollTo(0, document.body.scrollHeight); throw e; }
  function act(o, step, body) {
    err('run-err', '');
    return req('/v1/orders/' + o.id + '/' + step, { method: 'POST', body: body }).then(refresh).catch(fail);
  }
  function loadDirect(id) {
    if (direct[id] === false) return;
    direct[id] = false;
    req('/v1/orders/' + id + '/direct').then(function (d) { direct[id] = d; renderRun(); }).catch(function () { delete direct[id]; });
  }

  function bought(o) {
    err('run-err', '');
    var ed = edits[o.id] || { off: {}, price: {} };
    var off = Object.keys(ed.off).map(Number);
    if (off.length === (o.items || []).length) {
      if (!window.confirm('Nothing on this order was available? It\u2019ll be cancelled and nothing charged.')) return Promise.resolve();
    }
    var prices = {};
    (o.items || []).forEach(function (it) {
      var v = ed.price[it.id];
      if (v != null && !ed.off[it.id] && Math.abs(v - it.price) >= 0.005) prices[String(it.id)] = Math.round(v * 100) / 100;
    });
    return here().then(function (p) {
      var body = { actor_id: me.id };
      if (off.length) body.unavailable_item_ids = off;
      if (Object.keys(prices).length) body.item_prices = prices;
      if (p) { body.lat = p.lat; body.lng = p.lng; }
      return req('/v1/orders/' + o.id + '/purchase', { method: 'POST', body: body, web: true }).catch(function (e) {
        // Over what they said is OK: offer to ask instead of a dead end.
        if (e.status === 400 && /approve/i.test(e.message)) { ed.over = true; renderRun(); return 'over'; }
        throw e;
      }).then(function (r) {
        if (r === 'over') return;
        delete edits[o.id];
        if (!p) err('run-err', 'Location was off, so this run won\u2019t earn Run Points. Allow location for retailrun.app next time.');
        refresh();
      });
    }).catch(fail);
  }
  function askApproval(o) {
    err('run-err', '');
    var ed = edits[o.id] || { off: {}, price: {} };
    var off = Object.keys(ed.off).map(Number), prices = {};
    (o.items || []).forEach(function (it) {
      var v = ed.price[it.id];
      if (v != null && !ed.off[it.id] && Math.abs(v - it.price) >= 0.005) prices[String(it.id)] = Math.round(v * 100) / 100;
    });
    return here().then(function (p) {
      var body = { actor_id: me.id };
      if (off.length) body.unavailable_item_ids = off;
      if (Object.keys(prices).length) body.item_prices = prices;
      if (p) { body.lat = p.lat; body.lng = p.lng; }
      return req('/v1/orders/' + o.id + '/approval', { method: 'POST', body: body, web: true });
    }).then(function () { ed.over = false; refresh(); }).catch(fail);
  }
  function delivered(o) {
    err('run-err', '');
    return here().then(function (p) {
      var body = { actor_id: me.id };
      if (p) { body.lat = p.lat; body.lng = p.lng; }
      return req('/v1/orders/' + o.id + '/deliver', { method: 'POST', body: body }).then(refresh);
    }).catch(fail);
  }

  // Receipt: one photo fills in prices for every order still to buy.
  $('scan').addEventListener('change', function () {
    var f = $('scan').files && $('scan').files[0];
    if (!f) return;
    var target = mine().filter(function (o) { return o.status === 'accepted'; })[0];
    if (!target) return;
    var msg = $('scan-msg'); msg.textContent = 'Reading the receipt…'; msg.className = 'small'; show('scan-msg', true);
    var fd = new FormData(); fd.append('photo', f, f.name || 'receipt.jpg');
    req('/v1/orders/' + target.id + '/receipt', { method: 'POST', form: fd }).then(function (d) {
      var hits = 0;
      (d.orders || []).forEach(function (ro) {
        var ed = edits[ro.order_id] || (edits[ro.order_id] = { off: {}, price: {} });
        ed.hit = ed.hit || {};
        (ro.items || []).forEach(function (it) {
          if (it.receipt_price != null) { ed.price[it.order_item_id] = Number(it.receipt_price); ed.hit[it.order_item_id] = true; hits++; }
        });
      });
      msg.textContent = hits ? 'Filled in ' + hits + ' price' + (hits === 1 ? '' : 's') + ' from the receipt (outlined in green). Check them, then tap Bought it.'
        : 'Couldn\u2019t match prices on that photo. Type any that changed, or try another photo.';
      renderRun();
    }).catch(function (e) { msg.textContent = e.message; msg.className = 'small err'; })
      .then(function () { $('scan').value = ''; });
  });

  // Order link to text.
  $('share').addEventListener('click', function () {
    var b = $('share'); b.disabled = true;
    (link ? Promise.resolve(link) : req('/v1/runs/' + run.announcement_id + '/link', { method: 'POST' }))
      .then(function (d) {
        link = d;
        var text = d.message || ('I\u2019m at ' + run.store_name + '. Want anything? ' + d.url);
        if (navigator.share) return navigator.share({ text: text }).catch(function () {});
        if (navigator.clipboard) return navigator.clipboard.writeText(text).then(function () {
          $('share-msg').textContent = 'Copied. Paste it into your group chat: ' + d.url; show('share-msg', true);
        });
        $('share-msg').textContent = text; show('share-msg', true);
      })
      .catch(function (e) { err('run-err', e.message); })
      .then(function () { b.disabled = false; });
  });
  $('close').addEventListener('click', function () {
    if (!window.confirm('Stop taking new orders? You can still finish the ones you have.')) return;
    req('/v1/runs/' + run.announcement_id + '/close', { method: 'POST' })
      .then(function (d) { run.closes_at = d.closes_at; renderRun(); })
      .catch(function (e) { err('run-err', e.message); });
  });
  $('new-run').addEventListener('click', openStart);
  document.addEventListener('visibilitychange', function () { if (!document.hidden && run) refresh(); });

  boot();
})();
