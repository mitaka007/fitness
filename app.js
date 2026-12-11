'use strict';
/* ELDOMTECS Salud y Forma Física — PWA local-first
   Creado por ELDOMTECS INNOVACIONES Y MUSE. Versión 4.
   Los datos se guardan solo en este dispositivo (localStorage). */
const LS_KEY = 'eldomtecs_salud_v1';
const APP_VERSION = 'Versión 4';
const $ = (s, r) => (r || document).querySelector(s);
const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const todayISO = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0'); };
const addDays = (iso, n) => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0'); };
const diffDays = (a, b) => Math.round((new Date(b + 'T12:00:00') - new Date(a + 'T12:00:00')) / 86400000);
const fmtDate = (iso) => { if (!iso) return '—'; const d = new Date(iso + 'T12:00:00'); return d.toLocaleDateString('es-ES', {day:'numeric', month:'short', year:'numeric'}); };
const num = (v) => { const n = parseFloat(String(v).replace(',', '.')); return isNaN(n) ? null : n; };
const round1 = (n) => Math.round(n * 10) / 10;
const roundPlate = (n) => Math.max(1, Math.round(n / 0.5) * 0.5);

function defaultState() {
  return {
    profile: null,               // {name, sex, age, heightCm, weightKg, waistCm, activity, experience, days, equipment, goal, bigText}
    weights: [],                 // {date, kg, fatPct, muscleKg, waterPct}
    activity: {},                // fecha -> {steps, km}
    bp: [],                      // {date, time, sys, dia, pulse}
    meds: [],                    // {id, name, dose, times:[], withFood, stock, start, end, notes}
    medLogs: {},                 // 'medId|fecha|hora' -> true
    cycle: { enabled: false, periods: [], cycleLen: 28, periodLen: 5 },
    diet: { likes: '', allergies: '', swaps: {} },
    nutrition: {},               // fecha -> {protein, water}
    shopping: {},                // item -> true
    sessions: [],                // {date, title, sets:[{ex, kg, reps}]}
    lastWeights: {},             // ejercicio -> {kg, reps, sets}
    reminders: { workout: true, weigh: true, bp: true, meds: true, cycle: true },
    goals: []
  };
}
let S = load();
function load() {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (!raw) return defaultState();
    const parsed = JSON.parse(raw);
    return Object.assign(defaultState(), parsed);
  } catch (e) { return defaultState(); }
}
function save() { try { localStorage.setItem(LS_KEY, JSON.stringify(S)); } catch (e) { toast('No se pudo guardar en este dispositivo'); } }

let view = 'hoy';
let planTab = 'entreno';
let session = null;      // sesión guiada en curso
let restTimer = null;    // {end, interval, paused, remaining}
let bpPhotoURL = null;   // solo en memoria, no se guarda la foto

function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('show'), 2600);
}

/* ---------------- Ejercicios y pesos ----------------
   factor = fracción del peso de referencia (IMC 22 según altura).
   Pesos conservadores para empezar, nunca el máximo. */
const EXERCISES = {
  gimnasio: [
    {id:'press-banca', name:'Press de banca con barra', muscle:'Pecho, hombros y tríceps', type:'push', sets:3, reps:'8-12', rest:90, factor:0.45, unit:'total', how:'Túmbate en el banco, baja la barra al pecho con control y empuja hacia arriba sin rebotar.'},
    {id:'jalon', name:'Jalón al pecho en polea', muscle:'Espalda y bíceps', type:'pull', sets:3, reps:'10-12', rest:75, factor:0.40, unit:'total', how:'Siéntate, agarra la barra ancha y tira hacia la parte alta del pecho juntando los omóplatos.'},
    {id:'sentadilla', name:'Sentadilla con barra o en multipower', muscle:'Piernas y glúteos', type:'squat', sets:3, reps:'8-10', rest:120, factor:0.55, unit:'total', how:'Pies a la anchura de los hombros, baja como si te sentaras y sube empujando con todo el pie.'},
    {id:'peso-muerto-rumano', name:'Peso muerto rumano con barra', muscle:'Femoral, glúteos y espalda baja', type:'hinge', sets:3, reps:'8-10', rest:120, factor:0.55, unit:'total', how:'Cadera hacia atrás con la espalda recta y la barra pegada a las piernas; nota el estiramiento trasero.'},
    {id:'press-hombro', name:'Press de hombros con mancuernas', muscle:'Hombros', type:'push', sets:3, reps:'8-12', rest:75, factor:0.14, unit:'mancuerna', how:'Sentado o de pie, empuja las mancuernas hacia arriba sin arquear la espalda.'},
    {id:'remo-maquina', name:'Remo en máquina o polea baja', muscle:'Espalda', type:'pull', sets:3, reps:'10-12', rest:75, factor:0.40, unit:'total', how:'Tira del agarre hacia el abdomen con el pecho abierto y sin balancearte.'},
    {id:'prensa', name:'Prensa de piernas', muscle:'Piernas', type:'leg', sets:3, reps:'10-12', rest:90, factor:0.90, unit:'total', how:'Empuja la plataforma sin bloquear las rodillas al final y baja con control.'},
    {id:'curl-biceps', name:'Curl de bíceps con mancuernas', muscle:'Bíceps', type:'pull', sets:2, reps:'10-15', rest:60, factor:0.09, unit:'mancuerna', how:'Codos pegados al cuerpo, sube y baja despacio sin balancear el tronco.'},
    {id:'plancha', name:'Plancha abdominal', muscle:'Abdomen y zona media', type:'core', sets:3, reps:'20-40 seg', rest:60, factor:0, unit:'corporal', how:'Antebrazos en el suelo, cuerpo en línea recta y abdomen apretado, respirando.'}
  ],
  casa: [
    {id:'press-suelo', name:'Press con mancuernas en el suelo', muscle:'Pecho, hombros y tríceps', type:'push', sets:3, reps:'8-12', rest:90, factor:0.15, unit:'mancuerna', how:'Túmbate en el suelo con las rodillas flexionadas, baja hasta tocar con los codos y empuja.'},
    {id:'remo-mancuerna', name:'Remo con mancuerna a una mano', muscle:'Espalda y bíceps', type:'pull', sets:3, reps:'10-12 por lado', rest:75, factor:0.18, unit:'mancuerna', how:'Apoya una rodilla y una mano en una silla; tira de la mancuerna hacia la cadera.'},
    {id:'sentadilla-goblet', name:'Sentadilla goblet con mancuerna', muscle:'Piernas y glúteos', type:'squat', sets:3, reps:'8-12', rest:90, factor:0.22, unit:'total', how:'Sujeta una mancuerna junto al pecho, baja como si te sentaras y sube empujando con los pies.'},
    {id:'peso-muerto-manc', name:'Peso muerto rumano con mancuernas', muscle:'Femoral y glúteos', type:'hinge', sets:3, reps:'8-12', rest:90, factor:0.18, unit:'mancuerna', how:'Cadera hacia atrás, espalda recta y mancuernas pegadas a las piernas.'},
    {id:'press-hombro-casa', name:'Press de hombros con mancuernas', muscle:'Hombros', type:'push', sets:3, reps:'8-12', rest:75, factor:0.11, unit:'mancuerna', how:'De pie o sentado, empuja hacia arriba sin arquear la espalda.'},
    {id:'zancadas', name:'Zancadas con mancuernas', muscle:'Piernas y glúteos', type:'leg', sets:3, reps:'8-10 por pierna', rest:90, factor:0.11, unit:'mancuerna', how:'Da un paso largo, baja recto y vuelve empujando con la pierna delantera.'},
    {id:'curl-casa', name:'Curl de bíceps con mancuernas', muscle:'Bíceps', type:'pull', sets:2, reps:'10-15', rest:60, factor:0.08, unit:'mancuerna', how:'Codos pegados al cuerpo, movimiento lento y controlado.'},
    {id:'plancha-casa', name:'Plancha abdominal', muscle:'Abdomen y zona media', type:'core', sets:3, reps:'20-40 seg', rest:60, factor:0, unit:'corporal', how:'Cuerpo en línea recta, abdomen apretado y respiración tranquila.'}
  ],
  sin: [
    {id:'flexiones', name:'Flexiones (pared, mesa o suelo)', muscle:'Pecho, hombros y tríceps', type:'push', sets:3, reps:'6-15', rest:75, factor:0, unit:'corporal', how:'Elige la altura que te permita bajar con control manteniendo el cuerpo recto.'},
    {id:'sentadilla-silla', name:'Sentadilla a una silla', muscle:'Piernas y glúteos', type:'squat', sets:3, reps:'10-15', rest:75, factor:0, unit:'corporal', how:'Toca la silla con los glúteos sin sentarte del todo y vuelve a subir.'},
    {id:'puente', name:'Puente de glúteos', muscle:'Glúteos y femoral', type:'hinge', sets:3, reps:'12-15', rest:60, factor:0, unit:'corporal', how:'Túmbate boca arriba, empuja con los talones y aprieta los glúteos arriba 1 segundo.'},
    {id:'remo-mesa', name:'Remo bajo una mesa firme', muscle:'Espalda y bíceps', type:'pull', sets:3, reps:'8-12', rest:75, factor:0, unit:'corporal', how:'Bajo una mesa sólida, tira del pecho hacia el borde con el cuerpo recto. Si no es segura, sáltalo.'},
    {id:'zancada-sin', name:'Zancadas sin peso', muscle:'Piernas y glúteos', type:'leg', sets:3, reps:'8-10 por pierna', rest:75, factor:0, unit:'corporal', how:'Paso largo, baja recto y vuelve. Agárrate a una pared si pierdes el equilibrio.'},
    {id:'plancha-sin', name:'Plancha abdominal', muscle:'Abdomen y zona media', type:'core', sets:3, reps:'20-40 seg', rest:60, factor:0, unit:'corporal', how:'Antebrazos en el suelo y cuerpo en línea recta, sin hundir la cadera.'}
  ]
};
const SPLITS = {
  2: [['Día A — Cuerpo completo', [0,1,2,7]], ['Día B — Cuerpo completo', [3,4,5,8]]],
  3: [['Día A — Empuje y pierna', [0,2,4,8]], ['Día B — Tirón y glúteo', [1,3,5,7]], ['Día C — Cuerpo completo', [0,1,2,3]]],
  4: [['Día A — Torso', [0,1,4,5]], ['Día B — Pierna', [2,3,6,8]], ['Día C — Torso', [0,1,4,7]], ['Día D — Pierna y glúteo', [2,3,6,8]]],
  5: [['Día A — Empuje', [0,4,7]], ['Día B — Tirón', [1,5,7]], ['Día C — Pierna', [2,3,6]], ['Día D — Torso', [0,1,4]], ['Día E — Pierna y abdomen', [2,3,8]]]
};
function planDays() {
  const p = S.profile; if (!p) return [];
  const list = EXERCISES[p.equipment] || EXERCISES.casa;
  const split = SPLITS[Math.min(5, Math.max(2, p.days || 3))] || SPLITS[3];
  return split.map(([title, idx]) => ({
    title,
    exercises: idx.map((i) => list[Math.min(i, list.length - 1)]).filter(Boolean)
      .filter((e, i, a) => a.indexOf(e) === i)
  }));
}
function startWeight(ex) {
  const p = S.profile; if (!p || !ex.factor) return null;
  const refKg = 22 * Math.pow((p.heightCm || 170) / 100, 2); // peso de referencia, no el peso total
  let f = ex.factor;
  if (p.sex === 'mujer') f *= (ex.type === 'leg' || ex.type === 'squat' || ex.type === 'hinge') ? 0.75 : 0.55;
  const expF = { principiante: 0.7, intermedio: 0.9, avanzado: 1.05 }[p.experience] || 0.7;
  let ageF = 1; if (p.age >= 60) ageF = 0.75; else if (p.age >= 50) ageF = 0.85; else if (p.age >= 40) ageF = 0.92;
  const mid = refKg * f * expF * ageF;
  const lo = roundPlate(mid * 0.8), hi = Math.max(lo + 0.5, roundPlate(mid * 1.15));
  return { lo, hi, unit: ex.unit === 'mancuerna' ? 'por mancuerna' : 'en total' };
}
function progressionAdvice(ex) {
  const last = S.lastWeights[ex.id]; if (!last) return '';
  const maxReps = parseInt(String(ex.reps).split('-')[1], 10);
  if (isNaN(maxReps)) return '';
  if (last.reps >= maxReps) return 'La última vez llegaste al tope de repeticiones: prueba a subir un poco el peso (0,5–2,5 kg) si la técnica fue buena.';
  if (last.reps < parseInt(ex.reps, 10)) return 'La última vez costó llegar al mínimo: mantén o baja un poco el peso hasta dominarlo.';
  return 'Mantén este peso hasta llegar al tope de repeticiones en todas las series.';
}

/* ---------------- Maniquí animado (SVG + CSS) ----------------
   Cuerpo completo con ropa, articulaciones y equipamiento. Cuatro ángulos:
   «lado» (pose de perfil por ejercicio), «diagonal» (perfil con
   perspectiva), «frente» (vista frontal simétrica por patrón de
   movimiento) y «arriba» (vista cenital, en planta). En naranja se resaltan los músculos principales.
   La clase mq-paused detiene todas las animaciones. */
function mannequin(ex, big, angle) {
  const female = S.profile && S.profile.sex === 'mujer';
  angle = angle || 'lado';
  const joints = (pts, cls) => (cls && cls.indexOf('mq-line') === -1 && cls) ? ''
    : pts.map((p) => '<circle class="mq-joint" cx="' + p[0] + '" cy="' + p[1] + '" r="2.4"/>').join('');
  const L = (x1, y1, x2, y2, cls) => '<line class="' + (cls || 'mq-line') + '" x1="' + x1 + '" y1="' + y1 + '" x2="' + x2 + '" y2="' + y2 + '"/>'
    + joints([[x1, y1], [x2, y2]], cls);
  const P = (d, cls) => {
    const pts = [];
    const re = /[ML]\s*(-?[\d.]+)[ ,]+(-?[\d.]+)/g; let m;
    while ((m = re.exec(d))) pts.push([m[1], m[2]]);
    return '<path class="' + (cls || 'mq-line') + '" d="' + d + '"/>' + joints(pts, cls);
  };
  const hand = (cx, cy) => '<circle class="mq-hand" cx="' + cx + '" cy="' + cy + '" r="3.2"/>';
  const shoe = (cx, cy, dir) => '<ellipse class="mq-shoe" cx="' + cx + '" cy="' + cy + '" rx="5.5" ry="2.6"'
    + (dir ? ' transform="rotate(' + dir + ' ' + cx + ' ' + cy + ')"' : '') + '/>';
  const head = (cx, cy, dir) => {
    const d = dir || 1;
    const hair = female
      ? '<circle class="mq-hair" cx="' + (cx - 8 * d) + '" cy="' + (cy - 5) + '" r="4.5"/>'
        + '<path class="mq-hair" d="M' + (cx - 8 * d) + ' ' + (cy - 4) + ' q' + (-7 * d) + ' 8 ' + (-4 * d) + ' 18 l' + (5 * d) + ' 0 q' + (-1 * d) + ' -11 ' + (3 * d) + ' -16 z"/>'
      : '';
    return hair
      + '<circle class="mq-head" cx="' + cx + '" cy="' + cy + '" r="8.5"/>'
      + '<path class="mq-haircap" d="M' + (cx - 8.5) + ' ' + (cy - 1) + ' a8.5 8.5 0 0 1 17 0 l0 -2.5 a8.5 6.5 0 0 0 -17 0 z"/>'
      + '<circle class="mq-eye" cx="' + (cx + 3.5 * d) + '" cy="' + (cy + 1) + '" r="1.3"/>';
  };
  const top = (x1, y1, x2, y2) => L(x1, y1, x2, y2, female ? 'mq-top' : 'mq-shirt');
  const db = (cx, cy) => '<g class="mq-db">' + L(cx - 7, cy, cx + 7, cy, 'mq-dbbar')
    + '<rect class="mq-weight" x="' + (cx - 11) + '" y="' + (cy - 6) + '" width="5" height="12" rx="2"/>'
    + '<rect class="mq-weight" x="' + (cx + 6) + '" y="' + (cy - 6) + '" width="5" height="12" rx="2"/></g>';
  const barbell = (cx, cy, half) => '<g class="mq-db">' + L(cx - half, cy, cx + half, cy, 'mq-dbbar')
    + '<rect class="mq-weight" x="' + (cx - half - 3) + '" y="' + (cy - 8) + '" width="6" height="16" rx="2"/>'
    + '<rect class="mq-weight" x="' + (cx + half - 3) + '" y="' + (cy - 8) + '" width="6" height="16" rx="2"/></g>';
  const ground = '<rect class="mq-floor" x="0" y="90" width="100" height="10"/>'
    + L(4, 90, 96, 90, 'mq-ground')
    + '<ellipse class="mq-shadow" cx="50" cy="92" rx="34" ry="3"/>';
  const scene = '<rect class="mq-scene" x="0" y="0" width="100" height="100"/>'
    + '<circle class="mq-decor" cx="86" cy="14" r="10"/><circle class="mq-decor" cx="12" cy="22" r="6"/>';
  const anim = (cls, inner, origin) => '<g class="mq-move ' + cls + '"'
    + (origin ? ' style="transform-origin:' + origin + '"' : '') + '>' + inner + '</g>';
  const muscle = (d) => '<path class="mq-muscle" d="' + d + '"/>';
  const hasDb = ex.unit === 'mancuerna';
  let body = '';


  /* ---------- Vista de arriba (cenital, en planta) ----------
     El cuerpo se dibuja visto desde el techo: cabeza, hombros y
     espalda en planta, brazos/mancuernas a los lados y piernas/pies
     según el patrón. En ejercicios tumbados o en plancha el eje del
     cuerpo va de arriba (cabeza) a abajo (pies); de pie, la cabeza
     queda en el centro y los pies asoman bajo los hombros. */
  function topBody() {
    const id = ex.id;
    // Cabeza desde arriba: pelo, y coleta a un lado si es mujer
    const tHead = (cx, cy) => (female
        ? '<path class="mq-hair" d="M' + (cx + 6) + ' ' + (cy - 4) + ' q10 2 11 14 l-5 1 q-2 -10 -8 -12 z"/>'
          + '<circle class="mq-hair" cx="' + (cx + 7) + '" cy="' + (cy - 5) + '" r="3.6"/>'
        : '')
      + '<circle class="mq-head" cx="' + cx + '" cy="' + cy + '" r="8"/>'
      + '<path class="mq-haircap" d="M' + (cx - 8) + ' ' + cy + ' a8 8 0 0 1 16 0 l0 -2 a8 6 0 0 0 -16 0 z"/>';
    // Espalda/torso en planta: forma ancha en hombros, estrecha en cintura
    const tTorso = (cx, sy, hy, w, hi) => '<path class="' + (female ? 'mq-top-fill' : 'mq-shirt-fill')
      + '" d="M' + (cx - w) + ' ' + (sy + 4) + ' q0 -5 6 -5 L' + (cx + w - 6) + ' ' + (sy - 1)
      + ' q6 0 6 5 L' + (cx + w - 5) + ' ' + hy + ' L' + (cx - w + 5) + ' ' + hy + ' z"/>'
      + (hi || '');
    const tHips = (cx, hy, w) => '<path class="mq-shorts" d="M' + (cx - w + 4) + ' ' + hy
      + ' L' + (cx + w - 4) + ' ' + hy + ' L' + (cx + w - 6) + ' ' + (hy + 8)
      + ' L' + (cx - w + 6) + ' ' + (hy + 8) + ' z"/>';
    const foot = (cx, cy) => '<ellipse class="mq-shoe" cx="' + cx + '" cy="' + cy + '" rx="3.4" ry="5.5"/>';

    if (id === 'press-banca' || id === 'press-suelo') {
      const bench = id === 'press-banca';
      return (bench ? '<rect class="mq-prop-fill" x="37" y="6" width="26" height="66" rx="5"/>' : '')
        + tHead(50, 15)
        + tTorso(50, 24, 50, 16, '<ellipse class="mq-muscle-fill" cx="50" cy="36" rx="11" ry="7"/>')
        + tHips(50, 50, 15)
        + P('M42 57 L34 72 L33 86') + P('M58 57 L66 72 L67 86', 'mq-line mq-far')
        + foot(33, 89) + foot(67, 89)
        + anim('mq-a-topopen',
            P('M35 30 L19 40 L21 25') + P('M65 30 L81 40 L79 25', 'mq-line mq-far')
            + hand(21, 23) + hand(79, 23)
            + (bench ? barbell(50, 21, 31) : db(21, 18) + db(79, 18)), '50px 32px');
    }
    if (id.indexOf('press-hombro') === 0) {
      return foot(41, 66) + foot(59, 66)
        + P('M44 52 L41 62') + P('M56 52 L59 62', 'mq-line mq-far')
        + tTorso(50, 34, 54, 17, muscle('M36 38 L64 38'))
        + tHead(50, 40)
        + anim('mq-a-topopen',
            P('M34 38 L20 34 L23 20') + P('M66 38 L80 34 L77 20', 'mq-line mq-far')
            + hand(23, 18) + hand(77, 18) + db(23, 13) + db(77, 13), '50px 38px');
    }
    if (id === 'flexiones' || id.indexOf('plancha') === 0 || id === 'remo-mesa') {
      const table = id === 'remo-mesa'
        ? '<rect class="mq-prop-fill" x="8" y="16" width="84" height="7" rx="3" opacity=".65"/>' : '';
      const arms = id === 'remo-mesa'
        ? P('M35 30 L28 20') + P('M65 30 L72 20', 'mq-line mq-far') + hand(28, 19) + hand(72, 19)
        : id === 'flexiones'
          ? P('M35 30 L20 38 L20 50') + P('M65 30 L80 38 L80 50', 'mq-line mq-far') + hand(20, 52) + hand(80, 52)
          : P('M35 30 L24 42 L24 54 L36 54') + P('M65 30 L76 42 L76 54 L64 54', 'mq-line mq-far');
      return table + anim(id === 'flexiones' ? 'mq-a-toppush' : 'mq-a-topbob',
          tHead(50, 15)
          + tTorso(50, 24, 52, 16, '<ellipse class="mq-muscle-fill" cx="50" cy="44" rx="9" ry="7"/>')
          + tHips(50, 52, 15)
          + P('M43 59 L41 76 L41 88') + P('M57 59 L59 76 L59 88', 'mq-line mq-far')
          + foot(41, 90) + foot(59, 90) + arms, '50px 50px');
    }
    if (id === 'jalon') {
      return '<rect class="mq-prop-fill" x="34" y="56" width="32" height="12" rx="4"/>'
        + P('M42 62 L34 76 L33 88') + P('M58 62 L66 76 L67 88', 'mq-line mq-far')
        + foot(33, 90) + foot(67, 90)
        + tTorso(50, 34, 58, 16, muscle('M37 42 L63 42'))
        + tHead(50, 40)
        + anim('mq-a-toppull',
            P('M35 38 L18 26 L14 14') + P('M65 38 L82 26 L86 14', 'mq-line mq-far')
            + hand(14, 12) + hand(86, 12) + barbell(50, 10, 38));
    }
    if (id === 'remo-maquina') {
      return '<rect class="mq-prop-fill" x="34" y="58" width="32" height="12" rx="4"/>'
        + P('M42 64 L35 78 L34 89') + P('M58 64 L65 78 L66 89', 'mq-line mq-far')
        + foot(34, 91) + foot(66, 91)
        + tTorso(50, 36, 60, 16, muscle('M37 44 L63 44'))
        + tHead(50, 42)
        + anim('mq-a-toppull',
            P('M35 40 L27 26 L38 16') + P('M65 40 L73 26 L62 16', 'mq-line mq-far')
            + hand(40, 15) + hand(60, 15) + L(38, 15, 62, 15, 'mq-dbbar')
            + L(50, 15, 50, 4, 'mq-prop'));
    }
    if (id === 'remo-mancuerna') {
      return '<rect class="mq-prop-fill" x="58" y="22" width="26" height="46" rx="5"/>'
        + P('M40 58 L33 74 L32 88') + P('M52 58 L64 68 L66 84', 'mq-line mq-far')
        + foot(32, 90) + foot(67, 87)
        + tTorso(45, 26, 52, 15, muscle('M33 36 L57 36'))
        + tHead(45, 20)
        + P('M59 32 L74 40') + hand(75, 41)
        + anim('mq-a-toprow', P('M31 32 L20 46 L22 62') + hand(22, 64) + db(22, 69));
    }
    if (id.indexOf('curl') === 0) {
      return foot(41, 68) + foot(59, 68)
        + P('M44 54 L41 64') + P('M56 54 L59 64', 'mq-line mq-far')
        + tTorso(50, 34, 56, 17)
        + tHead(50, 40)
        + L(34, 40, 26, 52) + L(66, 40, 74, 52, 'mq-line mq-far')
        + muscle('M30 43 L27 50') + muscle('M70 43 L73 50')
        + anim('mq-a-curl', P('M26 52 L24 68') + hand(24, 70) + db(24, 75), '26px 52px')
        + anim('mq-a-curl-r', P('M74 52 L76 68', 'mq-line mq-far') + hand(76, 70) + db(76, 75), '74px 52px');
    }
    if (id.indexOf('sentadilla') === 0) {
      const chair = id === 'sentadilla-silla'
        ? '<rect class="mq-prop-fill" x="30" y="76" width="40" height="12" rx="4"/>' : '';
      const load = id === 'sentadilla' ? barbell(50, 34, 36)
        : id === 'sentadilla-goblet' ? db(50, 30) : '';
      const arms = id === 'sentadilla' ? P('M34 40 L18 36') + P('M66 40 L82 36', 'mq-line mq-far') + hand(16, 35) + hand(84, 35)
        : id === 'sentadilla-goblet' ? P('M35 42 L44 34') + P('M65 42 L56 34', 'mq-line mq-far') + hand(46, 33) + hand(54, 33)
        : P('M34 42 L24 32') + P('M66 42 L76 32', 'mq-line mq-far') + hand(23, 30) + hand(77, 30);
      return chair
        + P('M42 58 L30 68 L29 82') + P('M58 58 L70 68 L71 82', 'mq-line mq-far')
        + foot(29, 86) + foot(71, 86)
        + muscle('M36 62 L30 72') + muscle('M64 62 L70 72')
        + anim('mq-a-topsquat',
            tTorso(50, 36, 58, 17) + tHead(50, 42) + arms + load);
    }
    if (id.indexOf('peso-muerto') === 0) {
      const load = id === 'peso-muerto-rumano' ? barbell(50, 22, 34) : db(24, 24) + db(76, 24);
      return foot(42, 74) + foot(58, 74)
        + P('M44 56 L42 70') + P('M56 56 L58 70', 'mq-line mq-far')
        + muscle('M43 60 L42 68') + muscle('M57 60 L58 68')
        + anim('mq-a-tophinge',
            tTorso(50, 32, 56, 17, muscle('M38 50 L62 50')) + tHead(50, 27)
            + P('M34 36 L25 28') + P('M66 36 L75 28', 'mq-line mq-far')
            + hand(24, 26) + hand(76, 26) + load);
    }
    if (id === 'puente') {
      return tHead(50, 13)
        + tTorso(50, 22, 46, 16, muscle('M39 42 L61 42'))
        + P('M36 30 L26 44 L26 56') + P('M64 30 L74 44 L74 56', 'mq-line mq-far')
        + hand(26, 58) + hand(74, 58)
        + anim('mq-a-topbob',
            tHips(50, 46, 15)
            + P('M42 53 L32 66 L34 82') + P('M58 53 L68 66 L66 82', 'mq-line mq-far')
            + foot(34, 86) + foot(66, 86), '50px 52px');
    }
    if (id === 'prensa') {
      return '<rect class="mq-prop-fill" x="20" y="6" width="60" height="10" rx="4"/>'
        + anim('mq-a-toplegpress',
            foot(36, 22) + foot(64, 22)
            + P('M36 26 L28 44 L42 58') + P('M64 26 L72 44 L58 58', 'mq-line mq-far')
            + muscle('M32 36 L40 52') + muscle('M68 36 L60 52'))
        + tTorso(50, 56, 76, 16) + tHead(50, 84);
    }
    if (id.indexOf('zancada') === 0) {
      return P('M44 54 L40 34 L39 20') + P('M56 54 L62 72 L64 86', 'mq-line mq-far')
        + foot(39, 16) + foot(65, 89)
        + muscle('M42 46 L40 32')
        + anim('mq-a-topbob',
            tTorso(50, 36, 58, 17) + tHead(50, 42)
            + P('M34 42 L25 56') + P('M66 42 L75 56', 'mq-line mq-far')
            + hand(25, 58) + hand(75, 58) + (hasDb ? db(25, 63) + db(75, 63) : ''), '50px 48px');
    }
    return foot(41, 68) + foot(59, 68)
      + tTorso(50, 34, 56, 17) + tHead(50, 40)
      + anim('mq-a-topbob',
          P('M34 40 L24 54') + P('M66 40 L76 54', 'mq-line mq-far')
          + hand(24, 56) + hand(76, 56) + (hasDb ? db(24, 61) + db(76, 61) : ''), '50px 46px');
  }

  /* ---------- Vista de frente (simétrica, por patrón) ---------- */
  function frontBody() {
    const fHead = (cx, cy) => (female
        ? '<path class="mq-hair" d="M' + (cx + 7) + ' ' + (cy - 6) + ' q9 4 7 20 l-5 0 q1 -12 -4 -16 z"/>'
          + '<circle class="mq-hair" cx="' + (cx + 7) + '" cy="' + (cy - 7) + '" r="4"/>'
        : '')
      + '<circle class="mq-head" cx="' + cx + '" cy="' + cy + '" r="9"/>'
      + '<path class="mq-haircap" d="M' + (cx - 9) + ' ' + (cy - 1) + ' a9 9 0 0 1 18 0 l0 -3 a9 7 0 0 0 -18 0 z"/>'
      + '<circle class="mq-eye" cx="' + (cx - 3.2) + '" cy="' + (cy + 1.5) + '" r="1.3"/>'
      + '<circle class="mq-eye" cx="' + (cx + 3.2) + '" cy="' + (cy + 1.5) + '" r="1.3"/>'
      + '<path class="mq-smile" d="M' + (cx - 3) + ' ' + (cy + 5) + ' q3 2.4 6 0"/>';
    // Torso con camiseta/top, pantalón corto y resaltado opcional
    const fTorso = (cx, sy, hy, w, hi) => '<path class="' + (female ? 'mq-top-fill' : 'mq-shirt-fill')
      + '" d="M' + (cx - w) + ' ' + sy + ' L' + (cx + w) + ' ' + sy + ' L' + (cx + w - 4) + ' ' + hy
      + ' L' + (cx - w + 4) + ' ' + hy + ' z"/>'
      + '<path class="mq-shorts" d="M' + (cx - w + 3) + ' ' + hy + ' L' + (cx + w - 3) + ' ' + hy
      + ' L' + (cx + w - 2) + ' ' + (hy + 8) + ' L' + (cx + 2) + ' ' + (hy + 8) + ' L' + cx + ' ' + (hy + 3)
      + ' L' + (cx - 2) + ' ' + (hy + 8) + ' L' + (cx - w + 2) + ' ' + (hy + 8) + ' z"/>'
      + (hi || '');
    const legsStraight = P('M43 60 L41 74 L40 88') + P('M57 60 L59 74 L60 88', 'mq-line mq-far')
      + shoe(40, 90) + shoe(60, 90);
    const id = ex.id;

    if (id === 'press-banca' || id === 'press-suelo') {
      const bench = id === 'press-banca';
      return (bench ? '<rect class="mq-prop-fill" x="38" y="30" width="24" height="58" rx="4"/>' : '')
        + fHead(50, 24)
        + fTorso(50, 34, 58, 15, '<ellipse class="mq-muscle-fill" cx="50" cy="44" rx="11" ry="6"/>')
        + P('M42 64 L30 74 L28 88') + P('M58 64 L70 74 L72 88', 'mq-line mq-far') + shoe(28, 90) + shoe(72, 90)
        + anim('mq-a-press',
            P('M36 38 L22 44 L22 28') + P('M64 38 L78 44 L78 28', 'mq-line mq-far')
            + hand(22, 26) + hand(78, 26)
            + (bench ? barbell(50, 24, 30) : db(22, 22) + db(78, 22)));
    }
    if (id.indexOf('press-hombro') === 0) {
      return fHead(50, 18) + fTorso(50, 28, 52, 15, muscle('M38 32 L62 32')) + legsStraight
        + anim('mq-a-up',
            P('M36 32 L24 38 L24 24') + P('M64 32 L76 38 L76 24', 'mq-line mq-far')
            + hand(24, 22) + hand(76, 22) + db(24, 18) + db(76, 18));
    }
    if (id === 'jalon') {
      return '<rect class="mq-prop-fill" x="34" y="70" width="32" height="6" rx="3"/>'
        + L(50, 76, 50, 90, 'mq-prop') + L(50, 4, 50, 14, 'mq-prop')
        + fHead(50, 34) + fTorso(50, 44, 66, 15, muscle('M39 50 L61 50'))
        + P('M43 72 L32 78 L32 88') + P('M57 72 L68 78 L68 88', 'mq-line mq-far') + shoe(32, 90) + shoe(68, 90)
        + anim('mq-a-pulldown',
            P('M36 48 L20 34 L16 18') + P('M64 48 L80 34 L84 18', 'mq-line mq-far')
            + hand(16, 16) + hand(84, 16) + barbell(50, 14, 36));
    }
    if (id === 'remo-maquina') {
      return '<rect class="mq-prop-fill" x="34" y="70" width="32" height="6" rx="3"/>' + L(50, 76, 50, 90, 'mq-prop')
        + fHead(50, 30) + fTorso(50, 40, 64, 15, muscle('M39 47 L61 47'))
        + P('M43 70 L32 78 L32 88') + P('M57 70 L68 78 L68 88', 'mq-line mq-far') + shoe(32, 90) + shoe(68, 90)
        + anim('mq-a-rowfront',
            P('M36 44 L24 56 L36 62') + P('M64 44 L76 56 L64 62', 'mq-line mq-far')
            + hand(38, 62) + hand(62, 62) + L(36, 62, 64, 62, 'mq-dbbar'));
    }
    if (id === 'remo-mancuerna') {
      return '<rect class="mq-prop-fill" x="62" y="56" width="26" height="6" rx="3"/>'
        + L(68, 62, 68, 90, 'mq-prop') + L(84, 62, 84, 90, 'mq-prop')
        + fHead(42, 26) + fTorso(44, 36, 58, 14, muscle('M34 43 L54 43'))
        + P('M38 64 L34 76 L33 88') + P('M52 64 L66 70 L66 88', 'mq-line mq-far') + shoe(33, 90) + shoe(66, 90)
        + P('M57 40 L72 54') + hand(73, 56)
        + anim('mq-a-rowup', P('M31 40 L24 58 L26 72') + hand(26, 74) + db(26, 78));
    }
    if (id.indexOf('curl') === 0) {
      return fHead(50, 16) + fTorso(50, 26, 50, 15) + legsStraight
        + L(36, 30, 28, 48) + L(64, 30, 72, 48, 'mq-line mq-far')
        + muscle('M33 36 L29 45') + muscle('M67 36 L71 45')
        + anim('mq-a-curl', P('M28 48 L26 66') + hand(26, 68) + db(26, 72), '28px 48px')
        + anim('mq-a-curl-r', P('M72 48 L74 66', 'mq-line mq-far') + hand(74, 68) + db(74, 72), '72px 48px');
    }
    if (id.indexOf('sentadilla') === 0) {
      const chair = id === 'sentadilla-silla' ? '<rect class="mq-prop-fill" x="30" y="64" width="40" height="6" rx="3"/>' : '';
      const load = id === 'sentadilla' ? barbell(50, 24, 34)
        : id === 'sentadilla-goblet' ? db(50, 44) : '';
      const arms = id === 'sentadilla' ? P('M36 34 L20 28') + P('M64 34 L80 28', 'mq-line mq-far') + hand(18, 27) + hand(82, 27)
        : id === 'sentadilla-goblet' ? P('M36 36 L44 48 L48 44') + P('M64 36 L56 48 L52 44', 'mq-line mq-far')
        : P('M36 36 L24 46') + P('M64 36 L76 46', 'mq-line mq-far') + hand(23, 48) + hand(77, 48);
      return chair
        + P('M42 62 L30 72 L32 88') + P('M58 62 L70 72 L68 88', 'mq-line mq-far') + shoe(32, 90) + shoe(68, 90)
        + muscle('M36 66 L31 76') + muscle('M64 66 L69 76')
        + anim('mq-a-squat', fHead(50, 16) + fTorso(50, 26, 52, 15) + arms + load);
    }
    if (id.indexOf('peso-muerto') === 0) {
      const load = id === 'peso-muerto-rumano' ? barbell(50, 74, 32) : db(28, 76) + db(72, 76);
      return legsStraight + muscle('M41 66 L40 80') + muscle('M59 66 L60 80')
        + anim('mq-a-hingefront',
            fHead(50, 20) + fTorso(50, 30, 52, 15)
            + P('M36 34 L28 54 L28 70') + P('M64 34 L72 54 L72 70', 'mq-line mq-far')
            + hand(28, 72) + hand(72, 72) + load);
    }
    if (id === 'puente') {
      return fHead(50, 82)
        + P('M38 84 L24 88') + P('M62 84 L76 88', 'mq-line mq-far') + hand(22, 88) + hand(78, 88)
        + anim('mq-a-bridge',
            fTorso(50, 58, 76, 14, muscle('M40 66 L60 66'))
            + P('M42 62 L34 46 L34 88') + P('M58 62 L66 46 L66 88', 'mq-line mq-far')
            + shoe(34, 90) + shoe(66, 90));
    }
    if (id === 'prensa') {
      return '<rect class="mq-prop-fill" x="18" y="10" width="64" height="12" rx="4"/>'
        + anim('mq-a-legpress',
            shoe(36, 26) + shoe(64, 26)
            + P('M36 28 L28 48 L42 62') + P('M64 28 L72 48 L58 62', 'mq-line mq-far')
            + muscle('M32 40 L40 56') + muscle('M68 40 L60 56'))
        + fTorso(50, 58, 76, 14) + fHead(50, 85);
    }
    if (id.indexOf('zancada') === 0) {
      return P('M46 60 L40 74 L40 88') + P('M56 60 L66 72 L76 86', 'mq-line mq-far')
        + shoe(40, 90) + shoe(78, 88) + muscle('M43 64 L41 76')
        + anim('mq-a-lunge', fHead(50, 14) + fTorso(50, 24, 50, 15)
            + P('M36 28 L28 48') + P('M64 28 L72 48', 'mq-line mq-far')
            + hand(28, 50) + hand(72, 50) + (hasDb ? db(28, 54) + db(72, 54) : ''));
    }
    if (id === 'flexiones' || id.indexOf('plancha') === 0 || id === 'remo-mesa') {
      const table = id === 'remo-mesa'
        ? '<rect class="mq-prop-fill" x="10" y="18" width="80" height="6" rx="3"/>'
          + L(16, 24, 16, 90, 'mq-prop') + L(84, 24, 84, 90, 'mq-prop') : '';
      const arms = id === 'remo-mesa'
        ? P('M34 42 L28 26') + P('M66 42 L72 26', 'mq-line mq-far') + hand(28, 24) + hand(72, 24)
        : id === 'flexiones'
          ? P('M34 42 L24 62 L24 86') + P('M66 42 L76 62 L76 86', 'mq-line mq-far') + hand(24, 88) + hand(76, 88)
          : P('M34 42 L28 66 L28 84 L40 84') + P('M66 42 L72 66 L72 84 L60 84', 'mq-line mq-far');
      return table + anim(id === 'flexiones' ? 'mq-a-pushupfront' : 'mq-a-plankfront',
          fHead(50, 28) + fTorso(50, 38, 62, 17, '<ellipse class="mq-muscle-fill" cx="50" cy="54" rx="9" ry="7"/>')
          + arms
          + P('M44 68 L38 88') + P('M56 68 L62 88', 'mq-line mq-far') + shoe(38, 90) + shoe(62, 90));
    }
    return fHead(50, 16) + fTorso(50, 26, 50, 15) + legsStraight
      + anim('mq-a-lunge', P('M36 30 L26 50') + P('M64 30 L74 50', 'mq-line mq-far')
        + hand(26, 52) + hand(74, 52) + (hasDb ? db(26, 56) + db(74, 56) : ''));
  }

  /* ---------- Vista de lado (poses por ejercicio) ---------- */
  function sideBody() {
    switch (ex.id) {
      case 'press-banca': case 'press-suelo': {
        const bench = ex.id === 'press-banca';
        const y = bench ? 64 : 78;
        return (bench ? '<rect class="mq-prop-fill" x="10" y="68" width="58" height="6" rx="3"/>'
            + L(20, 74, 20, 90, 'mq-prop') + L(58, 74, 58, 90, 'mq-prop') : '')
          + head(20, y - 2, -1)
          + L(28, y, 56, y) + top(30, y, 44, y) + muscle('M34 ' + (y - 3) + ' L44 ' + (y - 3))
          + P('M56 ' + y + ' L70 ' + (y - 12) + ' L74 88') + shoe(76, 90)
          + P('M56 ' + y + ' L66 ' + (y - 8) + ' L68 88', 'mq-line mq-far') + shoe(70, 90)
          + anim('mq-a-press',
              L(38, y - 1, 38, y - 20) + L(44, y - 1, 44, y - 20, 'mq-line mq-far')
              + hand(38, y - 21) + hand(44, y - 21)
              + (bench ? barbell(41, y - 24, 24) : db(38, y - 25) + db(47, y - 25)));
      }
      case 'press-hombro': case 'press-hombro-casa': {
        return head(50, 24, 1) + L(50, 32, 50, 58) + top(50, 34, 50, 47) + muscle('M44 36 L56 36')
          + P('M50 58 L41 88') + P('M50 58 L60 88', 'mq-line mq-far') + shoe(43, 90) + shoe(62, 90)
          + anim('mq-a-up',
              P('M50 38 L36 44 L36 30') + P('M50 38 L64 44 L64 30', 'mq-line mq-far')
              + hand(36, 28) + hand(64, 28) + db(36, 24) + db(64, 24));
      }
      case 'flexiones': {
        return anim('mq-a-pushup',
            head(22, 46, -1) + L(30, 50, 60, 63) + top(32, 51, 45, 56) + muscle('M34 54 L44 58')
            + P('M60 63 L88 84') + P('M60 63 L84 86', 'mq-line mq-far') + shoe(90, 86, -30), '88px 86px')
          + P('M32 52 L32 74 L34 88') + P('M38 54 L38 74 L40 88', 'mq-line mq-far')
          + hand(35, 89) + hand(41, 89);
      }
      case 'jalon': {
        return '<rect class="mq-prop-fill" x="32" y="66" width="32" height="6" rx="3"/>' + L(48, 72, 48, 90, 'mq-prop')
          + L(50, 6, 50, 16, 'mq-prop')
          + head(50, 36, 1) + L(50, 44, 50, 66) + top(50, 46, 50, 58) + muscle('M44 50 L56 50')
          + P('M50 66 L68 66 L68 88') + P('M50 66 L63 68 L63 88', 'mq-line mq-far') + shoe(70, 90) + shoe(65, 90)
          + anim('mq-a-pulldown',
              P('M50 48 L34 34 L30 20') + P('M50 48 L66 34 L70 20', 'mq-line mq-far')
              + hand(29, 18) + hand(71, 18) + barbell(50, 16, 27));
      }
      case 'remo-maquina': {
        return '<rect class="mq-prop-fill" x="28" y="68" width="32" height="6" rx="3"/>' + L(44, 74, 44, 90, 'mq-prop')
          + head(42, 34, 1) + L(44, 42, 48, 66) + top(44, 44, 46, 56) + muscle('M40 48 L50 50')
          + P('M48 66 L72 70 L82 88') + P('M48 66 L68 74 L76 88', 'mq-line mq-far') + shoe(84, 90) + shoe(78, 90)
          + anim('mq-a-row',
              P('M45 47 L62 52 L76 50') + P('M45 47 L60 57 L72 56', 'mq-line mq-far')
              + hand(77, 50) + L(76, 50, 94, 44, 'mq-prop'));
      }
      case 'remo-mancuerna': {
        return '<rect class="mq-prop-fill" x="64" y="56" width="26" height="6" rx="3"/>'
          + L(72, 62, 72, 90, 'mq-prop') + L(84, 62, 84, 90, 'mq-prop')
          + head(30, 34, 1) + L(37, 40, 58, 56) + top(39, 42, 49, 49) + muscle('M41 44 L50 50')
          + P('M58 56 L70 72 L70 88') + shoe(72, 90)
          + P('M58 56 L46 76 L44 88', 'mq-line mq-far') + shoe(46, 90)
          + L(40, 44, 72, 57) + hand(73, 57)
          + anim('mq-a-rowup', P('M42 46 L40 66 L42 80') + hand(42, 82) + db(42, 85));
      }
      case 'remo-mesa': {
        return '<rect class="mq-prop-fill" x="12" y="33" width="80" height="6" rx="3"/>' + L(84, 39, 84, 90, 'mq-prop')
          + anim('mq-a-table',
              head(26, 52, -1) + L(34, 55, 62, 68) + top(36, 56, 48, 61) + muscle('M38 59 L47 63')
              + P('M62 68 L90 86') + P('M62 68 L86 88', 'mq-line mq-far') + shoe(92, 88, -30), '90px 88px')
          + P('M38 57 L40 40') + P('M44 59 L48 40', 'mq-line mq-far') + hand(40, 38) + hand(48, 38);
      }
      case 'curl-biceps': case 'curl-casa': {
        return head(50, 20, 1) + L(50, 28, 50, 56) + top(50, 30, 50, 44)
          + P('M50 56 L42 88') + P('M50 56 L59 88', 'mq-line mq-far') + shoe(44, 90) + shoe(61, 90)
          + L(50, 34, 38, 52) + L(50, 34, 62, 52, 'mq-line mq-far')
          + muscle('M45 39 L40 48') + muscle('M55 39 L60 48')
          + anim('mq-a-curl', L(38, 52, 36, 70) + hand(36, 72) + db(36, 76), '38px 52px')
          + anim('mq-a-curl', L(62, 52, 64, 70, 'mq-line mq-far') + hand(64, 72) + db(64, 76), '62px 52px');
      }
      case 'sentadilla': case 'sentadilla-goblet': case 'sentadilla-silla': {
        const chair = ex.id === 'sentadilla-silla'
          ? '<rect class="mq-prop-fill" x="12" y="60" width="24" height="6" rx="3"/>'
            + L(18, 66, 18, 90, 'mq-prop') + L(30, 66, 30, 90, 'mq-prop') : '';
        const load = ex.id === 'sentadilla' ? barbell(44, 28, 22)
          : ex.id === 'sentadilla-goblet' ? db(57, 44) : '';
        const arms = ex.id === 'sentadilla' ? P('M46 40 L34 30') + P('M46 40 L56 30', 'mq-line mq-far') + hand(33, 29) + hand(57, 29)
          : ex.id === 'sentadilla-goblet' ? P('M48 42 L56 48 L56 40') + hand(56, 39)
          : P('M48 42 L70 44') + P('M48 42 L68 50', 'mq-line mq-far') + hand(71, 44) + hand(69, 51);
        return chair
          + P('M44 62 L62 70 L62 88') + P('M44 62 L56 72 L56 88', 'mq-line mq-far')
          + shoe(64, 90) + shoe(58, 90) + muscle('M50 65 L60 70')
          + anim('mq-a-squat',
              head(42, 24, 1) + L(44, 32, 44, 62) + top(44, 34, 44, 48) + arms + load);
      }
      case 'peso-muerto-rumano': case 'peso-muerto-manc': {
        const load = ex.id === 'peso-muerto-rumano' ? barbell(34, 74, 20) : db(29, 77) + db(41, 77);
        return P('M58 56 L56 74 L56 88') + P('M58 56 L64 74 L64 88', 'mq-line mq-far')
          + shoe(58, 90) + shoe(66, 90) + muscle('M57 62 L56 76')
          + anim('mq-a-hinge',
              head(28, 32, -1) + L(35, 37, 58, 56) + top(37, 39, 47, 47) + muscle('M48 47 L56 54')
              + P('M38 42 L34 70') + P('M42 45 L40 70', 'mq-line mq-far')
              + hand(34, 72) + hand(40, 72) + load, '58px 56px');
      }
      case 'puente': {
        return head(18, 78, -1) + L(26, 80, 44, 80) + top(28, 80, 39, 80)
          + P('M62 68 L74 66 L76 88') + P('M62 70 L70 72 L70 88', 'mq-line mq-far')
          + shoe(78, 90) + shoe(72, 90)
          + anim('mq-a-bridge', L(44, 80, 62, 68) + muscle('M50 76 L60 69') + P('M30 81 L46 86') + hand(47, 86));
      }
      case 'prensa': {
        return '<path class="mq-prop-fill" d="M14 42 L36 74 L50 74 L28 42 z"/>'
          + '<rect class="mq-prop-fill" x="76" y="22" width="8" height="44" rx="3" transform="rotate(18 80 44)"/>'
          + head(26, 40, 1) + L(30, 47, 40, 68) + top(31, 49, 36, 59)
          + anim('mq-a-legpress',
              P('M40 68 L60 56 L80 50') + P('M40 68 L57 63 L76 58', 'mq-line mq-far')
              + muscle('M48 62 L59 56') + shoe(82, 49, 18) + shoe(78, 57, 18));
      }
      case 'zancadas': case 'zancada-sin': {
        return P('M50 58 L66 68 L66 88') + P('M50 58 L34 72 L24 86', 'mq-line mq-far')
          + shoe(68, 90) + shoe(22, 88) + muscle('M56 62 L64 67')
          + anim('mq-a-lunge',
              head(50, 20, 1) + L(50, 28, 50, 58) + top(50, 30, 50, 44)
              + P('M50 34 L40 56') + P('M50 34 L60 56', 'mq-line mq-far')
              + hand(40, 58) + hand(60, 58) + (hasDb ? db(40, 62) + db(60, 62) : ''));
      }
      case 'plancha': case 'plancha-casa': case 'plancha-sin': {
        return anim('mq-a-plank',
            head(20, 54, -1) + L(28, 57, 60, 64) + top(30, 58, 43, 61) + muscle('M36 61 L50 64')
            + P('M60 64 L90 82') + P('M60 64 L86 86', 'mq-line mq-far') + shoe(92, 84, -30), '90px 84px')
          + P('M32 59 L32 80 L18 85') + P('M38 60 L38 80 L26 85', 'mq-line mq-far')
          + hand(17, 86) + hand(25, 86);
      }
      default: {
        return head(50, 20, 1) + L(50, 28, 50, 56) + top(50, 30, 50, 44)
          + P('M50 56 L42 88') + P('M50 56 L59 88', 'mq-line mq-far') + shoe(44, 90) + shoe(61, 90)
          + anim('mq-a-lunge', P('M50 34 L36 54') + P('M50 34 L64 54', 'mq-line mq-far')
            + hand(36, 56) + hand(64, 56) + (hasDb ? db(36, 60) + db(64, 60) : ''));
      }
    }
  }

  if (angle === 'arriba') body = topBody();
  else if (angle === 'frente') body = frontBody();
  else if (angle === 'diagonal') {
    body = '<polygon class="mq-floor-diag" points="6,90 62,90 96,78 40,78"/>'
      + '<g transform="translate(8 2) scale(0.84 0.97) skewY(-2.5)">' + sideBody() + '</g>';
  } else body = sideBody();

  const angleLabel = angle === 'arriba' ? 'desde arriba' : angle === 'frente' ? 'de frente' : angle === 'diagonal' ? 'en diagonal' : 'de lado';
  // En planta no hay línea de suelo: se dibuja el suelo visto desde arriba
  const backdrop = angle === 'arriba'
    ? '<rect class="mq-planfloor" x="2" y="2" width="96" height="96" rx="8"/>'
      + L(2, 26, 98, 26, 'mq-plangrid') + L(2, 50, 98, 50, 'mq-plangrid') + L(2, 74, 98, 74, 'mq-plangrid')
      + L(26, 2, 26, 98, 'mq-plangrid') + L(50, 2, 50, 98, 'mq-plangrid') + L(74, 2, 74, 98, 'mq-plangrid')
      + '<ellipse class="mq-shadow" cx="50" cy="52" rx="36" ry="40"/>'
    : scene + ground;
  return '<svg class="mannequin mq-' + ex.type + ' mq-angle-' + angle + (big ? ' big' : '')
    + '" viewBox="0 0 100 100" role="img" aria-label="Maniquí animado ' + angleLabel + ': ' + esc(ex.name) + '">'
    + backdrop + body + '</svg>';
}

/* ---------------- Perfil ---------------- */
function profileView() {
  const p = S.profile || {};
  const sel = (name, opts, val) => '<select name="' + name + '">' + opts.map(([v, l]) =>
    '<option value="' + v + '"' + (String(val) === String(v) ? ' selected' : '') + '>' + l + '</option>').join('') + '</select>';
  return '<h1>' + (S.profile ? 'Tu perfil' : 'Empecemos por tu punto de partida') + '</h1>'
    + '<p class="muted">Sin cuentas y sin nube: tus datos se quedan en este móvil. Puedes exportar una copia cuando quieras.</p>'
    + '<form id="profileForm" class="card">'
    + '<label>Nombre</label><input name="name" value="' + esc(p.name || '') + '" autocomplete="name" placeholder="Tu nombre">'
    + '<label>Sexo</label>' + sel('sex', [['hombre','Hombre'],['mujer','Mujer']], p.sex || 'hombre')
    + '<div class="row"><div><label>Edad (años)</label><input name="age" type="number" min="10" max="100" value="' + esc(p.age || '') + '" required></div>'
    + '<div><label>Altura (cm)</label><input name="heightCm" type="number" min="120" max="230" value="' + esc(p.heightCm || '') + '" required></div></div>'
    + '<div class="row"><div><label>Peso (kg)</label><input name="weightKg" type="number" step="0.1" min="30" max="350" value="' + esc(p.weightKg || '') + '" required></div>'
    + '<div><label>Cintura (cm, opcional)</label><input name="waistCm" type="number" step="0.5" min="40" max="250" value="' + esc(p.waistCm || '') + '"></div></div>'
    + '<label>Trabajo y actividad diaria</label>' + sel('activity', [['sedentario','Sedentario (oficina, poco movimiento)'],['ligero','Ligero (de pie parte del día)'],['activo','Activo (trabajo físico)'],['muy-activo','Muy activo']], p.activity || 'ligero')
    + '<label>Experiencia entrenando</label>' + sel('experience', [['principiante','Principiante'],['intermedio','Intermedio'],['avanzado','Avanzado']], p.experience || 'principiante')
    + '<div class="row"><div><label>Días por semana</label>' + sel('days', [[2,'2 días'],[3,'3 días'],[4,'4 días'],[5,'5 días']], p.days || 3) + '</div>'
    + '<div><label>Material</label>' + sel('equipment', [['gimnasio','Gimnasio'],['casa','Casa con mancuernas'],['sin','Sin material']], p.equipment || 'casa') + '</div></div>'
    + '<label>Objetivo</label>' + sel('goal', [['grasa-musculo','Perder grasa y ganar músculo'],['perder-peso','Perder peso'],['musculo','Ganar músculo'],['salud','Salud y mantenerme en forma']], p.goal || 'grasa-musculo')
    + '<div class="checkrow"><input type="checkbox" id="bigText" ' + (p.bigText ? 'checked' : '') + '><label for="bigText">Modo sencillo: letra más grande</label></div>'
    + '<button class="btn btn-primary btn-block btn-big" type="submit">Guardar perfil</button>'
    + '</form>'
    + (S.profile ? dataCard() : '')
    + '<div class="card amber"><strong>Importante:</strong> esta app orienta, no diagnostica ni sustituye a tu médico. Ante dolor, mareo o cifras muy altas, para y consulta.</div>';
}
function dataCard() {
  return '<div class="card"><h2>Tus datos</h2>'
    + '<p class="muted small">Copia de seguridad en un archivo JSON. Guárdala donde quieras; al importarla se sustituyen los datos de este móvil.</p>'
    + '<div class="row"><button class="btn" id="exportBtn" type="button">Exportar copia</button>'
    + '<label class="btn" style="margin:0">Importar copia<input type="file" id="importFile" accept="application/json,.json" hidden></label></div>'
    + '<div class="row" style="margin-top:10px"><button class="btn" id="printBtn" type="button">Resumen para el médico (imprimir / PDF)</button></div>'
    + '<div class="row" style="margin-top:10px"><button class="btn btn-danger" id="wipeBtn" type="button">Borrar todos mis datos</button></div>'
    + '</div>';
}
function bindProfile() {
  const f = $('#profileForm'); if (!f) return;
  f.addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = new FormData(f);
    const prev = S.profile || {};
    S.profile = {
      name: String(fd.get('name') || '').trim(), sex: fd.get('sex'),
      age: num(fd.get('age')), heightCm: num(fd.get('heightCm')), weightKg: num(fd.get('weightKg')),
      waistCm: num(fd.get('waistCm')), activity: fd.get('activity'), experience: fd.get('experience'),
      days: parseInt(fd.get('days'), 10), equipment: fd.get('equipment'), goal: fd.get('goal'),
      bigText: $('#bigText').checked
    };
    if (S.profile.sex !== 'mujer') S.cycle.enabled = false;
    if (!S.weights.length && S.profile.weightKg) S.weights.push({ date: todayISO(), kg: S.profile.weightKg });
    save(); applyTheme(); toast('Perfil guardado'); view = 'hoy'; render();
    void prev;
  });
  bindDataCard();
}
function bindDataCard() {
  const ex = $('#exportBtn'); if (ex) ex.onclick = () => {
    download('eldomtecs-salud-copia-' + todayISO() + '.json', JSON.stringify(S, null, 2), 'application/json');
    toast('Copia descargada');
  };
  const imp = $('#importFile'); if (imp) imp.onchange = () => {
    const file = imp.files[0]; if (!file) return;
    file.text().then((txt) => {
      try {
        const data = JSON.parse(txt);
        if (!data || typeof data !== 'object' || !('profile' in data)) throw new Error('formato');
        if (!confirm('¿Importar esta copia? Se sustituirán los datos actuales de este móvil.')) return;
        S = Object.assign(defaultState(), data); save(); applyTheme(); toast('Copia importada'); view = 'hoy'; render();
      } catch (err) { toast('Ese archivo no es una copia válida'); }
    });
  };
  const pr = $('#printBtn'); if (pr) pr.onclick = () => printSummary();
  const wp = $('#wipeBtn'); if (wp) wp.onclick = () => {
    if (confirm('¿Borrar TODOS tus datos de este móvil? No se puede deshacer.') &&
        confirm('Seguro: perfil, pesos, tensión, medicación y ciclo se borrarán.')) {
      S = defaultState(); save(); applyTheme(); view = 'perfil'; render(); toast('Datos borrados');
    }
  };
}
function download(name, content, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([content], { type })); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

/* ---------------- Hoy ---------------- */
function latestWeight() { return S.weights.length ? S.weights[S.weights.length - 1] : null; }
function todayActivity() { return S.activity[todayISO()] || { steps: 0, km: 0 }; }
function caloriesProtein() {
  const p = S.profile; if (!p) return null;
  const w = (latestWeight() || {}).kg || p.weightKg || 70;
  const actF = { sedentario: 1.2, ligero: 1.35, activo: 1.55, 'muy-activo': 1.75 }[p.activity] || 1.35;
  const bmr = 10 * w + 6.25 * (p.heightCm || 170) - 5 * (p.age || 40) + (p.sex === 'mujer' ? -161 : 5);
  let kcal = bmr * actF;
  if (p.goal === 'grasa-musculo' || p.goal === 'perder-peso') kcal -= 350;
  if (p.goal === 'musculo') kcal += 250;
  return { kcal: Math.round(kcal / 10) * 10, protein: Math.round(w * 1.8) };
}
function medsDueToday() {
  const t = todayISO(); const due = [];
  S.meds.forEach((m) => {
    if (m.start && t < m.start) return;
    if (m.end && t > m.end) return;
    (m.times || []).forEach((time) => due.push({ med: m, time, done: !!S.medLogs[m.id + '|' + t + '|' + time] }));
  });
  return due.sort((a, b) => a.time.localeCompare(b.time));
}
function hoyView() {
  const p = S.profile;
  const act = todayActivity(); const lw = latestWeight(); const cp = caloriesProtein();
  const days = planDays();
  const dow = (new Date().getDay() + 6) % 7; // lunes=0
  const trainToday = days.length && dow < days.length ? days[dow] : null;
  const due = medsDueToday(); const pendingMeds = due.filter((d) => !d.done);
  const lowStock = S.meds.filter((m) => m.stock != null && m.stock <= 7);
  const cycleAlert = cycleTodayAlert();
  let h = '<h1>Hola' + (p.name ? ', ' + esc(p.name.split(' ')[0]) : '') + (p.sex === 'mujer' ? ' 🌹' : '') + '</h1>'
    + '<p class="muted">' + new Date().toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' }) + '</p>';
  if (cycleAlert) h += '<div class="card ' + cycleAlert.cls + '"><strong>' + cycleAlert.title + '</strong><p>' + cycleAlert.text + '</p>'
    + '<button class="btn" data-go="ciclo" type="button">Ver calendario</button></div>';
  h += '<div class="card"><h2>Tus 3 prioridades de hoy</h2><div class="grid grid3">'
    + '<div class="stat"><div class="v">' + (act.steps || 0).toLocaleString('es-ES') + '</div><div class="l">pasos · ' + round1(act.km || 0) + ' km</div></div>'
    + '<div class="stat"><div class="v">' + (lw ? lw.kg : '—') + '</div><div class="l">kg' + (lw ? ' · ' + fmtDate(lw.date) : '') + '</div></div>'
    + '<div class="stat"><div class="v">' + (cp ? cp.protein : '—') + ' g</div><div class="l">proteína objetivo</div></div>'
    + '</div>'
    + '<div class="grid grid3" style="margin-top:12px">'
    + '<button class="btn btn-primary btn-big" id="addSteps" type="button">+ Pasos</button>'
    + '<button class="btn btn-primary btn-big" id="addWeight" type="button">+ Peso</button>'
    + '<button class="btn btn-primary btn-big" id="goTrain" type="button">Entrenar</button></div></div>';
  if (due.length) {
    h += '<div class="card"><h2>💊 Medicación de hoy</h2>'
      + due.map((d) => '<div class="checkrow"><input type="checkbox" data-med="' + d.med.id + '" data-time="' + d.time + '" ' + (d.done ? 'checked' : '') + '>'
        + '<label><strong>' + esc(d.time) + '</strong> · ' + esc(d.med.name) + ' ' + esc(d.med.dose || '') + (d.med.withFood ? ' · con comida' : '') + '</label></div>').join('')
      + (pendingMeds.length ? '<p class="muted small">Te quedan ' + pendingMeds.length + ' toma(s) hoy.</p>' : '<p>✅ Todas las tomas de hoy hechas.</p>')
      + '</div>';
  }
  if (lowStock.length) h += '<div class="card amber"><strong>⚠ Pocas pastillas:</strong> '
    + lowStock.map((m) => esc(m.name) + ' (' + m.stock + ')').join(', ') + '. Pide reposición con tiempo.</div>';
  h += '<div class="card"><h2>' + (trainToday ? 'Entrenamiento de hoy' : 'Hoy toca descanso') + '</h2>';
  if (trainToday) {
    h += '<p><strong>' + esc(trainToday.title) + '</strong></p>'
      + trainToday.exercises.map((e) => exerciseRow(e)).join('')
      + '<button class="btn btn-primary btn-block btn-big" id="startSession" type="button">Empezar sesión guiada</button>';
  } else {
    h += '<p class="muted">Camina, estira y duerme bien: el descanso también construye músculo. Tu próximo día está en Plan.</p>'
      + '<button class="btn btn-block" data-go="plan" type="button">Ver mi plan</button>';
  }
  h += '</div>';
  if (cp) h += '<div class="card"><h2>Comida de hoy (orientativo)</h2><div class="grid grid2">'
    + '<div class="stat"><div class="v">' + cp.kcal.toLocaleString('es-ES') + '</div><div class="l">kcal aproximadas</div></div>'
    + '<div class="stat"><div class="v">' + cp.protein + ' g</div><div class="l">proteína</div></div></div>'
    + '<p class="muted small">Estimación según tu perfil y objetivo. Ajusta con tu médico o dietista si tienes alguna condición.</p></div>';
  const bp = S.bp[S.bp.length - 1];
  if (bp) h += '<div class="card"><h2>Última tensión arterial</h2><p style="font-size:1.4rem"><strong>'
    + bp.sys + '/' + bp.dia + '</strong> mmHg' + (bp.pulse ? ' · pulso ' + bp.pulse : '') + '</p>'
    + '<p class="muted small">' + fmtDate(bp.date) + ' · ' + bpClass(bp.sys, bp.dia).label + ' (orientativo)</p></div>';
  return h;
}
function exerciseRow(e) {
  const w = startWeight(e);
  return '<div class="exercise" data-ex="' + e.id + '" role="button" tabindex="0" aria-label="Ver en grande: ' + esc(e.name) + '">' + mannequin(e)
    + '<div class="info"><div class="name">' + esc(e.name) + '</div>'
    + '<div class="muted small">' + e.sets + ' × ' + esc(e.reps) + ' · descanso ' + e.rest + ' s</div>'
    + (w ? '<div class="small"><strong>Peso para empezar: ' + w.lo + '–' + w.hi + ' kg</strong> ' + w.unit + '</div>'
         : '<div class="small">Con tu peso corporal</div>')
    + '<div class="small mq-hint">🔍 Toca para verlo en grande</div>'
    + '</div><span class="mq-chevron" aria-hidden="true">›</span></div>';
}
function bindHoy() {
  $$('[data-go]').forEach((b) => b.onclick = () => { view = b.dataset.go; render(); });
  const as = $('#addSteps'); if (as) as.onclick = () => quickSteps();
  const aw = $('#addWeight'); if (aw) aw.onclick = () => quickWeight();
  const gt = $('#goTrain'); if (gt) gt.onclick = () => { view = 'plan'; planTab = 'entreno'; render(); };
  const ss = $('#startSession'); if (ss) ss.onclick = () => {
    const days = planDays(); const dow = (new Date().getDay() + 6) % 7;
    startSession(days[Math.min(dow, days.length - 1)]);
  };
  $$('[data-med]').forEach((c) => c.onchange = () => toggleMed(c.dataset.med, c.dataset.time, c.checked));
  bindExerciseRows();
}
function quickSteps() {
  openModal('<h2>Añadir pasos de hoy</h2>'
    + '<label>Pasos</label><input id="qSteps" type="number" min="0" inputmode="numeric" placeholder="Ej.: 6500">'
    + '<label>Kilómetros (opcional; si lo dejas vacío se estima)</label><input id="qKm" type="number" step="0.1" min="0" inputmode="decimal">'
    + '<p class="muted small">Apúntalos desde tu reloj Samsung o el móvil. Esta versión no se conecta sola al reloj.</p>'
    + '<button class="btn btn-primary btn-block btn-big" id="qSave" type="button">Guardar</button>');
  $('#qSave').onclick = () => {
    const steps = num($('#qSteps').value); if (steps == null) return toast('Escribe los pasos');
    let km = num($('#qKm').value); if (km == null) km = round1(steps * 0.00075);
    S.activity[todayISO()] = { steps: Math.round(steps), km }; save(); closeModal(); render(); toast('Pasos guardados');
  };
}
function quickWeight() {
  openModal('<h2>Registrar peso</h2>'
    + '<label>Peso (kg)</label><input id="qKg" type="number" step="0.1" min="30" max="350" inputmode="decimal">'
    + '<div class="row"><div><label>Grasa % (opcional)</label><input id="qFat" type="number" step="0.1" min="2" max="70"></div>'
    + '<div><label>Músculo kg (opcional)</label><input id="qMuscle" type="number" step="0.1" min="5" max="120"></div></div>'
    + '<label>Agua % (opcional)</label><input id="qWater" type="number" step="0.1" min="20" max="80">'
    + '<p class="muted small">Pésate a la misma hora, mejor por la mañana. Los datos de composición de básculas domésticas son aproximados.</p>'
    + '<button class="btn btn-primary btn-block btn-big" id="qSave" type="button">Guardar</button>');
  $('#qSave').onclick = () => {
    const kg = num($('#qKg').value); if (kg == null) return toast('Escribe el peso');
    const entry = { date: todayISO(), kg };
    const fat = num($('#qFat').value), mus = num($('#qMuscle').value), wat = num($('#qWater').value);
    if (fat != null) entry.fatPct = fat; if (mus != null) entry.muscleKg = mus; if (wat != null) entry.waterPct = wat;
    S.weights = S.weights.filter((w) => w.date !== entry.date); S.weights.push(entry);
    S.weights.sort((a, b) => a.date.localeCompare(b.date));
    if (S.profile) S.profile.weightKg = kg;
    save(); closeModal(); render(); toast('Peso guardado');
  };
}

/* ---------------- Plan: entrenamiento ---------------- */
function planView() {
  const tabs = [['entreno','🏋️ Entrenamiento'],['dieta','🥗 Dieta']];
  let h = '<h1>Tu plan</h1><div class="row" role="tablist">'
    + tabs.map(([id, l]) => '<button class="btn' + (planTab === id ? ' btn-primary' : '') + '" data-plantab="' + id + '" type="button">' + l + '</button>').join('')
    + '</div>';
  h += planTab === 'dieta' ? dietView() : trainingView();
  return h;
}
function trainingView() {
  const days = planDays();
  let h = '<p class="muted">Toca un ejercicio para ver el maniquí en grande. El peso indicado es <strong>para empezar, en kg</strong>, no tu máximo: la primera sesión usa el extremo bajo.</p>';
  days.forEach((d, i) => {
    h += '<div class="card"><h2>' + esc(d.title) + '</h2>'
      + d.exercises.map((e) => exerciseRow(e)).join('')
      + '<button class="btn btn-primary btn-block" data-session="' + i + '" type="button">Empezar sesión guiada (series, descanso y kg)</button></div>';
  });
  h += '<div class="card amber"><strong>Seguridad:</strong> calienta 5 minutos caminando o con movilidad. Si un ejercicio duele (dolor articular, no cansancio muscular), para y sustitúyelo. Con lesiones o enfermedades, consulta antes con un profesional.</div>';
  return h;
}
function findExercise(id) {
  for (const k in EXERCISES) { const e = EXERCISES[k].find((x) => x.id === id); if (e) return e; }
  return null;
}
function bindExerciseRows() {
  $$('[data-ex]').forEach((el) => {
    el.onclick = () => exerciseModal(el.dataset.ex);
    el.onkeydown = (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); exerciseModal(el.dataset.ex); } };
  });
}
function exerciseModal(id, onClose) {
  const e = findExercise(id); if (!e) return;
  const w = startWeight(e); const adv = progressionAdvice(e);
  let angle = 'lado'; let paused = false;
  const angles = [['lado', 'De lado'], ['diagonal', 'Diagonal'], ['frente', 'De frente'], ['arriba', 'De arriba']];
  openModal('<div class="mq-modal-head"><h2>' + esc(e.name) + '</h2>'
    + '<button class="btn mq-x" id="mqClose" type="button" aria-label="Cerrar">✕</button></div>'
    + '<div id="mqWrap">' + mannequin(e, true, angle) + '</div>'
    + '<div class="anglebar" role="tablist" aria-label="Ángulo de visión">'
    + angles.map(([a, l]) => '<button class="btn' + (a === angle ? ' btn-primary' : '') + '" data-angle="' + a + '" type="button">' + l + '</button>').join('')
    + '</div>'
    + '<div class="row" style="margin:10px 0"><button class="btn btn-block" id="mqPause" type="button">⏸ Pausar</button></div>'
    + '<p><span class="chip">' + e.sets + ' series × ' + esc(e.reps) + '</span>'
    + '<span class="chip">Descanso ' + e.rest + ' s</span><span class="chip">' + esc(e.muscle) + '</span></p>'
    + '<p class="muted small"><span class="mq-muscle-dot"></span> En naranja, los músculos principales que trabajas.</p>'
    + (w ? '<p style="font-size:1.15rem"><strong>Peso para empezar: ' + w.lo + '–' + w.hi + ' kg</strong> ' + w.unit + '</p>'
         : '<p style="font-size:1.15rem"><strong>Con tu peso corporal</strong></p>')
    + '<p>' + esc(e.how) + '</p>'
    + (adv ? '<p class="muted">' + esc(adv) + '</p>' : '')
    + '<button class="btn btn-block btn-big" id="mqClose2" type="button">Cerrar</button>', 'exercise-modal');
  const draw = () => {
    $('#mqWrap').innerHTML = mannequin(e, true, angle);
    if (paused) $('#mqWrap svg').classList.add('mq-paused');
    $$('[data-angle]').forEach((b) => b.classList.toggle('btn-primary', b.dataset.angle === angle));
  };
  $$('[data-angle]').forEach((b) => b.onclick = () => { angle = b.dataset.angle; draw(); });
  $('#mqPause').onclick = () => {
    paused = !paused;
    $('#mqWrap svg').classList.toggle('mq-paused', paused);
    $('#mqPause').textContent = paused ? '▶ Seguir' : '⏸ Pausar';
  };
  const close = () => { if (onClose) onClose(); else closeModal(); };
  $('#mqClose').onclick = close;
  $('#mqClose2').onclick = close;
}

/* ---------------- Sesión guiada + temporizador ---------------- */
function startSession(day) {
  if (!day) return;
  session = {
    title: day.title, date: todayISO(),
    items: day.exercises.map((e) => ({
      exId: e.id,
      sets: Array.from({ length: e.sets }, () => {
        const last = S.lastWeights[e.id]; const w = startWeight(e);
        return { kg: last ? last.kg : (w ? w.lo : ''), reps: last ? last.reps : '', done: false };
      })
    }))
  };
  view = 'sesion'; render(); window.scrollTo(0, 0);
}
function sessionView() {
  if (!session) return '<h1>Sin sesión en curso</h1><button class="btn btn-primary" data-go="plan" type="button">Ir al plan</button>';
  let h = '<h1>' + esc(session.title) + '</h1><p class="muted">Marca cada serie al terminarla: empezará el descanso solo.</p>'
    + '<div id="timerSlot"></div>';
  session.items.forEach((item, i) => {
    const e = findExercise(item.exId);
    h += '<div class="card"><div class="exercise" data-ex="' + e.id + '">' + mannequin(e)
      + '<div class="info"><div class="name">' + (i + 1) + '. ' + esc(e.name) + '</div>'
      + '<div class="muted small">' + item.sets.length + ' × ' + esc(e.reps) + ' · descanso ' + e.rest + ' s · ' + esc(e.muscle) + '</div></div></div>';
    item.sets.forEach((s, j) => {
      h += '<div class="setrow"><strong>S' + (j + 1) + '</strong>'
        + '<input type="number" step="0.5" min="0" inputmode="decimal" placeholder="kg" value="' + esc(s.kg) + '" data-kg="' + i + '-' + j + '" aria-label="Kilos serie ' + (j + 1) + '">'
        + '<input type="number" min="0" inputmode="numeric" placeholder="reps" value="' + esc(s.reps) + '" data-reps="' + i + '-' + j + '" aria-label="Repeticiones serie ' + (j + 1) + '">'
        + '<button class="btn done-btn' + (s.done ? ' btn-primary' : '') + '" data-done="' + i + '-' + j + '" type="button">' + (s.done ? '✅ Hecha' : 'Hecha') + '</button></div>';
    });
    const adv = progressionAdvice(e);
    if (adv) h += '<p class="muted small">' + esc(adv) + '</p>';
    h += '<button class="btn btn-ghost" data-swap="' + i + '" type="button">Cambiar ejercicio (duele / falta material)</button></div>';
  });
  h += '<button class="btn btn-primary btn-block btn-big" id="finishSession" type="button">Terminar y guardar sesión</button>'
    + '<button class="btn btn-block" id="cancelSession" type="button" style="margin-top:10px">Cancelar sin guardar</button>';
  return h;
}
function bindSession() {
  bindExerciseRows();
  $$('[data-go]').forEach((b) => b.onclick = () => { view = b.dataset.go; render(); });
  $$('[data-kg]').forEach((inp) => inp.onchange = () => {
    const [i, j] = inp.dataset.kg.split('-').map(Number);
    session.items[i].sets[j].kg = num(inp.value);
  });
  $$('[data-reps]').forEach((inp) => inp.onchange = () => {
    const [i, j] = inp.dataset.reps.split('-').map(Number);
    session.items[i].sets[j].reps = num(inp.value);
  });
  $$('[data-done]').forEach((b) => b.onclick = () => {
    const [i, j] = b.dataset.done.split('-').map(Number);
    const set = session.items[i].sets[j];
    set.done = !set.done;
    const e = findExercise(session.items[i].exId);
    render();
    if (set.done) startRest(e.rest);
  });
  $$('[data-swap]').forEach((b) => b.onclick = () => swapExercise(parseInt(b.dataset.swap, 10)));
  const fin = $('#finishSession'); if (fin) fin.onclick = finishSession;
  const can = $('#cancelSession'); if (can) can.onclick = () => {
    if (confirm('¿Cancelar la sesión sin guardar?')) { stopRest(); session = null; view = 'plan'; render(); }
  };
  if (restTimer) drawTimer();
}
function swapExercise(idx) {
  const current = findExercise(session.items[idx].exId);
  const pool = [];
  Object.values(EXERCISES).forEach((list) => list.forEach((e) => {
    if (e.type === current.type && e.id !== current.id && !pool.find((x) => x.id === e.id)) pool.push(e);
  }));
  openModal('<h2>Cambiar «' + esc(current.name) + '»</h2><p class="muted">Alternativas del mismo tipo. Si duele, no lo fuerces.</p>'
    + pool.map((e) => '<div class="exercise" data-swapto="' + e.id + '">' + mannequin(e)
      + '<div class="info"><div class="name">' + esc(e.name) + '</div><div class="muted small">' + e.sets + ' × ' + esc(e.reps) + '</div>'
      + '<div class="small mq-hint">Toca para elegirlo</div></div>'
      + '<button class="btn mq-viewbtn" data-viewex="' + e.id + '" type="button" aria-label="Ver en grande: ' + esc(e.name) + '">🔍</button></div>').join('')
    + '<button class="btn btn-block" id="swapClose" type="button">Cancelar</button>');
  $$('[data-viewex]').forEach((b) => b.onclick = (ev) => {
    ev.stopPropagation();
    exerciseModal(b.dataset.viewex, () => swapExercise(idx));
  });
  $$('[data-swapto]').forEach((el) => el.onclick = () => {
    const e = findExercise(el.dataset.swapto);
    const w = startWeight(e);
    session.items[idx] = { exId: e.id, sets: Array.from({ length: e.sets }, () => ({ kg: w ? w.lo : '', reps: '', done: false })) };
    closeModal(); render(); toast('Ejercicio cambiado');
  });
  $('#swapClose').onclick = closeModal;
}
function finishSession() {
  const doneSets = [];
  session.items.forEach((item) => {
    const done = item.sets.filter((s) => s.done);
    done.forEach((s) => doneSets.push({ ex: item.exId, kg: s.kg, reps: s.reps }));
    if (done.length) {
      const best = done.reduce((a, s) => ((s.reps || 0) > (a.reps || 0) ? s : a), done[0]);
      S.lastWeights[item.exId] = { kg: best.kg, reps: best.reps, date: todayISO() };
    }
  });
  if (!doneSets.length && !confirm('No has marcado ninguna serie. ¿Salir sin guardar?')) return;
  if (doneSets.length) S.sessions.push({ date: todayISO(), title: session.title, sets: doneSets });
  save(); stopRest(); session = null; view = 'progreso'; render();
  toast(doneSets.length ? '💪 Sesión guardada. ¡Buen trabajo!' : 'Sesión cerrada');
}
function startRest(seconds) {
  stopRest();
  restTimer = { remaining: seconds, total: seconds, paused: false, interval: null };
  restTimer.interval = setInterval(() => {
    if (!restTimer || restTimer.paused) return;
    restTimer.remaining -= 1;
    if (restTimer.remaining <= 0) { restDone(); return; }
    drawTimer();
  }, 1000);
  drawTimer();
}
function drawTimer() {
  const slot = $('#timerSlot'); if (!slot || !restTimer) return;
  const m = Math.floor(restTimer.remaining / 60), s = restTimer.remaining % 60;
  slot.innerHTML = '<div class="timer"><div>DESCANSANDO…</div><div class="t">' + m + ':' + String(s).padStart(2, '0') + '</div>'
    + '<div class="row"><button class="btn" id="tPause" type="button">' + (restTimer.paused ? '▶ Seguir' : '⏸ Pausar') + '</button>'
    + '<button class="btn" id="tPlus" type="button">+30 s</button>'
    + '<button class="btn" id="tSkip" type="button">Saltar descanso</button></div></div>';
  $('#tPause').onclick = () => { restTimer.paused = !restTimer.paused; drawTimer(); };
  $('#tPlus').onclick = () => { restTimer.remaining += 30; drawTimer(); };
  $('#tSkip').onclick = () => { stopRest(); const sl = $('#timerSlot'); if (sl) sl.innerHTML = ''; };
}
function stopRest() { if (restTimer) { clearInterval(restTimer.interval); restTimer = null; } }
function restDone() {
  stopRest();
  const slot = $('#timerSlot');
  if (slot) slot.innerHTML = '<div class="timer"><div class="t">¡A por la siguiente serie! 💪</div></div>';
  try { if (navigator.vibrate) navigator.vibrate([200, 100, 200]); } catch (e) {}
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    [0, 0.35, 0.7].forEach((t) => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.value = 880; o.connect(g); g.connect(ctx.destination);
      g.gain.setValueAtTime(0.25, ctx.currentTime + t);
      g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + t + 0.3);
      o.start(ctx.currentTime + t); o.stop(ctx.currentTime + t + 0.32);
    });
  } catch (e) {}
  toast('Descanso terminado');
}

/* ---------------- Dieta práctica ---------------- */
const MENU = [
  { dia:'Lunes', desayuno:'Yogur griego con avena y fruta', comida:'Pollo a la plancha, arroz integral y ensalada', cena:'Tortilla de 2 huevos con verduras', compra:['yogur griego','avena','fruta','pollo','arroz integral','ensalada','huevos','verduras'] },
  { dia:'Martes', desayuno:'Huevos revueltos y pan integral', comida:'Lentejas con verduras y huevo cocido', cena:'Pescado blanco al horno con patata', compra:['huevos','pan integral','lentejas','verduras','pescado blanco','patatas'] },
  { dia:'Miércoles', desayuno:'Batido de leche, plátano y avena', comida:'Ternera magra con quinoa y brócoli', cena:'Ensalada de atún, garbanzos y tomate', compra:['leche','plátanos','avena','ternera magra','quinoa','brócoli','atún','garbanzos','tomates'] },
  { dia:'Jueves', desayuno:'Tostada integral con queso fresco y tomate', comida:'Salmón con arroz y judías verdes', cena:'Sopa de verduras con pollo desmigado', compra:['pan integral','queso fresco','tomates','salmón','arroz','judías verdes','verduras','pollo'] },
  { dia:'Viernes', desayuno:'Yogur griego con nueces y fruta', comida:'Pasta integral con atún y verduras', cena:'Revuelto de champiñones y gambas', compra:['yogur griego','nueces','fruta','pasta integral','atún','verduras','champiñones','gambas'] },
  { dia:'Sábado', desayuno:'Huevos cocidos, pan integral y fruta', comida:'Pollo al horno con patata y ensalada', cena:'Sardinas a la plancha con ensalada', compra:['huevos','pan integral','fruta','pollo','patatas','ensalada','sardinas'] },
  { dia:'Domingo', desayuno:'Avena cocida con leche y canela', comida:'Garbanzos con espinacas y huevo', cena:'Pechuga de pavo con verduras salteadas', compra:['avena','leche','garbanzos','espinacas','huevos','pavo','verduras'] }
];
const SWAP_OPTIONS = ['Pollo a la plancha con verduras','Tortilla de verduras','Ensalada de legumbres','Pescado al horno con patata','Yogur griego con fruta y nueces','Sopa de verduras con huevo'];
function allergyHit(text) {
  const allergies = (S.diet.allergies || '').toLowerCase().split(/[,\n]/).map((x) => x.trim()).filter(Boolean);
  return allergies.some((a) => text.toLowerCase().includes(a));
}
function dietView() {
  const cp = caloriesProtein();
  const nut = S.nutrition[todayISO()] || { protein: 0, water: 0 };
  let h = '<div class="card"><h2>Hoy: proteína y agua</h2>'
    + '<p>Proteína: <strong>' + nut.protein + ' / ' + (cp ? cp.protein : '—') + ' g</strong></p>'
    + '<div class="progressbar"><i style="width:' + (cp ? Math.min(100, nut.protein / cp.protein * 100) : 0) + '%"></i></div>'
    + '<div class="row" style="margin-top:10px"><button class="btn" data-protein="10" type="button">+10 g</button>'
    + '<button class="btn" data-protein="20" type="button">+20 g</button><button class="btn" data-protein="30" type="button">+30 g</button></div>'
    + '<p style="margin-top:14px">Agua: <strong>' + nut.water + ' vasos</strong> (objetivo orientativo 6–8)</p>'
    + '<div class="row"><button class="btn" data-water="1" type="button">+1 vaso 💧</button>'
    + '<button class="btn" data-water="-1" type="button">−1</button></div>'
    + '<p class="muted small">Sin contar cada caloría: proteína en cada comida, verdura a diario y agua a mano.</p></div>';
  h += '<div class="card"><h2>Tus gustos y alergias</h2>'
    + '<label>Me gusta / prefiero</label><input id="dietLikes" value="' + esc(S.diet.likes) + '" placeholder="Ej.: pollo, pescado, comida casera">'
    + '<label>Alergias o alimentos a evitar (separados por comas)</label><input id="dietAllergies" value="' + esc(S.diet.allergies) + '" placeholder="Ej.: huevo, sardinas, frutos secos">'
    + '<button class="btn btn-primary btn-block" id="dietSave" type="button" style="margin-top:12px">Guardar gustos</button>'
    + '<p class="muted small">Las comidas del menú que contengan algo a evitar se marcarán para que las cambies. Revisa siempre las etiquetas si tienes alergia.</p></div>';
  h += '<div class="card"><h2>Menú semanal de ejemplo</h2>';
  MENU.forEach((d, i) => {
    h += '<details' + (i === ((new Date().getDay() + 6) % 7) ? ' open' : '') + '><summary>' + d.dia + '</summary>';
    [['desayuno','Desayuno'],['comida','Comida'],['cena','Cena']].forEach(([key, label]) => {
      const swapKey = i + '-' + key;
      const text = S.diet.swaps[swapKey] || d[key];
      const hit = allergyHit(text);
      h += '<p><strong>' + label + ':</strong> ' + esc(text)
        + (hit ? ' <span class="chip" style="background:var(--warn-soft);color:var(--warn)">⚠ contiene algo a evitar</span>' : '')
        + ' <button class="btn btn-ghost" data-swapmeal="' + swapKey + '" type="button" style="min-height:36px;padding:4px 10px">Cambiar</button></p>';
    });
    h += '</details>';
  });
  h += '</div>';
  const items = Array.from(new Set(MENU.flatMap((d) => d.compra))).sort();
  h += '<div class="card"><h2>🛒 Lista de la compra semanal</h2>'
    + items.map((it) => '<div class="checkrow"><input type="checkbox" data-shop="' + esc(it) + '" ' + (S.shopping[it] ? 'checked' : '') + '>'
      + '<label style="' + (S.shopping[it] ? 'text-decoration:line-through;color:var(--muted)' : '') + '">' + esc(it) + '</label></div>').join('')
    + '<button class="btn btn-block" id="shopReset" type="button" style="margin-top:10px">Desmarcar todo</button></div>';
  return h;
}
function bindDiet() {
  $$('[data-protein]').forEach((b) => b.onclick = () => {
    const t = todayISO(); const n = S.nutrition[t] || { protein: 0, water: 0 };
    n.protein = Math.max(0, n.protein + parseInt(b.dataset.protein, 10));
    S.nutrition[t] = n; save(); render();
  });
  $$('[data-water]').forEach((b) => b.onclick = () => {
    const t = todayISO(); const n = S.nutrition[t] || { protein: 0, water: 0 };
    n.water = Math.max(0, n.water + parseInt(b.dataset.water, 10));
    S.nutrition[t] = n; save(); render();
  });
  const ds = $('#dietSave'); if (ds) ds.onclick = () => {
    S.diet.likes = $('#dietLikes').value; S.diet.allergies = $('#dietAllergies').value;
    save(); render(); toast('Gustos guardados');
  };
  $$('[data-swapmeal]').forEach((b) => b.onclick = () => {
    const key = b.dataset.swapmeal;
    const opts = SWAP_OPTIONS.filter((o) => !allergyHit(o));
    openModal('<h2>Cambiar esta comida</h2>'
      + opts.map((o) => '<button class="btn btn-block" data-meal="' + esc(o) + '" type="button" style="margin:6px 0">' + esc(o) + '</button>').join('')
      + '<button class="btn btn-block btn-ghost" id="mealReset" type="button">Volver al menú original</button>');
    $$('[data-meal]').forEach((m) => m.onclick = () => { S.diet.swaps[key] = m.dataset.meal; save(); closeModal(); render(); });
    $('#mealReset').onclick = () => { delete S.diet.swaps[key]; save(); closeModal(); render(); };
  });
  $$('[data-shop]').forEach((c) => c.onchange = () => { S.shopping[c.dataset.shop] = c.checked; save(); render(); });
  const sr = $('#shopReset'); if (sr) sr.onclick = () => { S.shopping = {}; save(); render(); };
}

/* ---------------- Progreso ---------------- */
function chartSVG(points, color) {
  if (points.length < 2) return '<p class="muted">Registra al menos dos días para ver la gráfica.</p>';
  const vals = points.map((p) => p.v);
  const min = Math.min.apply(null, vals), max = Math.max.apply(null, vals);
  const range = (max - min) || 1;
  const coords = points.map((p, i) => [
    10 + i * (280 / (points.length - 1)),
    120 - ((p.v - min) / range) * 100
  ]);
  return '<svg class="chart" viewBox="0 0 300 140" role="img" aria-label="Gráfica de evolución">'
    + '<polyline fill="none" stroke="' + color + '" stroke-width="3" points="'
    + coords.map((c) => c[0].toFixed(1) + ',' + c[1].toFixed(1)).join(' ') + '"/>'
    + coords.map((c) => '<circle cx="' + c[0].toFixed(1) + '" cy="' + c[1].toFixed(1) + '" r="4" fill="' + color + '"/>').join('')
    + '<text x="10" y="138" font-size="11" fill="currentColor">' + esc(points[0].label) + '</text>'
    + '<text x="290" y="138" font-size="11" text-anchor="end" fill="currentColor">' + esc(points[points.length - 1].label) + '</text></svg>';
}
function progresoView() {
  const wPts = S.weights.slice(-30).map((w) => ({ v: w.kg, label: fmtDate(w.date) }));
  const actDates = Object.keys(S.activity).sort().slice(-14);
  const sPts = actDates.map((d) => ({ v: S.activity[d].steps || 0, label: fmtDate(d) }));
  const lw = latestWeight(); const first = S.weights[0];
  let h = '<h1>Tu progreso</h1>';
  h += '<div class="card"><h2>Peso</h2>'
    + (lw ? '<p style="font-size:1.3rem"><strong>' + lw.kg + ' kg</strong> <span class="muted small">' + fmtDate(lw.date) + '</span></p>'
      + (first && first !== lw ? '<p class="muted">Desde el inicio (' + first.kg + ' kg): <strong>' + (lw.kg - first.kg > 0 ? '+' : '') + round1(lw.kg - first.kg) + ' kg</strong></p>' : '')
      + (lw.fatPct ? '<p class="muted small">Grasa ' + lw.fatPct + '%' + (lw.muscleKg ? ' · músculo ' + lw.muscleKg + ' kg' : '') + (lw.waterPct ? ' · agua ' + lw.waterPct + '%' : '') + ' (aproximado)</p>' : '')
      : '<p class="muted">Aún no hay pesos registrados.</p>')
    + chartSVG(wPts, 'var(--accent)')
    + '<button class="btn btn-primary btn-block" id="addWeight2" type="button" style="margin-top:10px">+ Registrar peso / composición</button></div>';
  h += '<div class="card"><h2>Pasos y kilómetros</h2>' + chartSVG(sPts, '#2b7bbb')
    + (actDates.length ? '<table><tr><th>Día</th><th>Pasos</th><th>Km</th></tr>'
      + actDates.slice().reverse().slice(0, 7).map((d) => '<tr><td>' + fmtDate(d) + '</td><td>'
        + (S.activity[d].steps || 0).toLocaleString('es-ES') + '</td><td>' + round1(S.activity[d].km || 0) + '</td></tr>').join('')
      + '</table>' : '<p class="muted">Apunta tus pasos desde Hoy con el botón + Pasos.</p>')
    + '</div>';
  h += '<div class="card"><h2>Entrenamientos guardados</h2>'
    + (S.sessions.length ? S.sessions.slice().reverse().slice(0, 10).map((s) =>
        '<p><strong>' + fmtDate(s.date) + '</strong> · ' + esc(s.title) + ' · ' + s.sets.length + ' series</p>').join('')
      : '<p class="muted">Cuando termines una sesión guiada aparecerá aquí.</p>')
    + '</div>';
  h += '<div class="card"><h2>🎯 Mis metas</h2>'
    + S.goals.map((g, i) => '<div class="checkrow"><input type="checkbox" data-goal="' + i + '" ' + (g.done ? 'checked' : '') + '>'
      + '<label style="' + (g.done ? 'text-decoration:line-through;color:var(--muted)' : '') + '">' + esc(g.text) + '</label>'
      + '<button class="btn btn-ghost" data-goaldel="' + i + '" type="button" aria-label="Borrar meta">🗑</button></div>').join('')
    + '<div class="row" style="margin-top:10px"><input id="goalText" placeholder="Ej.: caminar 8.000 pasos al día">'
    + '<button class="btn btn-primary" id="goalAdd" type="button" style="flex:0 0 auto">Añadir</button></div></div>';
  return h;
}
function bindProgreso() {
  const aw = $('#addWeight2'); if (aw) aw.onclick = quickWeight;
  $$('[data-goal]').forEach((c) => c.onchange = () => { S.goals[+c.dataset.goal].done = c.checked; save(); render(); });
  $$('[data-goaldel]').forEach((b) => b.onclick = () => { S.goals.splice(+b.dataset.goaldel, 1); save(); render(); });
  const ga = $('#goalAdd'); if (ga) ga.onclick = () => {
    const t = $('#goalText').value.trim(); if (!t) return;
    S.goals.push({ text: t, done: false }); save(); render();
  };
}

/* ---------------- Salud: tensión, medicación, revisiones, dispositivos ---------------- */
function bpClass(sys, dia) {
  if (sys >= 180 || dia >= 110) return { label: 'Muy alta: busca atención médica hoy', cls: 'warn' };
  if (sys >= 140 || dia >= 90) return { label: 'Alta', cls: 'amber' };
  if (sys >= 130 || dia >= 85) return { label: 'Algo alta', cls: 'amber' };
  if (sys < 90 || dia < 60) return { label: 'Baja', cls: 'amber' };
  return { label: 'En rango habitual', cls: '' };
}
function bpAvg7() {
  const from = addDays(todayISO(), -6);
  const rows = S.bp.filter((r) => r.date >= from);
  if (!rows.length) return null;
  return {
    sys: Math.round(rows.reduce((a, r) => a + r.sys, 0) / rows.length),
    dia: Math.round(rows.reduce((a, r) => a + r.dia, 0) / rows.length),
    n: rows.length
  };
}
function checkupsForAge() {
  const p = S.profile; const age = p ? p.age : 40; const female = p && p.sex === 'mujer';
  const list = [
    ['Tensión arterial', 'Control periódico en casa o farmacia; si sale alta varias veces, coméntalo con tu médico.'],
    ['Analítica general', 'Glucosa, colesterol y función renal/hepática según criterio médico, normalmente cada 1–3 años en adultos.'],
    ['Revisión dental y vista', 'Dentista cada 6–12 meses; vista según edad y síntomas.'],
    ['Vacunas', 'Revisa tu calendario vacunal con tu centro de salud (gripe anual si te corresponde, tétanos, etc.).']
  ];
  if (age >= 45) list.push(['Diabetes (glucosa/HbA1c)', 'A partir de los 45, o antes con sobrepeso o antecedentes, suele recomendarse cribado.']);
  if (age >= 50) list.push(['Cáncer de colon', 'En España suele ofrecerse cribado (sangre oculta en heces) entre los 50 y 69 años. Pregunta en tu centro de salud.']);
  if (age >= 40 && !female) list.push(['Próstata', 'A partir de los 50 (antes con antecedentes familiares) coméntalo con tu médico; la decisión del PSA es individual.']);
  if (female) {
    list.push(['Citología / VPH', 'Cribado de cuello de útero según el programa de tu comunidad autónoma.']);
    if (age >= 50) list.push(['Mamografía', 'En España suele ofrecerse entre los 50 y 69 años cada 2 años.']);
    if (age >= 45) list.push(['Salud ósea', 'Con la menopausia conviene hablar de calcio, vitamina D y, si procede, densitometría.']);
  }
  if (age >= 65) list.push(['Revisión integral 65+', 'Audición, equilibrio, memoria, medicación y riesgo de caídas con tu médico de familia.']);
  return list;
}
function saludView() {
  const avg = bpAvg7();
  let h = '<h1>Salud</h1>';
  /* Tensión arterial */
  h += '<div class="card"><h2>🩺 Tensión arterial</h2>'
    + '<p class="muted small">Con tu Beurer BM 28: siéntate, reposa 5 minutos, mídete y apunta las cifras. Puedes adjuntar una foto de la pantalla para mirarla mientras escribes; en esta versión la foto <strong>no se lee automáticamente</strong> ni se guarda.</p>'
    + '<label>Foto de la pantalla (opcional)</label><input type="file" id="bpPhoto" accept="image/*" capture="environment">'
    + '<div id="bpPhotoSlot"></div>'
    + '<div class="row"><div><label>Sistólica (la alta)</label><input id="bpSys" type="number" min="60" max="260" inputmode="numeric"></div>'
    + '<div><label>Diastólica (la baja)</label><input id="bpDia" type="number" min="30" max="160" inputmode="numeric"></div>'
    + '<div><label>Pulso</label><input id="bpPulse" type="number" min="30" max="220" inputmode="numeric"></div></div>'
    + '<button class="btn btn-primary btn-block btn-big" id="bpSave" type="button" style="margin-top:12px">Confirmar y guardar medición</button>';
  if (avg) h += '<p style="margin-top:12px">Media de los últimos 7 días: <strong>' + avg.sys + '/' + avg.dia + ' mmHg</strong> (' + avg.n + ' mediciones). '
    + '<span class="muted small">En casa, una media de 135/85 o más se considera alta de forma orientativa.</span></p>';
  if (S.bp.length) {
    h += '<table><tr><th>Fecha</th><th>Cifras</th><th>Pulso</th><th></th></tr>'
      + S.bp.slice().reverse().slice(0, 10).map((r) => {
        const idx = S.bp.indexOf(r);
        return '<tr><td>' + fmtDate(r.date) + '</td><td><strong>' + r.sys + '/' + r.dia + '</strong><br><span class="muted small">'
          + bpClass(r.sys, r.dia).label + '</span></td><td>' + (r.pulse || '—') + '</td>'
          + '<td><button class="btn btn-ghost" data-bpdel="' + idx + '" type="button" aria-label="Borrar medición">🗑</button></td></tr>';
      }).join('') + '</table>';
  } else h += '<p class="muted">Aún no hay mediciones guardadas.</p>';
  h += '</div>';
  /* Medicación */
  h += '<div class="card"><h2>💊 Medicación recetada diaria</h2>'
    + '<p class="muted small">La app solo te recuerda lo recetado: nunca cambies la dosis ni suspendas un medicamento por tu cuenta. Ante un olvido o una duda, mira el prospecto o pregunta a tu médico o farmacéutico.</p>';
  if (!S.meds.length) h += '<p class="muted">No has añadido ningún medicamento.</p>';
  S.meds.forEach((m) => {
    const adh = medAdherence(m);
    h += '<div class="checkrow" style="align-items:flex-start"><div style="flex:1">'
      + '<strong>' + esc(m.name) + '</strong> ' + esc(m.dose || '')
      + '<div class="muted small">Horas: ' + (m.times || []).join(', ') + (m.withFood ? ' · con comida' : '')
      + (m.stock != null ? ' · quedan ' + m.stock + ' pastillas' : '')
      + (adh != null ? ' · cumplimiento 30 días: ' + adh + '%' : '') + '</div>'
      + (m.notes ? '<div class="muted small">' + esc(m.notes) + '</div>' : '')
      + '</div><button class="btn btn-ghost" data-meddel="' + m.id + '" type="button" aria-label="Borrar medicamento">🗑</button></div>';
  });
  h += '<details><summary>➕ Añadir medicamento</summary>'
    + '<label>Nombre</label><input id="medName" placeholder="Ej.: Enalapril">'
    + '<label>Dosis</label><input id="medDose" placeholder="Ej.: 10 mg, 1 comprimido">'
    + '<label>Horas de toma (separadas por comas)</label><input id="medTimes" placeholder="Ej.: 08:00, 21:00">'
    + '<div class="row"><div><label>Pastillas que quedan (opcional)</label><input id="medStock" type="number" min="0"></div>'
    + '<div><label>Fecha de fin (si la hay)</label><input id="medEnd" type="date"></div></div>'
    + '<div class="checkrow"><input type="checkbox" id="medFood"><label for="medFood">Tomar con comida</label></div>'
    + '<label>Notas del médico (opcional)</label><input id="medNotes">'
    + '<button class="btn btn-primary btn-block" id="medAdd" type="button" style="margin-top:10px">Guardar medicamento</button></details></div>';
  /* Recordatorios */
  h += '<div class="card"><h2>🔔 Recordatorios en la app</h2>'
    + '<p class="muted small">En esta versión web los avisos se ven al abrir la app. Las notificaciones con la app cerrada llegarán con la versión Android nativa.</p>'
    + [['workout','Día de entrenamiento'],['weigh','Pesarse'],['bp','Medirse la tensión'],['meds','Medicación'],['cycle','Calendario menstrual (si está activo)']]
      .map(([k, l]) => '<div class="checkrow"><input type="checkbox" data-rem="' + k + '" ' + (S.reminders[k] ? 'checked' : '') + '><label>' + l + '</label></div>').join('')
    + '</div>';
  /* Revisiones por edad */
  h += '<div class="card"><h2>📋 Revisiones orientativas según tu edad</h2>'
    + checkupsForAge().map(([t, d]) => '<p><strong>' + esc(t) + '.</strong> <span class="muted">' + esc(d) + '</span></p>').join('')
    + '<p class="muted small">Orientación general para España; tu médico decide qué te corresponde según tu historia.</p></div>';
  /* Dispositivos */
  h += devicesCard();
  /* Ciclo opt-in */
  if (S.profile && S.profile.sex === 'mujer') {
    h += '<div class="card"><h2>🌹 Calendario menstrual</h2>'
      + (S.cycle.enabled
        ? '<p>Está activado. Lo tienes en la pestaña <strong>Ciclo</strong>.</p>'
          + '<button class="btn btn-block" id="cycleOff" type="button">Ocultar calendario</button>'
        : '<p class="muted">Solo aparece si tú lo activas. Tus datos se quedan en tu móvil.</p>'
          + '<button class="btn btn-primary btn-block btn-big" id="cycleOn" type="button">Activar calendario menstrual</button>')
      + '</div>';
  }
  h += dataCard();
  return h;
}
function devicesCard() {
  const dev = (icon, name, via, data, status) =>
    '<div class="checkrow" style="align-items:flex-start"><div style="flex:1"><strong>' + icon + ' ' + esc(name) + '</strong>'
    + '<div class="muted small">Conexión: ' + esc(via) + '<br>Aporta: ' + esc(data) + '</div></div>'
    + '<span class="chip">' + esc(status) + '</span></div>';
  return '<div class="card"><h2>⌚ Dispositivos</h2>'
    + '<p class="muted small">Esta versión instalable aún no se conecta directamente por Bluetooth: apunta los datos a mano y la conexión automática llegará con la versión Android nativa. Modelos previstos:</p>'
    + dev('⌚', 'Samsung Galaxy Watch / Galaxy Fit3', 'Samsung Health → Health Connect', 'pasos, km, sueño, pulso y entrenamientos', 'Pendiente')
    + dev('❤️', 'Polar H10 (banda de pecho)', 'Bluetooth estándar', 'frecuencia cardíaca precisa entrenando', 'Pendiente')
    + dev('🩺', 'Beurer BM 54', 'Bluetooth estándar de presión arterial', 'tensión y pulso automáticos', 'Pendiente')
    + dev('🩺', 'Beurer BM 28 (el tuyo)', 'Sin Bluetooth: foto de la pantalla + confirmar cifras', 'tensión y pulso', 'Manual')
    + dev('⚖️', 'Medisana BS 444 Connect (recomendada)', 'Bluetooth directo', 'peso y composición corporal', 'Pendiente')
    + dev('⚖️', 'Alternativas: Xiaomi Mi Body Composition Scale 2 · Beurer BF 700', 'Bluetooth directo', 'peso y composición corporal', 'Pendiente')
    + '<p class="muted small">⚠ La Xiaomi S400 no es Bluetooth directo limpio: exige registro en Mi Home y una clave, por eso no se recomienda para este uso.</p></div>';
}
function medAdherence(m) {
  const from = addDays(todayISO(), -29);
  let expected = 0, done = 0;
  for (let i = 0; i < 30; i++) {
    const d = addDays(from, i);
    if (m.start && d < m.start) continue;
    if (m.end && d > m.end) continue;
    (m.times || []).forEach((t) => {
      if (d === todayISO() && t > new Date().toTimeString().slice(0, 5)) return;
      expected += 1;
      if (S.medLogs[m.id + '|' + d + '|' + t]) done += 1;
    });
  }
  return expected ? Math.round(done / expected * 100) : null;
}
function toggleMed(medId, time, checked) {
  const key = medId + '|' + todayISO() + '|' + time;
  const med = S.meds.find((m) => m.id === medId);
  if (checked && !S.medLogs[key]) {
    S.medLogs[key] = true;
    if (med && med.stock != null) med.stock = Math.max(0, med.stock - 1);
  } else if (!checked && S.medLogs[key]) {
    delete S.medLogs[key];
    if (med && med.stock != null) med.stock += 1;
  }
  save(); render();
  if (checked) toast('Toma registrada ✅');
}
function bindSalud() {
  const photo = $('#bpPhoto');
  if (photo) photo.onchange = () => {
    const file = photo.files[0]; if (!file) return;
    if (bpPhotoURL) URL.revokeObjectURL(bpPhotoURL);
    bpPhotoURL = URL.createObjectURL(file);
    $('#bpPhotoSlot').innerHTML = '<img class="photo-preview" src="' + bpPhotoURL + '" alt="Foto de la pantalla del tensiómetro">'
      + '<p class="muted small">Mira la foto y escribe las cifras abajo. La foto no se guarda.</p>';
  };
  const bs = $('#bpSave'); if (bs) bs.onclick = () => {
    const sys = num($('#bpSys').value), dia = num($('#bpDia').value), pulse = num($('#bpPulse').value);
    if (sys == null || dia == null) return toast('Escribe sistólica y diastólica');
    if (sys <= dia) return toast('Revisa las cifras: la sistólica debe ser mayor');
    const entry = { date: todayISO(), sys: Math.round(sys), dia: Math.round(dia) };
    if (pulse != null) entry.pulse = Math.round(pulse);
    S.bp.push(entry); save(); render();
    const cls = bpClass(entry.sys, entry.dia);
    toast(entry.sys + '/' + entry.dia + ' guardado · ' + cls.label);
  };
  $$('[data-bpdel]').forEach((b) => b.onclick = () => { S.bp.splice(+b.dataset.bpdel, 1); save(); render(); });
  const ma = $('#medAdd'); if (ma) ma.onclick = () => {
    const name = $('#medName').value.trim(); if (!name) return toast('Escribe el nombre del medicamento');
    const times = $('#medTimes').value.split(',').map((t) => t.trim()).filter((t) => /^\d{1,2}:\d{2}$/.test(t))
      .map((t) => t.padStart(5, '0'));
    if (!times.length) return toast('Escribe al menos una hora, ej.: 08:00');
    S.meds.push({
      id: 'm' + Date.now(), name, dose: $('#medDose').value.trim(), times,
      withFood: $('#medFood').checked, stock: num($('#medStock').value),
      start: todayISO(), end: $('#medEnd').value || null, notes: $('#medNotes').value.trim()
    });
    save(); render(); toast('Medicamento guardado');
  };
  $$('[data-meddel]').forEach((b) => b.onclick = () => {
    if (confirm('¿Borrar este medicamento y su historial de tomas?')) {
      S.meds = S.meds.filter((m) => m.id !== b.dataset.meddel); save(); render();
    }
  });
  $$('[data-rem]').forEach((c) => c.onchange = () => { S.reminders[c.dataset.rem] = c.checked; save(); });
  const on = $('#cycleOn'); if (on) on.onclick = () => { S.cycle.enabled = true; save(); view = 'ciclo'; render(); };
  const off = $('#cycleOff'); if (off) off.onclick = () => { S.cycle.enabled = false; save(); render(); toast('Calendario oculto'); };
  bindDataCard();
}

/* ---------------- Calendario menstrual (solo si ella lo activa) ---------------- */
function cycleInfo() {
  const periods = S.cycle.periods.slice().sort();
  if (!periods.length) return null;
  let len = S.cycle.cycleLen || 28;
  if (periods.length >= 2) {
    const gaps = [];
    for (let i = 1; i < periods.length; i++) gaps.push(diffDays(periods[i - 1], periods[i]));
    const valid = gaps.filter((g) => g >= 15 && g <= 60);
    if (valid.length) len = Math.round(valid.reduce((a, b) => a + b, 0) / valid.length);
  }
  const last = periods[periods.length - 1];
  let next = addDays(last, len);
  while (diffDays(next, todayISO()) > len) next = addDays(next, len);
  const ovulation = addDays(next, -14);
  return {
    periods, len, last, next, ovulation,
    fertileFrom: addDays(ovulation, -5), fertileTo: addDays(ovulation, 1),
    maxFrom: addDays(ovulation, -1), maxTo: ovulation,
    delay: diffDays(next, todayISO())
  };
}
function cycleDayKind(iso) {
  const info = cycleInfo(); if (!info) return '';
  const pLen = S.cycle.periodLen || 5;
  for (const start of info.periods) {
    if (iso >= start && iso < addDays(start, pLen)) return 'period';
  }
  if (iso >= info.next && iso < addDays(info.next, pLen)) return 'predicted';
  if (iso >= info.maxFrom && iso <= info.maxTo) return 'max';
  if (iso >= info.fertileFrom && iso <= info.fertileTo) return 'fertile';
  return 'lower';
}
function cycleTodayAlert() {
  if (!S.profile || S.profile.sex !== 'mujer' || !S.cycle.enabled || !S.reminders.cycle) return null;
  const info = cycleInfo(); if (!info) return null;
  const t = todayISO();
  if (info.delay >= 1) return { cls: 'amber', title: '🌹 Posible retraso de ' + info.delay + ' día(s)',
    text: 'Tu regla se esperaba el ' + fmtDate(info.next) + '. Un retraso puede tener muchas causas (estrés, cambios de ciclo, embarazo…). Si hay posibilidad de embarazo, hazte un test y, si el retraso sigue, consulta con tu médico.' };
  const kind = cycleDayKind(t);
  if (kind === 'max') return { cls: 'warn', title: '⚠ Hoy: máxima probabilidad estimada de embarazo',
    text: 'Según tu ciclo registrado, hoy estás en los días de mayor probabilidad. Es una estimación: no es un método anticonceptivo.' };
  if (kind === 'fertile') return { cls: 'amber', title: '🌼 Hoy: día fértil estimado',
    text: 'Ventana fértil estimada del ' + fmtDate(info.fertileFrom) + ' al ' + fmtDate(info.fertileTo) + '. Estimación según tu ciclo, no un método anticonceptivo.' };
  if (kind === 'period') return { cls: '', title: '🌹 Estás con la regla', text: 'Cuídate: descanso, calor local si te alivia y ejercicio suave si te apetece.' };
  return null;
}
function cycleAgeNote() {
  const age = S.profile ? S.profile.age : 30;
  if (age < 18) return 'En la adolescencia el ciclo puede ser irregular los primeros años; las estimaciones son menos fiables. Ante dudas, habla con un profesional sanitario.';
  if (age >= 55) return 'A tu edad lo habitual es estar en menopausia (12 meses sin regla). Si vuelve a haber sangrado, consúltalo con tu médico. Puedes ocultar o borrar este calendario cuando quieras.';
  if (age >= 45) return 'En la perimenopausia el ciclo se vuelve irregular y las estimaciones de fertilidad son poco fiables. Sigue habiendo posibilidad de embarazo hasta la menopausia confirmada.';
  if (age >= 40) return 'A partir de los 40 el ciclo puede empezar a variar; toma las estimaciones con más cautela.';
  return 'Las estimaciones se calculan con tus reglas registradas; cuanto más regulares sean, más se acercan, pero nunca son seguras al 100%.';
}
function cicloView() {
  const info = cycleInfo();
  const now = new Date(); const year = now.getFullYear(), month = now.getMonth();
  const firstDow = (new Date(year, month, 1).getDay() + 6) % 7;
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  let cal = '<div class="cal">' + ['L','M','X','J','V','S','D'].map((d) => '<div class="dow">' + d + '</div>').join('');
  for (let i = 0; i < firstDow; i++) cal += '<div></div>';
  for (let d = 1; d <= daysInMonth; d++) {
    const iso = year + '-' + String(month + 1).padStart(2, '0') + '-' + String(d).padStart(2, '0');
    cal += '<div class="day ' + cycleDayKind(iso) + (iso === todayISO() ? ' today' : '') + '">' + d + '</div>';
  }
  cal += '</div>';
  let h = '<h1>🌹 Tu ciclo</h1>';
  const alert = cycleTodayAlert();
  if (alert) h += '<div class="card ' + alert.cls + '"><strong>' + alert.title + '</strong><p>' + alert.text + '</p></div>';
  h += '<div class="card"><h2>' + now.toLocaleDateString('es-ES', { month: 'long', year: 'numeric' }) + '</h2>' + cal
    + '<div class="legend"><span class="lg-period">Regla</span><span class="lg-predicted">Regla prevista</span>'
    + '<span class="lg-fertile">Días fértiles</span><span class="lg-max">Máxima probabilidad</span>'
    + '<span class="lg-lower">Menor probabilidad (nunca cero)</span></div></div>';
  if (info) {
    h += '<div class="card"><h2>Estimaciones</h2>'
      + '<p>Última regla: <strong>' + fmtDate(info.last) + '</strong> · ciclo medio: <strong>' + info.len + ' días</strong></p>'
      + '<p>Próxima regla prevista: <strong>' + fmtDate(info.next) + '</strong>'
      + (info.delay >= 1 ? ' <span class="chip" style="background:var(--amber-soft);color:var(--amber)">retraso de ' + info.delay + ' día(s)</span>' : '') + '</p>'
      + '<p>Días fértiles estimados: <strong>' + fmtDate(info.fertileFrom) + ' – ' + fmtDate(info.fertileTo) + '</strong></p>'
      + '<p>⚠ Máxima probabilidad estimada: <strong>' + fmtDate(info.maxFrom) + ' – ' + fmtDate(info.maxTo) + '</strong></p>'
      + '<p class="muted small">El resto de días la probabilidad es menor, pero <strong>nunca cero</strong>. Este calendario no es un método anticonceptivo ni sustituye una prueba de embarazo o una consulta médica.</p></div>';
  } else {
    h += '<div class="card"><p>Registra el primer día de tu última regla y la app estimará tu ventana fértil, los días de máxima y menor probabilidad y posibles retrasos.</p></div>';
  }
  h += '<div class="card"><h2>Registrar regla</h2>'
    + '<label>Primer día de la regla</label><input type="date" id="periodDate" value="' + todayISO() + '">'
    + '<div class="row"><div><label>Duración habitual (días)</label><input type="number" id="periodLen" min="1" max="10" value="' + (S.cycle.periodLen || 5) + '"></div>'
    + '<div><label>Ciclo habitual (días)</label><input type="number" id="cycleLen" min="15" max="60" value="' + (S.cycle.cycleLen || 28) + '"></div></div>'
    + '<button class="btn btn-primary btn-block btn-big" id="periodAdd" type="button" style="margin-top:12px">Guardar regla</button>'
    + (S.cycle.periods.length ? '<h3>Reglas registradas</h3>' + S.cycle.periods.slice().sort().reverse().map((d) =>
        '<div class="checkrow"><label>' + fmtDate(d) + '</label><button class="btn btn-ghost" data-perioddel="' + d + '" type="button" aria-label="Borrar registro">🗑</button></div>').join('') : '')
    + '</div>';
  h += '<div class="card amber"><strong>Según tu edad:</strong> ' + cycleAgeNote() + '</div>';
  h += '<div class="card"><button class="btn btn-block" id="cycleHide" type="button">Ocultar calendario</button>'
    + '<button class="btn btn-danger btn-block" id="cycleWipe" type="button" style="margin-top:10px">Borrar mis datos del ciclo</button></div>';
  return h;
}
function bindCiclo() {
  const add = $('#periodAdd'); if (add) add.onclick = () => {
    const d = $('#periodDate').value; if (!d) return toast('Elige la fecha');
    S.cycle.periodLen = num($('#periodLen').value) || 5;
    S.cycle.cycleLen = num($('#cycleLen').value) || 28;
    if (!S.cycle.periods.includes(d)) S.cycle.periods.push(d);
    S.cycle.periods.sort(); save(); render(); toast('Regla registrada 🌹');
  };
  $$('[data-perioddel]').forEach((b) => b.onclick = () => {
    S.cycle.periods = S.cycle.periods.filter((d) => d !== b.dataset.perioddel); save(); render();
  });
  const hide = $('#cycleHide'); if (hide) hide.onclick = () => { S.cycle.enabled = false; save(); view = 'salud'; render(); };
  const wipe = $('#cycleWipe'); if (wipe) wipe.onclick = () => {
    if (confirm('¿Borrar todos los datos de tu ciclo?')) {
      S.cycle = { enabled: false, periods: [], cycleLen: 28, periodLen: 5 };
      save(); view = 'salud'; render(); toast('Datos del ciclo borrados');
    }
  };
}

/* ---------------- Ayuda ---------------- */
function openHelp() {
  const sec = (t, body) => '<details><summary>' + t + '</summary><p>' + body + '</p></details>';
  openModal('<h2>❓ Ayuda</h2><p class="muted">Guía sencilla de tu app. Tus datos se guardan solo en este móvil.</p>'
    + sec('1. Tu perfil', 'En <strong>Perfil</strong> pones tu nombre, edad, altura, peso, actividad, experiencia, días, material y objetivo. Con eso la app calcula tu entrenamiento, tus pesos para empezar y tu comida orientativa. Si eliges «Mujer», la app cambia a aspecto rosa 🌹, el maniquí es mujer y los pesos se adaptan.')
    + sec('2. Pantalla Hoy', 'Ves tus 3 prioridades: pasos, peso y proteína. Con los botones grandes apuntas <strong>+ Pasos</strong>, <strong>+ Peso</strong> o empiezas a <strong>Entrenar</strong>. Ahí también marcas tu medicación del día.')
    + sec('3. Entrenamiento y maniquí', 'En <strong>Plan</strong> tienes tus días según tu material. Toca un ejercicio y verás el maniquí animado a pantalla completa, con cuatro ángulos (de lado, diagonal, de frente y de arriba), pausa, series × repeticiones, descanso y el <strong>peso para empezar en kg</strong> (en total o por mancuerna). No es tu máximo: empieza por el extremo bajo.')
    + sec('4. Sesión guiada', 'Pulsa «Empezar sesión guiada», escribe los kg y repeticiones reales y marca cada serie como «Hecha»: el temporizador de descanso arranca solo y avisa con sonido y vibración si tu móvil lo permite. Si un ejercicio duele o te falta material, cámbialo con el botón de cambiar.')
    + sec('5. Dieta', 'En Plan → Dieta: apunta proteína y agua con un toque, escribe tus gustos y alergias, mira el menú semanal, cambia comidas y usa la lista de la compra.')
    + sec('6. Progreso', 'Gráficas de peso y pasos, tus entrenamientos guardados y tus metas. Pésate a la misma hora, mejor por la mañana.')
    + sec('7. Tensión arterial', 'En <strong>Salud</strong>: con tu Beurer BM 28, mídete tras 5 minutos de reposo, adjunta si quieres una foto de la pantalla para mirarla y escribe las cifras confirmándolas. En esta versión la foto no se lee sola ni se guarda. Verás tu historial y la media de 7 días.')
    + sec('8. Medicación', 'Añade cada medicamento recetado con su dosis y horas. Marca la toma con un toque en Hoy; la app lleva tu cumplimiento y te avisa si quedan pocas pastillas. Nunca cambies una dosis por tu cuenta.')
    + sec('9. Calendario menstrual', 'Solo aparece si la mujer lo activa en Salud. Registra el primer día de cada regla y verás días fértiles, aviso ⚠ de máxima probabilidad, días de menor probabilidad (nunca cero) y aviso de retraso. No es un método anticonceptivo.')
    + sec('10. Dispositivos', 'Reloj Samsung, banda Polar H10, tensiómetros Beurer y báscula Medisana están previstos en la sección de dispositivos de Salud. Esta versión web aún no se conecta por Bluetooth: apunta los datos a mano hasta la versión Android nativa.')
    + sec('11. Copia de seguridad y médico', 'En Perfil o Salud puedes exportar una copia JSON, importarla en otro móvil e imprimir el resumen para tu médico. Haz copia de vez en cuando: si borras la app, los datos se van con ella.')
    + sec('12. Instalar la app', 'En Chrome Android, abre el menú ⋮ y toca «Instalar app» o «Añadir a pantalla de inicio». Quedará como una app más y funcionará sin conexión.')
    + '<p class="muted small">Esta app orienta sobre hábitos saludables; no diagnostica ni sustituye a tu médico.</p>'
    + '<p class="muted small">Creado por <strong>ELDOMTECS INNOVACIONES Y MUSE</strong> · ' + APP_VERSION + '</p>'
    + '<button class="btn btn-primary btn-block" id="helpClose" type="button">Cerrar ayuda</button>');
  $('#helpClose').onclick = closeModal;
}

/* ---------------- Resumen para el médico (imprimible) ---------------- */
function printSummary() {
  const p = S.profile || {}; const lw = latestWeight(); const avg = bpAvg7();
  const w = window.open('', '_blank');
  if (!w) { toast('Permite las ventanas emergentes para ver el resumen'); return; }
  const rows = (items) => items.map(([a, b]) => '<tr><td><strong>' + esc(a) + '</strong></td><td>' + esc(b) + '</td></tr>').join('');
  const actDates = Object.keys(S.activity).sort().slice(-7);
  w.document.write('<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><title>Resumen para el médico</title>'
    + '<style>body{font-family:system-ui,sans-serif;margin:28px;color:#17302a}table{width:100%;border-collapse:collapse;margin:10px 0}'
    + 'td,th{border-bottom:1px solid #ccc;padding:7px;text-align:left}h1{font-size:22px}h2{font-size:17px;margin-top:22px}'
    + '.muted{color:#666;font-size:13px}</style></head><body>'
    + '<h1>Resumen de salud — ' + esc(p.name || 'Sin nombre') + '</h1>'
    + '<p class="muted">Generado el ' + fmtDate(todayISO()) + ' con la app de ELDOMTECS INNOVACIONES Y MUSE. Datos registrados por el propio paciente; no es un diagnóstico.</p>'
    + '<h2>Perfil</h2><table>' + rows([
      ['Edad / sexo', (p.age || '—') + ' años / ' + (p.sex || '—')],
      ['Altura / peso', (p.heightCm || '—') + ' cm / ' + (lw ? lw.kg + ' kg (' + fmtDate(lw.date) + ')' : '—')],
      ['Cintura', p.waistCm ? p.waistCm + ' cm' : '—'],
      ['Objetivo', p.goal || '—']
    ]) + '</table>'
    + '<h2>Tensión arterial</h2>'
    + (avg ? '<p>Media últimos 7 días: <strong>' + avg.sys + '/' + avg.dia + ' mmHg</strong> (' + avg.n + ' mediciones)</p>' : '<p>Sin mediciones recientes.</p>')
    + (S.bp.length ? '<table><tr><th>Fecha</th><th>Cifras</th><th>Pulso</th></tr>'
      + S.bp.slice().reverse().slice(0, 15).map((r) => '<tr><td>' + fmtDate(r.date) + '</td><td>' + r.sys + '/' + r.dia + '</td><td>' + (r.pulse || '—') + '</td></tr>').join('') + '</table>' : '')
    + '<h2>Medicación recetada</h2>'
    + (S.meds.length ? '<table><tr><th>Medicamento</th><th>Dosis</th><th>Horas</th><th>Cumplimiento 30 días</th></tr>'
      + S.meds.map((m) => '<tr><td>' + esc(m.name) + '</td><td>' + esc(m.dose || '') + '</td><td>' + (m.times || []).join(', ')
        + '</td><td>' + (medAdherence(m) == null ? '—' : medAdherence(m) + '%') + '</td></tr>').join('') + '</table>'
      : '<p>Sin medicación registrada.</p>')
    + '<h2>Actividad y entrenamiento</h2>'
    + (actDates.length ? '<table><tr><th>Día</th><th>Pasos</th><th>Km</th></tr>'
      + actDates.map((d) => '<tr><td>' + fmtDate(d) + '</td><td>' + (S.activity[d].steps || 0) + '</td><td>' + round1(S.activity[d].km || 0) + '</td></tr>').join('') + '</table>'
      : '<p>Sin actividad registrada.</p>')
    + '<p>Sesiones de entrenamiento guardadas: ' + S.sessions.length + '</p>'
    + '<p class="muted">Creado por ELDOMTECS INNOVACIONES Y MUSE · ' + APP_VERSION + '</p>'
    + '<script>window.onload=function(){window.print()}<\/script></body></html>');
  w.document.close();
}

/* ---------------- Modal, navegación y arranque ---------------- */
function openModal(html, cls) {
  $('#modalRoot').innerHTML = '<div class="modal-back" id="modalBack"><div class="modal' + (cls ? ' ' + cls : '') + '" role="dialog" aria-modal="true">' + html + '</div></div>';
  $('#modalBack').addEventListener('click', (e) => { if (e.target.id === 'modalBack') closeModal(); });
}
function closeModal() { $('#modalRoot').innerHTML = ''; }
function applyTheme() {
  const female = S.profile && S.profile.sex === 'mujer';
  document.body.classList.toggle('female', !!female);
  document.body.classList.toggle('big', !!(S.profile && S.profile.bigText));
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', female ? '#c2437e' : '#0e7c66');
  $('#brandSub').textContent = female ? 'Tu plan personal 🌹' : 'Tu plan personal';
}
function tabs() {
  const t = [['hoy','🏠','Hoy'],['plan','🏋️','Plan'],['progreso','📈','Progreso'],['salud','🩺','Salud']];
  if (S.profile && S.profile.sex === 'mujer' && S.cycle.enabled) t.push(['ciclo','🌹','Ciclo']);
  t.push(['perfil','👤','Perfil']);
  return t;
}
function render() {
  applyTheme();
  if (!S.profile && view !== 'perfil') view = 'perfil';
  if (view === 'ciclo' && !(S.profile && S.profile.sex === 'mujer' && S.cycle.enabled)) view = 'salud';
  const app = $('#app');
  if (view === 'perfil') { app.innerHTML = profileView(); bindProfile(); }
  else if (view === 'hoy') { app.innerHTML = hoyView(); bindHoy(); }
  else if (view === 'plan') {
    app.innerHTML = planView();
    $$('[data-plantab]').forEach((b) => b.onclick = () => { planTab = b.dataset.plantab; render(); });
    if (planTab === 'dieta') bindDiet();
    else {
      bindExerciseRows();
      $$('[data-session]').forEach((b) => b.onclick = () => startSession(planDays()[+b.dataset.session]));
    }
  }
  else if (view === 'sesion') { app.innerHTML = sessionView(); bindSession(); }
  else if (view === 'progreso') { app.innerHTML = progresoView(); bindProgreso(); }
  else if (view === 'salud') { app.innerHTML = saludView(); bindSalud(); }
  else if (view === 'ciclo') { app.innerHTML = cicloView(); bindCiclo(); }
  $('#tabbar').innerHTML = tabs().map(([id, ico, label]) =>
    '<button type="button" data-tab="' + id + '" class="' + (view === id || (view === 'sesion' && id === 'plan') ? 'active' : '') + '">'
    + '<span class="ico">' + ico + '</span>' + label + '</button>').join('');
  $$('#tabbar [data-tab]').forEach((b) => b.onclick = () => { view = b.dataset.tab; render(); window.scrollTo(0, 0); });
}
$('#helpBtn').addEventListener('click', openHelp);
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch(() => { /* sin conexión o file://: la app sigue funcionando */ });
  });
}
render();
