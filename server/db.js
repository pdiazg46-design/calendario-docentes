require('dotenv').config();
const { createClient } = require('@libsql/client');
const sqlite3 = require('sqlite3').verbose();
const path = require('path');
const bcrypt = require('bcryptjs');
const fs = require('fs');

const isTurso = Boolean(process.env.TURSO_DATABASE_URL);
let tursoClient = null;
let sqliteDb = null;

if (isTurso) {
    console.log('🌐 Conectando a Base de Datos en la Nube Turso (LibSQL)...');
    tursoClient = createClient({
        url: process.env.TURSO_DATABASE_URL,
        authToken: process.env.TURSO_AUTH_TOKEN
    });
} else {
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

// Helper para ejecutar queries con Promesas
const run = async (sql, params = []) => {
    if (isTurso) {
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

const get = async (sql, params = []) => {
    if (isTurso) {
        const res = await tursoClient.execute({ sql, args: params });
        return res.rows[0] || undefined;
    } else {
        return new Promise((resolve, reject) => {
            sqliteDb.get(sql, params, (err, row) => {
                if (err) reject(err);
                else resolve(row);
            });
        });
    }
};

const all = async (sql, params = []) => {
    if (isTurso) {
        const res = await tursoClient.execute({ sql, args: params });
        return res.rows || [];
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

    try {
        await run(`PRAGMA foreign_keys = ON;`);
    } catch (e) { /* ignore in remote if not supported */ }

    try {
        if (!isTurso) {
            await run(`PRAGMA journal_mode = WAL;`);
        }
    } catch (e) { /* ignore */ }

    // 1. Tabla Usuarios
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

    // 2. Tabla Colegios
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

    // 3. Tabla Docentes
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

    // 4. Tabla Grabaciones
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

    // Migración automática de columnas para bases de datos existentes
    try {
        const cols = await all(`PRAGMA table_info(grabaciones)`);
        const colNames = cols.map(c => c.name);
        if (!colNames.includes('fecha_presencial_grabado')) {
            await run(`ALTER TABLE grabaciones ADD COLUMN fecha_presencial_grabado TEXT`);
        }
        if (!colNames.includes('fecha_presencial_resolucion')) {
            await run(`ALTER TABLE grabaciones ADD COLUMN fecha_presencial_resolucion TEXT`);
        }
        if (!colNames.includes('estado_presencial')) {
            await run(`ALTER TABLE grabaciones ADD COLUMN estado_presencial TEXT DEFAULT 'PROGRAMADO'`);
        }
        if (!colNames.includes('motivo_rechazo_presencial')) {
            await run(`ALTER TABLE grabaciones ADD COLUMN motivo_rechazo_presencial TEXT`);
        }
    } catch (e) { }

    // 5. Tabla Auditoria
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

    try {
        const auditCols = await all(`PRAGMA table_info(auditoria)`);
        const auditColNames = auditCols.map(c => c.name);
        if (!auditColNames.includes('snapshot')) {
            await run(`ALTER TABLE auditoria ADD COLUMN snapshot TEXT`);
        }
    } catch (e) { }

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

    // Sembrar colegios y docentes de ejemplo si está vacía
    const countColegios = await get(`SELECT COUNT(*) as total FROM colegios`);
    if (countColegios && (countColegios.total === 0 || countColegios.total === '0')) {
        console.log('Sembrando colegios y docentes iniciales...');
        const initialColegios = [
            { rbd: '9845', nombre: 'Liceo Bicentenario Italia', comuna: 'Santiago', dependencia: 'Municipal' },
            { rbd: '10234', nombre: 'Colegio Carmela Carvajal', comuna: 'Providencia', dependencia: 'Municipal' },
            { rbd: '11560', nombre: 'Complejo Educacional Maipú', comuna: 'Maipú', dependencia: 'Municipal' },
            { rbd: '12401', nombre: 'Liceo Juan Mackenna O\'Reilly', comuna: 'Puente Alto', dependencia: 'SLEP' },
            { rbd: '13890', nombre: 'Colegio Bellavista', comuna: 'La Florida', dependencia: 'Subvencionado' },
            { rbd: '14220', nombre: 'Liceo Industrial de San Bernardo', comuna: 'San Bernardo', dependencia: 'Municipal' },
            { rbd: '15012', nombre: 'Colegio Bicentenario Viña del Mar', comuna: 'Viña del Mar', dependencia: 'Particular Subvencionado' }
        ];

        for (const col of initialColegios) {
            await run(
                `INSERT INTO colegios (rbd, nombre, comuna, dependencia) VALUES (?, ?, ?, ?)`,
                [col.rbd, col.nombre, col.comuna, col.dependencia]
            );
        }

        const initialDocentes = [
            { rut: '15.482.910-3', apP: 'Álvarez', apM: 'Gómez', nom: 'María José', rbd: '9845', com: 'Santiago', asig: 'Lenguaje y Comunicación' },
            { rut: '16.784.112-K', apP: 'Bustamante', apM: 'Rojas', nom: 'Carlos Andrés', rbd: '10234', com: 'Providencia', asig: 'Matemática' },
            { rut: '14.920.345-8', apP: 'Carrasco', apM: 'Silva', nom: 'Daniela Paz', rbd: '11560', com: 'Maipú', asig: 'Ciencias Naturales' },
            { rut: '17.102.839-4', apP: 'Donoso', apM: 'Pérez', nom: 'Felipe Ignacio', rbd: '12401', com: 'Puente Alto', asig: 'Historia y Geografía' },
            { rut: '13.882.901-2', apP: 'Espinoza', apM: 'Morales', nom: 'Claudia Andrea', rbd: '13890', com: 'La Florida', asig: 'Inglés' },
            { rut: '18.234.567-1', apP: 'Fuentes', apM: 'Castro', nom: 'Rodrigo Esteban', rbd: '14220', com: 'San Bernardo', asig: 'Educación Física' },
            { rut: '16.345.678-9', apP: 'González', apM: 'Vidal', nom: 'Loreto Francisca', rbd: '15012', com: 'Viña del Mar', asig: 'Artes Visuales' },
            { rut: '15.678.901-0', apP: 'Herrera', apM: 'Muñoz', nom: 'Alejandro Manuel', rbd: '9845', com: 'Santiago', asig: 'Música' },
            { rut: '17.456.789-3', apP: 'Jara', apM: 'Navarro', nom: 'Patricia Elena', rbd: '10234', com: 'Providencia', asig: 'Biología' },
            { rut: '14.234.567-8', apP: 'Lagos', apM: 'Torres', nom: 'Gonzalo Andrés', rbd: '11560', com: 'Maipú', asig: 'Física' },
            { rut: '16.890.123-4', apP: 'Muñoz', apM: 'Araya', nom: 'Camila Belén', rbd: '12401', com: 'Puente Alto', asig: 'Química' },
            { rut: '15.345.678-2', apP: 'Núñez', apM: 'Sepúlveda', nom: 'Sebastián Ignacio', rbd: '13890', com: 'La Florida', asig: 'Tecnología' },
            { rut: '17.890.123-5', apP: 'Pizarro', apM: 'Valenzuela', nom: 'Valeria Soledad', rbd: '14220', com: 'San Bernardo', asig: 'Filosofía' },
            { rut: '16.123.456-7', apP: 'Riquelme', apM: 'Contreras', nom: 'Jorge Luis', rbd: '15012', com: 'Viña del Mar', asig: 'Lenguaje y Comunicación' },
            { rut: '18.456.789-0', apP: 'Salas', apM: 'Figueroa', nom: 'Javiera Ignacia', rbd: '9845', com: 'Santiago', asig: 'Educación Básica' },
            { rut: '15.987.654-1', apP: 'Tapia', apM: 'Miranda', nom: 'Matías Eduardo', rbd: '10234', com: 'Providencia', asig: 'Educación Diferencial' },
            { rut: '16.543.210-9', apP: 'Vargas', apM: 'Paredes', nom: 'Constanza Paz', rbd: '11560', com: 'Maipú', asig: 'Matemática' },
            { rut: '17.234.567-0', apP: 'Zúñiga', apM: 'Ortiz', nom: 'Cristóbal Hernán', rbd: '12401', com: 'Puente Alto', asig: 'Historia y Geografía' }
        ];

        for (const doc of initialDocentes) {
            const nomCompleto = `${doc.apP} ${doc.apM} ${doc.nom}`.trim();
            const res = await run(
                `INSERT INTO docentes (rut, apellido_paterno, apellido_materno, nombres, nombre_completo, rbd, comuna, asignatura)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
                [doc.rut, doc.apP, doc.apM, doc.nom, nomCompleto, doc.rbd, doc.com, doc.asig]
            );

            const today = new Date();
            const docId = res.lastID;
            
            if (docId % 5 === 1) {
                const d = new Date(today);
                d.setDate(today.getDate() + (docId % 4));
                const fechaStr = d.toISOString().split('T')[0];
                await run(
                    `INSERT INTO grabaciones (docente_id, fecha_programada, hora_programada, estado, creado_por)
                     VALUES (?, ?, ?, 'PROGRAMADO', 'Patricio')`,
                    [docId, fechaStr, '10:00']
                );
            } else if (docId % 5 === 2) {
                const d = new Date(today);
                d.setDate(today.getDate() - 1);
                const fechaStr = d.toISOString().split('T')[0];
                await run(
                    `INSERT INTO grabaciones (docente_id, fecha_programada, hora_programada, estado, fecha_grabacion, creado_por, actualizado_por)
                     VALUES (?, ?, ?, 'GRABADO', ?, 'Claudio', 'Claudio')`,
                    [docId, fechaStr, '09:30', fechaStr]
                );
            } else if (docId % 5 === 3) {
                const d = new Date(today);
                d.setDate(today.getDate() - 2);
                const fechaStr = d.toISOString().split('T')[0];
                await run(
                    `INSERT INTO grabaciones (docente_id, fecha_programada, hora_programada, estado, fecha_grabacion, fecha_resolucion, creado_por, actualizado_por)
                     VALUES (?, ?, ?, 'APROBADO', ?, ?, 'Barbara', 'Barbara')`,
                    [docId, fechaStr, '11:15', fechaStr, fechaStr]
                );
            } else if (docId % 5 === 4) {
                const d = new Date(today);
                d.setDate(today.getDate() - 3);
                const fechaStr = d.toISOString().split('T')[0];
                await run(
                    `INSERT INTO grabaciones (docente_id, fecha_programada, hora_programada, estado, fecha_grabacion, fecha_resolucion, motivo_rechazo, creado_por, actualizado_por)
                     VALUES (?, ?, ?, 'RECHAZADO', ?, ?, 'Audio deficiente con eco en la sala y enfoque lateral fuera de encuadre.', 'Barbara', 'Barbara')`,
                    [docId, fechaStr, '14:00', fechaStr, fechaStr]
                );
            } else {
                const d = new Date(today);
                d.setDate(today.getDate() - 4);
                const fechaStr = d.toISOString().split('T')[0];
                const dPres = new Date(today);
                dPres.setDate(today.getDate() + 3);
                const fechaPresStr = dPres.toISOString().split('T')[0];
                await run(
                    `INSERT INTO grabaciones (docente_id, fecha_programada, hora_programada, estado, fecha_grabacion, fecha_resolucion, motivo_rechazo, fecha_presencial, hora_presencial, observaciones_presencial, creado_por, actualizado_por)
                     VALUES (?, ?, ?, 'REAGENDADO', ?, ?, 'Video rechazado por corte de cámara. Se deriva a grabación presencial.', ?, '10:30', 'Camarógrafo asignado: Roberto Gómez. Llevar kit micrófono inalámbrico y trípode alto.', 'Patricio', 'Patricio')`,
                    [docId, fechaStr, '15:30', fechaStr, fechaStr, fechaPresStr]
                );
            }
        }
        console.log('Docentes y agendamientos iniciales sembrados con éxito.');
    }

    isInitialized = true;
}

module.exports = {
    isTurso,
    run,
    get,
    all,
    initDB
};
