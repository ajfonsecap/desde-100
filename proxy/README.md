# Proxy de IA para fotos de comida (Gemini + Google Apps Script)

La app envía la foto del plato a **tu propio** script de Google. El script la pasa a **Gemini** con tu clave y devuelve el plato, kcal, macros y los gramos estimados de cada alimento. Tu clave de Gemini **nunca** está en la app ni en GitHub.

Coste: Google AI Studio tiene un nivel gratuito con límites diarios; para unas pocas fotos al día suele bastar. Revisa los límites vigentes en AI Studio.

## 1. Clave de Gemini (5 min)
1. Entra en **aistudio.google.com** con tu cuenta de Google.
2. **Get API key → Create API key**. Cópiala (no la compartas con nadie).

## 2. Crear el script (5 min, mejor desde el PC)
1. Entra en **script.google.com → Nuevo proyecto**. Ponle de nombre "Desde 100 IA".
2. Borra lo que haya y pega todo el contenido de [`gemini-apps-script.gs`](gemini-apps-script.gs). Guarda (icono de disco).
3. Engranaje **Configuración del proyecto → Propiedades del script → Añadir**:
   - `GEMINI_API_KEY` = tu clave de Gemini
   - `APP_TOKEN` = una contraseña larga inventada (ej. 20+ letras y números). La pondrás también en la app.
   - (opcional) `GEMINI_MODEL` = otro modelo de Gemini si quieres cambiarlo; por defecto `gemini-flash-latest`.
4. Vuelve al editor, elige la función **probarClave** y pulsa **Ejecutar**. Autoriza los permisos (es tu propio script). En el registro debe salir `200`.

## 3. Publicarlo
1. **Implementar → Nueva implementación → tipo: Aplicación web**.
2. Ejecutar como: **Yo**. Quién tiene acceso: **Cualquier usuario**. (La contraseña `APP_TOKEN` es lo que impide que otros lo usen.)
3. **Implementar** y copia la **URL de la aplicación web** (termina en `/exec`).

## 4. Conectar la app
En el iPhone: **Comidas → Ajustes de objetivos e IA de fotos**:
- **URL de tu proxy de IA** → la URL `/exec`
- **Clave de la app** → tu `APP_TOKEN`

Luego: foto del plato → **✨ Analizar foto (Gemini)** → revisa → marca cuánto comiste (Probé / La mitad / Todo / Repetí).

## Consejos para más precisión
- Foto **desde arriba**, plato entero, con el **tenedor o la mano** al lado como referencia.
- Si hay salsa, aceite o bebida, menciónalo en la nota antes de analizar.
- La IA estima la ración completa con un error típico de ±20–30 %. Usa la báscula semanal y la cintura para ajustar el objetivo de kcal.

## Si cambias el código del script
**Implementar → Gestionar implementaciones → editar → Versión: nueva**. Así la URL se mantiene.

## Privacidad
Con la IA activada, la foto de la comida sale del teléfono hacia tu script y Gemini. Las fotos corporales de *Mi transformación* nunca se envían.
