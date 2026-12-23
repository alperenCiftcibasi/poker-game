const { test, before, beforeEach } = require('node:test');
const assert = require('node:assert');
const { EventEmitter } = require('node:events');

// Gerçek veritabanına ASLA dokunma: bellek içi SQLite.
delete process.env.DATABASE_URL;
process.env.SQLITE_PATH = ':memory:';

const { sequelize } = require('../config/db');
const User = require('../models/User');
const SystemState = require('../models/SystemState');
const PokerTable = require('../game/PokerTable');
const { activeTables, getTable, getOrLoadTable } = require('../game/tableRegistry');
const { persistSeat, persistTable, adjustBalance, chargeTreat } = require('../game/bankroll');
const { seatOrQueue } = require('../game/seating');
const { runDailyRefill } = require('../cron/chipReset');
const safeOn = require('../game/safeOn');

before(() => sequelize.sync());
beforeEach(async () => {
    for (const table of activeTables.values()) table.destroy();
    activeTables.clear();
    await User.destroy({ where: {} });
    await SystemState.destroy({ where: {} });
});

const addUser = (id, chips = 3000, tournamentChips = 0) =>
    User.create({ id, username: `u${id}`, password: 'x', chips, tournamentChips });
const balance = async (id, col = 'chips') => (await User.findByPk(id))[col];

function openTable(id, { maxPlayers = 6, type = 'normal' } = {}) {
    const table = new PokerTable(String(id), maxPlayers, 10, 20, null);
    table.type = type;
    activeTables.set(String(id), table);
    return table;
}
const sit = (table, id, buyIn, extra = {}) =>
    seatOrQueue({ table, user: { id, username: `u${id}` }, socketId: `s${id}`, buyIn, ...extra });

// --- Oturma yarışı ---

test('Aynı anda iki masaya oturma isteği: yalnız biri kabul edilir', async () => {
    await addUser(1);
    const [a, b] = [openTable(1), openTable(2)];
    const results = await Promise.all([sit(a, 1, 3000), sit(b, 1, 3000)]);
    assert.deepStrictEqual(results.map(r => r.success), [true, false]);
    assert.strictEqual(a.players.length + b.players.length, 1);
});

test('Çift tıklama tek koltuk açar; bağlantı koptuysa hayalet koltuk oluşmaz', async () => {
    await addUser(1);
    await addUser(2);
    const table = openTable(1);
    await Promise.all([sit(table, 1, 1000), sit(table, 1, 1000)]);
    await sit(table, 2, 1000, { isConnected: () => false });
    assert.deepStrictEqual(table.players.map(p => p.id), [1]);
});

test('Geçersiz buy-in reddedilir, turnuva masası turnuva çipini kullanır', async () => {
    await addUser(1, 3000, 500);
    const table = openTable(1, { type: 'tournament' });
    for (const bad of [501, 0, -5, 1.5, NaN, undefined]) {
        assert.strictEqual((await sit(table, 1, bad)).success, false, `buyIn=${bad}`);
    }
    assert.strictEqual((await sit(table, 1, 400)).success, true);
    assert.strictEqual(table.players[0].bankChips, 100);
});

test('Aynı masa eşzamanlı ve farklı yazımlarla istenince tek kopya yüklenir', async () => {
    let loads = 0;
    const load = async (key) => { loads++; await null; return new PokerTable(key, 6, 10, 20, null); };
    const tables = await Promise.all(['5', 5, '05'].map(id => getOrLoadTable(id, load)));
    assert.strictEqual(loads, 1);
    assert.ok(tables.every(t => t === tables[0]));
    assert.strictEqual(getTable(5), tables[0]);
    for (const bad of [undefined, null, {}, 'abc', -1]) {
        assert.strictEqual(await getOrLoadTable(bad, load), null);
    }
});

// --- Bakiye kaydı ---

test('El ortasında kayıt: pottaki çip bakiyeden kaybolmaz', async () => {
    await addUser(1);
    await addUser(2);
    const table = openTable(1);
    await sit(table, 1, 1000);
    await sit(table, 2, 1000);
    table.startGame();
    table.handleAction(1, 'raise', 500);

    await persistSeat(table, table.players[0]);
    assert.strictEqual(await balance(1), 3000, 'el bitmediği için yatırım hâlâ oyuncunun');

    table.handleAction(2, 'fold');
    await persistTable(table);
    assert.strictEqual(await balance(1), 3020);
    assert.strictEqual(await balance(2), 2980);
});

test('Masada oturana eklenen çip el sonu kaydında ezilmez', async () => {
    await addUser(1);
    await addUser(2);
    const table = openTable(1);
    await sit(table, 1, 1000);
    await sit(table, 2, 1000);
    table.startGame();

    const result = await adjustBalance(1, 'chips', 5000);
    assert.deepStrictEqual(result, { success: true, balance: 8000 });
    table.handleAction(1, 'fold');
    await persistTable(table);
    assert.strictEqual(await balance(1), 7990);

    // Kasasından fazlası düşülemez, masadaki yığına dokunulmaz
    assert.strictEqual((await adjustBalance(1, 'chips', -7500)).success, false);
    assert.strictEqual(await balance(1), 7990);
});

test('Aynı anda gelen bakiye işlemleri birbirini ezmez', async () => {
    await addUser(1, 1000);
    await Promise.all([adjustBalance(1, 'chips', 500), adjustBalance(1, 'chips', 200), chargeTreat(1, 50)]);
    assert.strictEqual(await balance(1), 1650);
});

test('Kuyrukta bekleyenin bakiyesi değişirse koltuğa güncel kasayla oturur', async () => {
    for (const id of [1, 2, 3]) await addUser(id);
    const table = openTable(1, { maxPlayers: 2 });
    await sit(table, 1, 1000);
    await sit(table, 2, 1000);
    assert.strictEqual((await sit(table, 3, 1000)).queued, true);

    await adjustBalance(3, 'chips', 500);
    await chargeTreat(3, 50);
    table.removePlayer(1);
    const seated = table.players.find(p => p.id === 3);
    assert.strictEqual(seated.chips + seated.bankChips, 3450);
    assert.strictEqual(await balance(3), 3450);
});

test('Ismarlama bedeli: önce kasa, sonra yığın; el sürerken yığın sıfırlanmaz', async () => {
    await addUser(1, 100);
    await addUser(2, 100);
    const table = openTable(1);
    await sit(table, 1, 80); // kasa 20
    await sit(table, 2, 100);
    assert.strictEqual((await chargeTreat(1, 50)).success, true);
    assert.deepStrictEqual([table.players[0].bankChips, table.players[0].chips], [0, 50]);
    assert.strictEqual(await balance(1), 50);

    table.startGame(); // u1 10 koydu, yığın 40
    assert.strictEqual((await chargeTreat(1, 40)).success, false);
    assert.strictEqual((await chargeTreat(1, 39)).success, true);
    assert.strictEqual(await balance(1), 11);
});

test('Anlık DB hatasında kayıt yeniden denenir', async (t) => {
    await addUser(1);
    const table = openTable(1);
    await sit(table, 1, 1000);
    table.players[0].chips = 1500;

    const realUpdate = User.update;
    let calls = 0;
    t.mock.method(User, 'update', function (...args) {
        if (++calls === 1) return Promise.reject(new Error('bağlantı koptu'));
        return realUpdate.apply(this, args);
    });
    await persistSeat(table, table.players[0]);
    assert.strictEqual(calls, 2);
    assert.strictEqual(await balance(1), 3500);
});

// --- Gece yenilemesi ---

test('Kaçırılan yenileme sonradan tamamlanır, günde bir kez çalışır', async () => {
    await addUser(1, 0);
    await addUser(2, 9000);
    // 23 Aralık 21:30 UTC = Türkiye'de 24 Aralık 00:30
    assert.strictEqual(await runDailyRefill(new Date('2026-12-23T20:30:00Z')), true);
    assert.strictEqual(await balance(1), 3000);
    assert.strictEqual(await balance(2), 9000);

    await User.update({ chips: 10 }, { where: { id: 1 } });
    assert.strictEqual(await runDailyRefill(new Date('2026-12-23T20:45:00Z')), false);
    assert.strictEqual(await balance(1), 10);
    assert.strictEqual(await runDailyRefill(new Date('2026-12-23T21:30:00Z')), true);
    assert.strictEqual(await balance(1), 3000);
});

test('Masada oturan düşük bakiyeli oyuncunun yenilemesi el sonunda silinmez', async () => {
    await addUser(1, 1000);
    await addUser(2, 5000);
    const table = openTable(1);
    await sit(table, 1, 1000);
    await sit(table, 2, 1000);
    table.startGame();
    await runDailyRefill();
    assert.strictEqual(table.players[0].bankChips, 2000);
    table.handleAction(1, 'fold');
    await persistTable(table);
    assert.strictEqual(await balance(1), 2990);
});

// --- Çökme koruması ---

test('safeOn: bozuk mesaj ve DB hatası yalnız gönderene hata döner', async (t) => {
    t.mock.method(console, 'error', () => {});
    const socket = new EventEmitter();
    const errors = [];
    socket.on('error', (message) => errors.push(message));
    safeOn(socket, 'playerAction', ({ tableId }) => tableId);
    safeOn(socket, 'viewTable', async () => { throw new Error('DB yok'); });

    socket.emit('playerAction'); // yüksüz mesaj
    socket.emit('viewTable', 1);
    await new Promise(resolve => setImmediate(resolve));
    assert.strictEqual(errors.length, 2);
});

test('Zamanlayıcı içindeki hata dışarı fırlamaz', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    t.mock.method(console, 'error', () => {});
    const table = openTable(1);
    table._later(() => { throw new Error('beklenmeyen'); }, 10);
    assert.doesNotThrow(() => t.mock.timers.tick(10));
});
