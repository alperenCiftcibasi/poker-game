// 🪑 Masaya oturma / oturma kuyruğuna girme. Tüm kontrol + oturtma kullanıcı kilidi altında
// yapılır; aynı anda iki masaya gönderilen istekler çipi çoğaltamaz.

const User = require('../models/User');
const { activeTables, findSeatedTable, dequeueEverywhere } = require('./tableRegistry');
const { chipCol, withUserLock } = require('./bankroll');

const fail = (message) => ({ success: false, message });

// Dönen: { success, message? } | { success, seated } | { success, queued, position }
// isConnected: DB beklenirken bağlantı koptuysa hayalet koltuk oluşmasın diye sorulur.
function seatOrQueue({ table, user, socketId, buyIn, isConnected = () => true }) {
    return withUserLock(user.id, async () => {
        // B11: buy-in doğrulaması (kasa bakiyesine ve masa min/max'ına göre)
        const dbUser = await User.findByPk(user.id);
        if (!dbUser) return fail('Kullanıcı bulunamadı!');

        // Buradan sonra await YOK: kontroller ile oturtma arasına başka işlem giremez.
        if (!isConnected()) return { success: false };
        if (![...activeTables.values()].includes(table)) return fail('Masa bulunamadı!');

        // Çift tıklama: önceki istek zaten oturttu
        if (table.players.some(p => p.id === user.id)) return { success: true, seated: true };

        // B8: Aynı kullanıcı başka bir masada oturuyorsa çip kopyalamayı engelle
        if (findSeatedTable(user.id, table)) return fail('Zaten başka bir masada oturuyorsunuz.');

        const bank = dbUser[chipCol(table)] || 0;

        // 🏆 Sit & Go kaydı: ücret turnuva başlarken alınır, herkes aynı fişle başlar.
        if (table.isSitGo) {
            if (table.tournamentStatus !== 'registering') return fail('Turnuva başladı; bitince yeniden kayıt açılır.');
            if (bank < table.entryFee) return fail(`Giriş ücreti ${table.entryFee}; bakiyeniz ${bank}.`);
            const registered = table.addPlayer({
                id: user.id, username: user.username, socketId, chips: table.startingStack, bankChips: bank
            });
            if (!registered.success) return fail(registered.message);
            dequeueEverywhere(user.id, table);
            return { success: true, seated: true };
        }

        const amount = Number(buyIn);
        const min = table.minBuyIn > 0 ? table.minBuyIn : 1;
        const max = table.maxBuyIn > 0 ? table.maxBuyIn : bank;
        if (!Number.isInteger(amount) || amount < min || amount > max || amount > bank) {
            return fail(`Geçersiz buy-in. İzin verilen aralık: ${min} - ${Math.min(max, bank)}. Kasanız: ${bank}.`);
        }

        // Başka bir masanın oturma kuyruğunda bekliyorsak, bu masaya karar verince oradan çık.
        dequeueEverywhere(user.id, table);

        // Masaya buyIn kadar çiple otur; kalan kasada tutulur (bankChips).
        // DB zaten toplam bakiyeyi (kasa + masa) tutar; oturmak toplamı değiştirmez, persist gerekmez.
        const seatData = { id: user.id, username: user.username, socketId, chips: amount, bankChips: bank - amount };

        // Boş koltuk varsa oyun devam ediyor olsa bile HEMEN otur (yeni oyuncu 'waiting'
        // gelir, sıradaki elde kart alır). Masa doluysa talebi kuyruğa al; koltuk
        // boşalınca FIFO sırayla otomatik oturtulur.
        if (table.players.length < table.maxPlayers) {
            const joined = table.addPlayer(seatData);
            if (!joined.success) return fail(joined.message);
            table.dequeue(user.id);
            return { success: true, seated: true };
        }
        const queued = table.enqueueJoin(seatData);
        if (!queued.success) return fail(queued.message);
        return { success: true, queued: true, position: queued.position };
    });
}

module.exports = { seatOrQueue };
