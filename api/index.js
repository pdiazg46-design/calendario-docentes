const app = require('../server/server');
const { ensureInitDB } = require('../server/server');

module.exports = async (req, res) => {
    await ensureInitDB();
    return app(req, res);
};
