// 🟢 LIVE multiplayer for Mallu Mars Colony.
// Everyone who walks / drives in the same town at the same time sees each other as astronauts (or in their vehicle),
// with their name above the head, and can send emoji reactions (no free-text chat: safe for kids).
// Transport: a free public MQTT broker over secure WebSocket (no account, no server of our own).
// Only a chosen name + position is sent. Nothing is stored.
const A = window.MARS_LIVE_API;
const { THREE, world, ply, VEH, astronaut, label, clean, toast, townAt, byUser, MOBILE } = A;

const BROKERS = ['wss://broker.hivemq.com:8884/mqtt', 'wss://broker.emqx.io:8084/mqtt'];
const ROOT = 'malluclips-mars/v1';
const ID = Math.random().toString(36).slice(2, 10);
const MAX_SHOWN = MOBILE ? 25 : 40;          // draw at most this many other players (nearest first)
const GONE_MS = 7000;                         // no message for this long = left
const EMOJIS = ['👋', '😂', '🔥', '❤️', '🚀', '🎉'];

// ---------- UI ----------
const css = document.createElement('style');
css.textContent = `
#liveBadge { position:fixed; right:12px; top:calc(10px + env(safe-area-inset-top)); z-index:15; background:var(--card); border:1px solid #7CFC9A88; color:var(--ink);
  font-size:12px; font-weight:800; padding:5px 10px; border-radius:999px; pointer-events:none; }
#liveBadge b { color:#7CFC9A; }
#emoBar { position:fixed; left:12px; bottom:calc(220px + env(safe-area-inset-bottom)); z-index:12; display:none; gap:4px; background:var(--card); padding:4px; border-radius:999px; border:1px solid #ffffff33; }
#emoBar.show { display:flex; }
#emoBar button { width:38px; height:38px; padding:0; font-size:20px; background:transparent; }
#nameBox { position:fixed; inset:0; z-index:45; display:none; align-items:center; justify-content:center; background:#000a; }
#nameBox.show { display:flex; }
#nameBox form { width:min(90vw, 360px); background:var(--card); border:2px solid var(--gold); border-radius:20px; padding:18px; text-align:center; }
#nameBox h3 { margin:0 0 6px; font-family:Anton, sans-serif; font-weight:400; color:var(--gold); letter-spacing:1px; }
#nameBox p { margin:0 0 10px; font-size:13px; opacity:.85; }
#nameBox input { width:100%; box-sizing:border-box; font:inherit; font-size:16px; padding:9px 14px; border-radius:999px; border:2px solid #ffffff33; background:#00000077; color:var(--ink); outline:none; }
#nameBox .row { display:flex; gap:8px; margin-top:12px; }
#nameBox .row button { flex:1; }`;
document.head.appendChild(css);
const badge = Object.assign(document.createElement('div'), { id: 'liveBadge', innerHTML: '🟡 LIVE…' });
const emoBar = Object.assign(document.createElement('div'), { id: 'emoBar' });
EMOJIS.forEach((e) => { const b = document.createElement('button'); b.textContent = e; b.onclick = () => react(e); emoBar.appendChild(b); });
const nameBox = Object.assign(document.createElement('div'), { id: 'nameBox' });
nameBox.innerHTML = `<form><h3>🟢 LIVE MARS</h3><p>നിങ്ങളുടെ പേര് മറ്റുള്ളവർ കാണും.<br>Instagram username അടിക്കൂ (വീട് ഉണ്ടെങ്കിൽ 🏠 കാണിക്കും)</p>
  <input id="liveName" maxlength="30" placeholder="@username" autocomplete="off" autocapitalize="off" spellcheck="false">
  <div class="row"><button type="button" class="close" id="liveGuest">Guest</button><button class="go">✅ OK</button></div></form>`;
document.body.append(badge, emoBar, nameBox);

// ---------- my name ----------
const cleanName = (s) => clean(String(s || '')).replace(/[^a-z0-9._]/g, '').slice(0, 30);
let myName = localStorage.getItem('marsLiveName');
let asked = myName !== null;
function askName() {
  asked = true; nameBox.classList.add('show');
  const inp = nameBox.querySelector('#liveName'); inp.value = myName || ''; setTimeout(() => inp.focus(), 50);
  nameBox.querySelector('form').onsubmit = (e) => { e.preventDefault(); setName(cleanName(inp.value)); };
  nameBox.querySelector('#liveGuest').onclick = () => setName('');
}
function setName(n) {
  myName = n; localStorage.setItem('marsLiveName', n); nameBox.classList.remove('show');
  toast(n ? `🟢 LIVE: @${n} ആയി കളിക്കുന്നു` : '🟢 LIVE: Guest ആയി കളിക്കുന്നു'); send(true);
}
const shownName = (n, id) => (n ? '@' + n : 'Guest ' + id.slice(0, 3).toUpperCase());

// ---------- connection ----------
let client = null, connected = false, curTopic = null;
async function connect(bi = 0) {
  try {
    const mod = await import('https://cdn.jsdelivr.net/npm/mqtt@5.10.1/dist/mqtt.esm.js');
    const mqtt = mod.connect ? mod : mod.default;
    client = mqtt.connect(BROKERS[bi], { clientId: 'mars_' + ID, clean: true, reconnectPeriod: 4000, connectTimeout: 8000, keepalive: 30 });
    let ok = false;
    client.on('connect', () => { ok = connected = true; curTopic = null; client.subscribe(ROOT + '/all'); joinTown(); send(true); });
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
function myState() { return { i: ID, n: myName || '', m: ply.mode, x: r1(ply.x), y: r1(ply.y), z: r1(ply.z), h: Math.round(ply.h * 100) / 100 }; }
function send(force) {
  if (!connected || !curTopic) return;
  const now = performance.now(), s = myState(), key = `${s.m}${s.x}${s.y}${s.z}${s.h}${s.n}`;
  const moving = key !== lastKey;
  if (force || (moving && now - lastSend > 220) || now - lastSend > 2500) {   // ~4.5 msgs/s while moving, heartbeat every 2.5 s
    if (s.m === 'map' || !s.m) pub(curTopic, { i: ID, m: 'map' }); else pub(curTopic, s);
    lastSend = now; lastKey = key;
  }
  if (now - lastAll > 5000) { pub(ROOT + '/all', { i: ID }); lastAll = now; }
}
function react(e) { if (ply.mode === 'map') return; pub(curTopic, { i: ID, e }); bubble(meBubble, e); }

// ---------- other players ----------
const others = new Map();       // id -> player
const everyone = new Map();     // id -> last seen (all towns), for the online counter
function makeAvatar(p) {
  const g = new THREE.Group();
  const a = astronaut('#7CFC9A'); g.add(a.g); p.walker = a;
  const home = p.n && byUser[p.n];
  const tag = label(shownName(p.n, p.id) + (home ? ` 🏠#${home.n}` : ''), { color: home ? '#FFD23F' : '#7CFC9A', size: 40, scale: 0.8 });
  tag.position.y = 4.2; g.add(tag); p.tag = tag;
  world.add(g); p.g = g;
}
function setVehicle(p, m) {
  if (p.vm === m) return;
  if (p.veh) { p.g.remove(p.veh); p.veh = null; }
  p.vm = m;
  if (m !== 'walk' && VEH[m]) { p.veh = VEH[m].g.clone(true); p.veh.visible = true; p.veh.position.set(0, 0, 0); p.veh.rotation.set(0, 0, 0); p.g.add(p.veh); }
  p.walker.g.visible = m === 'walk';
  p.tag.position.y = m === 'walk' ? 4.2 : m === 'plane' ? 8 : 6;
}
function drop(id) {
  const p = others.get(id); if (!p) return;
  if (p.g) { p.g.removeFromParent(); p.tag.material.map?.dispose(); p.tag.material.dispose(); }
  others.delete(id);
}
function onMsg(topic, buf) {
  let d; try { d = JSON.parse(buf.toString()); } catch { return; }
  if (!d || typeof d.i !== 'string' || d.i === ID || d.i.length > 12) return;
  everyone.set(d.i, performance.now());
  if (topic !== curTopic) return;
  if (d.bye) { drop(d.i); return; }
  let p = others.get(d.i);
  if (!p) { p = { id: d.i, n: '', seen: 0 }; others.set(d.i, p); }
  p.seen = performance.now();
  if (d.e) { if (EMOJIS.includes(d.e) && p.g) bubble(p, d.e); return; }
  if (d.m === 'map' || !Number.isFinite(d.x)) { p.mode = 'map'; if (p.g) p.g.visible = false; return; }
  const n = cleanName(d.n);
  if (p.g && n !== p.n) { drop(d.i); p = { id: d.i, n, seen: performance.now() }; others.set(d.i, p); }
  p.n = n; p.mode = d.m;
  p.t = { x: +d.x, y: +d.y || 0.3, z: +d.z, h: +d.h || 0 };
  if (!p.g) { makeAvatar(p); p.g.position.set(p.t.x, p.t.y, p.t.z); p.g.rotation.y = p.t.h; }
  if (VEH[d.m] || d.m === 'walk') setVehicle(p, d.m);
}
// emoji bubble above a head
const meBubble = { g: null };
function bubble(p, e) {
  const host = p === meBubble ? VEH[ply.mode === 'map' ? 'walk' : ply.mode]?.g : p.g; if (!host) return;
  if (p.bub) { p.bub.removeFromParent(); p.bub.material.map?.dispose(); p.bub.material.dispose(); }
  const s = label(e, { bg: 'rgba(0,0,0,0)', size: 96, scale: 1.6 }); s.position.y = (p.tag ? p.tag.position.y : 4) + 2.2; host.add(s);
  p.bub = s; p.bubT = performance.now();
}

// ---------- every frame (called from the page loop) ----------
let lastTown = 0, lastCount = 0;
function step(dt, t) {
  if (!asked && ply.mode && ply.mode !== 'map') askName();
  emoBar.classList.toggle('show', connected && ply.mode !== 'map' && !!ply.mode);
  if (A.CUR !== lastTown) { lastTown = A.CUR; joinTown(); }
  send(false);
  const now = performance.now(), k = 1 - Math.exp(-10 * dt);
  const cam = A.camera.position, list = [];
  for (const p of others.values()) {
    if (now - p.seen > GONE_MS) { drop(p.id); continue; }
    if (!p.g || p.mode === 'map') continue;
    const g = p.g, px = g.position.x, pz = g.position.z;
    g.position.x += (p.t.x - px) * k; g.position.y += (p.t.y - g.position.y) * k; g.position.z += (p.t.z - pz) * k;
    let dh = p.t.h - g.rotation.y; dh = Math.atan2(Math.sin(dh), Math.cos(dh)); g.rotation.y += dh * k;
    if (p.vm === 'walk') { const sp = Math.hypot(g.position.x - px, g.position.z - pz) / Math.max(dt, 1e-3), sw = Math.sin(t * 9 + p.id.charCodeAt(0)) * Math.min(1, sp / 2);
      p.walker.legL.rotation.x = sw * 0.6; p.walker.legR.rotation.x = -sw * 0.6; }
    if (p.bub && now - p.bubT > 3000) { p.bub.removeFromParent(); p.bub = null; }
    list.push([Math.hypot(g.position.x - cam.x, g.position.z - cam.z), p]);
  }
  list.sort((a, b) => a[0] - b[0]).forEach(([, p], i) => { p.g.visible = i < MAX_SHOWN; });
  if (meBubble.bub && now - meBubble.bubT > 3000) { meBubble.bub.removeFromParent(); meBubble.bub = null; }
  if (now - lastCount > 1000) {
    lastCount = now;
    for (const [id, s] of everyone) if (now - s > 12000) everyone.delete(id);
    const here = [...others.values()].filter((p) => p.mode && p.mode !== 'map').length;
    badge.innerHTML = connected ? `🟢 LIVE <b>${everyone.size + 1}</b> online · ഈ town-ൽ <b>${here}</b> പേർ` : '🟡 LIVE connecting…';
  }
}
addEventListener('pagehide', () => { if (curTopic) pub(curTopic, { i: ID, bye: 1 }); });
document.addEventListener('visibilitychange', () => { if (document.hidden && curTopic) pub(curTopic, { i: ID, bye: 1 }); else send(true); });
window.LIVE = { step, askName, get online() { return everyone.size + 1; }, get here() { return others.size; }, get connected() { return connected; } };
connect();
