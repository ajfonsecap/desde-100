/**
 * Desde 100 — proxy de visión con Gemini (Google Apps Script, gratis).
 *
 * La app envía la foto del plato aquí; este script la pasa a Gemini con tu clave
 * (guardada solo en las propiedades del script) y devuelve kcal, macros y el
 * desglose de alimentos con gramos estimados.
 *
 * Propiedades del script (Configuración del proyecto → Propiedades del script):
 *   GEMINI_API_KEY  obligatoria · tu clave de Google AI Studio
 *   APP_TOKEN       obligatoria · una contraseña larga inventada por ti; la misma va en la app
 *   GEMINI_MODEL    opcional    · por defecto "gemini-flash-latest"
 */

const SCHEMA = {
  type: 'OBJECT',
  properties: {
    name: { type: 'STRING', description: 'Nombre corto del plato en español' },
    kcal: { type: 'NUMBER' },
    protein: { type: 'NUMBER', description: 'gramos' },
    carbs: { type: 'NUMBER', description: 'gramos' },
    fat: { type: 'NUMBER', description: 'gramos' },
    confidence: { type: 'STRING', enum: ['baja', 'media', 'alta'] },
    items: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: { food: { type: 'STRING' }, grams: { type: 'NUMBER' }, kcal: { type: 'NUMBER' } },
        required: ['food', 'grams', 'kcal']
      }
    },
    tip: { type: 'STRING', description: 'Consejo breve para una foto más precisa o para la meta de proteína' }
  },
  required: ['name', 'kcal', 'protein', 'carbs', 'fat', 'confidence', 'items']
};

function doPost(e) {
  try {
    const props = PropertiesService.getScriptProperties();
    const token = props.getProperty('APP_TOKEN');
    const key = props.getProperty('GEMINI_API_KEY');
    if (!token || !key) return out({ error: 'proxy_sin_configurar' });

    const body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    if (body.token !== token) return out({ error: 'no_autorizado' });

    const m = String(body.image || '').match(/^data:(image\/[a-z+]+);base64,(.+)$/);
    if (!m) return out({ error: 'sin_imagen' });
    if (m[2].length > 4000000) return out({ error: 'imagen_muy_grande' });

    const ctx = [];
    if (body.name) ctx.push('El usuario cree que es: ' + String(body.name).slice(0, 80) + '.');
    if (body.tags && body.tags.length) ctx.push('Etiquetas: ' + body.tags.slice(0, 8).join(', ') + '.');
    if (body.note) ctx.push('Nota: ' + String(body.note).slice(0, 200) + '.');

    const prompt =
      'Eres nutricionista. Analiza la foto y estima la ración COMPLETA que se ve en el plato. ' +
      'El usuario no tiene balanza y no se sirve él mismo, así que estima los gramos de cada alimento ' +
      'con referencias de tamaño (plato llano ≈ 26 cm, cubiertos, vaso, mano). Incluye aceite de cocción, ' +
      'salsas, fritos y bebidas visibles. Si dudas entre dos tamaños, elige el intermedio. ' +
      'Responde en español. ' + ctx.join(' ');

    const req = {
      contents: [{ parts: [{ text: prompt }, { inline_data: { mime_type: m[1], data: m[2] } }] }],
      generationConfig: { temperature: 0.2, responseMimeType: 'application/json', responseSchema: SCHEMA }
    };
    const model = props.getProperty('GEMINI_MODEL') || 'gemini-flash-latest';
    const r = UrlFetchApp.fetch(
      'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':generateContent',
      { method: 'post', contentType: 'application/json', headers: { 'x-goog-api-key': key },
        payload: JSON.stringify(req), muteHttpExceptions: true }
    );
    if (r.getResponseCode() !== 200) return out({ error: 'gemini_' + r.getResponseCode() });

    const j = JSON.parse(r.getContentText());
    const txt = ((j.candidates || [])[0] || {}).content;
    const text = txt ? txt.parts.map(function (p) { return p.text || ''; }).join('') : '';
    if (!text) return out({ error: 'sin_respuesta' });
    return out(JSON.parse(text));
  } catch (err) {
    return out({ error: String(err && err.message || err).slice(0, 200) });
  }
}

function doGet() {
  return out({ ok: true, servicio: 'desde100-vision' });
}

function out(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

/** Ejecútala una vez desde el editor para autorizar y comprobar tu clave. */
function probarClave() {
  const props = PropertiesService.getScriptProperties();
  const model = props.getProperty('GEMINI_MODEL') || 'gemini-flash-latest';
  const r = UrlFetchApp.fetch(
    'https://generativelanguage.googleapis.com/v1beta/models/' + model + ':generateContent',
    { method: 'post', contentType: 'application/json', headers: { 'x-goog-api-key': props.getProperty('GEMINI_API_KEY') },
      payload: JSON.stringify({ contents: [{ parts: [{ text: 'Responde solo: OK' }] }] }), muteHttpExceptions: true }
  );
  Logger.log(r.getResponseCode() + ' ' + r.getContentText().slice(0, 300));
}
