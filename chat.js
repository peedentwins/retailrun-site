/* RetailRun website chat ("Ask RetailRun").
 * The same AI helper as our Discord #support answers here. When it needs a
 * person, the chat goes to the founders in Discord, and their replies show up
 * in this window (even after you close and come back: the chat is saved in
 * this browser). No sign-in, no tracking, no third-party scripts.
 */
(function () {
  'use strict';
  if (window.__rrChat) return;
  window.__rrChat = true;

  var API = 'https://re-bb44750bd55f4f1ca9f14435a470b105.ecs.us-west-2.on.aws';
  var KEY = 'rr_webchat_v1';
  var GREETING = "Hi! I'm RetailRun's AI helper. Ask me anything about the app, the beta, payments or rewards. If I can't help, a person from the team will reply right here.";
  var CHIPS = ['How do I join the beta?', 'How do runners get paid?', 'What does it cost?'];

  // ── saved chat (this browser only) ──
  function load() { try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { return null; } }
  function save(s) { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) {} }
  var state = load() || { id: null, token: null, msgs: [], after: 0, escalated: false, needsEmail: false, unread: false };

  // ── styles ──
  var css = [
    '#rrchat-btn{position:fixed;right:20px;bottom:20px;z-index:2147483000;display:flex;align-items:center;gap:8px;',
    'background:#99D63A;color:#0A0A0F;border:0;border-radius:999px;padding:13px 18px;font:700 15px/1 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;',
    'box-shadow:0 8px 28px rgba(0,0,0,.45);cursor:pointer}',
    '#rrchat-btn:focus-visible{outline:3px solid #4A92FF;outline-offset:3px}',
    '#rrchat-btn .rrc-dot{width:10px;height:10px;border-radius:50%;background:#E5484D;border:2px solid #0A0A0F;display:none}',
    '#rrchat-btn.rrc-unread .rrc-dot{display:inline-block}',
    '#rrchat{position:fixed;right:20px;bottom:84px;z-index:2147483000;width:370px;max-width:calc(100vw - 24px);height:560px;max-height:calc(100vh - 110px);',
    'display:none;flex-direction:column;background:#0F1117;color:#F5F7FB;border:1px solid #262A35;border-radius:18px;overflow:hidden;',
    'box-shadow:0 18px 60px rgba(0,0,0,.6);font:15px/1.45 system-ui,-apple-system,Segoe UI,Roboto,sans-serif}',
    '#rrchat.rrc-open{display:flex}',
    '#rrchat .rrc-hd{display:flex;align-items:center;gap:10px;padding:14px 14px 12px;border-bottom:1px solid #262A35;background:#0A0A0F}',
    '#rrchat .rrc-hd img{width:30px;height:21px}',
    '#rrchat .rrc-hd b{display:block;font-size:15px}',
    '#rrchat .rrc-hd small{display:block;color:#A8B0C0;font-size:12px}',
    '#rrchat .rrc-x{margin-left:auto;background:none;border:0;color:#C9CFDB;font-size:22px;line-height:1;cursor:pointer;padding:6px 8px;border-radius:8px}',
    '#rrchat .rrc-x:focus-visible,#rrchat button:focus-visible,#rrchat textarea:focus-visible,#rrchat input:focus-visible{outline:2px solid #4A92FF;outline-offset:2px}',
    '#rrchat .rrc-log{flex:1;overflow-y:auto;padding:14px;display:flex;flex-direction:column;gap:10px}',
    '#rrchat .rrc-m{max-width:86%;padding:10px 12px;border-radius:14px;white-space:pre-wrap;word-wrap:break-word}',
    '#rrchat .rrc-m.rrc-visitor{align-self:flex-end;background:#2078FA;color:#fff;border-bottom-right-radius:4px}',
    '#rrchat .rrc-m.rrc-bot{align-self:flex-start;background:#1A1E28;border-bottom-left-radius:4px}',
    '#rrchat .rrc-m.rrc-team{align-self:flex-start;background:#1F2A12;border:1px solid #3E5A16;border-bottom-left-radius:4px}',
    '#rrchat .rrc-who{display:block;font-size:11px;letter-spacing:.06em;text-transform:uppercase;color:#A8B0C0;margin-bottom:3px}',
    '#rrchat .rrc-m.rrc-team .rrc-who{color:#B7E26B}',
    '#rrchat .rrc-m a{color:#8DB8FF}',
    '#rrchat .rrc-m.rrc-visitor a{color:#fff}',
    '#rrchat .rrc-chips{display:flex;flex-wrap:wrap;gap:6px}',
    '#rrchat .rrc-chip{background:#141821;color:#E3E7EF;border:1px solid #2E3442;border-radius:999px;padding:7px 11px;font:13px system-ui,sans-serif;cursor:pointer}',
    '#rrchat .rrc-typing{align-self:flex-start;color:#A8B0C0;font-size:13px;padding:4px 2px}',
    '#rrchat .rrc-email{padding:10px 14px;border-top:1px solid #262A35;background:#0C0E14;display:none}',
    '#rrchat .rrc-email.rrc-show{display:block}',
    '#rrchat .rrc-email label{display:block;font-size:13px;color:#C9CFDB;margin-bottom:6px}',
    '#rrchat .rrc-email form{display:flex;gap:6px}',
    '#rrchat .rrc-email input{flex:1;min-width:0;background:#141821;color:#F5F7FB;border:1px solid #2E3442;border-radius:10px;padding:9px 10px;font:14px system-ui,sans-serif}',
    '#rrchat .rrc-ft{border-top:1px solid #262A35;padding:10px;background:#0A0A0F}',
    '#rrchat .rrc-ft form{display:flex;gap:8px;align-items:flex-end}',
    '#rrchat textarea{flex:1;resize:none;background:#141821;color:#F5F7FB;border:1px solid #2E3442;border-radius:12px;padding:10px 11px;font:15px/1.35 system-ui,sans-serif;max-height:110px}',
    '#rrchat .rrc-send,#rrchat .rrc-email button{background:#99D63A;color:#0A0A0F;border:0;border-radius:12px;padding:10px 14px;font:700 14px system-ui,sans-serif;cursor:pointer}',
    '#rrchat .rrc-send[disabled]{opacity:.5;cursor:default}',
    '#rrchat .rrc-note{font-size:11.5px;color:#8E97A8;margin:7px 2px 0}',
    '#rrchat .rrc-err{color:#FF8A8A;font-size:13px;padding:0 14px 8px}',
    '@media (max-width:480px){#rrchat{right:0;left:0;bottom:0;width:100%;max-width:100%;height:100%;max-height:100%;border-radius:0}',
    '#rrchat-btn{right:14px;bottom:14px}}',
    '@media (prefers-reduced-motion:no-preference){#rrchat.rrc-open{animation:rrchatIn .18s ease-out}',
    '@keyframes rrchatIn{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}}'
  ].join('');
  var st = document.createElement('style');
  st.textContent = css;
  document.head.appendChild(st);

  // ── markup ──
  var btn = document.createElement('button');
  btn.id = 'rrchat-btn';
  btn.type = 'button';
  btn.setAttribute('aria-controls', 'rrchat');
  btn.setAttribute('aria-expanded', 'false');
  btn.innerHTML = '<span aria-hidden="true">💬</span><span>Ask RetailRun</span><span class="rrc-dot" aria-hidden="true"></span>';

  var box = document.createElement('div');
  box.id = 'rrchat';
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-label', 'RetailRun help chat');
  box.innerHTML =
    '<div class="rrc-hd"><img src="/logo-mark.png" alt="" width="30" height="21">' +
    '<div><b>RetailRun help</b><small>AI helper · a person steps in when needed</small></div>' +
    '<button class="rrc-x" type="button" aria-label="Close chat">×</button></div>' +
    '<div class="rrc-log" role="log" aria-live="polite" aria-relevant="additions"></div>' +
    '<div class="rrc-err" role="alert"></div>' +
    '<div class="rrc-email"><label for="rrchat-email">Want the answer by email too? (optional)</label>' +
    '<form><input id="rrchat-email" type="email" autocomplete="email" placeholder="you@email.com" required>' +
    '<button type="submit">Save</button></form></div>' +
    '<div class="rrc-ft"><form><label for="rrchat-in" style="position:absolute;left:-9999px">Your message</label>' +
    '<textarea id="rrchat-in" rows="1" maxlength="600" placeholder="Type a question…"></textarea>' +
    '<button class="rrc-send" type="submit">Send</button></form>' +
    '<p class="rrc-note">🔒 Never type passwords, card numbers or wallet recovery words. We never ask for them.</p></div>';

  function mount() {
    document.body.appendChild(btn);
    document.body.appendChild(box);
  }
  if (document.body) mount(); else document.addEventListener('DOMContentLoaded', mount);

  var log = box.querySelector('.rrc-log');
  var err = box.querySelector('.rrc-err');
  var input = box.querySelector('textarea');
  var send = box.querySelector('.rrc-send');
  var emailBox = box.querySelector('.rrc-email');
  var emailIn = box.querySelector('#rrchat-email');
  var typing = null;
  var busy = false;
  var pollTimer = null;

  // ── text: escape, then **bold**, links to our site, emails ──
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function fmt(s) {
    var h = esc(s);
    h = h.replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>');
    h = h.replace(/\b((?:https?:\/\/)?(?:www\.)?retailrun\.app(?:\/[\w\-./#?=&%]*)?)/g, function (m) {
      var url = /^https?:/.test(m) ? m : 'https://' + m;
      return '<a href="' + url + '" target="_blank" rel="noopener">' + m + '</a>';
    });
    h = h.replace(/\b([\w.+-]+@retailrun\.app)\b/g, '<a href="mailto:$1">$1</a>');
    return h;
  }

  function bubble(m) {
    var d = document.createElement('div');
    d.className = 'rrc-m ' + (m.role === 'visitor' ? 'rrc-visitor' : m.role === 'team' ? 'rrc-team' : 'rrc-bot');
    var who = m.role === 'visitor' ? 'You' : m.role === 'team' ? ((m.author || 'Team') + ' · RetailRun team') : 'RetailRun helper (AI)';
    d.innerHTML = '<span class="rrc-who">' + esc(who) + '</span>' + fmt(m.text);
    return d;
  }

  function render() {
    log.innerHTML = '';
    log.appendChild(bubble({ role: 'bot', text: GREETING }));
    if (!state.msgs.length) {
      var chips = document.createElement('div');
      chips.className = 'rrc-chips';
      CHIPS.forEach(function (q) {
        var c = document.createElement('button');
        c.type = 'button'; c.className = 'rrc-chip'; c.textContent = q;
        c.addEventListener('click', function () { submit(q); });
        chips.appendChild(c);
      });
      log.appendChild(chips);
    }
    state.msgs.forEach(function (m) { log.appendChild(bubble(m)); });
    emailBox.classList.toggle('rrc-show', !!state.needsEmail);
    log.scrollTop = log.scrollHeight;
  }

  function addMessages(list) {
    var seen = {};
    state.msgs.forEach(function (m) { if (m.id) seen[m.id] = 1; });
    var added = false, team = false;
    (list || []).forEach(function (m) {
      if (m.id && seen[m.id]) return;
      // replace the local copy of what the visitor just typed
      if (m.role === 'visitor') {
        for (var i = state.msgs.length - 1; i >= 0; i--) {
          if (!state.msgs[i].id && state.msgs[i].role === 'visitor' && state.msgs[i].text === m.text) { state.msgs.splice(i, 1); break; }
        }
      }
      state.msgs.push(m); added = true;
      if (m.role === 'team') team = true;
      if (m.id && m.id > state.after) state.after = m.id;
    });
    if (state.msgs.length > 200) state.msgs = state.msgs.slice(-200);
    return { added: added, team: team };
  }

  function apply(d) {
    var r = addMessages(d.messages);
    state.escalated = !!d.escalated;
    state.needsEmail = !!d.needs_email;
    if (r.team && !box.classList.contains('rrc-open')) { state.unread = true; }
    save(state);
    btn.classList.toggle('rrc-unread', !!state.unread);
    render();
  }

  function req(method, path, body) {
    var h = { 'Content-Type': 'application/json' };
    if (state.token) h['X-Chat-Token'] = state.token;
    return fetch(API + path, { method: method, headers: h, body: body ? JSON.stringify(body) : undefined })
      .then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (j) {
          if (!r.ok) { var e = new Error((j && j.detail) || ('Error ' + r.status)); e.status = r.status; throw e; }
          return j;
        });
      });
  }

  function ensureChat() {
    if (state.id && state.token) return Promise.resolve();
    return req('POST', '/v1/webchat').then(function (d) {
      state.id = d.id; state.token = d.token; state.after = 0; save(state);
    });
  }

  function showTyping(on) {
    if (on && !typing) {
      typing = document.createElement('div');
      typing.className = 'rrc-typing';
      typing.textContent = 'Helper is typing…';
      log.appendChild(typing);
      log.scrollTop = log.scrollHeight;
    } else if (!on && typing) {
      typing.remove(); typing = null;
    }
  }

  function submit(text) {
    text = (text || '').trim();
    if (!text || busy) return;
    busy = true; send.disabled = true; err.textContent = '';
    state.msgs.push({ role: 'visitor', text: text }); save(state); render();
    input.value = ''; autosize();
    showTyping(!state.escalated);
    ensureChat()
      .then(function () { return req('POST', '/v1/webchat/' + state.id + '/messages', { text: text }); })
      .then(function (d) { showTyping(false); apply(d); schedulePoll(); })
      .catch(function (e) {
        showTyping(false);
        if (!state.id && (e.status === 404 || e.status === 405)) { // server not updated yet
          err.innerHTML = 'Chat is still being set up. For now, email <a href="mailto:support@retailrun.app" style="color:#8DB8FF">support@retailrun.app</a> or ask in our <a href="https://discord.gg/h5bg3FECbe" target="_blank" rel="noopener" style="color:#8DB8FF">Discord</a>.';
        } else if (e.status === 404) { // chat expired: start fresh next time
          state = { id: null, token: null, msgs: [], after: 0, escalated: false, needsEmail: false, unread: false };
          save(state); render();
          err.textContent = 'That chat expired. Please send your question again.';
        } else {
          err.textContent = e.message && e.status ? e.message : "Couldn't reach RetailRun. Check your connection, or email support@retailrun.app.";
        }
      })
      .then(function () { busy = false; send.disabled = false; });
  }

  function poll() {
    if (!state.id || !state.token) return;
    req('GET', '/v1/webchat/' + state.id + '?after=' + (state.after || 0))
      .then(function (d) { apply(d); })
      .catch(function (e) { if (e.status === 404) { state.id = null; state.token = null; save(state); } })
      .then(schedulePoll);
  }

  function schedulePoll() {
    clearTimeout(pollTimer);
    if (!state.escalated || !state.id) return;
    // Waiting on the team: check often while open, now and then while closed.
    pollTimer = setTimeout(poll, box.classList.contains('rrc-open') ? 8000 : 60000);
  }

  function autosize() { input.style.height = 'auto'; input.style.height = Math.min(input.scrollHeight, 110) + 'px'; }

  function open() {
    box.classList.add('rrc-open');
    btn.setAttribute('aria-expanded', 'true');
    state.unread = false; save(state); btn.classList.remove('rrc-unread');
    render();
    if (state.escalated) poll();
    setTimeout(function () { input.focus(); }, 30);
  }
  function close() {
    box.classList.remove('rrc-open');
    btn.setAttribute('aria-expanded', 'false');
    schedulePoll();
    btn.focus();
  }

  btn.addEventListener('click', function () { box.classList.contains('rrc-open') ? close() : open(); });
  box.querySelector('.rrc-x').addEventListener('click', close);
  box.addEventListener('keydown', function (e) { if (e.key === 'Escape') close(); });
  box.querySelector('.rrc-ft form').addEventListener('submit', function (e) { e.preventDefault(); submit(input.value); });
  input.addEventListener('input', autosize);
  input.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit(input.value); }
  });
  box.querySelector('.rrc-email form').addEventListener('submit', function (e) {
    e.preventDefault();
    var v = emailIn.value.trim();
    if (!v || !state.id) return;
    err.textContent = '';
    req('POST', '/v1/webchat/' + state.id + '/email', { email: v })
      .then(function (d) { emailIn.value = ''; apply(d); })
      .catch(function (e2) { err.textContent = e2.message || "Couldn't save that email."; });
  });

  btn.classList.toggle('rrc-unread', !!state.unread);
  // Waiting on a reply from an earlier visit? Check in the background.
  if (state.escalated && state.id) setTimeout(poll, 3000);
})();
