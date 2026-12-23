# Desde 100

**Recomposición corporal real, desde 100 kg hasta la meta, entrenando en casa sin saltos y cuidando la rodilla.**
Disciplina y constancia, sin atajos.

Web app instalable (PWA) optimizada para iPhone 15 Pro Max, en modo oscuro y sin dependencias ni proceso de compilación.

**App:** https://ajfonsecap.github.io/desde-100/

> ⚠️ **Aviso médico:** esta app es una guía de entrenamiento, no un diagnóstico. Si el dolor de rodilla persiste, empeora, o aparecen hinchazón, bloqueo o inestabilidad, consulta con un médico o fisioterapeuta.

---

## Qué incluye

| Pestaña | Funciones |
|---|---|
| **Inicio** | Banner con foto del mini gimnasio y la sesión del día (*Empezar*), carrusel **Tu semana** con tarjetas por día, tarjeta **Mi transformación**, racha semanal y avisos. Tu progreso (peso, % grasa, % músculo), anillo de calorías con botón de foto, próxima sesión con *Empezar* (modo **Guiado** o **Libre**), reto semanal, accesos a grupo muscular, favoritos y **Rodilla SOS**, y botón para marcar si entrenaste en el gimnasio. |
| **Entrena** | *Sesión*: Rutina #1 con dolor de rodilla 0–10 antes y después, series, reps, RIR, descanso, registro de kg/reps y progresión según tus discos. *Semana*: estructura y plan de 12 semanas. *Biblioteca*: ejercicios por grupo muscular y favoritos. |
| **Modo guiado** | Pantalla completa ejercicio a ejercicio: animación con personaje caricatura (la barriga se ajusta a tu cintura registrada), confeti al terminar, serie X de Y, kg y reps precargados, temporizador para ejercicios por tiempo, descanso automático con cuenta atrás y lista de ejercicios. Si el dolor de rodilla llega a 4/10, salta ese ejercicio. |
| **Comidas** | Diario por foto sin horarios fijos: hora automática, etiquetas libres, estimación con IA (Gemini → Groq → Z.ai → Cohere → OpenRouter → ChatGPT → Claude, por proxy propio; varias vistas, tamaño de plato y pregunta de la IA) o plantillas de platos, porción (*Probé ×0,25 · La mitad ×0,5 · Todo ×1 · Repetí ×2*), notas, edición/borrado y suma diaria de kcal y macros. |
| **Progreso** | **Mi transformación**: sesiones de fotos (frente, perfil, espalda) guardadas solo en el teléfono (IndexedDB), comparación antes/ahora y recordatorio cada 4 semanas. Reto de entrenamiento con calendario (casa, gimnasio, comidas, días del reto), semanas cumplidas, racha y compartir. Dolor de rodilla por sesión, mejores cargas, báscula (peso, % grasa, % músculo, cintura) con gráfico. |
| **Más** | Perfil (nombre local), apariencia **clara con acento naranja** u oscura, perfil y morfología, panel **Mi equipo**, reglas de dolor, progresión, nutrición e instalación. |

Cada ejercicio tiene un botón que abre la **búsqueda en YouTube** (técnica/fisioterapia) y una **animación SVG paso a paso** con rango de movimiento, checklist de postura y errores comunes.

### Equipo considerado
- Rack con mancuernas desmontables, discos extra y barra corta/acople (pesos editables en *Guía → Mi equipo*)
- 3 mancuernas ligeras azules (control, movilidad, estabilidad)
- Colchoneta / respaldo negro
- Elíptica / bici híbrida ARROWX (opcional; se puede marcar como molesta para la rodilla)
- Báscula digital

### Datos
- Registros, medidas y metadatos de comidas: `localStorage` (clave `rutina1_v1`).
- Fotos de comidas: `IndexedDB` (base `desde100`), porque el `localStorage` de Safari se llena con pocas fotos. Se reducen a 640 px antes de guardarse.
- Nada sale del teléfono, salvo que configures una API de visión.

---

## Estructura

```
desde-100/
├── index.html              # toda la app (HTML + CSS + JS)
├── manifest.webmanifest    # nombre, colores e iconos de la PWA
├── sw.js                   # service worker: funciona sin conexión
├── icons/                  # apple-touch-icon, 192, 512, maskable, favicon
└── README.md
```

---

## Publicar en GitHub Pages

```bash
git clone https://github.com/ajfonsecap/desde-100.git
cd desde-100
# copia aquí los archivos del proyecto
git add .
git commit -m "Desde 100: PWA de recomposición y rodilla amigable"
git branch -M main
git push -u origin main
```

Después, en GitHub: **Settings → Pages → Build and deployment → Source: Deploy from a branch → Branch: `main` / `(root)` → Save**.
En 1–2 minutos estará en `https://ajfonsecap.github.io/desde-100/`.

**Actualizar la app:** edita los archivos, sube `VERSION` en `sw.js` (p. ej. `desde100-v3`) y vuelve a hacer `git add . && git commit -m "..." && git push`. Cierra y abre la app dos veces para que el iPhone cargue la versión nueva.

**Probar en el ordenador:** `python3 -m http.server 8000` y abre `http://localhost:8000` (el service worker no funciona abriendo el archivo directamente).

---

## Agregar a pantalla de inicio (iPhone, Safari)

1. Abre `https://ajfonsecap.github.io/desde-100/` en **Safari**. Chrome no permite instalarla en iOS.
2. Toca **Compartir** (el cuadrado con la flecha hacia arriba).
3. Desliza y toca **Agregar a pantalla de inicio**.
4. Comprueba el nombre **Desde 100** y toca **Agregar**.
5. Ábrela desde el icono: se ve a pantalla completa y funciona sin conexión después de la primera carga.

> Los datos de la app instalada y los de Safari están separados. Registra siempre desde el icono.

---

## IA para fotos de comida (Gemini → Groq → Z.ai → Cohere → OpenRouter → ChatGPT → Claude)

La app analiza la foto del plato (hasta 3 vistas, con tamaño de plato opcional) a través de un proxy propio y gratuito en **Google Apps Script** que prueba tus IAs en orden: **Gemini**, luego **ChatGPT** y por último **Claude**, si la anterior falla o se queda sin cuota. Devuelve el desglose por alimento con gramos (sin balanza), kcal y macros, y puede hacerte una pregunta para afinar. También responde preguntas escritas en *Comidas → Pregúntale a la IA*.

Guía paso a paso: [`proxy/README.md`](proxy/README.md). Código: [`proxy/ia-apps-script.gs`](proxy/ia-apps-script.gs).

Contrato: `POST` con cuerpo `text/plain` que contiene JSON `{images:[dataURL…], token, plate, tags, note, name, answer}` → `{name, kcal, protein, carbs, fat, confidence, items:[{food, grams, kcal}], tip, ask, provider}`; o `{mode:"ask", question, token}` → `{answer, provider}`; errores como `{error}`. La URL y el token se guardan solo en el teléfono.

## Regla de dolor de rodilla (semáforo)

- **0–3/10** durante el ejercicio: aceptable.
- **4–5/10**: detén ese ejercicio, reduce carga o rango, o cámbialo.
- **Sube 2+ puntos** al terminar o pasa de 5: baja la carga de pierna 20–30% en la próxima sesión.
- **A la mañana siguiente** la rodilla debe volver a su nivel habitual.
- **≥6/10 antes de empezar**: hoy nada de pierna. Si persiste, consulta con un profesional.

## Librerías y recursos

- [canvas-confetti](https://github.com/catdad/canvas-confetti) 1.9.4 (licencia ISC), copiada en `vendor/` para que funcione sin conexión.
- Tipografía Plus Jakarta Sans (Google Fonts).
- Fotos de portada de [Unsplash](https://unsplash.com/?utm_source=desde_100&utm_medium=referral) (licencia Unsplash), cargadas desde su servidor con crédito al fotógrafo en pantalla; si no cargan, se ve una portada ilustrada en SVG. No hay ninguna clave de API en el código. Las fotos corporales **no** van al repositorio: se guardan solo en el teléfono desde *Progreso → Mi transformación*.
