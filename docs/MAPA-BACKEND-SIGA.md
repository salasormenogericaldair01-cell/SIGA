# Mapa Simple del Backend de SIGA

Guía directa y sin tecnicismos innecesarios sobre cómo quedó organizado el backend (**Node.js + Express + Sequelize + PostgreSQL**), listo para explicar paso a paso.

---

## 1. Árbol completo del backend (qué hace cada carpeta y archivo)

```text
backend/
├── .env                               ← Claves secretas locales (puerto, conexión a la BD, llave del token). No se sube a Git.
├── .env.example                       ← Plantilla de ejemplo para configurar el .env.
├── package.json                       ← Lista de librerías instaladas y comandos rápidos (start, dev, test, db:migrate, seed).
├── db.js                              ← Lee el archivo .env, verifica que no falten claves y abre la conexión con PostgreSQL.
├── index.js                           ← Archivo principal: enciende el servidor, activa seguridad y conecta las 5 rutas bajo /api.
├── seed.js                            ← Llena datos iniciales mínimos (Inicial, Primaria, Secundaria y el primer Admin si se configura).
│
├── database/                          ← Carpeta donde viven las instrucciones SQL para crear las tablas
│   ├── migrate.js                     ← Programa que lee los archivos .sql en orden y crea las tablas en PostgreSQL.
│   └── migrations/                    ← 5 archivos .sql enumerados del 001 al 005 con la creación de las 12 tablas y sus reglas.
│
├── middleware/                        ← Carpeta de control previo antes de dejar pasar una petición
│   └── auth.js                        ← Portero del sistema: revisa que la sesión sea válida, verifica el rol, maneja errores sin mostrar detalles internos y agrupa utilidades comunes.
│
├── models/                            ← Carpeta con los 12 moldes de las tablas de la base de datos
│   ├── index.js                       ← Junta los 12 modelos y le explica a Sequelize cómo se relacionan entre sí.
│   ├── User.js                        ← Molde de cuentas de usuario (correo, clave encriptada, rol, si está activo).
│   ├── EducationLevel.js              ← Molde de niveles educativos (Inicial, Primaria, Secundaria).
│   ├── Grade.js                       ← Molde de grados escolares (3 años, 1.º, 2.º, etc.).
│   ├── AcademicPeriod.js              ← Molde de años o periodos escolares (fecha de inicio y fin).
│   ├── Section.js                     ← Molde de salones o secciones (por ejemplo, 1.º A del año 2026).
│   ├── Student.js                     ← Molde de fichas de estudiantes (código, nombres, nacimiento).
│   ├── Teacher.js                     ← Molde de fichas de docentes enlazadas a una cuenta de usuario.
│   ├── Enrollment.js                  ← Molde de matrículas (qué alumno está inscrito en qué salón y periodo).
│   ├── Course.js                      ← Molde de cursos o materias (Matemática, Comunicación, etc.).
│   ├── TeachingAssignment.js          ← Molde que une qué profesor enseña qué curso en qué salón.
│   ├── GradeRecord.js                 ← Molde de notas por bimestre (AD, A, B, C).
│   └── AttendanceRecord.js            ← Molde de asistencias por día (Presente, Ausente, Tardanza, Justificada).
│
├── controllers/                       ← Carpeta con el cerebro que valida datos, aplica reglas y guarda en BD (5 archivos)
│   ├── authController.js              ← Revisa salud de API, verifica usuario/clave en el login, actualiza perfil y cambia clave.
│   ├── userController.js              ← Permite al Admin crear usuarios, buscarlos, editar nombres o bloquear/activar cuentas.
│   ├── academicController.js          ← Maneja niveles, grados, años académicos y secciones verificando que todo esté activo y en orden.
│   ├── peopleController.js            ← Maneja estudiantes, docentes y matrículas (evita doble matrícula o mover alumnos con notas).
│   └── courseRecordController.js      ← Maneja cursos, asignaciones de aula, notas y asistencias (cada profesor y alumno solo ve lo suyo).
│
├── routes/                            ← Carpeta con las direcciones URL que usa el frontend React (5 archivos)
│   ├── authRoutes.js                  ← Direcciones /api/health y /api/auth/* (incluye bloqueo temporal si fallan clave muchas veces).
│   ├── userRoutes.js                  ← Direcciones /api/users/* (solo puede entrar Admin).
│   ├── academicRoutes.js              ← Direcciones /api/education-levels, /grades, /academic-periods y /sections.
│   ├── peopleRoutes.js                ← Direcciones /api/students, /teachers y /enrollments.
│   └── courseRecordRoutes.js          ← Direcciones /api/courses, /teaching-assignments, /grade-records y /attendance-records.
│
└── tests/                             ← Carpeta de pruebas automáticas (no atiende al público)
    └── unit/                          ← 9 archivos de prueba (90 checks) para comprobar que rutas, permisos y reglas funcionen sin errores.
```

---

## 2. Qué pasa cuando alguien hace clic en React (flujo simple)

```mermaid
flowchart LR
    U[Usuario en React] --> I[index.js<br/>Recibe petición en /api]
    I --> R[routes/*.js<br/>Revisa URL + permiso en auth.js]
    R --> C[controllers/*.js<br/>Valida datos con Zod y aplica reglas]
    C --> M[models/*.js + db.js<br/>Lee o guarda con Sequelize]
    M --> PG[(PostgreSQL<br/>12 tablas)]
```

1. React envía la petición HTTP a `http://localhost:3000/api/...`.
2. `index.js` verifica CORS/JSON y pasa la petición a uno de los **5 archivos de `routes/`**.
3. El archivo en `routes/` llama al portero (`middleware/auth.js`) para revisar el token de sesión y el rol.
4. Si todo está en orden, el trabajo pasa a uno de los **5 controladores (`controllers/`)**, que revisa los datos con Zod, aplica las reglas del colegio y usa los modelos de `models/`.
5. `models/` guarda o consulta en PostgreSQL a través de la conexión única de `db.js` y devuelve la respuesta en JSON.

---

## 3. Resumen rápido para la exposición

- **"¿Por qué solo 5 controladores y 5 archivos de rutas?"** → Porque agrupamos las 14 tablas en 5 bloques claros del colegio: **Acceso/Cuentas** (`auth`, `users`), **Estructura escolar** (`academic`), **Personas y matrícula** (`people`) y **Cursos, notas y asistencia** (`courseRecord`), evitando tener decenas de subcarpetas repetidas.
- **"¿El frontend cambió?"** → No. Todas las URLs (`/api/auth/login`, `/api/students`, `/api/teaching-assignments`, etc.) y sus respuestas JSON siguen exactamente iguales.
- **"¿Cómo garantizan la seguridad?"** → Con `middleware/auth.js` (token JWT verificado contra PostgreSQL en cada petición + bloqueo por rol), límite de intentos en login (`authRoutes.js`), validación estricta con Zod en los controladores y control de alcance en `courseRecordController.js` para que docentes y estudiantes solo vean lo propio.
