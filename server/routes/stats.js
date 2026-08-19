const express = require('express');
const router = express.Router();
const { get, all } = require('../db');
const { authenticateToken } = require('../auth');

// GET /api/stats
router.get('/', authenticateToken, async (req, res) => {
    try {
        const { comuna, rbd } = req.query;
        let whereClauses = [];
        let params = [];

        if (comuna && comuna !== 'TODAS') {
            whereClauses.push(`d.comuna = ?`);
            params.push(comuna);
        }

        if (rbd && rbd !== 'TODOS') {
            whereClauses.push(`d.rbd = ?`);
            params.push(rbd);
        }

        const whereSql = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';

        // Total docentes registrados
        const totalDocentesRow = await get(`
            SELECT COUNT(*) AS total 
            FROM docentes d 
            ${whereSql}
        `, params);

        // Desglose de estados de grabaciones
        const estadosStats = await all(`
            SELECT 
                SUM(CASE WHEN g.estado = 'PROGRAMADO' THEN 1 ELSE 0 END) AS programados,
                SUM(CASE WHEN (g.estado = 'GRABADO') OR (g.estado = 'REAGENDADO' AND g.estado_presencial = 'GRABADO') THEN 1 ELSE 0 END) AS grabados,
                SUM(CASE WHEN (g.estado = 'APROBADO') OR (g.estado = 'REAGENDADO' AND g.estado_presencial = 'APROBADO') THEN 1 ELSE 0 END) AS aprobados,
                SUM(CASE WHEN (g.estado = 'RECHAZADO') OR (g.estado = 'REAGENDADO' AND g.estado_presencial = 'RECHAZADO') THEN 1 ELSE 0 END) AS rechazados,
                SUM(CASE WHEN g.estado = 'REAGENDADO' AND (g.estado_presencial IS NULL OR g.estado_presencial = 'PROGRAMADO') THEN 1 ELSE 0 END) AS reagendados,
                COUNT(g.id) AS total_grabaciones
            FROM grabaciones g
            JOIN docentes d ON g.docente_id = d.id
            ${whereSql}
        `, params);

        const estRow = estadosStats[0] || {};
        let stats = {
            total_docentes: totalDocentesRow.total || 0,
            programados: estRow.programados || 0,
            grabados: estRow.grabados || 0,
            aprobados: estRow.aprobados || 0,
            rechazados: estRow.rechazados || 0,
            reagendados: estRow.reagendados || 0,
            sin_agendar: 0
        };

        stats.sin_agendar = Math.max(0, stats.total_docentes - (estRow.total_grabaciones || 0));

        // Desglose por comuna
        const comunasStats = await all(`
            SELECT 
                d.comuna,
                COUNT(d.id) AS total_docentes,
                SUM(CASE WHEN g.estado = 'PROGRAMADO' THEN 1 ELSE 0 END) AS programados,
                SUM(CASE WHEN (g.estado = 'GRABADO') OR (g.estado = 'REAGENDADO' AND g.estado_presencial = 'GRABADO') THEN 1 ELSE 0 END) AS grabados,
                SUM(CASE WHEN (g.estado = 'APROBADO') OR (g.estado = 'REAGENDADO' AND g.estado_presencial = 'APROBADO') THEN 1 ELSE 0 END) AS aprobados,
                SUM(CASE WHEN (g.estado = 'RECHAZADO') OR (g.estado = 'REAGENDADO' AND g.estado_presencial = 'RECHAZADO') THEN 1 ELSE 0 END) AS rechazados,
                SUM(CASE WHEN g.estado = 'REAGENDADO' AND (g.estado_presencial IS NULL OR g.estado_presencial = 'PROGRAMADO') THEN 1 ELSE 0 END) AS reagendados
            FROM docentes d
            LEFT JOIN grabaciones g ON g.docente_id = d.id
            GROUP BY d.comuna
            ORDER BY total_docentes DESC
        `);

        // Desglose por colegios
        const colegiosStats = await all(`
            SELECT 
                c.rbd,
                c.nombre AS nombre_colegio,
                c.comuna,
                COUNT(d.id) AS total_docentes,
                SUM(CASE WHEN g.estado = 'APROBADO' THEN 1 ELSE 0 END) AS aprobados,
                SUM(CASE WHEN g.estado = 'REAGENDADO' THEN 1 ELSE 0 END) AS reagendados
            FROM colegios c
            LEFT JOIN docentes d ON d.rbd = c.rbd
            LEFT JOIN grabaciones g ON g.docente_id = d.id
            GROUP BY c.rbd, c.nombre, c.comuna
            ORDER BY c.nombre ASC
        `);

        res.json({
            stats,
            comunasStats,
            colegiosStats
        });
    } catch (error) {
        console.error('Error al calcular estadísticas:', error);
        res.status(500).json({ error: 'Error al obtener estadísticas.' });
    }
});

module.exports = router;
