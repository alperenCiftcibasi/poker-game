const { test } = require('node:test');
const assert = require('node:assert');

delete process.env.DATABASE_URL;
process.env.SQLITE_PATH = ':memory:';

const { ConnectionError, DatabaseError } = require('sequelize');
const { sequelize, connectDB, isDbReady, pingDB } = require('../config/db');
require('../models/User');
require('../models/Table');

const failing = (times, error, real) => {
    let calls = 0;
    return (...args) => (calls++ < times ? Promise.reject(error) : real(...args));
};
// Beklenen hata logları test çıktısına karışmasın
console.log = console.error = () => {};

test('Kalıcı şema hatası yeniden denenmez, fırlatılır', async (t) => {
    t.mock.method(sequelize, 'sync', () => Promise.reject(new DatabaseError(new Error('bozuk şema'))));
    await assert.rejects(connectDB([1]), /bozuk şema/);
    assert.strictEqual(isDbReady(), false);
    assert.strictEqual(await pingDB(), false, 'hazır değilken sorgu atmadan false');
});

test('Veritabanı yokken bekler, gelince hazır olur', async (t) => {
    const down = new ConnectionError(new Error('tenant/user not found'));
    const auth = t.mock.method(sequelize, 'authenticate', failing(2, down, sequelize.authenticate.bind(sequelize)));
    const sync = t.mock.method(sequelize, 'sync', failing(1, down, sequelize.sync.bind(sequelize)));
    const connecting = connectDB([1]);
    assert.strictEqual(isDbReady(), false);
    await connecting;
    assert.strictEqual(isDbReady(), true);
    assert.deepStrictEqual([auth.mock.callCount(), sync.mock.callCount()], [4, 2]);
});

test('Kontrol adresi: sonucu 30 sn saklar, kesintiyi bildirir', async (t) => {
    const query = t.mock.method(sequelize, 'query');
    assert.deepStrictEqual(await Promise.all([pingDB(), pingDB(), pingDB()]), [true, true, true]);
    assert.strictEqual(query.mock.callCount(), 1);

    const now = Date.now();
    t.mock.method(Date, 'now', () => now + 31000);
    query.mock.mockImplementation(() => Promise.reject(new Error('koptu')));
    assert.strictEqual(await pingDB(), false);
});
