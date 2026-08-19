require('dotenv').config();
const { Pool } = require('pg');
const path = require('path');
const bcrypt = require('bcryptjs');
const fs = require('fs');

const pgConnectionString = process.env.DATABASE_URL || process.env.SUPABASE_DATABASE_URL;
const isPostgres = Boolean(pgConnectionString);
const isTurso = !isPostgres && Boolean(process.env.TURSO_DATABASE_URL);

let pgPool = null;
let tursoClient = null;
let sqliteDb = null;

if (isPostgres) {
    console.log('🌐 Conectando a Base de Datos Supabase (PostgreSQL)...');
    pgPool = new Pool({
        connectionString: pgConnectionString,
        ssl: { rejectUnauthorized: false },
        max: 10,
        idleTimeoutMillis: 30000,
        connectionTimeoutMillis: 5000
    });
} else if (isTurso) {
    console.log('🌐 Conectando a Base de Datos en la Nube Turso (LibSQL)...');
    const { createClient } = require('@libsql/client');
    tursoClient = createClient({
        url: process.env.TURSO_DATABASE_URL,
        authToken: process.env.TURSO_AUTH_TOKEN
    });
} else {
    // Lazy load sqlite3 solo en entorno local para evitar errores de binarios nativos en Vercel
    const sqlite3 = require('sqlite3').verbose();
    const dbDir = path.join(__dirname, '..', 'data');
    if (!fs.existsSync(dbDir)) {
        fs.mkdirSync(dbDir, { recursive: true });
    }
    const dbPath = path.join(dbDir, 'calendario.db');
    sqliteDb = new sqlite3.Database(dbPath, (err) => {
        if (err) {
            console.error('Error al conectar con SQLite:', err.message);
        } else {
            console.log('💻 Conectado a la base de datos local SQLite:', dbPath);
        }
    });
}

// Convertir queries con placeholders '?' a sintaxis '$1, $2...' para PostgreSQL
function toPgSql(sql) {
    let paramIndex = 1;
    return sql.replace(/\?/g, () => `$${paramIndex++}`);
}

// Helper para ejecutar queries de mutación (INSERT, UPDATE, DELETE)
const run = async (sql, params = []) => {
    if (isPostgres) {
        let pgSql = toPgSql(sql);
        if (/^\s*INSERT\s+INTO/i.test(pgSql) && !/RETURNING/i.test(pgSql)) {
            pgSql += ' RETURNING id';
        }
        const res = await pgPool.query(pgSql, params);
        return {
            lastID: res.rows && res.rows[0] && res.rows[0].id !== undefined ? Number(res.rows[0].id) : undefined,
            changes: res.rowCount
        };
    } else if (isTurso) {
        const res = await tursoClient.execute({ sql, args: params });
        return {
            lastID: res.lastInsertRowid !== undefined ? Number(res.lastInsertRowid) : undefined,
            changes: res.rowsAffected
        };
    } else {
        return new Promise((resolve, reject) => {
            sqliteDb.run(sql, params, function (err) {
                if (err) reject(err);
                else resolve({ lastID: this.lastID, changes: this.changes });
            });
        });
    }
};

// Helper para obtener una sola fila
const get = async (sql, params = []) => {
    if (isPostgres) {
        const pgSql = toPgSql(sql);
        const res = await pgPool.query(pgSql, params);
        return res.rows && res.rows.length > 0 ? res.rows[0] : undefined;
    } else if (isTurso) {
        const res = await tursoClient.execute({ sql, args: params });
        return res.rows && res.rows.length > 0 ? res.rows[0] : undefined;
    } else {
        return new Promise((resolve, reject) => {
            sqliteDb.get(sql, params, (err, row) => {
                if (err) reject(err);
                else resolve(row);
            });
        });
    }
};

// Helper para obtener múltiples filas
const all = async (sql, params = []) => {
    if (isPostgres) {
        const pgSql = toPgSql(sql);
        const res = await pgPool.query(pgSql, params);
        return (res && res.rows) || [];
    } else if (isTurso) {
        const res = await tursoClient.execute({ sql, args: params });
        return (res && res.rows) || [];
    } else {
        return new Promise((resolve, reject) => {
            sqliteDb.all(sql, params, (err, rows) => {
                if (err) reject(err);
                else resolve(rows || []);
            });
        });
    }
};

// Inicialización de esquemas y semillas
let isInitialized = false;
async function initDB() {
    if (isInitialized) return;

    if (isPostgres) {
        // Esquema PostgreSQL
        await pgPool.query(`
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
    } else {
        // Esquema SQLite / Turso
        try { await run(`PRAGMA foreign_keys = ON;`); } catch (e) { }
        try { if (!isTurso) await run(`PRAGMA journal_mode = WAL;`); } catch (e) { }

        await run(`
            CREATE TABLE IF NOT EXISTS usuarios (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                username TEXT UNIQUE NOT NULL,
                password TEXT NOT NULL,
                nombre TEXT NOT NULL,
                rol TEXT NOT NULL CHECK (rol IN ('SUPERADMIN', 'ADMIN')),
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP
            )
        `);

        await run(`
            CREATE TABLE IF NOT EXISTS colegios (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                rbd TEXT UNIQUE NOT NULL,
                nombre TEXT NOT NULL,
                comuna TEXT NOT NULL,
                dependencia TEXT,
                direccion TEXT
            )
        `);

        await run(`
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

        await run(`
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

        await run(`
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
    }

    // Sembrar usuarios predeterminados si no existen
    const seedUsers = [
        { username: 'Patricio', pass: 'Pato123', nombre: 'Patricio Díaz', rol: 'SUPERADMIN' },
        { username: 'Claudio', pass: 'Clau123', nombre: 'Claudio', rol: 'ADMIN' },
        { username: 'Barbara', pass: 'Barbi123', nombre: 'Bárbara', rol: 'ADMIN' }
    ];

    for (const u of seedUsers) {
        const existing = await get(`SELECT id FROM usuarios WHERE LOWER(username) = LOWER(?)`, [u.username]);
        if (!existing) {
            const hash = bcrypt.hashSync(u.pass, 10);
            await run(
                `INSERT INTO usuarios (username, password, nombre, rol) VALUES (?, ?, ?, ?)`,
                [u.username, hash, u.nombre, u.rol]
            );
            console.log(`Usuario sembrado: ${u.username} (${u.rol})`);
        }
    }

    isInitialized = true;
}

module.exports = {
    isPostgres,
    isTurso,
    run,
    get,
    all,
    initDB
};
