const DB_URL = "https://juegogps-default-rtdb.europe-west1.firebasedatabase.app"

let miId = "jug_" + Math.random().toString(36).substr(2, 6);
let miNombre = "Jugador";
let sala = "ARTEIXO1";
let miHP = 100;
let balas = 8;
let maxBalas = 8;
let recargando = false;
let misKills = 0;
let mLat = 43.3048;
let mLng = -8.5082;
let rumboAct = 0;
let usandoAbsoluta = false;
let rivales = {};
let blancoActual = null;
let calles = [];
let mapaRealCargado = false;

document.getElementById('btn-fuego').onclick = disparar;
document.getElementById('btn-revivir').onclick = revivir;

function entrarPartida() {
  // Pedir permiso de brújula específico para iPhone (iOS 13+)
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

let descargandoMapa = false;

let indiceServidor = 0;
const SERVIDORES_OSM = [
  "https://overpass-api.de",
  "https://overpass-api.de",
  "https://overpass-api.de"
];

function cargarCallesReales(lat, lng) {
  if (descargandoMapa || mapaRealCargado) return;
  descargandoMapa = true;
  document.getElementById('estado-mapa').innerText = "Cargando calles...";
  
  const srv = SERVIDORES_OSM[indiceServidor % SERVIDORES_OSM.length];
  const consulta = `[out:json][timeout:10];way(around:400,${lat},${lng})["highway"];out geom;`;
  const url = srv + "?data=" + encodeURIComponent(consulta);

  fetch(url)
    .then(r => {
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.json();
    })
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
      } else {
        document.getElementById('estado-mapa').innerText = "Zona sin calles OSM";
      }
    })
        .catch(err => {
      descargandoMapa = false;
      indiceServidor++;
      document.getElementById('estado-mapa').innerText = "Error: " + (err.message || "Red");
      setTimeout(() => cargarCallesReales(mLat, mLng), 4000);
    });

}


function alRecibirGPS(p) {
  const primeraVez = (mLat === 43.3048 && mLng === -8.5082);
  mLat = p.coords.latitude;
  mLng = p.coords.longitude;
  const prec = Math.round(p.coords.accuracy);
  if (!mapaRealCargado) {
    document.getElementById('estado-mapa').innerText = `GPS OK (±${prec}m)`;
    cargarCallesReales(mLat, mLng);
  }
  if (primeraVez) {
    evaluarBlancos();
    dibujarRadar();
  }
}

function iniciarSensores() {
  const v = document.getElementById('video');
  if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
    navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false })
      .then(s => { v.srcObject = s; }).catch(() => {});
  }
  if ("geolocation" in navigator) {
    document.getElementById('estado-mapa').innerText = "Buscando GPS...";
    // 1. Lectura rápida por red/antenas para ubicarte al instante
    navigator.geolocation.getCurrentPosition(alRecibirGPS, () => {}, {
      enableHighAccuracy: false, timeout: 6000, maximumAge: 30000
    });
    // 2. Seguimiento continuo de alta precisión para caminar
    navigator.geolocation.watchPosition(alRecibirGPS, (err) => {
      document.getElementById('estado-mapa').innerText = "GPS Error: " + err.message;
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
    if (d > 180) d -= 360;
    if (d < -180) d += 360;
    rumboAct = (rumboAct + d * 0.35 + 360) % 360;
    document.getElementById('t-rumbo').innerText = "Rumbo: " + Math.round(rumboAct) + "°";
    evaluarBlancos();
    dibujarRadar();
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
        document.getElementById('t-hp').innerText = "TÚ: " + miHP + " HP";
        document.getElementById('btn-revivir').style.display = miHP <= 0 ? 'block' : 'none';
      } else {
        fetch(`${DB_URL}/salas/${sala}/${miId}.json`, { method: 'PATCH', body: JSON.stringify({ hp: 100 }) });
      }
      rivales = {};
      const ah = Date.now();
      for (let id in data) {
        if (id !== miId && data[id] && (ah - data[id].ts < 15000)) {
          rivales[id] = data[id];
        }
      }
      document.getElementById('t-rivales').innerText = "Rivales: " + Object.keys(rivales).length;
      evaluarBlancos();
      dibujarRadar();
    }).catch(() => {});
  }, 1000);
}

function calcDistAng(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLng = (lng2 - lng1) * Math.PI / 180;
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
    r.dist = res.dist;
    r.ang = res.ang;
    txt = r.nombre + ": " + res.dist + "m (" + Math.round(res.ang) + "°) [" + (r.hp ?? 100) + " HP]";
    let diff = Math.abs(rumboAct - res.ang);
    if (diff > 180) diff = 360 - diff;
    if (diff <= 18 && res.dist <= 120) {
      blancoActual = Object.assign({ id: id }, r);
    }
  }
  document.getElementById('info').innerText = miHP <= 0 ? "¡HAS SIDO ELIMINADO!" : txt;
  const mir = document.getElementById('mirilla');
  const al = document.getElementById('alerta');
  if (blancoActual && miHP > 0) {
    mir.classList.add('on');
    al.innerText = "¡" + blancoActual.nombre.toUpperCase() + " EN MIRA!";
    al.style.display = 'block';
  } else {
    mir.classList.remove('on');
    al.style.display = 'none';
  }
}

function disparar() {
  if (miHP <= 0) return;
  const v = document.getElementById('visor');
  v.style.boxShadow = "inset 0 0 40px rgba(255,255,255,.6)";
  try { if (navigator.vibrate) navigator.vibrate(60); } catch (e) {}
  setTimeout(() => { v.style.boxShadow = "none"; }, 100);
  if (blancoActual) {
    const nv = Math.max(0, (blancoActual.hp ?? 100) - 25);
    fetch(`${DB_URL}/salas/${sala}/${blancoActual.id}.json`, {
      method: 'PATCH',
      body: JSON.stringify({ hp: nv })
    });
  }
}

function revivir() {
  miHP = 100;
  fetch(`${DB_URL}/salas/${sala}/${miId}.json`, { method: 'PATCH', body: JSON.stringify({ hp: 100 }) });
  document.getElementById('btn-revivir').style.display = 'none';
}

const canvas = document.getElementById('radar');
const ctx = canvas.getContext('2d');
function ajustarCanvas() {
  const z = document.getElementById('zona-inferior');
  const s = Math.min(z.clientWidth, z.clientHeight) - 12;
  canvas.width = s;
  canvas.height = s;
  dibujarRadar();
}
window.addEventListener('resize', ajustarCanvas);

function dibujarRadar() {
  const w = canvas.width, h = canvas.height, cx = w / 2, cy = h / 2, r = w / 2 - 6;
  ctx.clearRect(0, 0, w, h);
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.clip();
  ctx.translate(cx, cy);
  ctx.rotate(-rumboAct * Math.PI / 180);
  const esc = r / 90, mLatM = 111320, mLngM = 111320 * Math.cos(mLat * Math.PI / 180);
  for (let c of calles) {
    ctx.strokeStyle = c.tipo === 'avenida' ? '#64748b' : '#334155';
    ctx.lineWidth = c.tipo === 'avenida' ? 8 : 5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (let i = 0; i < c.geometry.length; i++) {
      const pt = c.geometry[i];
      const px = (pt.lon - mLng) * mLngM * esc;
      const py = -(pt.lat - mLat) * mLatM * esc;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.stroke();
  }
  ctx.restore();
  ctx.strokeStyle = 'rgba(56,189,248,0.45)';
  ctx.lineWidth = 1.5;
  for (let i = 1; i <= 3; i++) {
    ctx.beginPath();
    ctx.arc(cx, cy, (r / 3) * i, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.fillStyle = 'rgba(56,189,248,0.22)';
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.arc(cx, cy, r, -Math.PI / 2 - 0.3, -Math.PI / 2 + 0.3);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#38bdf8';
  ctx.beginPath();
  ctx.arc(cx, cy, 6, 0, Math.PI * 2);
  ctx.fill();

  for (let id in rivales) {
    const rv = rivales[id];
    if ((rv.hp ?? 100) <= 0) continue;
    const res = calcDistAng(mLat, mLng, rv.lat, rv.lng);
    const angRel = (res.ang - rumboAct - 90) * Math.PI / 180;
    const dEsc = Math.min(r - 12, (res.dist / 90) * r);
    const ex = cx + Math.cos(angRel) * dEsc;
    const ey = cy + Math.sin(angRel) * dEsc;
    ctx.fillStyle = '#ef4444';
    ctx.beginPath();
    ctx.arc(ex, ey, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 10px sans-serif';
    ctx.fillText(rv.nombre, ex + 9, ey + 3);
  }
}
const pad = document.createElement('div');
pad.style.cssText = 'position:absolute;bottom:10px;left:10px;display:grid;grid-template-columns:repeat(3,32px);gap:4px;z-index:25';
[['',''],['▲','N'],['',''],['◀','O'],['▼','S'],['▶','E']].forEach(b => {
  const el = document.createElement('button');
  el.innerText = b[0];
  el.style.cssText = b[0] ? 'height:32px;background:#0f172a;border:1px solid #38bdf8;color:#38bdf8;border-radius:6px' : 'visibility:hidden';
  if (b[0]) el.onclick = () => {
    if (b[1] === 'N') mLat += 0.00005;
    if (b[1] === 'S') mLat -= 0.00005;
    if (b[1] === 'E') mLng += 0.00005;
    if (b[1] === 'O') mLng -= 0.00005;
    evaluarBlancos();
    dibujarRadar();
  };
  pad.appendChild(el);
});
document.getElementById('zona-inferior').appendChild(pad);
const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
function crearRuido(duracion) {
  const bufferSize = audioCtx.sampleRate * duracion;
  const buffer = audioCtx.createBuffer(1, bufferSize, audioCtx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < bufferSize; i++) data[i] = Math.random() * 2 - 1;
  const ruido = audioCtx.createBufferSource();
  ruido.buffer = buffer;
  return ruido;
}

function sonar(tipo) {
  try {
    if (audioCtx.state === 'suspended') audioCtx.resume();
    const t = audioCtx.currentTime;

    if (tipo === 'tiro') {
      // 1. Explosión de pólvora (ruido filtrado)
      const ruido = crearRuido(0.28);
      const filtro = audioCtx.createBiquadFilter();
      filtro.type = 'lowpass';
      filtro.frequency.setValueAtTime(1400, t);
      filtro.frequency.exponentialRampToValueAtTime(120, t + 0.25);
      const gainR = audioCtx.createGain();
      gainR.gain.setValueAtTime(0.9, t);
      gainR.gain.exponentialRampToValueAtTime(0.01, t + 0.28);
      ruido.connect(filtro); filtro.connect(gainR); gainR.connect(audioCtx.destination);
      ruido.start(t);

      // 2. Golpe grave de impacto del arma
      const osc = audioCtx.createOscillator();
      const gainO = audioCtx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(160, t);
      osc.frequency.exponentialRampToValueAtTime(32, t + 0.14);
      gainO.gain.setValueAtTime(0.8, t);
      gainO.gain.exponentialRampToValueAtTime(0.01, t + 0.14);
      osc.connect(gainO); gainO.connect(audioCtx.destination);
      osc.start(t); osc.stop(t + 0.14);

    } else if (tipo === 'vacio') {
      // Clic seco de gatillo sin bala
      const ruido = crearRuido(0.03);
      const filtro = audioCtx.createBiquadFilter();
      filtro.type = 'highpass'; filtro.frequency.value = 2200;
      const gain = audioCtx.createGain();
      gain.gain.setValueAtTime(0.4, t);
      ruido.connect(filtro); filtro.connect(gain); gain.connect(audioCtx.destination);
      ruido.start(t);

    } else if (tipo === 'recarga') {
      // Doble chasquido metálico (sacar y meter cargador)
      [0, 0.35].forEach((retraso, idx) => {
        const ruido = crearRuido(0.06);
        const filtro = audioCtx.createBiquadFilter();
        filtro.type = 'bandpass';
        filtro.frequency.value = idx === 0 ? 1800 : 2600;
        const gain = audioCtx.createGain();
        gain.gain.setValueAtTime(0.5, t + retraso);
        gain.gain.exponentialRampToValueAtTime(0.01, t + retraso + 0.06);
        ruido.connect(filtro); filtro.connect(gain); gain.connect(audioCtx.destination);
        ruido.start(t + retraso);
      });

    } else if (tipo === 'hit') {
      // Confirmación nítida de impacto tipo Call of Duty
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(1400, t);
      osc.frequency.exponentialRampToValueAtTime(900, t + 0.06);
      gain.gain.setValueAtTime(0.45, t);
      gain.gain.exponentialRampToValueAtTime(0.01, t + 0.06);
      osc.connect(gain); gain.connect(audioCtx.destination);
      osc.start(t); osc.stop(t + 0.06);
    }
  } catch (e) {}
}


document.getElementById('btn-recarga').onclick = function() {
  if (recargando || balas === maxBalas) return;
  recargando = true;
  document.getElementById('t-ammo').innerText = "Recargando...";
  sonar('recarga');
  setTimeout(() => {
    balas = maxBalas;
    recargando = false;
    document.getElementById('t-ammo').innerText = `Balas: ${balas}/${maxBalas}`;
  }, 1200);
};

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
    const vidaAntes = blancoActual.hp ?? 100;
    const nv = Math.max(0, vidaAntes - 25);
    if (vidaAntes > 0 && nv === 0) {
      misKills++;
      document.getElementById('t-kills').innerText = `Kills: ${misKills}`;
    }
    fetch(`${DB_URL}/salas/${sala}/${blancoActual.id}.json`, {
      method: 'PATCH', body: JSON.stringify({ hp: nv })
    });
  }
};
