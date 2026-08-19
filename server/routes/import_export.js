const express = require('express');
const router = express.Router();
const multer = require('multer');
const xlsx = require('xlsx');
const { get, run, all } = require('../db');
const { authenticateToken } = require('../auth');

// Usar almacenamiento en memoria para compatibilidad total con Serverless y Local
const upload = multer({ 
    storage: multer.memoryStorage(),
    limits: { fileSize: 10 * 1024 * 1024 } // 10MB max
});

// GET /api/io/template (Descargar plantilla Excel modelo)
router.get('/template', (req, res) => {
    try {
        const wb = xlsx.utils.book_new();
        const sampleData = [
            {
                'RUT': '15.482.910-3',
                'APELLIDO_PATERNO': 'Álvarez',
                'APELLIDO_MATERNO': 'Gómez',
                'NOMBRES': 'María José',
                'RBD': '9845',
                'NOMBRE_COLEGIO': 'Liceo Bicentenario Italia',
                'COMUNA': 'Santiago',
                'ASIGNATURA': 'Lenguaje y Comunicación',
                'TELEFONO': '+56912345678',
                'EMAIL': 'm.alvarez@ejemplo.cl',
                'FECHA_PROGRAMADA': '2026-08-25',
                'HORA_PROGRAMADA': '10:00'
            },
            {
                'RUT': '16.784.112-K',
                'APELLIDO_PATERNO': 'Bustamante',
                'APELLIDO_MATERNO': 'Rojas',
                'NOMBRES': 'Carlos Andrés',
                'RBD': '10234',
                'NOMBRE_COLEGIO': 'Colegio Carmela Carvajal',
                'COMUNA': 'Providencia',
                'ASIGNATURA': 'Matemática',
                'TELEFONO': '+56987654321',
                'EMAIL': 'c.bustamante@ejemplo.cl',
                'FECHA_PROGRAMADA': '2026-08-26',
                'HORA_PROGRAMADA': '09:30'
            }
        ];

        const ws = xlsx.utils.json_to_sheet(sampleData);
        xlsx.utils.book_append_sheet(wb, ws, 'Docentes');

        const buffer = xlsx.write(wb, { type: 'buffer', bookType: 'xlsx' });
        res.setHeader('Content-Disposition', 'attachment; filename="Plantilla_Docentes_DocenteMas.xlsx"');
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.send(buffer);
    } catch (error) {
        console.error('Error generando plantilla:', error);
        res.status(500).json({ error: 'Error al generar plantilla Excel.' });
    }
});

// POST /api/io/import (Cargar masivamente docentes desde Excel o CSV)
router.post('/import', authenticateToken, upload.single('file'), async (req, res) => {
    try {
        if (!req.file || !req.file.buffer) {
            return res.status(400).json({ error: 'No se ha subido ningún archivo.' });
        }

        const workbook = xlsx.read(req.file.buffer, { type: 'buffer' });
        const sheetName = workbook.SheetNames[0];
        const rows = xlsx.utils.sheet_to_json(workbook.Sheets[sheetName]);

        if (!rows || rows.length === 0) {
            return res.status(400).json({ error: 'El archivo está vacío o no contiene registros válidos.' });
        }

        let procesados = 0;
        let errores = [];

        for (let i = 0; i < rows.length; i++) {
            const row = rows[i];
            const filaNum = i + 2;

            // Extraer campos normalizados (soportar mayúsculas, minúsculas y formato Planificacion-Entre pares)
            const getVal = (...keys) => {
                for (const k of keys) {
                    if (row[k] !== undefined && row[k] !== null && String(row[k]).trim() !== '' && String(row[k]).trim() !== '-') {
                        return String(row[k]).trim();
                    }
                }
                return '';
            };

            let rut = getVal('RUT', 'rut', 'Rut', 'id_docente', 'ID_DOCENTE');
            let apP = getVal('APELLIDO_PATERNO', 'apellido_paterno', 'Apellido Paterno', 'Apellido_Paterno', 'ApPaterno');
            let apM = getVal('APELLIDO_MATERNO', 'apellido_materno', 'Apellido Materno', 'Apellido_Materno', 'ApMaterno');
            let nombres = getVal('NOMBRES', 'nombres', 'Nombres', 'Nombre', 'NOMBRE');
            const rbd = getVal('RBD', 'rbd', 'Rbd', 'CODIGO_COLEGIO', 'Codigo_Colegio');
            const nombreColegio = getVal('NOMBRE_COLEGIO', 'nombre_colegio', 'Colegio', 'Establecimiento', 'establecimiento');
            const comuna = getVal('COMUNA', 'comuna', 'Comuna');
            const asignatura = getVal('ASIGNATURA', 'asignatura', 'Asignatura', 'Materia');
            const telefono = getVal('TELEFONO', 'telefono', 'Telefono', 'Celular');
            const email = getVal('EMAIL', 'email', 'Email', 'Correo');
            const fechaProg = getVal('FECHA_PROGRAMADA', 'fecha_programada', 'Fecha Programada', 'Fecha', 'fecha_grabada');
            const horaProg = getVal('HORA_PROGRAMADA', 'hora_programada', 'Hora Programada', 'Hora', 'hora_grabada') || '09:00';

            // Soporte para campo unificado 'nombre_docente' (ej: CONSTANZA MELISA ALARCÓN NAVARRO)
            const nombreDocenteRaw = getVal('nombre_docente', 'NOMBRE_DOCENTE', 'Docente', 'Profesor');
            if ((!apP || !nombres) && nombreDocenteRaw) {
                const words = nombreDocenteRaw.split(/\s+/);
                if (words.length >= 4) {
                    nombres = words.slice(0, words.length - 2).join(' ');
                    apP = words[words.length - 2];
                    apM = words[words.length - 1];
                } else if (words.length === 3) {
                    nombres = words[0];
                    apP = words[1];
                    apM = words[2];
                } else if (words.length === 2) {
                    nombres = words[0];
                    apP = words[1];
                    apM = '';
                } else {
                    nombres = nombreDocenteRaw;
                    apP = nombreDocenteRaw;
                    apM = '';
                }
            }

            if (!apP || !nombres || !rbd || !comuna) {
                errores.push(`Fila ${filaNum}: Falta Apellido Paterno, Nombres, RBD o Comuna.`);
                continue;
            }

            const nombreCompleto = `${apP} ${apM} ${nombres}`.replace(/\s+/g, ' ').trim();

            // 1. Asegurar colegio
            const colExist = await get(`SELECT rbd FROM colegios WHERE rbd = ?`, [rbd]);
            if (!colExist) {
                await run(
                    `INSERT INTO colegios (rbd, nombre, comuna) VALUES (?, ?, ?)`,
                    [rbd, nombreColegio || `Colegio RBD ${rbd}`, comuna]
                );
            } else if (nombreColegio && nombreColegio.trim()) {
                await run(
                    `UPDATE colegios SET nombre = ?, comuna = ? WHERE rbd = ?`,
                    [nombreColegio, comuna, rbd]
                );
            }

            // 2. Insertar o actualizar docente
            let docId;
            const docExist = await get(
                `SELECT id FROM docentes WHERE (rut = ? AND ? != '') OR (apellido_paterno = ? AND nombres = ? AND rbd = ?)`,
                [rut, rut, apP, nombres, rbd]
            );

            if (docExist) {
                docId = docExist.id;
                await run(`
                    UPDATE docentes SET 
                        rut = COALESCE(?, rut),
                        apellido_paterno = ?,
                        apellido_materno = ?,
                        nombres = ?,
                        nombre_completo = ?,
                        email = COALESCE(?, email),
                        telefono = COALESCE(?, telefono),
                        rbd = ?,
                        comuna = ?,
                        asignatura = COALESCE(?, asignatura)
                    WHERE id = ?
                `, [rut || null, apP, apM, nombres, nombreCompleto, email || null, telefono || null, rbd, comuna, asignatura || null, docId]);
            } else {
                const resDoc = await run(`
                    INSERT INTO docentes (rut, apellido_paterno, apellido_materno, nombres, nombre_completo, email, telefono, rbd, comuna, asignatura)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                `, [rut || null, apP, apM, nombres, nombreCompleto, email || null, telefono || null, rbd, comuna, asignatura || null]);
                docId = resDoc.lastID;
            }

            // 3. Crear agendamiento si viene fecha programada
            if (fechaProg && docId) {
                const existGrab = await get(`SELECT id FROM grabaciones WHERE docente_id = ?`, [docId]);
                if (!existGrab) {
                    await run(`
                        INSERT INTO grabaciones (docente_id, fecha_programada, hora_programada, estado, creado_por)
                        VALUES (?, ?, ?, 'PROGRAMADO', ?)
                    `, [docId, fechaProg, horaProg, req.user.username]);
                }
            }

            procesados++;
        }

        // Registrar auditoría de importación
        await run(`
            INSERT INTO auditoria (usuario, accion, detalle)
            VALUES (?, 'IMPORTACION_MASIVA', ?)
        `, [req.user.username, `Archivo importado: ${req.file.originalname}. Procesados: ${procesados}, Errores: ${errores.length}`]);

        res.json({
            message: `Proceso finalizado con éxito. ${procesados} registros importados/actualizados.`,
            procesados,
            errores
        });
    } catch (error) {
        console.error('Error en importación:', error);
        res.status(500).json({ error: 'Error procesando el archivo de carga masiva.' });
    }
});

// GET /api/io/export (Exportar todo el estado y calendario a Excel)
router.get('/export', authenticateToken, async (req, res) => {
    try {
        const { comuna, estado, rbd } = req.query;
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
        if (estado && estado !== 'TODOS') {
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
                params.push(estado);
            }
        }

        const whereSql = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';

        const sql = `
            SELECT 
                d.id AS 'ID_DOCENTE',
                d.rut AS 'RUT',
                d.apellido_paterno AS 'APELLIDO_PATERNO',
                d.apellido_materno AS 'APELLIDO_MATERNO',
                d.nombres AS 'NOMBRES',
                d.nombre_completo AS 'NOMBRE_COMPLETO',
                d.asignatura AS 'ASIGNATURA',
                d.telefono AS 'TELEFONO',
                d.email AS 'EMAIL',
                d.rbd AS 'RBD_COLEGIO',
                c.nombre AS 'NOMBRE_COLEGIO',
                d.comuna AS 'COMUNA',
                COALESCE(g.estado, 'SIN AGENDAR') AS 'ESTADO_GRABACION',
                COALESCE(g.fecha_programada, '-') AS 'FECHA_PROGRAMADA',
                COALESCE(g.hora_programada, '-') AS 'HORA_PROGRAMADA',
                COALESCE(g.fecha_grabacion, '-') AS 'FECHA_GRABADO',
                COALESCE(g.fecha_resolucion, '-') AS 'FECHA_RESOLUCION',
                COALESCE(g.motivo_rechazo, '-') AS 'MOTIVO_RECHAZO',
                COALESCE(g.fecha_presencial, '-') AS 'FECHA_PRESENCIAL_AUDIOVISUAL',
                COALESCE(g.hora_presencial, '-') AS 'HORA_PRESENCIAL',
                COALESCE(g.observaciones_presencial, '-') AS 'OBSERVACIONES_PRESENCIAL',
                COALESCE(g.estado_presencial, '-') AS 'ESTADO_PRESENCIAL',
                COALESCE(g.fecha_presencial_grabado, '-') AS 'FECHA_PRESENCIAL_GRABADO',
                COALESCE(g.fecha_presencial_resolucion, '-') AS 'FECHA_PRESENCIAL_RESOLUCION',
                COALESCE(g.motivo_rechazo_presencial, '-') AS 'MOTIVO_RECHAZO_PRESENCIAL',
                COALESCE(g.actualizado_por, g.creado_por, '-') AS 'RESPONSABLE_ULTIMO_CAMBIO'
            FROM docentes d
            LEFT JOIN colegios c ON d.rbd = c.rbd
            LEFT JOIN grabaciones g ON g.id = (
                SELECT id FROM grabaciones 
                WHERE docente_id = d.id 
                ORDER BY id DESC LIMIT 1
            )
            ${whereSql}
            ORDER BY d.apellido_paterno ASC, d.nombres ASC
        `;

        const data = await all(sql, params);

        const wb = xlsx.utils.book_new();
        const ws = xlsx.utils.json_to_sheet(data);

        // Auto-ancho de columnas
        const colWidths = Object.keys(data[0] || {}).map(key => ({
            wch: Math.max(key.length + 3, 14)
        }));
        ws['!cols'] = colWidths;

        xlsx.utils.book_append_sheet(wb, ws, 'DocenteMas_Consolidado');

        const nowStr = new Date().toISOString().split('T')[0];
        const filename = `Reporte_DocenteMas_${nowStr}.xlsx`;

        const buffer = xlsx.write(wb, { type: 'buffer', bookType: 'xlsx' });
        res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.send(buffer);
    } catch (error) {
        console.error('Error al exportar Excel:', error);
        res.status(500).json({ error: 'Error al generar reporte Excel.' });
    }
});

module.exports = router;
