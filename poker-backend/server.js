require('dotenv').config();
const express = require('express');
const http = require('http');
const path = require('path');
const fs = require('fs');
const { Server } = require('socket.io');
const cors = require('cors');

// B15: JWT_SECRET olmadan sunucu güvenli çalışamaz — boot'ta durdur.
if (!process.env.JWT_SECRET) {
    console.error('❌ JWT_SECRET tanımlı değil. Sunucu başlatılamıyor. .env dosyanıza güçlü bir JWT_SECRET ekleyin.');
    process.exit(1);
}

// CORS için izin verilen origin(ler). Varsayılan tüm originlere açık (LAN/dev için pratik).
// '*' tüm originlere izin verir. Birden çok origin virgülle ayrılarak verilebilir
// (ör. Vercel prod domain + preview): CORS_ORIGIN=https://a.vercel.app,https://b.vercel.app
const rawCorsOrigin = process.env.CORS_ORIGIN || '*';
const CORS_ORIGIN = rawCorsOrigin === '*'
    ? '*'
    : rawCorsOrigin.split(',').map(o => o.trim()).filter(Boolean);

const { connectDB, isDbReady, pingDB } = require('./config/db');
const startCronJobs = require('./cron/chipReset');
const authRoutes = require('./routes/auth');
const tableRoutes = require('./routes/table');
const adminRoutes = require('./routes/admin');
const statsRoutes = require('./routes/stats');
const PokerTable = require('./game/PokerTable');
const { activeTables, getTable, getOrLoadTable, findSeatedTable } = require('./game/tableRegistry');
const { buildLobbyList } = require('./game/lobbyList');
const { chipCol, persistSeat, persistTable, chargeTreat, withUserLock } = require('./game/bankroll');
const { seatOrQueue } = require('./game/seating');
const { recordHand } = require('./game/handHistory');
const { awardBadges } = require('./game/badges');
const { ensureStartRows } = require('./game/chipLog');
const { startTournament, finishTournament, recoverTournaments } = require('./game/tournamentStore');
const safeOn = require('./game/safeOn');
const { resolveSession, userRoom } = require('./middleware/session');

// Son güvenlik ağı: gözden kaçan bir promise hatası (ör. anlık DB kesintisi) süreci
// kapatıp bellekteki masaları silmesin; logla ve devam et.
process.on('unhandledRejection', (error) => {
    console.error('Yakalanmayan promise hatası:', error);
});

const app = express();
app.use(cors({ origin: CORS_ORIGIN }));
// Limit 100kb varsayılanından yükseltildi: profil fotoğrafı base64 data URL'i
// (istemcide küçültülmüş) bu gövdeyle gelir. Sunucu tarafı asıl sınır avatar route'unda.
app.use(express.json({ limit: '600kb' }));
// 🛠️ Veritabanı hazır olana kadar API "bakımda" yanıtı verir (soket için bkz. io.use)
const MAINTENANCE_MESSAGE = 'Sunucu bakımda veya yeni açılıyor. Lütfen birazdan tekrar deneyin.';
app.use('/api', (req, res, next) => {
    if (isDbReady()) return next();
    res.status(503).json({ message: MAINTENANCE_MESSAGE, maintenance: true });
});
app.use('/api/auth', authRoutes);
app.use('/api/tables', tableRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/stats', statsRoutes);

// 🩺 Sağlık kontrolü / keep-alive endpoint'i. Render free tier ~15dk boştan sonra
// uyur; UptimeRobot/cron-job.org bu route'a periyodik istek atarak instance'ı
// uyanık tutar (soğuk başlangıcı ve RAM'deki oyun durumunun sıfırlanmasını önler).
// SPA fallback'ten ÖNCE tanımlanır ki index.html ile gölgelenmesin.
app.get('/healthz', (req, res) => {
    res.status(200).json({ status: 'ok', uptime: process.uptime() });
});

// 🩺 Veritabanı dahil kontrol: UptimeRobot bunu yoklar. Hem Render'ı hem (ücretsiz planda az
// kullanılınca duraklatılan) Supabase'i uyanık tutar, veritabanı giderse 503 döner.
// /healthz bilerek DB'ye bakmaz: Render onu sağlık kontrolü olarak kullanırsa kısa bir DB
// kesintisi sunucuyu yeniden başlatıp bellekteki oyunları silmesin.
app.get('/healthz/db', async (req, res) => {
    const ok = await pingDB();
    res.status(ok ? 200 : 503).json({ status: ok ? 'ok' : 'db-unavailable' });
});

// 🌐 PRODUCTION BUILD SERVİSİ: frontend derlenmişse tek porttan servis et.
// Express 5'te `app.get('*')` geçersiz olduğundan SPA fallback API route'larından
// SONRA app.use() ile kaydedilir; /api istekleri bu fallback'e düşmez.
const buildPath = path.join(__dirname, '../poker-frontend/build');
if (fs.existsSync(path.join(buildPath, 'index.html'))) {
    app.use(express.static(buildPath));
    app.use((req, res, next) => {
        if (req.method === 'GET' && !req.path.startsWith('/api')) {
            return res.sendFile(path.join(buildPath, 'index.html'));
        }
        next();
    });
    console.log('✅ Frontend build bulundu — tek porttan servis ediliyor.');
}

// Çip yenilemesi DB'ye ihtiyaç duyar; bağlantı hazır olunca başlat.
const bootTime = new Date();
connectDB()
    .catch(error => {
        console.error('❌ Veritabanı hazırlanamadı:', error);
        process.exit(1);
    })
    .then(() => ensureStartRows().catch(error => console.error('Çip kaydı başlangıcı yazılamadı:', error)))
    .then(() => recoverTournaments(bootTime).catch(error => console.error('Turnuva iadesi başarısız:', error)))
    .then(startCronJobs);

const server = http.createServer(app);
const io = new Server(server, { cors: { origin: CORS_ORIGIN, methods: ["GET", "POST"] } });

// HTTP route'lar (ör. masa silme) io'ya req.app.get('io') ile erişir.
app.set('io', io);

// Hızlı emojiler: poker-frontend/src/reactions.js ile aynı liste
const REACTIONS = ['👍', '👏', '😂', '😮', '😭', '😡', '🔥', '🍀'];

// 🍵🥛 Ismarlanabilir öğeler ve normal çip bedelleri (frontend src/treats.js ile uyumlu).
// Turnuva masasında oturulsa bile bedel HER ZAMAN normal çip (User.chips) ile ödenir;
// turnuva çipine dokunulmaz.
const TREAT_COSTS = { tea: 50, ayran: 50 };
const TREAT_NAMES = { tea: 'Çay', ayran: 'Ayran' };

// Yalnız oyuncunun kendisine: kasasındaki çip ve bekleyen çip eklemesi (herkese açık state'te yok).
function emitSeatInfo(io, player) {
    io.to(player.socketId).emit('seatInfo', { bankChips: player.bankChips || 0, pendingTopUp: player.pendingTopUp || 0 });
}

function broadcastTableUpdate(io, table) {
    const roomName = `table_${table.id}`;
    io.to(roomName).emit('tableUpdated', table.getPublicState());
    table.players.forEach(player => {
        emitSeatInfo(io, player);
        if (player.status === 'playing' || player.status === 'all-in') {
            const handInfo = table.evaluatePlayerHand(player);
            if (handInfo) io.to(player.socketId).emit('handRankUpdate', { rank: handInfo.rank, comboCards: handInfo.comboCards });
        }
    });
}

// 📌 YARDIMCI FONKSİYON: Masa Oluşturma ve Otomatik Kart Dağıtma
function getOrCreateTable(tableId) {
    return getOrLoadTable(tableId, async (key) => {
        const dbTable = await require('./models/Table').findByPk(Number(key));
        if (!dbTable) return null;

        const pokerTable = new PokerTable(key, dbTable.maxPlayers, dbTable.smallBlind, dbTable.bigBlind, (event) => {
            const t = getTable(key);
            if(t) {
                // EĞER OYUN OTOMATİK BAŞLADIYSA KARTLARI DAĞIT
                if (event === 'newHand') {
                    t.players.forEach(p => {
                        io.to(p.socketId).emit('receiveCards', { cards: p.cards });
                    });
                    console.log(`Masa ${key} OTOMATİK olarak yeni tura başladı!`);
                }
                broadcastTableUpdate(io, t);
                // B19: timer-fold / runout / otomatik-restart ile biten ellerde çipleri persist et
                if (t.gameState === 'finished') persistTable(t);
            }
        });

        pokerTable.minBuyIn = dbTable.minBuyIn || 0;
        pokerTable.maxBuyIn = dbTable.maxBuyIn || 0;
        pokerTable.type = dbTable.type || 'normal';
        pokerTable.name = dbTable.name;
        if (dbTable.format === 'sitgo') {
            pokerTable.configureSitGo({
                entryFee: dbTable.minBuyIn, startingStack: dbTable.startingStack, levelMinutes: dbTable.levelMinutes
            });
            pokerTable.onTournamentEvent = (event) => {
                io.to(`table_${key}`).emit('tournamentEvent', event);
                if (event.type === 'finished') {
                    finishTournament({ id: event.id, currency: chipCol(pokerTable), places: event.places })
                        .then(() => awardBadges(event.places).then(announceBadges)
                            .catch(error => console.error(`Turnuva #${event.id} rozetleri yazılamadı:`, error)))
                        .catch(error => console.error(`Turnuva #${event.id} ödülleri yazılamadı (açılışta iade edilecek):`, error));
                }
            };
        }
        // 🎖️ Yeni rozetleri masadaki herkese duyur
        const announceBadges = (earned) => {
            if (earned.length > 0) io.to(`table_${key}`).emit('badgesEarned', earned);
        };
        pokerTable.onHandRecorded = (record) => recordHand(pokerTable, record).then(announceBadges);
        return pokerTable;
    });
}

// Kartları dağıt ve masayı yayınla (elle başlatılan el / turnuva)
function announceNewHand(table) {
    table.players.forEach(player => {
        io.to(player.socketId).emit('receiveCards', { cards: player.cards });
    });
    broadcastTableUpdate(io, table);
}

async function launchTournament(table) {
    const result = await startTournament(table);
    if (result.success) {
        io.to(`table_${table.id}`).emit('tournamentEvent', { type: 'started', prizePool: table.tournament.prizePool });
        announceNewHand(table);
    } else {
        broadcastTableUpdate(io, table);
    }
    return result;
}

// İstemci bunu alınca oturumu silmez, kendiliğinden yeniden dener
const maintenanceError = () => Object.assign(new Error(MAINTENANCE_MESSAGE), { data: { maintenance: true } });

io.use(async (socket, next) => {
    if (!isDbReady()) return next(maintenanceError());
    const { token } = socket.handshake.auth;
    if (!token) return next(new Error('Token bulunamadı!'));
    try {
        socket.user = await resolveSession(token);
    } catch (error) {
        console.error('Soket oturumu doğrulanamadı:', error.message);
        return next(maintenanceError());
    }
    next(socket.user ? undefined : new Error('Geçersiz token!'));
});

io.on('connection', (socket) => {
    socket.join(userRoom(socket.user.id));
    // Tüm olaylar safeOn üzerinden dinlenir: bir handler'daki hata sunucuyu düşürmez.
    const on = (event, handler) => safeOn(socket, event, handler);

// 🏛️ LOBİ MASA LİSTESİ
// Lobi bunu 5 sn'de bir çağırıyor. HTTP yerine socket'ten gitmesinin sebebi tünelin
// (ngrok) aylık HTTP istek kotası — kurulu bir WebSocket içindeki mesajlar sayılmıyor.
    on('getLobbyTables', async (cb) => {
        if (typeof cb !== 'function') return;
        try {
            cb({ tables: await buildLobbyList() });
        } catch (error) {
            console.error('Lobi Listeleme Hatası:', error);
            cb({ error: 'Masalar yüklenemedi.' });
        }
    });

// 👁️ MASAYI GÖRÜNTÜLEME (VE YENİDEN BAŞLANMA KONTROLÜ)
    on('viewTable', async (tableId) => {
        // Faz 5: Farklı bir masaya geçildiyse önceki odadan ayrıl (bayat broadcast'leri engelle)
        if (socket.tableId && String(socket.tableId) !== String(tableId)) {
            socket.leave(`table_${socket.tableId}`);
        }

        const table = await getOrCreateTable(tableId);
        if (!table) return socket.emit('error', 'Masa bulunamadı!');
        if (!socket.connected) return; // yüklenirken bağlantı koptu: ölü soketi koltuğa yazma

        // 🛠️ DÜZELTME: Eğer oyuncu zaten masadaysa (sayfa yenilediyse),
        // yeni Socket ID'sini masaya kaydet ve gizli kartlarını ona hemen geri yolla!
        const existingPlayer = table.players.find(p => p.id === socket.user.id);
        let didReconnect = false;
        if (existingPlayer) {
            existingPlayer.socketId = socket.id; // Yeni bağlantı ID'sini güncelle
            if (existingPlayer.disconnected) {
                table.markReconnected(socket.user.id); // gri koltuğu geri getir
                didReconnect = true;
            }
            if (existingPlayer.cards && existingPlayer.cards.length > 0) {
                socket.emit('receiveCards', { cards: existingPlayer.cards });
                // Faz 5: el ortasında yenilemede el sıralaması da geri gelsin
                const handInfo = table.evaluatePlayerHand(existingPlayer);
                if (handInfo) socket.emit('handRankUpdate', { rank: handInfo.rank, comboCards: handInfo.comboCards });
            }
        }

        // Oturma kuyruğunda bekliyorsak, yeni bağlantı ID'sini kuyruk kaydına da yaz
        // (sıra gelip oturtulunca gizli kartlar doğru sokete gitsin).
        const queuedEntry = table.joinQueue.find(q => q.id === socket.user.id);
        if (queuedEntry) queuedEntry.socketId = socket.id;

        socket.join(`table_${table.id}`);
        socket.tableId = table.id;
        socket.emit('tableUpdated', table.getPublicState());
        if (existingPlayer) emitSeatInfo(io, existingPlayer);
        // Masaya özel sohbet geçmişini yeni katılan sokete gönder
        socket.emit('chatHistory', table.chatHistory);
        // Yeniden bağlandıysa diğer oyuncular da koltuğun aktifleştiğini görsün
        if (didReconnect) broadcastTableUpdate(io, table);
    });

    // 💬 MASA SOHBETİ (masayı görüntüleyen herkes yazabilir — oturan + izleyici)
    on('chatMessage', ({ tableId, text } = {}) => {
        const table = getTable(tableId);
        if (!table) return;
        // Sadece o masayı görüntüleyen kullanıcı o masaya yazabilir
        if (String(socket.tableId) !== String(tableId)) return;
        // Basit spam koruması: mesajlar arası minimum aralık
        const now = Date.now();
        if (socket.lastChatAt && now - socket.lastChatAt < 400) return;
        socket.lastChatAt = now;

        const entry = table.addChatMessage(socket.user, text);
        if (!entry) return;
        io.to(`table_${table.id}`).emit('chatMessage', entry);
    });

    // 😀 Hızlı emoji: gönderenin koltuğunun üstünde birkaç saniye görünür (kaydedilmez).
    on('sendReaction', ({ tableId, emoji } = {}) => {
        if (!REACTIONS.includes(emoji)) return;
        const table = getTable(tableId);
        if (!table || String(socket.tableId) !== String(tableId)) return;
        if (!table.players.some(p => p.id === socket.user.id && !p.left)) return; // izleyicinin koltuğu yok
        const now = Date.now();
        if (socket.lastReactionAt && now - socket.lastReactionAt < 1000) return;
        socket.lastReactionAt = now;
        io.to(`table_${table.id}`).emit('reaction', { id: `${now}-${socket.user.id}`, userId: socket.user.id, emoji });
    });

    // 🍵 ISMARLAMA: masada oturan bir oyuncuya (ya da kendine) çay/ayran gönder.
    // Bedel = TREAT_COSTS[item] normal çip, GÖNDERENİN bakiyesinden düşülür.
    // Tahsilat (kasa → yığın → DB önceliği) game/bankroll.js chargeTreat içinde.
    on('sendTea', async ({ tableId, toUserId, item = 'tea' } = {}) => {
        if (!Object.hasOwn(TREAT_COSTS, item)) return; // bilinmeyen öğe
        const cost = TREAT_COSTS[item];
        const table = getTable(tableId);
        if (!table) return;
        // Yalnız bu masayı görüntüleyen kullanıcı buraya çay gönderebilir.
        if (String(socket.tableId) !== String(tableId)) return;

        // Hedef bu masada OTURAN (ayrılmamış) bir oyuncu olmalı — kendisi dâhil.
        const target = table.players.find(p => p.id === toUserId && !p.left);
        if (!target) return socket.emit('error', 'Çay gönderilecek oyuncu masada değil.');

        // Basit spam koruması: art arda çip erimesini önler.
        const now = Date.now();
        if (socket.lastTeaAt && now - socket.lastTeaAt < 1500) return;

        socket.lastTeaAt = now;

        const charge = await chargeTreat(socket.user.id, cost, `${TREAT_NAMES[item]} → ${target.id === socket.user.id ? 'kendine' : target.username}`);
        if (!charge.success) return socket.emit('error', charge.message);
        // Gönderen başka bir masada oturuyorsa kasa/yığın değişimini orada da yansıt
        if (charge.table && charge.table !== table) broadcastTableUpdate(io, charge.table);

        // SON ısmarlanan öğe koltukta durur; yenisi eskisini EZER (sayaç yok) ve oyuncu
        // masadan kalkana kadar kalır. Public state'e girdiği için F5 / sonradan gelen de görür.
        target.treat = item;
        io.to(`table_${table.id}`).emit('teaReceived', {
            id: `${now}-${socket.user.id}`, item,
            fromId: socket.user.id, fromUsername: socket.user.username,
            toId: target.id, toUsername: target.username,
            cost, ts: now
        });
        broadcastTableUpdate(io, table); // teas sayacını herkese yansıt
    });

    // 🪑 MASAYA OTURMA (buy-in ile)
    on('joinTable', async ({ tableId, buyIn } = {}) => {
        const table = await getOrCreateTable(tableId);
        if (!table) return socket.emit('error', 'Masa bulunamadı!');

        const existingPlayer = table.players.find(p => p.id === socket.user.id);
        if (existingPlayer) {
            // Zaten masada: ID'yi tazele, yeniden bağlanmayı işle, kartları geri yolla
            existingPlayer.socketId = socket.id;
            if (existingPlayer.disconnected) table.markReconnected(socket.user.id);
            if (existingPlayer.cards && existingPlayer.cards.length > 0) {
                socket.emit('receiveCards', { cards: existingPlayer.cards });
            }
            socket.tableId = table.id;
            socket.join(`table_${table.id}`);
            broadcastTableUpdate(io, table);
            return;
        }

        const result = await seatOrQueue({
            table, user: socket.user, socketId: socket.id, buyIn,
            isConnected: () => socket.connected
        });
        if (!result.success) {
            if (result.message) socket.emit('error', result.message);
            return;
        }

        socket.tableId = table.id;
        socket.join(`table_${table.id}`);
        if (result.queued) socket.emit('queued', { tableId, position: result.position });
        broadcastTableUpdate(io, table);

        // Sit & Go: son koltuk da dolunca kendiliğinden başlar
        if (table.tournamentStatus === 'registering' && table.players.length === table.maxPlayers) {
            await launchTournament(table);
        }
    });

    // Lobiye dönüş: masa odasından çık ki bayat masa yayınları lobiye akmasın.
    // (Koltuktan kalkma değil — o 'leaveTable'; oturan oyuncu el bitene kadar masada kalır.)
    on('leaveTableView', () => {
        if (socket.tableId) {
            // Sadece izliyor/sıra bekliyorduysak lobiye dönünce oturma kuyruğundan da çık.
            const t = getTable(socket.tableId);
            if (t && typeof t.dequeue === 'function' && t.dequeue(socket.user.id)) {
                broadcastTableUpdate(io, t);
            }
            socket.leave(`table_${socket.tableId}`);
            socket.tableId = null;
        }
    });

    on('leaveTable', (tableId) => {
        const table = getTable(tableId);
        if (!table) return;

        // Beklemedeyken kalkan oyuncu listeden hemen düşer; kaydı için önce koltuğu al.
        const player = table.players.find(p => p.id === socket.user.id);
        table.togglePendingLeave(socket.user.id);
        if (player) persistSeat(table, player);
        broadcastTableUpdate(io, table);
    });

    // ➕ Masada otururken kasadan çip ekleme (amount: 0 → bekleyen eklemeyi iptal)
    on('topUp', async ({ tableId, amount } = {}) => {
        const table = getTable(tableId);
        if (!table) return;
        // Kasa, süren bir bakiye işlemiyle (admin, ısmarlama) aynı anda değişmesin
        const result = await withUserLock(socket.user.id, () => table.topUp(socket.user.id, amount));
        if (!result.success) return socket.emit('error', result.message);
        broadcastTableUpdate(io, table);
    });

    // ☕ Mola: koltuğu koruyarak el atla / oyuna dön
    on('setSitOut', ({ tableId, sitOut } = {}) => {
        const table = getTable(tableId);
        if (!table) return;
        const result = table.setSitOut(socket.user.id, sitOut);
        if (!result.success) return socket.emit('error', result.message);
        broadcastTableUpdate(io, table);
    });

    on('startGame', async (tableId) => {
        const table = getTable(tableId);
        if (!table) return;
        if (table.gameState !== 'waiting' && table.gameState !== 'finished') return;

        // B10: sadece masada oturan bir oyuncu oyunu başlatabilir
        if (!table.players.some(p => p.id === socket.user.id)) {
            return socket.emit('error', 'Sadece masadaki oyuncular oyunu başlatabilir.');
        }

        if (table.isSitGo) {
            const launched = await launchTournament(table);
            if (!launched.success) socket.emit('error', launched.message);
            return;
        }

        const result = table.startGame();
        if (!result.success) {
            socket.emit('error', result.message);
        } else {
            announceNewHand(table);
            console.log(`🚀 Masa ${tableId} manuel başlatıldı.`);
        }
    });

    on('playerAction', async ({ tableId, action, amount }) => {
        const table = getTable(tableId);
        if (!table) return;

        const result = table.handleAction(socket.user.id, action, amount);
        if (!result.success) {
            socket.emit('error', result.message);
        } else {
            broadcastTableUpdate(io, table);
            // Faz 4.4: aksiyon logu için amount da yayınlanır (raise için "raise to" toplamı)
            // allIn: aksiyon oyuncunun tüm çipini götürdüyse (call/raise) → istemci all-in sesi çalar
            const actingPlayer = table.players.find(p => p.id === socket.user.id);
            const allIn = actingPlayer?.status === 'all-in';
            io.to(`table_${table.id}`).emit('actionBroadcast', { username: socket.user.username, action, amount, allIn });
            if (table.gameState === 'finished') await persistTable(table);
        }
    });

    // ⏱ Ek süre hakkı kullan
    on('useTimeBank', (tableId) => {
        const table = getTable(tableId);
        if (!table) return;
        const result = table.useTimeBank(socket.user.id);
        if (!result.success) return socket.emit('error', result.message);
        broadcastTableUpdate(io, table);
    });

    on('revealCards', ({ tableId, cardIndices }) => {
        const table = getTable(tableId);
        if (!table) return;

        const result = table.revealCards(socket.user.id, cardIndices);
        if (!result.success) {
            socket.emit('error', result.message);
        } else {
            io.to(`table_${table.id}`).emit('cardRevealed', {
                username: result.username,
                revealedCards: result.revealedCards
            });
            broadcastTableUpdate(io, table);
        }
    });

    // El sonu "göster/gösterme" kararı (sırası gelen oyuncudan)
    on('showMuckDecision', ({ tableId, show } = {}) => {
        const table = getTable(tableId);
        if (!table) return;

        const result = table.showMuckDecision(socket.user.id, !!show);
        if (!result.success) return socket.emit('error', result.message);

        if (result.show) {
            io.to(`table_${table.id}`).emit('cardRevealed', {
                username: result.username,
                revealedCards: result.revealedCards
            });
        } else {
            io.to(`table_${table.id}`).emit('showMuckResult', { username: result.username, show: false });
        }
        broadcastTableUpdate(io, table);
    });

    // --- MASA AYARLARI OYLAMA ---

    on('proposeSettingChange', ({ tableId, setting, value }) => {
        const table = getTable(tableId);
        if (!table) return socket.emit('error', 'Masa bulunamadı!');

        const result = table.proposeSettingChange(socket.user.id, setting, value);

        if (!result.success) {
            return socket.emit('error', result.message);
        }

        // Tek oyuncu - direkt uygulama
        if (result.immediate) {
            io.to(`table_${table.id}`).emit('settingChanged', {
                setting: result.setting,
                newValue: result.newValue,
                message: `${socket.user.username} ayarı değiştirdi.`
            });
            broadcastTableUpdate(io, table);
            return;
        }

        // Oylama hemen sonuçlandı (2 kişilik masada otomatik kabul gibi)
        if (result.resolved) {
            io.to(`table_${table.id}`).emit('voteResult', {
                passed: result.passed,
                deferred: result.deferred,
                setting: result.setting,
                oldValue: result.oldValue,
                newValue: result.newValue
            });
            broadcastTableUpdate(io, table);
            return;
        }

        // Normal oylama: 30sn expiry timer kur
        table.activeProposal.timer = setTimeout(() => {
            const expiryResult = table.expireProposal();
            if (expiryResult) {
                io.to(`table_${table.id}`).emit('voteResult', {
                    passed: expiryResult.passed,
                    deferred: expiryResult.deferred,
                    expired: true,
                    setting: expiryResult.setting,
                    oldValue: expiryResult.oldValue,
                    newValue: expiryResult.newValue
                });
                broadcastTableUpdate(io, table);
            }
        }, 30000);

        io.to(`table_${table.id}`).emit('newProposal', table.getProposalState());
        broadcastTableUpdate(io, table);
    });

    on('voteOnProposal', ({ tableId, vote }) => {
        const table = getTable(tableId);
        if (!table) return socket.emit('error', 'Masa bulunamadı!');

        const result = table.voteOnProposal(socket.user.id, vote);

        if (!result.success) {
            return socket.emit('error', result.message);
        }

        if (result.resolved) {
            io.to(`table_${table.id}`).emit('voteResult', {
                passed: result.passed,
                deferred: result.deferred,
                setting: result.setting,
                oldValue: result.oldValue,
                newValue: result.newValue
            });
        }

        broadcastTableUpdate(io, table);
    });

    on('disconnect', () => {
        // Oturma kuyruğunda bu bağlantıyla bekliyorsa çıkar.
        for (const t of activeTables.values()) {
            if (t.joinQueue.some(q => q.id === socket.user.id && q.socketId === socket.id)) {
                t.dequeue(socket.user.id);
                broadcastTableUpdate(io, t);
            }
        }

        // Koltuk, görüntülenen masadan bağımsız aranır: oyuncu otururken başka bir masayı
        // izliyorsa da kendi koltuğu hayalet kalmamalı.
        const table = findSeatedTable(socket.user.id);
        if (!table) return;
        const leavingPlayer = table.players.find(p => p.id === socket.user.id);

        // B8: Eski sekme koruması — sadece güncel bağlantının disconnect'i işlenir.
        // (Kullanıcı yeni bir sekme açtıysa socketId güncellenmiştir; eski sekmenin
        //  kapanması canlı oyuncuyu düşürmemelidir.)
        if (leavingPlayer.socketId !== socket.id) return;

        if (table.gameState === 'waiting' && !table.tournamentStarting) {
            // Oyun başlamadıysa oyuncuyu hemen masadan çıkar (ghost koltuk kalmasın)
            const hadProposal = !!table.activeProposal;
            table.removePlayer(socket.user.id);
            if (hadProposal && !table.activeProposal) {
                io.to(`table_${table.id}`).emit('voteResult', {
                    passed: false,
                    cancelled: true,
                    message: 'Oylama iptal edildi (oyuncu ayrıldı).'
                });
            }
        } else {
            // B9: El sürüyor veya bitmiş bekliyor — anında fold ETME.
            // İşaretle; sırası gelince turn timer check/fold ile çözer (yeniden bağlanma
            // süresi tanır), el sonunda reset oyuncuyu masadan çıkarır.
            console.log(`Oyuncu ${leavingPlayer.username} bağlantısı koptu (işaretlendi).`);
            table.markDisconnected(socket.user.id);
        }
        broadcastTableUpdate(io, table);
        persistSeat(table, leavingPlayer);
    });
});

const PORT = process.env.PORT || 5000;
// '0.0.0.0' — LAN'daki diğer cihazlar (telefon vb.) host'un IP'sinden bağlanabilsin.
server.listen(PORT, '0.0.0.0', () => console.log(`🚀 Sunucu ${PORT} portunda (0.0.0.0) hazır.`));