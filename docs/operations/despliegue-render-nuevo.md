# Despliegue completo de SIGA en Render (Blueprint)

Este proyecto incluye [render.yaml](../../render.yaml) para desplegar **todo en Render** desde la rama `feat/sequelize`:
1. **`siga-db`** (PostgreSQL Free).
2. **`siga-api`** (Backend Node 24 + Express + Sequelize, ejecuta `db:migrate` y `seed.js` idempotentes al arrancar antes de levantar `index.js`, compatible con el plan gratuito).
3. **`siga-web`** (Frontend Vite/React Static Site con rewrite SPA para React Router).

## Pasos para publicar desde cero en tu cuenta de Render

1. Entra a Render Dashboard → **New +** → **Blueprint**.
2. Selecciona el repositorio `SIGA` y confirma la rama **`feat/sequelize`**.
3. Render detectará `render.yaml` y te pedirá completar las variables marcadas con `sync: false` para el primer `ADMIN`:
   - `ADMIN_EMAIL`: correo del administrador inicial (ej. `admin@colegio.edu.pe`)
   - `ADMIN_PASSWORD`: mínimo **12 caracteres** y máximo **72 bytes UTF-8**
   - `ADMIN_FIRST_NAME`: nombre
   - `ADMIN_LAST_NAME`: apellido
4. Haz clic en **Apply** y espera a que terminen de desplegar `siga-db`, `siga-api` y `siga-web`.
   - `siga-web` tomará automáticamente la URL real de `siga-api` gracias a `fromService` (`RENDER_EXTERNAL_URL`).
5. **Comprobación obligatoria de `CORS_ORIGIN`:**
   - Mira la URL pública real que Render asignó a `siga-web` (por ejemplo `https://siga-web.onrender.com` o `https://siga-web-xxxx.onrender.com`).
   - Entra a `siga-api` → **Environment** → verifica que `CORS_ORIGIN` tenga **exactamente esa URL** (sin `/` al final). Si Render le agregó un sufijo aleatorio, edita `CORS_ORIGIN`, guarda y deja que reinicie.
6. Prueba final:
   - Abre `https://<tu-siga-api>.onrender.com/api/health` → debe responder `{"status":"ok",...}`.
   - Abre `https://<tu-siga-web>.onrender.com` → inicia sesión con el `ADMIN` que definiste y verifica recargar `/users` o `/students`.

> **Nota sobre plan gratuito de Render:** El Web Service gratuito entra en reposo tras ~15 min sin tráfico (el primer login del día puede tardar ~30 s en despertar) y la base PostgreSQL gratuita vence a los 30 días.
