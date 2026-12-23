// 💰 Bakiye işlemlerinin TEK adresi. Çip yazan her yol (el sonu kaydı, masadan kalkma,
// ısmarlama, admin çip ekleme, gece yenilemesi) buradan geçer.
//
// Kurallar:
//  1) Oturan oyuncunun gerçek bakiyesi BELLEKTEDİR: kasa + masadaki yığın + bu elde pota
//     koyduğu çip. DB'ye her zaman bu toplam yazılır; el yarıda kalırsa kimse çip kaybetmez.
//  2) Bir kullanıcının bakiye işlemleri kullanıcı kilidiyle SIRAYLA yapılır; aynı anda gelen
//     iki istek birbirinin yazdığını ezemez, iki masaya birden oturamaz.

const User = require('../models/User');
const { activeTables, findSeatedTable } = require('./tableRegistry');

// Masanın para birimi hangi DB sütununa yazılır: turnuva masası → tournamentChips, aksi → chips.
const chipCol = (table) => (table && table.type === 'tournament') ? 'tournamentChips' : 'chips';

// Oturan oyuncunun toplam bakiyesi. totalInvested yalnız el sürerken > 0'dır (endGame sıfırlar).
const seatBalance = (p) => (p.bankChips || 0) + p.chips + (p.totalInvested || 0);

// --- Kullanıcı kilidi ---
const locks = new Map(); // String(userId) -> kuyruğun son promise'i

// fn'i, aynı kullanıcının önceki işlemleri bitince çalıştırır.
// DİKKAT: fn içinden tekrar withUserLock beklemek kilitlenmeye yol açar.
function withUserLock(userId, fn) {
    const key = String(userId);
    const previous = locks.get(key) || Promise.resolve();
    const run = previous.then(() => fn());
    const tail = run.then(() => {}, () => {});
    locks.set(key, tail);
    tail.then(() => { if (locks.get(key) === tail) locks.delete(key); });
    return run;
}

// Kısa DB kesintilerinde kaydı kaybetmemek için birkaç kez dener.
const RETRY_DELAYS_MS = [500, 2000];
async function writeBalance(userId, col, getValue) {
    for (let attempt = 0; ; attempt++) {
        try {
            await User.update({ [col]: getValue() }, { where: { id: userId } });
            return;
        } catch (error) {
            if (attempt >= RETRY_DELAYS_MS.length) throw error;
            await new Promise(resolve => setTimeout(resolve, RETRY_DELAYS_MS[attempt]));
        }
    }
}

// Bir koltuğun güncel bakiyesini DB'ye yazar. Hata fırlatmaz (loglar).
function persistSeat(table, player) {
    const col = chipCol(table);
    return withUserLock(player.id, () => writeBalance(player.id, col, () => seatBalance(player)))
        .catch(error => console.error(`Bakiye kaydedilemedi (kullanıcı ${player.id}, ${col}=${seatBalance(player)}):`, error));
}

function persistTable(table) {
    return Promise.all(table.players.map(player => persistSeat(table, player)));
}

// Kullanıcının bu para birimiyle OTURDUĞU koltuk (yoksa null)
function findSeat(userId, col) {
    const table = findSeatedTable(userId);
    if (!table || chipCol(table) !== col) return null;
    return { table, player: table.players.find(p => p.id === userId) };
}

// Kullanıcının bu para birimiyle beklediği oturma kuyruğu kaydı (yoksa null)
function findQueueEntry(userId, col) {
    for (const table of activeTables.values()) {
        if (chipCol(table) !== col) continue;
        const entry = table.joinQueue.find(q => q.id === userId);
        if (entry) return entry;
    }
    return null;
}

// Kilit ALTINDA çağrılır. Bakiyeyi delta kadar değiştirir.
async function applyDelta(userId, col, delta) {
    const seat = findSeat(userId, col);
    if (seat) {
        const { player } = seat;
        const bank = player.bankChips || 0;
        // Masadaki yığına dışarıdan dokunulmaz; eksiltme yalnız kasadan yapılır.
        if (bank + delta < 0) {
            return { success: false, message: `Oyuncu şu an masada; kasasından en fazla ${bank} çip düşülebilir.` };
        }
        player.bankChips = bank + delta;
        try {
            await writeBalance(userId, col, () => seatBalance(player));
        } catch (error) {
            player.bankChips -= delta;
            throw error;
        }
        return { success: true, balance: seatBalance(player) };
    }

    const user = await User.findByPk(userId);
    if (!user) return { success: false, notFound: true, message: 'Kullanıcı bulunamadı.' };
    const balance = (user[col] || 0) + delta;
    if (balance < 0) return { success: false, message: 'Çip miktarı negatif olamaz.' };

    const queued = findQueueEntry(userId, col);
    if (queued && queued.bankChips + delta < 0) {
        return { success: false, message: `Oyuncu oturma sırasında; kasasından en fazla ${queued.bankChips} çip düşülebilir.` };
    }

    await writeBalance(userId, col, () => balance);

    // Kuyruktaki kayıt bakiyenin kopyasını taşır → onu da güncelle. Yazma sürerken
    // sırası gelip oturtulduysa aynı farkı koltuğuna uygula.
    const holder = findSeat(userId, col)?.player || findQueueEntry(userId, col);
    if (holder) holder.bankChips = (holder.bankChips || 0) + delta;
    return { success: true, balance };
}

// Bakiyeye ekle/çıkar (admin). Oyuncu masadaysa kasasına işlenir, sonraki kayıtta ezilmez.
function adjustBalance(userId, col, delta) {
    return withUserLock(userId, () => applyDelta(userId, col, delta));
}

// Bakiye min'in altındaysa min'e tamamlar. Eklenen miktarı döndürür.
function topUpTo(userId, col, min) {
    return withUserLock(userId, async () => {
        const seat = findSeat(userId, col);
        const current = seat
            ? seatBalance(seat.player)
            : (await User.findByPk(userId))?.[col];
        if (current == null || current >= min) return 0;
        const result = await applyDelta(userId, col, min - current);
        return result.success ? min - current : 0;
    });
}

// 🍵 Ismarlama bedeli: HER ZAMAN normal çip. Normal masada oturan önce kasasından,
// yetmezse yığınından öder; diğerleri doğrudan bakiyesinden.
function chargeTreat(userId, cost) {
    return withUserLock(userId, async () => {
        const insufficient = { success: false, message: `Ismarlamak için ${cost} çip gerekiyor; bakiyeniz yetersiz.` };
        const seat = findSeat(userId, 'chips');
        if (!seat) {
            const result = await applyDelta(userId, 'chips', -cost);
            return result.success ? result : insufficient;
        }

        const { table, player } = seat;
        const bank = player.bankChips || 0;
        if (bank + player.chips < cost) return insufficient;
        const fromStack = Math.max(0, cost - bank);
        // El sürerken yığını 0'a indirme: 0-çipli ama hâlâ 'oynuyor' durumu motoru
        // şaşırtabilir. Masa boştayken tüm parasını harcayabilir (taban 0).
        const idle = ['waiting', 'finished', 'showdown'].includes(table.gameState);
        if (player.chips - fromStack < (idle ? 0 : 1)) {
            return { success: false, message: 'El sürerken ısmarlama bedeli masadaki yığını sıfırlar; el bitince tekrar deneyin.' };
        }
        player.bankChips = bank - (cost - fromStack);
        player.chips -= fromStack;
        await writeBalance(userId, 'chips', () => seatBalance(player))
            .catch(error => console.error(`Ismarlama kaydedilemedi (kullanıcı ${userId}):`, error)); // el sonunda yeniden yazılır
        return { success: true, table };
    });
}

module.exports = { chipCol, seatBalance, withUserLock, persistSeat, persistTable, adjustBalance, topUpTo, chargeTreat };
