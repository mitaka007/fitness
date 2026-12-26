'use strict';
/* ELDOMTECS Salud y Forma Física — PWA local-first
   Creado por ELDOMTECS INNOVACIONES Y MUSE. Versión 22.
   Los datos se guardan solo en este dispositivo (localStorage). */
const LS_KEY = 'eldomtecs_salud_v1';
const APP_VERSION = 'Versión 22';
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
    goals: [],
    photos: { everyDays: 14, lastDate: null },  // fotos de progreso: imágenes en IndexedDB, solo en el móvil
    trainer: { enabled: false, voice: false, checkins: {}, history: [], nextAdjust: 0, pace: 'normal',
      strict: { enabled: false, open: '07:00', close: '21:00', slips: [] } }
  };
}
const esObjeto = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
/* Rellena lo que falte con los valores por defecto sin pisar datos válidos:
   si una sección viene incompleta o con tipo equivocado, se completa. */
function fusionar(def, dato) {
  if (def === null) return esObjeto(dato) ? dato : null;
  if (Array.isArray(def)) return Array.isArray(dato) ? dato : def;
  if (esObjeto(def)) {
    if (!esObjeto(dato)) return def;
    const out = {};
    Object.keys(def).forEach((k) => { out[k] = fusionar(def[k], dato[k]); });
    Object.keys(dato).forEach((k) => { if (!(k in out)) out[k] = dato[k]; });
    return out;
  }
  return (typeof dato === typeof def) ? dato : def;
}
function normalizarEstado(dato) { return fusionar(defaultState(), esObjeto(dato) ? dato : {}); }
let S = load();
function load() {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (!raw) return defaultState();
    return normalizarEstado(JSON.parse(raw));
  } catch (e) { return defaultState(); }
}
function save() { try { localStorage.setItem(LS_KEY, JSON.stringify(S)); } catch (e) { toast('No se pudo guardar en este dispositivo'); } }

let view = 'hoy';
let planTab = 'entreno';
let session = null;      // sesión guiada en curso
let restTimer = null;    // {end, interval, paused, remaining}
let repCount = null;     // cuenta de repeticiones narrada {timer,n,target,unidad,i,j}
let bpPhotoURL = null;   // solo en memoria, no se guarda la foto
let wakeLock = null;     // pantalla encendida durante la sesión guiada
async function pedirWakeLock() {
  try {
    if (!('wakeLock' in navigator) || wakeLock) return;
    wakeLock = await navigator.wakeLock.request('screen');
    wakeLock.addEventListener('release', () => { wakeLock = null; });
  } catch (e) { wakeLock = null; /* sin soporte o denegado: la sesión sigue igual */ }
}
function soltarWakeLock() {
  try { if (wakeLock) wakeLock.release(); } catch (e) {}
  wakeLock = null;
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  if (session) pedirWakeLock();           // el sistema lo suelta al bloquear
  if (restTimer && !restTimer.paused) tickRest();  // recalcular al volver
});

function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('show'), 2600);
}

/* ---------------- Ejercicios y pesos ----------------
   factor = fracción del peso de referencia (IMC 22 según altura).
   Pesos conservadores para empezar, nunca el máximo. */
const EXERCISES = {
  gimnasio: [
    {id:'press-banca', name:'Press de banca con barra', muscle:'Pecho, hombros y tríceps', type:'push', sets:3, reps:'8-12', rest:90, factor:0.45, unit:'total', how:'Túmbate en el banco con los pies firmes en el suelo, baja la barra a la parte media del pecho con control y empuja hacia arriba sin rebotar. Usa los seguros del rack o pide ayuda.'},
    {id:'jalon', name:'Jalón al pecho en polea', muscle:'Espalda y bíceps', type:'pull', sets:3, reps:'10-12', rest:75, factor:0.40, unit:'total', how:'Siéntate, agarra la barra ancha y tira hacia la parte alta del pecho juntando los omóplatos.'},
    {id:'sentadilla', name:'Sentadilla con barra o en multipower', muscle:'Piernas y glúteos', type:'squat', sets:3, reps:'8-10', rest:120, factor:0.55, unit:'total', how:'Pies a la anchura de los hombros, baja como si te sentaras solo hasta donde mantengas la espalda recta y los talones en el suelo, y sube empujando con todo el pie.'},
    {id:'peso-muerto-rumano', name:'Peso muerto rumano con barra', muscle:'Femoral, glúteos y espalda baja', type:'hinge', sets:3, reps:'8-10', rest:120, factor:0.55, unit:'total', how:'Cadera hacia atrás con la espalda recta y la barra pegada a las piernas; nota el estiramiento trasero.'},
    {id:'press-hombro', name:'Press de hombros con mancuernas', muscle:'Hombros', type:'push', sets:3, reps:'8-12', rest:75, factor:0.14, unit:'mancuerna', how:'Sentado o de pie, empuja las mancuernas hacia arriba sin arquear la espalda.'},
    {id:'remo-maquina', name:'Remo en máquina o polea baja', muscle:'Espalda', type:'pull', sets:3, reps:'10-12', rest:75, factor:0.40, unit:'total', how:'Tira del agarre hacia el abdomen con el pecho abierto y sin balancearte.'},
    {id:'prensa', name:'Prensa de piernas', muscle:'Piernas', type:'leg', sets:3, reps:'10-12', rest:90, factor:0.90, unit:'total', how:'Empuja la plataforma sin bloquear las rodillas al final y baja con control.'},
    {id:'curl-biceps', name:'Curl de bíceps con mancuernas', muscle:'Bíceps', type:'pull', sets:2, reps:'10-15', rest:60, factor:0.09, unit:'mancuerna', how:'Codos pegados al cuerpo, sube y baja despacio sin balancear el tronco.'},
    {id:'plancha', name:'Plancha abdominal', muscle:'Abdomen y zona media', type:'core', sets:3, reps:'20-40 seg', rest:60, factor:0, unit:'corporal', how:'La animación pasa de rodillas apoyadas a la plancha completa: antebrazos en el suelo, codos bajo los hombros y cuerpo en línea recta. Mantén la posición final respirando.'}
  ],
  casa: [
    {id:'press-suelo', name:'Press con mancuernas en el suelo', muscle:'Pecho, hombros y tríceps', type:'push', sets:3, reps:'8-12', rest:90, factor:0.15, unit:'mancuerna', how:'Túmbate en el suelo con las rodillas flexionadas, baja hasta tocar con los codos y empuja.'},
    {id:'remo-mancuerna', name:'Remo con mancuerna a una mano', muscle:'Espalda y bíceps', type:'pull', sets:3, reps:'10-12 por lado', rest:75, factor:0.18, unit:'mancuerna', how:'Apoya una rodilla y una mano en una silla; tira de la mancuerna hacia la cadera.'},
    {id:'sentadilla-goblet', name:'Sentadilla goblet con mancuerna', muscle:'Piernas y glúteos', type:'squat', sets:3, reps:'8-12', rest:90, factor:0.22, unit:'total', how:'Sujeta una mancuerna junto al pecho, baja como si te sentaras y sube empujando con los pies.'},
    {id:'peso-muerto-manc', name:'Peso muerto rumano con mancuernas', muscle:'Femoral y glúteos', type:'hinge', sets:3, reps:'8-12', rest:90, factor:0.18, unit:'mancuerna', how:'Cadera hacia atrás, espalda recta y mancuernas pegadas a las piernas.'},
    {id:'press-hombro-casa', name:'Press de hombros con mancuernas', muscle:'Hombros', type:'push', sets:3, reps:'8-12', rest:75, factor:0.11, unit:'mancuerna', how:'De pie o sentado, empuja hacia arriba sin arquear la espalda.'},
    {id:'zancadas', name:'Zancadas con mancuernas', muscle:'Piernas y glúteos', type:'leg', sets:3, reps:'8-10 por pierna', rest:90, factor:0.11, unit:'mancuerna', how:'Da un paso largo, baja recto y vuelve empujando con la pierna delantera.'},
    {id:'curl-casa', name:'Curl de bíceps con mancuernas', muscle:'Bíceps', type:'pull', sets:2, reps:'10-15', rest:60, factor:0.08, unit:'mancuerna', how:'Codos pegados al cuerpo, movimiento lento y controlado.'},
    {id:'plancha-casa', name:'Plancha abdominal', muscle:'Abdomen y zona media', type:'core', sets:3, reps:'20-40 seg', rest:60, factor:0, unit:'corporal', how:'La animación pasa de rodillas apoyadas a la plancha completa: cuerpo en línea recta y abdomen apretado. Mantén la posición final con respiración tranquila.'}
  ],
  sin: [
    {id:'flexiones', name:'Flexiones (pared, mesa o suelo)', muscle:'Pecho, hombros y tríceps', type:'push', sets:3, reps:'6-15', rest:75, factor:0, unit:'corporal', how:'Elige la altura que te permita bajar con control manteniendo el cuerpo recto.'},
    {id:'sentadilla-silla', name:'Sentadilla a una silla', muscle:'Piernas y glúteos', type:'squat', sets:3, reps:'10-15', rest:75, factor:0, unit:'corporal', how:'Toca la silla con los glúteos sin sentarte del todo y vuelve a subir.'},
    {id:'puente', name:'Puente de glúteos', muscle:'Glúteos y femoral', type:'hinge', sets:3, reps:'12-15', rest:60, factor:0, unit:'corporal', how:'Túmbate boca arriba, empuja con los talones y aprieta los glúteos arriba 1 segundo.'},
    {id:'remo-mesa', name:'Remo bajo una mesa firme', muscle:'Espalda y bíceps', type:'pull', sets:3, reps:'8-12', rest:75, factor:0, unit:'corporal', how:'Bajo una mesa sólida, tira del pecho hacia el borde con el cuerpo recto. Si no es segura, sáltalo.'},
    {id:'zancada-sin', name:'Zancadas sin peso', muscle:'Piernas y glúteos', type:'leg', sets:3, reps:'8-10 por pierna', rest:75, factor:0, unit:'corporal', how:'Paso largo, baja recto y vuelve. Agárrate a una pared si pierdes el equilibrio.'},
    {id:'plancha-sin', name:'Plancha abdominal', muscle:'Abdomen y zona media', type:'core', sets:3, reps:'20-40 seg', rest:60, factor:0, unit:'corporal', how:'La animación pasa de rodillas apoyadas a la plancha completa: antebrazos en el suelo y cuerpo en línea recta, sin hundir la cadera. Mantén la posición final.'}
  ]
};
/* Claves técnicas cortas por ejercicio (seguridad para principiantes).
   Los ejercicios repetidos entre listas comparten claves. */
const TECH_CUES = {
  'press-banca': ['Omóplatos juntos y pegados al banco; pies firmes en el suelo.', 'La barra baja a la parte media del pecho, nunca al cuello.', 'Codos a unos 45–60° del tronco, no abiertos en cruz.', 'Sin rebotar; si entrenas solo, usa los seguros del rack.'],
  'press-suelo': ['Espalda y cabeza apoyadas en el suelo todo el tiempo.', 'Codos a unos 45–60° del tronco, no abiertos en cruz.', 'Baja hasta tocar suave con los codos, sin golpear.', 'Muñecas rectas, mancuernas sobre el pecho.'],
  'press-hombro': ['Abdomen y glúteos apretados: no arquees la zona lumbar.', 'Empieza a la altura de los hombros, codos algo adelantados.', 'Sube sin encoger los hombros hacia las orejas.', 'Si te duele el hombro, reduce el peso o el recorrido.'],
  'jalon': ['La barra va a la parte alta del pecho, nunca tras la nuca.', 'Pecho abierto y tronco casi vertical, sin balancearte.', 'Tira con los codos hacia abajo y junta los omóplatos.', 'Sube despacio sin dejar que el peso te levante del asiento.'],
  'remo-maquina': ['Espalda recta y pecho abierto; no redondees al estirar.', 'Tira hacia el abdomen juntando los omóplatos.', 'Rodillas algo flexionadas, pies bien apoyados.', 'Sin balancear el tronco para mover el peso.'],
  'remo-mancuerna': ['Espalda plana, en línea con la cabeza; mira al suelo.', 'Rodilla y mano bien apoyadas en una silla firme.', 'Tira de la mancuerna hacia la cadera, codo pegado al cuerpo.', 'No gires el tronco al subir el peso.'],
  'remo-mesa': ['Comprueba antes que la mesa es sólida y no se mueve ni se vuelca.', 'Cuerpo en línea recta, sin hundir ni levantar la cadera.', 'Tira del pecho hacia el borde juntando los omóplatos.', 'Cuanto más vertical estés, más fácil; empieza así.'],
  'curl-biceps': ['Codos pegados a los costados, sin adelantarlos.', 'Tronco quieto: nada de balancearte para subir el peso.', 'Muñecas rectas y bajada lenta y controlada.', 'No bloquees del todo el codo abajo si te molesta.'],
  'sentadilla': ['Rodillas en línea con los pies, sin que se metan hacia dentro.', 'Talones siempre en el suelo; empuja con todo el pie.', 'Espalda recta y pecho abierto; baja solo hasta donde controles.', 'Usa los seguros del rack y empieza con poco peso.'],
  'sentadilla-goblet': ['Mancuerna pegada al pecho y codos apuntando abajo.', 'Rodillas en línea con los pies, sin meterse hacia dentro.', 'Talones en el suelo y espalda recta.', 'Baja solo hasta donde mantengas la postura.'],
  'sentadilla-silla': ['Silla firme contra la pared para que no se deslice.', 'Rodillas en línea con los pies y talones en el suelo.', 'Toca la silla con los glúteos sin desplomarte.', 'Empuja con todo el pie para subir, sin tirar de rodillas.'],
  'peso-muerto-rumano': ['Espalda recta todo el tiempo; si se redondea, has bajado demasiado.', 'Cadera hacia atrás, rodillas solo algo flexionadas.', 'La carga pegada a las piernas; cabeza en línea con la espalda.', 'Baja hasta notar el estiramiento trasero, sin forzar.'],
  'prensa': ['Espalda y glúteos pegados al respaldo; no redondees abajo.', 'Rodillas en línea con los pies, sin meterse hacia dentro.', 'No bloquees las rodillas al estirar del todo.', 'Pies completos en la plataforma, sin levantar talones.'],
  'zancadas': ['Tronco recto y mirada al frente.', 'Rodilla delantera en línea con el pie, sin meterse hacia dentro.', 'Baja recto, sin que la rodilla trasera golpee el suelo.', 'Empuja con el pie delantero completo para volver.'],
  'flexiones': ['Cuerpo en línea recta de la cabeza a los talones.', 'Manos bajo los hombros; codos a unos 45° del tronco.', 'Cuello neutro: mira al suelo, un poco por delante.', 'Si pierdes la línea, apoya las rodillas o sube las manos a una mesa.'],
  'puente': ['Empuja con los talones y aprieta los glúteos arriba.', 'No arquees la zona lumbar al final del movimiento.', 'Rodillas en línea con los pies, sin abrirse ni cerrarse.', 'Baja despacio, vértebra a vértebra no hace falta: con control.'],
  'plancha': ['Cuerpo en línea recta, sin hundir ni levantar la cadera.', 'Codos bajo los hombros y cuello neutro, mirando al suelo.', 'Abdomen y glúteos apretados, respirando con normalidad.', 'Mantén la posición final; para en cuanto pierdas la postura.']
};
TECH_CUES['press-hombro-casa'] = TECH_CUES['press-hombro'];
TECH_CUES['peso-muerto-manc'] = TECH_CUES['peso-muerto-rumano'];
TECH_CUES['curl-casa'] = TECH_CUES['curl-biceps'];
TECH_CUES['zancada-sin'] = TECH_CUES['zancadas'];
TECH_CUES['plancha-casa'] = TECH_CUES['plancha'];
TECH_CUES['plancha-sin'] = TECH_CUES['plancha'];
const STOP_WARNING = 'Para el ejercicio si notas dolor agudo o articular, mareo, falta de aire, palpitaciones o dolor en el pecho. El cansancio muscular es normal; el dolor no.';
const SAFETY_LEGAL = 'Aviso de seguridad: esta app es orientativa y no sustituye a un profesional sanitario ni a un entrenador personal. No es un producto sanitario: no diagnostica, no trata, no cura y no previene ninguna enfermedad. Antes de empezar, consulta a tu médico si tienes alguna enfermedad, lesión, dolor, estás embarazada o tomas medicación. El maniquí es un esquema simplificado, no un vídeo real: si una postura te duele o no la entiendes, no la fuerces y pide consejo profesional. Entrenas bajo tu propia responsabilidad, con pesos prudentes y progresión gradual.';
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

/* ---------------- Entrenador personal gobernado por Muse ----------------
   Lógica diseñada por Muse dentro de la app: no es Muse en directo ni
   supervisión médica. Ajusta la sesión del día según un mini chequeo
   (sueño, energía, agujetas/dolor) y según cómo fue la sesión anterior.
   Seguridad primero: dolor agudo/articular = descanso recomendado. */
const TRAINER_SIGN = 'Entrenador personal · gobernado por Muse';
function trainerDecision(checkin, nextAdjust) {
  const estricto = strictOn() ? ' Y recuerda: modo estricto, cocina y lista de prohibidos sin negociar.' : '';
  const c = checkin || {};
  if (c.pain === 'agudo') {
    return { intensity: 'descanso', setsDelta: 0, weightFactor: 0,
      message: 'Hoy toca descanso o movilidad suave. Con dolor agudo o articular no se entrena: si el dolor sigue o empeora, consulta a un profesional sanitario.' };
  }
  let score = 0;
  if (c.sleep === 'mal') score -= 2; else if (c.sleep === 'bien') score += 1;
  if (c.energy === 'baja') score -= 2; else if (c.energy === 'alta') score += 1;
  if (c.pain === 'agujetas') score -= 1;
  score += Math.max(-1, Math.min(1, nextAdjust || 0));
  if (score <= -2) return { intensity: 'suave', setsDelta: -1, weightFactor: 0.85,
    message: 'Hoy sesión suave: una serie menos por ejercicio y pesos algo más ligeros. Moverte sí, castigarte no.' + estricto };
  if (score >= 2) return { intensity: 'fuerte', setsDelta: 0, weightFactor: 1.05,
    message: 'Vienes bien: hoy apretamos un poco, pesos un 5 % más altos sin pasar de tu rango prudente. Técnica perfecta o no cuenta.' + estricto };
  return { intensity: 'normal', setsDelta: 0, weightFactor: 1,
    message: 'Sesión normal, como está en el plan. Calienta 5 minutos y a por ella.' + estricto };
}
function trainerToday() {
  const t = S.trainer || {};
  return (t.checkins || {})[todayISO()] || null;
}
/* Voz del móvil con textos de Muse: no es vídeo real ni Muse en directo.
   Cada locución cancela la anterior para que nunca se solapen dos voces. */
function speakRaw(text, rate) {
  try {
    if (!('speechSynthesis' in window)) return false;
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'es-ES'; u.rate = rate || 0.95;
    const voz = (window.speechSynthesis.getVoices() || []).find((v) => /^es/i.test(v.lang));
    if (voz) u.voice = voz;
    window.speechSynthesis.speak(u);
    return true;
  } catch (e) { return false; }
}
function trainerSpeak(text) {
  if (!S.trainer || !S.trainer.voice) return false;
  return speakRaw(text);
}
function stopSpeech() {
  stopRepCount();
  try { if ('speechSynthesis' in window) window.speechSynthesis.cancel(); } catch (e) {}
}
/* Narración de un ejercicio: nombre, series × repeticiones, peso y clave técnica. */
function narrationText(e, item) {
  const w = startWeight(e);
  const cue = (TECH_CUES[e.id] || [])[0] || '';
  const nSets = item ? item.sets.length : e.sets;
  const kg = item && item.sets[0] && item.sets[0].kg !== '' && item.sets[0].kg != null ? item.sets[0].kg : null;
  let peso;
  if (kg != null) peso = 'Peso de hoy: ' + String(kg).replace('.', ',') + ' kilos' + (e.unit === 'mancuerna' ? ' por mancuerna' : '') + '.';
  else if (w) peso = 'Peso para empezar: entre ' + w.lo + ' y ' + w.hi + ' kilos ' + w.unit + '. Empieza por el extremo bajo.';
  else peso = 'Con tu peso corporal.';
  return e.name + '. ' + nSets + ' series de ' + e.reps + ' repeticiones. ' + peso
    + ' Descanso de ' + e.rest + ' segundos entre series. ' + e.how
    + (cue ? ' Clave de técnica: ' + cue : '');
}
function narrateExercise(e, item) { return trainerSpeak(narrationText(e, item)); }
/* Objetivo de la cuenta: extremo alto del rango; en plancha, segundos del extremo bajo. */
function repTarget(e) {
  const nums = String(e.reps).match(/\d+/g);
  if (!nums) return { n: 10, unidad: 'repeticiones' };
  if (/seg/.test(e.reps)) return { n: parseInt(nums[0], 10), unidad: 'segundos' };
  return { n: parseInt(nums[nums.length - 1], 10), unidad: 'repeticiones' };
}
const PACE_MS = { lento: 4000, normal: 3000, rapido: 2000 };
function drawRepCount() {
  const slot = $('#countSlot'); if (!slot) return;
  if (!repCount) { slot.innerHTML = ''; return; }
  slot.innerHTML = '<div class="card accent"><strong>🎙 Muse cuenta: ' + repCount.n + ' de ' + repCount.target + ' ' + repCount.unidad + '</strong>'
    + '<div class="row" style="margin-top:8px"><button class="btn" id="countStop" type="button">⏹ Parar la cuenta</button>'
    + '<button class="btn btn-primary" id="countDone" type="button">✅ Serie hecha</button></div></div>';
  $('#countStop').onclick = () => { stopSpeech(); drawRepCount(); toast('Cuenta parada'); };
  $('#countDone').onclick = () => {
    const i = repCount.i, j = repCount.j; stopSpeech();
    const b = document.querySelector('[data-done="' + i + '-' + j + '"]');
    if (b && session && !session.items[i].sets[j].done) b.click(); else drawRepCount();
  };
}
function stopRepCount() { if (repCount) { clearInterval(repCount.timer); repCount = null; } }
/* Cuenta en voz alta con ritmo ajustable; en pantalla siempre se ve el número. */
function startRepCount(i, j) {
  const item = session.items[i]; const e = findExercise(item.exId);
  const t = repTarget(e);
  stopSpeech();
  repCount = { n: 0, target: t.n, unidad: t.unidad, i: i, j: j, timer: null };
  const pace = PACE_MS[(S.trainer && S.trainer.pace) || 'normal'] || 3000;
  const step = () => {
    if (!repCount) return;
    repCount.n += 1;
    drawRepCount();
    if (repCount.n >= repCount.target) {
      const unidad = repCount.unidad; stopRepCount(); drawRepCount();
      trainerSpeak('¡' + t.n + '! Serie completada: ' + t.n + ' ' + unidad + '. Marca la serie como hecha y descansa.');
      toast('✅ Serie completada: ' + t.n + ' ' + unidad);
      return;
    }
    trainerSpeak(String(repCount.n));
  };
  trainerSpeak('Cuenta conmigo: ' + t.n + ' ' + t.unidad + '. Empieza…');
  drawRepCount();
  repCount.timer = setInterval(step, t.unidad === 'segundos' ? 1000 : pace);
}
function trainerCard() {
  const t = S.trainer || { enabled: false, voice: false };
  const hoy = trainerToday();
  let h = '<div class="card accent trainer-card"><h2>🧠 ' + TRAINER_SIGN + '</h2>';
  if (!t.enabled) {
    h += '<p>Actívalo y cada día de entreno te haré un mini chequeo (sueño, energía y agujetas) para ajustar la sesión: suave, normal o fuerte. Durante la sesión te acompaño con mensajes y, si quieres, con voz.</p>'
      + '<p class="muted small">Es lógica diseñada por Muse dentro de la app, no Muse en directo ni supervisión médica.</p>';
  } else {
    h += '<p>Estoy al mando de tu sesión. ' + (hoy
      ? 'Chequeo de hoy hecho: sesión <strong>' + esc(hoy.intensity) + '</strong>.'
      : 'Al empezar la sesión guiada te haré el mini chequeo de hoy.') + '</p>';
  }
  h += '<div class="checkrow"><input type="checkbox" id="trainerOn" ' + (t.enabled ? 'checked' : '') + '>'
    + '<label for="trainerOn"><strong>Modo entrenador personal</strong></label></div>'
    + '<div class="checkrow"><input type="checkbox" id="trainerVoice" ' + (t.voice ? 'checked' : '') + '>'
    + '<label for="trainerVoice">Voz del entrenador: narra cada ejercicio y cuenta tus repeticiones (si tu navegador la soporta)</label></div>'
    + '<div class="checkrow"><label for="trainerPace">Ritmo de la cuenta</label>'
    + '<select id="trainerPace">'
    + [['lento','Lento (4 s)'],['normal','Normal (3 s)'],['rapido','Rápido (2 s)']].map(([v,l]) => '<option value="' + v + '"' + ((t.pace || 'normal') === v ? ' selected' : '') + '>' + l + '</option>').join('')
    + '</select></div>'
    + '</div>';
  return h;
}
function bindTrainerCard() {
  const on = $('#trainerOn');
  if (on) on.onchange = () => {
    S.trainer.enabled = on.checked; save(); render();
    toast(on.checked ? '🧠 Entrenador activado. ¡A entrenar!' : 'Entrenador desactivado');
    if (on.checked) trainerSpeak('Entrenador personal activado. Al empezar la sesión te haré el chequeo de hoy.');
  };
  const voz = $('#trainerVoice');
  if (voz) voz.onchange = () => {
    S.trainer.voice = voz.checked; save();
    if (voz.checked) {
      if (!('speechSynthesis' in window)) toast('Tu navegador no soporta voz; los mensajes seguirán en pantalla');
      else trainerSpeak('Voz del entrenador activada.');
    } else stopSpeech();
  };
  const ritmo = $('#trainerPace');
  if (ritmo) ritmo.onchange = () => { S.trainer.pace = ritmo.value; save(); toast('Ritmo de cuenta: ' + ritmo.options[ritmo.selectedIndex].text); };
}
function trainerCheckin(day, onReady) {
  const sel = { sleep: 'regular', energy: 'normal', pain: 'ninguno' };
  const grupo = (campo, titulo, opciones) => '<h3>' + titulo + '</h3><div class="checkin-row" data-campo="' + campo + '">'
    + opciones.map(([v, l]) => '<button class="btn checkin-btn' + (sel[campo] === v ? ' btn-primary' : '') + '" data-valor="' + v + '" type="button">' + l + '</button>').join('')
    + '</div>';
  openModal('<h2>🧠 ' + TRAINER_SIGN + '</h2>'
    + '<p>Mini chequeo antes de entrenar. Sé sincero: con esto ajusto tu sesión de hoy.</p>'
    + grupo('sleep', '¿Cómo dormiste anoche?', [['mal', '😴 Mal'], ['regular', '😐 Regular'], ['bien', '😀 Bien']])
    + grupo('energy', '¿Cómo está tu energía?', [['baja', '🪫 Baja'], ['normal', '🔋 Normal'], ['alta', '⚡ Alta']])
    + grupo('pain', '¿Agujetas o dolor?', [['ninguno', '✅ Nada'], ['agujetas', '💪 Agujetas'], ['agudo', '⚠️ Dolor agudo/articular']])
    + '<button class="btn btn-primary btn-block btn-big" id="checkinGo" type="button" style="margin-top:14px">Empezar con mi entrenador</button>'
    + '<button class="btn btn-block" id="checkinCancel" type="button" style="margin-top:10px">Ahora no</button>');
  $$('.checkin-row').forEach((row) => {
    $$('.checkin-btn', row).forEach((b) => b.onclick = () => {
      sel[row.dataset.campo] = b.dataset.valor;
      $$('.checkin-btn', row).forEach((x) => x.classList.toggle('btn-primary', x === b));
    });
  });
  $('#checkinCancel').onclick = closeModal;
  $('#checkinGo').onclick = () => {
    const decision = trainerDecision(sel, S.trainer.nextAdjust);
    S.trainer.checkins[todayISO()] = { sleep: sel.sleep, energy: sel.energy, pain: sel.pain, intensity: decision.intensity };
    save();
    if (decision.intensity === 'descanso') {
      S.trainer.history.push({ date: todayISO(), title: day.title, intensity: 'descanso', setsDone: 0, setsTotal: 0 });
      S.trainer.nextAdjust = -1; save();
      openModal('<h2>🧠 Tu entrenador dice: descanso</h2><p>' + esc(decision.message) + '</p>'
        + '<p>Camina suave, movilidad sin dolor y duerme bien. Mañana lo revisamos.</p>'
        + '<button class="btn btn-primary btn-block btn-big" id="restOk" type="button">Entendido, hoy descanso</button>'
        + '<button class="btn btn-block" id="restSoft" type="button" style="margin-top:10px">Aun así, sesión muy suave bajo mi responsabilidad</button>');
      trainerSpeak('Hoy toca descanso. ' + decision.message);
      $('#restOk').onclick = () => { closeModal(); render(); };
      $('#restSoft').onclick = () => {
        closeModal();
        onReady({ intensity: 'suave', setsDelta: -1, weightFactor: 0.7,
          message: 'Sesión muy suave bajo tu responsabilidad. Si el dolor aumenta, paras. Sin discusión.' }, sel);
      };
      return;
    }
    closeModal();
    trainerSpeak(decision.message);
    onReady(decision, sel);
  };
}
function trainerSessionMessage() {
  if (!session || !session.trainer) return '';
  const total = session.items.reduce((a, it) => a + it.sets.length, 0);
  const done = session.items.reduce((a, it) => a + it.sets.filter((s) => s.done).length, 0);
  const actual = session.items.find((it) => it.sets.some((s) => !s.done));
  if (!actual) return 'Todo marcado. Termina y guarda la sesión: te dejo el resumen.';
  const e = findExercise(actual.exId);
  const cue = (TECH_CUES[e.id] || [])[0] || '';
  if (done === 0) return session.trainer.message + ' Empezamos con ' + e.name + '. ' + cue;
  const quedan = total - done;
  return 'Bien hecho: ' + done + ' de ' + total + ' series. Siguiente: ' + e.name + '. ' + cue
    + (quedan <= 2 ? ' Ya casi está, no aflojes la técnica.' : '');
}
function trainerSummary(doneSets, totalSets) {
  const ratio = totalSets ? doneSets / totalSets : 0;
  const pain = session && session.trainer && session.trainer.checkin ? session.trainer.checkin.pain : 'ninguno';
  let nextAdjust = 0, consejo;
  if (pain === 'agudo' || ratio < 0.6) {
    nextAdjust = -1;
    consejo = 'La próxima sesión bajaremos un punto. Recuperar también es entrenar.';
  } else if (ratio >= 0.9) {
    nextAdjust = 1;
    consejo = 'Completaste casi todo sin dolor: la próxima, si duermes y vienes bien, progresamos un poco.';
  } else {
    consejo = 'Sesión cumplida a medias, sin drama: la próxima mantenemos el nivel hasta completarla.';
  }
  const hace7 = addDays(todayISO(), -6);
  const semana = S.sessions.filter((s) => s.date >= hace7).length;
  const cp = caloriesProtein();
  return { ratio, nextAdjust, semana,
    texto: 'Hiciste ' + doneSets + ' de ' + totalSets + ' series (' + Math.round(ratio * 100) + ' %). '
      + 'Esta semana llevas ' + semana + ' sesión(es) guardada(s). ' + consejo,
    manana: 'Para mañana: camina tus pasos, apunta a ' + (cp ? cp.protein + ' g de proteína' : 'tu proteína objetivo')
      + ' y duerme bien: el músculo se construye descansando.'
      + (strictOn() ? ' Modo estricto: ' + kitchenStatus().label + ' Prohibidos sin negociar.' : '')
      + ' ' + motivaDelDia()
      + ' Báscula: ' + scaleComment() + ' Reloj: ' + watchComment() };
}


/* ---------------- Comentarios de Muse: báscula y reloj ----------------
   Interpretación orientativa con tono de entrenador: tendencias y consejos
   prácticos, sin diagnosticar. Hoy los datos se apuntan a mano; en la app
   Android llegarán de la báscula y de Health Connect. */
function weightNear(daysAgo) {
  if (!S.weights.length) return null;
  const target = addDays(todayISO(), -daysAgo);
  let best = null;
  S.weights.forEach((w) => { if (w.date <= target && (!best || w.date > best.date)) best = w; });
  return best || (S.weights[0].date < todayISO() ? S.weights[0] : null);
}
const fmtMiles = (n) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
function fmtDelta(d, unit) { return (d > 0 ? '+' : '') + String(round1(d)).replace('.', ',') + ' ' + unit; }
function scaleComment() {
  const lw = latestWeight();
  if (!lw) return 'Aún no tengo pesajes tuyos. Pésate por la mañana, descalzo y en el mismo sitio, apúntalo aquí y empezaré a comentarte la tendencia.';
  const goal = S.profile ? S.profile.goal : 'grasa-musculo';
  const parts = ['Último pesaje: ' + String(lw.kg).replace('.', ',') + ' kg (' + fmtDate(lw.date) + ').'];
  [[7, '7 días'], [30, '30 días']].forEach(([d, label]) => {
    const ref = weightNear(d);
    if (ref && ref.date !== lw.date) parts.push('En ' + label + ': ' + fmtDelta(lw.kg - ref.kg, 'kg') + '.');
  });
  const ref30 = weightNear(30);
  if (ref30 && ref30.date !== lw.date) {
    if (lw.fatPct != null && ref30.fatPct != null && Math.abs(lw.fatPct - ref30.fatPct) >= 0.3)
      parts.push('Grasa ' + fmtDelta(lw.fatPct - ref30.fatPct, 'puntos') + ' en el mes (orientativo, la báscula doméstica estima).');
    if (lw.muscleKg != null && ref30.muscleKg != null && Math.abs(lw.muscleKg - ref30.muscleKg) >= 0.3)
      parts.push('Músculo ' + fmtDelta(lw.muscleKg - ref30.muscleKg, 'kg') + ' en el mes.');
  }
  const ref7 = weightNear(7);
  const d7 = ref7 && ref7.date !== lw.date ? lw.kg - ref7.kg : null;
  let consejo;
  if (d7 == null) consejo = 'Con dos o tres pesajes por semana podré decirte si la tendencia va donde quieres; un día suelto no significa nada, el agua manda.';
  else if (Math.abs(d7) < 0.3) consejo = goal === 'musculo'
    ? 'Peso estable esta semana: si buscas músculo, come un poco más y progresa en cargas.'
    : 'Peso estable esta semana: si buscas perder grasa, revisa proteína, pasos y sueño antes de recortar más comida.';
  else if (d7 < 0) consejo = d7 < -1
    ? 'Bajas rápido: ojo con perder músculo. Mantén proteína alta y fuerza; si el bajón no era buscado, coméntalo con tu médico.'
    : 'Bajando a buen ritmo. Mantén proteína y entrenamiento de fuerza para que lo que se vaya sea grasa: menos barriga, más energía y mejor circulación.';
  else consejo = goal === 'musculo'
    ? 'Subiendo: si la fuerza también sube, vas bien; vigila que la cintura no se dispare.'
    : 'Subiendo esta semana: puede ser agua o comida de ayer. Mira la tendencia de 30 días y suma pasos antes de preocuparte.';
  return parts.join(' ') + ' ' + consejo;
}
function watchComment() {
  const act = todayActivity();
  const objetivo = stepsGoalToday();
  const parts = [];
  if (act.steps) {
    const pct = Math.round(act.steps / objetivo * 100);
    parts.push('Hoy llevas ' + fmtMiles(act.steps) + ' pasos (' + pct + ' % de tu objetivo de ' + fmtMiles(objetivo) + ')'
      + (act.steps >= objetivo ? ': objetivo cumplido, así se hace.' : ': te faltan ' + fmtMiles(objetivo - act.steps) + ', un paseo después de comer lo arregla.'));
  } else parts.push('Aún no has apuntado los pasos de hoy: míralos en tu Galaxy Watch y apúntalos con + Pasos.');
  const fechas = Object.keys(S.activity).sort().slice(-7);
  if (fechas.length >= 3) {
    const media = Math.round(fechas.reduce((a, d) => a + (S.activity[d].steps || 0), 0) / fechas.length);
    parts.push('Tu media de los últimos ' + fechas.length + ' días apuntados: ' + fmtMiles(media) + ' pasos.');
  }
  const hoy = trainerToday();
  if (hoy) parts.push(hoy.sleep === 'mal' ? 'Dormiste mal anoche: hoy sesión suave y a la cama antes, el músculo se hace durmiendo.'
    : hoy.sleep === 'bien' ? 'Dormiste bien: eso se nota en la fuerza de hoy.'
    : 'Sueño regular anoche: cumple sin castigarte.');
  const bp = S.bp[S.bp.length - 1];
  if (bp && bp.pulse) parts.push('Último pulso apuntado: ' + bp.pulse + ' ppm (' + fmtDate(bp.date) + '), orientativo; la FC del reloj llegará con la app Android.');
  const hace7 = addDays(todayISO(), -6);
  const semana = S.sessions.filter((x) => x.date >= hace7).length;
  parts.push(semana ? 'Entrenamientos esta semana: ' + semana + '. Constancia, eso es lo que funciona.'
    : 'Sin entrenamientos guardados esta semana: hoy es buen día para el primero.');
  return parts.join(' ');
}
function museCommentsCard() {
  return '<div class="card accent"><h2>💬 Comentarios de Muse</h2>'
    + '<p><strong>⚖️ Báscula:</strong> ' + esc(scaleComment()) + '</p>'
    + '<p><strong>⌚ Reloj y actividad:</strong> ' + esc(watchComment()) + '</p>'
    + (strictOn() ? '<p><strong>🚫 Modo estricto:</strong> ' + esc(kitchenStatus().label) + ' Objetivo de pasos de hoy: ' + fmtMiles(stepsGoalToday()) + '.</p>' : '')
    + (motivaLinea() ? '<p><strong>🔥 Ánimo:</strong> ' + esc(motivaLinea()) + '</p>' : '')
    + '<p class="muted small">Comentarios orientativos de tu entrenador Muse, sin diagnosticar. Hoy los datos se apuntan a mano; en la app Android llegarán solos de la báscula y del reloj vía Health Connect.</p></div>';
}


/* ---------------- Modo estricto del entrenador Muse ----------------
   Firme pero seguro: qué no comer, cuándo no comer (ventana de comidas
   editable) y registro de «he pecado» sin culpa ni castigos peligrosos.
   Nada de ayunos extremos ni dietas por debajo de 1200 kcal. */
const STRICT_FORBIDDEN = [
  ['🥤 Bebidas azucaradas y zumos', 'agua, agua con gas y limón, té o café sin azúcar'],
  ['🍺 Alcohol', 'agua con gas, té frío sin azúcar; si hay brindis, un vaso y se acabó'],
  ['🥐 Bollería, galletas y dulces', 'fruta entera o yogur natural con canela'],
  ['🍟 Fritos y rebozados', 'plancha, horno o airfryer con una cucharada de aceite'],
  ['🥓 Embutidos grasos y carnes procesadas', 'pollo, pavo, pescado, huevos o legumbres'],
  ['🍿 Snacks: patatas fritas, nachos, frutos secos salados a puñados', 'un puñado pequeño (30 g) de frutos secos sin sal, o fruta'],
  ['🍬 Azúcar añadido: refrescos, salsas dulces, cereales azucarados', 'edulcorante si lo usas, canela, vainilla; lee la etiqueta'],
  ['🍞 Pan blanco y pasta en exceso', 'pan integral medido (1-2 rebanadas) y verdura llenando medio plato'],
  ['🧀 Quesos grasos y mantequilla a diario', 'queso fresco, yogur griego natural, aceite de oliva medido'],
  ['🍕 Comida rápida y precocinados', 'comida casera del menú semanal de la app']
];
function strictCfg() {
  const t = S.trainer || {};
  return t.strict || { enabled: false, open: '07:00', close: '21:00', slips: [] };
}
function strictOn() { return !!strictCfg().enabled; }
function parseHM(v, def) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(v || ''));
  if (!m) return def;
  const h = Math.min(23, +m[1]), min = Math.min(59, +m[2]);
  return h * 60 + min;
}
function fmtHM(mins) {
  mins = ((mins % 1440) + 1440) % 1440;
  return String(Math.floor(mins / 60)).padStart(2, '0') + ':' + String(mins % 60).padStart(2, '0');
}
function fmtCountdown(mins) {
  mins = Math.max(0, Math.round(mins));
  if (mins < 60) return mins + ' min';
  return Math.floor(mins / 60) + ' h ' + String(mins % 60).padStart(2, '0') + ' min';
}
/* Ventana de comidas: abierta entre open y close (puede cruzar medianoche). */
function kitchenStatus(now) {
  const cfg = strictCfg();
  const open = parseHM(cfg.open, 7 * 60), close = parseHM(cfg.close, 21 * 60);
  const d = now || new Date();
  const cur = d.getHours() * 60 + d.getMinutes();
  let isOpen, minsToChange;
  if (open === close) { isOpen = true; minsToChange = 1440; }
  else if (open < close) {
    isOpen = cur >= open && cur < close;
    minsToChange = isOpen ? close - cur : (cur < open ? open - cur : 1440 - cur + open);
  } else {
    isOpen = cur >= open || cur < close;
    minsToChange = isOpen ? (cur >= open ? 1440 - cur + close : close - cur) : open - cur;
  }
  return { open: isOpen, openAt: fmtHM(open), closeAt: fmtHM(close), minsToChange,
    label: isOpen
      ? '🍽️ Puedes comer (comidas planificadas). La cocina cierra a las ' + fmtHM(close) + ', en ' + fmtCountdown(minsToChange) + '.'
      : '🔒 Cocina cerrada hasta las ' + fmtHM(open) + ' (faltan ' + fmtCountdown(minsToChange) + '). Agua, té sin azúcar y a dormir: nada de picar.' };
}
function slipsOn(dateISO) { return (strictCfg().slips || []).filter((x) => x.date === dateISO); }
/* Ajuste seguro tras un pecado: más pasos, misma proteína. Sin recortes. */
function stepsGoalToday() {
  const base = 8000;
  if (!strictOn()) return base;
  const ayer = slipsOn(addDays(todayISO(), -1)).length;
  return base + Math.min(3000, ayer * 1500);
}
function strictSlipComment(what) {
  const cp = caloriesProtein();
  return 'Registrado: ' + what + '. Sin culpa y sin drama, pero queda apuntado. '
    + 'Hoy no compensas dejando de comer: eso no lo hacemos. Mañana sumas 1.500 pasos extra '
    + 'y cumples tu proteína' + (cp ? ' (' + cp.protein + ' g)' : '') + '. '
    + 'La próxima vez, antes de abrir la nevera, pregúntate: ¿hambre de verdad o aburrimiento?';
}

/* Ánimo del entrenador: bajar kilos, mejorar físico y potencia sexual.
   Honesto: perder grasa abdominal, dormir, fuerza y caminar suelen mejorar
   energía, circulación y libido en general. Sin prometer resultados médicos
   ni tratar disfunción: si hay problemas persistentes, médico. */
const MOTIVA = [
  'Cada kilo de grasa que se va es barriga que deja de estorbar: más aire, más energía y mejor circulación. Eso también se nota en la cama.',
  'Fuerza, pasos y sueño: la receta aburrida que funciona. Un hombre que entrena y duerme bien rinde mejor en todo, también en lo íntimo.',
  'La grasa abdominal baja la testosterona y la energía. Cada semana cumpliendo es un paso para recuperarla, sin pastillas milagro.',
  'No busques motivación, busca constancia: cocina cerrada a tu hora, proteína en el plato y a entrenar. El físico y la potencia vienen detrás.',
  'Caminar después de comer no solo baja la barriga: mejora la circulación. Y la circulación, ya sabes dónde se nota.',
  'Duerme 7-8 horas: de noche se fabrica la testosterona. Trasnochar picando en la cocina es lo contrario de lo que quieres.',
  'Hoy no negocias contigo: entrenas, comes lo planificado y cierras la cocina. Dentro de unas semanas el espejo y tu pareja lo notarán.'
];
function motivaDelDia() {
  const d = new Date();
  const n = Math.floor((d - new Date(d.getFullYear(), 0, 0)) / 86400000);
  return MOTIVA[n % MOTIVA.length];
}
function motivaLinea() {
  return strictOn() || (S.trainer && S.trainer.enabled) ? motivaDelDia() : '';
}
function strictCard() {
  const cfg = strictCfg();
  const goal = S.profile ? S.profile.goal : 'grasa-musculo';
  let h = '<div class="card accent strict-card"><h2>🚫 Modo estricto · entrenador Muse</h2>';
  if (!cfg.enabled) {
    h += '<p>¿Quieres que te lo diga claro? Activa el modo estricto y te diré <strong>qué no puedes comer</strong> '
      + 'y <strong>cuándo no puedes comer</strong>, con la cocina cerrada tras la cena. Firme, sin humillarte '
      + 'y sin locuras: nada de ayunos extremos ni dietas de hambre. Te animaré a bajar kilos, mejorar el físico y la potencia: grasa abdominal fuera, fuerza, pasos y sueño suelen mejorar energía, circulación y libido. Sin promesas médicas: si hay problemas persistentes, médico.</p>';
  } else {
    const st = kitchenStatus();
    const hoy = slipsOn(todayISO());
    const ayer = slipsOn(addDays(todayISO(), -1));
    h += '<p class="strict-status">' + esc(st.label) + '</p>'
      + '<p><strong>🔥 Ánimo de hoy:</strong> ' + esc(motivaDelDia()) + '</p>'
      + '<p>Ventana de comidas: <strong>' + st.openAt + '–' + st.closeAt + '</strong>. Fuera de ahí, cocina cerrada. '
      + 'Dentro, solo comidas planificadas: nada de picar entre horas salvo lo previsto en tu menú. '
      + 'Última comida 2-3 h antes de dormir.</p>'
      + (ayer.length ? '<p><strong>Ajuste de hoy por lo de ayer:</strong> objetivo de pasos ' + fmtMiles(stepsGoalToday())
          + ' y proteína completa. Sin recortar comida.</p>' : '')
      + '<h3>🚫 Qué NO comes' + (goal === 'musculo' ? ' (aunque busques músculo, esto no construye nada)' : ' para perder grasa y ganar músculo') + '</h3>'
      + '<ul class="strict-list">'
      + STRICT_FORBIDDEN.map(([no, si]) => '<li><strong>' + esc(no) + '</strong><br><span class="muted">En su lugar: ' + esc(si) + '.</span></li>').join('')
      + '</ul>'
      + '<p class="muted small">Regla de oro: si no está en tu menú o en la lista de la compra, no entra en casa. '
      + 'Nunca por debajo de 1.200 kcal al día ni ayunos prolongados. Si tomas medicación o tienes una condición, '
      + 'comenta este modo con tu médico antes de seguirlo. Si te mareas, paras y consultas.</p>'
      + (hoy.length ? '<p>Hoy llevas registrado: ' + hoy.map((x) => esc(x.what) + ' (' + esc(x.time) + ')').join(', ')
          + '. Mañana: +1.500 pasos y proteína completa.</p>' : '<p>Hoy, limpio. Así se hace.</p>')
      + '<button class="btn btn-block btn-big" id="strictSlip" type="button">😬 He pecado</button>'
      + '<div class="row" style="margin-top:12px"><div><label for="strictOpen">Cocina abre</label>'
      + '<input id="strictOpen" type="time" value="' + esc(cfg.open) + '"></div>'
      + '<div><label for="strictClose">Cocina cierra</label>'
      + '<input id="strictClose" type="time" value="' + esc(cfg.close) + '"></div></div>'
      + '<button class="btn btn-block" id="strictHours" type="button" style="margin-top:8px">Guardar horarios</button>'
      + '<p class="muted small">Los avisos son dentro de la app al abrirla: en la versión web no hay notificaciones con la app cerrada.</p>';
  }
  h += '<div class="checkrow"><input type="checkbox" id="strictOn" ' + (cfg.enabled ? 'checked' : '') + '>'
    + '<label for="strictOn"><strong>Modo estricto activado</strong> (activa también el entrenador)</label></div></div>';
  return h;
}
let strictReminded = false;
function bindStrictCard() {
  const on = $('#strictOn');
  if (on) on.onchange = () => {
    if (!S.trainer.strict) S.trainer.strict = { enabled: false, open: '07:00', close: '21:00', slips: [] };
    S.trainer.strict.enabled = on.checked;
    if (on.checked) S.trainer.enabled = true;
    save(); render();
    toast(on.checked ? '🚫 Modo estricto activado. Sin excusas, con cabeza.' : 'Modo estricto desactivado');
    if (on.checked) trainerSpeak('Modo estricto activado. ' + kitchenStatus().label);
  };
  const hours = $('#strictHours');
  if (hours) hours.onclick = () => {
    const o = $('#strictOpen').value, c = $('#strictClose').value;
    if (!/^\d{2}:\d{2}$/.test(o) || !/^\d{2}:\d{2}$/.test(c)) return toast('Pon horas válidas, por ejemplo 07:00 y 21:00');
    if (o === c) return toast('La hora de abrir y cerrar no pueden ser la misma');
    S.trainer.strict.open = o; S.trainer.strict.close = c; save(); render();
    toast('Ventana de comidas: ' + o + '–' + c);
  };
  const slip = $('#strictSlip');
  if (slip) slip.onclick = () => {
    const opts = ['Dulce o bollería', 'Alcohol', 'Frito o comida rápida', 'Snack entre horas', 'Comí con la cocina cerrada', 'Otro'];
    openModal('<h2>😬 He pecado</h2><p>Dilo claro, sin culpa. Lo registro y ajustamos mañana con pasos y proteína, nunca dejando de comer.</p>'
      + opts.map((o) => '<button class="btn btn-block" data-slip="' + esc(o) + '" type="button" style="margin:6px 0">' + esc(o) + '</button>').join('')
      + '<button class="btn btn-block btn-ghost" id="slipCancel" type="button">Mejor no, no he pecado</button>');
    $$('[data-slip]').forEach((b) => b.onclick = () => {
      const now = new Date();
      const time = String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0');
      if (!Array.isArray(S.trainer.strict.slips)) S.trainer.strict.slips = [];
      S.trainer.strict.slips.push({ date: todayISO(), time, what: b.dataset.slip });
      save(); render();
      const msg = strictSlipComment(b.dataset.slip);
      openModal('<h2>🧠 Tu entrenador Muse</h2><p>' + esc(msg) + '</p>'
        + '<button class="btn btn-primary btn-block btn-big" id="slipOk" type="button">Entendido</button>');
      trainerSpeak(msg);
      $('#slipOk').onclick = closeModal;
    });
    $('#slipCancel').onclick = closeModal;
  };
  if (strictOn() && !strictReminded) {
    strictReminded = true;
    const st = kitchenStatus();
    if (!st.open) toast(st.label);
  }
}

/* ---------------- Maniquí animado anatómico (SVG + SMIL) ----------------
   Esqueleto 3D sencillo con fotogramas clave por ejercicio: longitudes de
   segmento constantes (brazo, antebrazo, muslo y pierna) y articulaciones
   calculadas por cinemática inversa de dos huesos, de modo que codo y
   rodilla rotan sobre su eje real y pies/manos no deslizan. Las cuatro
   vistas (frente, lado, arriba) son proyecciones de la MISMA
   postura, con sus apoyos: banco/camilla, silla, esterilla, asiento,
   mesa, plataforma y polea. La animación interpola entre fotogramas
   clave muestreados (ida y vuelta en bucle). Sin resaltado muscular; de lado, lado cercano en negro
   y lejano en gris; de frente y de arriba, todo el cuerpo en negro.
   Carga en verde oscuro (rosa oscuro en la versión femenina).
   Pausar usa svg.pauseAnimations(). */
function mannequin(ex, big, angle) {
  const female = S.profile && S.profile.sex === 'mujer';
  angle = angle || 'lado';
  const V = {
    add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
    sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
    mul: (a, k) => [a[0] * k, a[1] * k, a[2] * k],
    dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
    len: (a) => Math.hypot(a[0], a[1], a[2]),
    norm: (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; },
    lerp: (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
  };
  // Longitudes constantes de segmento (unidades del modelo)
  const UA = 15, FA = 14, TH = 21, SH = 21;
  function ik(root, target, l1, l2, pole) {
    let dir = V.sub(target, root); let d = V.len(dir);
    const maxD = l1 + l2 - 0.15, minD = Math.abs(l1 - l2) + 0.5;
    d = Math.max(minD, Math.min(maxD, d)); dir = V.norm(dir);
    const end = V.add(root, V.mul(dir, d));
    const a = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
    const h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
    let pd = V.sub(pole, V.mul(dir, V.dot(pole, dir)));
    if (V.len(pd) < 0.01) pd = [0, 0, 1];
    const joint = V.add(V.add(root, V.mul(dir, a)), V.mul(V.norm(pd), h));
    return [joint, end];
  }
  const proj = (p) => {
    // De frente tumbado se mira desde los pies a lo largo del cuerpo:
    // cabeza al fondo arriba, torso y cadera en medio y piernas en
    // primer plano abajo, en vez de una masa acortada sobre la cabeza.
    if (angle === 'frente' && spec.lying) {
      const k = 0.84 * (0.82 + (p[2] + 36) * 0.0025); // perspectiva suave
      return [50 - p[0] * k, 94 - p[1] * 0.68 - (36 - p[2]) * 0.32];
    }
    if (angle === 'frente') return [50 + p[0] * 0.84, 90 - p[1] * 0.80 - p[2] * 0.14];
    if (angle === 'arriba') return [50 + p[0] * 0.84, 52 + p[2] * 0.84];
    return [50 + p[2] * 0.84, 93 - p[1] * 0.84]; // lado: +z hacia la derecha
  };
  const f1 = (n) => Math.round(n * 10) / 10;
  const pt = (p) => { const q = proj(p); return f1(q[0]) + ' ' + f1(q[1]); };

  /* Fotogramas clave: [x lateral, y altura, z frente(+)/atrás(-)].
     pel=cadera, chest=hombros, head=cabeza, wL/wR=muñecas,
     aL/aR=tobillos, ePole/kPole=dirección de codos/rodillas,
     elb/kne=articulación fijada (apoyos), toe=dirección del pie. */
  const stand = (extra) => Object.assign({
    pel: [0, 46, 0], chest: [0, 73, 1], head: [0, 85, 2],
    wL: [-17, 50, 3], wR: [17, 50, 3], aL: [-10, 4, 0], aR: [10, 4, 0],
    ePole: [24, -8, -14], kPole: [6, 0, 34], toe: [0, -3, 8]
  }, extra || {});
  const POSES = {
    'press-banca': { lying: true, face: 'up', dur: 2.6, equip: 'bar', muscle: 'chest', props: ['bench', 'rack'],
      a: { pel: [0, 40, 4], chest: [0, 41, -22], head: [0, 43, -37], wL: [-18, 73, -19], wR: [18, 73, -19],
           aL: [-15, 4, 21], aR: [15, 4, 21], ePole: [20, -16, -8], kPole: [8, 18, 30], toe: [0, -3, 10] },
      b: { pel: [0, 40, 4], chest: [0, 41, -22], head: [0, 43, -37], wL: [-17, 50, -14], wR: [17, 50, -14],
           aL: [-15, 4, 21], aR: [15, 4, 21], ePole: [20, -18, -16], kPole: [8, 18, 30], toe: [0, -3, 10] } },
    'press-suelo': { lying: true, face: 'up', dur: 2.6, equip: 'db', muscle: 'chest', props: ['mat'],
      a: { pel: [0, 8, 4], chest: [0, 9, -22], head: [0, 10, -36], wL: [-17, 41, -21], wR: [17, 41, -21],
           aL: [-14, 4, 28], aR: [14, 4, 28], ePole: [26, -16, -8], kPole: [8, 20, 26], toe: [0, -3, 10] },
      b: { pel: [0, 8, 4], chest: [0, 9, -22], head: [0, 10, -36], wL: [-17, 19, -17], wR: [17, 19, -17],
           aL: [-14, 4, 28], aR: [14, 4, 28], ePole: [21, -20, -14], kPole: [8, 20, 26], toe: [0, -3, 10] } },
    'press-hombro': { dur: 2.4, equip: 'db', muscle: 'shoulder', props: [],
      a: stand({ wL: [-20, 74, 0], wR: [20, 74, 0], aL: [-9, 4, 0], aR: [9, 4, 0], ePole: [24, -20, 8] }),
      b: stand({ wL: [-17, 101, -2], wR: [17, 101, -2], aL: [-9, 4, 0], aR: [9, 4, 0], ePole: [24, -6, -4] }) },
    'jalon': { dur: 2.6, equip: 'bar', cable: [0, 92, -24], muscle: 'back', props: ['latseat', 'tower'],
      a: { pel: [0, 33, 0], chest: [0, 60, 0], head: [0, 72, 1], wL: [-27, 85, 6], wR: [27, 85, 6],
           aL: [-13, 4, 24], aR: [13, 4, 24], ePole: [30, -4, -18], kPole: [8, 16, 34], toe: [0, -3, 10] },
      b: { pel: [0, 33, 0], chest: [0, 60, 2], head: [0, 72, 3], wL: [-21, 58, 12], wR: [21, 58, 12],
           aL: [-13, 4, 24], aR: [13, 4, 24], ePole: [24, -24, -16], kPole: [8, 16, 34], toe: [0, -3, 10] } },
    'remo-maquina': { dur: 2.5, equip: 'handle', cable: [0, 40, 47], muscle: 'back', props: ['rowseat', 'footplate'],
      a: { pel: [0, 31, -2], chest: [0, 58, 1], head: [0, 70, 3], wL: [-7, 47, 33], wR: [7, 47, 33],
           aL: [-12, 14, 39], aR: [12, 14, 39], ePole: [24, -18, -6], kPole: [8, 24, 30], toe: [0, 9, 2] },
      b: { pel: [0, 31, -2], chest: [0, 58, 0], head: [0, 70, 2], wL: [-13, 44, 10], wR: [13, 44, 10],
           aL: [-12, 14, 39], aR: [12, 14, 39], ePole: [28, -16, -22], kPole: [8, 24, 30], toe: [0, 9, 2] } },
    'remo-mancuerna': { face: 'down', dur: 2.5, equip: 'dbR', muscle: 'back', props: ['chairSide'],
      a: { pel: [0, 46, 0], chest: [0, 48, 24], head: [0, 49, 34], wL: [-11, 34, 30], wR: [18, 19, 24],
           aL: [-11, 36, 8], aR: [14, 4, -8], ePole: [26, -10, -20], kPole: [6, 10, 30],
           elbL: [-13, 41, 25], kneL: [-11, 36, 24], toe: [0, -3, 10] },
      b: { pel: [0, 46, 0], chest: [0, 48, 24], head: [0, 49, 34], wL: [-11, 34, 30], wR: [20, 41, 6],
           aL: [-11, 36, 8], aR: [14, 4, -8], ePole: [28, 8, -26], kPole: [6, 10, 30],
           elbL: [-13, 41, 25], kneL: [-11, 36, 24], toe: [0, -3, 10] } },
    'remo-mesa': { dur: 2.6, equip: 'none', muscle: 'back', props: ['table'],
      a: { pel: [0, 22, 16], chest: [0, 33, -9], head: [0, 37, -22], wL: [-14, 61, -2], wR: [14, 61, -2],
           aL: [-9, 5, 54], aR: [9, 5, 54], ePole: [26, -20, -6], kPole: [6, 8, 30], toe: [0, -4, -8] },
      b: { pel: [0, 31, 21], chest: [0, 48, 0], head: [0, 52, -11], wL: [-14, 61, -2], wR: [14, 61, -2],
           aL: [-9, 5, 54], aR: [9, 5, 54], ePole: [28, -24, -18], kPole: [6, 8, 30], toe: [0, -4, -8] } },
    'curl-biceps': { dur: 2.3, equip: 'db', muscle: 'biceps', props: [],
      a: stand({ wL: [-18, 47, 4], wR: [18, 47, 4], ePole: [10, -20, -18] }),
      b: stand({ wL: [-18, 69, 13], wR: [18, 69, 13], ePole: [10, -22, -20] }) },
    'sentadilla': { dur: 2.8, equip: 'barback', muscle: 'thigh', props: ['rack'],
      a: stand({ wL: [-25, 70, -5], wR: [25, 70, -5], aL: [-14, 4, 2], aR: [14, 4, 2], ePole: [22, -24, -16] }),
      b: { pel: [0, 34, -11], chest: [0, 57, 5], head: [0, 69, 10], wL: [-25, 54, 0], wR: [25, 54, 0],
           aL: [-14, 4, 2], aR: [14, 4, 2], ePole: [22, -24, -16], kPole: [16, 6, 38], toe: [0, -3, 10] } },
    'sentadilla-goblet': { dur: 2.8, equip: 'goblet', muscle: 'thigh', props: [],
      a: stand({ wL: [-5, 63, 13], wR: [5, 63, 13], aL: [-14, 4, 2], aR: [14, 4, 2], ePole: [18, -26, 4] }),
      b: { pel: [0, 34, -11], chest: [0, 57, 5], head: [0, 69, 10], wL: [-5, 48, 17], wR: [5, 48, 17],
           aL: [-14, 4, 2], aR: [14, 4, 2], ePole: [18, -26, 4], kPole: [16, 6, 38], toe: [0, -3, 10] } },
    'sentadilla-silla': { dur: 2.8, equip: 'none', muscle: 'thigh', props: ['chair'],
      a: stand({ wL: [-16, 58, 16], wR: [16, 58, 16], aL: [-13, 4, 8], aR: [13, 4, 8], ePole: [20, -22, -8] }),
      b: { pel: [0, 40, -16], chest: [0, 64, -2], head: [0, 76, 2], wL: [-16, 56, 20], wR: [16, 56, 20],
           aL: [-13, 4, 8], aR: [13, 4, 8], ePole: [20, -22, -8], kPole: [14, 8, 38], toe: [0, -3, 10] } },
    'peso-muerto-rumano': { dur: 2.9, equip: 'bar', muscle: 'ham', props: [],
      a: stand({ wL: [-17, 47, 11], wR: [17, 47, 11], ePole: [16, -18, -16] }),
      b: { pel: [0, 49, -15], chest: [0, 63, 11], head: [0, 64, 19], wL: [-17, 30, 11], wR: [17, 30, 11],
           aL: [-11, 4, 0], aR: [11, 4, 0], ePole: [16, -18, -16], kPole: [6, 2, 34], toe: [0, -3, 10] } },
    'prensa': { face: 'up', dur: 2.7, equip: 'none', muscle: 'thigh', props: ['legpress'],
      a: { pel: [0, 30, 0], chest: [0, 51, -15], head: [0, 61, -21], wL: [-17, 34, -6], wR: [17, 34, -6],
           aL: [-13, 48, 36], aR: [13, 48, 36], ePole: [22, -16, -10], kPole: [10, 30, 16], toe: [0, 10, 3] },
      b: { pel: [0, 30, 0], chest: [0, 51, -15], head: [0, 61, -21], wL: [-17, 34, -6], wR: [17, 34, -6],
           aL: [-13, 42, 29], aR: [13, 42, 29], ePole: [22, -16, -10], kPole: [18, 30, 22], toe: [0, 10, 3] } },
    'zancadas': { dur: 2.7, equip: 'db', muscle: 'thigh', props: [],
      a: { pel: [0, 38, 0], chest: [0, 65, 1], head: [0, 77, 2], wL: [-18, 41, 2], wR: [18, 41, 2],
           aL: [-8, 6, -26], aR: [8, 4, 24], ePole: [22, -18, -12], kPole: [8, 4, 36], toe: [0, -3, 8] },
      b: { pel: [0, 30, 2], chest: [0, 57, 3], head: [0, 69, 4], wL: [-18, 33, 4], wR: [18, 33, 4],
           aL: [-8, 6, -26], aR: [8, 4, 24], ePole: [22, -18, -12], kPole: [8, 4, 36], toe: [0, -3, 8] } },
    'flexiones': { lying: true, face: 'down', dur: 2.6, equip: 'none', muscle: 'chest', props: ['mat'],
      a: { pel: [0, 19, 10], chest: [0, 30, -15], head: [0, 33, -28], wL: [-13, 4, -18], wR: [13, 4, -18],
           aL: [-8, 6, 51], aR: [8, 6, 51], ePole: [20, -12, -24], kPole: [6, 10, 26], toe: [0, -5, -7] },
      b: { pel: [0, 14, 10], chest: [0, 19, -15], head: [0, 22, -28], wL: [-13, 4, -18], wR: [13, 4, -18],
           aL: [-8, 6, 51], aR: [8, 6, 51], ePole: [22, -10, -26], kPole: [6, 10, 26], toe: [0, -5, -7] } },
    'puente': { lying: true, face: 'up', dur: 2.6, equip: 'none', muscle: 'glute', props: ['mat'],
      a: { pel: [0, 11, 2], chest: [0, 10, -24], head: [0, 10, -38], wL: [-17, 5, -8], wR: [17, 5, -8],
           aL: [-12, 4, 30], aR: [12, 4, 30], ePole: [22, -8, -14], kPole: [8, 30, 10],
           kneL: [-12, 30, 17], kneR: [12, 30, 17], toe: [0, -3, 10] },
      b: { pel: [0, 30, 0], chest: [0, 12, -24], head: [0, 10, -38], wL: [-17, 5, -8], wR: [17, 5, -8],
           aL: [-12, 4, 30], aR: [12, 4, 30], ePole: [22, -8, -14], kPole: [8, 30, 10],
           kneL: [-12, 30, 17], kneR: [12, 30, 17], toe: [0, -3, 10] } },
    'plancha': { lying: true, face: 'down', dur: 3.6, equip: 'none', muscle: 'core', props: ['mat'],
      a: { pel: [0, 20, 8], chest: [0, 20, -20], head: [0, 19, -32], wL: [-11, 4, -32], wR: [11, 4, -32],
           aL: [-7, 6, 43], aR: [7, 6, 43], ePole: [10, -20, -10], kPole: [6, 10, 26],
           elbL: [-11, 4, -20], elbR: [11, 4, -20], kneL: [-7, 4, 24], kneR: [7, 4, 24], toe: [0, -4, -6] },
      b: { pel: [0, 17.5, 8], chest: [0, 20, -20], head: [0, 19, -32], wL: [-11, 4, -32], wR: [11, 4, -32],
           aL: [-7, 6, 48.5], aR: [7, 6, 48.5], ePole: [10, -20, -10], kPole: [6, 10, 26],
           elbL: [-11, 4, -20], elbR: [11, 4, -20], kneL: [-7, 12, 28], kneR: [7, 12, 28], toe: [0, -4, -6] } }
  };
  POSES['press-hombro-casa'] = POSES['press-hombro'];
  POSES['peso-muerto-manc'] = Object.assign({}, POSES['peso-muerto-rumano'], { equip: 'db' });
  POSES['curl-casa'] = POSES['curl-biceps'];
  POSES['zancada-sin'] = Object.assign({}, POSES['zancadas'], { equip: 'none' });
  POSES['plancha-casa'] = POSES['plancha'];
  POSES['plancha-sin'] = POSES['plancha'];
  const spec = POSES[ex.id] || POSES['curl-biceps'];

  function jointsAt(t) {
    const A = spec.a, B = spec.b;
    const P = {};
    ['pel', 'chest', 'head', 'wL', 'wR', 'aL', 'aR'].forEach((k) => { P[k] = V.lerp(A[k], B[k], t); });
    const shL = V.add(P.chest, [-9, 0, 0]), shR = V.add(P.chest, [9, 0, 0]);
    const hipL = V.add(P.pel, [-7, 0, 0]), hipR = V.add(P.pel, [7, 0, 0]);
    const pole = (base, side) => [base[0] * side, base[1], base[2]];
    const arm = (sh, w, side, fixed) => fixed
      ? [V.lerp(A[fixed], B[fixed], t), w]
      : ik(sh, w, UA, FA, pole(A.ePole, side));
    const leg = (hip, ank, side, fixed) => fixed
      ? [V.lerp(A[fixed], B[fixed], t), ank]
      : ik(hip, ank, TH, SH, pole(A.kPole, side));
    const [elL, wrL] = arm(shL, P.wL, -1, A.elbL ? 'elbL' : null);
    const [elR, wrR] = arm(shR, P.wR, 1, A.elbR ? 'elbR' : null);
    const [knL, anL] = leg(hipL, P.aL, -1, A.kneL ? 'kneL' : null);
    const [knR, anR] = leg(hipR, P.aR, 1, A.kneR ? 'kneR' : null);
    return { pel: P.pel, chest: P.chest, head: P.head, shL, shR, hipL, hipR,
             elL, elR, wrL, wrR, knL, knR, anL, anR,
             toeL: V.add(anL, A.toe), toeR: V.add(anR, A.toe) };
  }
  const TS = [0, 0.25, 0.5, 0.75, 1, 0.75, 0.5, 0.25, 0];
  const FR = TS.map(jointsAt);
  const dur = spec.dur + 's';
  const animAttr = (name, vals) => '<animate attributeName="' + name + '" dur="' + dur
    + '" repeatCount="indefinite" calcMode="spline" keyTimes="0;.125;.25;.375;.5;.625;.75;.875;1"'
    + ' keySplines=".42 0 .58 1;.42 0 .58 1;.42 0 .58 1;.42 0 .58 1;.42 0 .58 1;.42 0 .58 1;.42 0 .58 1;.42 0 .58 1"'
    + ' values="' + vals.join(';') + '"/>';
  const seg = (getA, getB, cls, w) => {
    const vals = FR.map((F) => 'M' + pt(getA(F)) + ' L' + pt(getB(F)));
    return '<path class="' + cls + '" stroke-width="' + w + '" d="' + vals[0] + '">'
      + animAttr('d', vals) + '</path>';
  };
  const segPart = (getA, getB, from, to, cls, w) => seg(
    (F) => V.lerp(getA(F), getB(F), from), (F) => V.lerp(getA(F), getB(F), to), cls, w);
  /* Contorno solo donde hace falta: bajo brazos y piernas negros que
     se solapan con el torso u otra parte negra. Muy fino (0,45 por
     lado) y gris oscuro, para separar sin efecto robot. */
  const segO = (getA, getB, cls, w) =>
    seg(getA, getB, 'mq-limb-outline', w + 0.9) + seg(getA, getB, cls, w);
  const dot = (get, cls, r) => {
    const c = FR.map((F) => proj(get(F)));
    return '<circle class="' + cls + '" r="' + r + '" cx="' + f1(c[0][0]) + '" cy="' + f1(c[0][1]) + '">'
      + animAttr('cx', c.map((q) => f1(q[0]))) + animAttr('cy', c.map((q) => f1(q[1]))) + '</circle>';
  };


  /* ---------- Siluetas humanas (rellenos ahusados) ----------
     Cada segmento es una forma rellena con perfil de anchura variable
     (deltoides, bíceps, muslo, gemelo...) en vez de un tubo recto de
     grosor uniforme: así desaparece el aspecto de robot articulado.
     Las articulaciones se funden con discos del mismo color, sin
     puntos claros ni cortes. */
  const widthScale = angle === 'lado' ? 0.92 : angle === 'arriba' ? 0.95 : 1;
  function smoothClosed(pts) {
    const n = pts.length;
    const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    let d = 'M' + f1(mid(pts[n - 1], pts[0])[0]) + ' ' + f1(mid(pts[n - 1], pts[0])[1]);
    for (let i = 0; i < n; i++) {
      const m = mid(pts[i], pts[(i + 1) % n]);
      d += ' Q' + f1(pts[i][0]) + ' ' + f1(pts[i][1]) + ' ' + f1(m[0]) + ' ' + f1(m[1]);
    }
    return d + ' Z';
  }
  function shape(getPts, cls) {
    const vals = FR.map((F) => smoothClosed(getPts(F)));
    return '<path class="' + cls + '" d="' + vals[0] + '">' + animAttr('d', vals) + '</path>';
  }
  // Forma ahusada entre dos articulaciones: profile = [[t, semiancho],...]
  function taper(getA, getB, profile, cls, outline) {
    const build = (extra) => (F) => {
      const a = proj(getA(F)), b = proj(getB(F));
      let dx = b[0] - a[0], dy = b[1] - a[1];
      const len = Math.hypot(dx, dy) || 1; dx /= len; dy /= len;
      const px = -dy, py = dx;
      const left = profile.map(([t, w]) => {
        const cx = a[0] + (b[0] - a[0]) * t, cy = a[1] + (b[1] - a[1]) * t;
        const hw = (w * widthScale + extra);
        return [cx + px * hw, cy + py * hw];
      });
      const right = profile.slice().reverse().map(([t, w]) => {
        const cx = a[0] + (b[0] - a[0]) * t, cy = a[1] + (b[1] - a[1]) * t;
        const hw = (w * widthScale + extra);
        return [cx - px * hw, cy - py * hw];
      });
      return left.concat(right);
    };
    return (outline ? shape(build(0.45), 'mq-shape mq-limb-outline-fill') : '')
      + shape(build(0), 'mq-shape ' + cls);
  }
  const disc = (get, cls, r) => dot(get, 'mq-shape ' + cls, r * widthScale);

  /* ---------- Apoyos y entorno ---------- */
  function box(x1, x2, y1, y2, z1, z2, cls) {
    cls = cls || 'mq-prop-fill';
    if (angle === 'frente' && spec.lying && (cls === 'mq-mat' || cls === 'mq-pad')) {
      const c = [[x1, y2, z1], [x2, y2, z1], [x2, y2, z2], [x1, y2, z2]]
        .map((p) => { const q = proj(p); return f1(q[0]) + ',' + f1(q[1]); }).join(' ');
      return '<polygon class="' + cls + '" points="' + c + '"/>';
    }
    if (angle === 'lado' || angle === 'frente') {
      const a = proj([x1, y2, z1]), b = proj([x2, y1, z2]);
      const x = Math.min(a[0], b[0]), y = Math.min(a[1], b[1]);
      return '<rect class="' + cls + '" x="' + f1(x) + '" y="' + f1(y) + '" width="'
        + f1(Math.abs(b[0] - a[0])) + '" height="' + f1(Math.abs(b[1] - a[1])) + '" rx="1.6"/>';
    }
    if (angle === 'arriba') {
      const a = proj([x1, 0, z1]), b = proj([x2, 0, z2]);
      return '<rect class="' + cls + '" x="' + f1(Math.min(a[0], b[0])) + '" y="' + f1(Math.min(a[1], b[1]))
        + '" width="' + f1(Math.abs(b[0] - a[0])) + '" height="' + f1(Math.abs(b[1] - a[1])) + '" rx="1.6"/>';
    }
    return '';
  }
  const leg4 = (x1, x2, z1, z2, yTop) => box(x1, x1 + 3, 0, yTop, z1, z1 + 3, 'mq-prop-dark')
    + box(x2 - 3, x2, 0, yTop, z1, z1 + 3, 'mq-prop-dark')
    + box(x1, x1 + 3, 0, yTop, z2 - 3, z2, 'mq-prop-dark')
    + box(x2 - 3, x2, 0, yTop, z2 - 3, z2, 'mq-prop-dark');
  function propsSvg() {
    let s = '';
    (spec.props || []).forEach((p) => {
      if (p === 'mat') s += box(-24, 24, 0, 2.5, -46, 56, 'mq-mat');
      if (p === 'bench') s += leg4(-13, 13, -40, 16, 31) + box(-14, 14, 31, 36, -44, 20, 'mq-pad');
      if (p === 'rack') s += box(-27, -23, 0, 82, -34, -30, 'mq-prop-dark') + box(23, 27, 0, 82, -34, -30, 'mq-prop-dark')
        + box(-27, 27, 80, 84, -34, -30, 'mq-prop-dark');
      if (p === 'chair') s += leg4(-20, 20, -36, -12, 33) + box(-21, 21, 33, 38, -38, -10, 'mq-pad')
        + box(-21, 21, 38, 72, -40, -36, 'mq-pad');
      if (p === 'chairSide') s += leg4(-24, 2, 6, 36, 28) + box(-25, 3, 28, 33, 4, 38, 'mq-pad')
        + box(-25, 3, 33, 64, 2, 6, 'mq-pad');
      if (p === 'latseat') s += leg4(-18, 18, -12, 14, 26) + box(-19, 19, 26, 31, -14, 16, 'mq-pad')
        + box(-16, 16, 34, 39, 10, 24, 'mq-pad');
      if (p === 'tower') s += box(-20, 20, 0, 96, -38, -28, 'mq-machine')
        + box(-16, 16, 46, 80, -37, -29, 'mq-weights');
      if (p === 'rowseat') s += leg4(-18, 18, -16, 12, 24) + box(-19, 19, 24, 29, -18, 14, 'mq-pad');
      if (p === 'footplate') s += box(-22, 22, 4, 30, 40, 45, 'mq-machine');
      if (p === 'table') s += leg4(-34, 34, -34, -6, 60) + box(-36, 36, 60, 65, -36, -4, 'mq-table');
      if (p === 'legpress') {
        s += box(-24, 24, 18, 24, -16, 10, 'mq-pad')              // asiento
          + box(-24, 24, 24, 72, -24, -17, 'mq-pad')              // respaldo inclinado (aprox.)
          + box(-30, 30, 34, 72, 38, 44, 'mq-machine')            // plataforma
          + box(-34, -29, 0, 40, 32, 42, 'mq-prop-dark') + box(29, 34, 0, 40, 32, 42, 'mq-prop-dark');
      }
    });
    return s;
  }

  /* ---------- Equipamiento que sigue a las manos ---------- */
  function dumbbell(get, far, small) {
    const c = FR.map((F) => proj(get(F)));
    // animateTransform type=translate exige valores «x y», no translate(...)
    const vals = c.map((q) => f1(q[0]) + ' ' + f1(q[1]));
    const shape = angle === 'lado'
      ? '<rect class="mq-weight" x="-3.4" y="-7" width="6.8" height="14" rx="2"/><circle class="mq-dbhub" r="2"/>'
      : small
        ? '<line class="mq-dbbar" x1="-6" y1="0" x2="6" y2="0"/>'
          + '<rect class="mq-weight" x="-8" y="-3.4" width="3.4" height="6.8" rx="1.4"/>'
          + '<rect class="mq-weight" x="4.6" y="-3.4" width="3.4" height="6.8" rx="1.4"/>'
        : '<line class="mq-dbbar" x1="-8" y1="0" x2="8" y2="0"/>'
          + '<rect class="mq-weight" x="-11" y="-6" width="4.6" height="12" rx="1.8"/>'
          + '<rect class="mq-weight" x="6.4" y="-6" width="4.6" height="12" rx="1.8"/>';
    return '<g class="' + (far ? 'mq-db-far' : 'mq-db-near') + '" transform="translate(' + vals[0] + ')">' + shape
      + '<animateTransform attributeName="transform" type="translate" dur="' + dur
      + '" repeatCount="indefinite" calcMode="spline" keyTimes="0;.125;.25;.375;.5;.625;.75;.875;1"'
      + ' keySplines=".42 0 .58 1;.42 0 .58 1;.42 0 .58 1;.42 0 .58 1;.42 0 .58 1;.42 0 .58 1;.42 0 .58 1;.42 0 .58 1"'
      + ' values="' + vals.join(';') + '"/></g>';
  }
  function equipSvg() {
    const e = spec.equip;
    const edz = angle === 'lado' ? 2.6 : 0;
    if (e === 'db') return dumbbell((F) => V.add(F.wrL, [0, 0, -edz]), true) + dumbbell((F) => V.add(F.wrR, [0, 0, edz]));
    if (e === 'dbR') return dumbbell((F) => V.add(F.wrR, [0, 0, edz]));
    if (e === 'goblet') return dumbbell((F) => V.lerp(F.wrL, F.wrR, 0.5));
    if (e === 'bar' || e === 'barback' || e === 'handle') {
      const mid = (F) => V.lerp(F.wrL, F.wrR, 0.5);
      const half = e === 'handle' ? 12 : 40;
      const endL = (F) => { const m = mid(F); return [-half, m[1], m[2]]; };
      const endR = (F) => { const m = mid(F); return [half, m[1], m[2]]; };
      let s = '';
      if (spec.cable) s += seg(() => spec.cable, mid, 'mq-cable', 2.2);
      s += seg(endL, endR, 'mq-dbbar', 3.4);
      if (angle === 'lado') {
        const dzBar = e === 'barback' ? -6 : edz;
        s += dot((F) => [18, mid(F)[1], mid(F)[2] + dzBar], 'mq-weight', e === 'handle' ? 3.2 : 6.4)
          + dot((F) => [18, mid(F)[1], mid(F)[2] + dzBar], 'mq-dbhub', 2.2);
      } else {
        s += dumbbell(endL, true, e === 'handle') + dumbbell(endR, false, e === 'handle');
      }
      return s;
    }
    return '';
  }

  /* ---------- Cuerpo ---------- */
  function limb(side, skinOnly, part) { // side: 'L' lejos, 'R' cerca; part: 'leg'|'arm'|todo
    const sh = 'sh' + side, el = 'el' + side, wr = 'wr' + side;
    const hip = 'hip' + side, kn = 'kn' + side, an = 'an' + side, toe = 'toe' + side;
    const far = (angle === 'lado' && side === 'L') ? ' mq-far2' : ''; // gris solo de lado
    // Separación visual de extremidades en perfil (no cambia la postura)
    const dz = angle === 'lado' ? (side === 'R' ? 2.6 : -2.6) : 0;
    const J = (k) => (F) => V.add(F[k], [0, 0, dz]);
    // Contorno solo en extremidades negras: de frente/arriba ambas,
    // de lado solo la cercana (la lejana ya va en gris).
    const ol = (angle !== 'lado' || side === 'R');
    const skinCls = 'mq-body' + far;
    let s = '';
    if (part !== 'arm') {
      // Muslo con volumen que se estrecha hacia la rodilla
      s += taper(J(hip), J(kn), [[-0.04, 4.6], [0.12, 5.5], [0.38, 5.3], [0.68, 4.3], [0.92, 3.5], [1.02, 3.1]], skinCls, ol);
      s += disc(J(kn), skinCls, 3.3);
      // Pierna: gemelo arriba, tobillo fino
      s += taper(J(kn), J(an), [[-0.02, 3.2], [0.16, 4.0], [0.42, 3.1], [0.75, 2.2], [0.97, 1.8], [1.03, 1.6]], skinCls, ol);
      if (!skinOnly) {
        // Pantalón corto sobre la cadera y el muslo alto, con bajo suave
        s += taper(J(hip), J(kn), [[-0.10, 5.6], [0.08, 6.1], [0.30, 5.9], [0.44, 5.4]], 'mq-shorts-fill' + far, false);
        // Zapatilla con forma de pie, no un palito
        s += taper(J(an), J(toe), [[-0.25, 2.2], [0.1, 2.9], [0.55, 2.7], [0.92, 2.1], [1.08, 1.2]], 'mq-shoe-fill' + far, false);
      }
    }
    if (part !== 'leg') {
      // Brazo: deltoides redondo en el hombro, estrecha al codo
      s += disc(J(sh), skinCls, 4.3);
      s += taper(J(sh), J(el), [[-0.05, 3.9], [0.14, 4.1], [0.42, 3.6], [0.75, 3.0], [0.98, 2.6]], skinCls, ol);
      s += disc(J(el), skinCls, 2.7);
      // Antebrazo: masa junto al codo, muñeca fina
      s += taper(J(el), J(wr), [[-0.03, 2.7], [0.2, 3.1], [0.55, 2.5], [0.88, 1.9], [1.02, 1.6]], skinCls, ol);
      if (!skinOnly) {
        // Manga corta que abraza el deltoides
        s += taper(J(sh), J(el), [[-0.12, 4.7], [0.1, 4.9], [0.34, 4.5], [0.46, 4.1]],
          (female ? 'mq-top-fill' : 'mq-shirt-fill') + far, false);
        // Mano alargada en la dirección del antebrazo
        const handEnd = (F) => {
          const e = F[el], w = F[wr];
          const d = V.norm(V.sub(w, e));
          return V.add(V.add(w, V.mul(d, 5.2)), [0, 0, dz]);
        };
        s += taper(J(wr), handEnd, [[-0.15, 1.7], [0.25, 2.2], [0.7, 1.9], [1.0, 1.1]],
          'mq-hand-fill' + far, false);
      }
    }
    return s;
  }
  function headSvg() {
    const back = (F) => V.norm(V.sub(F.pel, F.chest));
    const faceDir3 = spec.face === 'down' ? [0, -1, 0] : spec.face === 'up' ? [0, 1, 0] : [0, 0, 1];
    // Cuello ahusado que nace de los hombros, sin tubo
    let s = taper((F) => V.lerp(F.chest, F.head, 0.05), (F) => V.lerp(F.chest, F.head, 0.92),
      [[0, 4.6], [0.45, 3.4], [0.85, 3.0], [1, 3.3]], 'mq-body', false);
    if (female) { // coleta ahusada hacia la espalda
      s += taper((F) => V.add(F.head, V.mul(back(F), 4.5)),
        (F) => V.add(V.add(F.head, V.mul(back(F), 14)), [0, -8, 0]),
        [[0, 2.9], [0.4, 2.5], [0.8, 1.7], [1, 0.9]], 'mq-hair-fill', false);
    }
    // Cabeza ovalada: cráneo, mandíbula que se estrecha y barbilla.
    // Sin ojos: los dos puntos eran lo más «robot» de la figura.
    const headPts = (grow, shiftBack) => (F) => {
      const c = proj(F.head), neck = proj(V.lerp(F.chest, F.head, 0.35));
      let ux = c[0] - neck[0], uy = c[1] - neck[1];
      const ul = Math.hypot(ux, uy) || 1; ux /= ul; uy /= ul;
      const vx = -uy, vy = ux;
      const fd = proj(V.add(F.head, faceDir3));
      let fx = fd[0] - c[0], fy = fd[1] - c[1];
      const fl = Math.hypot(fx, fy);
      if (fl < 0.2) { fx = 0; fy = 0; } else { fx /= fl; fy /= fl; }
      // De lado el pelo va hacia atrás; de frente, como gorra arriba;
      // de arriba, casi toda la cabeza es pelo.
      const sx = angle === 'lado' ? -fx * shiftBack : ux * shiftBack * 0.75;
      const sy = angle === 'lado' ? -fy * shiftBack : uy * shiftBack * 0.75;
      const cx = c[0] + sx, cy = c[1] + sy;
      const P = (along, side) => [cx + ux * along + vx * side, cy + uy * along + vy * side];
      const g = grow;
      return [P(6.7 + g, 0), P(5.6 + g, 3.6 + g), P(2.4, 5.3 + g), P(-1.6, 4.7 + g),
              P(-4.4, 3.2 + g), P(-5.9 - g, 0), P(-4.4, -3.2 - g), P(-1.6, -4.7 - g),
              P(2.4, -5.3 - g), P(5.6 + g, -3.6 - g)];
    };
    // Pelo detrás y arriba; cara clara delante
    s += shape(headPts(0.55, angle === 'arriba' ? 0.4 : 2.4), 'mq-shape mq-hair-fill');
    // De arriba solo se ve la cara si está tumbado boca arriba
    if (angle !== 'arriba' || spec.face === 'up') s += shape(headPts(0, 0), 'mq-shape mq-face-fill');
    if (angle === 'lado') {
      // Nariz pequeña de perfil: rompe el círculo perfecto
      s += shape((F) => {
        const c = proj(F.head), neck = proj(V.lerp(F.chest, F.head, 0.35));
        let ux = c[0] - neck[0], uy = c[1] - neck[1];
        const ul = Math.hypot(ux, uy) || 1; ux /= ul; uy /= ul;
        const fd = proj(V.add(F.head, faceDir3));
        let fx = fd[0] - c[0], fy = fd[1] - c[1];
        const fl = Math.hypot(fx, fy) || 1; fx /= fl; fy /= fl;
        const base = [c[0] + fx * 4.4 + ux * 0.6, c[1] + fy * 4.4 + uy * 0.6];
        const tip = [c[0] + fx * 6.1 + ux * -0.5, c[1] + fy * 6.1 + uy * -0.5];
        const low = [c[0] + fx * 4.2 + ux * -1.9, c[1] + fy * 4.2 + uy * -1.9];
        return [base, tip, low];
      }, 'mq-shape mq-face-fill');
    }
    return s;
  }
  const backdrop = angle === 'arriba'
    ? '<rect class="mq-planfloor" x="2" y="2" width="96" height="96" rx="8"/>'
      + [26, 50, 74].map((v) => '<line class="mq-plangrid" x1="2" y1="' + v + '" x2="98" y2="' + v + '"/>'
        + '<line class="mq-plangrid" x1="' + v + '" y1="2" x2="' + v + '" y2="98"/>').join('')
    : '<rect class="mq-scene" x="0" y="0" width="100" height="100"/>'
      + '<rect class="mq-floor" x="0" y="93" width="100" height="7"/>'
      + '<line class="mq-ground" x1="2" y1="93" x2="98" y2="93"/>';
  const shadow = angle === 'arriba' ? ''
    : '<ellipse class="mq-shadow" cx="50" cy="94.5" rx="38" ry="3"/>';
  // Torso con forma humana: pelvis, cintura más estrecha, pecho y
  // hombros anchos. En la mujer, cintura más marcada y cadera ancha.
  const torsoProfile = female
    ? [[-0.10, 7.6], [0.06, 8.3], [0.30, 6.1], [0.55, 7.0], [0.80, 8.2], [0.97, 8.8], [1.06, 6.4]]
    : [[-0.10, 7.2], [0.06, 7.7], [0.30, 6.9], [0.55, 7.8], [0.80, 8.9], [0.97, 9.4], [1.06, 6.8]];
  const torso = taper((F) => F.pel, (F) => F.chest, torsoProfile,
      female ? 'mq-top-fill' : 'mq-shirt-fill', false)
    // Cadera/pantalón fundiendo pelvis y muslos
    + taper((F) => V.lerp(F.pel, F.chest, -0.16), (F) => V.lerp(F.pel, F.chest, 0.16),
      [[0, 7.4], [0.5, 8.4], [1, 7.6]], 'mq-shorts-fill', false);
  // De frente/arriba: piernas detrás, torso y cabeza encima y brazos
  // delante con su contorno, para que tumbado no se funda todo en una
  // masa negra ni las piernas tapen la cabeza.
  const body = angle === 'lado'
    ? propsSvg() + shadow + limb('L') + torso + headSvg() + limb('R') + equipSvg()
    : angle === 'frente' && spec.lying
      ? propsSvg() + shadow + torso + headSvg() + limb('L', false, 'arm') + limb('R', false, 'arm')
        + limb('L', false, 'leg') + limb('R', false, 'leg') + equipSvg()
      : propsSvg() + shadow + limb('L', false, 'leg') + limb('R', false, 'leg') + torso
        + headSvg() + limb('L', false, 'arm') + limb('R', false, 'arm') + equipSvg();
  const angleLabel = angle === 'arriba' ? 'desde arriba' : angle === 'frente' ? 'de frente' : 'de lado';
  return '<svg class="mannequin mq-' + ex.type + ' mq-angle-' + angle + (female ? ' mq-female' : ' mq-male') + (big ? ' big' : '')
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
    + '<p class="muted small"><a href="privacidad.html" target="_blank" rel="noopener">Política de privacidad</a></p>'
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
        S = normalizarEstado(data); save(); applyTheme(); toast('Copia importada'); view = 'hoy'; render();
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
  return { kcal: Math.max(1200, Math.round(kcal / 10) * 10), protein: Math.round(w * 1.8) };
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
  h += trainerCard();
  h += strictCard();
  h += nutritionCard();
  if (photoDue().due) h += '<div class="card amber"><strong>' + esc(photoDue().label) + '</strong>'
    + '<button class="btn btn-block" data-go="progreso" type="button" style="margin-top:8px">Ir a fotos de progreso</button></div>';
  h += museCommentsCard();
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
  bindTrainerCard();
  bindStrictCard();
  bindNutritionCard();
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
    S.activity[todayISO()] = { steps: Math.round(steps), km }; save(); render();
    openModal('<h2>💬 Muse comenta tu reloj</h2><p>' + esc(watchComment()) + '</p>'
      + '<button class="btn btn-primary btn-block btn-big" id="commentOk" type="button">Entendido</button>');
    $('#commentOk').onclick = closeModal;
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
    save(); render();
    openModal('<h2>💬 Muse comenta tu báscula</h2><p>' + esc(scaleComment()) + '</p>'
      + '<button class="btn btn-primary btn-block btn-big" id="commentOk" type="button">Entendido</button>');
    $('#commentOk').onclick = closeModal;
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
  let h = trainerCard() + '<p class="muted">Toca un ejercicio para ver el maniquí en grande. El peso indicado es <strong>para empezar, en kg</strong>, no tu máximo: la primera sesión usa el extremo bajo.</p>';
  days.forEach((d, i) => {
    h += '<div class="card"><h2>' + esc(d.title) + '</h2>'
      + d.exercises.map((e) => exerciseRow(e)).join('')
      + '<button class="btn btn-primary btn-block" data-session="' + i + '" type="button">Empezar sesión guiada (series, descanso y kg)</button></div>';
  });
  h += '<div class="card amber"><strong>Seguridad:</strong> calienta 5 minutos caminando o con movilidad. Si un ejercicio duele (dolor articular, no cansancio muscular), para y sustitúyelo. ' + esc(STOP_WARNING) + '</div>';
  h += '<div class="card"><p class="muted small">' + esc(SAFETY_LEGAL) + '</p></div>';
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
  const angles = [['frente', 'De frente'], ['lado', 'De lado'], ['arriba', 'De arriba']];
  openModal('<div class="mq-modal-head"><h2>' + esc(e.name) + '</h2>'
    + '<button class="btn mq-x" id="mqClose" type="button" aria-label="Cerrar">✕</button></div>'
    + '<div id="mqWrap">' + mannequin(e, true, angle) + '</div>'
    + '<div class="anglebar" role="tablist" aria-label="Ángulo de visión">'
    + angles.map(([a, l]) => '<button class="btn' + (a === angle ? ' btn-primary' : '') + '" data-angle="' + a + '" type="button">' + l + '</button>').join('')
    + '</div>'
    + '<div class="row" style="margin:10px 0"><button class="btn btn-block" id="mqPause" type="button">⏸ Pausar</button></div>'
    + '<div class="row" style="margin:10px 0"><button class="btn btn-primary btn-block btn-big" id="mqNarrate" type="button">🎙 Escuchar narración de Muse</button></div>'
    + '<p class="muted small">Voz de tu móvil con textos de Muse: no es un vídeo real ni Muse en directo.</p>'
    + '<p><span class="chip">' + e.sets + ' series × ' + esc(e.reps) + '</span>'
    + '<span class="chip">Descanso ' + e.rest + ' s</span><span class="chip">' + esc(e.muscle) + '</span></p>'
    + (w ? '<p style="font-size:1.15rem"><strong>Peso para empezar: ' + w.lo + '–' + w.hi + ' kg</strong> ' + w.unit + '</p>'
         : '<p style="font-size:1.15rem"><strong>Con tu peso corporal</strong></p>')
    + '<p>' + esc(e.how) + '</p>'
    + '<div class="tech-cues"><strong>Claves de técnica</strong><ul>'
    + (TECH_CUES[e.id] || []).map((c) => '<li>' + esc(c) + '</li>').join('') + '</ul></div>'
    + '<p class="safety-note">⚠️ ' + esc(STOP_WARNING) + '</p>'
    + (adv ? '<p class="muted">' + esc(adv) + '</p>' : '')
    + '<button class="btn btn-block btn-big" id="mqClose2" type="button">Cerrar</button>', 'exercise-modal');
  const draw = () => {
    $('#mqWrap').innerHTML = mannequin(e, true, angle);
    const svg = $('#mqWrap svg');
    if (paused && svg.pauseAnimations) svg.pauseAnimations();
    $$('[data-angle]').forEach((b) => b.classList.toggle('btn-primary', b.dataset.angle === angle));
  };
  $$('[data-angle]').forEach((b) => b.onclick = () => { angle = b.dataset.angle; draw(); });
  $('#mqPause').onclick = () => {
    paused = !paused;
    const svg = $('#mqWrap svg');
    if (svg.pauseAnimations) { if (paused) svg.pauseAnimations(); else svg.unpauseAnimations(); }
    $('#mqPause').textContent = paused ? '▶ Seguir' : '⏸ Pausar';
  };
  $('#mqNarrate').onclick = () => {
    if (!speakRaw(narrationText(e, null))) toast('Tu navegador no soporta voz; lee la técnica en pantalla');
  };
  const close = () => { stopSpeech(); if (onClose) onClose(); else closeModal(); };
  $('#mqClose').onclick = close;
  $('#mqClose2').onclick = close;
}

/* ---------------- Sesión guiada + temporizador ---------------- */
function startSession(day) {
  if (!day) return;
  if (S.trainer && S.trainer.enabled && !trainerToday()) {
    trainerCheckin(day, (decision, checkin) => beginSession(day, decision, checkin));
    return;
  }
  if (S.trainer && S.trainer.enabled) {
    const hoy = trainerToday();
    const decision = trainerDecision(hoy, S.trainer.nextAdjust);
    if (decision.intensity === 'descanso') { trainerCheckin(day, (d, c) => beginSession(day, d, c)); return; }
    beginSession(day, decision, hoy);
    return;
  }
  beginSession(day, null, null);
}
function beginSession(day, decision, checkin) {
  session = {
    title: day.title, date: todayISO(),
    trainer: decision ? { intensity: decision.intensity, message: decision.message, checkin: checkin } : null,
    items: day.exercises.map((e) => {
      const nSets = Math.max(1, e.sets + (decision ? decision.setsDelta : 0));
      return {
        exId: e.id,
        sets: Array.from({ length: nSets }, () => {
          const last = S.lastWeights[e.id]; const w = startWeight(e);
          let kg = last ? last.kg : (w ? w.lo : '');
          if (decision && kg !== '' && kg != null) {
            kg = roundPlate(kg * decision.weightFactor);
            if (decision.intensity === 'fuerte' && w && !last) kg = Math.min(w.hi, kg);
          }
          return { kg, reps: last ? last.reps : '', done: false };
        })
      };
    })
  };
  view = 'sesion'; render(); window.scrollTo(0, 0); pedirWakeLock();
  if (session.trainer) {
    const primero = session.items[0];
    trainerSpeak(trainerSessionMessage() + ' ' + narrationText(findExercise(primero.exId), primero));
  }
}
function sessionView() {
  if (!session) return '<h1>Sin sesión en curso</h1><button class="btn btn-primary" data-go="plan" type="button">Ir al plan</button>';
  let h = '<h1>' + esc(session.title) + '</h1><p class="muted">Marca cada serie al terminarla: empezará el descanso solo.</p>';
  if (session.trainer) {
    h += '<div class="card accent trainer-banner"><strong>🧠 ' + TRAINER_SIGN + ' · sesión ' + esc(session.trainer.intensity) + '</strong>'
      + '<p>' + esc(trainerSessionMessage()) + '</p>'
      + '<div class="checkrow"><input type="checkbox" id="trainerVoice" ' + (S.trainer.voice ? 'checked' : '') + '>'
      + '<label for="trainerVoice">Voz del entrenador</label></div></div>';
  }
  h += '<div id="timerSlot"></div><div id="countSlot"></div>';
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
    if (session.trainer) {
      const jNext = item.sets.findIndex((s) => !s.done);
      h += '<div class="row" style="margin:8px 0">'
        + '<button class="btn" data-narrate="' + i + '" type="button">🎙 Escuchar ejercicio</button>'
        + (jNext >= 0 ? '<button class="btn btn-primary" data-count="' + i + '-' + jNext + '" type="button">🔢 Contar serie ' + (jNext + 1) + ' con Muse</button>' : '')
        + '</div>';
    }
    const adv = progressionAdvice(e);
    if (adv) h += '<p class="muted small">' + esc(adv) + '</p>';
    h += '<button class="btn btn-ghost" data-swap="' + i + '" type="button">Cambiar ejercicio (duele / falta material)</button></div>';
  });
  h += '<button class="btn btn-primary btn-block btn-big" id="finishSession" type="button">Terminar y guardar sesión</button>'
    + '<button class="btn btn-block" id="cancelSession" type="button" style="margin-top:10px">Cancelar sin guardar</button>';
  return h;
}
function bindSession() {
  bindTrainerCard();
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
    stopSpeech();
    render();
    if (set.done) {
      startRest(e.rest);
      if (session.trainer) {
        const sig = session.items.find((it) => it.sets.some((s) => !s.done));
        trainerSpeak(trainerSessionMessage() + (sig ? ' ' + narrationText(findExercise(sig.exId), sig) : ''));
      }
    }
  });
  $$('[data-swap]').forEach((b) => b.onclick = () => { stopSpeech(); swapExercise(parseInt(b.dataset.swap, 10)); });
  $$('[data-narrate]').forEach((b) => b.onclick = () => {
    const item = session.items[+b.dataset.narrate];
    if (!narrateExercise(findExercise(item.exId), item)) {
      if (!S.trainer.voice) toast('Activa la voz del entrenador para escuchar la narración');
      else toast('Tu navegador no soporta voz; los mensajes siguen en pantalla');
    }
  });
  $$('[data-count]').forEach((b) => b.onclick = () => {
    const [i, j] = b.dataset.count.split('-').map(Number);
    if (!S.trainer.voice) { toast('Activa la voz del entrenador para contar en voz alta'); return; }
    startRepCount(i, j);
  });
  drawRepCount();
  const fin = $('#finishSession'); if (fin) fin.onclick = finishSession;
  const can = $('#cancelSession'); if (can) can.onclick = () => {
    if (confirm('¿Cancelar la sesión sin guardar?')) { stopSpeech(); stopRest(); soltarWakeLock(); session = null; view = 'plan'; render(); }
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
  const totalSets = session.items.reduce((a, it) => a + it.sets.length, 0);
  const conEntrenador = !!(session.trainer && doneSets.length);
  if (doneSets.length) S.sessions.push({ date: todayISO(), title: session.title, sets: doneSets });
  const resumen = conEntrenador ? trainerSummary(doneSets.length, totalSets) : null;
  if (conEntrenador) {
    S.trainer.history.push({ date: todayISO(), title: session.title, intensity: session.trainer.intensity,
      setsDone: doneSets.length, setsTotal: totalSets, nextAdjust: resumen.nextAdjust });
    S.trainer.nextAdjust = resumen.nextAdjust;
  }
  save(); stopSpeech(); stopRest(); soltarWakeLock(); session = null; view = 'progreso'; render();
  if (conEntrenador) {
    openModal('<h2>🧠 Resumen de tu entrenador</h2><p>' + esc(resumen.texto) + '</p><p>' + esc(resumen.manana) + '</p>'
      + '<p class="muted small">' + TRAINER_SIGN + '. Si algo te dolió de verdad, díselo a un profesional, no solo a la app.</p>'
      + '<button class="btn btn-primary btn-block btn-big" id="trainerSummaryOk" type="button">Ver mi progreso</button>');
    $('#trainerSummaryOk').onclick = closeModal;
    trainerSpeak('Sesión terminada. ' + resumen.texto + ' ' + resumen.manana);
  } else {
    toast(doneSets.length ? '💪 Sesión guardada. ¡Buen trabajo!' : 'Sesión cerrada');
  }
}
/* El descanso se calcula con la hora de fin, no restando segundos:
   si el móvil se bloquea y el intervalo se frena, al volver el tiempo
   restante es el real y el descanso no se alarga. */
function restRemainingMs() {
  if (!restTimer) return 0;
  return restTimer.paused ? restTimer.remainingMs : Math.max(0, restTimer.endAt - Date.now());
}
function tickRest() {
  if (!restTimer || restTimer.paused) return;
  if (restRemainingMs() <= 0) { restDone(); return; }
  drawTimer();
}
function startRest(seconds) {
  stopRest();
  restTimer = { endAt: Date.now() + seconds * 1000, remainingMs: seconds * 1000, total: seconds, paused: false, interval: null };
  restTimer.interval = setInterval(tickRest, 250);
  drawTimer();
}
function drawTimer() {
  const slot = $('#timerSlot'); if (!slot || !restTimer) return;
  const restante = Math.ceil(restRemainingMs() / 1000);
  const m = Math.floor(restante / 60), s = restante % 60;
  slot.innerHTML = '<div class="timer"><div>DESCANSANDO…</div><div class="t">' + m + ':' + String(s).padStart(2, '0') + '</div>'
    + '<div class="row"><button class="btn" id="tPause" type="button">' + (restTimer.paused ? '▶ Seguir' : '⏸ Pausar') + '</button>'
    + '<button class="btn" id="tPlus" type="button">+30 s</button>'
    + '<button class="btn" id="tSkip" type="button">Saltar descanso</button></div></div>';
  $('#tPause').onclick = () => {
    if (restTimer.paused) { restTimer.endAt = Date.now() + restTimer.remainingMs; restTimer.paused = false; }
    else { restTimer.remainingMs = restRemainingMs(); restTimer.paused = true; }
    drawTimer();
  };
  $('#tPlus').onclick = () => {
    if (restTimer.paused) restTimer.remainingMs += 30000; else restTimer.endAt += 30000;
    drawTimer();
  };
  $('#tSkip').onclick = () => { stopRest(); const sl = $('#timerSlot'); if (sl) sl.innerHTML = ''; };
}
function stopRest() { if (restTimer) { clearInterval(restTimer.interval); restTimer = null; } }
let _audioCtx = null;   // un solo sistema de audio reutilizado en todos los avisos
function audioCtx() {
  try {
    if (!_audioCtx) _audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (_audioCtx.state === 'suspended') _audioCtx.resume();
    return _audioCtx;
  } catch (e) { return null; }
}
function restDone() {
  stopRest();
  const slot = $('#timerSlot');
  if (slot) slot.innerHTML = '<div class="timer"><div class="t">¡A por la siguiente serie! 💪</div></div>';
  try { if (navigator.vibrate) navigator.vibrate([200, 100, 200]); } catch (e) {}
  try {
    const ctx = audioCtx(); if (!ctx) throw new Error('sin audio');
    [0, 0.35, 0.7].forEach((t) => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.value = 880; o.connect(g); g.connect(ctx.destination);
      g.gain.setValueAtTime(0.25, ctx.currentTime + t);
      g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + t + 0.3);
      o.start(ctx.currentTime + t); o.stop(ctx.currentTime + t + 0.32);
    });
  } catch (e) {}
  toast('Descanso terminado');
  if (session && session.trainer) trainerSpeak('Descanso terminado. A por la siguiente serie.');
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
  let h = nutritionCard() + strictCard() + '<div class="card"><h2>Hoy: proteína y agua (resumen)</h2>'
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
  bindNutritionCard();
  bindStrictCard();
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



/* ---------------- Agua y proteína con un toque ----------------
   Persistencia diaria en S.nutrition[fecha] = {protein, water(vasos), log[]}.
   Copias viejas sin log se completan al acceder. Deshacer = quitar el
   último toque registrado. */
const PROTEIN_QUICK = [
  ['🥚 Huevo', 6], ['🥛 Yogur natural', 10], ['🧀 Queso fresco', 12],
  ['🍗 Pollo 150 g', 35], ['🐟 Pescado 150 g', 30], ['🥤 Batido proteína', 25],
  ['🫘 Legumbres 200 g', 15], ['🥩 Carne 150 g', 32]
];
function nutritionToday() {
  const t = todayISO();
  const n = S.nutrition[t] || { protein: 0, water: 0, log: [] };
  if (typeof n.protein !== 'number') n.protein = 0;
  if (typeof n.water !== 'number') n.water = 0;
  if (!Array.isArray(n.log)) n.log = [];
  S.nutrition[t] = n;
  return n;
}
function waterGoalMl() {
  const w = (latestWeight() || {}).kg || (S.profile && S.profile.weightKg) || 70;
  return Math.max(1500, Math.min(3500, Math.round(w * 30 / 250) * 250));
}
function nutritionComment(now) {
  const n = nutritionToday(); const cp = caloriesProtein();
  const pGoal = cp ? cp.protein : 120;
  const wGoal = waterGoalMl(); const wMl = n.water * 250;
  const hora = (now || new Date()).getHours();
  const parts = [];
  if (n.protein >= pGoal) parts.push('Proteína cumplida: ' + n.protein + '/' + pGoal + ' g. Así se protege el músculo mientras bajas grasa.');
  else if (hora >= 18 && n.protein < pGoal * 0.6) parts.push('Vas corto de proteína: ' + n.protein + '/' + pGoal + ' g y ya es tarde. Cena con pollo, pescado o huevos y lo arreglas hoy, no mañana.');
  else if (hora >= 13 && n.protein < pGoal * 0.35) parts.push('Proteína baja para esta hora: ' + n.protein + '/' + pGoal + ' g. Mete yogur, huevos o un batido ahora.');
  else parts.push('Proteína: ' + n.protein + '/' + pGoal + ' g. Sigue sumando en cada comida.');
  if (wMl >= wGoal) parts.push('Agua cumplida: ' + (wMl / 1000).toFixed(2).replace('.', ',') + ' L. Bien.');
  else if (hora >= 18 && wMl < wGoal * 0.5) parts.push('Agua muy corta: ' + n.water + ' vasos de ' + (wGoal / 250) + '. Bebe un vaso ahora y otro con la cena; la sed a veces se disfraza de hambre.');
  else parts.push('Agua: ' + n.water + '/' + (wGoal / 250) + ' vasos (' + wMl + '/' + wGoal + ' ml). Un vaso antes de cada comida y lo cumples sin pensar.');
  return parts.join(' ');
}
function nutritionCard() {
  const n = nutritionToday(); const cp = caloriesProtein();
  const pGoal = cp ? cp.protein : 120;
  const wGoal = waterGoalMl(); const wGlasses = wGoal / 250;
  const bar = (v, g) => '<div class="progressbar"><i style="width:' + Math.min(100, g ? v / g * 100 : 0) + '%"></i></div>';
  const fechas = Object.keys(S.nutrition).sort().slice(-7).reverse();
  let h = '<div class="card accent"><h2>💧🥩 Agua y proteína de hoy</h2>'
    + '<p>Agua: <strong>' + n.water + ' / ' + wGlasses + ' vasos</strong> (' + (n.water * 250) + ' / ' + wGoal + ' ml)</p>' + bar(n.water, wGlasses)
    + '<div class="row" style="margin:10px 0"><button class="btn btn-primary btn-big" id="waterAdd" type="button">💧 +1 vaso (250 ml)</button>'
    + '<button class="btn btn-big" id="waterSub" type="button">−1 vaso</button></div>'
    + '<p>Proteína: <strong>' + n.protein + ' / ' + pGoal + ' g</strong></p>' + bar(n.protein, pGoal)
    + '<div class="protein-grid">'
    + PROTEIN_QUICK.map(([label, g]) => '<button class="btn" data-pquick="' + g + '" data-plabel="' + esc(label) + '" type="button">' + esc(label) + '<br><strong>+' + g + ' g</strong></button>').join('')
    + '</div>'
    + '<div class="row" style="margin-top:10px"><div><label for="proteinManual">Ajuste manual (g)</label>'
    + '<input id="proteinManual" type="number" min="1" max="200" inputmode="numeric" placeholder="Ej.: 18"></div>'
    + '<button class="btn btn-primary" id="proteinManualAdd" type="button" style="align-self:end">Añadir</button></div>'
    + '<p><strong>💬 Muse:</strong> ' + esc(nutritionComment()) + '</p>'
    + (n.log.length ? '<button class="btn btn-block" id="nutritionUndo" type="button">↩️ Deshacer último toque (' + esc(n.log[n.log.length - 1].label) + ')</button>' : '')
    + '<details style="margin-top:10px"><summary>Historial últimos días</summary>'
    + (fechas.length ? '<table><tr><th>Día</th><th>Proteína</th><th>Agua</th></tr>'
        + fechas.map((d) => { const x = S.nutrition[d] || {}; return '<tr><td>' + fmtDate(d) + '</td><td>' + (x.protein || 0) + ' g</td><td>' + (x.water || 0) + ' vasos</td></tr>'; }).join('') + '</table>'
        : '<p class="muted">Sin historial todavía.</p>')
    + '</details>'
    + '<p class="muted small">Gramos aproximados según ración habitual; el objetivo de agua es orientativo (30 ml/kg, entre 1,5 y 3,5 L). Si tu médico te ha limitado líquidos o proteína, manda él.</p></div>';
  return h;
}
function addNutrition(kind, amount, label) {
  const n = nutritionToday();
  if (kind === 'water') n.water = Math.max(0, n.water + amount);
  else n.protein = Math.max(0, n.protein + amount);
  n.log.push({ kind, amount, label });
  save(); render();
}
function bindNutritionCard() {
  const wa = $('#waterAdd'); if (wa) wa.onclick = () => addNutrition('water', 1, '💧 +1 vaso');
  const ws = $('#waterSub'); if (ws) ws.onclick = () => addNutrition('water', -1, '−1 vaso');
  $$('[data-pquick]').forEach((b) => b.onclick = () =>
    addNutrition('protein', +b.dataset.pquick, b.dataset.plabel + ' +' + b.dataset.pquick + ' g'));
  const pm = $('#proteinManualAdd');
  if (pm) pm.onclick = () => {
    const g = num($('#proteinManual').value);
    if (!g || g <= 0 || g > 200) return toast('Pon gramos entre 1 y 200');
    addNutrition('protein', Math.round(g), 'Proteína manual +' + Math.round(g) + ' g');
  };
  const un = $('#nutritionUndo');
  if (un) un.onclick = () => {
    const n = nutritionToday();
    const last = n.log.pop();
    if (!last) return;
    if (last.kind === 'water') n.water = Math.max(0, n.water - last.amount);
    else n.protein = Math.max(0, n.protein - last.amount);
    save(); render(); toast('Deshecho: ' + last.label);
  };
}

/* ---------------- Fotos de progreso ----------------
   Imágenes SOLO en este móvil (IndexedDB), nunca salen a ningún servidor.
   Se reducen a máx. 900 px JPEG para no llenar el espacio. Recordatorio
   cada X días (defecto 14, configurable) dentro de la app al abrirla. */
let progressPhotos = null; // caché en memoria [{id,date,kind,kg,dataUrl}]
function idbOpen() {
  return new Promise((resolve, reject) => {
    if (!('indexedDB' in window)) return reject(new Error('sin IndexedDB'));
    const req = window.indexedDB.open('eldomtecs-salud', 1);
    req.onupgradeneeded = () => { req.result.createObjectStore('photos', { keyPath: 'id' }); };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function idbPhotos(op, arg) {
  const db = await idbOpen();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('photos', op === 'getAll' ? 'readonly' : 'readwrite');
    const store = tx.objectStore('photos');
    const req = op === 'getAll' ? store.getAll() : op === 'put' ? store.put(arg) : store.delete(arg);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    tx.oncomplete = () => db.close();
  });
}
async function loadProgressPhotos() {
  try {
    const rows = await idbPhotos('getAll');
    progressPhotos = (rows || []).sort((a, b) => a.date < b.date ? -1 : 1);
  } catch (e) { progressPhotos = []; }
  return progressPhotos;
}
function photoEveryDays() {
  const n = S.photos && +S.photos.everyDays;
  return [7, 14, 30].includes(n) ? n : 14;
}
function photoDue() {
  const every = photoEveryDays();
  const last = progressPhotos && progressPhotos.length
    ? progressPhotos[progressPhotos.length - 1].date
    : (S.photos && S.photos.lastDate) || null;
  if (!last) return { due: true, days: null, every, label: '📸 Toca tu primera foto de progreso: frontal y lateral, misma luz y distancia. Dentro de ' + every + ' días comparamos.' };
  const days = diffDays(last, todayISO());
  if (days >= every) return { due: true, days, every, label: '📸 Toca foto de progreso: han pasado ' + days + ' días desde la última (cada ' + every + '). Misma luz, distancia, postura y ropa.' };
  return { due: false, days, every, label: 'Próxima foto en ' + (every - days) + ' día(s) (cada ' + every + ' días).' };
}
function photoComment() {
  const n = progressPhotos ? progressPhotos.length : 0;
  if (!n) return 'Sin fotos aún. La primera es la más importante: es tu «antes». Sin juzgar nada, solo registrar.';
  const fechas = Array.from(new Set(progressPhotos.map((x) => x.date))).sort();
  if (fechas.length < 2) return 'Ya tienes tu «antes» guardado. La constancia manda: repite en ' + photoEveryDays() + ' días, misma luz y postura, y comparamos.';
  const dias = diffDays(fechas[0], fechas[fechas.length - 1]);
  const w0 = progressPhotos.find((x) => x.date === fechas[0] && x.kg != null);
  const w1 = progressPhotos.slice().reverse().find((x) => x.date === fechas[fechas.length - 1] && x.kg != null);
  let extra = '';
  if (w0 && w1 && w0 !== w1) extra = ' Peso entre la primera y la última: ' + fmtDelta(w1.kg - w0.kg, 'kg') + '.';
  return fechas.length + ' sesiones de fotos en ' + dias + ' días: eso es constancia, y la constancia es lo que cambia un físico.' + extra
    + ' Mira postura, cintura y cómo te queda la ropa, no solo la báscula.';
}
function photosCard() {
  const due = photoDue();
  const list = progressPhotos || [];
  let h = '<div class="card accent"><h2>📸 Fotos de progreso</h2>'
    + '<p>' + esc(due.label) + '</p>'
    + '<p><strong>💬 Muse:</strong> ' + esc(photoComment()) + '</p>'
    + '<p class="muted small">🔒 Privacidad: las fotos se guardan <strong>solo en este móvil</strong> (IndexedDB), reducidas para no llenar espacio. No se suben a ningún servidor ni salen de aquí. No van en la copia JSON: expórtalas una a una si quieres guardarlas fuera. Puedes borrarlas cuando quieras.</p>'
    + '<div class="checkrow"><label for="photoEvery">Recordarme cada</label><select id="photoEvery">'
    + [7, 14, 30].map((d) => '<option value="' + d + '"' + (photoEveryDays() === d ? ' selected' : '') + '>' + d + ' días</option>').join('')
    + '</select></div>'
    + '<div class="row" style="margin-top:10px">'
    + '<button class="btn btn-primary btn-big" id="photoFront" type="button">📷 Foto frontal</button>'
    + '<button class="btn btn-primary btn-big" id="photoSide" type="button">📷 Foto lateral</button></div>'
    + '<input type="file" id="photoFile" accept="image/*" capture="environment" style="display:none">';
  if (list.length) {
    h += '<div class="photo-grid">' + list.slice().reverse().map((x) =>
      '<figure><img src="' + x.dataUrl + '" alt="Foto de progreso ' + esc(x.kind) + ' ' + esc(fmtDate(x.date)) + '">'
      + '<figcaption>' + (x.kind === 'frontal' ? 'Frontal' : 'Lateral') + ' · ' + esc(fmtDate(x.date))
      + (x.kg != null ? ' · ' + String(x.kg).replace('.', ',') + ' kg' : '') + '<br>'
      + '<button class="btn btn-ghost" data-photoexp="' + x.id + '" type="button">Exportar</button>'
      + '<button class="btn btn-ghost" data-photodel="' + x.id + '" type="button">Borrar</button>'
      + '</figcaption></figure>').join('') + '</div>';
    if (list.length >= 2) {
      const opts = (sel) => list.map((x, i) => '<option value="' + i + '"' + (i === sel ? ' selected' : '') + '>'
        + (x.kind === 'frontal' ? 'Frontal' : 'Lateral') + ' · ' + esc(fmtDate(x.date))
        + (x.kg != null ? ' · ' + String(x.kg).replace('.', ',') + ' kg' : '') + '</option>').join('');
      h += '<h3>Comparar antes / después</h3>'
        + '<div class="row"><div><label for="cmpA">Antes</label><select id="cmpA">' + opts(0) + '</select></div>'
        + '<div><label for="cmpB">Después</label><select id="cmpB">' + opts(list.length - 1) + '</select></div></div>'
        + '<div class="cmp-wrap"><img id="cmpImgB" alt="Después"><div class="cmp-top" id="cmpTop"><img id="cmpImgA" alt="Antes"></div></div>'
        + '<input type="range" id="cmpRange" min="0" max="100" value="50" aria-label="Deslizador antes después">'
        + '<p class="muted small" id="cmpCaption"></p>';
    }
  } else if (progressPhotos === null) {
    h += '<p class="muted">Cargando tus fotos…</p>';
  }
  return h + '</div>';
}
function drawCompare() {
  const a = $('#cmpA'), b = $('#cmpB'); if (!a || !b || !progressPhotos) return;
  const pa = progressPhotos[+a.value], pb = progressPhotos[+b.value];
  if (!pa || !pb) return;
  $('#cmpImgA').src = pa.dataUrl; $('#cmpImgB').src = pb.dataUrl;
  const r = $('#cmpRange');
  $('#cmpTop').style.width = r.value + '%';
  const imgA = $('#cmpImgA');
  const wrap = $('.cmp-wrap');
  if (wrap && wrap.clientWidth) imgA.style.width = wrap.clientWidth + 'px';
  $('#cmpCaption').textContent = 'Antes: ' + fmtDate(pa.date) + (pa.kg != null ? ' · ' + String(pa.kg).replace('.', ',') + ' kg' : '')
    + '  →  Después: ' + fmtDate(pb.date) + (pb.kg != null ? ' · ' + String(pb.kg).replace('.', ',') + ' kg' : '')
    + (pa.kg != null && pb.kg != null ? '  (' + fmtDelta(pb.kg - pa.kg, 'kg') + ', ' + diffDays(pa.date, pb.date) + ' días)' : '');
}
function resizePhoto(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const max = 900;
        const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(img.naturalWidth * k));
        c.height = Math.max(1, Math.round(img.naturalHeight * k));
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        resolve(c.toDataURL('image/jpeg', 0.8));
      } catch (e) { URL.revokeObjectURL(url); reject(e); }
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('imagen no válida')); };
    img.src = url;
  });
}
let photoKindPending = 'frontal';
function bindPhotosCard() {
  const every = $('#photoEvery');
  if (every) every.onchange = () => {
    if (!S.photos) S.photos = { everyDays: 14, lastDate: null };
    S.photos.everyDays = +every.value; save(); render();
    toast('Fotos de progreso cada ' + every.value + ' días');
  };
  const file = $('#photoFile');
  const pick = (kind) => () => { photoKindPending = kind; if (file) file.click(); };
  const bf = $('#photoFront'); if (bf) bf.onclick = pick('frontal');
  const bs = $('#photoSide'); if (bs) bs.onclick = pick('lateral');
  if (file) file.onchange = async () => {
    const f = file.files && file.files[0]; file.value = '';
    if (!f) return;
    try {
      const dataUrl = await resizePhoto(f);
      const lw = latestWeight();
      const entry = { id: Date.now() + '-' + photoKindPending, date: todayISO(), kind: photoKindPending,
        kg: lw && lw.date === todayISO() ? lw.kg : (lw ? lw.kg : null), dataUrl };
      await idbPhotos('put', entry);
      if (!S.photos) S.photos = { everyDays: 14, lastDate: null };
      S.photos.lastDate = entry.date; save();
      await loadProgressPhotos(); render();
      toast('📸 Foto ' + entry.kind + ' guardada solo en tu móvil');
    } catch (e) { toast('No se pudo guardar la foto: prueba con otra imagen'); }
  };
  $$('[data-photodel]').forEach((b) => b.onclick = async () => {
    if (!confirm('¿Borrar esta foto de progreso? No se puede deshacer.')) return;
    try { await idbPhotos('delete', b.dataset.photodel); await loadProgressPhotos(); render(); toast('Foto borrada'); }
    catch (e) { toast('No se pudo borrar'); }
  });
  $$('[data-photoexp]').forEach((b) => b.onclick = () => {
    const x = (progressPhotos || []).find((y) => y.id === b.dataset.photoexp);
    if (!x) return;
    const a = document.createElement('a');
    a.href = x.dataUrl; a.download = 'progreso-' + x.kind + '-' + x.date + '.jpg';
    document.body.appendChild(a); a.click(); a.remove();
  });
  const ca = $('#cmpA'), cb = $('#cmpB'), cr = $('#cmpRange');
  if (ca && cb && cr) {
    ca.onchange = drawCompare; cb.onchange = drawCompare; cr.oninput = drawCompare;
    drawCompare();
  }
  if (progressPhotos === null) loadProgressPhotos().then(() => { if (view === 'progreso' || view === 'hoy') render(); });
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
  let h = '<h1>Tu progreso</h1>' + museCommentsCard() + photosCard();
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
  bindPhotosCard();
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
    + '<p class="muted small">Esta versión web/PWA aún no lee Health Connect ni se conecta directamente por Bluetooth: apunta los datos a mano. La lectura automática del Galaxy Watch llegará con la versión Android. Tutoriales en <strong>Ayuda → 14. Cómo sincronizar tu Galaxy Watch</strong> y <strong>13. Cómo emparejar y usar tu báscula</strong>. Modelos previstos:</p>'
    + dev('⌚', 'Samsung Galaxy Watch (Watch4 a Watch9/Ultra2) / Galaxy Fit3', 'Samsung Health → Health Connect → app Android', 'pasos, sueño, pulso y entrenamientos (con su distancia y calorías)', 'Android')
    + dev('❤️', 'Polar H10 (banda de pecho)', 'Bluetooth estándar', 'frecuencia cardíaca precisa entrenando', 'Pendiente')
    + dev('🩺', 'Beurer BM 54', 'Bluetooth estándar de presión arterial', 'tensión y pulso automáticos', 'Pendiente')
    + dev('🩺', 'Beurer BM 28 (el tuyo)', 'Sin Bluetooth: foto de la pantalla + confirmar cifras', 'tensión y pulso', 'Manual')
    + dev('⚖️', 'Medisana BS 444 Connect (recomendada)', 'Bluetooth directo; hoy se apunta a mano (tutorial en Ayuda → 15)', 'peso, grasa, músculo y agua (orientativos)', 'Manual')
    + dev('⚖️', 'Alternativas: Xiaomi Mi Body Composition Scale 2 · Beurer BF 700', 'Bluetooth directo', 'peso y composición corporal', 'Pendiente')
    + '<p class="muted small">⚠ La Xiaomi S400 no es Bluetooth directo limpio: exige registro en Mi Home y una clave, por eso no se recomienda para este uso.</p>'
    + '<p><strong>💬 Muse comenta tu báscula:</strong> ' + esc(scaleComment()) + '</p>'
    + '<p><strong>💬 Muse comenta tu reloj:</strong> ' + esc(watchComment()) + '</p></div>';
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
    + sec('3. Entrenamiento y maniquí', 'En <strong>Plan</strong> tienes tus días según tu material. Toca un ejercicio y verás el maniquí animado a pantalla completa, con tres ángulos (de frente, de lado y de arriba), pausa, series × repeticiones, descanso y el <strong>peso para empezar en kg</strong> (en total o por mancuerna). No es tu máximo: empieza por el extremo bajo. Con el botón <strong>🎙 Escuchar narración de Muse</strong> tu móvil te lee el ejercicio y sus claves de técnica: es la voz del móvil con textos de Muse, no un vídeo real ni Muse en directo.')
    + sec('4. Sesión guiada', 'Pulsa «Empezar sesión guiada», escribe los kg y repeticiones reales y marca cada serie como «Hecha»: el temporizador de descanso arranca solo y avisa con sonido y vibración si tu móvil lo permite. Si un ejercicio duele o te falta material, cámbialo con el botón de cambiar.')
    + sec('5. Entrenador personal gobernado por Muse', 'Actívalo en <strong>Hoy</strong> o en <strong>Plan</strong> con el interruptor «Modo entrenador personal». Cada día de entreno, al empezar la sesión guiada, te hará un mini chequeo con botones grandes: cómo dormiste, tu energía y si tienes agujetas o dolor. Con eso ajusta la sesión: <strong>suave</strong> (una serie menos y pesos más ligeros), <strong>normal</strong> o <strong>fuerte</strong> (pesos un 5 % más altos, sin pasar de tu rango prudente). Si marcas <strong>dolor agudo o articular</strong>, te recomendará descanso o movilidad suave: hazle caso y, si el dolor sigue, consulta a un profesional sanitario. Durante la sesión verás sus mensajes en pantalla (ánimo, técnica y siguiente ejercicio) y al terminar te dejará un resumen con consejo para mañana. La <strong>voz</strong> es opcional: actívala con su interruptor y te hablará en español si tu navegador lo soporta; si no, los mensajes seguirán en pantalla. Con la voz activada, Muse <strong>narra cada ejercicio</strong> (nombre, series, peso y clave técnica) y con el botón <strong>🔢 Contar serie con Muse</strong> te <strong>cuenta las repeticiones en voz alta</strong> al ritmo que elijas (lento, normal o rápido); puedes parar la cuenta cuando quieras y marcar la serie como hecha. Es la voz de tu móvil con textos de Muse, no un vídeo real. Es lógica diseñada por Muse dentro de la app: no es Muse en directo ni supervisión médica, y no sustituye a un entrenador ni a tu médico.')
    + sec('6. Dieta, agua y proteína con un toque', 'En <strong>Hoy</strong> y en Plan → Dieta tienes la tarjeta 💧🥩: <strong>+1 vaso de agua (250 ml)</strong> con un toque y botones rápidos de proteína (huevo 6 g, yogur 10 g, pollo 150 g 35 g, batido 25 g…) con ajuste manual si tu ración es otra. Objetivos según tu perfil, barras de progreso, <strong>deshacer último toque</strong> e historial de los últimos días. Si vas corto, Muse te lo dirá claro. En Plan → Dieta además:  escribe tus gustos y alergias, mira el menú semanal, cambia comidas y usa la lista de la compra.')
    + sec('7. Modo estricto: qué no comer y cuándo no comer', 'Actívalo en <strong>Hoy</strong> o en <strong>Plan → Dieta</strong> con el interruptor «Modo estricto activado» de la tarjeta 🚫 (activa también el entrenador). Tu entrenador Muse te dirá claro: <strong>qué no comes</strong> (bebidas azucaradas, alcohol, bollería, fritos, embutidos grasos, snacks, azúcar añadido, pan blanco en exceso, quesos grasos a diario y comida rápida), cada uno con su sustituto permitido, y <strong>cuándo no comes</strong>: ventana de comidas por defecto <strong>07:00–21:00</strong>, cocina cerrada fuera de ahí y última comida 2-3 h antes de dormir. En <strong>Hoy</strong> verás el estado según la hora («puedes comer» o «cocina cerrada hasta las…») con cuenta atrás. Para <strong>cambiar los horarios</strong>, usa los campos «Cocina abre» y «Cocina cierra» de la tarjeta y pulsa «Guardar horarios». Si caes, pulsa <strong>«😬 He pecado»</strong>: se registra sin culpa y mañana sumas 1.500 pasos y proteína completa, nunca dejando de comer. Seguridad: firme pero sin humillarte; nada de ayunos extremos, purgas ni dietas por debajo de 1.200 kcal. Si tomas medicación o tienes una condición, coméntalo con tu médico; si te mareas, paras y consultas. Los avisos son dentro de la app al abrirla: la versión web no manda notificaciones con la app cerrada. Con el entrenador o el modo estricto activados verás también el <strong>🔥 Ánimo de hoy</strong>: mensajes para bajar kilos, mejorar el físico y la potencia sexual, con honestidad —perder grasa abdominal, dormir bien, entrenar fuerza y caminar suelen mejorar energía, circulación y libido en general, sin prometer resultados médicos ni tratar ninguna disfunción; si hay problemas persistentes, al médico—.')
    + sec('8. Progreso y comentarios de Muse', 'Gráficas de peso y pasos, tus entrenamientos guardados y tus metas. Pésate a la misma hora, mejor por la mañana. En <strong>Hoy</strong>, <strong>Progreso</strong> y <strong>Salud → Dispositivos</strong> verás los <strong>💬 Comentarios de Muse</strong>: tu entrenador comenta la tendencia de la báscula a 7 y 30 días, grasa y músculo si los apuntas, y tu reloj (pasos frente a objetivo, sueño y actividad). Son orientativos, sin diagnosticar; hoy con datos apuntados a mano y en la app Android con los datos automáticos de báscula y reloj.')
    + sec('9. Fotos de progreso cada 14 días', 'En <strong>Progreso → 📸 Fotos de progreso</strong>. Por defecto te recordaré cada <strong>14 días</strong> (puedes cambiarlo a 7 o 30 en el selector «Recordarme cada»); el aviso aparece en <strong>Hoy</strong> y en Progreso al abrir la app. Sube foto <strong>frontal</strong> y <strong>lateral</strong> con los botones 📷: se guardan con la fecha y tu peso de ese día. <strong>Cómo hacerlas comparables:</strong> misma luz, misma distancia a la cámara, misma postura relajada, misma ropa (o parecida), misma hora si puedes y el móvil apoyado a la altura del ombligo. <strong>Comparar:</strong> elige «Antes» y «Después» y mueve el deslizador. <strong>Privacidad:</strong> las fotos viven <strong>solo en tu móvil</strong> (IndexedDB), reducidas a 900 px para no llenar espacio; no se suben a ningún servidor y no van en la copia JSON. Puedes <strong>exportar</strong> cada foto como JPG o <strong>borrarla</strong> cuando quieras. Mi comentario será sobre tu constancia, sin diagnosticar ni juzgar tu cuerpo.')
    + sec('10. Tensión arterial', 'En <strong>Salud</strong>: con tu Beurer BM 28, mídete tras 5 minutos de reposo, adjunta si quieres una foto de la pantalla para mirarla y escribe las cifras confirmándolas. En esta versión la foto no se lee sola ni se guarda. Verás tu historial y la media de 7 días.')
    + sec('11. Medicación', 'Añade cada medicamento recetado con su dosis y horas. Marca la toma con un toque en Hoy; la app lleva tu cumplimiento y te avisa si quedan pocas pastillas. Nunca cambies una dosis por tu cuenta.')
    + sec('12. Calendario menstrual', 'Solo aparece si la mujer lo activa en Salud. Registra el primer día de cada regla y verás días fértiles, aviso ⚠ de máxima probabilidad, días de menor probabilidad (nunca cero) y aviso de retraso. No es un método anticonceptivo.')
    + sec('13. Dispositivos', 'Reloj Samsung, banda Polar H10, tensiómetros Beurer y báscula Medisana están previstos en la sección de dispositivos de Salud. Esta versión web/PWA aún no lee Health Connect ni se conecta por Bluetooth: apunta los datos a mano. La lectura automática llegará con la versión Android.')
    + sec('14. Cómo sincronizar tu Galaxy Watch', '<strong>Compatible:</strong> Galaxy Watch4, 4 Classic, 5, 5 Pro, 6, 6 Classic, FE, 7, Ultra, 8, 8 Classic, 9 y Ultra2, siempre que Samsung Health comparta con Health Connect en tu móvil.<br><br><strong>Paso 1. En Samsung Health:</strong> abre Samsung Health → Ajustes → Health Connect. Activa la sincronización y comparte <strong>pasos, frecuencia cardiaca, sueño y ejercicio</strong>.<br><strong>Paso 2. En la app Android de ELDOMTECS Salud:</strong> entra en Salud → Dispositivos → Galaxy Watch → Conectar con Health Connect y permite la lectura de esos datos. En esta versión web/PWA ese botón aún no lee datos: la lectura automática es de la versión Android.<br><strong>Paso 3. Comprobar que sincroniza:</strong> mira los pasos de hoy en Samsung Health y compáralos con los de la app. Si no coinciden, abre Samsung Health para forzar la sincronización, espera unos minutos y vuelve a abrir la app. Revisa también en Ajustes de Android → Health Connect → Permisos que Samsung Health puede escribir y ELDOMTECS Salud puede leer.<br><br><strong>Qué datos llegan:</strong> pasos, sueño, frecuencia cardiaca y entrenamientos, con la distancia y las calorías de cada ejercicio.<br><strong>Qué no llega por esta vía:</strong> la frecuencia cardiaca en reposo y la distancia diaria fuera de ejercicio no pasan por Health Connect desde Samsung Health; si la app estima algo parecido de noche, irá etiquetado como estimación, nunca como dato del reloj. ECG, tensión arterial y composición corporal propietarios de Samsung tampoco pasan de forma fiable, así que no se prometen en la app. Apunta a mano lo que falte; la edición manual siempre seguirá disponible.')
    + sec('15. Cómo emparejar y usar tu báscula', '<strong>Báscula recomendada:</strong> Medisana BS 444 Connect, por Bluetooth directo. <strong>Ojo:</strong> la Xiaomi S400 no es Bluetooth directo limpio: exige registro en Mi Home y una clave, por eso no se recomienda para este uso.<br><br><strong>Paso 1. Encender:</strong> pon la báscula sobre suelo duro y plano (nunca alfombra), pulsa o súbete un segundo para despertarla y espera a que marque 0,0.<br><strong>Paso 2. Emparejar:</strong> en tu móvil activa el Bluetooth. La primera vez, sigue las instrucciones de la báscula para ponerla en modo emparejamiento y selecciónala cuando aparezca; si pide PIN, prueba 0000 o 1234 según su manual. No la emparejes desde los ajustes de Bluetooth si su manual dice que se enlaza desde la app: cada modelo manda.<br><strong>Paso 3. Pesarte bien:</strong> por la mañana, tras ir al baño y antes de desayunar, descalzo, siempre en el mismo sitio y a la misma hora. Súbete, quédate quieto con los pies en los electrodos y espera a que el número se fije. La composición corporal (grasa, músculo, agua) necesita pies descalzos y es solo orientativa: cambia con la hidratación, no te obsesiones con un día suelto, mira la tendencia de semanas.<br><strong>Paso 4. Apuntarlo:</strong> en esta versión web/PWA la báscula aún no se conecta sola: apunta peso, grasa, músculo y agua a mano en <strong>Hoy → + Peso</strong> o en Progreso. La lectura automática por Bluetooth llegará con la versión Android; hasta entonces, el dato a mano manda igual.')
    + sec('16. Copia de seguridad y médico', 'En Perfil o Salud puedes exportar una copia JSON, importarla en otro móvil e imprimir el resumen para tu médico. Haz copia de vez en cuando: si borras la app, los datos se van con ella.')
    + sec('17. Instalar la app', 'En Chrome Android, abre el menú ⋮ y toca «Instalar app» o «Añadir a pantalla de inicio». Quedará como una app más y funcionará sin conexión.')
    + sec('18. Seguridad y aviso legal', esc(SAFETY_LEGAL) + ' ' + esc(STOP_WARNING))
    + '<p class="muted small">Esta app orienta sobre hábitos saludables; no diagnostica ni sustituye a tu médico.</p>'
    + '<p class="muted small"><a href="privacidad.html" target="_blank" rel="noopener">Política de privacidad</a></p>'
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
      bindTrainerCard();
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
  let recargando = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (recargando) return; recargando = true; window.location.reload();
  });
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js')
      .then((reg) => reg.update())
      .catch(() => { /* sin conexión o file://: la app sigue funcionando */ });
  });
}
render();
loadProgressPhotos().then(() => { if (view === 'hoy' || view === 'progreso') render(); });
