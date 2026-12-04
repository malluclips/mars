// 🟢 LIVE multiplayer + chat for Mallu Mars Colony.
// - Everyone in the same town sees each other (walking or in vehicles) with their name.
// - 💬 Town chat (shows above your head too), 🤫 whisper to one player, 👥 group chat (max 3 people).
// - One message every 2 seconds per player. 🔇 Any player can mute someone for 10 minutes (only for themselves).
// - 🛡️ Admin (admin.html) sees all chat and can mute anyone for everyone. Admin mutes are signed with the admin's
//   private key (only on the admin's device); every player checks the signature with admin_pub.json.
// Transport: free public MQTT broker over secure WebSocket (no account, no server). Nothing is stored here.
const A = window.MARS_LIVE_API;
const { THREE, world, ply, VEH, astronaut, animWalk, label, clean, toast, byUser, MOBILE } = A;

const BROKERS = ['wss://broker.hivemq.com:8884/mqtt', 'wss://broker.emqx.io:8084/mqtt'];
const ROOT = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) ? 'malluclips-mars/test' : 'malluclips-mars/v1';   // local tests never mix with real players
// ID = device part (6, kept on this phone) + tab part (3). Mutes hit the whole device, so a new tab does not escape a mute.
const rid = (n) => Math.random().toString(36).slice(2, 2 + n).padEnd(n, '0');
const DEV = localStorage.getItem('marsDev') || rid(6); localStorage.setItem('marsDev', DEV);
const TAB = sessionStorage.getItem('marsTab') || rid(3); sessionStorage.setItem('marsTab', TAB);
const ID = DEV + TAB;
const devOf = (id) => String(id).slice(0, 6);
const MAX_SHOWN = MOBILE ? 25 : 40;          // draw at most this many other players (nearest first)
const GONE_MS = 7000;                         // no message for this long = left
const CHAT_GAP = 2000;                        // 1 message / 2 s per player
const MAX_LEN = 100;
const GROUP_MAX = 3;

// ---------- UI ----------
const css = document.createElement('style');
css.textContent = `
#liveBadge { position:fixed; right:12px; top:calc(10px + env(safe-area-inset-top)); z-index:15; background:var(--card); border:1px solid #7CFC9A88; color:var(--ink);
  font-size:12px; font-weight:800; padding:5px 10px; border-radius:999px; }
#liveBadge b { color:#7CFC9A; }
#liveBtns { position:fixed; left:18px; bottom:calc(220px + env(safe-area-inset-bottom)); z-index:12; display:none; gap:8px; }
#liveBtns.show { display:flex; }
#liveBtns button { width:52px; height:52px; padding:0; font-size:24px; background:var(--card); color:var(--ink); border:2px solid #7CFC9A88; position:relative; }
#liveBtns i { position:absolute; top:-4px; right:-4px; background:#ff3d7f; color:#fff; font-style:normal; font-size:11px; min-width:18px; height:18px; line-height:18px; border-radius:9px; display:none; }
#chatLog { position:fixed; left:10px; bottom:calc(290px + env(safe-area-inset-bottom)); z-index:11; width:min(74vw, 360px); max-height:34vh; overflow:hidden; display:flex; flex-direction:column; justify-content:flex-end; gap:3px; pointer-events:none; }
#chatLog.open { pointer-events:auto; overflow-y:auto; background:#0009; border-radius:12px; padding:6px; }
#chatLog div { font-size:13px; background:#000a; padding:4px 9px; border-radius:10px; width:fit-content; max-width:100%; word-break:break-word; transition:opacity .6s; }
#chatLog div.old { opacity:0; }
#chatLog.open div.old { opacity:.85; }
#chatLog b { color:#7CFC9A; } #chatLog .w b { color:#B39DFF; } #chatLog .g b { color:#FFD23F; } #chatLog .sys { color:#2EF2FF; font-size:12px; }
#chatBar { position:fixed; left:8px; right:8px; bottom:calc(8px + env(safe-area-inset-bottom)); z-index:26; display:none; gap:6px; background:var(--card); padding:6px; border-radius:999px; border:2px solid #7CFC9A; }
#chatBar.show { display:flex; }
#chatBar input { flex:1; min-width:0; font:inherit; font-size:16px; padding:6px 10px; border:0; background:transparent; color:var(--ink); outline:none; }
#chatBar button { flex:none; padding:6px 12px; }
#chatTo { background:#7CFC9A; color:#05202A; max-width:38vw; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
#chatTo.w { background:#B39DFF; } #chatTo.g { background:#FFD23F; }
#chatSend { background:var(--gold); color:#2B0A05; }
#peopleBox, #inviteBox, #nameBox { position:fixed; inset:0; z-index:45; display:none; align-items:center; justify-content:center; background:#000a; }
#peopleBox.show, #inviteBox.show, #nameBox.show { display:flex; }
.livePanel { width:min(92vw, 380px); max-height:72vh; overflow-y:auto; background:var(--card); border:2px solid var(--gold); border-radius:20px; padding:16px; text-align:center; }
.livePanel h3 { margin:0 0 6px; font-family:Anton, sans-serif; font-weight:400; color:var(--gold); letter-spacing:1px; }
.livePanel p { margin:0 0 10px; font-size:13px; opacity:.85; }
.livePanel input { width:100%; box-sizing:border-box; font:inherit; font-size:16px; padding:9px 14px; border-radius:999px; border:2px solid #ffffff33; background:#00000077; color:var(--ink); outline:none; }
.livePanel .row { display:flex; gap:8px; margin-top:12px; } .livePanel .row button { flex:1; }
.pRow { display:flex; align-items:center; gap:6px; padding:7px 0; border-bottom:1px solid #ffffff18; text-align:left; }
.pRow span { flex:1; font-weight:800; font-size:14px; word-break:break-all; }
.pRow button { padding:6px 9px; font-size:15px; background:#ffffff1a; color:var(--ink); }
.pRow button.on { background:#ff3d7f; }
.sec { font-size:12px; color:var(--cyan); text-align:left; margin:10px 0 2px; font-weight:800; }`;
document.head.appendChild(css);
const el = (tag, props = {}) => Object.assign(document.createElement(tag), props);
const badge = el('button', { id: 'liveBadge', innerHTML: '🟡 LIVE…' });
const btns = el('div', { id: 'liveBtns', innerHTML: `<button id="bChat" aria-label="Chat">💬<i id="chatDot"></i></button><button id="bPeople" aria-label="Players">👥<i id="pplDot"></i></button>` });
const chatLog = el('div', { id: 'chatLog' });
const chatBar = el('form', { id: 'chatBar', innerHTML: `<button type="button" id="chatTo">🌍 Town</button><input id="chatIn" maxlength="${MAX_LEN}" placeholder="Message…" autocomplete="off" enterkeyhint="send"><button id="chatSend">➤</button><button type="button" id="chatX" class="close">✕</button>` });
const peopleBox = el('div', { id: 'peopleBox', innerHTML: '<div class="livePanel" id="peopleIn"></div>' });
const inviteBox = el('div', { id: 'inviteBox', innerHTML: '<div class="livePanel" id="inviteIn"></div>' });
const nameBox = el('div', { id: 'nameBox' });
nameBox.innerHTML = `<form class="livePanel"><h3>🟢 LIVE MARS</h3><p>നിങ്ങളുടെ പേര് മറ്റുള്ളവർ കാണും.<br>Instagram username അടിക്കൂ (വീട് ഉണ്ടെങ്കിൽ 🏠 കാണിക്കും)</p>
  <input id="liveName" maxlength="30" placeholder="@username" autocomplete="off" autocapitalize="off" spellcheck="false">
  <div class="row" id="charRow"><button type="button" data-c="m">👦 Boy</button><button type="button" data-c="f">👧 Girl</button></div>
  <div class="row"><button type="button" class="close" id="liveGuest">Guest</button><button class="go">✅ OK</button></div></form>`;
document.body.append(badge, btns, chatLog, chatBar, peopleBox, inviteBox, nameBox);
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---------- my name ----------
const cleanName = (s) => clean(String(s || '')).replace(/[^a-z0-9._]/g, '').slice(0, 30);
let myName = localStorage.getItem('marsLiveName');
let myChar = localStorage.getItem('marsChar') === 'f' ? 'f' : 'm';
const showChar = () => { if (VEH.walk.hair) VEH.walk.hair.visible = myChar === 'f'; nameBox.querySelectorAll('#charRow button').forEach((b) => { b.className = b.dataset.c === myChar ? 'go' : 'close'; }); };
let asked = myName !== null;
function askName() {
  asked = true; nameBox.classList.add('show');
  const inp = $('liveName'); inp.value = myName || ''; setTimeout(() => inp.focus(), 50);
  nameBox.querySelectorAll('#charRow button').forEach((b) => b.onclick = () => { myChar = b.dataset.c; localStorage.setItem('marsChar', myChar); showChar(); });
  showChar();
  nameBox.querySelector('form').onsubmit = (e) => { e.preventDefault(); setName(cleanName(inp.value)); };
  $('liveGuest').onclick = () => setName('');
}
function setName(n) {
  myName = n; localStorage.setItem('marsLiveName', n); nameBox.classList.remove('show');
  toast(n ? `🟢 LIVE: @${n} ആയി കളിക്കുന്നു` : '🟢 LIVE: Guest ആയി കളിക്കുന്നു'); send(true);
}
const shownName = (n, id) => (n ? '@' + n : 'Guest ' + id.slice(0, 3).toUpperCase());
const meName = () => shownName(myName, ID);

// ---------- mutes ----------
const myMutes = JSON.parse(localStorage.getItem('marsMutes') || '{}');   // id -> until (ms), only for me
let adminMutes = [];                                                       // [{i, n, until}] signed by admin
const now = () => Date.now();
function mutedBy(id, n) {
  const t = now();
  if ((myMutes[devOf(id)] || 0) > t) return 'me';
  if (adminMutes.some((m) => m.until > t && (devOf(m.i) === devOf(id) || (n && m.n && m.n === n)))) return 'admin';
  return '';
}
function muteFor10(id, name) {
  const k = devOf(id); if ((myMutes[k] || 0) > now()) delete myMutes[k]; else myMutes[k] = now() + 10 * 60 * 1000;
  localStorage.setItem('marsMutes', JSON.stringify(myMutes));
  sys(myMutes[k] ? `🔇 ${name} 10 മിനിറ്റ് mute ചെയ്തു` : `🔊 ${name} unmute ചെയ്തു`); renderPeople();
}
let ADMIN_KEY = null;
fetch('admin_pub.json', { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : null)).then(async (jwk) => {
  if (jwk) ADMIN_KEY = await crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
  if (pendingMod) applyMod(pendingMod);
}).catch(() => {});
let pendingMod = null;
const b64d = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
async function applyMod(msg) {
  if (!ADMIN_KEY) { pendingMod = msg; return; }
  try {
    const ok = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, ADMIN_KEY, b64d(msg.s), new TextEncoder().encode(msg.d));
    if (!ok) return;
    const d = JSON.parse(msg.d); if (!Array.isArray(d.list)) return;
    const was = mutedBy(ID, myName) === 'admin'; adminMutes = d.list; const me = mutedBy(ID, myName);
    if (was && me !== 'admin') sys('🔊 Admin unmute ചെയ്തു. ഇനി chat ചെയ്യാം!');
    if (me === 'admin') { const m = adminMutes.find((x) => devOf(x.i) === DEV || (myName && x.n === myName)); sys(`🛡️ Admin നിങ്ങളെ mute ചെയ്തു (${new Date(m.until).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} വരെ)`); }
    renderPeople();
  } catch (e) {}
}

// ---------- connection ----------
let client = null, connected = false, curTopic = null;
const T_DM = (id) => `${ROOT}/dm/${id}`, T_G = (g) => `${ROOT}/g/${g}`, T_MOD = `${ROOT}/mod`;
async function connect(bi = 0) {
  try {
    const mod = await import('https://cdn.jsdelivr.net/npm/mqtt@5.10.1/dist/mqtt.esm.js');
    const mqtt = mod.connect ? mod : mod.default;
    client = mqtt.connect(BROKERS[bi], { clientId: 'mars_' + ID + '_' + Math.random().toString(36).slice(2, 5), clean: true, reconnectPeriod: 4000, connectTimeout: 8000, keepalive: 30 });
    let ok = false;
    client.on('connect', () => {
      ok = connected = true; curTopic = null;
      client.subscribe([ROOT + '/all', T_DM(ID), T_MOD]); if (group) client.subscribe(T_G(group.gid));
      joinTown(); send(true);
    });
    client.on('close', () => { connected = false; });
    client.on('message', (topic, buf) => onMsg(topic, buf));
    setTimeout(() => { if (!ok && bi + 1 < BROKERS.length) { client.end(true); connect(bi + 1); } }, 9000);
  } catch (e) { badge.innerHTML = '⚪ LIVE off'; console.warn('live', e); }
}
function joinTown() {
  if (!connected) return;
  const t = ROOT + '/town/' + A.CUR;
  if (t === curTopic) return;
  if (curTopic) { pub(curTopic, { i: ID, bye: 1 }); client.unsubscribe(curTopic); }
  for (const id of [...others.keys()]) drop(id);
  curTopic = t; client.subscribe(t);
}
const pub = (t, o) => { if (connected) client.publish(t, JSON.stringify(o), { qos: 0 }); };

// ---------- my state ----------
let lastSend = 0, lastAll = 0, lastKey = '';
const r1 = (v) => Math.round(v * 10) / 10;
function myState() { const s = { i: ID, n: myName || '', c: myChar, m: ply.mode, x: r1(ply.x), y: r1(ply.y), z: r1(ply.z), h: Math.round(ply.h * 100) / 100 }; if (ride) { s.m = 'ride'; s.r = ride.r; s.s = ride.s; } return s; }
function send(force) {
  if (!connected || !curTopic) return;
  const t = performance.now(), s = myState(), key = `${s.m}${s.x}${s.y}${s.z}${s.h}${s.n}`;
  if (force || (key !== lastKey && t - lastSend > 220) || t - lastSend > 2500) {   // ~4.5 msgs/s while moving, heartbeat every 2.5 s
    if (s.m === 'map' || !s.m) pub(curTopic, { i: ID, n: myName || '', m: 'map' }); else pub(curTopic, s);
    lastSend = t; lastKey = key;
  }
  if (t - lastAll > 5000) { pub(ROOT + '/all', { i: ID }); lastAll = t; }
}

// ---------- chat ----------
let target = { k: 'town' };        // {k:'town'} | {k:'w', id, n} | {k:'g'}
let lastChat = 0, lastWhisper = null, unread = 0;
const lastFrom = new Map();        // id -> time of last chat (drop spam faster than the 2 s rule)
const NO_CONTACT = /(\d[\s\-.]*){7,}|https?:\/\/|www\.|\.(com|in|net|org|me|ly)\b/i;   // no phone numbers / links (protects kids)
function addLine(html, cls = '') {
  const d = el('div', { className: cls, innerHTML: html }); chatLog.appendChild(d);
  while (chatLog.children.length > 60) chatLog.firstChild.remove();
  setTimeout(() => d.classList.add('old'), 14000);
  if (chatLog.classList.contains('open')) chatLog.scrollTop = 1e9;
  else if (cls !== 'sys') { unread++; $('chatDot').textContent = unread; $('chatDot').style.display = 'block'; }
}
const sys = (s) => addLine(esc(s), 'sys');
function setTarget(t) {
  target = t; const b = $('chatTo');
  b.className = t.k === 'town' ? '' : t.k;
  b.textContent = t.k === 'town' ? '🌍 Town' : t.k === 'w' ? `🤫 ${t.n}` : `👥 Group (${group ? group.members.size : 0})`;
}
$('chatTo').onclick = () => {   // cycle: town -> group -> last whisper
  const opts = [{ k: 'town' }]; if (group) opts.push({ k: 'g' }); if (lastWhisper) opts.push(lastWhisper);
  const i = opts.findIndex((o) => o.k === target.k && o.id === target.id); setTarget(opts[(i + 1) % opts.length]);
};
function openChat() { chatBar.classList.add('show'); chatLog.classList.add('open'); chatLog.scrollTop = 1e9; unread = 0; $('chatDot').style.display = 'none'; setTimeout(() => $('chatIn').focus(), 30); }
function closeChat() { chatBar.classList.remove('show'); chatLog.classList.remove('open'); $('chatIn').blur(); }
$('bChat').onclick = () => (chatBar.classList.contains('show') ? closeChat() : openChat());
$('chatX').onclick = closeChat;
chatBar.onsubmit = (e) => {
  e.preventDefault();
  const inp = $('chatIn'), x = inp.value.trim().slice(0, MAX_LEN); if (!x) return;
  if (mutedBy(ID, myName) === 'admin') { toast('🛡️ Admin mute ചെയ്തിരിക്കുന്നു'); return; }
  const wait = CHAT_GAP - (performance.now() - lastChat); if (wait > 0) { toast(`⏳ ${Math.ceil(wait / 1000)} sec കാത്തിരിക്കൂ`); return; }
  if (NO_CONTACT.test(x)) { toast('🚫 Phone number / link അയക്കാൻ പറ്റില്ല'); return; }
  if (!connected) { toast('🟡 LIVE connect ആകുന്നു…'); return; }
  lastChat = performance.now(); inp.value = '';
  const m = { t: 'c', i: ID, n: myName || '', x };
  if (target.k === 'town') { pub(curTopic, m); addLine(`<b>${esc(meName())}:</b> ${esc(x)}`); bubble(meBubble, x); }
  else if (target.k === 'w') { pub(T_DM(target.id), { ...m, t: 'w' }); addLine(`<b>🤫 → ${esc(target.n)}:</b> ${esc(x)}`, 'w'); }
  else if (group) { pub(T_G(group.gid), m); addLine(`<b>👥 ${esc(meName())}:</b> ${esc(x)}`, 'g'); }
};
addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.tagName !== 'INPUT' && ply.mode && ply.mode !== 'map') { e.preventDefault(); openChat(); } if (e.key === 'Escape') closeChat(); });

// ---------- groups (max 3) ----------
let group = null;   // { gid, members: Map(id -> name) }
function startGroup() { group = { gid: ID + Math.random().toString(36).slice(2, 6), members: new Map([[ID, meName()]]) }; client.subscribe(T_G(group.gid)); }
function leaveGroup(silent) {
  if (!group) return; pub(T_G(group.gid), { t: 'leave', i: ID }); client.unsubscribe(T_G(group.gid)); group = null;
  if (target.k === 'g') setTarget({ k: 'town' }); if (!silent) sys('👥 Group-ൽ നിന്ന് ഇറങ്ങി'); renderPeople();
}
function invite(p) {
  if (!group) startGroup();
  if (group.members.has(p.id)) { toast('ഇതിനകം group-ൽ ഉണ്ട്'); return; }
  if (group.members.size >= GROUP_MAX) { toast(`👥 Group-ൽ ${GROUP_MAX} പേർ മാത്രം`); return; }
  pub(T_DM(p.id), { t: 'inv', i: ID, n: myName || '', gid: group.gid }); sys(`👥 ${shownName(p.n, p.id)}-നെ group-ലേക്ക് വിളിച്ചു`);
}
function showInvite(d) {
  const who = shownName(cleanName(d.n), d.i);
  $('inviteIn').innerHTML = `<h3>👥 GROUP CHAT</h3><p><b>${esc(who)}</b> നിങ്ങളെ group chat-ലേക്ക് വിളിക്കുന്നു (max ${GROUP_MAX} പേർ)</p><div class="row"><button class="close" id="invNo">❌ വേണ്ട</button><button class="go" id="invYes">✅ Join</button></div>`;
  inviteBox.classList.add('show');
  $('invNo').onclick = () => inviteBox.classList.remove('show');
  $('invYes').onclick = () => {
    inviteBox.classList.remove('show'); if (group) leaveGroup(true);
    group = { gid: d.gid, members: new Map([[ID, meName()], [d.i, who]]), joining: performance.now() };
    client.subscribe(T_G(d.gid)); pub(T_G(d.gid), { t: 'join', i: ID, n: myName || '' });
    setTarget({ k: 'g' }); sys(`👥 ${who}-ന്റെ group-ൽ ചേർന്നു`); openChat(); renderPeople();
  };
}
function onGroup(d) {
  if (!group) return; const who = shownName(cleanName(d.n), d.i);
  if (d.t === 'join') { group.members.set(d.i, who); pub(T_G(group.gid), { t: 'here', i: ID, n: myName || '' }); sys(`👥 ${who} group-ൽ ചേർന്നു`); }
  else if (d.t === 'here') { group.members.set(d.i, who); if (group.joining && group.members.size > GROUP_MAX && performance.now() - group.joining < 4000) { toast('👥 Group full ആണ്'); leaveGroup(true); return; } }
  else if (d.t === 'leave') { group.members.delete(d.i); sys(`👥 ${who} group-ൽ നിന്ന് പോയി`); }
  else if (d.t === 'c' && d.x) { if (!group.members.has(d.i)) group.members.set(d.i, who); if (!mutedBy(d.i, cleanName(d.n))) addLine(`<b>👥 ${esc(who)}:</b> ${esc(String(d.x).slice(0, MAX_LEN))}`, 'g'); }
  if (target.k === 'g') setTarget({ k: 'g' }); renderPeople();
}

// ---------- people panel ----------
function renderPeople() {
  if (!peopleBox.classList.contains('show')) return;
  const rows = [...others.values()].filter((p) => p.mode).sort((a, b) => (a.n || 'zz').localeCompare(b.n || 'zz'));
  const row = (p) => { const nm = shownName(p.n, p.id), mu = mutedBy(p.id, p.n), home = p.n && byUser[p.n];
    return `<div class="pRow"><span>${esc(nm)}${home ? ` 🏠#${home.n}` : ''}${mu === 'admin' ? ' 🛡️' : ''}</span>
      <button data-a="w" data-id="${p.id}" title="Whisper">🤫</button><button data-a="g" data-id="${p.id}" title="Group">➕</button>
      <button data-a="m" data-id="${p.id}" class="${mu === 'me' ? 'on' : ''}" title="Mute 10 min">🔇</button></div>`; };
  $('peopleIn').innerHTML = `<h3>👥 ഈ TOWN-ൽ ${rows.length} പേർ</h3>
    <p>🤫 = whisper (ഒരാളോട് മാത്രം) · ➕ = group (max ${GROUP_MAX}) · 🔇 = 10 മിനിറ്റ് mute</p>
    ${group ? `<div class="sec">👥 നിങ്ങളുടെ GROUP (${group.members.size}/${GROUP_MAX})</div><div style="text-align:left;font-size:13px">${[...group.members.values()].map(esc).join(' · ')}</div>
      <div class="row"><button class="share" id="pGChat">💬 Group chat</button><button class="close" id="pGLeave">🚪 Leave</button></div>` : ''}
    <div class="sec">🟢 ONLINE</div>${rows.map(row).join('') || '<p>ഇപ്പോൾ ഈ town-ൽ വേറെ ആരുമില്ല 😕<br>കൂട്ടുകാർക്ക് link അയക്കൂ!</p>'}
    <p style="margin-top:10px;font-size:11px">ℹ️ Admin-ന് എല്ലാ chat-ഉം കാണാം. മോശം chat ചെയ്താൽ admin mute ചെയ്യും.</p>
    <div class="row"><button class="close" id="pMe">✏️ എന്റെ പേര് / 👦👧</button><button class="close" id="pClose">✕ Close</button></div>`;
  $('pClose').onclick = () => peopleBox.classList.remove('show'); $('pMe').onclick = () => { peopleBox.classList.remove('show'); askName(); };
  if (group) { $('pGChat').onclick = () => { peopleBox.classList.remove('show'); setTarget({ k: 'g' }); openChat(); }; $('pGLeave').onclick = () => leaveGroup(); }
  $('peopleIn').querySelectorAll('button[data-a]').forEach((b) => b.onclick = () => {
    const p = others.get(b.dataset.id); if (!p) return; const nm = shownName(p.n, p.id);
    if (b.dataset.a === 'w') { lastWhisper = { k: 'w', id: p.id, n: nm }; setTarget(lastWhisper); peopleBox.classList.remove('show'); openChat(); }
    else if (b.dataset.a === 'g') invite(p);
    else muteFor10(p.id, nm);
  });
}
function openPeople() { peopleBox.classList.add('show'); $('pplDot').style.display = 'none'; renderPeople(); }
$('bPeople').onclick = openPeople; badge.onclick = openPeople;

// ---------- other players ----------
const others = new Map();       // id -> player
const everyone = new Map();     // id -> last seen (all towns), for the online counter
function makeAvatar(p) {
  const g = new THREE.Group();
  const a = astronaut(p.c === 'f' ? '#FF8FC7' : '#7CFC9A', false, p.c === 'f'); g.add(a.g); p.walker = a;
  const home = p.n && byUser[p.n];
  const tag = label(shownName(p.n, p.id) + (home ? ` 🏠#${home.n}` : ''), { color: home ? '#FFD23F' : '#7CFC9A', size: 40, scale: 0.8 });
  tag.position.y = 4.2; g.add(tag); p.tag = tag;
  world.add(g); p.g = g;
}
function setVehicle(p, m) {
  if (p.vm === m) return;
  if (p.veh) { p.g.remove(p.veh); p.veh = null; }
  p.vm = m;
  if (p.walker) p.walker.g.scale.setScalar(1);
  if (m !== 'walk' && VEH[m]) { p.veh = VEH[m].g.clone(true); p.veh.visible = true; p.veh.position.set(0, 0, 0); p.veh.rotation.set(0, 0, 0); p.g.add(p.veh); }
  p.walker.g.visible = m === 'walk';
  p.tag.position.y = m === 'walk' ? 4.2 : m === 'plane' ? 8 : 6;
}
const freeS = (s) => { s.removeFromParent(); s.material.map?.dispose(); s.material.dispose(); };
function drop(id) {
  const p = others.get(id); if (!p) return;
  if (p.g) { p.g.removeFromParent(); freeS(p.tag); if (p.bub) freeS(p.bub); }
  others.delete(id); renderPeople();
}
function onMsg(topic, buf) {
  let d; try { d = JSON.parse(buf.toString()); } catch { return; }
  if (topic === T_MOD) { if (d && d.d && d.s) applyMod(d); return; }
  if (!d || typeof d.i !== 'string' || d.i === ID || d.i.length > 12) return;
  everyone.set(d.i, performance.now());
  const n = cleanName(d.n);
  // chat messages
  if (d.t === 'c' || d.t === 'w') {
    if (typeof d.x !== 'string' || !d.x.trim()) return;
    const t = performance.now(); if (t - (lastFrom.get(d.i) || 0) < 1500) return; lastFrom.set(d.i, t);
    if (mutedBy(d.i, n)) return;
    const x = d.x.slice(0, MAX_LEN), who = shownName(n, d.i);
    if (topic === T_DM(ID) && d.t === 'w') { lastWhisper = { k: 'w', id: d.i, n: who }; addLine(`<b>🤫 ${esc(who)}:</b> ${esc(x)}`, 'w'); toast(`🤫 ${who}: ${x.slice(0, 40)}`); return; }
    if (group && topic === T_G(group.gid)) { onGroup(d); return; }
    if (topic === curTopic) { addLine(`<b>${esc(who)}:</b> ${esc(x)}`); const p = others.get(d.i); if (p && p.g) bubble(p, x); }
    return;
  }
  if (topic === T_DM(ID) && d.t === 'inv' && typeof d.gid === 'string' && d.gid.length < 30) { if (!mutedBy(d.i, n)) showInvite(d); return; }
  if (group && topic === T_G(group.gid)) { onGroup(d); return; }
  if (topic !== curTopic) return;
  // positions
  if (d.bye) { drop(d.i); return; }
  let p = others.get(d.i);
  if (!p) { p = { id: d.i, n, seen: 0 }; others.set(d.i, p); $('pplDot').textContent = '+'; $('pplDot').style.display = 'block'; }
  p.seen = performance.now();
  const ch = d.c === 'f' ? 'f' : 'm';
  if (p.g && (n !== p.n || ch !== p.c)) { drop(d.i); p = { id: d.i, n, seen: performance.now() }; others.set(d.i, p); }
  p.n = n; p.c = ch;
  if (d.m === 'map' || !Number.isFinite(d.x)) { p.mode = 'map'; if (p.g) p.g.visible = false; renderPeople(); return; }
  const fresh = !p.mode || p.mode === 'map';
  if (d.m === 'ride') { p.mode = 'ride'; p.ride = { r: String(d.r || '').slice(0, 12), s: Math.max(0, Math.min(3, d.s | 0)) }; if (!p.g) makeAvatar(p); if (fresh) renderPeople(); return; }
  p.ride = null; if (p.walker) p.walker.g.scale.setScalar(1); p.mode = d.m;
  p.t = { x: +d.x, y: +d.y || 0.3, z: +d.z, h: +d.h || 0 };
  if (!p.g) { makeAvatar(p); p.g.position.set(p.t.x, p.t.y, p.t.z); p.g.rotation.y = p.t.h; }
  if (VEH[d.m] || d.m === 'walk') setVehicle(p, d.m);
  if (fresh) renderPeople();
}
// ---------- 🪑 passenger seats: ride in another player's vehicle ----------
// total people per vehicle: bike 2, car 4, rover 4, heli 4, plane 4 (driver + passengers). Offsets are local to the vehicle.
const SEATS = {
  bike: [[0, 0.95, -0.95]],
  car: [[-0.55, 0.85, 0.25], [-0.55, 0.85, -0.95], [0.55, 0.85, -0.95]],
  rover: [[-0.7, 1.55, 0.5], [0.7, 1.55, -0.9], [-0.7, 1.55, -0.9]],
  heli: [[0.6, 1.25, 0.7], [-0.6, 1.25, -0.4], [0.6, 1.25, -0.4]],
  plane: [[0, 1.55, 1.1], [0, 1.55, -0.6], [0, 1.55, -2.1]],
};
const VNAME = { car: '🚗', bike: '🏍️', rover: '🛻', heli: '🚁', plane: '✈️' };
let ride = null;   // { r: driverId, s: seatIndex }
const bRide = el('button', { id: 'bRide', textContent: '🪑' });
bRide.style.cssText = 'position:fixed;left:50%;transform:translateX(-50%);bottom:calc(120px + env(safe-area-inset-bottom));z-index:13;display:none;background:var(--gold);color:#2B0A05;padding:10px 18px;font-size:16px;border:2px solid #2B0A05';
document.body.appendChild(bRide);
const ridersOf = (driverId) => [...others.values()].filter((p) => p.mode === 'ride' && p.ride && p.ride.r === driverId);
const seatPose = (a) => { a.legL.rotation.x = a.legR.rotation.x = -1.35; a.armL.rotation.x = a.armR.rotation.x = -0.5; a.torso.position.y = 0; };
function nearDriver() {   // a player in a vehicle, close to me, with a free seat
  if (ply.mode !== 'walk' || ride) return null;
  let best = null, bd = 7;
  for (const p of others.values()) {
    if (!p.g || !SEATS[p.vm] || p.mode !== p.vm) continue;
    const d = Math.hypot(p.g.position.x - ply.x, p.g.position.z - ply.z);
    if (d < bd && p.g.position.y < 2 && ridersOf(p.id).length < SEATS[p.vm].length) { bd = d; best = p; }
  }
  return best;
}
function sitIn(p) {
  const used = new Set(ridersOf(p.id).map((q) => q.ride.s)); let s = 0; while (used.has(s)) s++;
  if (s >= SEATS[p.vm].length) { toast('🪑 Seat ഒഴിവില്ല'); return; }
  ride = { r: p.id, s }; seatPose(VEH.walk); toast(`🪑 ${shownName(p.n, p.id)}-ന്റെ ${VNAME[p.vm]}-ൽ കയറി!`); send(true);
}
function standUp(msg) {
  if (!ride) return; const p = others.get(ride.r); ride = null; animWalk(VEH.walk, 0, 0); VEH.walk.g.rotation.x = 0;
  ply.y = 0.3; if (p && p.g) { ply.x = p.g.position.x + 3 * Math.cos(p.g.rotation.y); ply.z = p.g.position.z - 3 * Math.sin(p.g.rotation.y); }
  if (msg) toast(msg); send(true);
}
bRide.onclick = () => { if (ride) standUp('🚶 ഇറങ്ങി'); else { const p = nearDriver(); if (p) sitIn(p); } };
function stepRide() {
  if (ride) {
    const p = others.get(ride.r);
    if (!p || !p.g || !SEATS[p.vm] || p.mode !== p.vm) { standUp('🚶 Driver വണ്ടിയിൽ നിന്ന് ഇറങ്ങി'); return; }
    if (ply.mode !== 'walk') { standUp(); return; }
    const [sx, sy, sz] = SEATS[p.vm][ride.s] || SEATS[p.vm][0], h = p.g.rotation.y, c = Math.cos(h), s = Math.sin(h);
    ply.x = p.g.position.x + sx * c + sz * s; ply.z = p.g.position.z - sx * s + sz * c; ply.y = p.g.position.y + sy; ply.h = h; ply.v = 0;
    const W = VEH.walk.g; W.position.set(ply.x, ply.y - 0.9, ply.z); W.rotation.y = h; W.scale.setScalar(0.85); seatPose(VEH.walk);
    bRide.style.display = 'block'; bRide.textContent = '🚶 ഇറങ്ങൂ';
  } else {
    VEH.walk.g.scale.setScalar(1);
    const p = nearDriver(); bRide.style.display = p ? 'block' : 'none';
    if (p) { const t = `🪑 ${shownName(p.n, p.id)}-ന്റെ ${VNAME[p.vm]}-ൽ കയറൂ`; if (bRide.textContent !== t) bRide.textContent = t; }
  }
}
// someone else riding: sit their astronaut in the driver's vehicle (or in MY vehicle if I am the driver)
function placeRider(p) {
  const r = p.ride, drv = r.r === ID ? { g: VEH[ply.mode]?.g, vm: ply.mode } : others.get(r.r);
  const seats = drv && SEATS[drv.vm];
  if (!drv || !drv.g || !seats || !seats[r.s]) { p.g.visible = false; return; }
  p.g.visible = true; p.walker.g.visible = true; if (p.veh) { p.g.remove(p.veh); p.veh = null; p.vm = 'ride'; }
  const [sx, sy, sz] = seats[r.s], h = drv.g.rotation.y, c = Math.cos(h), s = Math.sin(h);
  p.g.position.set(drv.g.position.x + sx * c + sz * s, drv.g.position.y + sy - 0.9, drv.g.position.z - sx * s + sz * c);
  p.g.rotation.y = h; p.walker.g.scale.setScalar(0.85); seatPose(p.walker); p.tag.position.y = 4;
}

// chat bubble above a head
const meBubble = {};
function bubble(p, text) {
  const host = p === meBubble ? VEH[ply.mode === 'map' ? 'walk' : ply.mode]?.g : p.g; if (!host) return;
  if (p.bub) freeS(p.bub);
  const s = label(text.length > 28 ? text.slice(0, 27) + '…' : text, { color: '#111111', bg: 'rgba(255,255,255,0.92)', size: 40, scale: 0.8 });
  s.position.y = (p.tag ? p.tag.position.y : 3.7) + 1.4; host.add(s); p.bub = s; p.bubT = performance.now();
}

// ---------- every frame (called from the page loop) ----------
let lastTown = 0, lastCount = 0;
function step(dt, t) {
  if (!asked && ply.mode && ply.mode !== 'map') askName();
  btns.classList.toggle('show', connected && !!ply.mode && ply.mode !== 'map');
  if (A.CUR !== lastTown) { lastTown = A.CUR; joinTown(); }
  stepRide(); send(false);
  const tn = performance.now(), k = 1 - Math.exp(-10 * dt);
  const cam = A.camera.position, list = [];
  for (const p of others.values()) {
    if (tn - p.seen > GONE_MS) { drop(p.id); continue; }
    if (p.bub && tn - p.bubT > 5000) { freeS(p.bub); p.bub = null; }
    if (!p.g || p.mode === 'map') continue;
    if (p.mode === 'ride') { placeRider(p); continue; }
    const g = p.g, px = g.position.x, pz = g.position.z;
    g.position.x += (p.t.x - px) * k; g.position.y += (p.t.y - g.position.y) * k; g.position.z += (p.t.z - pz) * k;
    let dh = p.t.h - g.rotation.y; dh = Math.atan2(Math.sin(dh), Math.cos(dh)); g.rotation.y += dh * k;
    if (p.vm === 'walk') { const dist = Math.hypot(g.position.x - px, g.position.z - pz), sp = dist / Math.max(dt, 1e-3);
      p.cyc = (p.cyc || 0) + dist * 3.4; p.amt = (p.amt || 0) + (Math.min(1, sp / 2.5) - (p.amt || 0)) * k; animWalk(p.walker, p.cyc, p.amt); }
    list.push([Math.hypot(g.position.x - cam.x, g.position.z - cam.z), p]);
  }
  list.sort((a, b) => a[0] - b[0]).forEach(([, p], i) => { p.g.visible = i < MAX_SHOWN; });
  if (meBubble.bub && tn - meBubble.bubT > 5000) { freeS(meBubble.bub); meBubble.bub = null; }
  if (tn - lastCount > 1000) {
    lastCount = tn;
    for (const [id, s] of everyone) if (tn - s > 12000) everyone.delete(id);
    const here = [...others.values()].filter((p) => p.mode && p.mode !== 'map').length;
    badge.innerHTML = connected ? `🟢 LIVE <b>${everyone.size + 1}</b> online · ഈ town-ൽ <b>${here}</b>` : '🟡 LIVE connecting…';
  }
}
addEventListener('pagehide', () => { if (curTopic) pub(curTopic, { i: ID, bye: 1 }); if (group) pub(T_G(group.gid), { t: 'leave', i: ID }); });
document.addEventListener('visibilitychange', () => { if (document.hidden && curTopic) pub(curTopic, { i: ID, bye: 1 }); else send(true); });
window.LIVE = { step, askName, openChat, openPeople, get online() { return everyone.size + 1; }, get here() { return others.size; }, get connected() { return connected; }, _dbg: { others, get group() { return group; }, setTarget, chatBar } };
sys('🟢 LIVE chat: 💬 town · 🤫 whisper · 👥 group (max 3) · ⏳ 2 sec-ൽ ഒരു message');
showChar();
connect();
