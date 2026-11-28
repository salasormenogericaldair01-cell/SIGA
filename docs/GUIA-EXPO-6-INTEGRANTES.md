# SIGA – Guía de Exposición para 6 Integrantes (con Tú/Geric en cierre y demo técnica)

Guía completa y repartida en **6 bloques (~2 minutos por persona, ~12 minutos total)** para explicar **SIGA** de principio a fin con el código actual (**React + Express + Sequelize + PostgreSQL**).

---

## 1. Reparto rápido de los 6 expositores

| Orden | Expositor | Tema que domina | Qué abre o muestra |
|---|---|---|---|
| **1** | Integrante 1 | Problema, alcance y rol **Secretaría** | Portada + login como `SECRETARIA` (`Estudiantes`, `Matrículas`) |
| **2** | Integrante 2 | Arquitectura general y **Frontend React** | `App.jsx`, `AuthContext.jsx`, `resources.js`, `ResourcePage.jsx` |
| **3** | Integrante 3 | Base de datos **PostgreSQL + Sequelize** | `backend/database/migrations/*.sql`, `backend/db.js`, `backend/models/index.js`, pgAdmin 4 |
| **4** | Integrante 4 | Backend plano en **Express** | `backend/index.js`, `routes/` (5 archivos), `controllers/` (5 archivos) |
| **5** | Integrante 5 | **Seguridad informática** y rol **Estudiante** | `backend/middleware/auth.js`, alcance en `courseRecordController.js` + login `ESTUDIANTE` |
| **6** | **Tú (Geric)** | **Demo en vivo (`ADMIN` + `DOCENTE`), pruebas y preguntas** | **Mi aula** (`TeacherClassroom.jsx`), bloqueo de traslado, `npm test` y defensa técnica |

> [!TIP]
> Regla de oro para los 6: **no memoricen párrafos**. Cada uno explica **3 ideas cortas**, señala **1 archivo o pantalla real** y da paso al siguiente con una frase puente.

---

## 2. Guion detallado por integrante

### Integrante 1 — Problema, objetivo, alcance y rol Secretaría (~2 min)
**Qué explica:**
1. **Problema:** En muchos colegios de Inicial, Primaria y Secundaria se llevan listas sueltas en Excel o cuadernos: alumnos repetidos, matrículas en periodos equivocados o notas difíciles de controlar por rol.
2. **Solución (SIGA):** Centraliza usuarios, estructura académica (niveles, grados, periodos, secciones), fichas de estudiante, docentes, matrículas, cursos, asignaciones, calificaciones (`AD/A/B/C`) y asistencia (`Presente/Ausente/Tardanza/Justificada`) en una sola web por roles.
3. **Alcance honesto:** SIGA es un sistema académico del curso; **no sustituye al SIAGIE oficial del MINEDU** ni incluye pagos, apoderados, promedios automáticos ni evaluación por competencias.
4. **Demo rápida en pantalla (20 s):**
   - Entra como **Secretaría** (`demo-secretaria@siga.invalid` / `SigaLocal2026!`).
   - Muestra que **no ve Usuarios**, pero sí gestiona **Estudiantes** y **Matrículas**, y en **Docentes** / **Calificaciones** solo puede consultar.

**Frase puente al Integrante 2:** *"Para lograr esta separación de pantallas sin repetir código, nuestro frontend en React funciona así…"*

---

### Integrante 2 — Arquitectura cliente-servidor y Frontend React (~2 min)
**Qué archivos tiene listos para señalar:**
- `frontend/src/App.jsx` (rutas protegidas por rol y `/sin-permiso`)
- `frontend/src/auth/AuthContext.jsx` (sesión y token en `sessionStorage`)
- `frontend/src/services/api.js` (cliente HTTP único hacia `http://localhost:3000/api`)
- `frontend/src/services/resources.js` y `frontend/src/pages/ResourcePage.jsx`

**Qué explica:**
1. **Separación total:** El navegador con **React + Vite + Tailwind** nunca se conecta directo a PostgreSQL; todo viaja por HTTP/JSON hacia la API de **Express**.
2. **Motor genérico de pantallas:** En lugar de escribir 12 páginas casi iguales, `resources.js` define de forma declarativa las columnas, filtros, selects y permisos de cada módulo, y `ResourcePage.jsx` las renderiza dinámicamente.
3. **UX inteligente:** Los campos dependientes (por ejemplo, elegir `Asignación` para cargar automáticamente solo las `Matrículas` de esa sección) evitan errores humanos desde la interfaz.

**Frase puente al Integrante 3:** *"Todo lo que guarda o consulta React termina en nuestras 12 tablas de PostgreSQL conectadas con Sequelize…"*

---

### Integrante 3 — Base de datos en PostgreSQL y modelos Sequelize (~2 min)
**Qué archivos / herramientas abre:**
- `backend/database/migrations/` (`001` a `005` en SQL) y `backend/database/migrate.js`
- `backend/db.js` y `backend/models/index.js` + `User.js` / `Enrollment.js`
- **pgAdmin 4** con consultas reales listas.

**Qué explica:**
1. **12 tablas relacionales con UUID:**
   - **Acceso y personas:** `User` ↔ `Teacher` (1:1 obligatorio) y `User` ↔ `Student` (1:1 opcional, porque un menor puede matricularse sin cuenta web).
   - **Jerarquía del colegio:** `EducationLevel` → `Grade` → `Section` ← `AcademicPeriod`.
   - **Operación académica:** `Enrollment` (1 matrícula por estudiante y periodo), `Course` + `TeachingAssignment` (curso + sección + docente), y finalmente `GradeRecord` y `AttendanceRecord`.
2. **Sequelize limpio:** `backend/db.js` crea la conexión `new Sequelize(...)` y `backend/models/*.js` define cada tabla y sus relaciones (`hasMany`, `belongsTo`, `hasOne`), mientras las restricciones fuertes viven directamente en PostgreSQL.
3. **Integridad en PostgreSQL (punto fuerte):** `GradeRecord` y `AttendanceRecord` tienen **llaves foráneas compuestas con `sectionId`** hacia `Enrollment` y `TeachingAssignment`. Así la misma base de datos impide mezclar un alumno de la Sección A con una nota de la Sección B.

**Consultas SQL listas para mostrar en vivo en pgAdmin 4:**
```sql
SELECT id, email, "firstName", "lastName", role, "isActive" FROM "User";

SELECT s."studentCode", s."firstName", s."lastName", sec.name AS seccion, ap.name AS periodo, e.status
FROM "Enrollment" e
JOIN "Student" s ON s.id = e."studentId"
JOIN "Section" sec ON sec.id = e."sectionId"
JOIN "AcademicPeriod" ap ON ap.id = e."academicPeriodId";
```

**Frase puente al Integrante 4:** *"¿Y cómo organiza el backend en Express las rutas y reglas antes de tocar estos modelos Sequelize?"*

---

### Integrante 4 — Backend organizado en 5 bloques y flujo de una petición (~2 min)
**Qué archivos abre:**
- `backend/index.js`
- `backend/routes/` (solo 5 archivos: `authRoutes.js`, `userRoutes.js`, `academicRoutes.js`, `peopleRoutes.js`, `courseRecordRoutes.js`)
- `backend/controllers/peopleController.js` (donde están Estudiantes, Docentes y Matrículas)
- `backend/middleware/auth.js`

**Qué explica:**
1. **Entrada única (`backend/index.js`):** Valida PostgreSQL (`sequelize.authenticate()`), configura Express (Helmet, CORS, JSON `100kb`) y monta las 5 piezas de rutas bajo `/api`.
2. **Patrón simple de 3 capas planas:**
   - `routes/`: recibe la URL y verifica quién entra con `authenticate` y `authorizeRoles(...)`.
   - `controllers/`: valida el JSON con **Zod** (`400` si viene un campo inválido), aplica reglas del colegio y ejecuta transacciones `sequelize.transaction(...)`.
   - `models/`: consulta y guarda en PostgreSQL usando Sequelize.
3. **Manejo seguro de errores (`middleware/auth.js`):** Convierte duplicados (`23505`) o conflictos de llaves foráneas (`23503`) en `409 Conflict` con mensajes claros en español, sin mostrar SQL interno al cliente.

**Frase puente al Integrante 5:** *"Además del orden modular, el foco principal del proyecto es la seguridad en cada capa…"*

---

### Integrante 5 — Seguridad informática y rol Estudiante (~2 min)
**Qué archivos abre:**
- `backend/middleware/auth.js`
- `backend/controllers/courseRecordController.js` (funciones `scopeFor`, `assertAssignmentScope`, `assertRecordScope`)
- Pantalla del rol **Estudiante** (`demo-estudiante-a@siga.invalid` / `SigaLocal2026!`)

**Qué explica:**
1. **Contraseñas y JWT revocable:**
   - Contraseñas hasheadas con `bcrypt` (mínimo 12 caracteres, máximo 72 bytes UTF-8); `publicUser` y `adminUser` en `middleware/auth.js` garantizan que `passwordHash` jamás salga en respuestas JSON.
   - Cada petición protegida en `authenticate` (`middleware/auth.js`) verifica firma `HS256`, expiración y **consulta en PostgreSQL** que `isActive === true` y `tokenVersion` coincida (si se desactiva la cuenta o cambia la contraseña, todos los tokens anteriores dejan de servir con `401`).
2. **Protección HTTP:** Helmet, CORS estricto por origen, límite JSON de `100kb` (`413`) y **rate limit** en login (5 fallos por correo / 30 por IP en 15 minutos → `429`) en `backend/routes/authRoutes.js`.
3. **Defensa contra IDOR/BOLA (`courseRecordController.js`) + demo Estudiante:**
   - Aunque un usuario cambie un UUID en la URL o un query param (`?enrollmentId=...`), `scopeFor` filtra primero por su `studentId` o `teacherId` real antes de consultar o contar.
   - **Demo en pantalla (20 s):** Entra como **Estudiante** (`demo-estudiante-a@siga.invalid`), abre **Mis calificaciones** y **Mi asistencia** y muestra que solo ve los registros de Sofía Vega.

**Frase puente para ti (Geric):** *"Ahora Geric cierra con la demo completa de Administrador y Docente en vivo, las pruebas y las conclusiones."*

---

### Integrante 6 — Tú (Geric): Demo completa en vivo, pruebas y cierre técnico (~2–3 min)
**Tu rol:** Conectar toda la historia en vivo, demostrar el flujo operativo completo (`ADMIN` + `DOCENTE`) y responder cualquier pregunta técnica del profesor.

**Qué haces en pantalla (orden exacto):**
1. **Administrador (`demo-admin@siga.invalid` / `SigaLocal2026!`):**
   - Abre **Matrículas → Ver** (detalle con conteo real de notas/asistencias desde Sequelize) y **Editar** sobre Sofía Vega: explica que trasladar de sección se bloquea con `409` si ya existen calificaciones/asistencias para proteger el historial.
   - Abre **Calificaciones → Registrar calificación** para mostrar el selector en cascada `Asignación → Matrícula`.
2. **Docente (`demo-docente-a@siga.invalid` / `SigaLocal2026!`):**
   - Entra directo a **Mi aula** (`TeacherClassroom.jsx`), selecciona **Matemática**, muestra sus alumnos matriculados (`GET /api/teaching-assignments/:id/enrollments`), notas por bimestre y registro/corrección/eliminación de asistencia.
   - Señala que el docente **solo** puede operar sobre sus asignaciones activas.
3. **Respaldo de calidad (15 s):**
   - Menciona las pruebas automatizadas reales: **9 suites / 90 pruebas unitarias** en backend (`npm --prefix backend test`) y **5 archivos / 45 pruebas** en frontend (`npm --prefix frontend test`), más la verificación en vivo contra PostgreSQL.

---

## 3. Preguntas difíciles del profesor y cómo responderlas (para ti, Geric)

1. **"¿Por qué usan Zod si ya tienen Sequelize?"**
   - *Respuesta:* **Zod** valida la forma y tipos del JSON apenas llega al backend (rechaza campos inventados como `role: 'ADMIN'` o `tokenVersion` con `400`). **Sequelize** modela las tablas y **PostgreSQL** garantiza unicidad y llaves compuestas aunque alguien escriba directo en BD. Son capas complementarias.
2. **"Si oculto un botón en React para Secretaría, ¿ya está seguro?"**
   - *Respuesta:* No. El frontend solo mejora la experiencia; la seguridad real está en Express con `authenticate` + `authorizeRoles(...)` (`middleware/auth.js`) y `scopeFor` (`courseRecordController.js`). Si alguien llama con Postman o curl sin permiso, el backend responde `401` o `403`.
3. **"¿Qué pasa si desactivan a un usuario que ya tenía un token JWT válido?"**
   - *Respuesta:* `authenticate` consulta `User.findByPk` en cada petición: si `isActive` pasa a `false` o si cambió contraseña (`tokenVersion` sube atómicamente), el token previo falla al instante con `401`.
4. **"¿Cómo evitan que un docente ponga notas a un estudiante de otro salón?"**
   - *Respuesta:* Tres barreras: primero `scopeFor` verifica que la asignación sea de ese `teacherId` (`403`); segundo el servicio valida que asignación y matrícula tengan el mismo `sectionId` (`409`); tercero PostgreSQL exige llaves foráneas compuestas `(teachingAssignmentId, sectionId)` y `(enrollmentId, sectionId)`.
5. **"¿Dónde se crean las tablas si no usan `sequelize.sync({ alter: true })`?"**
   - *Respuesta:* En `backend/database/migrations/*.sql` ejecutadas con `npm run db:migrate` ([migrate.js](file:///c:/Users/Geric/Desktop/WorkSpace/puyo/SIGA/backend/database/migrate.js)), para tener control explícito de enums, índices únicos y restricciones compuestas en PostgreSQL sin alteraciones accidentales al arrancar.
6. **"¿Qué pasa si intentan inyección SQL en búsquedas como `?search=' OR 1=1 --`?"**
   - *Respuesta:* Sequelize usa consultas parametrizadas (`Op.iLike` con parámetros enlazados, nunca concatenación de strings) y Zod valida UUIDs, booleanos y rangos antes de consultar.
