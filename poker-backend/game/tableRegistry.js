// Aktif masaların merkezi kaydı. server.js ve route'lar aynı Map'e erişir.
// Kimlik (identity) = user id; bir kullanıcı aynı anda yalnızca TEK masada oturabilir.

const activeTables = new Map(); // tableKey(id) -> PokerTable
const loadingTables = new Map(); // tableKey(id) -> yüklenmekte olan masanın promise'i

// Masa id'si istemciden string de sayı da gelebilir ("5", 5, "05"). Hepsi aynı anahtara
// iner; aksi halde aynı masanın iki ayrı kopyası oluşurdu. Geçersizse null.
function tableKey(tableId) {
    if (typeof tableId !== 'string' && typeof tableId !== 'number') return null;
    const n = Number(tableId);
    return Number.isInteger(n) && n > 0 ? String(n) : null;
}

function getTable(tableId) {
    return activeTables.get(tableKey(tableId)) || null;
}

// Masa bellekte yoksa load(key) ile BİR KEZ yükler; aynı anda gelen istekler aynı masayı alır.
async function getOrLoadTable(tableId, load) {
    const key = tableKey(tableId);
    if (!key) return null;
    if (activeTables.has(key)) return activeTables.get(key);
    if (!loadingTables.has(key)) {
        const loading = (async () => {
            const table = await load(key);
            if (table) activeTables.set(key, table);
            return table || null;
        })().finally(() => loadingTables.delete(key));
        loadingTables.set(key, loading);
    }
    return loadingTables.get(key);
}

// Verilen kullanıcının OTURDUĞU (izleyici değil) başka bir masayı bul.
// exceptTable: taranırken hariç tutulacak masa (genellikle oturulmak istenen masa).
function findSeatedTable(userId, exceptTable = null) {
    for (const table of activeTables.values()) {
        if (table === exceptTable) continue;
        if (table.players.some(p => p.id === userId)) return table;
    }
    return null;
}

// Kullanıcıyı, verilen masa hariç TÜM masaların oturma kuyruklarından çıkarır.
// (Bir kullanıcı aynı anda yalnızca tek bir masada oturabildiği/sıraya girebildiği için,
//  bir masaya oturunca/sıraya girince diğer masalardaki bekleyişi iptal edilir.)
function dequeueEverywhere(userId, exceptTable = null) {
    for (const table of activeTables.values()) {
        if (table === exceptTable) continue;
        if (typeof table.dequeue === 'function') table.dequeue(userId);
    }
}

module.exports = { activeTables, tableKey, getTable, getOrLoadTable, findSeatedTable, dequeueEverywhere };
