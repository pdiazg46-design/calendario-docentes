/**
 * Utilidades de Búsqueda Inteligente Multi-término, Insensible a Mayúsculas y Tildes
 */

function normalizeText(text) {
    if (!text) return '';
    return text.toString()
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '') // Eliminar tildes/diacríticos
        .replace(/ñ/g, 'n')
        .replace(/[^a-z0-9\s]/g, ' ')
        .trim();
}

function sqlNormalize(field) {
    let expr = `LOWER(COALESCE(${field}, ''))`;
    const map = [
        ['á', 'a'], ['é', 'e'], ['í', 'i'], ['ó', 'o'], ['ú', 'u'],
        ['Á', 'a'], ['É', 'e'], ['Í', 'i'], ['Ó', 'o'], ['Ú', 'u'],
        ['ñ', 'n'], ['Ñ', 'n'],
        ['ü', 'u'], ['Ü', 'u']
    ];
    for (const [from, to] of map) {
        expr = `REPLACE(${expr}, '${from}', '${to}')`;
    }
    return expr;
}

/**
 * Genera cláusulas WHERE y parámetros para búsqueda multi-término
 * @param {string} query Texto ingresado por el usuario
 * @param {Array<string>} fields Lista de expresiones/columnas de la BD
 * @returns {{ clauses: string[], params: string[] }}
 */
function buildSearchFilter(query, fields) {
    if (!query || !query.trim()) {
        return { clauses: [], params: [] };
    }

    const rawTokens = query.trim().split(/\s+/).filter(Boolean);
    const normalizedTokens = rawTokens.map(tok => normalizeText(tok)).filter(Boolean);

    if (normalizedTokens.length === 0) {
        return { clauses: [], params: [] };
    }

    const normFields = fields.map(f => sqlNormalize(f));
    const combinedExpr = `(${normFields.join(" || ' ' || ")})`;

    const clauses = [];
    const params = [];

    normalizedTokens.forEach(token => {
        clauses.push(`${combinedExpr} LIKE ?`);
        params.push(`%${token}%`);
    });

    return { clauses, params };
}

module.exports = {
    normalizeText,
    sqlNormalize,
    buildSearchFilter
};
