// Rutas 4 — Personas y matrículas (/api/students, /teachers, /enrollments).
const express = require('express');
const { students, teachers, enrollments } = require('../controllers/peopleController');
const { authenticate, authorizeRoles } = require('../middleware/auth');

const router = express.Router();

// Estudiantes (ADMIN y SECRETARIA)
const staffOnly = [authenticate, authorizeRoles('ADMIN', 'SECRETARIA')];
router.get('/students', ...staffOnly, students.list);
router.get('/students/:id', ...staffOnly, students.get);
router.post('/students', ...staffOnly, students.create);
router.patch('/students/:id', ...staffOnly, students.update);

// Docentes (lectura ADMIN/SECRETARIA; creación y estado solo ADMIN)
const adminOnly = [authenticate, authorizeRoles('ADMIN')];
router.get('/teachers', ...staffOnly, teachers.list);
router.get('/teachers/:id', ...staffOnly, teachers.get);
router.post('/teachers', ...adminOnly, teachers.create);
router.patch('/teachers/:id', ...adminOnly, teachers.update);

// Matrículas (ADMIN y SECRETARIA)
router.get('/enrollments', ...staffOnly, enrollments.list);
router.get('/enrollments/:id', ...staffOnly, enrollments.get);
router.post('/enrollments', ...staffOnly, enrollments.create);
router.patch('/enrollments/:id', ...staffOnly, enrollments.update);

module.exports = router;
