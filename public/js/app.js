/**
 * SISTEMA CALENDARIO Y SEGUIMIENTO DOCENTE MÁS - ATSIT
 * Lógica Frontend SPA Reactiva & Completa
 */

// Estado Global de la Aplicación
const state = {
    token: localStorage.getItem('dm_token') || null,
    user: JSON.parse(localStorage.getItem('dm_user') || 'null'),
    
    // Filtros activos
    filters: {
        q: '',
        comuna: 'TODAS',
        estado: 'TODOS',
        letra: 'TODAS'
    },
    
    // Calendario
    calendar: {
        currentDate: new Date(),
        view: 'month' // 'month' | 'week' | 'day'
    },
    
    // Datos en memoria
    docentes: [],
    colegios: [],
    grabaciones: [],
    comunas: [],
    stats: {},
    selectedFile: null
};

// =========================================================
// 1. INICIALIZACIÓN
// =========================================================
document.addEventListener('DOMContentLoaded', () => {
    initAlphabetBar();
    setupEventListeners();
    
    if (state.token && state.user) {
        showApp();
    } else {
        showLogin();
    }
});

function setupEventListeners() {
    // Formulario de Login
    const loginForm = document.getElementById('login-form');
    if (loginForm) {
        loginForm.addEventListener('submit', handleLogin);
    }

    // Botón Logout
    const btnLogout = document.getElementById('btn-logout');
    if (btnLogout) {
        btnLogout.addEventListener('click', handleLogout);
    }

    // Pestañas Principales
    document.querySelectorAll('.nav-tab').forEach(tab => {
        tab.addEventListener('click', (e) => {
            const targetId = tab.getAttribute('data-tab');
            switchTab(targetId);
        });
    });

    // Búsqueda en vivo
    const searchInput = document.getElementById('filter-search-input');
    if (searchInput) {
        let debounceTimer;
        searchInput.addEventListener('input', (e) => {
            clearTimeout(debounceTimer);
            const val = e.target.value;
            document.getElementById('btn-clear-search').classList.toggle('hidden', !val);
            debounceTimer = setTimeout(() => {
                state.filters.q = val;
                if (val && val.trim()) {
                    state.filters.letra = 'TODAS';
                    document.querySelectorAll('.btn-letter').forEach(btn => {
                        btn.classList.toggle('active', btn.getAttribute('data-letter') === 'TODAS');
                    });
                }
                loadDocentes();
                loadGrabaciones();
                loadColegios();
            }, 300);
        });
    }

    // Filtro Comuna
    const comunaSelect = document.getElementById('filter-comuna-select');
    if (comunaSelect) {
        comunaSelect.addEventListener('change', (e) => {
            state.filters.comuna = e.target.value;
            loadAllData();
        });
    }

    // Filtro Estado
    const estadoSelect = document.getElementById('filter-estado-select');
    if (estadoSelect) {
        estadoSelect.addEventListener('change', (e) => {
            state.filters.estado = e.target.value;
            loadDocentes();
            loadGrabaciones();
            loadStats();
        });
    }
}

// =========================================================
// 2. AUTENTICACIÓN
// =========================================================
function showLogin() {
    document.getElementById('login-overlay').classList.remove('hidden');
    document.getElementById('app-container').classList.add('hidden');
    refreshIcons();
}

function showApp() {
    document.getElementById('login-overlay').classList.add('hidden');
    document.getElementById('app-container').classList.remove('hidden');
    
    // Configurar información de usuario en header
    const userAvatar = document.getElementById('header-user-avatar');
    const userName = document.getElementById('header-user-name');
    const userRole = document.getElementById('header-user-role');
    const tabSuperAdmin = document.getElementById('tab-nav-superadmin');

    if (state.user) {
        userAvatar.textContent = (state.user.nombre || state.user.username).charAt(0).toUpperCase();
        userName.textContent = state.user.nombre || state.user.username;
        userRole.textContent = state.user.rol === 'SUPERADMIN' ? 'Super Usuario' : 'Admin';

        if (state.user.rol === 'SUPERADMIN') {
            tabSuperAdmin.classList.remove('hidden');
        } else {
            tabSuperAdmin.classList.add('hidden');
        }
    }

    loadAllData();
    refreshIcons();
}

async function handleLogin(e) {
    e.preventDefault();
    const errorBox = document.getElementById('login-error');
    errorBox.classList.add('hidden');

    const username = document.getElementById('login-username').value;
    const password = document.getElementById('login-password').value;
    const btn = document.getElementById('btn-login');

    btn.disabled = true;
    btn.innerHTML = 'Verificando...';

    try {
        const res = await fetch('/api/auth/login', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username, password })
        });

        const data = await res.json();
        if (!res.ok) {
            throw new Error(data.error || 'Credenciales inválidas.');
        }

        state.token = data.token;
        state.user = data.user;
        localStorage.setItem('dm_token', data.token);
        localStorage.setItem('dm_user', JSON.stringify(data.user));

        showApp();
    } catch (err) {
        errorBox.textContent = err.message;
        errorBox.classList.remove('hidden');
    } finally {
        btn.disabled = false;
        btn.innerHTML = '<i data-lucide="log-in"></i> Iniciar Sesión';
        refreshIcons();
    }
}

function setQuickUser(username, pass) {
    document.getElementById('login-username').value = username;
    document.getElementById('login-password').value = pass;
    document.getElementById('login-form').dispatchEvent(new Event('submit'));
}

function handleLogout() {
    state.token = null;
    state.user = null;
    localStorage.removeItem('dm_token');
    localStorage.removeItem('dm_user');
    showLogin();
}

function getAuthHeaders() {
    return {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${state.token}`
    };
}

// =========================================================
// 3. CARGA DE DATOS CENTRALIZADA
// =========================================================
async function loadAllData() {
    await Promise.all([
        loadComunas(),
        loadStats(),
        loadDocentes(),
        loadGrabaciones(),
        loadColegios()
    ]);
}

async function loadComunas() {
    try {
        const res = await fetch('/api/docentes/comunas', { headers: getAuthHeaders() });
        if (res.status === 401 || res.status === 403) return handleLogout();
        const data = await res.json();
        state.comunas = data.comunas || [];
        renderComunasDropdown();
    } catch (e) {
        console.error('Error cargando comunas:', e);
    }
}

function renderComunasDropdown() {
    const sel = document.getElementById('filter-comuna-select');
    const datalist = document.getElementById('comunas-datalist');
    if (!sel) return;

    const currentVal = state.filters.comuna;
    sel.innerHTML = '<option value="TODAS">Todas las Comunas</option>';
    if (datalist) datalist.innerHTML = '';

    state.comunas.forEach(c => {
        const opt = document.createElement('option');
        opt.value = c;
        opt.textContent = c;
        if (c === currentVal) opt.selected = true;
        sel.appendChild(opt);

        if (datalist) {
            const dOpt = document.createElement('option');
            dOpt.value = c;
            datalist.appendChild(dOpt);
        }
    });
}

async function loadStats() {
    try {
        const params = new URLSearchParams();
        if (state.filters.comuna !== 'TODAS') params.append('comuna', state.filters.comuna);
        
        const res = await fetch(`/api/stats?${params.toString()}`, { headers: getAuthHeaders() });
        if (!res.ok) return;
        const data = await res.json();
        state.stats = data.stats || {};
        renderStats();
    } catch (e) {
        console.error('Error cargando stats:', e);
    }
}

function renderStats() {
    const s = state.stats;
    document.getElementById('stat-total').textContent = s.total_docentes || 0;
    document.getElementById('stat-programados').textContent = s.programados || 0;
    document.getElementById('stat-grabados').textContent = s.grabados || 0;
    document.getElementById('stat-aprobados').textContent = s.aprobados || 0;
    document.getElementById('stat-rechazados').textContent = s.rechazados || 0;
    document.getElementById('stat-reagendados').textContent = s.reagendados || 0;
}

async function loadDocentes() {
    try {
        const params = new URLSearchParams();
        if (state.filters.q) params.append('q', state.filters.q);
        if (state.filters.letra && state.filters.letra !== 'TODAS') params.append('letra', state.filters.letra);
        if (state.filters.comuna && state.filters.comuna !== 'TODAS') params.append('comuna', state.filters.comuna);
        if (state.filters.estado && state.filters.estado !== 'TODOS') params.append('estado', state.filters.estado);

        const res = await fetch(`/api/docentes?${params.toString()}`, { headers: getAuthHeaders() });
        if (!res.ok) return;
        const data = await res.json();
        state.docentes = data.docentes || [];
        
        document.getElementById('count-nav-docentes').textContent = state.docentes.length;
        renderDocentesTable();
        populateDocenteSelectorModal();
    } catch (e) {
        console.error('Error cargando docentes:', e);
    }
}

async function loadGrabaciones() {
    try {
        const params = new URLSearchParams();
        if (state.filters.q) params.append('q', state.filters.q);
        if (state.filters.comuna && state.filters.comuna !== 'TODAS') params.append('comuna', state.filters.comuna);
        if (state.filters.estado && state.filters.estado !== 'TODOS') params.append('estado', state.filters.estado);

        const res = await fetch(`/api/grabaciones?${params.toString()}`, { headers: getAuthHeaders() });
        if (!res.ok) return;
        const data = await res.json();
        state.grabaciones = data.grabaciones || [];
        renderCalendar();
    } catch (e) {
        console.error('Error cargando grabaciones:', e);
    }
}

async function loadColegios() {
    try {
        const params = new URLSearchParams();
        if (state.filters.q) params.append('q', state.filters.q);
        if (state.filters.comuna && state.filters.comuna !== 'TODAS') params.append('comuna', state.filters.comuna);

        const res = await fetch(`/api/colegios?${params.toString()}`, { headers: getAuthHeaders() });
        if (!res.ok) return;
        const data = await res.json();
        state.colegios = data.colegios || [];
        renderColegiosGrid();
    } catch (e) {
        console.error('Error cargando colegios:', e);
    }
}

// =========================================================
// 4. BARRA ALFABÉTICA (A-Z)
// =========================================================
function initAlphabetBar() {
    const container = document.getElementById('alphabet-container');
    if (!container) return;

    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
    alphabet.forEach(letter => {
        const btn = document.createElement('button');
        btn.className = 'btn-letter';
        btn.setAttribute('data-letter', letter);
        btn.textContent = letter;
        btn.onclick = () => filterByLetter(letter);
        container.appendChild(btn);
    });

    const todasBtn = container.querySelector('[data-letter="TODAS"]');
    if (todasBtn) todasBtn.onclick = () => filterByLetter('TODAS');
}

function filterByLetter(letter) {
    state.filters.letra = letter;
    document.querySelectorAll('.btn-letter').forEach(btn => {
        btn.classList.toggle('active', btn.getAttribute('data-letter') === letter);
    });
    loadDocentes();
    switchTab('tab-docentes');
}

function filterByQuickStatus(estado) {
    state.filters.estado = estado;
    const sel = document.getElementById('filter-estado-select');
    if (sel) sel.value = estado;
    loadDocentes();
    loadGrabaciones();
    loadStats();
}

function clearSearchInput() {
    const input = document.getElementById('filter-search-input');
    input.value = '';
    document.getElementById('btn-clear-search').classList.add('hidden');
    state.filters.q = '';
    loadDocentes();
    loadGrabaciones();
    loadColegios();
}

// =========================================================
// 5. CALENDARIO DINÁMICO (MES, SEMANA, DÍA)
// =========================================================
function setCalendarView(view) {
    state.calendar.view = view;
    document.querySelectorAll('.btn-toggle').forEach(btn => {
        btn.classList.toggle('active', btn.getAttribute('data-view') === view);
    });

    document.getElementById('calendar-month-view').classList.toggle('hidden', view !== 'month');
    document.getElementById('calendar-week-view').classList.toggle('hidden', view !== 'week');
    document.getElementById('calendar-day-view').classList.toggle('hidden', view !== 'day');

    renderCalendar();
}

function calPrev() {
    const d = state.calendar.currentDate;
    if (state.calendar.view === 'month') {
        d.setMonth(d.getMonth() - 1);
    } else if (state.calendar.view === 'week') {
        d.setDate(d.getDate() - 7);
    } else {
        d.setDate(d.getDate() - 1);
    }
    renderCalendar();
}

function calNext() {
    const d = state.calendar.currentDate;
    if (state.calendar.view === 'month') {
        d.setMonth(d.getMonth() + 1);
    } else if (state.calendar.view === 'week') {
        d.setDate(d.getDate() + 7);
    } else {
        d.setDate(d.getDate() + 1);
    }
    renderCalendar();
}

function calToday() {
    state.calendar.currentDate = new Date();
    renderCalendar();
}

function renderCalendar() {
    const d = state.calendar.currentDate;
    const titleEl = document.getElementById('calendar-title');
    
    // Mes y Año en Español
    const mesNombre = d.toLocaleDateString('es-ES', { month: 'long', year: 'numeric' });
    titleEl.textContent = mesNombre.charAt(0).toUpperCase() + mesNombre.slice(1);

    if (state.calendar.view === 'month') {
        renderMonthView();
    } else if (state.calendar.view === 'week') {
        renderWeekView();
    } else if (state.calendar.view === 'day') {
        renderDayView();
    }
    refreshIcons();
}

// 5.1 Render Vista Mes
function renderMonthView() {
    const container = document.getElementById('calendar-month-cells');
    container.innerHTML = '';

    const cur = state.calendar.currentDate;
    const year = cur.getFullYear();
    const month = cur.getMonth();

    const firstDay = new Date(year, month, 1);
    const lastDay = new Date(year, month + 1, 0);

    // Ajustar para que Lunes sea día 0 (0: Lun, 6: Dom)
    let startDayIdx = (firstDay.getDay() + 6) % 7;
    const totalDays = lastDay.getDate();

    // Días del mes anterior para rellenar
    const prevLastDay = new Date(year, month, 0).getDate();
    for (let i = startDayIdx - 1; i >= 0; i--) {
        const prevDayNum = prevLastDay - i;
        const cell = createMonthDayCell(year, month - 1, prevDayNum, true);
        container.appendChild(cell);
    }

    // Días del mes actual
    for (let day = 1; day <= totalDays; day++) {
        const cell = createMonthDayCell(year, month, day, false);
        container.appendChild(cell);
    }

    // Días del siguiente mes para completar grilla
    const cellsSoFar = startDayIdx + totalDays;
    const remaining = (7 - (cellsSoFar % 7)) % 7;
    for (let day = 1; day <= remaining; day++) {
        const cell = createMonthDayCell(year, month + 1, day, true);
        container.appendChild(cell);
    }
}

function createMonthDayCell(year, month, day, isOtherMonth) {
    const dateObj = new Date(year, month, day);
    const dateStr = formatDateISO(dateObj);
    const todayStr = formatDateISO(new Date());

    const cell = document.createElement('div');
    cell.className = `calendar-day-cell ${isOtherMonth ? 'other-month' : ''} ${dateStr === todayStr ? 'is-today' : ''}`;
    
    // Grabaciones en esta fecha (la segunda agenda / presencial manda si está reagendado)
    const dayGrabs = state.grabaciones.filter(g => {
        const activeDate = (g.estado === 'REAGENDADO' && g.fecha_presencial) ? g.fecha_presencial : g.fecha_programada;
        return activeDate === dateStr;
    });

    const docentesCount = new Set(dayGrabs.map(g => g.docente_id || g.rut || g.docente_nombre)).size;
    const colegiosCount = new Set(dayGrabs.map(g => g.rbd || g.colegio_id || g.colegio_nombre)).size;

    let countersHtml = '';
    if (dayGrabs.length > 0) {
        countersHtml = `
            <div class="day-counters">
                <span class="day-counter-badge counter-docentes" title="${docentesCount} Docente${docentesCount !== 1 ? 's' : ''}">
                    <i data-lucide="users" style="width:11px;height:11px;display:inline-block;"></i>
                    <span>${docentesCount}</span>
                </span>
                <span class="day-counter-badge counter-colegios" title="${colegiosCount} Colegio${colegiosCount !== 1 ? 's' : ''} (RBD)">
                    <i data-lucide="school" style="width:11px;height:11px;display:inline-block;"></i>
                    <span>${colegiosCount}</span>
                </span>
            </div>
        `;
    }

    let chipsHtml = '';
    dayGrabs.forEach(g => {
        const isPres = (g.estado === 'REAGENDADO' && g.fecha_presencial);
        const cls = getStatusChipClass(g.estado, g.estado_presencial);
        const name = `${g.apellido_paterno || ''} ${g.nombres ? g.nombres.split(' ')[0] : ''}`.trim() || g.docente_nombre;
        const rbdPrefix = g.rbd ? `<span class="chip-rbd">${g.rbd}</span> ` : '';
        const label = isPres ? `🎥 ${rbdPrefix}${name}` : `${rbdPrefix}${name}`;
        chipsHtml += `<div class="event-chip ${cls}" title="${g.docente_nombre} (${g.colegio_nombre || 'RBD ' + g.rbd}) - ${g.estado}">${label}</div>`;
    });

    cell.innerHTML = `
        <div class="day-cell-top">
            <span class="day-number">${day}</span>
            ${countersHtml}
        </div>
        <div class="day-events-list">
            ${chipsHtml}
        </div>
    `;

    cell.onclick = () => {
        state.calendar.currentDate = dateObj;
        setCalendarView('week');
    };

    return cell;
}

// 5.2 Render Vista Semana
function renderWeekView() {
    const container = document.getElementById('calendar-week-container');
    container.innerHTML = '';

    const cur = new Date(state.calendar.currentDate);
    const dayOfWeek = (cur.getDay() + 6) % 7; // Lunes = 0
    const monday = new Date(cur);
    monday.setDate(cur.getDate() - dayOfWeek);

    const dayNames = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];

    for (let i = 0; i < 7; i++) {
        const d = new Date(monday);
        d.setDate(monday.getDate() + i);
        const dateStr = formatDateISO(d);
        const todayStr = formatDateISO(new Date());

        const dayGrabs = state.grabaciones.filter(g => {
            const activeDate = (g.estado === 'REAGENDADO' && g.fecha_presencial) ? g.fecha_presencial : g.fecha_programada;
            return activeDate === dateStr;
        });

        let eventsHtml = '';
        if (dayGrabs.length === 0) {
            eventsHtml = '<p class="text-muted text-center" style="font-size: 0.75rem; margin-top: 1rem;">Sin grabaciones</p>';
        } else {
            dayGrabs.forEach(g => {
                const isPres = (g.estado === 'REAGENDADO' && g.fecha_presencial);
                const hora = isPres ? (g.hora_presencial || '10:00') : (g.hora_programada || '10:00');
                eventsHtml += `
                    <div class="week-event-card" onclick="event.stopPropagation(); openModalEditarEstado(${g.id})">
                        <div class="week-event-time"><i data-lucide="clock" style="width:12px;height:12px;display:inline;"></i> ${hora}</div>
                        <div class="week-event-title">${g.docente_nombre}</div>
                        <div class="week-event-school"><i data-lucide="school" style="width:12px;height:12px;display:inline;"></i> RBD ${g.rbd} - ${g.comuna}</div>
                        <div style="margin-top: 0.375rem;">
                            ${renderStatusBadge(g.estado, g.estado_presencial)}
                        </div>
                    </div>
                `;
            });
        }

        const col = document.createElement('div');
        col.className = 'week-col';
        col.innerHTML = `
            <div class="week-col-header" style="${dateStr === todayStr ? 'background-color: var(--primary-light); border-radius: var(--radius-sm);' : ''}">
                <div class="week-col-dayname">${dayNames[i]}</div>
                <div class="week-col-date">${d.getDate()}</div>
            </div>
            <div class="week-col-events">
                ${eventsHtml}
            </div>
        `;

        col.onclick = () => {
            state.calendar.currentDate = d;
            setCalendarView('day');
        };

        container.appendChild(col);
    }
}

// 5.3 Render Vista Día
function renderDayView() {
    const container = document.getElementById('calendar-day-container');
    const d = state.calendar.currentDate;
    const dateStr = formatDateISO(d);

    const fullDateStr = d.toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

    const dayGrabs = state.grabaciones.filter(g => {
        const activeDate = (g.estado === 'REAGENDADO' && g.fecha_presencial) ? g.fecha_presencial : g.fecha_programada;
        return activeDate === dateStr;
    });

    let itemsHtml = '';
    if (dayGrabs.length === 0) {
        itemsHtml = `
            <div class="text-center" style="padding: 3rem 1rem;">
                <i data-lucide="calendar-x" style="width: 48px; height: 48px; color: var(--text-light); margin-bottom: 0.75rem;"></i>
                <h3 style="font-size: 1.125rem; font-weight: 700;">No hay grabaciones programadas para este día</h3>
                <p class="text-muted" style="margin-top: 0.25rem;">Puedes agendar una nueva grabación con el botón superior.</p>
                <button class="btn btn-primary mt-3" onclick="openModalAgendarConFecha('${dateStr}')">
                    <i data-lucide="calendar-plus"></i> Agendar Grabación para Hoy
                </button>
            </div>
        `;
    } else {
        dayGrabs.forEach(g => {
            const isPres = (g.estado === 'REAGENDADO' && g.fecha_presencial);
            const hora = isPres ? (g.hora_presencial || '10:00') : (g.hora_programada || '10:00');
            itemsHtml += `
                <div class="day-item-card">
                    <div class="day-item-left">
                        <div class="day-item-time">${hora}</div>
                        <div class="day-item-info">
                            <h4>${g.docente_nombre}</h4>
                            <p><i data-lucide="school" style="width:13px;height:13px;display:inline;"></i> ${g.colegio_nombre || 'Colegio'} (RBD: <strong>${g.rbd}</strong>) &bull; Comuna: <strong>${g.comuna}</strong></p>
                            ${g.asignatura ? `<p><i data-lucide="book-open" style="width:13px;height:13px;display:inline;"></i> Asignatura: ${g.asignatura}</p>` : ''}
                            ${g.motivo_rechazo ? `<p class="text-danger" style="margin-top:0.25rem;"><strong>Observación/Rechazo:</strong> ${g.motivo_rechazo}</p>` : ''}
                            ${isPres && g.observaciones_presencial ? `<p class="text-warning" style="margin-top:0.25rem;"><strong>Detalle Presencial:</strong> ${g.observaciones_presencial}</p>` : ''}
                        </div>
                    </div>
                    <div class="day-item-actions">
                        ${renderStatusBadge(g.estado, g.estado_presencial)}
                        <button class="btn btn-sm btn-outline" onclick="openModalEditarEstado(${g.id})">
                            <i data-lucide="edit-3"></i> Gestionar Estado
                        </button>
                    </div>
                </div>
            `;
        });
    }

    container.innerHTML = `
        <div class="day-detail-header">
            <div>
                <h3 style="font-size: 1.25rem; font-weight: 800; text-transform: capitalize;">${fullDateStr}</h3>
                <span class="text-muted" style="font-size: 0.875rem;">Total de grabaciones agendadas: <strong>${dayGrabs.length}</strong></span>
            </div>
            <button class="btn btn-sm btn-primary" onclick="openModalAgendarConFecha('${dateStr}')">
                <i data-lucide="plus"></i> + Agendar en esta fecha
            </button>
        </div>
        <div style="display: flex; flex-direction: column; gap: 0.75rem; margin-top: 1rem;">
            ${itemsHtml}
        </div>
    `;
}

// =========================================================
// 6. DIRECTORIO DE DOCENTES
// =========================================================
function renderDocentesTable() {
    const tbody = document.getElementById('table-docentes-body');
    if (!tbody) return;

    if (state.docentes.length === 0) {
        tbody.innerHTML = `
            <tr>
                <td colspan="7" class="text-center" style="padding: 2.5rem;">
                    <i data-lucide="users" style="width: 36px; height: 36px; color: var(--text-light); margin-bottom: 0.5rem;"></i>
                    <p class="text-muted font-bold">No se encontraron docentes con los filtros seleccionados.</p>
                </td>
            </tr>
        `;
        refreshIcons();
        return;
    }

    let html = '';
    state.docentes.forEach(d => {
        // Columna 1: Autograbación (Inicial)
        let col1Html = '';
        if (!d.estado_grabacion || d.estado_grabacion === 'SIN_AGENDAR') {
            col1Html = `<span class="status-badge badge-none"><i data-lucide="help-circle"></i> Sin Agendar</span>`;
        } else if (d.estado_grabacion === 'PROGRAMADO') {
            col1Html = `
                <span class="status-badge badge-prog"><i data-lucide="clock"></i> Programado</span>
                <div class="table-sub-detail">Prog: <strong>${d.fecha_programada}</strong> ${d.hora_programada || ''}</div>
            `;
        } else if (d.estado_grabacion === 'GRABADO') {
            col1Html = `
                <span class="status-badge badge-grab"><i data-lucide="video"></i> Grabado</span>
                <div class="table-sub-detail">Prog: ${d.fecha_programada}<br>Grabado: <strong>${d.fecha_grabacion || d.fecha_programada}</strong></div>
            `;
        } else if (d.estado_grabacion === 'APROBADO') {
            col1Html = `
                <span class="status-badge badge-aprob"><i data-lucide="check-circle-2"></i> Aprobado</span>
                <div class="table-sub-detail">Grab: ${d.fecha_grabacion || d.fecha_programada}<br>Aprobado: <strong>${d.fecha_resolucion || ''}</strong></div>
            `;
        } else {
            // RECHAZADO o REAGENDADO (ambos tuvieron rechazo inicial)
            col1Html = `
                <span class="status-badge badge-rech"><i data-lucide="alert-triangle"></i> Rechazado</span>
                <div class="table-sub-detail">Prog: ${d.fecha_programada}<br>Fecha Rechazo: <strong>${d.fecha_resolucion || d.fecha_grabacion || '-'}</strong></div>
                ${d.motivo_rechazo ? `<div class="table-motivo-box" title="${d.motivo_rechazo}">⚠️ <strong>Motivo:</strong> ${d.motivo_rechazo}</div>` : ''}
            `;
        }

        // Columna 2: Reagenda Presencial
        let col2Html = '';
        if (d.estado_grabacion === 'REAGENDADO' || d.fecha_presencial) {
            const estPres = d.estado_presencial || 'PROGRAMADO';
            if (estPres === 'APROBADO') {
                col2Html = `
                    <span class="status-badge badge-aprob"><i data-lucide="check-circle-2"></i> Presencial Aprobado</span>
                    <div class="table-sub-detail">Visita: ${d.fecha_presencial} ${d.hora_presencial || ''}<br>Aprobado: <strong>${d.fecha_presencial_resolucion || '-'}</strong></div>
                    ${d.observaciones_presencial ? `<div class="table-sub-detail text-muted"><strong>Cam:</strong> ${d.observaciones_presencial}</div>` : ''}
                `;
            } else if (estPres === 'GRABADO') {
                col2Html = `
                    <span class="status-badge badge-grab"><i data-lucide="video"></i> Presencial Grabado</span>
                    <div class="table-sub-detail">Grabado terreno: <strong>${d.fecha_presencial_grabado || d.fecha_presencial}</strong></div>
                    ${d.observaciones_presencial ? `<div class="table-sub-detail text-muted"><strong>Cam:</strong> ${d.observaciones_presencial}</div>` : ''}
                `;
            } else if (estPres === 'RECHAZADO') {
                col2Html = `
                    <span class="status-badge badge-rech"><i data-lucide="alert-triangle"></i> Presencial Rechazado</span>
                    <div class="table-sub-detail">Visita: ${d.fecha_presencial}<br>Fecha Rech: <strong>${d.fecha_presencial_resolucion || '-'}</strong></div>
                    ${d.motivo_rechazo_presencial ? `<div class="table-motivo-box" title="${d.motivo_rechazo_presencial}">⚠️ <strong>Obs:</strong> ${d.motivo_rechazo_presencial}</div>` : ''}
                    ${d.observaciones_presencial ? `<div class="table-sub-detail text-muted"><strong>Cam:</strong> ${d.observaciones_presencial}</div>` : ''}
                `;
            } else {
                col2Html = `
                    <span class="status-badge badge-reag"><i data-lucide="camera"></i> Presencial Programado</span>
                    <div class="table-sub-detail">Visita: <strong>${d.fecha_presencial}</strong> ${d.hora_presencial || ''}</div>
                    ${d.observaciones_presencial ? `<div class="table-sub-detail text-muted"><strong>Cam:</strong> ${d.observaciones_presencial}</div>` : ''}
                `;
            }
        } else {
            col2Html = `<span class="text-muted" style="font-size: 0.8125rem;">-</span>`;
        }

        html += `
            <tr>
                <td>
                    <div class="docente-name-cell">${d.apellido_paterno} ${d.apellido_materno || ''}, ${d.nombres}</div>
                    ${d.rut ? `<div class="docente-rut-sub">RUT: ${d.rut}</div>` : ''}
                    ${d.telefono ? `<div class="docente-rut-sub">Tel: ${d.telefono}</div>` : ''}
                </td>
                <td>
                    <strong>RBD ${d.rbd}</strong>
                    <div class="docente-rut-sub">${d.nombre_colegio || 'Establecimiento'}</div>
                </td>
                <td><span class="user-role-badge badge-admin">${d.comuna}</span></td>
                <td>${d.asignatura || '-'}</td>
                <td>${col1Html}</td>
                <td>${col2Html}</td>
                <td class="text-right">
                    <div class="action-btn-group">
                        <button class="btn-action-icon" title="Agendar / Cambiar Estado" onclick="openModalAgendarDocente(${d.id})">
                            <i data-lucide="calendar"></i>
                        </button>
                        <button class="btn-action-icon" title="Editar Docente" onclick="openModalEditarDocente(${d.id})">
                            <i data-lucide="edit"></i>
                        </button>
                        <button class="btn-action-icon btn-danger-hover" title="Eliminar Docente" onclick="eliminarDocente(${d.id})">
                            <i data-lucide="trash-2"></i>
                        </button>
                    </div>
                </td>
            </tr>
        `;
    });

    tbody.innerHTML = html;
    refreshIcons();
}

// =========================================================
// 7. COLEGIOS Y RBDS
// =========================================================
function renderColegiosGrid() {
    const container = document.getElementById('colegios-cards-container');
    if (!container) return;

    if (state.colegios.length === 0) {
        container.innerHTML = `<p class="text-muted text-center" style="grid-column: 1/-1;">No hay colegios registrados.</p>`;
        return;
    }

    let html = '';
    state.colegios.forEach(c => {
        const nombreEscaped = (c.nombre || '').replace(/'/g, "\\'");
        html += `
            <div class="colegio-card" onclick="verDocentesDeColegio('${c.rbd}', '${nombreEscaped}')" title="Haga clic para ver los ${c.total_docentes || 0} docentes de este colegio">
                <div>
                    <div class="colegio-card-header">
                        <span class="rbd-pill">RBD: ${c.rbd}</span>
                        <span class="user-role-badge badge-super">${c.comuna}</span>
                    </div>
                    <h3 class="colegio-card-title">${c.nombre}</h3>
                    <p class="colegio-card-sub">${c.dependencia || 'Dependencia no especificada'}</p>
                </div>
                <div class="colegio-stats-row">
                    <span><strong>${c.total_docentes || 0}</strong> Docentes <i data-lucide="arrow-right" style="width:14px;height:14px;display:inline-block;vertical-align:middle;margin-left:4px;"></i></span>
                    <span class="text-success"><strong>${c.total_aprobados || 0}</strong> Aprobados</span>
                </div>
            </div>
        `;
    });

    container.innerHTML = html;
    refreshIcons();
}

function verDocentesDeColegio(rbd, nombre) {
    const searchInput = document.getElementById('filter-search-input');
    if (searchInput) {
        searchInput.value = rbd;
        document.getElementById('btn-clear-search').classList.remove('hidden');
    }
    state.filters.q = rbd;
    state.filters.letra = 'TODAS';
    document.querySelectorAll('.btn-letter').forEach(btn => {
        btn.classList.toggle('active', btn.getAttribute('data-letter') === 'TODAS');
    });

    loadDocentes();
    loadGrabaciones();
    switchTab('tab-docentes');
}

// =========================================================
// 8. GESTIÓN DE ESTADOS Y MODAL DE GRABACIÓN
// =========================================================
function populateDocenteSelectorModal() {
    const sel = document.getElementById('grabacion-docente-id');
    if (!sel) return;

    sel.innerHTML = '<option value="">-- Seleccionar Docente --</option>';
    state.docentes.forEach(d => {
        const opt = document.createElement('option');
        opt.value = d.id;
        opt.textContent = `${d.apellido_paterno} ${d.nombres} (RBD ${d.rbd} - ${d.nombre_colegio || d.comuna})`;
        sel.appendChild(opt);
    });
}

function openModalAgendar() {
    document.getElementById('form-grabacion').reset();
    document.getElementById('grabacion-id').value = '';
    document.getElementById('modal-grabacion-title').innerHTML = '<i data-lucide="calendar-plus"></i> Agendar Grabación';
    
    const docSelectGroup = document.getElementById('group-docente-select');
    docSelectGroup.classList.remove('hidden');
    const docSelect = document.getElementById('grabacion-docente-id');
    docSelect.required = true;
    docSelect.value = '';

    document.getElementById('grabacion-docente-info').classList.add('hidden');
    
    const today = new Date().toISOString().split('T')[0];
    document.getElementById('grabacion-fecha-prog').value = today;
    document.getElementById('grabacion-hora-prog').value = '';
    document.getElementById('grabacion-hora-pres').value = '';
    document.getElementById('grabacion-estado').value = 'PROGRAMADO';
    document.getElementById('grabacion-estado-pres').value = 'PROGRAMADO';

    const btnDel = document.getElementById('btn-eliminar-agendamiento');
    if (btnDel) btnDel.classList.add('hidden');

    const historyBox = document.getElementById('section-historial-auditoria');
    if (historyBox) historyBox.classList.add('hidden');

    onEstadoChange('PROGRAMADO');
    onEstadoPresencialChange('PROGRAMADO');

    openModal('modal-grabacion');
}

function openModalAgendarConFecha(fecha) {
    openModalAgendar();
    document.getElementById('grabacion-fecha-prog').value = fecha;
}

function openModalAgendarDocente(docenteId) {
    const d = state.docentes.find(item => item.id === docenteId);
    if (d && d.grabacion_id) {
        openModalEditarEstado(d.grabacion_id);
    } else {
        openModalAgendar();
        const docSelect = document.getElementById('grabacion-docente-id');
        docSelect.value = docenteId;
        if (d) {
            document.getElementById('grabacion-docente-info').classList.remove('hidden');
            document.getElementById('preview-docente-nombre').textContent = d.nombre_completo;
            document.getElementById('preview-docente-colegio').textContent = `Colegio: ${d.nombre_colegio || 'Establecimiento'} (RBD: ${d.rbd}) • ${d.comuna}`;
        }
    }
}

function openModalEditarEstado(grabacionId) {
    let g = state.grabaciones.find(item => item.id === grabacionId);
    let d = state.docentes.find(item => item.grabacion_id === grabacionId);

    const docNombre = (g ? g.docente_nombre : (d ? d.nombre_completo : 'Docente'));
    const colNombre = (g ? g.colegio_nombre : (d ? d.nombre_colegio : ''));
    const rbd = (g ? g.rbd : (d ? d.rbd : ''));
    const comuna = (g ? g.comuna : (d ? d.comuna : ''));
    const docenteId = (g ? g.docente_id : (d ? d.id : ''));

    document.getElementById('form-grabacion').reset();
    document.getElementById('grabacion-id').value = grabacionId;
    document.getElementById('modal-grabacion-title').innerHTML = '<i data-lucide="edit-3"></i> Gestionar Ciclo y Estado de Grabación';
    
    const docSelectGroup = document.getElementById('group-docente-select');
    docSelectGroup.classList.add('hidden');
    const docSelect = document.getElementById('grabacion-docente-id');
    docSelect.required = false;
    if (docenteId) docSelect.value = docenteId;

    const btnDel = document.getElementById('btn-eliminar-agendamiento');
    if (btnDel) btnDel.classList.remove('hidden');

    document.getElementById('grabacion-docente-info').classList.remove('hidden');
    document.getElementById('preview-docente-nombre').textContent = docNombre;
    document.getElementById('preview-docente-colegio').textContent = `Colegio: ${colNombre || 'Establecimiento'} (RBD: ${rbd}) • ${comuna}`;

    const fechaProg = g ? g.fecha_programada : (d ? d.fecha_programada : '');
    const horaProg = g ? g.hora_programada : (d ? d.hora_programada : '');
    const estado = g ? g.estado : (d ? d.estado_grabacion : 'PROGRAMADO');

    const fechaGrab = g ? g.fecha_grabacion : (d ? d.fecha_grabacion : '');
    const fechaRes = g ? g.fecha_resolucion : (d ? d.fecha_resolucion : '');
    const motivoRech = g ? g.motivo_rechazo : (d ? d.motivo_rechazo : '');

    const fechaPres = g ? g.fecha_presencial : (d ? d.fecha_presencial : '');
    const horaPres = g ? g.hora_presencial : (d ? d.hora_presencial : '');
    const obsPres = g ? g.observaciones_presencial : (d ? d.observaciones_presencial : '');

    const estadoPres = (g && g.estado_presencial) ? g.estado_presencial : ((d && d.estado_presencial) ? d.estado_presencial : 'PROGRAMADO');
    const fechaPresGrab = (g && g.fecha_presencial_grabado) ? g.fecha_presencial_grabado : ((d && d.fecha_presencial_grabado) ? d.fecha_presencial_grabado : '');
    const fechaPresRes = (g && g.fecha_presencial_resolucion) ? g.fecha_presencial_resolucion : ((d && d.fecha_presencial_resolucion) ? d.fecha_presencial_resolucion : '');
    const motivoPresRech = (g && g.motivo_rechazo_presencial) ? g.motivo_rechazo_presencial : ((d && d.motivo_rechazo_presencial) ? d.motivo_rechazo_presencial : '');

    document.getElementById('grabacion-fecha-prog').value = fechaProg || '';
    document.getElementById('grabacion-hora-prog').value = horaProg || '';
    document.getElementById('grabacion-estado').value = estado || 'PROGRAMADO';

    document.getElementById('grabacion-fecha-grab').value = fechaGrab || '';
    document.getElementById('grabacion-fecha-res').value = fechaRes || '';
    document.getElementById('grabacion-motivo-rech').value = motivoRech || '';
    
    document.getElementById('grabacion-fecha-pres').value = fechaPres || '';
    document.getElementById('grabacion-hora-pres').value = horaPres || '';
    document.getElementById('grabacion-obs-pres').value = obsPres || '';

    document.getElementById('grabacion-estado-pres').value = estadoPres || 'PROGRAMADO';
    document.getElementById('grabacion-fecha-pres-grab').value = fechaPresGrab || '';
    document.getElementById('grabacion-fecha-pres-res').value = fechaPresRes || '';
    document.getElementById('grabacion-motivo-pres-rech').value = motivoPresRech || '';

    onEstadoChange(estado || 'PROGRAMADO');
    onEstadoPresencialChange(estadoPres || 'PROGRAMADO');
    cargarHistorialGrabacion(grabacionId);
    openModal('modal-grabacion');
}

async function confirmarEliminarAgendamiento() {
    const grabId = document.getElementById('grabacion-id').value;
    if (!grabId) return;

    const conf = confirm('¿Está seguro de que desea anular este agendamiento y devolver al docente al estado "Sin Agendar"?\n\n(Los datos del docente no se eliminarán, solo su agendamiento actual)');
    if (!conf) return;

    try {
        const res = await fetch(`/api/grabaciones/${grabId}`, {
            method: 'DELETE',
            headers: getAuthHeaders()
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Error al anular agendamiento.');

        closeModal('modal-grabacion');
        await loadAllData();
    } catch (err) {
        alert(err.message);
    }
}

function seleccionarPasoChecklist(estado) {
    const select = document.getElementById('grabacion-estado');
    if (select) {
        select.value = estado;
        onEstadoChange(estado);
    }
}

function toggleHistorialAuditoria() {
    const content = document.getElementById('audit-history-content');
    const icon = document.getElementById('icon-toggle-historial');
    if (!content) return;
    const isHidden = content.classList.toggle('hidden');
    if (icon) {
        icon.setAttribute('data-lucide', isHidden ? 'chevron-down' : 'chevron-up');
        refreshIcons();
    }
}

async function cargarHistorialGrabacion(grabacionId) {
    const box = document.getElementById('section-historial-auditoria');
    const countEl = document.getElementById('audit-history-count');
    const content = document.getElementById('audit-history-content');
    if (!box || !content) return;

    box.classList.remove('hidden');
    content.innerHTML = '<p class="text-muted text-center" style="font-size: 0.8rem; margin: 0.5rem 0;">Cargando historial...</p>';

    try {
        const res = await fetch(`/api/grabaciones/${grabacionId}/historial`, {
            headers: getAuthHeaders()
        });
        const data = await res.json();
        const historial = data.historial || [];
        if (countEl) countEl.textContent = historial.length;

        if (historial.length === 0) {
            content.innerHTML = '<p class="text-muted text-center" style="font-size: 0.8rem; margin: 0.5rem 0;">No hay cambios registrados aún.</p>';
            return;
        }

        let html = '';
        historial.forEach(item => {
            const dateFormatted = new Date(item.created_at).toLocaleString('es-ES', {
                day: '2-digit', month: '2-digit', year: 'numeric',
                hour: '2-digit', minute: '2-digit'
            });
            const userName = item.nombre_usuario || item.usuario;
            const hasSnapshot = !!item.snapshot;

            html += `
                <div class="timeline-entry">
                    <div class="timeline-info">
                        <div class="timeline-user-row">
                            <span class="timeline-user">👤 ${userName}</span>
                            <span class="timeline-date">• ${dateFormatted}</span>
                        </div>
                        <div class="timeline-detail">${item.detalle || item.accion}</div>
                    </div>
                    ${hasSnapshot ? `
                        <button type="button" class="btn-restore-snapshot" onclick="restaurarSnapshot(${item.id})">
                            ⏪ Restaurar
                        </button>
                    ` : ''}
                </div>
            `;
        });

        content.innerHTML = html;
        window._currentHistorial = historial;
    } catch (err) {
        content.innerHTML = '<p class="text-danger text-center" style="font-size: 0.8rem;">Error al cargar historial.</p>';
    }
}

function restaurarSnapshot(auditId) {
    if (!window._currentHistorial) return;
    const entry = window._currentHistorial.find(item => item.id === auditId);
    if (!entry || !entry.snapshot) {
        alert('No se encontraron datos de snapshot en este registro.');
        return;
    }

    try {
        const s = typeof entry.snapshot === 'string' ? JSON.parse(entry.snapshot) : entry.snapshot;

        document.getElementById('grabacion-fecha-prog').value = s.fecha_programada || '';
        document.getElementById('grabacion-hora-prog').value = s.hora_programada || '';
        document.getElementById('grabacion-estado').value = s.estado || 'PROGRAMADO';

        document.getElementById('grabacion-fecha-grab').value = s.fecha_grabacion || '';
        document.getElementById('grabacion-fecha-res').value = s.fecha_resolucion || '';
        document.getElementById('grabacion-motivo-rech').value = s.motivo_rechazo || '';

        document.getElementById('grabacion-fecha-pres').value = s.fecha_presencial || '';
        document.getElementById('grabacion-hora-pres').value = s.hora_presencial || '';
        document.getElementById('grabacion-obs-pres').value = s.observaciones_presencial || '';

        document.getElementById('grabacion-estado-pres').value = s.estado_presencial || 'PROGRAMADO';
        document.getElementById('grabacion-fecha-pres-grab').value = s.fecha_presencial_grabado || '';
        document.getElementById('grabacion-fecha-pres-res').value = s.fecha_presencial_resolucion || '';
        document.getElementById('grabacion-motivo-pres-rech').value = s.motivo_rechazo_presencial || '';

        onEstadoChange(s.estado || 'PROGRAMADO');
        onEstadoPresencialChange(s.estado_presencial || 'PROGRAMADO');

        alert(`✅ Datos restaurados a la versión guardada por ${entry.nombre_usuario || entry.usuario} (${new Date(entry.created_at).toLocaleTimeString()}).\n\nPresione "Guardar Cambios" para confirmar esta versión.`);
    } catch (err) {
        alert('Error al restaurar: ' + err.message);
    }
}

function onEstadoChange(estado) {
    const today = new Date().toISOString().split('T')[0];

    // Actualizar checklist visual de etapas
    const pills = ['programado', 'grabado', 'aprobado', 'rechazado', 'reagendado'];
    pills.forEach(p => {
        const el = document.getElementById(`pill-step-${p}`);
        if (el) el.classList.toggle('active', p.toUpperCase() === estado);
    });

    const fieldGrab = document.getElementById('field-fecha-grabacion');
    const fieldRes = document.getElementById('field-fecha-resolucion');
    const lblRes = document.getElementById('lbl-fecha-resolucion');
    const fieldMotivo = document.getElementById('field-motivo-rechazo');
    const lblMotivo = document.getElementById('lbl-motivo-rechazo');
    const fieldPres = document.getElementById('field-reagendado-presencial');

    // 1. Mostrar campo de fecha de grabación realizada
    fieldGrab.classList.toggle('hidden', !['GRABADO', 'APROBADO', 'RECHAZADO', 'REAGENDADO'].includes(estado));
    
    // 2. Mostrar campo de fecha de resolución (Aprobado / Rechazado / Reagendado)
    const showRes = ['APROBADO', 'RECHAZADO', 'REAGENDADO'].includes(estado);
    fieldRes.classList.toggle('hidden', !showRes);
    if (lblRes) {
        lblRes.textContent = estado === 'APROBADO' ? 'Fecha de Aprobación' : 'Fecha de Rechazo';
    }

    // 3. Mostrar motivo de rechazo (visible tanto para RECHAZADO como para REAGENDADO)
    const showMotivo = ['RECHAZADO', 'REAGENDADO'].includes(estado);
    fieldMotivo.classList.toggle('hidden', !showMotivo);
    if (lblMotivo) {
        lblMotivo.textContent = estado === 'REAGENDADO'
            ? 'Motivo del Rechazo Inicial (Causa del Reagendamiento Presencial)'
            : 'Motivo / Observaciones del Rechazo Inicial';
    }

    // 4. Mostrar sección de reagendamiento presencial AUTOMÁTICAMENTE cuando es RECHAZADO o REAGENDADO
    const showPres = ['RECHAZADO', 'REAGENDADO'].includes(estado);
    fieldPres.classList.toggle('hidden', !showPres);

    // Auto-asignar fechas si están vacías
    if (estado === 'GRABADO' && !document.getElementById('grabacion-fecha-grab').value) {
        document.getElementById('grabacion-fecha-grab').value = today;
    }
    if ((estado === 'APROBADO' || estado === 'RECHAZADO' || estado === 'REAGENDADO') && !document.getElementById('grabacion-fecha-res').value) {
        document.getElementById('grabacion-fecha-res').value = today;
    }
    if (estado === 'RECHAZADO' || estado === 'REAGENDADO') {
        if (!document.getElementById('grabacion-fecha-pres').value) {
            const nextDate = new Date();
            nextDate.setDate(nextDate.getDate() + 3);
            document.getElementById('grabacion-fecha-pres').value = nextDate.toISOString().split('T')[0];
        }
    }
}

function onEstadoPresencialChange(estadoPres) {
    const today = new Date().toISOString().split('T')[0];
    const fieldPresGrab = document.getElementById('field-fecha-pres-grab');
    const fieldPresRes = document.getElementById('field-fecha-pres-res');
    const lblPresRes = document.getElementById('lbl-fecha-pres-res');
    const fieldPresMotivo = document.getElementById('field-motivo-pres-rech');

    fieldPresGrab.classList.toggle('hidden', !['GRABADO', 'APROBADO', 'RECHAZADO'].includes(estadoPres));
    
    const showRes = ['APROBADO', 'RECHAZADO'].includes(estadoPres);
    fieldPresRes.classList.toggle('hidden', !showRes);
    if (lblPresRes) {
        lblPresRes.textContent = estadoPres === 'APROBADO' ? 'Fecha Aprobación Presencial' : 'Fecha Rechazo Presencial';
    }

    fieldPresMotivo.classList.toggle('hidden', estadoPres !== 'RECHAZADO');

    if (estadoPres === 'GRABADO' && !document.getElementById('grabacion-fecha-pres-grab').value) {
        document.getElementById('grabacion-fecha-pres-grab').value = today;
    }
    if ((estadoPres === 'APROBADO' || estadoPres === 'RECHAZADO') && !document.getElementById('grabacion-fecha-pres-res').value) {
        document.getElementById('grabacion-fecha-pres-res').value = today;
    }
}

async function guardarGrabacion(e) {
    e.preventDefault();
    const btnSubmit = document.getElementById('btn-guardar-grabacion');
    if (btnSubmit) btnSubmit.disabled = true;

    const id = document.getElementById('grabacion-id').value;
    const docente_id = document.getElementById('grabacion-docente-id').value;
    const fecha_programada = document.getElementById('grabacion-fecha-prog').value;
    const hora_programada = document.getElementById('grabacion-hora-prog').value;
    const estado = document.getElementById('grabacion-estado').value;

    const fecha_grabacion = document.getElementById('grabacion-fecha-grab').value;
    const fecha_resolucion = document.getElementById('grabacion-fecha-res').value;
    const motivo_rechazo = document.getElementById('grabacion-motivo-rech').value;
    
    const fecha_presencial = document.getElementById('grabacion-fecha-pres').value;
    const hora_presencial = document.getElementById('grabacion-hora-pres').value;
    const observaciones_presencial = document.getElementById('grabacion-obs-pres').value;
    
    const estado_presencial = document.getElementById('grabacion-estado-pres').value;
    const fecha_presencial_grabado = document.getElementById('grabacion-fecha-pres-grab').value;
    const fecha_presencial_resolucion = document.getElementById('grabacion-fecha-pres-res').value;
    const motivo_rechazo_presencial = document.getElementById('grabacion-motivo-pres-rech').value;

    if (!id && !docente_id) {
        alert('Por favor seleccione un docente.');
        if (btnSubmit) btnSubmit.disabled = false;
        return;
    }

    if (!fecha_programada) {
        alert('Por favor configure la fecha programada.');
        document.getElementById('grabacion-fecha-prog').focus();
        if (btnSubmit) btnSubmit.disabled = false;
        return;
    }

    if (!hora_programada) {
        alert('Por favor configure la hora programada para la grabación.');
        document.getElementById('grabacion-hora-prog').focus();
        if (btnSubmit) btnSubmit.disabled = false;
        return;
    }

    if ((estado === 'REAGENDADO' || (estado === 'RECHAZADO' && fecha_presencial)) && !hora_presencial) {
        alert('Por favor configure la hora de la visita presencial.');
        document.getElementById('grabacion-hora-pres').focus();
        if (btnSubmit) btnSubmit.disabled = false;
        return;
    }

    let finalEstado = estado;
    if (estado === 'RECHAZADO' && fecha_presencial) {
        finalEstado = 'REAGENDADO';
    }

    const payload = {
        fecha_programada,
        hora_programada,
        estado: finalEstado,
        fecha_grabacion,
        fecha_resolucion,
        motivo_rechazo,
        fecha_presencial,
        hora_presencial,
        observaciones_presencial,
        estado_presencial,
        fecha_presencial_grabado,
        fecha_presencial_resolucion,
        motivo_rechazo_presencial
    };

    try {
        let res;
        if (id) {
            res = await fetch(`/api/grabaciones/${id}`, {
                method: 'PUT',
                headers: getAuthHeaders(),
                body: JSON.stringify(payload)
            });
        } else {
            payload.docente_id = docente_id;
            res = await fetch('/api/grabaciones', {
                method: 'POST',
                headers: getAuthHeaders(),
                body: JSON.stringify(payload)
            });
        }

        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Error al guardar.');

        closeModal('modal-grabacion');
        await loadAllData();
    } catch (err) {
        alert(err.message);
    } finally {
        if (btnSubmit) btnSubmit.disabled = false;
    }
}

// =========================================================
// 9. MODALES DE DOCENTES Y COLEGIOS
// =========================================================
function openModalDocente() {
    document.getElementById('form-docente').reset();
    document.getElementById('docente-form-id').value = '';
    document.getElementById('modal-docente-title').innerHTML = '<i data-lucide="user-plus"></i> Registrar Docente';
    openModal('modal-docente');
}

function openModalEditarDocente(id) {
    const d = state.docentes.find(doc => doc.id === id);
    if (!d) return;

    document.getElementById('form-docente').reset();
    document.getElementById('docente-form-id').value = d.id;
    document.getElementById('modal-docente-title').innerHTML = '<i data-lucide="edit"></i> Editar Docente';

    document.getElementById('docente-ap-paterno').value = d.apellido_paterno;
    document.getElementById('docente-ap-materno').value = d.apellido_materno || '';
    document.getElementById('docente-nombres').value = d.nombres;
    document.getElementById('docente-rut').value = d.rut || '';
    document.getElementById('docente-rbd').value = d.rbd;
    document.getElementById('docente-comuna').value = d.comuna;
    document.getElementById('docente-asignatura').value = d.asignatura || '';
    document.getElementById('docente-telefono').value = d.telefono || '';

    openModal('modal-docente');
}

async function guardarDocente(e) {
    e.preventDefault();
    const id = document.getElementById('docente-form-id').value;
    const payload = {
        apellido_paterno: document.getElementById('docente-ap-paterno').value,
        apellido_materno: document.getElementById('docente-ap-materno').value,
        nombres: document.getElementById('docente-nombres').value,
        rut: document.getElementById('docente-rut').value,
        rbd: document.getElementById('docente-rbd').value,
        comuna: document.getElementById('docente-comuna').value,
        asignatura: document.getElementById('docente-asignatura').value,
        telefono: document.getElementById('docente-telefono').value
    };

    try {
        let res;
        if (id) {
            res = await fetch(`/api/docentes/${id}`, {
                method: 'PUT',
                headers: getAuthHeaders(),
                body: JSON.stringify(payload)
            });
        } else {
            res = await fetch('/api/docentes', {
                method: 'POST',
                headers: getAuthHeaders(),
                body: JSON.stringify(payload)
            });
        }

        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Error al guardar docente.');

        closeModal('modal-docente');
        await loadAllData();
    } catch (err) {
        alert(err.message);
    }
}

async function eliminarDocente(id) {
    if (!confirm('¿Está seguro de eliminar este docente y todo su historial de agendamiento?')) return;

    try {
        const res = await fetch(`/api/docentes/${id}`, {
            method: 'DELETE',
            headers: getAuthHeaders()
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Error al eliminar.');

        await loadAllData();
    } catch (err) {
        alert(err.message);
    }
}

function openModalColegio() {
    document.getElementById('form-colegio').reset();
    document.getElementById('colegio-form-id').value = '';
    openModal('modal-colegio');
}

async function guardarColegio(e) {
    e.preventDefault();
    const payload = {
        rbd: document.getElementById('colegio-rbd').value,
        nombre: document.getElementById('colegio-nombre').value,
        comuna: document.getElementById('colegio-comuna').value,
        dependencia: document.getElementById('colegio-dependencia').value
    };

    try {
        const res = await fetch('/api/colegios', {
            method: 'POST',
            headers: getAuthHeaders(),
            body: JSON.stringify(payload)
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Error al registrar colegio.');

        closeModal('modal-colegio');
        await loadAllData();
    } catch (err) {
        alert(err.message);
    }
}

// =========================================================
// 10. CARGA MASIVA Y EXPORTACIÓN
// =========================================================
function handleFileSelected(input) {
    if (input.files && input.files[0]) {
        state.selectedFile = input.files[0];
        document.getElementById('selected-file-name').textContent = state.selectedFile.name;
        document.getElementById('import-progress-area').classList.remove('hidden');
        document.getElementById('import-results-box').classList.add('hidden');
        refreshIcons();
    }
}

async function ejecutarImportacion() {
    if (!state.selectedFile) return;

    const btn = document.getElementById('btn-ejecutar-import');
    btn.disabled = true;
    btn.innerHTML = 'Importando...';

    const formData = new FormData();
    formData.append('file', state.selectedFile);

    try {
        const res = await fetch('/api/io/import', {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${state.token}`
            },
            body: formData
        });

        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Error en la importación.');

        const resultsBox = document.getElementById('import-results-box');
        resultsBox.innerHTML = `
            <div class="text-success font-bold" style="font-size: 1rem;"><i data-lucide="check-circle"></i> ${data.message}</div>
            ${data.errores && data.errores.length > 0 ? `
                <div style="margin-top: 0.75rem; color: var(--danger); font-size: 0.8125rem;">
                    <strong>Observaciones:</strong>
                    <ul>${data.errores.map(e => `<li>${e}</li>`).join('')}</ul>
                </div>
            ` : ''}
        `;
        resultsBox.classList.remove('hidden');
        await loadAllData();
    } catch (err) {
        alert(err.message);
    } finally {
        btn.disabled = false;
        btn.innerHTML = '<i data-lucide="play"></i> Procesar e Importar Ahora';
        refreshIcons();
    }
}

function descargarPlantilla() {
    window.location.href = '/api/io/template';
}

function exportarExcel() {
    const params = new URLSearchParams();
    if (state.filters.comuna !== 'TODAS') params.append('comuna', state.filters.comuna);
    if (state.filters.estado !== 'TODOS') params.append('estado', state.filters.estado);
    
    // Abrir descarga directa autenticada
    fetch(`/api/io/export?${params.toString()}`, { headers: getAuthHeaders() })
        .then(res => res.blob())
        .then(blob => {
            const url = window.URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `DocenteMas_Consolidado_${new Date().toISOString().split('T')[0]}.xlsx`;
            document.body.appendChild(a);
            a.click();
            a.remove();
        })
        .catch(err => alert('Error al exportar Excel: ' + err.message));
}

// =========================================================
// 11. PANEL SUPER USUARIO
// =========================================================
async function loadSuperAdminData() {
    if (!state.user || state.user.rol !== 'SUPERADMIN') return;

    try {
        const [resUsers, resAudit] = await Promise.all([
            fetch('/api/auth/users', { headers: getAuthHeaders() }),
            fetch('/api/auth/auditoria', { headers: getAuthHeaders() })
        ]);

        const usersData = await resUsers.json();
        const auditData = await resAudit.json();

        // Render Usuarios
        const usersTbody = document.getElementById('table-users-body');
        if (usersTbody && usersData.users) {
            usersTbody.innerHTML = usersData.users.map(u => `
                <tr>
                    <td><strong>${u.username}</strong></td>
                    <td>${u.nombre}</td>
                    <td><span class="user-role-badge ${u.rol === 'SUPERADMIN' ? 'badge-super' : 'badge-admin'}">${u.rol}</span></td>
                    <td>
                        <button class="btn btn-sm btn-outline" onclick="promptCambiarPassword(${u.id}, '${u.username}')">
                            <i data-lucide="key"></i> Nueva Clave
                        </button>
                    </td>
                </tr>
            `).join('');
        }

        // Render Auditoría
        const auditBox = document.getElementById('audit-logs-container');
        if (auditBox && auditData.logs) {
            auditBox.innerHTML = auditData.logs.map(log => `
                <div class="audit-item">
                    <div class="audit-item-header">
                        <span>${log.usuario} &bull; <em>${log.accion}</em></span>
                        <span class="audit-item-time">${log.created_at}</span>
                    </div>
                    <div class="audit-item-detail">${log.detalle || ''}</div>
                </div>
            `).join('');
        }

        refreshIcons();
    } catch (e) {
        console.error('Error cargando superadmin:', e);
    }
}

async function promptCambiarPassword(userId, username) {
    const newPass = prompt(`Ingrese la nueva contraseña para el usuario ${username}:`);
    if (!newPass || newPass.trim().length < 4) {
        if (newPass !== null) alert('La contraseña debe tener al menos 4 caracteres.');
        return;
    }

    try {
        const res = await fetch(`/api/auth/users/${userId}/password`, {
            method: 'PUT',
            headers: getAuthHeaders(),
            body: JSON.stringify({ newPassword: newPass.trim() })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Error al cambiar contraseña.');
        alert(`Contraseña actualizada con éxito para ${username}.`);
        loadSuperAdminData();
    } catch (err) {
        alert(err.message);
    }
}

// =========================================================
// 12. HELPERS Y UTILIDADES
// =========================================================
function switchTab(tabId) {
    document.querySelectorAll('.nav-tab').forEach(tab => {
        tab.classList.toggle('active', tab.getAttribute('data-tab') === tabId);
    });

    document.querySelectorAll('.tab-panel').forEach(panel => {
        panel.classList.toggle('hidden', panel.id !== tabId);
    });

    if (tabId === 'tab-superadmin') {
        loadSuperAdminData();
    }
    refreshIcons();
}

function openModal(modalId) {
    document.getElementById(modalId).classList.remove('hidden');
    refreshIcons();
}

function closeModal(modalId) {
    document.getElementById(modalId).classList.add('hidden');
}

function formatDateISO(d) {
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
}

function getStatusChipClass(estado, estadoPresencial) {
    if (estado === 'REAGENDADO') {
        if (estadoPresencial === 'APROBADO') return 'chip-aprobado';
        if (estadoPresencial === 'GRABADO') return 'chip-grabado';
        if (estadoPresencial === 'RECHAZADO') return 'chip-rechazado';
        return 'chip-reagendado';
    }
    switch (estado) {
        case 'PROGRAMADO': return 'chip-programado';
        case 'GRABADO': return 'chip-grabado';
        case 'APROBADO': return 'chip-aprobado';
        case 'RECHAZADO': return 'chip-rechazado';
        default: return '';
    }
}

function renderStatusBadge(estado, estadoPresencial) {
    if (estado === 'REAGENDADO') {
        switch (estadoPresencial) {
            case 'APROBADO':
                return '<span class="status-badge badge-aprob"><i data-lucide="check-circle-2"></i> Presencial Aprobado</span>';
            case 'GRABADO':
                return '<span class="status-badge badge-grab"><i data-lucide="video"></i> Presencial Grabado</span>';
            case 'RECHAZADO':
                return '<span class="status-badge badge-rech"><i data-lucide="alert-triangle"></i> Presencial Rechazado</span>';
            case 'PROGRAMADO':
            default:
                return '<span class="status-badge badge-reag"><i data-lucide="camera"></i> Presencial Programado</span>';
        }
    }
    switch (estado) {
        case 'PROGRAMADO':
            return '<span class="status-badge badge-prog"><i data-lucide="clock"></i> Programado</span>';
        case 'GRABADO':
            return '<span class="status-badge badge-grab"><i data-lucide="video"></i> Grabado</span>';
        case 'APROBADO':
            return '<span class="status-badge badge-aprob"><i data-lucide="check-circle-2"></i> Aprobado</span>';
        case 'RECHAZADO':
            return '<span class="status-badge badge-rech"><i data-lucide="alert-triangle"></i> Rechazado</span>';
        default:
            return '<span class="status-badge badge-none"><i data-lucide="help-circle"></i> Sin Agendar</span>';
    }
}

function refreshIcons() {
    if (window.lucide) {
        window.lucide.createIcons();
    }
}
