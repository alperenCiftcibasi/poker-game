// Kayıt ve hesap değişikliklerinde kullanıcı adı / şifre kuralları.
// Girişte uygulanmaz: eski kısa şifreli hesaplar girebilmeye devam eder.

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

module.exports = { passwordError, usernameError };
