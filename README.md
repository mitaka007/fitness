# ELDOMTECS Salud y Forma Física (PWA instalable)

App personal de salud y forma física, instalable en el móvil desde Chrome.
**Creado por ELDOMTECS INNOVACIONES Y MUSE.**

- Arranca vacía, sin datos personales.
- Los datos se guardan **solo en el móvil de cada persona** (`localStorage`): no hay cuentas ni nube.
- Funciona sin conexión una vez instalada (service worker con caché offline).
- Exportar/importar copia en JSON y resumen imprimible para el médico.

## Publicarla en GitHub Pages (una sola vez)

1. Crea una cuenta en [github.com](https://github.com) si no la tienes.
2. Crea un repositorio nuevo, por ejemplo `eldomtecs-salud`. Puede ser público:
   en el código no hay datos personales (cada móvil guarda los suyos).
3. Sube **el contenido de esta carpeta** (no la carpeta dentro de otra) a la raíz
   del repositorio: `index.html`, `styles.css`, `app.js`, `manifest.webmanifest`,
   `sw.js`, `icons/` y este `README.md`.
   - Desde la web de GitHub: botón **Add file → Upload files**, arrastra los archivos
     y confirma con **Commit changes**.
4. En el repositorio ve a **Settings → Pages**.
5. En *Build and deployment* elige **Deploy from a branch**, rama `main`
   y carpeta `/ (root)`. Guarda.
6. En 1–2 minutos GitHub te dará la dirección, parecida a:
   `https://TU-USUARIO.github.io/eldomtecs-salud/`

La app usa rutas relativas, así que funciona en esa subcarpeta sin tocar nada.

> Alternativas igual de válidas: Cloudflare Pages, Netlify o Vercel (arrastrar la carpeta y listo).

## Instalarla en Android (tú y tu mujer, cada uno en su móvil)

1. Abre la dirección de GitHub Pages en **Chrome** en el móvil.
2. Toca el menú **⋮** de Chrome.
3. Toca **«Instalar app»** (o «Añadir a pantalla de inicio»).
4. Confirma. Quedará un icono como el de cualquier app y se abrirá a pantalla completa.
5. Cada persona completa su propio perfil en su móvil: los datos no se mezclan
   porque no salen del dispositivo.

En iPhone: abre la dirección en Safari → botón Compartir → «Añadir a pantalla de inicio».

## Actualizar la app

Sube los archivos nuevos al repositorio (mismo paso 3). Al abrir la app con
conexión se descargará la versión nueva; los datos guardados en el móvil no se pierden.
Si cambias archivos, sube también el número de versión de la caché en `sw.js`
(`eldomtecs-salud-v1` → `v2`) para forzar la actualización.

## Copia de seguridad

En la app: **Perfil → Exportar copia** descarga un archivo JSON con todos tus datos.
Guárdalo (Drive, correo a ti mismo…) de vez en cuando: si borras la app o cambias de
móvil, con **Importar copia** recuperas todo. En Salud/Perfil también puedes imprimir
el **resumen para el médico** (o guardarlo como PDF).

## Qué hace esta versión

- Perfil (hombre/mujer; si es mujer, aspecto rosa 🌹, maniquí mujer y pesos adaptados).
- Hoy con 3 prioridades y botones grandes (+Pasos, +Peso, Entrenar).
- Entrenamiento según días/material, maniquí animado en bucle, peso para empezar
  en kg (total o por mancuerna), sesión guiada con series, kg/reps reales y
  temporizador de descanso con aviso sonoro/vibración si el navegador lo permite.
- Dieta práctica: menú semanal con cambios, gustos/alergias, lista de la compra,
  control de proteína y agua.
- Progreso: peso/composición, pasos/km, gráficas, metas.
- Salud: tensión arterial manual con foto de la pantalla adjunta para confirmar
  las cifras (la foto no se lee automáticamente ni se guarda), historial y media
  de 7 días; medicación recetada diaria con tomas de un toque, cumplimiento y stock;
  revisiones orientativas por edad; dispositivos previstos con estados honestos.
- Calendario menstrual **solo si la mujer lo activa**: días fértiles, aviso de
  máxima probabilidad, menor probabilidad (nunca cero) y aviso de retraso,
  adecuado por edad. No es un método anticonceptivo.
- Ayuda en español sencillo. Crédito: ELDOMTECS INNOVACIONES Y MUSE.

## Limitaciones honestas (frente al prototipo y a la futura versión nativa)

- **Sin sincronización en la nube**: cada móvil tiene sus datos; para pasarlos,
  exporta e importa la copia JSON.
- **Sin lectura automática (OCR)** de la pantalla del tensiómetro: adjuntas la foto
  y confirmas las cifras a mano.
- **Sin Bluetooth directo** con reloj, banda, tensiómetro o báscula, y sin
  notificaciones con la app cerrada: eso llegará con la versión Android nativa.
  Mientras tanto, los datos se apuntan a mano y los recordatorios se ven al abrir la app.
- La app orienta sobre hábitos saludables; **no diagnostica** ni sustituye a un médico.

## Archivos

| Archivo | Qué es |
|---|---|
| `index.html` | Página principal |
| `styles.css` | Aspecto (incluye el tema rosa para mujer) |
| `app.js` | Toda la lógica de la app |
| `manifest.webmanifest` | Datos de instalación (nombre, iconos, pantalla completa) |
| `sw.js` | Service worker: caché para funcionar sin conexión |
| `icons/icon-192.png`, `icons/icon-512.png` | Iconos (512 también maskable) |
