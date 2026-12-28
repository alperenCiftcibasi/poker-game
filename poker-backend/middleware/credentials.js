// Kayıt ve hesap değişikliklerinde kullanıcı adı / şifre kuralları.
// Girişte uygulanmaz: eski kısa şifreli hesaplar girebilmeye devam eder.

const { randomInt } = require('crypto');
const bcrypt = require('bcrypt');

const MIN_PASSWORD = 8;
const MAX_PASSWORD_BYTES = 72; // bcrypt daha uzununu sessizce kırpar

const COMMON_PASSWORDS = new Set([
    'admin123', 'admin1234', '12345678', '123456789', '1234567890', '87654321', '11111111', '00000000',
    'password', 'password1', 'qwerty123', 'qwertyuiop', 'asdfghjk', 'abcd1234', '1q2w3e4r', 'iloveyou',
    'sifre123', 'şifre123', 'parola123', 'poker123', 'galatasaray', 'fenerbahce', 'besiktas'
]);

// Sorun varsa mesajını, yoksa null döner.
function passwordError(password, username = '') {
    if (typeof password !== 'string' || password.length < MIN_PASSWORD) {
        return `Şifre en az ${MIN_PASSWORD} karakter olmalıdır.`;
    }
    if (Buffer.byteLength(password) > MAX_PASSWORD_BYTES) return 'Şifre çok uzun.';
    const lower = password.toLowerCase();
    if (COMMON_PASSWORDS.has(lower) || lower === username.toLowerCase() || /^(.)\1+$/.test(password)) {
        return 'Bu şifre çok kolay tahmin edilir. Lütfen başka bir şifre seçin.';
    }
    return null;
}

function usernameError(username) {
    if (typeof username !== 'string' || username.length < 3 || username.length > 20) {
        return 'Kullanıcı adı 3-20 karakter olmalıdır.';
    }
    return null;
}

// Şifreyi değiştirir ve kullanıcının tüm eski tokenlarını geçersiz kılar (user.save() çağırana ait).
async function setPassword(user, password, { temporary = false } = {}) {
    user.password = await bcrypt.hash(password, 10);
    user.tokenVersion += 1;
    user.mustChangePassword = temporary;
}

// Admin'in oyuncuya ileteceği geçici şifre. Karışan karakterler (0/o, 1/l/i) yok.
const TEMP_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
const temporaryPassword = () =>
    Array.from({ length: 10 }, () => TEMP_ALPHABET[randomInt(TEMP_ALPHABET.length)]).join('');

module.exports = { passwordError, usernameError, setPassword, temporaryPassword };
