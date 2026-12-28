const { test, before, beforeEach } = require('node:test');
const assert = require('node:assert');

delete process.env.DATABASE_URL;
process.env.SQLITE_PATH = ':memory:';

const { sequelize } = require('../config/db');
const { MODELS, createBackup, restoreBackup, lastBackupAt } = require('../game/backup');
const { ensureStartRows, listChipLog, listAllChipLog, PAGE_SIZE } = require('../game/chipLog');
const { adjustBalance, chargeTreat, topUpTo, persistTable } = require('../game/bankroll');
const { startTournament, finishTournament, refundTournament } = require('../game/tournamentStore');
const { activeTables } = require('../game/tableRegistry');
const { seatOrQueue } = require('../game/seating');
const PokerTable = require('../game/PokerTable');
const ChipLog = require('../models/ChipLog');
const Hand = require('../models/Hand');
const User = require('../models/User');

before(() => sequelize.sync());
beforeEach(async () => {
    for (const table of activeTables.values()) table.destroy();
    activeTables.clear();
    await sequelize.truncate();
});

const addUser = async (id, chips = 3000) => {
    const user = await User.create({ id, username: `u${id}`, password: 'hash', chips, isApproved: true });
    await ensureStartRows([user]);
    return user;
};
const brief = async (id, currency = 'chips') => (await listChipLog(id, currency)).items.map(i => [i.kind, i.amount, i.balance]);
const sit = (table, id, buyIn) => seatOrQueue({ table, user: { id, username: `u${id}` }, socketId: `s${id}`, buyIn });
function openTable(id) {
    const table = new PokerTable(String(id), 6, 10, 20, null);
    table.type = 'normal';
    activeTables.set(String(id), table);
    return table;
}

test('Admin, gece yenilemesi ve ısmarlama kaydedilir; reddedilen işlem kaydedilmez', async () => {
    await addUser(1, 100);
    await adjustBalance(1, 'chips', 500, 'patron');
    await chargeTreat(1, 50, 'Çay → u2');
    assert.strictEqual(await topUpTo(1, 'chips', 3000), 2450);
    assert.strictEqual(await topUpTo(1, 'chips', 3000), 0);
    assert.strictEqual((await adjustBalance(1, 'chips', -99999, 'patron')).success, false);
    await adjustBalance(1, 'tournamentChips', 7, 'patron');

    const { items, balance, nextBefore } = await listChipLog(1, 'chips');
    assert.deepStrictEqual(items.map(i => [i.kind, i.amount, i.balance, i.note]), [
        ['refill', 2450, 3000, ''], ['treat', -50, 550, 'Çay → u2'], ['admin', 500, 600, 'patron'], ['start', 0, 100, '']
    ]);
    assert.deepStrictEqual([balance, nextBefore], [3000, null]);
    assert.deepStrictEqual(await brief(1, 'tournamentChips'), [['admin', 7, 7], ['start', 0, 0]]);
});

test('Masadaki kazanç/kayıp aradaki farktan bulunur; oturan oyuncunun canlı bakiyesi sayılır', async () => {
    for (const id of [1, 2]) await addUser(id, 1000);
    const table = openTable(1);
    await sit(table, 1, 400);
    await sit(table, 2, 400);
    assert.deepStrictEqual(await brief(1), [['start', 0, 1000]], 'masaya oturmak çip kaybı değildir');

    table.players[0].chips -= 150; table.players[1].chips += 150; // bir el oynandı
    await persistTable(table);
    assert.deepStrictEqual(await brief(1), [['play', -150, 850], ['start', 0, 1000]]);

    await chargeTreat(1, 50);
    table.players[0].chips += 30; table.players[1].chips -= 30; // henüz DB'ye yazılmadı
    assert.deepStrictEqual(await brief(1), [
        ['play', 30, 830], ['treat', -50, 800], ['play', -150, 850], ['start', 0, 1000]
    ]);
    assert.deepStrictEqual(await brief(2), [['play', 120, 1120], ['start', 0, 1000]]);
});

test('Bakiye yazılamazsa hareket de yazılmaz (ve tersi)', async (t) => {
    await addUser(1, 1000);
    t.mock.method(ChipLog, 'create', () => Promise.reject(new Error('yazılamadı')));
    await assert.rejects(adjustBalance(1, 'chips', 500));
    t.mock.restoreAll();
    assert.strictEqual((await User.findByPk(1)).chips, 1000);
    assert.deepStrictEqual(await brief(1), [['start', 0, 1000]]);
});

test('Sit & Go: giriş, ödül ve iade kaydedilir; masa farkı oluşmaz', async () => {
    const start = async (id) => {
        const table = openTable(id);
        table.name = 'Akşam';
        table.configureSitGo({ entryFee: 200, startingStack: 1500, levelMinutes: 5 });
        for (const user of [1, 2]) await sit(table, user, 200);
        assert.strictEqual((await startTournament(table)).success, true);
        return table;
    };
    for (const id of [1, 2]) await addUser(id, 1000);
    const first = await start(1);
    await finishTournament({ id: first.tournament.id, currency: 'chips', places: [{ id: 1, place: 1, prize: 400 }, { id: 2, place: 2, prize: 0 }] });
    first.destroy(); activeTables.clear();
    const second = await start(2);
    await refundTournament(second.tournament.id);

    assert.deepStrictEqual(await brief(1), [
        ['refund', 200, 1200], ['entry', -200, 1000], ['prize', 400, 1200], ['entry', -200, 800], ['start', 0, 1000]
    ]);
    assert.deepStrictEqual(await brief(2), [['refund', 200, 800], ['entry', -200, 600], ['entry', -200, 800], ['start', 0, 1000]]);
    assert.strictEqual((await listChipLog(1, 'chips')).items[2].note, 'Akşam');
});

test('Başlangıç kaydı bir kez yazılır; sayfalar arasında fark kaybolmaz', async () => {
    await addUser(1, 0);
    await ensureStartRows();
    assert.strictEqual(await ChipLog.count(), 2, 'iki para birimi için birer kayıt');

    for (let i = 0; i < PAGE_SIZE; i++) await adjustBalance(1, 'chips', 1);
    await User.update({ chips: 100 }, { where: { id: 1 } }); // masada kazandı
    for (let i = 0; i < 2; i++) await adjustBalance(1, 'chips', 1);

    const all = [];
    for (let before = null; ;) {
        const page = await listChipLog(1, 'chips', before);
        all.push(...page.items);
        if (!(before = page.nextBefore)) break;
    }
    assert.strictEqual(all.length, PAGE_SIZE + 2 + 1 + 1);
    assert.strictEqual(all.reduce((sum, i) => sum + i.amount, 0), 102, 'hareketlerin toplamı bakiyeyi verir');
    assert.strictEqual(all.filter(i => i.kind === 'play').length, 1);
});

test('Admin listesi herkesi gösterir, başlangıç kayıtlarını göstermez', async () => {
    for (const id of [1, 2]) await addUser(id);
    await adjustBalance(1, 'chips', 5, 'patron');
    await adjustBalance(2, 'tournamentChips', 6, 'patron');
    await User.destroy({ where: { id: 1 } });
    const { items, nextBefore } = await listAllChipLog();
    assert.deepStrictEqual(items.map(i => [i.username, i.currency, i.amount]), [['u2', 'tournamentChips', 6], ['Silinen hesap #1', 'chips', 5]]);
    assert.strictEqual(nextBefore, null);
});

test('Yedek bütün tabloları kapsar', () => {
    assert.deepStrictEqual(MODELS.map(m => m.name).sort(), Object.keys(sequelize.models).sort());
});

test('Yedek boş veritabanına aynen geri yüklenir, dolu veritabanına yazmaz', async () => {
    await addUser(1, 1234);
    await adjustBalance(1, 'chips', 10, 'patron');
    await Hand.create({ tableName: 'm', currency: 'normal', smallBlind: 1, bigBlind: 2, pot: 3, showdown: true, board: '[]', actions: '[]', createdAt: new Date('2026-12-01T10:00:00Z') });
    const backup = JSON.parse(JSON.stringify(await createBackup())); // dosyaya yazılıp okunmuş hali
    assert.strictEqual(await lastBackupAt(), backup.createdAt);
    backup.tables.User[0].username = 'baska';
    await assert.rejects(restoreBackup(backup), /boş değil/);
    assert.strictEqual((await User.findByPk(1)).username, 'u1');
    backup.tables.User[0].username = 'u1';

    await sequelize.truncate();
    await restoreBackup(backup);
    const again = JSON.parse(JSON.stringify(await createBackup()));
    delete backup.tables.SystemState; delete again.tables.SystemState;
    assert.deepStrictEqual(again.tables, backup.tables);
    await assert.rejects(restoreBackup({ kullanici: [] }), /yedeği değil/);
});
