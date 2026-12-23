// Socket olaylarını güvenle dinler: bozuk mesaj veya DB hatası yalnız o isteği düşürür.
// (Yakalanmayan hata Node sürecini, dolayısıyla bellekteki TÜM masaları kapatırdı.)
function safeOn(socket, event, handler) {
    socket.on(event, async (...args) => {
        try {
            await handler(...args);
        } catch (error) {
            console.error(`Socket olayı başarısız (${event}):`, error);
            if (event !== 'disconnect') socket.emit('error', 'İşlem tamamlanamadı, lütfen tekrar deneyin.');
        }
    });
}

module.exports = safeOn;
