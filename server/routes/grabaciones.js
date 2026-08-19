const express = require('express');
const router = express.Router();
const { get, run, all } = require('../db');
const { authenticateToken } = require('../auth');
const { buildSearchFilter } = require('../searchHelper');

// GET /api/grabaciones
// Query params: start, end, month (YYYY-MM), date (YYYY-MM-DD), estado, rbd, comuna
router.get('/', authenticateToken, async (req, res) => {
    try {
        const { start, end, month, date, estado, rbd, comuna, q } = req.query;
        let whereClauses = [];
        let params = [];

        if (start && end) {
            whereClauses.push(`(
                (g.fecha_programada BETWEEN ? AND ?) OR
                (g.fecha_presencial IS NOT NULL AND g.fecha_presencial BETWEEN ? AND ?)
            )`);
            params.push(start, end, start, end);
        } else if (month) {
            whereClauses.push(`(
                g.fecha_programada LIKE ? OR
                (g.fecha_presencial IS NOT NULL AND g.fecha_presencial LIKE ?)
            )`);
            params.push(`${month}%`, `${month}%`);
        } else if (date) {
            whereClauses.push(`(g.fecha_programada = ? OR g.fecha_presencial = ?)`);
            params.push(date, date);
        }

        if (estado && estado !== 'TODOS') {
            if (estado === 'APROBADO') {
                whereClauses.push(`(g.estado = 'APROBADO' OR (g.estado = 'REAGENDADO' AND g.estado_presencial = 'APROBADO'))`);
            } else if (estado === 'GRABADO') {
                whereClauses.push(`(g.estado = 'GRABADO' OR (g.estado = 'REAGENDADO' AND g.estado_presencial = 'GRABADO'))`);
            } else if (estado === 'RECHAZADO') {
                whereClauses.push(`(g.estado = 'RECHAZADO' OR (g.estado = 'REAGENDADO' AND g.estado_presencial = 'RECHAZADO'))`);
            } else if (estado === 'REAGENDADO') {
                whereClauses.push(`(g.estado = 'REAGENDADO' AND (g.estado_presencial IS NULL OR g.estado_presencial = 'PROGRAMADO'))`);
            } else {
                whereClauses.push(`g.estado = ?`);
                params.push(estado);
            }
        }

        if (rbd && rbd !== 'TODOS') {
            whereClauses.push(`d.rbd = ?`);
            params.push(rbd);
        }

        if (comuna && comuna !== 'TODAS') {
            whereClauses.push(`d.comuna = ?`);
            params.push(comuna);
        }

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

        const whereSql = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';

        const sql = `
            SELECT 
                g.*,
                d.nombre_completo AS docente_nombre,
                d.apellido_paterno,
                d.apellido_materno,
                d.nombres,
                d.rut AS docente_rut,
                d.email AS docente_email,
                d.telefono AS docente_telefono,
                d.rbd,
                d.comuna,
                d.asignatura,
                c.nombre AS colegio_nombre,
                c.dependencia AS colegio_dependencia
            FROM grabaciones g
            JOIN docentes d ON g.docente_id = d.id
            LEFT JOIN colegios c ON d.rbd = c.rbd
            ${whereSql}
            ORDER BY 
                COALESCE(g.fecha_presencial, g.fecha_programada) ASC, 
                COALESCE(g.hora_presencial, g.hora_programada) ASC
        `;

        const grabaciones = await all(sql, params);
        res.json({ grabaciones });
    } catch (error) {
        console.error('Error al listar grabaciones:', error);
        res.status(500).json({ error: 'Error al consultar grabaciones.' });
    }
});

// POST /api/grabaciones (Agendar nueva grabación o actualizar si ya existe)
router.post('/', authenticateToken, async (req, res) => {
    try {
        const {
            docente_id,
            fecha_programada,
            hora_programada,
            estado,
            fecha_grabacion,
            fecha_resolucion,
            motivo_rechazo,
            fecha_presencial,
            hora_presencial,
            observaciones_presencial,
            fecha_presencial_grabado,
            fecha_presencial_resolucion,
            estado_presencial,
            motivo_rechazo_presencial
        } = req.body;

        if (!docente_id || !fecha_programada || !hora_programada) {
            return res.status(400).json({ error: 'Docente, fecha programada y hora son requeridos.' });
        }

        const est = estado || 'PROGRAMADO';
        const hora = hora_programada;
        const todayStr = new Date().toISOString().split('T')[0];

        let finalFechaGrabacion = fecha_grabacion || null;
        let finalFechaResolucion = fecha_resolucion || null;

        if (est === 'GRABADO' && !finalFechaGrabacion) {
            finalFechaGrabacion = todayStr;
        }
        if ((est === 'APROBADO' || est === 'RECHAZADO') && !finalFechaResolucion) {
            finalFechaResolucion = todayStr;
        }

        let finalFechaPresGrab = fecha_presencial_grabado || null;
        let finalFechaPresRes = fecha_presencial_resolucion || null;
        const estPres = estado_presencial || 'PROGRAMADO';

        if (estPres === 'GRABADO' && !finalFechaPresGrab) {
            finalFechaPresGrab = todayStr;
        }
        if ((estPres === 'APROBADO' || estPres === 'RECHAZADO') && !finalFechaPresRes) {
            finalFechaPresRes = todayStr;
        }

        const existGrab = await get(`SELECT id FROM grabaciones WHERE docente_id = ? ORDER BY id DESC LIMIT 1`, [docente_id]);
        let grabId;

        if (existGrab) {
            grabId = existGrab.id;
            await run(`
                UPDATE grabaciones SET
                    fecha_programada = ?,
                    hora_programada = ?,
                    estado = ?,
                    fecha_grabacion = ?,
                    fecha_resolucion = ?,
                    motivo_rechazo = ?,
                    fecha_presencial = ?,
                    hora_presencial = ?,
                    observaciones_presencial = ?,
                    fecha_presencial_grabado = ?,
                    fecha_presencial_resolucion = ?,
                    estado_presencial = ?,
                    motivo_rechazo_presencial = ?,
                    actualizado_por = ?,
                    updated_at = CURRENT_TIMESTAMP
                WHERE id = ?
            `, [
                fecha_programada,
                hora,
                est,
                finalFechaGrabacion,
                finalFechaResolucion,
                motivo_rechazo || null,
                fecha_presencial || null,
                hora_presencial || null,
                observaciones_presencial || null,
                finalFechaPresGrab,
                finalFechaPresRes,
                estPres,
                motivo_rechazo_presencial || null,
                req.user.username,
                grabId
            ]);
        } else {
            const result = await run(`
                INSERT INTO grabaciones (
                    docente_id, fecha_programada, hora_programada, estado,
                    fecha_grabacion, fecha_resolucion, motivo_rechazo,
                    fecha_presencial, hora_presencial, observaciones_presencial,
                    fecha_presencial_grabado, fecha_presencial_resolucion, estado_presencial, motivo_rechazo_presencial,
                    creado_por, actualizado_por
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            `, [
                docente_id,
                fecha_programada,
                hora,
                est,
                finalFechaGrabacion,
                finalFechaResolucion,
                motivo_rechazo || null,
                fecha_presencial || null,
                hora_presencial || null,
                observaciones_presencial || null,
                finalFechaPresGrab,
                finalFechaPresRes,
                estPres,
                motivo_rechazo_presencial || null,
                req.user.username,
                req.user.username
            ]);
            grabId = result.lastID;
        }

        const docente = await get(`SELECT nombre_completo, rbd FROM docentes WHERE id = ?`, [docente_id]);

        const detalleAuditoria = `Agendamiento guardado para ${docente ? docente.nombre_completo : docente_id}: Estado '${est}' (Prog: ${fecha_programada} ${hora})` +
            (est === 'REAGENDADO' ? ` - Presencial: ${fecha_presencial} ${hora_presencial || ''} (${estPres})` : '');

        const snapshotObj = {
            fecha_programada,
            hora_programada: hora,
            estado: est,
            fecha_grabacion: finalFechaGrabacion,
            fecha_resolucion: finalFechaResolucion,
            motivo_rechazo: motivo_rechazo || null,
            fecha_presencial: fecha_presencial || null,
            hora_presencial: hora_presencial || null,
            observaciones_presencial: observaciones_presencial || null,
            fecha_presencial_grabado: finalFechaPresGrab,
            fecha_presencial_resolucion: finalFechaPresRes,
            estado_presencial: estPres,
            motivo_rechazo_presencial: motivo_rechazo_presencial || null
        };

        await run(`
            INSERT INTO auditoria (usuario, accion, detalle, docente_id, grabacion_id, snapshot)
            VALUES (?, 'GUARDAR_AGENDAMIENTO', ?, ?, ?, ?)
        `, [
            req.user.username,
            detalleAuditoria,
            docente_id,
            grabId,
            JSON.stringify(snapshotObj)
        ]);

        res.status(201).json({ id: grabId, message: 'Agendamiento registrado exitosamente.' });
    } catch (error) {
        console.error('Error al agendar:', error);
        res.status(500).json({ error: 'Error al registrar agendamiento.' });
    }
});

// PUT /api/grabaciones/:id (Actualizar estado y datos de la grabación)
router.put('/:id', authenticateToken, async (req, res) => {
    try {
        const id = parseInt(req.params.id);
        const {
            fecha_programada,
            hora_programada,
            estado,
            fecha_grabacion,
            fecha_resolucion,
            motivo_rechazo,
            fecha_presencial,
            hora_presencial,
            observaciones_presencial,
            fecha_presencial_grabado,
            fecha_presencial_resolucion,
            estado_presencial,
            motivo_rechazo_presencial
        } = req.body;

        const current = await get(`
            SELECT g.*, d.nombre_completo 
            FROM grabaciones g 
            JOIN docentes d ON g.docente_id = d.id 
            WHERE g.id = ?
        `, [id]);

        if (!current) {
            return res.status(404).json({ error: 'Grabación no encontrada.' });
        }

        const todayStr = new Date().toISOString().split('T')[0];

        // Lógica de fechas automáticas según cambio de estado inicial
        let finalFechaGrabacion = fecha_grabacion !== undefined ? fecha_grabacion : current.fecha_grabacion;
        let finalFechaResolucion = fecha_resolucion !== undefined ? fecha_resolucion : current.fecha_resolucion;

        if (estado === 'GRABADO' && !finalFechaGrabacion) {
            finalFechaGrabacion = todayStr;
        }

        if ((estado === 'APROBADO' || estado === 'RECHAZADO') && !finalFechaResolucion) {
            finalFechaResolucion = todayStr;
        }

        // Lógica de fechas automáticas según cambio de estado presencial
        const estPres = estado_presencial !== undefined ? estado_presencial : (current.estado_presencial || 'PROGRAMADO');
        let finalFechaPresGrab = fecha_presencial_grabado !== undefined ? fecha_presencial_grabado : current.fecha_presencial_grabado;
        let finalFechaPresRes = fecha_presencial_resolucion !== undefined ? fecha_presencial_resolucion : current.fecha_presencial_resolucion;

        if (estPres === 'GRABADO' && !finalFechaPresGrab) {
            finalFechaPresGrab = todayStr;
        }
        if ((estPres === 'APROBADO' || estPres === 'RECHAZADO') && !finalFechaPresRes) {
            finalFechaPresRes = todayStr;
        }

        await run(`
            UPDATE grabaciones SET 
                fecha_programada = COALESCE(?, fecha_programada),
                hora_programada = COALESCE(?, hora_programada),
                estado = COALESCE(?, estado),
                fecha_grabacion = ?,
                fecha_resolucion = ?,
                motivo_rechazo = ?,
                fecha_presencial = ?,
                hora_presencial = ?,
                observaciones_presencial = ?,
                fecha_presencial_grabado = ?,
                fecha_presencial_resolucion = ?,
                estado_presencial = ?,
                motivo_rechazo_presencial = ?,
                actualizado_por = ?,
                updated_at = CURRENT_TIMESTAMP
            WHERE id = ?
        `, [
            fecha_programada || null,
            hora_programada || null,
            estado || null,
            finalFechaGrabacion,
            finalFechaResolucion,
            motivo_rechazo || null,
            fecha_presencial || null,
            hora_presencial || null,
            observaciones_presencial || null,
            finalFechaPresGrab,
            finalFechaPresRes,
            estPres,
            motivo_rechazo_presencial || null,
            req.user.username,
            id
        ]);

        const detalleAuditoria = `Grabación ID ${id} (${current.nombre_completo}): Estado '${current.estado}' -> '${estado}'. ` +
            (estado === 'REAGENDADO' ? `Reagendado presencial: ${fecha_presencial} ${hora_presencial || ''} (${estPres}). ` : '') +
            (motivo_rechazo ? `Motivo: ${motivo_rechazo}. ` : '');

        const snapshotObj = {
            fecha_programada: fecha_programada || current.fecha_programada,
            hora_programada: hora_programada || current.hora_programada,
            estado: estado || current.estado,
            fecha_grabacion: finalFechaGrabacion,
            fecha_resolucion: finalFechaResolucion,
            motivo_rechazo: motivo_rechazo || null,
            fecha_presencial: fecha_presencial || null,
            hora_presencial: hora_presencial || null,
            observaciones_presencial: observaciones_presencial || null,
            fecha_presencial_grabado: finalFechaPresGrab,
            fecha_presencial_resolucion: finalFechaPresRes,
            estado_presencial: estPres,
            motivo_rechazo_presencial: motivo_rechazo_presencial || null
        };

        await run(`
            INSERT INTO auditoria (usuario, accion, detalle, docente_id, grabacion_id, snapshot)
            VALUES (?, 'ACTUALIZAR_ESTADO', ?, ?, ?, ?)
        `, [
            req.user.username,
            detalleAuditoria,
            current.docente_id,
            id,
            JSON.stringify(snapshotObj)
        ]);

        res.json({ message: 'Grabación actualizada exitosamente.' });
    } catch (error) {
        console.error('Error al actualizar grabación:', error);
        res.status(500).json({ error: 'Error al actualizar grabación.' });
    }
});

// GET /api/grabaciones/:id/historial
router.get('/:id/historial', authenticateToken, async (req, res) => {
    try {
        const id = parseInt(req.params.id);
        const grab = await get(`SELECT docente_id FROM grabaciones WHERE id = ?`, [id]);
        const docenteId = grab ? grab.docente_id : null;

        const params = docenteId ? [id, docenteId] : [id];
        const whereClause = docenteId ? `WHERE a.grabacion_id = ? OR a.docente_id = ?` : `WHERE a.grabacion_id = ?`;

        const historial = await all(`
            SELECT a.*, u.nombre as nombre_usuario, u.rol as rol_usuario
            FROM auditoria a
            LEFT JOIN usuarios u ON a.usuario = u.username
            ${whereClause}
            ORDER BY a.id DESC
            LIMIT 25
        `, params);

        res.json({ historial });
    } catch (error) {
        console.error('Error al obtener historial:', error);
        res.status(500).json({ error: 'Error al obtener historial.' });
    }
});

// DELETE /api/grabaciones/:id
router.delete('/:id', authenticateToken, async (req, res) => {
    try {
        const id = parseInt(req.params.id);
        const current = await get(`SELECT * FROM grabaciones WHERE id = ?`, [id]);
        
        await run(`DELETE FROM grabaciones WHERE id = ?`, [id]);

        await run(`
            INSERT INTO auditoria (usuario, accion, detalle, grabacion_id, docente_id)
            VALUES (?, 'ELIMINAR_AGENDAMIENTO', ?, ?, ?)
        `, [req.user.username, `Agendamiento ID ${id} anulado`, id, current ? current.docente_id : null]);

        res.json({ message: 'Agendamiento eliminado correctamente.' });
    } catch (error) {
        res.status(500).json({ error: 'Error al eliminar agendamiento.' });
    }
});

module.exports = router;
