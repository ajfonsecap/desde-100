# Proxy de IA: Gemini → Groq → Z.ai → Cohere → ChatGPT → Claude (Google Apps Script)

La app envía la foto del plato (hasta 3 vistas) o una pregunta escrita a **tu propio** script de Google. El script prueba tus IAs **en orden** y, si una falla o se quedó sin cuota, pasa a la siguiente:

1. **Gemini** (Google AI Studio, tiene nivel gratuito)
2. **ChatGPT** (OpenAI)
3. **Claude** (Anthropic)

Solo necesitas las claves de las que quieras usar; las que falten se saltan. Tus claves **nunca** están en la app ni en GitHub: viven en las propiedades del script.

## 1. Claves (las que tengas)
- **Gemini:** aistudio.google.com → *Get API key → Create API key*.
- **ChatGPT:** platform.openai.com → *API keys → Create new secret key* (la API de OpenAI se paga aparte de ChatGPT Plus).
- **Claude:** console.anthropic.com → *API Keys → Create Key* (la API se paga aparte de la suscripción de claude.ai).

## 2. Crear el script (mejor desde el PC)
1. **script.google.com → Nuevo proyecto**, nombre "Desde 100 IA".
2. Pega todo el contenido de [`ia-apps-script.gs`](ia-apps-script.gs) y guarda.
3. Engranaje **Configuración del proyecto → Propiedades del script**. Añade:

| Propiedad | Valor |
|---|---|
| `APP_TOKEN` | **Obligatoria.** Una contraseña larga inventada (20+ caracteres). La misma va en la app. |
| `GEMINI_API_KEY` | Tu clave de Gemini (gratis) |
| `GROQ_API_KEY` | Gratis: console.groq.com → API Keys → Create API Key |
| `ZAI_API_KEY` | Gratis: z.ai → API keys (GLM-4.6V-Flash) |
| `COHERE_API_KEY` | Clave de prueba gratis: dashboard.cohere.com/api-keys |
| `OPENAI_API_KEY` | Tu clave de OpenAI |
| `ANTHROPIC_API_KEY` | Tu clave de Anthropic |
| `AI_ORDER` | Opcional. Por defecto `gemini,groq,zai,cohere,openai,claude`. Cambia el orden si quieres. |
| `GEMINI_MODEL` / `OPENAI_MODEL` / `CLAUDE_MODEL` | Opcional. Por defecto `gemini-flash-latest`, `gpt-4o-mini` y `claude-sonnet-5-5` (los tres elegidos por precio; solo analizan imágenes de comida). Si un proveedor retira un modelo, pon aquí el nuevo nombre. |

4. En el editor elige **probarClaves → Ejecutar**, autoriza los permisos (es tu propio script) y mira el registro: cada IA debe decir `OK` o `sin clave (se salta)`.

## 3. Publicarlo
**Implementar → Nueva implementación → Aplicación web**. Ejecutar como: **Yo**. Acceso: **Cualquier usuario** (el `APP_TOKEN` es lo que impide que otros lo usen). Copia la URL que termina en `/exec`.

## 4. Conectar la app
iPhone → **Comidas → Ajustes de objetivos e IA de fotos** → pega la URL `/exec` y tu `APP_TOKEN`.

## Cómo se usa
- **Foto del plato** → (opcional) elige el **tamaño del plato** o "No sé" para que lo deduzca → (opcional) **+ vista** para añadir hasta 2 fotos más del mismo plato (de lado o de cerca) → **✨ Analizar con IA**.
- La IA devuelve el desglose por alimento con gramos y kcal. Si le falta un dato que cambia mucho la cuenta (aceite, salsa, relleno), **te hace una pregunta**: respóndela y pulsa **Recalcular**.
- Marca **cuánto comiste** (Probé / La mitad / Todo / Repetí) y guarda.
- **Pregúntale a la IA** (en Comidas): dudas de porciones sin balanza, qué pedir fuera de casa, etc.
- La app muestra qué IA respondió (Gemini, ChatGPT o Claude).

## Precisión
La IA estima la ración completa con un error típico de ±20–30 %. Mejora con: foto desde arriba + una de lado, el tenedor o la mano como referencia, y el tamaño del plato. Ajusta el objetivo con la báscula semanal y la cintura.

## Si cambias el código del script
**Implementar → Gestionar implementaciones → editar → Versión: nueva** (la URL se mantiene).

## Pulsera (Mi Fitness → Salud → Atajo → Desde 100)
Atajo que hace `POST` a la URL del script con un cuerpo JSON (todos los campos de tipo Texto):

| Campo | Valor |
|---|---|
| `token` | tu `APP_TOKEN` |
| `mode` | `band_push` |
| `steps`, `steps_d` | Valor y Fecha de inicio de las muestras de Pasos (fuente Mi Fitness, últimos 2 días) |
| `sleep_v`, `sleep_s`, `sleep_e` | Valor, Fecha de inicio y Fecha de fin de las muestras de Sueño (fuente Mi Fitness, últimos 2 días) |
| `hr` | Valor de las muestras de Frecuencia cardiaca (fuente Mi Fitness, último día) |

Las fechas deben ir en formato **ISO 8601 con hora**. El script guarda los últimos 21 días y la app los recoge al abrirse.

## Privacidad
Con la IA activada, las fotos de comida y tus preguntas salen del teléfono hacia tu script y la IA que responda. Las fotos corporales de *Mi transformación* nunca se envían.

## Más adelante (otros usuarios)
Para vender la app habrá que decidir entre: (a) que cada persona conecte sus propias claves, como ahora; o (b) un servidor propio de Desde 100 con cuentas, cuota por usuario y una sola clave por proveedor (pago por uso incluido en la suscripción). Este proxy ya define el contrato de datos que usaría ese servidor.
