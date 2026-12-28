const { test } = require('node:test');
const assert = require('node:assert');
const PokerTable = require('../game/PokerTable');
const { SHOW_MUCK_DURATION, NEXT_HAND_DELAY, MAX_IDLE_DURATION, TIME_BANK_USES, TIME_BANK_DURATION } = PokerTable;
const { MockDeck, cards } = require('./mockDeck');

// Oynanış paketi: çip ekleme, mola, el sonucu, el sırasında oylama.

const DEAL_3P = cards('As', 'Ad', 'Ks', 'Kd', 'Qs', 'Qd', '2h', '7c', '9d', '3s', '5c');
const DEAL_2P = cards('As', 'Ad', 'Ks', 'Kd', '2h', '7c', '9d', '3s', '5c');

function makeTable(t, seats, deal = seats.length === 2 ? DEAL_2P : DEAL_3P) {
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
    const table = new PokerTable(1, 6, 10, 20, null, { createDeck: () => new MockDeck(deal) });
    seats.forEach(([chips, bankChips = 0], i) =>
        table.addPlayer({ id: i + 1, username: `p${i + 1}`, socketId: `s${i + 1}`, chips, bankChips }));
    return table;
}
const total = (table) => table.players.reduce((s, p) => s + p.chips + p.bankChips, 0) + table.pot;
const nextHand = (t) => { t.mock.timers.tick(SHOW_MUCK_DURATION); t.mock.timers.tick(NEXT_HAND_DELAY); };
const runout = (t) => { for (let i = 0; i < 3; i++) t.mock.timers.tick(5000); };

// --- Çip ekleme ---

test('Çip ekleme: el dışında hemen, sınırlar içinde', (t) => {
    const table = makeTable(t, [[500, 1000], [500]]);
    table.maxBuyIn = 1000;
    for (const bad of [-1, 1.5, NaN, '100', undefined, 1001, 501]) {
        assert.strictEqual(table.topUp(1, bad).success, false, `miktar=${bad}`);
    }
    assert.strictEqual(table.topUp(9, 100).success, false, 'oturmayan ekleyemez');
    assert.deepStrictEqual(table.topUp(1, 500), { success: true });
    assert.deepStrictEqual([table.players[0].chips, table.players[0].bankChips], [1000, 500]);
});

test('Çip ekleme: elin içindeyken yığın değişmez, el bitince uygulanır', (t) => {
    const table = makeTable(t, [[500, 1000], [500, 300]]);
    const before = total(table);
    table.startGame();
    assert.strictEqual(table.topUp(1, 400).pending, true);
    assert.strictEqual(table.players[0].chips, 490, 'el sürerken yalnız blind düşer');
    table.topUp(2, 300);
    table.topUp(2, 0); // iptal

    table.handleAction(1, 'fold');
    assert.deepStrictEqual(table.players.map(p => p.chips), [890, 510]);
    assert.strictEqual(total(table), before);
});

test('Çip ekleme: el sonunda masa üst sınırına kırpılır', (t) => {
    const table = makeTable(t, [[500], [500, 1000]]);
    table.maxBuyIn = 600;
    table.startGame();
    table.topUp(2, 120); // yığın 480 iken sınır içinde
    table.handleAction(1, 'fold'); // p2 yığını 510 olur
    assert.deepStrictEqual([table.players[1].chips, table.players[1].bankChips], [600, 910]);
});

test('Çipi biten: kasası varsa koltukta kalır ve çip ekleyip döner, yoksa kalkar', (t) => {
    const table = makeTable(t, [[1000], [200, 500], [200]]);
    table.startGame();
    table.handleAction(1, 'raise', 200);
    table.handleAction(2, 'call');
    table.handleAction(3, 'call');
    runout(t);
    assert.strictEqual(table.gameState, 'finished');
    nextHand(t);
    assert.deepStrictEqual(table.players.map(p => p.id), [1, 2]);
    assert.strictEqual(table.gameState, 'waiting', 'tek oynayabilen kaldı');

    assert.strictEqual(table.topUp(2, 300).success, true);
    assert.strictEqual(table.startGame().success, true);
});

test('Çipi biten: sırada bekleyen varsa koltuğu ona bırakır', (t) => {
    const table = makeTable(t, [[1000], [200, 500]]);
    table.enqueueJoin({ id: 9, username: 'p9', socketId: 's9', chips: 400 });
    table.startGame();
    table.handleAction(1, 'raise', 200);
    table.handleAction(2, 'call');
    runout(t);
    nextHand(t);
    assert.deepStrictEqual(table.players.map(p => p.id), [1, 9]);
});

// --- Mola ---

test('Mola: süren el oynanır, sıradaki elde kart ve blind yok, dönünce kart alır', (t) => {
    const table = makeTable(t, [[1000], [1000], [1000]]);
    table.startGame();
    table.setSitOut(1, true);
    assert.strictEqual(table.handleAction(1, 'fold').success, true, 'elini bitirir');
    table.handleAction(2, 'fold');
    nextHand(t);

    assert.strictEqual(table.gameState, 'pre-flop');
    assert.strictEqual(table.players[0].status, 'sitting-out');
    assert.strictEqual(table.players[0].cards.length, 0);
    assert.strictEqual(table.players[0].chips, 1000);
    assert.strictEqual(table.getPublicState().players[0].sitOut, true);

    table.setSitOut(1, false);
    table.handleAction(table.players[table.currentTurnIndex].id, 'fold');
    nextHand(t);
    assert.strictEqual(table.players[0].status, 'playing');
});

test('Mola: oynayabilen 2 kişi kalmazsa masa bekler', (t) => {
    const table = makeTable(t, [[1000], [1000]]);
    table.setSitOut(1, true);
    assert.strictEqual(table.startGame().success, false);
    table.setSitOut(1, false);
    assert.strictEqual(table.startGame().success, true);
});

test('Mola: süre dolunca koltuk boşalır, dönen oyuncu etkilenmez', (t) => {
    const table = makeTable(t, [[1000], [1000]]);
    table.setSitOut(1, true);
    table.setSitOut(2, true);
    t.mock.timers.tick(MAX_IDLE_DURATION / 2);
    table.setSitOut(2, false);
    t.mock.timers.tick(MAX_IDLE_DURATION / 2);
    assert.deepStrictEqual(table.players.map(p => p.id), [2]);
});

// --- El sonucu ---

test('Sonuç: fold ile kazançta karşılanmayan bahis sayılmaz', (t) => {
    const table = makeTable(t, [[1000], [1000]]);
    table.startGame();
    table.handleAction(1, 'raise', 500);
    table.handleAction(2, 'fold');
    assert.deepStrictEqual(table.getPublicState().results, [{ id: 1, username: 'p1', amount: 40, hand: '' }]);
    assert.strictEqual(table.players[0].chips, 1020);
});

test('Sonuç: showdown kazancı ve eli yazılır, iade kazanç sayılmaz', (t) => {
    const table = makeTable(t, [[300], [1000]]);
    table.startGame();
    table.handleAction(1, 'call');
    table.handleAction(2, 'raise', 1000);
    table.handleAction(1, 'call');
    runout(t);
    const { results } = table.getPublicState();
    assert.strictEqual(results.length, 1);
    assert.strictEqual(results[0].amount, 600);
    assert.match(results[0].hand, /Pair/);
    assert.deepStrictEqual(table.players.map(p => p.chips), [600, 700]);
});

test('Sonuç: rakipsiz yan potu kazananın gizli eli açıklanmaz', (t) => {
    // p1 (AA) kısa yığın ana potu alır; p2 bahse devam eder, p3 yan potta fold eder
    const table = makeTable(t, [[100], [1000], [1000]]);
    table.startGame();
    table.handleAction(1, 'raise', 100);
    table.handleAction(2, 'raise', 300);
    table.handleAction(3, 'call');
    table.handleAction(2, 'raise', 200);
    table.handleAction(3, 'fold');
    runout(t);
    const { results } = table.getPublicState();
    assert.deepStrictEqual(results.map(r => [r.id, r.amount]), [[2, 400], [1, 300]]);
    assert.strictEqual(results[0].hand, '');
    assert.strictEqual(table.players.reduce((s, p) => s + p.chips, 0), 2100);
});

// --- El sırasında oylama ---

test('El sırasında kabul edilen blind sıradaki elde uygulanır, oylama ele takılmaz', (t) => {
    const table = makeTable(t, [[1000], [1000], [1000]]);
    table.startGame();
    assert.strictEqual(table.proposeSettingChange(1, 'bigBlind', 50).success, true);
    table.handleAction(1, 'fold');
    table.handleAction(2, 'fold');
    nextHand(t);
    assert.ok(table.activeProposal, 'yeni el oylamayı iptal etmemeli');

    assert.strictEqual(table.voteOnProposal(2, 'accept').deferred, true);
    assert.strictEqual(table.bigBlind, 20, 'süren el eski blind ile biter');
    assert.strictEqual(table.proposeSettingChange(1, 'smallBlind', 45).success, true, 'bekleyen BB\'ye göre doğrulanır');
    table.expireProposal();

    table.handleAction(table.players[table.currentTurnIndex].id, 'fold');
    table.handleAction(table.players[table.currentTurnIndex].id, 'fold');
    nextHand(t);
    assert.strictEqual(table.bigBlind, 50);
    assert.strictEqual(table.players[table.bbIndex].currentBet, 50);
});

test('Öneren oyuncu eller arasında masadan düşerse oylama iptal olur', (t) => {
    const table = makeTable(t, [[1000], [1000], [1000]]);
    table.startGame();
    table.proposeSettingChange(1, 'bigBlind', 50);
    table.markDisconnected(1);
    table.handleAction(1, 'fold');
    table.handleAction(2, 'fold');
    nextHand(t);
    assert.strictEqual(table.activeProposal, null);
});

// --- Ek süre ---

test('Ek süre: yalnız sırası gelen kullanır, süre uzar, dolunca yine otomatik oynanır', (t) => {
    const table = makeTable(t, [[500], [500], [500]]);
    assert.strictEqual(table.useTimeBank(1).success, false, 'el yokken kullanılamaz');
    table.startGame();
    assert.strictEqual(table.useTimeBank(2).success, false, 'sırası olmayan kullanamaz');

    t.mock.timers.tick(20000); // 30 sn'nin 20'si geçti
    const end = table.turnEndTime;
    assert.deepStrictEqual(table.useTimeBank(1), { success: true });
    assert.strictEqual(table.turnEndTime, end + TIME_BANK_DURATION);
    const state = table.getPublicState();
    assert.deepStrictEqual([state.turnDuration, state.players[0].timeBank], [30000 + TIME_BANK_DURATION, TIME_BANK_USES - 1]);

    t.mock.timers.tick(10000 + TIME_BANK_DURATION - 1);
    assert.strictEqual(table.currentTurnIndex, 0, 'eski zamanlayıcı çalışmaz');
    t.mock.timers.tick(1);
    assert.strictEqual(table.players[0].status, 'folded');
    assert.strictEqual(table.getPublicState().turnDuration, 30000, 'sonraki oyuncu normal süreyle başlar');
});

test('Ek süre hakkı sınırlıdır ve yeni elde yenilenmez', (t) => {
    const table = makeTable(t, [[500], [500]]);
    table.startGame();
    for (let i = 0; i < TIME_BANK_USES; i++) assert.strictEqual(table.useTimeBank(1).success, true);
    assert.strictEqual(table.useTimeBank(1).success, false);
    table.handleAction(1, 'fold');
    nextHand(t);
    assert.strictEqual(table.players[0].timeBank, 0);
    assert.strictEqual(table.players[1].timeBank, TIME_BANK_USES);
});
