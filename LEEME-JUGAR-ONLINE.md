# Money Masquerade — jugar online (guía de 5 minutos)

Uno crea una sala, aparece un **código de 4 letras**, y los demás lo escriben en su celular o computador para entrar (como Kahoot). De 2 a 6 jugadores.
Todo funciona con **un servidor** que también entrega la página del juego: todos entran por **la misma dirección**.

---

## Opción 1 — Probarlo HOY en tu computador con Windows (sin instalar nada, sin cuentas)

1. Descomprime **`money-masquerade-WINDOWS-portatil.zip`** en cualquier carpeta.
2. Haz doble clic en **`JUGAR.bat`**. Se abre el juego en tu navegador. Si Windows pregunta por el **Firewall**, pulsa **«Permitir acceso»** (es para que tu celular pueda entrar).
3. Pulsa **Crear sala**. Aparece el código y, abajo, la dirección para tus amigos, por ejemplo: **«Tus amigos (misma WiFi) entran a http://192.168.1.25:3000»**.
4. En tu celular (conectado a **la misma WiFi**), abre esa dirección en el navegador → **Unirse a la sala** → escribe el código.
5. ¿Quieres probarlo tú solo? Abre `http://localhost:3000` en **otra ventana de incógnito** del navegador: será un segundo jugador.
6. El anfitrión pulsa **Comenzar**.

Para detener el servidor, cierra la ventana negra. (Para Mac/Linux: instala Node.js desde nodejs.org y ejecuta `node server.js` en esta carpeta.)

---

## Opción 2 — Por internet con Render (para jugar con gente en cualquier lugar)

Render ejecuta el servidor por ti. Necesitas una cuenta gratis en **github.com** y en **render.com**.

1. Descomprime **`money-masquerade-RENDER.zip`**.
2. En **GitHub**, abre el repositorio de tu servicio (o crea uno nuevo) → **Add file → Upload files** → arrastra **todo el contenido** de la carpeta descomprimida (los archivos y la carpeta `public`) → **Commit changes**.
   Si el repositorio ya tenía un servidor viejo, esto lo reemplaza (los archivos con el mismo nombre se sobrescriben). Si existe un **`package-lock.json`** antiguo, bórralo (ábrelo → ícono de papelera → Commit).
3. En **Render** → tu servicio → **Settings** y revisa:
   - **Build Command:** `npm install`  *(si dice `npm ci`, cámbialo a `npm install`)*
   - **Start Command:** `node server.js`
   - **Root Directory:** vacío
   - **Health Check Path:** `/health`
4. **Manual Deploy → Deploy latest commit** y espera a que diga **Live** (unos minutos).
5. Abre la dirección de tu servicio (por ejemplo `https://money-masquerade-server.onrender.com`). Debe cargar el juego. Si abres `…/health` debe mostrar `{"ok":true…}`.
6. Pruébalo: abre esa dirección en el computador y en el celular → **Crear sala** en uno, **Unirse a la sala** en el otro.

**Plan gratuito de Render:** el servidor se duerme tras ~15 minutos sin uso y la primera visita tarda cerca de **1 minuto** en despertar. Las salas viven en memoria: si el servidor se reinicia, las partidas en curso se pierden.

---

## Opción 3 — App Android (APK)

**`Money-Masquerade-online.apk`** ya viene configurada para conectarse a **`https://money-masquerade-server.onrender.com`**, así que solo funciona online cuando hiciste la Opción 2 en ESA dirección.
Si tu servicio tiene otra dirección, escríbela una sola vez en el campo **«Dirección del servidor»** del menú.

Instalar: descarga el archivo en el celular → ábrelo → permite «instalar desde esta fuente» → **Instalar**. Si Play Protect avisa, usa **Más detalles → Instalar de todos modos**.
Contra bots funciona **sin internet**; Crear sala / Unirse necesitan conexión.

También puedes **instalar la página como app** (ícono en la pantalla de inicio) abriendo la dirección https de Render en Chrome (Android) o Safari (iPhone: Compartir → Añadir a pantalla de inicio).

---

## Si algo falla

| Síntoma | Qué hacer |
|---|---|
| El código dice «inexistente» | 4 letras exactas, y que ambos usen **la misma dirección** (no una distinta). |
| «No se pudo conectar con el servidor» | En Render gratuito, espera ~1 min y reintenta (el servidor estaba dormido). Abre `…/health` en el navegador: si no responde, revisa los **Logs** en Render. |
| El celular no abre la dirección 192.168… | Deben estar en la **misma WiFi** (las redes de «invitados» suelen aislar los aparatos) y aceptar el Firewall de Windows. |
| `JUGAR.bat` se cierra con un error | El puerto 3000 puede estar ocupado: cierra otras ventanas del servidor y reintenta. Haz una captura del error y envíala. |
| Un jugador se desconecta | La partida sigue: se juega «Trabajar» por él. Al volver (o recargar la página) recupera su lugar. |

## Detalles técnicos
Cada jugador solo recibe sus propios datos (las acciones de los demás se revelan en la fase de resolución). Límites incluidos: códigos errados repetidos bloquean temporalmente,
máximo 25 conexiones por IP y 300 salas, mensajes limitados en tamaño y velocidad. Variables opcionales: `PORT`, `MAX_ROOMS`, `MAX_CONNS_PER_IP`, `ALLOWED_ORIGINS`, `TRUST_PROXY=1`.
