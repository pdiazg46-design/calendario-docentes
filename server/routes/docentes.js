const express = require('express');
const router = express.Router();
const { get, run, all } = require('../db');
const { authenticateToken } = require('../auth');
const { buildSearchFilter } = require('../searchHelper');

// GET /api/docentes
// Query params: q (búsqueda general), letra (filtro primer apellido A-Z), rbd, comuna, estado, limit, offset
router.get('/', authenticateToken, async (req, res) => {
    try {
        const { q, letra, rbd, comuna, estado } = req.query;
        let whereClauses = [];
        let params = [];

        if (q && q.trim()) {
            const searchFilter = buildSearchFilter(q, [
                'd.nombre_completo',
                'd.nombres',
                'd.apellido_paterno',
                'd.apellido_materno',
                "(d.nombres || ' ' || d.apellido_paterno || ' ' || COALESCE(d.apellido_materno, ''))",
                'd.rut',
                'd.rbd',
                'd.comuna',
                'd.asignatura',
                'c.nombre',
                'c.rbd',
                'c.comuna'
            ]);
            whereClauses.push(...searchFilter.clauses);
            params.push(...searchFilter.params);
        }

        if (letra && letra.trim() && letra !== 'TODAS') {
            whereClauses.push(`UPPER(SUBSTR(d.apellido_paterno, 1, 1)) = ?`);
            params.push(letra.trim().toUpperCase());
        }

        if (rbd && rbd.trim() && rbd !== 'TODOS') {
            whereClauses.push(`d.rbd = ?`);
            params.push(rbd.trim());
        }

        if (comuna && comuna.trim() && comuna !== 'TODAS') {
            whereClauses.push(`d.comuna = ?`);
            params.push(comuna.trim());
        }

        if (estado && estado.trim() && estado !== 'TODOS') {
            if (estado === 'SIN_AGENDAR') {
                whereClauses.push(`g.id IS NULL`);
            } else if (estado === 'APROBADO') {
                whereClauses.push(`(g.estado = 'APROBADO' OR (g.estado = 'REAGENDADO' AND g.estado_presencial = 'APROBADO'))`);
            } else if (estado === 'GRABADO') {
                whereClauses.push(`(g.estado = 'GRABADO' OR (g.estado = 'REAGENDADO' AND g.estado_presencial = 'GRABADO'))`);
            } else if (estado === 'RECHAZADO') {
                whereClauses.push(`(g.estado = 'RECHAZADO' OR (g.estado = 'REAGENDADO' AND g.estado_presencial = 'RECHAZADO'))`);
            } else if (estado === 'REAGENDADO') {
                whereClauses.push(`(g.estado = 'REAGENDADO' AND (g.estado_presencial IS NULL OR g.estado_presencial = 'PROGRAMADO'))`);
            } else {
                whereClauses.push(`g.estado = ?`);
                params.push(estado.trim());
            }
        }

        const whereSql = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';

        // Obtenemos el docente con su colegio y la última grabación registrada
        const sql = `
            SELECT 
                d.id,
                d.rut,
                d.apellido_paterno,
                d.apellido_materno,
                d.nombres,
                d.nombre_completo,
                d.email,
                d.telefono,
                d.rbd,
                d.comuna,
                d.asignatura,
                c.nombre AS nombre_colegio,
                c.dependencia AS dependencia_colegio,
                g.id AS grabacion_id,
                g.fecha_programada,
                g.hora_programada,
                g.estado AS estado_grabacion,
                g.fecha_grabacion,
                g.fecha_resolucion,
                g.motivo_rechazo,
                g.fecha_presencial,
                g.hora_presencial,
                g.observaciones_presencial,
                g.fecha_presencial_grabado,
                g.fecha_presencial_resolucion,
                g.estado_presencial,
                g.motivo_rechazo_presencial,
                g.actualizado_por
            FROM docentes d
            LEFT JOIN colegios c ON d.rbd = c.rbd
            LEFT JOIN grabaciones g ON g.id = (
                SELECT id FROM grabaciones 
                WHERE docente_id = d.id 
                ORDER BY id DESC LIMIT 1
            )
            ${whereSql}
            ORDER BY d.apellido_paterno ASC, d.apellido_materno ASC, d.nombres ASC
        `;

        const docentes = await all(sql, params);
        res.json({ docentes });
    } catch (error) {
        console.error('Error al listar docentes:', error);
        res.status(500).json({ error: 'Error al consultar docentes.' });
    }
});

// GET /api/docentes/comunas (Lista de comunas únicas para el selector dropdown)
router.get('/comunas', authenticateToken, async (req, res) => {
    try {
        const rows = await all(`
            SELECT DISTINCT comuna FROM (
                SELECT comuna FROM colegios WHERE comuna IS NOT NULL AND comuna != ''
                UNION
                SELECT comuna FROM docentes WHERE comuna IS NOT NULL AND comuna != ''
            ) ORDER BY comuna ASC
        `);
        const comunas = rows.map(r => r.comuna);
        res.json({ comunas });
    } catch (error) {
        res.status(500).json({ error: 'Error al consultar comunas.' });
    }
});

// GET /api/docentes/:id
router.get('/:id', authenticateToken, async (req, res) => {
    try {
        const id = parseInt(req.params.id);
        const docente = await get(`
            SELECT d.*, c.nombre AS nombre_colegio 
            FROM docentes d
            LEFT JOIN colegios c ON d.rbd = c.rbd
            WHERE d.id = ?
        `, [id]);

        if (!docente) return res.status(404).json({ error: 'Docente no encontrado.' });

        const grabaciones = await all(`
            SELECT * FROM grabaciones WHERE docente_id = ? ORDER BY id DESC
        `, [id]);

        res.json({ docente, grabaciones });
    } catch (error) {
        res.status(500).json({ error: 'Error al obtener docente.' });
    }
});

// POST /api/docentes
router.post('/', authenticateToken, async (req, res) => {
    try {
        const { rut, apellido_paterno, apellido_materno, nombres, email, telefono, rbd, comuna, asignatura } = req.body;

        if (!apellido_paterno || !nombres || !rbd || !comuna) {
            return res.status(400).json({ error: 'Apellido paterno, nombres, RBD y comuna son obligatorios.' });
        }

        const nombre_completo = `${apellido_paterno.trim()} ${(apellido_materno || '').trim()} ${nombres.trim()}`.replace(/\s+/g, ' ').trim();

        // Verificar o registrar colegio si no existe
        const col = await get(`SELECT rbd FROM colegios WHERE rbd = ?`, [rbd.trim()]);
        if (!col) {
            await run(
                `INSERT INTO colegios (rbd, nombre, comuna) VALUES (?, ?, ?)`,
                [rbd.trim(), `Colegio RBD ${rbd.trim()}`, comuna.trim()]
            );
        }

        const result = await run(`
            INSERT INTO docentes (rut, apellido_paterno, apellido_materno, nombres, nombre_completo, email, telefono, rbd, comuna, asignatura)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `, [
            rut ? rut.trim() : null,
            apellido_paterno.trim(),
            apellido_materno ? apellido_materno.trim() : '',
            nombres.trim(),
            nombre_completo,
            email ? email.trim() : null,
            telefono ? telefono.trim() : null,
            rbd.trim(),
            comuna.trim(),
            asignatura ? asignatura.trim() : null
        ]);

        await run(
            `INSERT INTO auditoria (usuario, accion, detalle, docente_id) VALUES (?, 'CREAR_DOCENTE', ?, ?)`,
            [req.user.username, `Docente creado: ${nombre_completo} (RBD: ${rbd})`, result.lastID]
        );

        res.status(201).json({ id: result.lastID, message: 'Docente registrado exitosamente.' });
    } catch (error) {
        console.error('Error al crear docente:', error);
        res.status(500).json({ error: 'Error al crear docente.' });
    }
});

// PUT /api/docentes/:id
router.put('/:id', authenticateToken, async (req, res) => {
    try {
        const id = parseInt(req.params.id);
        const { rut, apellido_paterno, apellido_materno, nombres, email, telefono, rbd, comuna, asignatura } = req.body;

        if (!apellido_paterno || !nombres || !rbd || !comuna) {
            return res.status(400).json({ error: 'Apellido paterno, nombres, RBD y comuna son obligatorios.' });
        }

        const nombre_completo = `${apellido_paterno.trim()} ${(apellido_materno || '').trim()} ${nombres.trim()}`.replace(/\s+/g, ' ').trim();

        await run(`
            UPDATE docentes SET 
                rut = ?, apellido_paterno = ?, apellido_materno = ?, nombres = ?, 
                nombre_completo = ?, email = ?, telefono = ?, rbd = ?, comuna = ?, asignatura = ?
            WHERE id = ?
        `, [
            rut ? rut.trim() : null,
            apellido_paterno.trim(),
            apellido_materno ? apellido_materno.trim() : '',
            nombres.trim(),
            nombre_completo,
            email ? email.trim() : null,
            telefono ? telefono.trim() : null,
            rbd.trim(),
            comuna.trim(),
            asignatura ? asignatura.trim() : null,
            id
        ]);

        await run(
            `INSERT INTO auditoria (usuario, accion, detalle, docente_id) VALUES (?, 'EDITAR_DOCENTE', ?, ?)`,
            [req.user.username, `Docente actualizado: ${nombre_completo}`, id]
        );

        res.json({ message: 'Docente actualizado correctamente.' });
    } catch (error) {
        res.status(500).json({ error: 'Error al actualizar docente.' });
    }
});

// DELETE /api/docentes/:id (Eliminar docente)
router.delete('/:id', authenticateToken, async (req, res) => {
    try {
        const id = parseInt(req.params.id);
        const docente = await get(`SELECT nombre_completo FROM docentes WHERE id = ?`, [id]);
        
        await run(`DELETE FROM docentes WHERE id = ?`, [id]);

        await run(
            `INSERT INTO auditoria (usuario, accion, detalle, docente_id) VALUES (?, 'ELIMINAR_DOCENTE', ?, ?)`,
            [req.user.username, `Docente eliminado: ${docente ? docente.nombre_completo : id}`, id]
        );

        res.json({ message: 'Docente eliminado correctamente.' });
    } catch (error) {
        res.status(500).json({ error: 'Error al eliminar docente.' });
    }
});

module.exports = router;
