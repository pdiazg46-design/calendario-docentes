require('dotenv').config();
const sqlite3 = require('sqlite3').verbose();
const { createClient } = require('@libsql/client');
const path = require('path');
const fs = require('fs');

async function sync() {
    const tursoUrl = process.env.TURSO_DATABASE_URL;
    const tursoToken = process.env.TURSO_AUTH_TOKEN;

    if (!tursoUrl || !tursoToken) {
        console.error('❌ Error: Debes configurar TURSO_DATABASE_URL y TURSO_AUTH_TOKEN en tu archivo .env');
        process.exit(1);
    }

    const localDbPath = path.join(__dirname, '..', 'data', 'calendario.db');
    if (!fs.existsSync(localDbPath)) {
        console.error('❌ Error: No se encontró la base de datos local en', localDbPath);
        process.exit(1);
    }

    console.log('🔄 Iniciando sincronización de SQLite local hacia Turso...');
    console.log('📍 Destino Turso:', tursoUrl);

    const localDb = new sqlite3.Database(localDbPath);
    const turso = createClient({ url: tursoUrl, authToken: tursoToken });

    const getLocalRows = (sql) => {
        return new Promise((resolve, reject) => {
            localDb.all(sql, [], (err, rows) => {
                if (err) reject(err);
                else resolve(rows || []);
            });
        });
    };

    try {
        // 1. Inicializar esquema en Turso
        console.log('📋 Creando tablas en Turso...');
        await turso.execute(`
            CREATE TABLE IF NOT EXISTS usuarios (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                username TEXT UNIQUE NOT NULL,
                password TEXT NOT NULL,
                nombre TEXT NOT NULL,
                rol TEXT NOT NULL CHECK (rol IN ('SUPERADMIN', 'ADMIN')),
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP
            )
        `);

        await turso.execute(`
            CREATE TABLE IF NOT EXISTS colegios (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                rbd TEXT UNIQUE NOT NULL,
                nombre TEXT NOT NULL,
                comuna TEXT NOT NULL,
                dependencia TEXT,
                direccion TEXT
            )
        `);

        await turso.execute(`
            CREATE TABLE IF NOT EXISTS docentes (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                rut TEXT,
                apellido_paterno TEXT NOT NULL,
                apellido_materno TEXT DEFAULT '',
                nombres TEXT NOT NULL,
                nombre_completo TEXT NOT NULL,
                email TEXT,
                telefono TEXT,
                rbd TEXT NOT NULL,
                comuna TEXT NOT NULL,
                asignatura TEXT,
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (rbd) REFERENCES colegios(rbd) ON UPDATE CASCADE
            )
        `);

        await turso.execute(`
            CREATE TABLE IF NOT EXISTS grabaciones (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                docente_id INTEGER NOT NULL,
                fecha_programada TEXT NOT NULL,
                hora_programada TEXT DEFAULT '09:00',
                estado TEXT NOT NULL DEFAULT 'PROGRAMADO',
                fecha_grabacion TEXT,
                fecha_resolucion TEXT,
                motivo_rechazo TEXT,
                fecha_presencial TEXT,
                hora_presencial TEXT,
                observaciones_presencial TEXT,
                fecha_presencial_grabado TEXT,
                fecha_presencial_resolucion TEXT,
                estado_presencial TEXT DEFAULT 'PROGRAMADO',
                motivo_rechazo_presencial TEXT,
                creado_por TEXT,
                actualizado_por TEXT,
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (docente_id) REFERENCES docentes(id) ON DELETE CASCADE
            )
        `);

        await turso.execute(`
            CREATE TABLE IF NOT EXISTS auditoria (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                usuario TEXT NOT NULL,
                accion TEXT NOT NULL,
                detalle TEXT,
                docente_id INTEGER,
                grabacion_id INTEGER,
                snapshot TEXT,
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP
            )
        `);

        // 2. Migrar Colegios
        const colegios = await getLocalRows('SELECT * FROM colegios');
        console.log(`🏫 Migrando ${colegios.length} colegios...`);
        for (const c of colegios) {
            await turso.execute({
                sql: `INSERT OR REPLACE INTO colegios (id, rbd, nombre, comuna, dependencia, direccion) VALUES (?, ?, ?, ?, ?, ?)`,
                args: [c.id, c.rbd, c.nombre, c.comuna, c.dependencia, c.direccion]
            });
        }

        // 3. Migrar Usuarios
        const usuarios = await getLocalRows('SELECT * FROM usuarios');
        console.log(`👤 Migrando ${usuarios.length} usuarios...`);
        for (const u of usuarios) {
            await turso.execute({
                sql: `INSERT OR REPLACE INTO usuarios (id, username, password, nombre, rol, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
                args: [u.id, u.username, u.password, u.nombre, u.rol, u.created_at]
            });
        }

        // 4. Migrar Docentes
        const docentes = await getLocalRows('SELECT * FROM docentes');
        console.log(`👨‍🏫 Migrando ${docentes.length} docentes...`);
        for (const d of docentes) {
            await turso.execute({
                sql: `INSERT OR REPLACE INTO docentes (id, rut, apellido_paterno, apellido_materno, nombres, nombre_completo, email, telefono, rbd, comuna, asignatura, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                args: [d.id, d.rut, d.apellido_paterno, d.apellido_materno, d.nombres, d.nombre_completo, d.email, d.telefono, d.rbd, d.comuna, d.asignatura, d.created_at]
            });
        }

        // 5. Migrar Grabaciones
        const grabaciones = await getLocalRows('SELECT * FROM grabaciones');
        console.log(`🎬 Migrando ${grabaciones.length} grabaciones...`);
        for (const g of grabaciones) {
            await turso.execute({
                sql: `INSERT OR REPLACE INTO grabaciones (id, docente_id, fecha_programada, hora_programada, estado, fecha_grabacion, fecha_resolucion, motivo_rechazo, fecha_presencial, hora_presencial, observaciones_presencial, fecha_presencial_grabado, fecha_presencial_resolucion, estado_presencial, motivo_rechazo_presencial, creado_por, actualizado_por, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                args: [g.id, g.docente_id, g.fecha_programada, g.hora_programada, g.estado, g.fecha_grabacion, g.fecha_resolucion, g.motivo_rechazo, g.fecha_presencial, g.hora_presencial, g.observaciones_presencial, g.fecha_presencial_grabado, g.fecha_presencial_resolucion, g.estado_presencial, g.motivo_rechazo_presencial, g.creado_por, g.actualizado_por, g.created_at, g.updated_at]
            });
        }

        // 6. Migrar Auditoria
        const auditoria = await getLocalRows('SELECT * FROM auditoria');
        console.log(`📝 Migrando ${auditoria.length} registros de auditoría...`);
        for (const a of auditoria) {
            await turso.execute({
                sql: `INSERT OR REPLACE INTO auditoria (id, usuario, accion, detalle, docente_id, grabacion_id, snapshot, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
                args: [a.id, a.usuario, a.accion, a.detalle, a.docente_id, a.grabacion_id, a.snapshot, a.created_at]
            });
        }

        console.log('✅ ¡SINCRONIZACIÓN A TURSO COMPLETADA CON ÉXITO!');
        process.exit(0);
    } catch (err) {
        console.error('❌ Error durante la sincronización:', err);
        process.exit(1);
    }
}

sync();
