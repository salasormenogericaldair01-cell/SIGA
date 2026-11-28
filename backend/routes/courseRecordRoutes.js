// Rutas 5 — Cursos, Asignaciones docentes, Calificaciones y Asistencia con control por rol.
const express = require('express');
const {
  courses,
  teachingAssignments,
  gradeRecords,
  attendanceRecords,
} = require('../controllers/courseRecordController');
const { authenticate, authorizeRoles } = require('../middleware/auth');

const router = express.Router();
const allow = (...roles) => [authenticate, authorizeRoles(...roles)];

// Cursos
router.get('/courses', ...allow('ADMIN', 'SECRETARIA', 'DOCENTE'), courses.list);
router.get('/courses/:id', ...allow('ADMIN', 'SECRETARIA', 'DOCENTE'), courses.get);
router.post('/courses', ...allow('ADMIN', 'SECRETARIA'), courses.create);
router.patch('/courses/:id', ...allow('ADMIN', 'SECRETARIA'), courses.update);

// Asignaciones docentes y listado de alumnos de "Mi aula"
router.get('/teaching-assignments', ...allow('ADMIN', 'SECRETARIA', 'DOCENTE'), teachingAssignments.list);
router.get('/teaching-assignments/:id/enrollments', ...allow('ADMIN', 'SECRETARIA', 'DOCENTE'), teachingAssignments.listEnrollments);
router.get('/teaching-assignments/:id', ...allow('ADMIN', 'SECRETARIA', 'DOCENTE'), teachingAssignments.get);
router.post('/teaching-assignments', ...allow('ADMIN', 'SECRETARIA'), teachingAssignments.create);
router.patch('/teaching-assignments/:id', ...allow('ADMIN', 'SECRETARIA'), teachingAssignments.update);

// Calificaciones y asistencias (lectura según rol; escritura/borrado ADMIN y DOCENTE dueño)
const readRecordRoles = ['ADMIN', 'SECRETARIA', 'DOCENTE', 'ESTUDIANTE'];
const writeRecordRoles = ['ADMIN', 'DOCENTE'];

for (const [basePath, handler] of [['/grade-records', gradeRecords], ['/attendance-records', attendanceRecords]]) {
  router.get(basePath, ...allow(...readRecordRoles), handler.list);
  router.get(`${basePath}/:id`, ...allow(...readRecordRoles), handler.get);
  router.post(basePath, ...allow(...writeRecordRoles), handler.create);
  router.patch(`${basePath}/:id`, ...allow(...writeRecordRoles), handler.update);
  router.delete(`${basePath}/:id`, ...allow(...writeRecordRoles), handler.remove);
}

module.exports = router;
