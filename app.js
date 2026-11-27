const DB_URL = "https://juegogps-default-rtdb.europe-west1.firebasedatabase.app"

let miId = "jug_" + Math.random().toString(36).substr(2, 6);
let miNombre = "Jugador", sala = "ARTEIXO1", miHP = 100;
let balas = 8, maxBalas = 8, recargando = false, misKills = 0, ultimoBotiquin = 0;
let mLat = 43.3048, mLng = -8.5082, rumboAct = 0, usandoAbsoluta = false;
let rivales = {}, blancoActual = null, calles = [];
let mapaRealCargado = false, descargandoMapa = false, gpsBloqueadoManual = false, indiceServidor = 0;

const SERVIDORES_OSM = [
  "https://overpass-api.de",
  "https://overpass-api.de",
  "https://overpass-api.de"
];

function entrarPartida() {
  if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
    DeviceOrientationEvent.requestPermission().catch(() => {});
  }
  miNombre = document.getElementById('inp-nombre').value.trim() || "Jugador";
  sala = document.getElementById('inp-sala').value.trim().toUpperCase() || "ARTEIXO1";
  document.getElementById('lobby').style.display = 'none';
  crearCrucetaInterior();
  ajustarCanvas();
  iniciarSensores();
  iniciarRed();
}

function crearCrucetaInterior() {
  const pad = document.createElement('div');
  pad.style.cssText = 'position:absolute;bottom:10px;left:10px;display:grid;grid-template-columns:repeat(3,32px);gap:4px;z-index:25';
  [['',''],['▲','N'],['',''],['◀','O'],['▼','S'],['▶','E']].forEach(b => {
    const el = document.createElement('button');
    el.innerText = b;
    el.style.cssText = b ? 'height:32px;background:#0f172a;border:1px solid #38bdf8;color:#38bdf8;border-radius:6px' : 'visibility:hidden';
    if (b) el.onclick = () => {
      gpsBloqueadoManual = true;
      if (b === 'N') mLat += 0.00005; if (b === 'S') mLat -= 0.00005;
      if (b === 'E') mLng += 0.00005; if (b === 'O') mLng -= 0.00005;
      evaluarBlancos(); dibujarRadar();
    };
    pad.appendChild(el);
  });
  document.getElementById('zona-inferior').appendChild(pad);
}

function generarMapaBase(lat, lng) {
  if (mapaRealCargado) return;
  calles = [];
  const p = 0.00045;
  for (let i = -4; i <= 4; i++) {
    calles.push({ tipo: 'calle', geometry: [{ lat: lat - 0.002, lon: lng + i * p }, { lat: lat + 0.002, lon: lng + i * p }] });
    calles.push({ tipo: 'calle', geometry: [{ lat: lat + i * p, lon: lng - 0.0025 }, { lat: lat + i * p, lon: lng + 0.0025 }] });
  }
}
generarMapaBase(mLat, mLng);

function cargarCallesReales(lat, lng) {
  if (descargandoMapa || mapaRealCargado) return;
  descargandoMapa = true;
  document.getElementById('estado-mapa').innerText = "Cargando calles...";
  const srv = SERVIDORES_OSM[indiceServidor % SERVIDORES_OSM.length];
  const consulta = `[out:json][timeout:10];way(around:400,${lat},${lng})["highway"];out geom;`;
  fetch(srv + "?data=" + encodeURIComponent(consulta))
    .then(r => { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
    .then(d => {
      descargandoMapa = false;
      if (d && d.elements && d.elements.length > 0) {
        calles = d.elements.filter(el => el.geometry).map(el => ({
          tipo: el.tags && (el.tags.highway === 'primary' || el.tags.highway === 'secondary') ? 'avenida' : 'calle',
          geometry: el.geometry
        }));
        mapaRealCargado = true;
        document.getElementById('estado-mapa').innerText = `Mapa Real (${calles.length} calles)`;
        dibujarRadar();
      }
    })
    .catch(err => {
      descargandoMapa = false;
      indiceServidor++;
      document.getElementById('estado-mapa').innerText = "Reintentando (" + (err.message || "Red") + ")";
      setTimeout(() => cargarCallesReales(mLat, mLng), 4000);
    });
}

function alRecibirGPS(p) {
  if (gpsBloqueadoManual) return;
  mLat = p.coords.latitude; mLng = p.coords.longitude;
  if (!mapaRealCargado) {
    document.getElementById('estado-mapa').innerText = `GPS OK (±${Math.round(p.coords.accuracy)}m)`;
    generarMapaBase(mLat, mLng);
    cargarCallesReales(mLat, mLng);
  }
  evaluarBlancos(); dibujarRadar();
}

function iniciarSensores() {
  const v = document.getElementById('video');
  if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
    navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false })
      .then(s => { v.srcObject = s; })
      .catch(err => { document.getElementById('info').innerText = "Cámara: " + err.name; });
  }
  if ("geolocation" in navigator) {
    document.getElementById('estado-mapa').innerText = "Buscando GPS...";
    navigator.geolocation.getCurrentPosition(alRecibirGPS, () => {}, { enableHighAccuracy: false, timeout: 6000, maximumAge: 30000 });
    navigator.geolocation.watchPosition(alRecibirGPS, err => {
      document.getElementById('estado-mapa').innerText = "GPS: " + err.message;
    }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 2000 });
  }
  window.addEventListener('deviceorientationabsolute', e => procesarBrujula(e, true), true);
  window.addEventListener('deviceorientation', e => procesarBrujula(e, false), true);
}

function procesarBrujula(e, esAbs) {
  if (esAbs) usandoAbsoluta = true;
  if (!esAbs && usandoAbsoluta) return;
  let r = e.webkitCompassHeading !== undefined ? e.webkitCompassHeading : (e.alpha !== null ? 360 - e.alpha : null);
  if (r !== null && !isNaN(r)) {
    const n = (r + 360) % 360;
    let d = n - rumboAct;
    if (d > 180) d -= 360; if (d < -180) d += 360;
    rumboAct = (rumboAct + d * 0.35 + 360) % 360;
    document.getElementById('t-rumbo').innerText = "Rumbo: " + Math.round(rumboAct) + "°";
    evaluarBlancos(); dibujarRadar();
  }
}
function iniciarRed() {
  setInterval(() => {
    fetch(`${DB_URL}/salas/${sala}/${miId}.json`, {
      method: 'PATCH',
      body: JSON.stringify({ nombre: miNombre, lat: mLat, lng: mLng, rumbo: Math.round(rumboAct), ts: Date.now() })
    }).catch(() => {});

    fetch(`${DB_URL}/salas/${sala}.json`).then(r => r.json()).then(data => {
      if (!data) return;
      if (data[miId] && data[miId].hp !== undefined) {
        if (data[miId].hp < miHP) {
          document.getElementById('visor').style.boxShadow = "inset 0 0 60px red";
          try { if (navigator.vibrate) navigator.vibrate(250); } catch (e) {}
          setTimeout(() => { document.getElementById('visor').style.boxShadow = "none"; }, 250);
        }
        miHP = data[miId].hp;
        document.getElementById('t-hp').innerText = "HP: " + miHP;
        document.getElementById('btn-revivir').style.display = miHP <= 0 ? 'block' : 'none';
      } else {
        fetch(`${DB_URL}/salas/${sala}/${miId}.json`, { method: 'PATCH', body: JSON.stringify({ hp: 100 }) });
      }
      rivales = {};
      const ah = Date.now();
      for (let id in data) {
        if (id !== miId && data[id] && (ah - data[id].ts < 15000)) rivales[id] = data[id];
      }
      evaluarBlancos(); dibujarRadar();
    }).catch(() => {});
  }, 1000);
}

function calcDistAng(lat1, lng1, lat2, lng2) {
  const R = 6371000, dLat = (lat2 - lat1) * Math.PI / 180, dLng = (lng2 - lng1) * Math.PI / 180;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLng / 2) ** 2;
  const dist = Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
  const y = Math.sin(dLng) * Math.cos(lat2 * Math.PI / 180);
  const x = Math.cos(lat1 * Math.PI / 180) * Math.sin(lat2 * Math.PI / 180) - Math.sin(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.cos(dLng);
  const ang = (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
  return { dist, ang };
}

function evaluarBlancos() {
  blancoActual = null;
  let txt = "Buscando rivales en " + sala + "...";
  for (let id in rivales) {
    const r = rivales[id];
    if ((r.hp ?? 100) <= 0) continue;
    const res = calcDistAng(mLat, mLng, r.lat, r.lng);
    txt = `${r.nombre}: ${res.dist}m (${Math.round(res.ang)}°) [${r.hp ?? 100} HP]`;
    let diff = Math.abs(rumboAct - res.ang);
    if (diff > 180) diff = 360 - diff;
    if (diff <= 18 && res.dist <= 120) blancoActual = Object.assign({ id: id }, r);
  }
  document.getElementById('info').innerText = miHP <= 0 ? "¡HAS SIDO ELIMINADO!" : txt;
  const mir = document.getElementById('mirilla'), al = document.getElementById('alerta');
  if (blancoActual && miHP > 0) {
    mir.classList.add('on');
    al.innerText = "¡" + blancoActual.nombre.toUpperCase() + " EN MIRA!";
    al.style.display = 'block';
  } else {
    mir.classList.remove('on');
    al.style.display = 'none';
  }
}

const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
function crearRuido(dur) {
  const buf = audioCtx.createBuffer(1, audioCtx.sampleRate * dur, audioCtx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const src = audioCtx.createBufferSource(); src.buffer = buf; return src;
}
function sonar(tipo) {
  try {
    if (audioCtx.state === 'suspended') audioCtx.resume();
    const t = audioCtx.currentTime;
    if (tipo === 'tiro') {
      const r = crearRuido(0.28), f = audioCtx.createBiquadFilter(), g = audioCtx.createGain();
      f.type = 'lowpass'; f.frequency.setValueAtTime(1400, t); f.frequency.exponentialRampToValueAtTime(120, t + 0.25);
      g.gain.setValueAtTime(0.9, t); g.gain.exponentialRampToValueAtTime(0.01, t + 0.28);
      r.connect(f); f.connect(g); g.connect(audioCtx.destination); r.start(t);
    } else if (tipo === 'vacio') {
      const r = crearRuido(0.03), f = audioCtx.createBiquadFilter(), g = audioCtx.createGain();
      f.type = 'highpass'; f.frequency.value = 2200; g.gain.setValueAtTime(0.4, t);
      r.connect(f); f.connect(g); g.connect(audioCtx.destination); r.start(t);
    } else if (tipo === 'recarga') {
      [0, 0.35].forEach((ret, idx) => {
        const r = crearRuido(0.06), f = audioCtx.createBiquadFilter(), g = audioCtx.createGain();
        f.type = 'bandpass'; f.frequency.value = idx === 0 ? 1800 : 2600;
        g.gain.setValueAtTime(0.5, t + ret); g.gain.exponentialRampToValueAtTime(0.01, t + ret + 0.06);
        r.connect(f); f.connect(g); g.connect(audioCtx.destination); r.start(t + ret);
      });
    } else if (tipo === 'hit') {
      const o = audioCtx.createOscillator(), g = audioCtx.createGain();
      o.type = 'sine'; o.frequency.setValueAtTime(1400, t); o.frequency.exponentialRampToValueAtTime(900, t + 0.06);
      g.gain.setValueAtTime(0.45, t); g.gain.exponentialRampToValueAtTime(0.01, t + 0.06);
      o.connect(g); g.connect(audioCtx.destination); o.start(t); o.stop(t + 0.06);
    }
  } catch (e) {}
}

document.getElementById('btn-fuego').onclick = function() {
  if (miHP <= 0 || recargando) return;
  if (balas <= 0) { sonar('vacio'); return; }
  balas--;
  document.getElementById('t-ammo').innerText = `Balas: ${balas}/${maxBalas}`;
  sonar('tiro');
  const v = document.getElementById('visor');
  v.style.boxShadow = "inset 0 0 40px rgba(255,255,255,.6)";
  try { if (navigator.vibrate) navigator.vibrate(60); } catch (e) {}
  setTimeout(() => { v.style.boxShadow = "none"; }, 100);
  if (blancoActual) {
    sonar('hit');
    const vAntes = blancoActual.hp ?? 100, nv = Math.max(0, vAntes - 25);
    if (vAntes > 0 && nv === 0) { misKills++; document.getElementById('t-kills').innerText = `Kills: ${misKills}`; }
    fetch(`${DB_URL}/salas/${sala}/${blancoActual.id}.json`, { method: 'PATCH', body: JSON.stringify({ hp: nv }) });
  }
};

if (document.getElementById('btn-recarga')) {
  document.getElementById('btn-recarga').onclick = function() {
    if (recargando || balas === maxBalas) return;
    recargando = true;
    document.getElementById('t-ammo').innerText = "Recargando...";
    sonar('recarga');
    setTimeout(() => { balas = maxBalas; recargando = false; document.getElementById('t-ammo').innerText = `Balas: ${balas}/${maxBalas}`; }, 1200);
  };
}

document.getElementById('btn-revivir').onclick = function() {
  miHP = 100;
  fetch(`${DB_URL}/salas/${sala}/${miId}.json`, { method: 'PATCH', body: JSON.stringify({ hp: 100 }) });
  document.getElementById('btn-revivir').style.display = 'none';
};

function curar() {
  if (miHP <= 0 || miHP >= 100) return;
  const ahora = Date.now();
  if (ahora - ultimoBotiquin < 10000) return;
  ultimoBotiquin = ahora;
  miHP = Math.min(100, miHP + 35);
  document.getElementById('t-hp').innerText = "HP: " + miHP;
  sonar('recarga');
  fetch(`${DB_URL}/salas/${sala}/${miId}.json`, { method: 'PATCH', body: JSON.stringify({ hp: miHP }) });
}

window.addEventListener('keydown', e => {
  if (e.code === 'Space' || e.key === 'Enter') { e.preventDefault(); document.getElementById('btn-fuego').click(); }
  else if (e.key === 'r' || e.key === 'R') { if (document.getElementById('btn-recarga')) document.getElementById('btn-recarga').click(); }
  else if (e.key === 'h' || e.key === 'H') curar();
});

const canvas = document.getElementById('radar'), ctx = canvas.getContext('2d');
function ajustarCanvas() {
  const z = document.getElementById('zona-inferior'), s = Math.min(z.clientWidth, z.clientHeight) - 12;
  canvas.width = s; canvas.height = s; dibujarRadar();
}
window.addEventListener('resize', ajustarCanvas);

function dibujarRadar() {
  const w = canvas.width, h = canvas.height, cx = w / 2, cy = h / 2, r = w / 2 - 6;
  ctx.clearRect(0, 0, w, h);
  ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.clip();
  ctx.translate(cx, cy); ctx.rotate(-rumboAct * Math.PI / 180);
  const esc = r / 90, mLatM = 111320, mLngM = 111320 * Math.cos(mLat * Math.PI / 180);
  for (let c of calles) {
    ctx.strokeStyle = c.tipo === 'avenida' ? '#64748b' : '#334155';
    ctx.lineWidth = c.tipo === 'avenida' ? 8 : 5; ctx.lineCap = 'round';
    ctx.beginPath();
    for (let i = 0; i < c.geometry.length; i++) {
      const pt = c.geometry[i], px = (pt.lon - mLng) * mLngM * esc, py = -(pt.lat - mLat) * mLatM * esc;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.stroke();
  }
  ctx.restore();
  ctx.strokeStyle = 'rgba(56,189,248,0.45)'; ctx.lineWidth = 1.5;
  for (let i = 1; i <= 3; i++) { ctx.beginPath(); ctx.arc(cx, cy, (r / 3) * i, 0, Math.PI * 2); ctx.stroke(); }
  ctx.fillStyle = 'rgba(56,189,248,0.22)'; ctx.beginPath(); ctx.moveTo(cx, cy);
  ctx.arc(cx, cy, r, -Math.PI / 2 - 0.3, -Math.PI / 2 + 0.3); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#38bdf8'; ctx.beginPath(); ctx.arc(cx, cy, 6, 0, Math.PI * 2); ctx.fill();
  for (let id in rivales) {
    const rv = rivales[id];
    if ((rv.hp ?? 100) <= 0) continue;
    const res = calcDistAng(mLat, mLng, rv.lat, rv.lng);
    const angRel = (res.ang - rumboAct - 90) * Math.PI / 180, dEsc = Math.min(r - 12, (res.dist / 90) * r);
    const ex = cx + Math.cos(angRel) * dEsc, ey = cy + Math.sin(angRel) * dEsc;
    ctx.fillStyle = '#ef4444'; ctx.beginPath(); ctx.arc(ex, ey, 7, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.font = 'bold 10px sans-serif'; ctx.fillText(rv.nombre, ex + 9, ey + 3);
  }
}
