/**
 * Desde 100 — proxy de IA (Google Apps Script, gratis).
 *
 * Recibe la foto del plato (o una pregunta escrita) y la envía a tus IAs EN ORDEN:
 * si la primera falla o se quedó sin cuota, prueba la siguiente.
 * Orden por defecto: Gemini → Groq → Z.ai → Cohere (con plan gratis) → OpenAI → Claude (de pago).
 *
 * Propiedades del script (Configuración del proyecto → Propiedades del script).
 * Solo guarda las claves de las IAs que tengas; las que falten se saltan.
 *   APP_TOKEN          obligatoria · contraseña larga inventada por ti; la misma va en la app
 *   GEMINI_API_KEY     clave de Google AI Studio
 *   GROQ_API_KEY       clave gratis de console.groq.com
 *   ZAI_API_KEY        clave gratis de z.ai (usa GLM-4.6V-Flash, gratis y lee fotos)
 *   COHERE_API_KEY     clave de prueba gratis de dashboard.cohere.com (uso personal, unas 1.000 llamadas al mes)
 *   OPENAI_API_KEY     clave de platform.openai.com
 *   ANTHROPIC_API_KEY  clave de console.anthropic.com
 *   AI_ORDER           opcional · orden con fotos. Por defecto "gemini,groq,zai,cohere,openai,claude"
 *   AI_ORDER_TEXT      opcional · orden sin fotos (preguntas, descripciones). Por defecto "groq,gemini,zai,cohere,openai,claude" (Groq es el más rápido)
 *   GEMINI_THINKING    opcional · sin valor = razonamiento normal de Gemini; "low" = más rápido; "high" = más preciso y más lento
 *   GROQ_MODEL_VIS     opcional · modelo de Groq para fotos (por defecto qwen/qwen3.8-27b; si deja de existir busca otro solo)
 *   GEMINI_ALT         opcional · modelos de Gemini de reserva si el principal está saturado (por defecto gemini-3.1-flash-lite)
 *   GEMINI_MODEL       opcional · por defecto "gemini-3.5-flash-lite"
 *   GROQ_MODEL         opcional · modelo de Groq para texto (por defecto openai/gpt-oss-120b)
 *   ZAI_MODEL          opcional · por defecto "glm-4.6v-flash"
 *   COHERE_MODEL       opcional · por defecto "command-a-vision-07-2025"
 *   OPENAI_MODEL       opcional · por defecto "gpt-4o-mini" (económico con visión; cámbialo si OpenAI lo retira)
 *   CLAUDE_MODEL       opcional · por defecto "claude-sonnet-5-5" (buen equilibrio precio/visión)
 */

/* ---------- Esquema de respuesta común ---------- */
const PROPS = {
  name: { type: 'string', description: 'Nombre corto del plato en español' },
  kcal: { type: 'number' },
  protein: { type: 'number', description: 'gramos de proteína' },
  carbs: { type: 'number', description: 'gramos de carbohidratos' },
  fat: { type: 'number', description: 'gramos de grasa' },
  confidence: { type: 'string', enum: ['baja', 'media', 'alta'] },
  items: {
    type: 'array',
    items: {
      type: 'object',
      properties: { food: { type: 'string' }, grams: { type: 'number' }, kcal: { type: 'number' } },
      required: ['food', 'grams', 'kcal'],
      additionalProperties: false
    }
  },
  tip: { type: 'string', description: 'Consejo breve para una foto más precisa o para la meta de proteína' },
  ask: { type: 'string', description: 'UNA pregunta corta al usuario si un dato cambiaría mucho la estimación (aceite, salsa, relleno, tamaño); cadena vacía si no hace falta' }
};
const REQ = ['name', 'kcal', 'protein', 'carbs', 'fat', 'confidence', 'items', 'tip', 'ask'];
const PLATES = { peq: 'plato pequeño o de postre (~20 cm)', normal: 'plato llano normal (~26 cm)', grande: 'plato grande o bandeja (~30 cm o más)', bol: 'bol o tazón (~15 cm, hondo)', taper: 'táper o recipiente para llevar' };
const SCHEMA = { type: 'object', properties: PROPS, required: REQ, additionalProperties: false };

function geminiSchema(s) { // Gemini usa tipos en mayúscula y no admite additionalProperties
  const o = {};
  Object.keys(s).forEach(function (k) {
    if (k === 'additionalProperties') return;
    const v = s[k];
    if (k === 'type') o.type = String(v).toUpperCase();
    else if (v && typeof v === 'object' && !Array.isArray(v)) o[k] = geminiSchema(v);
    else o[k] = v;
  });
  return o;
}

/* ---------- Entrada ---------- */
let START = Date.now(); // para no pasarnos de tiempo dentro de una misma IA
function doPost(e) {
  try {
    const P = PropertiesService.getScriptProperties();
    if (!P.getProperty('APP_TOKEN')) return out({ error: 'proxy_sin_configurar' });
    const body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    if (body.token !== P.getProperty('APP_TOKEN')) return out({ error: 'no_autorizado' });
    if (body.mode === 'scale_push') return out(scalePush(P, body));
    if (body.mode === 'band_push') return out(bandPush(P, body));
    if (body.mode === 'scale_pull') return out({ ok: true, items: scaleList(P), tmb: scaleNum(P.getProperty('TMB')), band: bandAll(P) });

    const job = buildJob(body);
    if (job.error) return out(job);

    const vis = !!(job.imgs && job.imgs.length);
    const order = (vis ? (P.getProperty('AI_ORDER') || 'gemini,groq,zai,cohere,openai,claude')
                       : (P.getProperty('AI_ORDER_TEXT') || 'groq,gemini,zai,cohere,openai,claude')).split(',').map(function (x) { return x.trim(); });
    const fails = [], T0 = Date.now(); START = T0;
    // 2ª vuelta: solo las IAs que fallaron por saturación (429/5xx) y solo si queda tiempo
    let ronda = order;
    for (let v = 0; v < 2 && ronda.length; v++) {
      const otra = [];
      if (v) Utilities.sleep(2500);
      for (let i = 0; i < ronda.length; i++) {
        const fn = PROVIDERS[ronda[i]];
        if (!fn) continue;
        try {
          const r = fn(P, job);
          if (r) { r.provider = ronda[i]; r.ms = Date.now() - T0; if (fails.length) r.fallbacks = fails; return out(r); }
          fails.push(ronda[i] + ':sin_clave');
        } catch (err) {
          const m = String(err && err.message || err);
          if (/^http_(429|5\d\d)/.test(m)) otra.push(ronda[i]);
          fails.push(ronda[i] + ':' + m.slice(0, 130));
        }
      }
      ronda = Date.now() - T0 < 35000 ? otra : [];
    }
    return out({ error: 'todas_las_ias_fallaron', detail: fails });
  } catch (err) {
    return out({ error: String(err && err.message || err).slice(0, 200) });
  }
}

/* ---------- Báscula (Femmto → Salud → Atajo → aquí → app) ---------- */
function scaleList(P) { try { return JSON.parse(P.getProperty('SCALE') || '[]'); } catch (e) { return []; } }
function scaleNum(v) {
  if (v === null || v === undefined || v === '') return null;
  const m = String(v).replace(',', '.').match(/-?\d+(\.\d+)?/);
  return m ? parseFloat(m[0]) : null;
}
function scalePush(P, b) {
  const w = scaleNum(b.weight);
  if (w === null || w < 20 || w > 400) return { error: 'peso_invalido' };
  let bf = scaleNum(b.fat);
  if (bf !== null && bf <= 1.5) bf = Math.round(bf * 1000) / 10; // Salud puede mandar 0.326
  const lean = scaleNum(b.lean), bmi = scaleNum(b.bmi);
  let dt = b.date ? new Date(b.date) : new Date();
  if (isNaN(dt.getTime())) dt = new Date();
  const d = Utilities.formatDate(dt, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  const tmb = scaleNum(b.tmb);
  if (tmb !== null && tmb > 800 && tmb < 5000) P.setProperty('TMB', String(Math.round(tmb)));
  const item = { id: d + '|' + w, d: d, w: w, fat: bf, lean: lean, bmi: bmi, at: Date.now() };
  const L = scaleList(P).filter(function (x) { return x.id !== item.id; });
  L.push(item);
  P.setProperty('SCALE', JSON.stringify(L.slice(-40)));
  return { ok: true, guardado: item };
}

/* ---------- Pulsera (Mi Fitness → Salud → Atajo → aquí → app) ----------
   El atajo manda listas de texto, una muestra por línea:
   steps/steps_d (valor y fecha), sleep_v/sleep_s/sleep_e (fase, inicio, fin), hr (pulsaciones). */
function bandAll(P) { try { return JSON.parse(P.getProperty('BAND') || '{}'); } catch (e) { return {}; } }
function bandLines(v) { return (Array.isArray(v) ? v : String(v === null || v === undefined ? '' : v).split(/\r?\n/)).map(function (x) { return String(x).trim(); }).filter(String); }
function bandInt(v) { // "8.432", "8,432", "8 432 count", "8432.0"
  const m = String(v).match(/\d[\d.,\s\u00a0\u202f]*/); if (!m) return null;
  const t = m[0].trim().replace(/[.,]$/, '');
  return /^\d{1,3}([.,\s\u00a0\u202f]\d{3})+$/.test(t) ? parseInt(t.replace(/\D/g, ''), 10) : Math.round(parseFloat(t.replace(',', '.')));
}
function bandDate(v) { // solo ISO 8601 → {ms, day, h} en la hora local que trae el texto
  const m = String(v).match(/^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?\s*(Z|[+-]\d{2}:?\d{2})?)?/);
  if (!m) return null;
  const local = Date.parse(m[1] + 'T' + (m[2] || '12') + ':' + (m[3] || '00') + ':' + (m[4] || '00') + 'Z');
  return isNaN(local) ? null : { ms: local, day: m[1], h: +(m[2] || 12) };
}
function bandMin(list) { // minutos sin contar dos veces lo que se solapa
  let tot = 0, fin = 0;
  list.sort(function (a, b) { return a[0] - b[0]; }).forEach(function (x) { const i = Math.max(x[0], fin); if (x[1] > i) { tot += x[1] - i; fin = x[1]; } });
  return Math.round(tot / 60000);
}
function bandPush(P, b) {
  const all = bandAll(P), day = function (d) { return all[d] || (all[d] = {}); }, avisos = [], guardado = {};
  // Pasos: suma por día; nunca baja un total ya guardado (la primera fecha de la lista puede venir incompleta)
  const sv = bandLines(b.steps), sd = bandLines(b.steps_d), sum = {};
  if (sv.length !== sd.length) avisos.push('pasos: ' + sv.length + ' valores y ' + sd.length + ' fechas');
  else sv.forEach(function (v, i) { const n = bandInt(v), d = bandDate(sd[i]); if (!d) { if (!i) avisos.push('la fecha de los pasos no está en ISO 8601'); return; } if (n !== null) sum[d.day] = (sum[d.day] || 0) + n; });
  Object.keys(sum).forEach(function (d) { if (sum[d] > 0 && sum[d] < 100000) { day(d).steps = Math.max(all[d].steps || 0, sum[d]); guardado.pasos = all[d].steps; } });
  // Sueño: se agrupa en bloques (huecos de más de 90 min los separan). Siesta = empieza entre las 10:00 y las 19:59 y dura menos de 3 h.
  // La noche va al día en que te despiertas (si termina después de las 18:00 cuenta para mañana); la siesta, a su propio día.
  const v = bandLines(b.sleep_v), a = bandLines(b.sleep_s), z = bandLines(b.sleep_e), N = {}, siesta = {}, tramos = [], bloques = [];
  if (v.length !== a.length || v.length !== z.length) avisos.push('sueño: ' + v.length + ' fases, ' + a.length + ' inicios y ' + z.length + ' finales');
  else v.forEach(function (f, i) {
    const x = bandDate(a[i]), y = bandDate(z[i]);
    if (!x || !y) { if (!i) avisos.push('las fechas del sueño no están en ISO 8601'); return; }
    if (y.ms <= x.ms || y.ms - x.ms > 16 * 36e5) return;
    const k = /awake|despiert|vigilia/i.test(f) ? 'awake' : /in ?bed|en (la )?cama/i.test(f) ? null : /deep|profund/i.test(f) ? 'deep' : /rem/i.test(f) ? 'rem' : /core|light|liger|esencial|básic|principal/i.test(f) ? 'core' : 'otro';
    if (k) tramos.push([x.ms, y.ms, k]);
  });
  tramos.sort(function (x, y) { return x[0] - y[0]; }).forEach(function (q) {
    let g = bloques[bloques.length - 1];
    if (!g || q[0] - g.fin > 90 * 6e4) bloques.push(g = { fin: q[1], l: [] });
    g.l.push(q); g.fin = Math.max(g.fin, q[1]);
  });
  bloques.forEach(function (g) {
    const zz = g.l.filter(function (q) { return q[2] !== 'awake'; }); if (!zz.length) return;
    const ini = new Date(zz[0][0]).getUTCHours(), fin = Math.max.apply(null, zz.map(function (q) { return q[1]; })), min = bandMin(zz.slice());
    const dia = new Date(fin).toISOString().slice(0, 10);
    if (ini >= 10 && ini < 20 && min < 180) { siesta[dia] = (siesta[dia] || 0) + min; return; }
    const d = new Date(fin).getUTCHours() >= 18 ? new Date(Date.parse(dia + 'T12:00:00Z') + 864e5).toISOString().slice(0, 10) : dia;
    const n = N[d] || (N[d] = { all: [], deep: [], rem: [], core: [], awake: [], otro: [] });
    g.l.forEach(function (q) { n[q[2]].push([q[0], q[1]]); if (q[2] !== 'awake') n.all.push([q[0], q[1]]); });
  });
  Object.keys(siesta).forEach(function (d) { if (siesta[d] < 10) return; day(d).nap = Math.max(all[d].nap || 0, siesta[d]); guardado.siesta_min = all[d].nap; });
  const hrs = bandLines(b.hr).map(bandInt).filter(function (n) { return n >= 30 && n <= 220; }).sort(function (x, y) { return x - y; });
  let ult = null;
  Object.keys(N).sort().forEach(function (d) {
    const n = N[d]; if (!n.all.length) return;
    const t = bandMin(n.all.slice()), prev = all[d] && all[d].sleep;
    if (t < 20) return;
    ult = d;
    if (prev && prev.t > t) return; // ya teníamos la noche más completa
    const hm = function (ms) { return new Date(ms).toISOString().slice(11, 16); };
    day(d).sleep = { t: t, deep: bandMin(n.deep), rem: bandMin(n.rem), core: bandMin(n.core), awake: bandMin(n.awake),
      s: hm(Math.min.apply(null, n.all.map(function (q) { return q[0]; }))), e: hm(Math.max.apply(null, n.all.map(function (q) { return q[1]; }))) };
  });
  // Pulso en reposo aproximado: percentil 10 de las últimas 24 h, solo si hubo sueño registrado
  if (ult) { guardado.sueno_min = all[ult].sleep.t; if (hrs.length >= 20) { day(ult).hr = hrs[Math.floor(hrs.length * 0.1)]; guardado.pulso_reposo = all[ult].hr; } }
  const keep = {}; Object.keys(all).filter(function (d) { return Object.keys(all[d]).length; }).sort().slice(-21).forEach(function (d) { keep[d] = all[d]; });
  P.setProperty('BAND', JSON.stringify(keep));
  const r = { ok: Object.keys(guardado).length > 0, guardado: guardado };
  if (avisos.length) r.avisos = avisos;
  if (!r.ok) r.error = 'sin_datos';
  return r;
}

function doGet() { return out({ ok: true, servicio: 'desde100-ia' }); }
function out(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

function buildJob(body) {
  const ctx = [];
  if (body.name) ctx.push('El usuario cree que es: ' + String(body.name).slice(0, 80) + '.');
  if (body.tags && body.tags.length) ctx.push('Etiquetas: ' + body.tags.slice(0, 8).join(', ') + '.');
  if (body.note) ctx.push('Nota: ' + String(body.note).slice(0, 300) + '.');
  if (body.plate && PLATES[body.plate]) ctx.push('Tamaño del recipiente indicado por el usuario: ' + PLATES[body.plate] + '.');
  else ctx.push('El usuario no indicó el tamaño del plato: dedúcelo de la imagen.');
  if (body.prev) ctx.push('Tu estimación anterior fue: ' + JSON.stringify(body.prev).slice(0, 900) + '. Parte de ella y aplica las correcciones del usuario; recalcula los totales.');
  if (body.answer) ctx.push('Correcciones o respuestas del usuario (tienen prioridad sobre lo que ves o supones): ' + String(body.answer).slice(0, 600) + '. No vuelvas a preguntar lo mismo; si ya está claro, ask = "".');

  // Conversación corta que manda la app (temporal: se borra al registrar una comida o tras 45 min): así cualquier IA continúa donde iba la otra
  const hist = (Array.isArray(body.history) ? body.history : []).slice(-8).map(function (m) {
    return (m && m.r === 'a' ? 'Asistente: ' : 'Usuario: ') + String(m && m.t || '').slice(0, 1200);
  }).join('\n');
  const histTxt = hist ? '\n\nConversación previa con este usuario (continúa desde aquí, sin repetir lo ya dicho y sin saludar de nuevo):\n' + hist : '';
  const left = body.kcalLeft ? ' Hoy le quedan ~' + Math.round(body.kcalLeft) + ' kcal y ~' + Math.round(body.protLeft || 0) + ' g de proteína.' : '';

  if (body.mode === 'ask') {
    const q = String(body.question || '').trim().slice(0, 1500);
    if (!q) return { error: 'sin_pregunta' };
    return {
      mode: 'ask',
      text: 'Eres el asistente de nutrición y entrenamiento de la app Desde 100: recomposición corporal, ' +
        'hombre de 26 años, ~100 kg, rodilla sensible (sin saltos). Responde en español, breve (máx. 120 palabras), ' +
        'práctico y con cantidades caseras (tazas, cucharadas, palmas) porque no tiene balanza. ' +
        'No des diagnósticos médicos; si hay dolor o síntomas, recomienda médico o fisioterapeuta. ' +
        'No menciones qué modelo o empresa de IA eres.' + left + histTxt + '\n\nNuevo mensaje del usuario: ' + q
    };
  }

  if (body.mode === 'recipes') {
    const ims = [];
    (Array.isArray(body.images) ? body.images : []).slice(0, 3).forEach(function (u) {
      const m = String(u || '').match(/^data:(image\/[a-z+]+);base64,(.+)$/);
      if (m) ims.push({ mime: m[1], b64: m[2], dataUrl: u });
    });
    if (!ims.length) return { error: 'sin_imagen' };
    const extra = [];
    if (body.note) extra.push('Indicaciones del usuario: ' + String(body.note).slice(0, 300) + '.');
    if (body.kcalLeft) extra.push('Le quedan ~' + Math.round(body.kcalLeft) + ' kcal y ~' + Math.round(body.protLeft || 0) + ' g de proteína para hoy; ajusta las porciones a eso.');
    extra.push('No menciones qué modelo o empresa de IA eres.');
    return {
      mode: 'recipes', imgs: ims,
      text: 'Eres cocinero y nutricionista de la app Desde 100 (recomposición corporal, hombre de 26 años, ~100 kg, ' +
        'objetivo: perder grasa y mantener músculo; proteína alta). Mira ' + (ims.length > 1 ? 'las fotos (nevera, despensa o ingredientes)' : 'la foto (nevera, despensa o ingredientes)') +
        ' y: 1) lista en una línea los ingredientes que reconoces; 2) propón 3 recetas FÁCILES y saludables (máx. 25 min, ' +
        'utensilios de casa, nada frito en mucho aceite) usando sobre todo lo que se ve; puedes suponer básicos (sal, especias, aceite, huevos si no se ven, dilo). ' +
        'Para cada receta: **nombre**, tiempo, ingredientes con medidas caseras (tazas, cucharadas, palmas; no tiene balanza), 3–5 pasos cortos, ' +
        'y "≈ kcal · g proteína" por porción. Prioriza la que más proteína tenga. Español, formato con viñetas, máx. 320 palabras, sin títulos con #. ' +
        extra.join(' ') + histTxt
    };
  }

  if (body.mode === 'pick') { // el usuario confirmó en el chat qué va a comer → plato con kcal y macros para registrarlo
    if (!hist) return { error: 'sin_conversacion' };
    return {
      mode: 'photo', imgs: [],
      text: 'Eres nutricionista. Lee la conversación y devuelve el plato que el usuario decidió comer: la ÚLTIMA propuesta del asistente, ' +
        'con los cambios que el usuario pidió. Si el asistente dio varias opciones y el usuario no eligió, toma la primera. ' +
        'Estima kcal y macros de UNA porción tal como se recomendó (medidas caseras → gramos), con el aceite de cocción. ' +
        'name = nombre corto del plato; items = cada ingrediente con gramos y kcal; tip = consejo de 1 frase; ask = "". Responde en español con el JSON pedido.' + histTxt
    };
  }

  if (body.mode === 'describe') { // sin foto: el usuario describe lo que comió
    const desc = String(body.desc || body.name || '').trim().slice(0, 800);
    if (!desc) return { error: 'sin_descripcion' };
    return {
      mode: 'photo', imgs: [],
      text: 'Eres nutricionista. El usuario NO tiene foto: describió lo que comió así: "' + desc + '". ' +
        'Convierte cada alimento en gramos (medidas caseras: taza ≈ 150–200 g de arroz cocido, palma de carne ≈ 120 g, arepa mediana ≈ 100 g, cucharada de aceite ≈ 13 g) ' +
        'y estima kcal y macros de TODO lo descrito. Si no dice cantidad, asume una porción normal para un hombre adulto de ~100 kg. ' +
        'Incluye aceite de cocción si dice frito, salteado o "con mantequilla". Si falta un dato que cambia mucho el resultado (cantidad, frito o no, bebida con azúcar), ' +
        'haz UNA pregunta corta en ask; si no, ask = "". name = nombre corto del plato. Responde en español con el JSON pedido. ' + ctx.join(' ').replace('El usuario no indicó el tamaño del plato: dedúcelo de la imagen.', '')
    };
  }

  const raw = (Array.isArray(body.images) && body.images.length ? body.images : [body.image]).slice(0, 5);
  const imgs = [];
  let total = 0;
  raw.forEach(function (u) {
    const m = String(u || '').match(/^data:(image\/[a-z+]+);base64,(.+)$/);
    if (m) { imgs.push({ mime: m[1], b64: m[2], dataUrl: u }); total += m[2].length; }
  });
  if (!imgs.length) return { error: 'sin_imagen' };
  if (total > 6000000) return { error: 'imagen_muy_grande' };
  return {
    mode: 'photo', imgs: imgs,
    text: 'Eres nutricionista. Analiza ' + (imgs.length > 1 ? 'las ' + imgs.length + ' fotos (son de UNA misma comida: pueden ser vistas distintas del mismo plato o sus partes, como bebida, postre o acompañantes; combínalas y NO cuentes dos veces lo que aparece en varias)' : 'la foto') +
      ' y estima la ración COMPLETA que se ve en el plato. ' +
      'El usuario no tiene balanza y no se sirve él mismo, así que estima los gramos de cada alimento ' +
      'con referencias de tamaño (plato llano ≈ 26 cm, cubiertos, vaso, mano). Incluye aceite de cocción, ' +
      'salsas, fritos y bebidas visibles. Si dudas entre dos tamaños, elige el intermedio. ' +
      'Responde en español con el JSON pedido. ' + (body.desc ? 'El usuario lo describe así: "' + String(body.desc).slice(0, 800) + '". ' : '') + ctx.join(' ')
  };
}

/* ---------- Proveedores (devuelven null si no hay clave; lanzan error si fallan) ---------- */
const PROVIDERS = {
  gemini: function (P, job) {
    const key = P.getProperty('GEMINI_API_KEY'); if (!key) return null;
    const model = P.getProperty('GEMINI_MODEL') || 'gemini-3.5-flash-lite';
    const parts = [{ text: job.text }];
    if (job.imgs) job.imgs.forEach(function (im) { parts.push({ inline_data: { mime_type: im.mime, data: im.b64 } }); });
    const req = { contents: [{ parts: parts }], generationConfig: { temperature: 0.2 } };
    if (job.mode === 'photo') { req.generationConfig.responseMimeType = 'application/json'; req.generationConfig.responseSchema = geminiSchema(SCHEMA); }
    // Por defecto Gemini razona a su manera (más preciso). Con GEMINI_THINKING = low responde más rápido
    const think = P.getProperty('GEMINI_THINKING') || 'off';
    if (think !== 'off') req.generationConfig.thinkingConfig = { thinkingLevel: think };
    const url = 'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':generateContent';
    const urlOf = function (m) { return 'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(m) + ':generateContent'; };
    let j;
    try { j = call(url, { 'x-goog-api-key': key }, req); }
    catch (err) {
      if (req.generationConfig.thinkingConfig && /^http_400/.test(err.message)) { // el modelo no admite ese ajuste → lo quitamos y lo recordamos
        delete req.generationConfig.thinkingConfig; P.setProperty('GEMINI_THINKING', 'off');
        j = call(url, { 'x-goog-api-key': key }, req);
      } else if (/^http_(429|500|503|504)/.test(err.message)) { // "alta demanda": probamos otros modelos de Gemini
        const alts = (P.getProperty('GEMINI_ALT') || 'gemini-3.1-flash-lite').split(',').map(function (x) { return x.trim(); }).filter(function (m) { return m && m !== model; });
        let last = err;
        delete req.generationConfig.thinkingConfig;
        for (let k = 0; k < alts.length && !j && Date.now() - START < 20000; k++) {
          try { j = call(urlOf(alts[k]), { 'x-goog-api-key': key }, req); } catch (e2) { last = e2; }
        }
        if (!j) throw last;
      } else throw err;
    }
    const c = (j.candidates || [])[0];
    const text = c && c.content ? c.content.parts.map(function (p) { return p.text || ''; }).join('') : '';
    return finish(job, text);
  },

  groq: function (P, job) {
    const key = P.getProperty('GROQ_API_KEY'); if (!key) return null;
    const vis = !!(job.imgs && job.imgs.length), slot = vis ? 'GROQ_MODEL_AUTO_VIS' : 'GROQ_MODEL_AUTO';
    const url = 'https://api.groq.com/openai/v1/chat/completions', opt = { maxImgs: 3, max: 2000 }; // Groq acepta hasta 3 fotos
    const model = (vis ? P.getProperty('GROQ_MODEL_VIS') : P.getProperty('GROQ_MODEL')) || P.getProperty(slot) ||
                  (vis ? 'qwen/qwen3.8-27b' : 'openai/gpt-oss-120b');
    try { return groqCall(url, key, model, job, opt); } catch (err) {
      const gone = /^http_404|model_(not_found|decommissioned)|does not exist|decommissioned/i.test(err.message);
      const noImg = vis && /^http_400/.test(err.message) && /image|vision|multimodal|content must be a string/i.test(err.message);
      if (!gone && !noImg) throw err;
      // ese modelo ya no existe o no lee fotos → probamos otros de la lista de Groq y guardamos el que sirva
      const cands = groqPick(key, vis, model);
      if (!cands.length) throw new Error(vis ? 'Groq hoy no tiene un modelo gratis que lea fotos' : err.message);
      let last = err;
      for (let k = 0; k < cands.length && k < 3; k++) {
        try { const r = groqCall(url, key, cands[k], job, opt); P.setProperty(slot, cands[k]); return r; } catch (e2) { last = e2; }
      }
      throw last;
    }
  },

  zai: function (P, job) {
    const key = (P.getProperty('ZAI_API_KEY') || '').replace(/\s+/g, ''); if (!key) return null;
    if (!/^[^.]+\.[^.]+$/.test(key)) throw new Error('ZAI_API_KEY incompleta: debe ser ID.secreto, con un punto en medio');
    const url = 'https://api.z.ai/api/paas/v4/chat/completions', model = P.getProperty('ZAI_MODEL') || 'glm-4.6v-flash';
    const opt = { maxImgs: 3, max: 2000, secs: 20, noFormat: true, extra: { thinking: { type: 'disabled' } } };
    try { return compat(url, key, model, job, opt); } catch (err) {
      if (!job.imgs || !job.imgs.length || !/^http_400/.test(err.message)) throw err;
      opt.b64 = true; return compat(url, key, model, job, opt); // algunas versiones piden la foto en base64 sin prefijo
    }
  },

  cohere: function (P, job) {
    const key = P.getProperty('COHERE_API_KEY'); if (!key) return null;
    return compat('https://api.cohere.com/v2/chat', key, P.getProperty('COHERE_MODEL') || 'command-a-vision-07-2025', job, { maxImgs: 3, max: 1500, secs: 20, noFormat: true });
  },

  openai: function (P, job) {
    const key = P.getProperty('OPENAI_API_KEY'); if (!key) return null;
    const content = [{ type: 'text', text: job.text }];
    if (job.imgs) job.imgs.forEach(function (im) { content.push({ type: 'image_url', image_url: { url: im.dataUrl } }); });
    const req = { model: P.getProperty('OPENAI_MODEL') || 'gpt-4o-mini', messages: [{ role: 'user', content: content }] };
    if (job.mode === 'photo') req.response_format = { type: 'json_schema', json_schema: { name: 'comida', strict: true, schema: SCHEMA } };
    const j = call('https://api.openai.com/v1/chat/completions', { Authorization: 'Bearer ' + key }, req);
    const text = j.choices && j.choices[0] && j.choices[0].message ? j.choices[0].message.content : '';
    return finish(job, text);
  },

  claude: function (P, job) {
    const key = P.getProperty('ANTHROPIC_API_KEY'); if (!key) return null;
    const content = [];
    if (job.imgs) job.imgs.forEach(function (im) { content.push({ type: 'image', source: { type: 'base64', media_type: im.mime, data: im.b64 } }); });
    content.push({ type: 'text', text: job.text });
    const req = {
      model: P.getProperty('CLAUDE_MODEL') || 'claude-sonnet-5-5',
      max_tokens: 16000,
      messages: [{ role: 'user', content: content }],
      output_config: { effort: 'medium' },
      fallbacks: 'default' // si Claude rechaza la petición por seguridad, la API la reintenta en otro modelo
    };
    if (job.mode === 'photo') req.output_config.format = { type: 'json_schema', schema: SCHEMA };
    const j = call('https://api.anthropic.com/v1/messages',
      { 'x-api-key': key, 'anthropic-version': '2026-10-21', 'anthropic-beta': 'server-side-fallback-2026-07-01' }, req);
    if (j.stop_reason === 'refusal') throw new Error('rechazo');
    const text = (j.content || []).filter(function (b) { return b.type === 'text'; }).map(function (b) { return b.text; }).join('');
    return finish(job, text);
  }
};

function groqModels(key) {
  const r = UrlFetchApp.fetch('https://api.groq.com/openai/v1/models', { headers: { Authorization: 'Bearer ' + key }, muteHttpExceptions: true, timeoutSeconds: 8 });
  if (r.getResponseCode() !== 200) return [];
  return (JSON.parse(r.getContentText()).data || []).filter(function (m) { return m.active !== false; }).map(function (m) { return m.id; });
}
/* El plan gratis de Groq limita los tokens por minuto (cuenta fotos + respuesta reservada):
   si "no cabe", reintentamos con menos fotos y menos respuesta. */
function groqCall(url, key, model, job, opt) {
  const n = job.imgs ? job.imgs.length : 0, pasos = [opt];
  if (n > 2) pasos.push({ maxImgs: 2, max: 1300 });
  pasos.push({ maxImgs: 1, max: 900 });
  let last;
  for (let k = 0; k < pasos.length; k++) {
    try { return compat(url, key, model, job, pasos[k]); } catch (err) {
      last = err;
      if (!/^http_413|too large/i.test(err.message)) throw err;
    }
  }
  throw last;
}
function groqPick(key, vis, avoid) { // lista ordenada de candidatos
  const ids = groqModels(key).filter(function (id) { return id !== avoid && !/whisper|tts|guard|playai|orpheus|compound|embed/i.test(id); });
  const prefs = vis ? [/qwen.*(vl|omni|3\.[5-9]|[4-9]\.)/i, /llama-4|scout|maverick/i, /vision|vl\b|-vl|muse|gemma-?3|kimi.*vl|pixtral|llava/i]
                    : [/gpt-oss-120b/i, /llama-3\.3-70b/i, /llama-4/i, /qwen|kimi|gpt-oss/i, /./];
  const out = [];
  prefs.forEach(function (re) { ids.forEach(function (id) { if (re.test(id) && out.indexOf(id) < 0) out.push(id); }); });
  return out;
}

/* IAs gratis con el mismo formato que OpenAI: piden "solo JSON" y les describimos los campos en el texto */
const JSON_HINT = ' Responde SOLO con un objeto JSON válido (sin texto alrededor) con estas claves: ' +
  'name (texto), kcal, protein, carbs, fat (números, gramos), confidence ("baja"|"media"|"alta"), ' +
  'items (lista de {food, grams, kcal}), tip (texto), ask (texto, o "" si no hace falta preguntar).';
function compat(url, key, model, job, opt) {
  opt = opt || {};
  const content = [{ type: 'text', text: job.text + (job.mode === 'photo' ? JSON_HINT : '') }];
  if (job.imgs) job.imgs.slice(0, opt.maxImgs || 5).forEach(function (im) { const iu = { url: opt.b64 ? im.b64 : im.dataUrl }; if (opt.detail) iu.detail = opt.detail; content.push({ type: 'image_url', image_url: iu }); });
  const hasImg = !!(job.imgs && job.imgs.length);
  const req = { model: model, messages: [{ role: 'user', content: hasImg ? content : content[0].text }], temperature: 0.2, max_tokens: opt.max || (job.mode === 'photo' ? 900 : 1200) };
  if (opt.extra) Object.keys(opt.extra).forEach(function (k) { req[k] = opt.extra[k]; });
  if (job.mode === 'photo' && !opt.noFormat) req.response_format = { type: 'json_object' };
  const raw = callRaw(url, { Authorization: 'Bearer ' + key, Accept: 'application/json' }, req, opt.secs);
  let text, why = '';
  try {
    const j = JSON.parse(raw), ch = j.choices && j.choices[0];
    text = ch && ch.message ? ch.message.content : (j.message && j.message.content) || ''; // Cohere no usa "choices"
    why = ch ? (ch.finish_reason || '') : String((j.error && j.error.message) || '').slice(0, 60);
  } catch (e) { why = 'no es una respuesta de IA'; }
  if (Array.isArray(text)) text = text.map(function (p) { return p.text || ''; }).join('');
  text = String(text || '').replace(/<think>[\s\S]*?<\/think>/g, '').replace(/<\|(begin|end)_of_box\|>/g, '').trim(); // algunos modelos incluyen su razonamiento
  if (job.mode === 'photo') { const m = String(text || '').match(/\{[\s\S]*\}/); text = m ? m[0] : ''; }
  if (!text) throw new Error('sin_respuesta' + (why ? ' (' + why + ')' : ''));
  return finish(job, text);
}

function errInfo(r) { // motivo corto que da la IA (sin datos personales) para poder diagnosticar
  try { const j = JSON.parse(r.getContentText()); const e = j.error || j; return ' ' + String(e.message || e.code || e.status || '').replace(/ in organization `[^`]*`/g, '').replace(/ service tier `[^`]*`/g, '').slice(0, 170); } catch (x) { return ''; }
}

/* Google espera hasta 360 s por llamada si no se le pone tope: aquí máx. 24 s por IA y 60 s en total,
   así una IA colgada no impide que conteste la siguiente (la app corta a los 75 s). */
const MAX_CALL = 24, MAX_TOTAL = 60;
function post(url, headers, payload, tope) {
  const secs = Math.min(tope || MAX_CALL, Math.floor(MAX_TOTAL - (Date.now() - START) / 1000));
  if (secs < 4) throw new Error('sin_tiempo');
  const t0 = Date.now();
  try {
    return UrlFetchApp.fetch(url, { method: 'post', contentType: 'application/json', headers: headers, payload: JSON.stringify(payload), muteHttpExceptions: true, timeoutSeconds: secs });
  } catch (err) {
    if (Date.now() - t0 > (secs - 2) * 1000) throw new Error('tardó más de ' + secs + ' s');
    throw err;
  }
}

function callRaw(url, headers, payload, tope) {
  const r = post(url, headers, payload, tope);
  const code = r.getResponseCode();
  if (code !== 200) throw new Error('http_' + code + errInfo(r));
  return r.getContentText();
}

function call(url, headers, payload) {
  const r = post(url, headers, payload);
  const code = r.getResponseCode();
  if (code !== 200) throw new Error('http_' + code + errInfo(r)); // 429 = sin cuota → se prueba la siguiente IA
  return JSON.parse(r.getContentText());
}

function finish(job, text) {
  if (!text) throw new Error('sin_respuesta');
  if (job.mode === 'ask' || job.mode === 'recipes') return { answer: text.trim() };
  return JSON.parse(text);
}

/* ---------- Ejecútala desde el editor para autorizar y comprobar tus claves ---------- */
function probarClaves() {
  const P = PropertiesService.getScriptProperties();
  ['gemini', 'groq', 'zai', 'cohere', 'openai', 'claude'].forEach(function (k) {
    try {
      const t0 = Date.now(); START = t0;
      const r = PROVIDERS[k](P, { mode: 'ask', text: 'Responde solo: OK' });
      Logger.log(k + ': ' + (r ? 'OK → ' + r.answer.slice(0, 40) + ' (' + ((Date.now() - t0) / 1000).toFixed(1) + ' s)' : 'sin clave (se salta)'));
    } catch (err) {
      Logger.log(k + ': ERROR ' + err.message);
      if (k === 'groq' && P.getProperty('GROQ_API_KEY')) Logger.log('groq modelos disponibles: ' + groqModels(P.getProperty('GROQ_API_KEY')).join(', '));
    }
  });
}

/* ---------- Prueba con una foto de comida: cada modelo por separado (ejecútala desde el editor) ---------- */
function probarFoto() {
  const P = PropertiesService.getScriptProperties();
  const blob = UrlFetchApp.fetch('https://images.unsplash.com/photo-1512058564366-18510be2db19?w=640&q=70').getBlob();
  const img = 'data:image/jpeg;base64,' + Utilities.base64Encode(blob.getBytes());
  const job = buildJob({ images: [img, img, img], desc: 'Plato de arroz con pollo y un vaso de gaseosa' });
  const ok = [];
  function probar(nombre, fn) {
    const t0 = Date.now(); START = t0;
    try {
      const r = fn(); const s = ((Date.now() - t0) / 1000).toFixed(1);
      Logger.log('✅ ' + nombre + ' → ' + r.name + ' · ' + r.kcal + ' kcal · P' + r.protein + ' C' + r.carbs + ' G' + r.fat + ' (' + s + ' s)');
      ok.push(nombre + ' ' + s + ' s');
    } catch (e) {
      Logger.log('❌ ' + nombre + ' → ' + String(e && e.message || e).slice(0, 180) + ' (' + ((Date.now() - t0) / 1000).toFixed(1) + ' s)');
    }
  }
  const gk = P.getProperty('GEMINI_API_KEY');
  if (gk) {
    const gm = [P.getProperty('GEMINI_MODEL') || 'gemini-3.5-flash-lite'].concat(
      (P.getProperty('GEMINI_ALT') || 'gemini-3.1-flash-lite').split(','));
    gm.forEach(function (m) {
      m = m.trim();
      probar('Gemini ' + m, function () {
        const parts = [{ text: job.text }];
        job.imgs.forEach(function (im) { parts.push({ inline_data: { mime_type: im.mime, data: im.b64 } }); });
        const j = call('https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(m) + ':generateContent', { 'x-goog-api-key': gk },
          { contents: [{ parts: parts }], generationConfig: { temperature: 0.2, responseMimeType: 'application/json', responseSchema: geminiSchema(SCHEMA) } });
        const c = (j.candidates || [])[0];
        return finish(job, c && c.content ? c.content.parts.map(function (p) { return p.text || ''; }).join('') : '');
      });
    });
  } else Logger.log('— Gemini: sin clave');
  const qk = P.getProperty('GROQ_API_KEY');
  if (qk) {
    const cur = P.getProperty('GROQ_MODEL_VIS') || P.getProperty('GROQ_MODEL_AUTO_VIS') || 'qwen/qwen3.8-27b';
    [cur].concat(groqPick(qk, true, cur)).slice(0, 5).forEach(function (m) {
      probar('Groq ' + m, function () { return groqCall('https://api.groq.com/openai/v1/chat/completions', qk, m, job, { maxImgs: 3, max: 2000 }); });
    });
  } else Logger.log('— Groq: sin clave');
  [['Z.ai', 'zai', 'ZAI_API_KEY'], ['Cohere', 'cohere', 'COHERE_API_KEY']].forEach(function (x) {
    if (P.getProperty(x[2])) probar(x[0], function () { return PROVIDERS[x[1]](P, job); });
    else Logger.log('— ' + x[0] + ': sin clave (se salta)');
  });
  Logger.log('Funcionan: ' + (ok.length ? ok.join(' · ') : 'ninguno'));
}

/* ---------- Lista los modelos que ven tus claves (ejecútala desde el editor; no gasta cuota de IA) ---------- */
function verModelos() {
  const P = PropertiesService.getScriptProperties();
  function lista(nombre, prop, url, headers, leer) {
    const key = P.getProperty(prop);
    if (!key) { Logger.log('— ' + nombre + ': sin clave'); return; }
    try {
      const r = UrlFetchApp.fetch(url, { headers: headers(key), muteHttpExceptions: true, timeoutSeconds: 20 });
      if (r.getResponseCode() !== 200) throw new Error('http_' + r.getResponseCode() + errInfo(r));
      const ids = leer(JSON.parse(r.getContentText())).sort();
      Logger.log(nombre + ' (' + ids.length + '):\n' + ids.join('\n'));
    } catch (e) { Logger.log('❌ ' + nombre + ' → ' + String(e && e.message || e).slice(0, 140)); }
  }
  lista('Gemini', 'GEMINI_API_KEY', 'https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000',
    function (k) { return { 'x-goog-api-key': k }; },
    function (j) { return (j.models || []).filter(function (m) { return (m.supportedGenerationMethods || []).indexOf('generateContent') >= 0; }).map(function (m) { return m.name.replace('models/', ''); }); });
  lista('Groq', 'GROQ_API_KEY', 'https://api.groq.com/openai/v1/models',
    function (k) { return { Authorization: 'Bearer ' + k }; },
    function (j) { return (j.data || []).filter(function (m) { return m.active !== false; }).map(function (m) { return m.id; }); });

}
