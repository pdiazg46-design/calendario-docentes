const express = require('express');
const router = express.Router();
const { get, run, all } = require('../db');
const { authenticateToken } = require('../auth');
const { buildSearchFilter } = require('../searchHelper');

// GET /api/colegios
router.get('/', authenticateToken, async (req, res) => {
    try {
        const { q, comuna } = req.query;
        let whereClauses = [];
        let params = [];

        if (q && q.trim()) {
            const searchFilter = buildSearchFilter(q, ['c.nombre', 'c.rbd', 'c.comuna', 'c.dependencia', 'c.direccion']);
            whereClauses.push(...searchFilter.clauses);
            params.push(...searchFilter.params);
        }

        if (comuna && comuna.trim() && comuna !== 'TODAS') {
            whereClauses.push(`comuna = ?`);
            params.push(comuna.trim());
        }

        const whereSql = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';
        
        const sql = `
            SELECT 
                c.*,
                (SELECT COUNT(*) FROM docentes WHERE rbd = c.rbd) AS total_docentes,
                (SELECT COUNT(*) FROM grabaciones g JOIN docentes d ON g.docente_id = d.id WHERE d.rbd = c.rbd AND g.estado = 'APROBADO') AS total_aprobados
            FROM colegios c
            ${whereSql}
            ORDER BY c.nombre ASC
        `;

        const colegios = await all(sql, params);
        res.json({ colegios });
    } catch (error) {
        res.status(500).json({ error: 'Error al listar colegios.' });
    }
});

// POST /api/colegios
router.post('/', authenticateToken, async (req, res) => {
    try {
        const { rbd, nombre, comuna, dependencia, direccion } = req.body;
        if (!rbd || !nombre || !comuna) {
            return res.status(400).json({ error: 'RBD, nombre y comuna son obligatorios.' });
        }

        const existing = await get(`SELECT id FROM colegios WHERE rbd = ?`, [rbd.trim()]);
        if (existing) {
            return res.status(400).json({ error: 'El código RBD ya se encuentra registrado.' });
        }

        const result = await run(`
            INSERT INTO colegios (rbd, nombre, comuna, dependencia, direccion)
            VALUES (?, ?, ?, ?, ?)
        `, [rbd.trim(), nombre.trim(), comuna.trim(), dependencia ? dependencia.trim() : null, direccion ? direccion.trim() : null]);

        res.status(201).json({ id: result.lastID, message: 'Colegio registrado exitosamente.' });
    } catch (error) {
        res.status(500).json({ error: 'Error al registrar colegio.' });
    }
});

// PUT /api/colegios/:id
router.put('/:id', authenticateToken, async (req, res) => {
    try {
        const id = parseInt(req.params.id);
        const { rbd, nombre, comuna, dependencia, direccion } = req.body;

        await run(`
            UPDATE colegios SET rbd = ?, nombre = ?, comuna = ?, dependencia = ?, direccion = ?
            WHERE id = ?
        `, [rbd.trim(), nombre.trim(), comuna.trim(), dependencia || null, direccion || null, id]);

        res.json({ message: 'Colegio actualizado correctamente.' });
    } catch (error) {
        res.status(500).json({ error: 'Error al actualizar colegio.' });
    }
});

// DELETE /api/colegios/:id
router.delete('/:id', authenticateToken, async (req, res) => {
    try {
        const id = parseInt(req.params.id);
        await run(`DELETE FROM colegios WHERE id = ?`, [id]);
        res.json({ message: 'Colegio eliminado correctamente.' });
    } catch (error) {
        res.status(500).json({ error: 'Error al eliminar colegio.' });
    }
});

module.exports = router;
