require('dotenv').config();
const sqlite3 = require('sqlite3').verbose();
const { Pool } = require('pg');
const path = require('path');
const fs = require('fs');

async function sync() {
    const connStr = process.env.DATABASE_URL || process.env.SUPABASE_DATABASE_URL;
    if (!connStr) {
        console.error('❌ Error: Debes configurar DATABASE_URL o SUPABASE_DATABASE_URL en tu archivo .env');
        process.exit(1);
    }

    const localDbPath = path.join(__dirname, '..', 'data', 'calendario.db');
    if (!fs.existsSync(localDbPath)) {
        console.error('❌ Error: No se encontró la base de datos local en', localDbPath);
        process.exit(1);
    }

    console.log('🔄 Conectando a Supabase PostgreSQL...');
    const pool = new Pool({
        connectionString: connStr,
        ssl: { rejectUnauthorized: false }
    });

    const localDb = new sqlite3.Database(localDbPath);

    const getLocalRows = (sql) => {
        return new Promise((resolve, reject) => {
            localDb.all(sql, [], (err, rows) => {
                if (err) reject(err);
                else resolve(rows || []);
            });
        });
    };

    try {
        console.log('📋 Creando tablas en Supabase PostgreSQL...');
        await pool.query(`
            CREATE TABLE IF NOT EXISTS usuarios (
                id SERIAL PRIMARY KEY,
                username VARCHAR(255) UNIQUE NOT NULL,
                password TEXT NOT NULL,
                nombre VARCHAR(255) NOT NULL,
                rol VARCHAR(50) NOT NULL CHECK (rol IN ('SUPERADMIN', 'ADMIN')),
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );

            CREATE TABLE IF NOT EXISTS colegios (
                id SERIAL PRIMARY KEY,
                rbd VARCHAR(50) UNIQUE NOT NULL,
                nombre VARCHAR(255) NOT NULL,
                comuna VARCHAR(255) NOT NULL,
                dependencia VARCHAR(255),
                direccion TEXT
            );

            CREATE TABLE IF NOT EXISTS docentes (
                id SERIAL PRIMARY KEY,
                rut VARCHAR(50),
                apellido_paterno VARCHAR(255) NOT NULL,
                apellido_materno VARCHAR(255) DEFAULT '',
                nombres VARCHAR(255) NOT NULL,
                nombre_completo VARCHAR(255) NOT NULL,
                email VARCHAR(255),
                telefono VARCHAR(50),
                rbd VARCHAR(50) NOT NULL,
                comuna VARCHAR(255) NOT NULL,
                asignatura VARCHAR(255),
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (rbd) REFERENCES colegios(rbd) ON UPDATE CASCADE
            );

            CREATE TABLE IF NOT EXISTS grabaciones (
                id SERIAL PRIMARY KEY,
                docente_id INTEGER NOT NULL,
                fecha_programada VARCHAR(50) NOT NULL,
                hora_programada VARCHAR(50) DEFAULT '09:00',
                estado VARCHAR(50) NOT NULL DEFAULT 'PROGRAMADO',
                fecha_grabacion VARCHAR(50),
                fecha_resolucion VARCHAR(50),
                motivo_rechazo TEXT,
                fecha_presencial VARCHAR(50),
                hora_presencial VARCHAR(50),
                observaciones_presencial TEXT,
                fecha_presencial_grabado VARCHAR(50),
                fecha_presencial_resolucion VARCHAR(50),
                estado_presencial VARCHAR(50) DEFAULT 'PROGRAMADO',
                motivo_rechazo_presencial TEXT,
                creado_por VARCHAR(100),
                actualizado_por VARCHAR(100),
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (docente_id) REFERENCES docentes(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS auditoria (
                id SERIAL PRIMARY KEY,
                usuario VARCHAR(100) NOT NULL,
                accion VARCHAR(100) NOT NULL,
                detalle TEXT,
                docente_id INTEGER,
                grabacion_id INTEGER,
                snapshot TEXT,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
        `);

        // 1. Colegios
        const colegios = await getLocalRows('SELECT * FROM colegios');
        console.log(`🏫 Migrando ${colegios.length} colegios a Supabase...`);
        for (const c of colegios) {
            await pool.query(`
                INSERT INTO colegios (id, rbd, nombre, comuna, dependencia, direccion)
                VALUES ($1, $2, $3, $4, $5, $6)
                ON CONFLICT (rbd) DO UPDATE SET
                    nombre = EXCLUDED.nombre,
                    comuna = EXCLUDED.comuna,
                    dependencia = EXCLUDED.dependencia,
                    direccion = EXCLUDED.direccion
            `, [c.id, c.rbd, c.nombre, c.comuna, c.dependencia, c.direccion]);
        }
        await pool.query(`SELECT setval(pg_get_serial_sequence('colegios', 'id'), COALESCE((SELECT MAX(id) FROM colegios), 1))`);

        // 2. Usuarios
        const usuarios = await getLocalRows('SELECT * FROM usuarios');
        console.log(`👤 Migrando ${usuarios.length} usuarios a Supabase...`);
        for (const u of usuarios) {
            await pool.query(`
                INSERT INTO usuarios (id, username, password, nombre, rol, created_at)
                VALUES ($1, $2, $3, $4, $5, $6)
                ON CONFLICT (username) DO UPDATE SET
                    password = EXCLUDED.password,
                    nombre = EXCLUDED.nombre,
                    rol = EXCLUDED.rol
            `, [u.id, u.username, u.password, u.nombre, u.rol, u.created_at]);
        }
        await pool.query(`SELECT setval(pg_get_serial_sequence('usuarios', 'id'), COALESCE((SELECT MAX(id) FROM usuarios), 1))`);

        // 3. Docentes
        const docentes = await getLocalRows('SELECT * FROM docentes');
        console.log(`👨‍🏫 Migrando ${docentes.length} docentes a Supabase...`);
        for (const d of docentes) {
            await pool.query(`
                INSERT INTO docentes (id, rut, apellido_paterno, apellido_materno, nombres, nombre_completo, email, telefono, rbd, comuna, asignatura, created_at)
                VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
                ON CONFLICT (id) DO UPDATE SET
                    rut = EXCLUDED.rut,
                    apellido_paterno = EXCLUDED.apellido_paterno,
                    apellido_materno = EXCLUDED.apellido_materno,
                    nombres = EXCLUDED.nombres,
                    nombre_completo = EXCLUDED.nombre_completo,
                    email = EXCLUDED.email,
                    telefono = EXCLUDED.telefono,
                    rbd = EXCLUDED.rbd,
                    comuna = EXCLUDED.comuna,
                    asignatura = EXCLUDED.asignatura
            `, [d.id, d.rut, d.apellido_paterno, d.apellido_materno, d.nombres, d.nombre_completo, d.email, d.telefono, d.rbd, d.comuna, d.asignatura, d.created_at]);
        }
        await pool.query(`SELECT setval(pg_get_serial_sequence('docentes', 'id'), COALESCE((SELECT MAX(id) FROM docentes), 1))`);

        // 4. Grabaciones
        const grabaciones = await getLocalRows('SELECT * FROM grabaciones');
        console.log(`🎬 Migrando ${grabaciones.length} grabaciones a Supabase...`);
        for (const g of grabaciones) {
            await pool.query(`
                INSERT INTO grabaciones (id, docente_id, fecha_programada, hora_programada, estado, fecha_grabacion, fecha_resolucion, motivo_rechazo, fecha_presencial, hora_presencial, observaciones_presencial, fecha_presencial_grabado, fecha_presencial_resolucion, estado_presencial, motivo_rechazo_presencial, creado_por, actualizado_por, created_at, updated_at)
                VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19)
                ON CONFLICT (id) DO UPDATE SET
                    docente_id = EXCLUDED.docente_id,
                    fecha_programada = EXCLUDED.fecha_programada,
                    hora_programada = EXCLUDED.hora_programada,
                    estado = EXCLUDED.estado,
                    fecha_grabacion = EXCLUDED.fecha_grabacion,
                    fecha_resolucion = EXCLUDED.fecha_resolucion,
                    motivo_rechazo = EXCLUDED.motivo_rechazo,
                    fecha_presencial = EXCLUDED.fecha_presencial,
                    hora_presencial = EXCLUDED.hora_presencial,
                    observaciones_presencial = EXCLUDED.observaciones_presencial,
                    fecha_presencial_grabado = EXCLUDED.fecha_presencial_grabado,
                    fecha_presencial_resolucion = EXCLUDED.fecha_presencial_resolucion,
                    estado_presencial = EXCLUDED.estado_presencial,
                    motivo_rechazo_presencial = EXCLUDED.motivo_rechazo_presencial,
                    creado_por = EXCLUDED.creado_por,
                    actualizado_por = EXCLUDED.actualizado_por
            `, [g.id, g.docente_id, g.fecha_programada, g.hora_programada, g.estado, g.fecha_grabacion, g.fecha_resolucion, g.motivo_rechazo, g.fecha_presencial, g.hora_presencial, g.observaciones_presencial, g.fecha_presencial_grabado, g.fecha_presencial_resolucion, g.estado_presencial, g.motivo_rechazo_presencial, g.creado_por, g.actualizado_por, g.created_at, g.updated_at]);
        }
        await pool.query(`SELECT setval(pg_get_serial_sequence('grabaciones', 'id'), COALESCE((SELECT MAX(id) FROM grabaciones), 1))`);

        // 5. Auditoria
        const auditoria = await getLocalRows('SELECT * FROM auditoria');
        console.log(`📝 Migrando ${auditoria.length} registros de auditoría a Supabase...`);
        for (const a of auditoria) {
            await pool.query(`
                INSERT INTO auditoria (id, usuario, accion, detalle, docente_id, grabacion_id, snapshot, created_at)
                VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
                ON CONFLICT (id) DO NOTHING
            `, [a.id, a.usuario, a.accion, a.detalle, a.docente_id, a.grabacion_id, a.snapshot, a.created_at]);
        }
        await pool.query(`SELECT setval(pg_get_serial_sequence('auditoria', 'id'), COALESCE((SELECT MAX(id) FROM auditoria), 1))`);

        console.log('✅ ¡SINCRONIZACIÓN A SUPABASE COMPLETADA CON ÉXITO!');
        await pool.end();
        process.exit(0);
    } catch (err) {
        console.error('❌ Error durante la sincronización a Supabase:', err);
        await pool.end();
        process.exit(1);
    }
}

sync();
