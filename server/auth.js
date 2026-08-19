const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { get, run, all } = require('./db');

const JWT_SECRET = process.env.JWT_SECRET || 'docente_mas_atsit_secret_2026_super_secure';

// Middleware de autenticación
function authenticateToken(req, res, next) {
    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.split(' ')[1];

    if (!token) {
        return res.status(401).json({ error: 'Acceso no autorizado. Se requiere token.' });
    }

    jwt.verify(token, JWT_SECRET, (err, user) => {
        if (err) {
            return res.status(403).json({ error: 'Token inválido o expirado.' });
        }
        req.user = user;
        next();
    });
}

// Middleware para validar Super Usuario
function requireSuperAdmin(req, res, next) {
    if (req.user && req.user.rol === 'SUPERADMIN') {
        next();
    } else {
        return res.status(403).json({ error: 'Permiso denegado. Se requiere rol de Super Usuario.' });
    }
}

// POST /api/auth/login
router.post('/login', async (req, res) => {
    try {
        const { username, password } = req.body;
        if (!username || !password) {
            return res.status(400).json({ error: 'Ingrese usuario y contraseña.' });
        }

        const user = await get(`SELECT * FROM usuarios WHERE LOWER(username) = LOWER(?)`, [username.trim()]);
        if (!user) {
            return res.status(401).json({ error: 'Usuario o contraseña incorrectos.' });
        }

        const validPass = bcrypt.compareSync(password, user.password);
        if (!validPass) {
            return res.status(401).json({ error: 'Usuario o contraseña incorrectos.' });
        }

        // Generar token JWT con expiración de 7 días
        const token = jwt.sign(
            { id: user.id, username: user.username, nombre: user.nombre, rol: user.rol },
            JWT_SECRET,
            { expiresIn: '7d' }
        );

        // Registrar auditoría de inicio de sesión
        await run(
            `INSERT INTO auditoria (usuario, accion, detalle) VALUES (?, 'LOGIN', 'Inicio de sesión exitoso')`,
            [user.username]
        );

        res.json({
            token,
            user: {
                id: user.id,
                username: user.username,
                nombre: user.nombre,
                rol: user.rol
            }
        });
    } catch (error) {
        console.error('Error en login:', error);
        res.status(500).json({ error: 'Error interno del servidor en inicio de sesión.' });
    }
});

// GET /api/auth/me
router.get('/me', authenticateToken, async (req, res) => {
    try {
        const user = await get(`SELECT id, username, nombre, rol, created_at FROM usuarios WHERE id = ?`, [req.user.id]);
        if (!user) return res.status(404).json({ error: 'Usuario no encontrado.' });
        res.json({ user });
    } catch (error) {
        res.status(500).json({ error: 'Error al consultar usuario.' });
    }
});

// GET /api/auth/users (Solo SuperAdmin)
router.get('/users', authenticateToken, requireSuperAdmin, async (req, res) => {
    try {
        const users = await all(`SELECT id, username, nombre, rol, created_at FROM usuarios ORDER BY id ASC`);
        res.json({ users });
    } catch (error) {
        res.status(500).json({ error: 'Error al listar usuarios.' });
    }
});

// POST /api/auth/users (Crear nuevo usuario - Solo SuperAdmin)
router.post('/users', authenticateToken, requireSuperAdmin, async (req, res) => {
    try {
        const { username, password, nombre, rol } = req.body;
        if (!username || !password || !nombre || !rol) {
            return res.status(400).json({ error: 'Todos los campos son obligatorios.' });
        }

        const existing = await get(`SELECT id FROM usuarios WHERE LOWER(username) = LOWER(?)`, [username.trim()]);
        if (existing) {
            return res.status(400).json({ error: 'El nombre de usuario ya está en uso.' });
        }

        const hash = bcrypt.hashSync(password, 10);
        const result = await run(
            `INSERT INTO usuarios (username, password, nombre, rol) VALUES (?, ?, ?, ?)`,
            [username.trim(), hash, nombre.trim(), rol]
        );

        await run(
            `INSERT INTO auditoria (usuario, accion, detalle) VALUES (?, 'CREAR_USUARIO', ?)`,
            [req.user.username, `Usuario creado: ${username} (${rol})`]
        );

        res.status(201).json({ id: result.lastID, message: 'Usuario creado exitosamente.' });
    } catch (error) {
        res.status(500).json({ error: 'Error al crear usuario.' });
    }
});

// PUT /api/auth/users/:id/password (Cambio de contraseña)
router.put('/users/:id/password', authenticateToken, async (req, res) => {
    try {
        const userId = parseInt(req.params.id);
        const { newPassword } = req.body;

        if (!newPassword || newPassword.length < 4) {
            return res.status(400).json({ error: 'La nueva contraseña debe tener al menos 4 caracteres.' });
        }

        // Solo el propio usuario o un SuperAdmin puede cambiar la contraseña
        if (req.user.id !== userId && req.user.rol !== 'SUPERADMIN') {
            return res.status(403).json({ error: 'No tiene permiso para cambiar la contraseña de este usuario.' });
        }

        const hash = bcrypt.hashSync(newPassword, 10);
        await run(`UPDATE usuarios SET password = ? WHERE id = ?`, [hash, userId]);

        await run(
            `INSERT INTO auditoria (usuario, accion, detalle) VALUES (?, 'CAMBIO_PASSWORD', ?)`,
            [req.user.username, `Cambio de contraseña para usuario ID: ${userId}`]
        );

        res.json({ message: 'Contraseña actualizada correctamente.' });
    } catch (error) {
        res.status(500).json({ error: 'Error al actualizar contraseña.' });
    }
});

// GET /api/auth/auditoria (Solo SuperAdmin)
router.get('/auditoria', authenticateToken, requireSuperAdmin, async (req, res) => {
    try {
        const logs = await all(`SELECT * FROM auditoria ORDER BY id DESC LIMIT 150`);
        res.json({ logs });
    } catch (error) {
        res.status(500).json({ error: 'Error al consultar auditoría.' });
    }
});

module.exports = {
    router,
    authenticateToken,
    requireSuperAdmin
};
