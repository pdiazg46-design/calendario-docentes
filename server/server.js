require('dotenv').config();
const express = require('express');
const cors = require('cors');
const path = require('path');
const os = require('os');
const { initDB } = require('./db');

const authRoutes = require('./auth').router;
const docentesRoutes = require('./routes/docentes');
const colegiosRoutes = require('./routes/colegios');
const grabacionesRoutes = require('./routes/grabaciones');
const statsRoutes = require('./routes/stats');
const importExportRoutes = require('./routes/import_export');

const app = express();
const PORT = process.env.PORT || 3000;

// Middlewares
app.use(cors());
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Middleware de auto-inicialización de Base de Datos para Serverless
let initPromise = null;
function ensureInitDB() {
    if (!initPromise) {
        initPromise = initDB().catch(err => {
            console.error('Error al inicializar la base de datos:', err);
            initPromise = null; // Reintentar en siguiente petición si falló
            throw err;
        });
    }
    return initPromise;
}

// Inyectar inicialización de DB en todas las llamadas API
app.use('/api', async (req, res, next) => {
    try {
        await ensureInitDB();
        next();
    } catch (err) {
        console.error('Error DB Middleware:', err);
        return res.status(500).json({ error: 'Error de conexión con la base de datos.' });
    }
});

// Servir archivos estáticos del frontend
app.use(express.static(path.join(__dirname, '..', 'public')));

// Rutas de la API
app.use('/api/auth', authRoutes);
app.use('/api/docentes', docentesRoutes);
app.use('/api/colegios', colegiosRoutes);
app.use('/api/grabaciones', grabacionesRoutes);
app.use('/api/stats', statsRoutes);
app.use('/api/io', importExportRoutes);

// Fallback para SPA
app.use((req, res) => {
    res.sendFile(path.join(__dirname, '..', 'public', 'index.html'));
});

// Función para obtener las IPs locales
function getLocalIPs() {
    const interfaces = os.networkInterfaces();
    const addresses = [];
    for (const name of Object.keys(interfaces)) {
        for (const net of interfaces[name]) {
            if (net.family === 'IPv4' && !net.internal) {
                addresses.push(net.address);
            }
        }
    }
    return addresses;
}

// Iniciar servidor solo si no estamos en entorno Vercel Serverless
if (!process.env.VERCEL && process.env.NODE_ENV !== 'test') {
    async function startServer() {
        try {
            await ensureInitDB();
            app.listen(PORT, '0.0.0.0', () => {
                const localIPs = getLocalIPs();
                console.log('====================================================');
                console.log('🚀 SISTEMA CALENDARIO DOCENTE MÁS - ATSIT INICIADO');
                console.log(`💻 Acceso Local (PC):        http://localhost:${PORT}`);
                if (localIPs.length > 0) {
                    localIPs.forEach(ip => {
                        console.log(`📱 Acceso Red / Móvil:      http://${ip}:${PORT}`);
                    });
                }
                console.log('👥 Usuarios Configurados:');
                console.log('   - Patricio (Super Usuario):  Pato123');
                console.log('   - Claudio (Admin):           Clau123');
                console.log('   - Barbara (Admin):           Barbi123');
                console.log('====================================================');
            });
        } catch (err) {
            console.error('Error al iniciar el servidor:', err);
        }
    }
    startServer();
}

module.exports = app;
module.exports.ensureInitDB = ensureInitDB;
