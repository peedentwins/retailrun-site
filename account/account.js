// RetailRun account page: sign in, link a Ronin wallet, see boosts, claim
// season $RUN, delete the account. Same API and sign-in as the app.
(function () {
  'use strict';
  // AUDIT FIX (Dec 2026): never run inside someone else's frame, so another
  // site can't overlay this page and trick a click.
  if (window.top !== window.self) { document.documentElement.style.display = 'none'; return; }
  var API = 'https://re-bb44750bd55f4f1ca9f14435a470b105.ecs.us-west-2.on.aws';
  var $ = function (id) { return document.getElementById(id); };
  function show(id, on) { $(id).classList.toggle('hidden', !on); }
  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, String(v)); } catch (e) {} }
  function el(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
  function clear(n) { while (n.firstChild) n.removeChild(n.firstChild); return n; }
  function msg(id, text) { var n = $(id); n.textContent = text || ''; n.classList.toggle('hidden', !text); }
  function fmt(n, d) { return Number(n || 0).toLocaleString(undefined, { maximumFractionDigits: d == null ? 2 : d }); }
  function shortAddr(a) { a = String(a || '').replace(/^ronin:/, '0x'); return a.length > 14 ? a.slice(0, 8) + '…' + a.slice(-6) : a; }
  function toHexAddr(a) { return String(a || '').replace(/^ronin:/i, '0x').toLowerCase(); }

  // Same key as the order-link page, so someone who ordered there is already signed in.
  var token = lsGet('rr_web_token');
  var me = null, nft = null, seasonMe = null, season = null, chainId = null;

  function req(path, opts) {
    opts = opts || {};
    var h = { 'Content-Type': 'application/json' };
    if (token) h.Authorization = 'Bearer ' + token;
    return fetch(API + path, { method: opts.method || 'GET', headers: h,
      body: opts.body ? JSON.stringify(opts.body) : undefined })
      .then(function (r) {
        return r.text().then(function (t) {
          var d = null;
          try { d = t ? JSON.parse(t) : null; } catch (e) {}
          if (!r.ok) {
            if (r.status === 401 && path !== '/v1/auth/login') { signOut(); }
            var m = d && typeof d.detail === 'string' ? d.detail
              : (r.status === 422 ? 'Please check what you entered.' : 'Something went wrong (' + r.status + '). Please try again.');
            var e2 = new Error(m); e2.status = r.status; throw e2;
          }
          return d;
        });
      });
  }

  function view(which) {
    ['loading', 'signin', 'dash', 'deleted'].forEach(function (id) { show(id, id === which); });
    show('signout', which === 'dash');
    document.body.classList.toggle('wide', which === 'dash');
  }

  function signOut() {
    token = null; me = null; nft = null; seasonMe = null;
    lsSet('rr_web_token', null);
    view('signin');
  }
  $('signout').addEventListener('click', signOut);

  // ── Sign in ───────────────────────────────────────────────────────────────
  $('signin-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var email = $('email').value.trim(), pw = $('password').value;
    if (!email || !pw) { msg('signin-err', 'Enter your email and password.'); return; }
    msg('signin-err', '');
    $('signin-btn').disabled = true; $('signin-btn').textContent = 'Signing in…';
    req('/v1/auth/login', { method: 'POST', body: { email: email, password: pw } })
      .then(function (t) {
        token = t.access_token; lsSet('rr_web_token', token);
        $('password').value = '';
        return load();
      })
      .catch(function (err) { msg('signin-err', err.message); })
      .then(function () { $('signin-btn').disabled = false; $('signin-btn').textContent = 'Sign in'; });
  });

  // ── Load everything ─────────────────────────────────────────────────────────
  function load() {
    view('loading');
    return req('/v1/auth/me').then(function (u) {
      me = u;
      $('hello').textContent = 'Hi, ' + String(u.display_name || '').split(' ')[0];
      $('who').textContent = 'Signed in as ' + u.email;
      view('dash');
      loadPoints(); loadSeasonInfo(); loadPayouts(); loadCredit(); loadHandles(); loadRunChecks(); loadWallet(); loadSeason(); loadChain();
      loadOrders();
      // Came here to sign in on the way to an order: go back to it.
      var nx = /[?&]next=([^&]+)/.exec(location.search);
      if (nx) { var dest = decodeURIComponent(nx[1]); if (/^\/r\/\?o=\d+$/.test(dest)) { location.href = dest; } }
    }).catch(function () { signOut(); });
  }

  function loadChain() {
    req('/v1/payments/config').then(function (c) { chainId = c && c.chain_id; }).catch(function () {});
  }

  function mult(m) { return parseFloat(Number(m || 1).toFixed(2)) + '×'; }
  function daysLeft(iso) {
    if (!iso) return null;
    return Math.max(0, Math.ceil((new Date(iso) - Date.now()) / 86400000));
  }

  function loadPoints() {
    req('/v1/points/me').then(function (p) {
      // Older servers only send `balance` (all time); use it for both.
      var lifetime = p.lifetime_points != null ? p.lifetime_points : p.balance;
      var seasonPts = p.season_points != null ? p.season_points : p.balance;
      $('pts').textContent = fmt(seasonPts, 0);
      $('pts-all').textContent = fmt(lifetime, 0);
      $('runs').textContent = fmt(p.completed_runs, 0);
      if (p.season_active === false) {
        $('season-badge').textContent = 'Between seasons';
        $('season-left').textContent = 'No season';
      } else {
        $('season-badge').textContent = p.season_label || 'This season';
        var d = daysLeft(p.season_ends_at);
        $('season-left').textContent = d == null ? '—' : d + (d === 1 ? ' day' : ' days');
      }
      // Next run milestone
      var m = p.next_reward;
      show('ms-wrap', !!m);
      status('st-ms', m ? m.current + ' of ' + m.target + ' runs' : 'All reached ✓', m ? '' : 'ok');
      if (m) {
        $('ms-label').textContent = m.label;
        $('ms-count').textContent = m.current + '/' + m.target;
        $('ms-fill').style.width = Math.min(100, Math.round(m.current / Math.max(1, m.target) * 100)) + '%';
        $('ms-hint').textContent = m.remaining + ' more to earn +' + fmt(m.reward_points, 0) + ' pts';
      }
      renderTier(p, seasonPts);
      renderHistory(p.recent || []);
      renderEarn(p.how_to_earn || []);
    }).catch(function () {});
    loadLeaderboard();
  }

  var FALLBACK_TIERS = [
    { name: 'Starter', threshold: 0, multiplier: 1 }, { name: 'Regular', threshold: 1000, multiplier: 1.2 },
    { name: 'Pro', threshold: 5000, multiplier: 1.5 }, { name: 'Elite', threshold: 15000, multiplier: 2 },
    { name: 'Legend', threshold: 40000, multiplier: 2.5 }];

  function renderTier(p, pts) {
    var tiers = (p.tiers && p.tiers.length) ? p.tiers : FALLBACK_TIERS;
    var cur = tiers[0];
    tiers.forEach(function (t) { if (pts >= t.threshold) cur = t; });
    var next = null;
    for (var i = 0; i < tiers.length; i++) { if (tiers[i].threshold > pts) { next = tiers[i]; break; } }
    $('tier-badge').textContent = cur.name + ' · ' + mult(cur.multiplier);
    var prog = next ? Math.min(1, (pts - cur.threshold) / Math.max(1, next.threshold - cur.threshold)) : 1;
    renderRoute(tiers, cur, prog, !!next);
    $('ov-next').textContent = next
      ? cur.name + ' tier, ' + mult(cur.multiplier) + ' on season rewards. ' + fmt(next.threshold - pts, 0) + ' more points to ' + next.name + '.'
      : 'Top tier this season: ' + mult(cur.multiplier) + ' on season rewards.';
    $('tier-next').textContent = next
      ? fmt(next.threshold - pts, 0) + ' more season points to ' + next.name + ' (' + mult(next.multiplier) + ')'
      : 'Top tier reached 🎉';
    var list = clear($('tier-list'));
    tiers.forEach(function (t) {
      var r = el('div', 'row');
      var n = el('div', 'n'); n.appendChild(el('b', null, t.name + (t.name === cur.name ? '  ← you' : '')));
      n.appendChild(el('span', null, fmt(t.threshold, 0) + ' pts'));
      r.appendChild(n);
      r.appendChild(el('span', 'mult' + (pts >= t.threshold ? '' : ' off'), mult(t.multiplier)));
      list.appendChild(r);
    });
  }

  function lbRow(e) {
    var r = el('div', 'row' + (e.is_me ? ' me' : ''));
    r.appendChild(el('span', 'lb-rank' + (e.rank <= 3 ? ' top' : ''), String(e.rank)));
    var n = el('div', 'n'); n.appendChild(el('b', null, e.display_name + (e.is_me ? ' (you)' : '')));
    n.appendChild(el('span', null, e.tier));
    r.appendChild(n);
    r.appendChild(el('span', 'pts', fmt(e.points, 0) + ' pts'));
    return r;
  }

  function loadLeaderboard() {
    req('/v1/points/leaderboard?limit=25').then(function (lb) {
      $('lb-scope').textContent = lb.scope === 'all_time' ? 'All time' : (lb.season_label || 'This season');
      var list = clear($('lb-list'));
      var rows = lb.entries || [];
      if (!rows.length) {
        list.appendChild(el('p', 'small muted', 'No one has earned points this season yet. Complete a run in the app to take the top spot.'));
        return;
      }
      rows.forEach(function (e) { list.appendChild(lbRow(e)); });
      var mine = rows.some(function (e) { return e.is_me; });
      if (lb.me && !mine) {
        list.appendChild(el('p', 'small muted', '…'));
        list.appendChild(lbRow(lb.me));
      } else if (!lb.me) {
        list.appendChild(el('p', 'small muted', 'You’re not on the board yet. Earn points this season to get ranked.'));
      }
      list.appendChild(el('p', 'small muted', (lb.total_ranked || rows.length) + ' people ranked. Names show first name and last initial.'));
    }).catch(function () { clear($('lb-list')).appendChild(el('p', 'small muted', 'Couldn’t load the leaderboard just now.')); });
  }

  function renderHistory(rows) {
    var list = clear($('hist-list'));
    if (!rows.length) { list.appendChild(el('p', 'small muted', 'No points yet. Complete a run or an order in the app.')); return; }
    rows.slice(0, 25).forEach(function (e) {
      var r = el('div', 'row');
      var n = el('div', 'n'); n.appendChild(el('b', null, e.label));
      n.appendChild(el('span', null, e.category + (e.created_at ? ' · ' + new Date(e.created_at).toLocaleDateString() : '')));
      r.appendChild(n);
      r.appendChild(el('span', 'pts', '+' + fmt(e.points, 0)));
      list.appendChild(r);
    });
  }

  function renderEarn(rules) {
    var list = clear($('earn-list'));
    rules.forEach(function (g) {
      var r = el('div', 'row');
      var n = el('div', 'n'); n.appendChild(el('b', null, g.label)); n.appendChild(el('span', null, g.category));
      r.appendChild(n);
      r.appendChild(el('span', 'pts dim', g.points));
      list.appendChild(r);
    });
  }

  // Season name / days left now come from /points/me; keep /season/current
  // for the claim step.
  function loadSeasonInfo() {
    req('/v1/season/current').then(function (s) { season = s; }).catch(function () {});
  }

  function status(id, text, cls) {
    var n = $(id); if (!n) return;
    n.textContent = text; n.className = 'st-v' + (cls ? ' ' + cls : '');
  }

  // Tiers drawn as a route with equal-spaced stops; the You marker sits
  // inside the segment you're on, as far along as your points.
  function renderRoute(tiers, cur, prog, hasNext) {
    var box = clear($('ov-route'));
    var last = tiers.length - 1, idx = 0;
    tiers.forEach(function (t, i) { if (t.name === cur.name) idx = i; });
    var at = last ? ((idx + (hasNext ? prog : 0)) / last) * 100 : 100;
    box.appendChild(el('div', 'line'));
    var done = el('div', 'done'); done.style.width = at + '%'; box.appendChild(done);
    tiers.forEach(function (t, i) {
      var st = el('div', 'stop' + (i <= idx ? ' on' : '') + (i === 0 ? ' first' : '') + (i === last ? ' last' : ''));
      st.style.left = (last ? (i / last) * 100 : 0) + '%';
      st.appendChild(el('i'));
      st.appendChild(el('b', null, t.name));
      st.appendChild(el('span', null, mult(t.multiplier)));
      box.appendChild(st);
    });
    var you = el('div', 'you'); you.style.left = at + '%'; box.appendChild(you);
  }

  // ── Tabs ──────────────────────────────────────────────────────────────────
  var TABS = ['overview', 'orders', 'rewards', 'payouts', 'wallet', 'account'];
  function openTab(name, focus) {
    if (TABS.indexOf(name) < 0) name = 'overview';
    TABS.forEach(function (t) {
      var on = t === name;
      $('tab-' + t).setAttribute('aria-selected', on ? 'true' : 'false');
      $('tab-' + t).tabIndex = on ? 0 : -1;
      show('panel-' + t, on);
    });
    try { history.replaceState(null, '', '#' + name); } catch (e) {}
    var top = $('tabs').getBoundingClientRect().top;
    if (top < 0 || window.scrollY > $('dash').offsetTop + 200) window.scrollTo(0, Math.max(0, $('dash').offsetTop));
    if (focus) $('tab-' + name).focus();
  }
  TABS.forEach(function (t, i) {
    $('tab-' + t).addEventListener('click', function () { openTab(t); });
    $('tab-' + t).addEventListener('keydown', function (e) {
      var k = e.key, n = null;
      if (k === 'ArrowRight') n = TABS[(i + 1) % TABS.length];
      else if (k === 'ArrowLeft') n = TABS[(i - 1 + TABS.length) % TABS.length];
      else if (k === 'Home') n = TABS[0];
      else if (k === 'End') n = TABS[TABS.length - 1];
      if (n) { e.preventDefault(); openTab(n, true); }
    });
  });
  Array.prototype.forEach.call(document.querySelectorAll('[data-goto]'), function (b) {
    b.addEventListener('click', function () { openTab(b.getAttribute('data-goto'), true); });
  });

  // ── Orders (Jan 1 2027) ─────────────────────────────────────────────────────
  // The requester's own orders, with what (if anything) they need to do next.
  var STATUS_TXT = { requested: 'Sent', accepted: 'Runner on it', purchased: 'Bought', delivered: 'Dropped off',
                     completed: 'Done', cancelled: 'Cancelled', declined: 'Declined' };
  function nextStep(o) {
    var who = String(o.runner_name || 'your runner').split(' ')[0];
    if (o.status === 'accepted' && o.approval_status === 'pending') return 'Approve the new total';
    if (o.status === 'purchased' && o.pay_method === 'direct' && o.payment_status !== 'direct_paid' && o.payment_status !== 'direct_sent') return 'Pay ' + who;
    if (o.status === 'purchased' && o.pay_method === 'crypto' && !o.crypto_tx) return 'Pay ' + who + ' in crypto';
    if (o.status === 'delivered') return 'Confirm you got it';
    if (o.status === 'purchased' && o.runner_here_at) return who + ' is outside';
    return null;
  }
  var ordersTimer = null;
  function loadOrders() {
    return req('/v1/orders?role=requester&limit=50').then(function (d) {
      var list = ((d && d.orders) || []).filter(function (o) { return me && o.requester_id === me.id; });
      var box = $('o-list'); box.textContent = '';
      show('o-empty', list.length === 0); msg('o-err', '');
      var live = 0, act = 0;
      list.forEach(function (o) {
        var step = nextStep(o);
        if (['requested', 'accepted', 'purchased', 'delivered'].indexOf(o.status) >= 0) live += 1;
        if (step) act += 1;
        var a = el('a', 'ord' + (step ? ' act' : '')); a.href = '/r/?o=' + o.id;
        var top = el('div', 'ord-top');
        top.appendChild(el('b', null, (o.store_name || 'Order') + ' \u00b7 #' + o.id));
        var done = o.status === 'completed' || o.status === 'cancelled' || o.status === 'declined';
        top.appendChild(el('span', 'badge' + (step ? ' ok' : done ? '' : ' wait'), STATUS_TXT[o.status] || o.status));
        a.appendChild(top);
        var names = (o.items || []).map(function (i) { return i.name + (i.note ? ' (' + i.note + ')' : ''); }).join(', ');
        var when = o.created_at ? new Date(o.created_at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
        a.appendChild(el('p', 'ord-items', names + ' \u00b7 $' + Number(o.total || 0).toFixed(2) + (o.runner_name ? ' \u00b7 ' + o.runner_name : '') + (when ? ' \u00b7 ' + when : '')));
        if (step) a.appendChild(el('span', 'ord-act', step));
        box.appendChild(a);
      });
      $('o-count').textContent = live ? live + ' in progress' : list.length + ' total';
      show('orders-dot', act > 0);
      clearTimeout(ordersTimer);
      if (live) ordersTimer = setTimeout(function () { if (token) loadOrders(); }, 15000);
    }).catch(function (e) { msg('o-err', e.message); });
  }

  // ── Getting paid (runner payouts through Stripe) ───────────────────────────
  // Same endpoints as the app's Profile. Checking the status also sends any
  // payout that was waiting on setup, so finishing here pays out right away.
  function payoutState(which) {
    ['p-loading', 'p-ready', 'p-review', 'p-none'].forEach(function (id) { show(id, id === which); });
    show('p-recheck', which === 'p-none' || which === 'p-review');
  }

  function loadPayouts() {
    payoutState('p-loading'); msg('p-err', '');
    $('p-badge').textContent = '—'; $('p-badge').className = 'badge';
    return req('/v1/payments/connect/status').then(function (s) {
      loadCashout(s && s.payouts_enabled);
      if (s && s.payouts_enabled) {
        payoutState('p-ready'); $('p-badge').textContent = 'Ready ✓'; $('p-badge').className = 'badge ok';
        status('st-pay', 'Bank connected ✓', 'ok');
      } else if (s && s.onboarded) {
        payoutState('p-review'); $('p-badge').textContent = 'In review'; $('p-badge').className = 'badge wait';
        status('st-pay', 'Stripe is reviewing', 'wait');
      } else {
        payoutState('p-none'); $('p-badge').textContent = 'Not set up';
        status('st-pay', 'Not set up');
      }
    }).catch(function (e) {
      payoutState('p-none'); $('p-badge').textContent = 'Not set up'; status('st-pay', 'Not set up');
      msg('p-err', e.status === 503 ? 'Payouts aren’t switched on yet. Please try again later.' : e.message);
    });
  }

  function openStripe(btn) {
    var label = btn.textContent;
    btn.disabled = true; btn.textContent = 'Opening Stripe…'; msg('p-err', '');
    req('/v1/payments/connect/onboard', { method: 'POST' })
      .then(function (d) {
        if (!d || !d.onboarding_url || !/^https:\/\/connect\.stripe\.com\//.test(d.onboarding_url)) {
          throw new Error('We couldn’t open Stripe just now. Please try again.');
        }
        location.href = d.onboarding_url; // Stripe sends them back to retailrun.app/payouts/
      })
      .catch(function (e) { msg('p-err', e.message); btn.disabled = false; btn.textContent = label; });
  }
  $('p-start').addEventListener('click', function () { openStripe(this); });
  $('p-continue').addEventListener('click', function () { openStripe(this); });
  $('p-recheck').addEventListener('click', function () {
    var b = this; b.disabled = true;
    loadPayouts().then(function () { b.disabled = false; });
  });

  // ── RetailRun credit (pays RetailRun's fee when you pay runners directly) ──
  function money(v) { return '$' + Number(v || 0).toFixed(2); }

  // ── Points paused? (location-verified runs) ──────────────────────────────
  function loadRunChecks() {
    return req('/v1/me/run-checks').then(function (r) {
      var box = $('rc-paused');
      show('rc-paused', !!(r && r.paused));
      if (!r || !r.paused) return;
      clear(box);
      box.appendChild(el('b', null, 'Run Points paused. '));
      box.appendChild(document.createTextNode('Two runs this week didn’t check out with location. Complete ' + r.needed +
        ' real runs (tap Bought it at the store, then Delivered with your friend) and points turn back on. Done so far: ' +
        r.clean_runs + ' of ' + r.needed + '.'));
    }).catch(function () {});
  }

  // ── Cash out card-order money (Stripe's costs come out of it) ──────────────
  var coQuote = null, bankReady = false;
  function coLine(ul, label, amt) {
    var li = el('li'); li.appendChild(el('span', null, label)); li.appendChild(el('b', null, amt)); ul.appendChild(li);
  }
  function loadCashout(ready) {
    if (ready !== undefined) bankReady = !!ready;
    return req('/v1/payouts/cashout').then(function (q) {
      coQuote = q;
      var any = q.ready > 0 || (q.held || []).length || (q.history || []).length;
      show('co-box', !!any);
      if (!any) return;
      $('co-ready').textContent = money(q.ready);
      var heldAmt = (q.held || []).reduce(function (a, h) { return a + (h.amount || 0); }, 0);
      $('co-sub').textContent = 'ready to cash out' + (heldAmt ? ' · ' + money(heldAmt) + ' more on the new-runner hold' : '');
      var ul = clear($('co-break'));
      if (q.ready > 0) {
        coLine(ul, 'Stripe payout fee (25¢ + 0.25%)', '−' + money(q.fee_payout));
        if (q.fee_monthly) coLine(ul, 'Stripe monthly fee (first cash-out this month)', '−' + money(q.fee_monthly));
        coLine(ul, 'To your bank', money(q.net));
      }
      msg('co-err', q.ready > 0 && q.why_not ? q.why_not : (q.ready > 0 && !bankReady ? 'Connect your bank above to cash out.' : ''));
      $('co-btn').textContent = 'Cash out ' + money(q.net);
      $('co-btn').disabled = !(q.can_cash_out && bankReady);
      show('co-btn', q.ready > 0);
      var h = clear($('co-hist'));
      (q.history || []).slice(0, 5).forEach(function (c) {
        coLine(h, (c.created_at ? new Date(c.created_at).toLocaleDateString([], { month: 'short', day: 'numeric' }) : '') +
          ' · ' + money(c.fees) + ' fees' + (c.status !== 'paid' ? ' · ' + c.status : ''), money(c.net));
      });
    }).catch(function () { show('co-box', false); });
  }
  $('co-btn').addEventListener('click', function () {
    var q = coQuote; if (!q || !q.can_cash_out) return;
    var text = 'Cash out ' + money(q.net) + '?\n\n' + money(q.ready) + ' earned\n− ' + money(q.fee_payout) + ' Stripe payout fee' +
      (q.fee_monthly ? '\n− ' + money(q.fee_monthly) + ' Stripe monthly fee (first cash-out this month)' : '') +
      '\n= ' + money(q.net) + ' to your bank, usually in 2 business days.';
    if (!window.confirm(text)) return;
    var b = this; b.disabled = true; b.textContent = 'Cashing out…'; msg('co-err', ''); msg('co-ok', '');
    req('/v1/payouts/cashout', { method: 'POST', body: { expected_net: q.net } })
      .then(function (r) {
        msg('co-ok', r.failed ? money(r.sent) + ' is on its way. Part of it didn’t go through; RetailRun support will sort it out.'
          : money(r.net) + ' is on its way to your bank.');
      })
      .catch(function (e) { msg('co-err', e.message); })
      .then(function () { loadCashout(); });
  });
  function loadCredit() {
    return req('/v1/credit/me').then(function (c) {
      $('c-bal').textContent = money(c.balance);
      $('c-held').textContent = c.held ? money(c.held) + ' set aside for orders in progress' : '';
      var b = $('cr-badge');
      show('c-bonus', !c.has_loaded);
      show('c-refund', c.balance > 0); $('c-refund').textContent = 'Refund my ' + money(c.balance) + ' unused credit';
      creditNow = c;
      if (!c.has_loaded) { b.textContent = 'Not started'; b.className = 'badge'; }
      else if (c.needs_reload) { b.textContent = 'Running low'; b.className = 'badge wait'; }
      else { b.textContent = 'Ready ✓'; b.className = 'badge ok'; }
      var ul = clear($('c-activity'));
      (c.activity || []).slice(0, 8).forEach(function (a) {
        var li = el('li'); li.appendChild(el('span', null, a.note || ''));
        li.appendChild(el('b', null, (a.amount >= 0 ? '+' : '−') + money(Math.abs(a.amount))));
        ul.appendChild(li);
      });
    }).catch(function (e) { msg('c-err', e.message); });
  }
  Array.prototype.forEach.call(document.querySelectorAll('[data-credit]'), function (btn) {
    btn.addEventListener('click', function () {
      var label = btn.textContent; btn.disabled = true; btn.textContent = 'Opening Stripe…';
      msg('c-err', ''); msg('c-ok', '');
      req('/v1/credit/checkout', { method: 'POST', body: { amount_dollars: Number(btn.getAttribute('data-credit')) } })
        .then(function (d) {
          if (!d || !/^https:\/\/checkout\.stripe\.com\//.test(d.checkout_url || '')) throw new Error('We couldn’t open Stripe just now. Please try again.');
          location.href = d.checkout_url;
        })
        .catch(function (e) { msg('c-err', e.message); btn.disabled = false; btn.textContent = label; });
    });
  });
  var creditNow = null;
  $('c-refund').addEventListener('click', function () {
    var c = creditNow; if (!c || !(c.balance > 0)) return;
    var text = 'Refund ' + money(c.balance) + ' to your card?\n\nIt usually shows up within 5 to 10 business days.' +
      (c.held ? ' The ' + money(c.held) + ' set aside for orders in progress comes back to your credit when they finish.' : '') +
      ' If you haven’t used credit on a run yet, the 500-point load bonus is taken back.';
    if (!window.confirm(text)) return;
    var b = this; b.disabled = true; msg('c-err', ''); msg('c-ok', '');
    req('/v1/credit/refund', { method: 'POST' })
      .then(function (r) {
        msg('c-ok', money(r.refunded) + ' is going back to your card.' +
          (r.partial ? ' Part of it couldn’t be refunded automatically; RetailRun support will sort it out.' : ''));
      })
      .catch(function (e) { msg('c-err', e.message); })
      .then(function () { b.disabled = false; loadCredit(); });
  });
  // Back from Stripe's page: ?credit=<session id> (or =cancelled).
  function creditReturn() {
    var m = /[?&]credit=([^&#]+)/.exec(location.search);
    if (!m) return;
    var sid = decodeURIComponent(m[1]);
    try { history.replaceState(null, '', location.pathname + '#payouts'); } catch (e) {}
    openTab('payouts');
    if (sid === 'cancelled') { msg('c-err', 'No credit added — checkout was cancelled.'); return; }
    msg('c-ok', 'Adding your credit…');
    req('/v1/credit/checkout/confirm', { method: 'POST', body: { session_id: sid } })
      .then(function (r) {
        msg('c-ok', r && r.paid ? 'Credit added. Your balance is ' + money(r.balance) + '.' : 'Stripe is still confirming. Your credit will show up in a minute.');
        loadCredit();
        if (!(r && r.paid)) setTimeout(loadCredit, 15000);
      })
      .catch(function (e) { msg('c-ok', ''); msg('c-err', e.message); });
  }

  // ── Get paid directly (Apple Cash, Venmo, Cash App, Zelle, PayPal) ──────────
  var APPS = ['apple_cash', 'venmo', 'cashapp', 'zelle', 'paypal'];
  function fillHandles(d) {
    var h = (d && d.methods) || {};
    APPS.forEach(function (k) { $('d-' + k).value = h[k] || ''; });
    var others = (d && d.others) || [];
    [0, 1, 2].forEach(function (i) {
      var o = others[i] || {};
      $('d-o' + i + '-name').value = o.name || ''; $('d-o' + i + '-handle').value = o.handle || ''; $('d-o' + i + '-link').value = o.link || '';
    });
    $('d-cash').checked = !!(d && d.cash);
    var on = d && d.accepts_direct;
    $('d-badge').textContent = on ? 'On ✓' : 'Not set up'; $('d-badge').className = on ? 'badge ok' : 'badge';
  }
  function loadHandles() { return req('/v1/me/payment-methods').then(fillHandles).catch(function () {}); }
  $('d-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var body = {}; APPS.forEach(function (k) { body[k] = $('d-' + k).value.trim(); });
    body.others = [0, 1, 2].map(function (i) {
      return { name: $('d-o' + i + '-name').value.trim(), handle: $('d-o' + i + '-handle').value.trim(), link: $('d-o' + i + '-link').value.trim() };
    }).filter(function (o) { return o.name || o.handle || o.link; });
    body.cash = $('d-cash').checked;
    var b = $('d-save'); b.disabled = true; b.textContent = 'Saving…'; msg('d-err', ''); msg('d-ok', '');
    req('/v1/me/payment-methods', { method: 'PUT', body: body })
      .then(function (d) {
        fillHandles(d);
        msg('d-ok', d.accepts_direct ? 'Saved. Friends can now pay you directly.' : 'Saved. Friends will pay you by card through RetailRun.');
      })
      .catch(function (e2) { msg('d-err', e2.message); })
      .then(function () { b.disabled = false; b.textContent = 'Save'; });
  });

  // ── Credit with USDC on Ronin (Dec 31 2026) ─────────────────────────────────
  var usdc = null;
  function loadUsdc() {
    return req('/v1/credit/usdc').then(function (u) {
      usdc = u;
      show('u-off', !u.enabled); show('u-nowallet', u.enabled && !u.wallet_verified); show('u-ready', u.enabled && u.wallet_verified);
      if (u.enabled && u.wallet_verified) {
        $('u-mine').textContent = u.your_wallet.slice(0, 8) + '\u2026' + u.your_wallet.slice(-6);
        $('u-addr').textContent = u.wallet;
        show('u-send', !!provider());
      }
    }).catch(function () {});
  }
  $('u-box').addEventListener('toggle', function () { if ($('u-box').open) loadUsdc(); });
  $('u-towallet').addEventListener('click', function (e) { e.preventDefault(); openTab('wallet'); });
  $('u-copy').addEventListener('click', function () {
    try { navigator.clipboard.writeText(usdc.wallet); $('u-copy').textContent = 'Copied'; } catch (e) { $('u-copy').textContent = usdc.wallet; }
  });
  function confirmUsdc(tx, tries) {
    return req('/v1/credit/usdc/confirm', { method: 'POST', body: { tx_hash: tx } })
      .then(function (r) { msg('u-ok', 'Added ' + money(r.added) + ' of credit. Your balance is ' + money(r.balance) + '.'); $('u-tx').value = ''; loadCredit(); })
      .catch(function (e) {
        if (/confirming/i.test(e.message) && (tries || 0) < 15) {
          msg('u-ok', 'Confirming on the Ronin network\u2026');
          return new Promise(function (r) { setTimeout(r, 4000); }).then(function () { return confirmUsdc(tx, (tries || 0) + 1); });
        }
        msg('u-ok', ''); throw e;
      });
  }
  $('u-confirm').addEventListener('click', function () {
    var tx = $('u-tx').value.trim(), b = this;
    if (!/^0x[0-9a-fA-F]{64}$/.test(tx)) { msg('u-err', 'Paste the transaction hash from your wallet (starts with 0x, 66 characters).'); return; }
    msg('u-err', ''); b.disabled = true;
    confirmUsdc(tx).catch(function (e) { msg('u-err', e.message); }).then(function () { b.disabled = false; });
  });
  Array.prototype.forEach.call(document.querySelectorAll('[data-usdc]'), function (btn) {
    btn.addEventListener('click', function () {
      var p = provider(); if (!p || !usdc) return;
      var amt = Number(btn.getAttribute('data-usdc')), units = BigInt(amt) * 1000000n, from;
      var pad = function (h) { return ('0'.repeat(64) + h.replace(/^0x/, '')).slice(-64); };
      msg('u-err', ''); msg('u-ok', 'Approve the payment in Ronin Wallet\u2026'); btn.disabled = true;
      p.request({ method: 'eth_requestAccounts' }).then(function (acc) {
        from = acc && acc[0];
        if (!from || from.toLowerCase() !== usdc.your_wallet.toLowerCase()) {
          throw new Error('Switch Ronin Wallet to your linked wallet (' + usdc.your_wallet.slice(0, 8) + '\u2026) first.');
        }
        return p.request({ method: 'eth_chainId' });
      }).then(function (cid) {
        var want = '0x' + Number(usdc.chain_id).toString(16);
        if (String(cid).toLowerCase() !== want) return p.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: want }] });
      }).then(function () {
        return p.request({ method: 'eth_sendTransaction', params: [{ from: from, to: usdc.token_address, value: '0x0',
          data: '0xa9059cbb' + pad(usdc.wallet.toLowerCase()) + pad(units.toString(16)) }] });
      }).then(function (tx) { return confirmUsdc(tx); })
        .catch(function (e) { var m = String((e && e.message) || e); msg('u-ok', ''); msg('u-err', /reject|denied|cancel/i.test(m) ? 'Payment cancelled in your wallet.' : m); })
        .then(function () { btn.disabled = false; });
    });
  });

  // ── Step 1: wallet ───────────────────────────────────────────────────────────
  function provider() {
    if (window.ronin && window.ronin.provider) return window.ronin.provider;
    if (window.ethereum) return window.ethereum;
    return null;
  }

  function loadWallet() {
    return req('/v1/nft/me').then(function (d) {
      nft = d;
      var linked = !!(d && d.wallet_verified && d.wallet);
      show('w-linked', linked); show('w-unlinked', !linked);
      $('w-badge').textContent = linked ? 'Verified ✓' : 'Not linked';
      $('w-badge').className = 'badge' + (linked ? ' ok' : '');
      $('w-num').className = 'num' + (linked ? ' done' : '');
      status('st-wallet', linked ? 'Linked ✓' : 'Not linked', linked ? 'ok' : '');
      if (linked) $('w-addr').textContent = toHexAddr(d.wallet);
      renderBoosts();
      renderClaim();
    }).catch(function (e) { msg('w-err', e.message); });
  }

  function walletErr(e) {
    var m = String((e && e.message) || e || '');
    if (e && (e.code === 4001 || /reject|denied|cancel/i.test(m))) return 'You cancelled in your wallet. Tap the button to try again.';
    return m || 'Something went wrong with the wallet.';
  }

  function linkWallet() {
    var p = provider();
    msg('w-err', ''); msg('w-ok', '');
    if (!p) { show('w-help', true); msg('w-err', 'No Ronin Wallet was found in this browser. See below for how to open this page in one.'); return; }
    var btn = $('w-linked').classList.contains('hidden') ? $('w-connect') : $('w-change');
    var label = btn.textContent;
    btn.disabled = true; btn.textContent = 'Check your wallet…';
    var addr;
    p.request({ method: 'eth_requestAccounts' })
      .then(function (accts) {
        addr = accts && accts[0];
        if (!addr) throw new Error('Your wallet did not share an address.');
        return req('/v1/nft/wallet/challenge', { method: 'POST' });
      })
      .then(function (c) {
        btn.textContent = 'Sign the message in your wallet…';
        return p.request({ method: 'personal_sign', params: [c.message, addr] });
      })
      .then(function (sig) {
        btn.textContent = 'Verifying…';
        return req('/v1/nft/wallet/verify', { method: 'POST', body: { wallet: addr, signature: sig } });
      })
      .then(function () {
        msg('w-ok', 'Wallet linked ✓ Checking it for boosts…');
        return req('/v1/nft/verify', { method: 'POST' }).catch(function () {});
      })
      .then(function () { return loadWallet(); })
      .then(function () { msg('w-ok', 'Wallet linked ✓'); })
      .catch(function (e) { msg('w-err', walletErr(e)); })
      .then(function () { btn.disabled = false; btn.textContent = label; });
  }
  $('w-connect').addEventListener('click', linkWallet);
  $('w-change').addEventListener('click', linkWallet);
  $('w-copy').addEventListener('click', function () {
    var b = this, url = 'https://retailrun.app/account/';
    function done() { b.textContent = 'Copied ✓'; setTimeout(function () { b.textContent = "Copy this page's link"; }, 1800); }
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).then(done).catch(function () { prompt('Copy this link:', url); });
    else prompt('Copy this link:', url);
  });

  // ── Step 2: boosts ───────────────────────────────────────────────────────────
  function boostRow(name, meta, mult, on) {
    var r = el('div', 'row');
    var n = el('div', 'n'); n.appendChild(el('b', null, name)); n.appendChild(el('span', null, meta));
    r.appendChild(n);
    r.appendChild(el('span', 'mult' + (on ? '' : ' off'), '×' + Number(mult || 1).toFixed(2).replace(/\.?0+$/, '')));
    return r;
  }

  function renderBoosts() {
    var list = clear($('b-list'));
    var linked = !!(nft && nft.wallet_verified);
    show('b-locked', !linked); show('b-recheck', linked);
    $('b-num').className = 'num';
    if (!linked) { $('b-badge').textContent = 'Link wallet first'; $('b-badge').className = 'badge'; return; }
    var active = 0;
    (nft.holdings || []).forEach(function (h) {
      if (h.qualified) active += 1;
      list.appendChild(boostRow(h.collection, h.balance + ' held · ' + (h.qualified ? 'boost active' : 'qualifying (needs to be held a while first)'), h.multiplier, h.qualified));
    });
    (nft.tokens || []).forEach(function (t) {
      var meta;
      if (!t.enabled) meta = fmt(t.balance) + ' held · boost coming soon';
      else if (t.qualified) meta = fmt(t.balance) + ' held · boost active' + (t.next_threshold ? ' · hold ' + fmt(t.next_threshold, 0) + ' for ×' + t.next_multiplier : '');
      else meta = fmt(t.balance) + ' held · hold ' + fmt(t.threshold, 0) + ' ' + t.symbol + ' to boost';
      if (t.qualified) active += 1;
      list.appendChild(boostRow(t.symbol === 'RUN' ? '$RUN' : t.name + ' (' + t.symbol + ')', meta, t.multiplier, t.qualified));
    });
    if (!list.firstChild) {
      list.appendChild(el('p', 'small muted', 'Nothing in this wallet earns a boost yet. Holding Axies, Dash NFTs, or 1,000+ RON can boost your season rewards.'));
    }
    if (nft.tokens_error) msg('b-err', 'We couldn’t read your token balances just now. Try "Check my wallet again" in a minute.');
    $('b-badge').textContent = active ? active + ' active' : 'None active';
    $('b-badge').className = 'badge' + (active ? ' ok' : '');
    $('b-num').className = 'num' + (active ? ' done' : '');
  }
  $('b-recheck').addEventListener('click', function () {
    var b = this; b.disabled = true; b.textContent = 'Checking the chain…'; msg('b-err', '');
    req('/v1/nft/verify', { method: 'POST' })
      .then(function () { return loadWallet(); })
      .catch(function (e) { msg('b-err', e.message); })
      .then(function () { b.disabled = false; b.textContent = 'Check my wallet again'; });
  });

  // ── Step 3: claim ────────────────────────────────────────────────────────────
  function loadSeason() {
    req('/v1/season/me').then(function (d) { seasonMe = d; renderClaim(); })
      .catch(function () { seasonMe = null; renderClaim(); });
  }

  function badge(text, cls) {
    $('c-badge').textContent = text; $('c-badge').className = 'badge' + (cls ? ' ' + cls : '');
    status('st-run', text, cls === 'ok' ? 'ok' : (cls === 'wait' ? 'wait' : ''));
  }

  function renderClaim() {
    var body = clear($('c-body'));
    var s = seasonMe;
    $('c-num').className = 'num';
    if (!s || !s.snapshotted) {
      badge('Not open yet');
      body.appendChild(el('p', 'small muted', 'Claiming opens when $RUN goes live. Until then, keep earning Run Points in the app: they’re saved and never expire. Linking your wallet now means you’re ready the day it opens.'));
      return;
    }
    var amt = s.run_allocation || 0;
    var big = el('p', 'big'); big.appendChild(document.createTextNode(fmt(amt))); big.appendChild(el('small', null, '$RUN'));
    body.appendChild(big);
    body.appendChild(el('p', 'small muted', (s.label || ('Season ' + s.season)) + ' · how it was worked out:'));
    var t = el('table', 'breakdown');
    function line(k, v) { if (v == null) return; var tr = el('tr'); tr.appendChild(el('td', null, k)); tr.appendChild(el('td', null, v)); t.appendChild(tr); }
    line('Run Points this season', fmt(s.raw_points, 0));
    if (s.tier) line('Tier (' + s.tier + ')', '×' + (s.tier_weight || 1));
    if (s.nft_multiplier && s.nft_multiplier !== 1) line('NFT boost', '×' + s.nft_multiplier);
    if (s.genesis_boost && s.genesis_boost !== 1) line('Dash Genesis boost', '×' + s.genesis_boost);
    if (s.stipend_points) line('Bonus points', '+' + fmt(s.stipend_points, 0));
    if (s.set_bonus_points) line('Set bonus', '+' + fmt(s.set_bonus_points, 0));
    line('Points after boosts', fmt(s.adjusted_points, 2));
    line('$RUN', fmt(amt));
    body.appendChild(t);

    if (s.distribution_tx) {
      badge('Claimed ✓', 'ok'); $('c-num').className = 'num done';
      body.appendChild(el('p', 'okmsg', 'Sent to your wallet' + (s.wallet ? ' ' + shortAddr(s.wallet) : '') + '.'));
      body.appendChild(el('div', 'addr', 'Transaction ' + s.distribution_tx));
      return;
    }
    if (!(nft && nft.wallet_verified)) {
      badge('Link wallet first', 'wait');
      body.appendChild(el('div', 'warnbox', 'Link your Ronin wallet in step 1 so we know where to send it.'));
      return;
    }
    if (amt <= 0) { badge('Nothing to claim'); return; }
    badge('Ready to claim', 'ok');
    var btn = el('button', 'btn btn-go', 'Claim ' + fmt(amt) + ' $RUN');
    btn.type = 'button';
    btn.addEventListener('click', function () { claim(btn); });
    body.appendChild(btn);
    body.appendChild(el('div', 'warnbox', 'This is a real transaction on Ronin. Your wallet sends it, so you pay a small network fee in RON. It sends your $RUN to ' + shortAddr(nft.wallet) + '. RetailRun can’t reverse it and will never ask for your recovery phrase.'));
  }

  // claim(uint256 seasonId, uint256 amount, uint256 expiry, uint256 nonce, bytes signature)
  var SELECTOR = '988f13a5';
  function pad(hex) { hex = hex.replace(/^0x/, ''); while (hex.length < 64) hex = '0' + hex; return hex; }
  function uint(dec) { return pad(BigInt(dec).toString(16)); }
  function claimData(v) {
    var sig = String(v.signature).replace(/^0x/, '');
    var len = pad((sig.length / 2).toString(16));
    var bodyHex = sig; while (bodyHex.length % 64 !== 0) bodyHex += '0';
    return '0x' + SELECTOR + uint(v.season_id) + uint(v.amount_wei) + uint(v.expiry) + uint(v.nonce)
      + pad((5 * 32).toString(16)) + len + bodyHex;
  }

  function claim(btn) {
    var p = provider();
    msg('c-err', '');
    if (!p) { show('w-help', true); msg('c-err', 'Open this page in the Ronin Wallet app (or a browser with the Ronin Wallet extension) to claim. See step 1 for how.'); return; }
    btn.disabled = true; btn.textContent = 'Getting your claim ready…';
    var v, account;
    req('/v1/season/claim')
      .then(function (d) { v = d; return p.request({ method: 'eth_requestAccounts' }); })
      .then(function (accts) {
        account = accts && accts[0];
        if (!account) throw new Error('Your wallet did not share an address.');
        if (toHexAddr(account) !== toHexAddr(v.wallet)) {
          throw new Error('Your wallet is on ' + shortAddr(account) + ', but this season’s $RUN goes to ' + shortAddr(v.wallet) + '. Switch to that account in your wallet and try again.');
        }
        var cid = v.chain_id || chainId;
        if (!cid) return null;
        return p.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: '0x' + Number(cid).toString(16) }] }).catch(function () {});
      })
      .then(function () {
        btn.textContent = 'Confirm in your wallet…';
        return p.request({ method: 'eth_sendTransaction', params: [{ from: account, to: v.distributor, data: claimData(v), value: '0x0' }] });
      })
      .then(function (hash) {
        btn.textContent = 'Recording…';
        return req('/v1/season/claim/confirm', { method: 'POST', body: { tx_hash: hash } });
      })
      .then(function (d) { seasonMe = d; renderClaim(); })
      .catch(function (e) {
        var m = walletErr(e);
        if (/already claimed/i.test(m)) m = 'This season has already been claimed by this wallet.';
        else if (/insufficient funds|gas/i.test(m)) m = 'Your wallet needs a little RON to pay the network fee. Add some RON and try again.';
        msg('c-err', m);
        btn.disabled = false; btn.textContent = 'Try again';
      });
  }

  // ── Delete account ───────────────────────────────────────────────────────────
  $('del-btn').addEventListener('click', function () {
    var pw = $('del-pw').value, word = $('del-word').value.trim().toUpperCase();
    if (!pw) { msg('del-err', 'Enter your password.'); return; }
    if (word !== 'DELETE') { msg('del-err', 'Type DELETE to confirm.'); return; }
    var b = this; b.disabled = true; b.textContent = 'Deleting…'; msg('del-err', '');
    req('/v1/auth/delete-account', { method: 'POST', body: { password: pw, confirm: 'DELETE' } })
      .then(function () { token = null; lsSet('rr_web_token', null); view('deleted'); })
      .catch(function (e) { msg('del-err', e.message); b.disabled = false; b.textContent = 'Delete my account'; });
  });

  // Open the tab named in the address (#rewards, #payouts…). Arriving from
  // /delete-account (#delete) opens the Account tab with the delete section open.
  if (/[#&?]delete\b/.test(location.hash + location.search)) { $('del').open = true; openTab('account'); }
  else openTab((location.hash || '').replace('#', ''));

  if (token) { load(); creditReturn(); } else view('signin');
})();
