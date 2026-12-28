import React, { useState } from 'react';
import { SERVER_URL } from '../config';
import { showToast } from '../utils/toast';

function LoginPage({ onLogin }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [isRegister, setIsRegister] = useState(false);
  const [registered, setRegistered] = useState(false); // kayıt tamam, admin onayı bekleniyor
  // Admin şifreyi sıfırladı: geçici şifre doğru, yeni şifre bekleniyor. { message }
  const [reset, setReset] = useState(null);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (isRegister) {
      handleRegister();
    } else {
      const result = await onLogin(username, password);
      if (result?.mustChangePassword) setReset(result);
    }
  };

  const handleNewPassword = async (e) => {
    e.preventDefault();
    if (newPassword !== confirmPassword) {
      setReset({ message: 'Yeni şifreler eşleşmiyor.' });
      return;
    }
    const result = await onLogin(username, password, newPassword);
    if (result?.mustChangePassword) setReset(result);
  };

  const handleRegister = async () => {
    try {
      const res = await fetch(`${SERVER_URL}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      });
      const data = await res.json();
      if (res.ok) {
        setIsRegister(false);
        setRegistered(true);
        setUsername('');
        setPassword('');
      } else {
        showToast(data.message || 'Kayıt başarısız', 'error');
      }
    } catch (error) {
      showToast('Kayıt sunucusuna ulaşılamadı.', 'error');
    }
  };

  if (reset) {
    return (
      <div className="app">
        <h1>Yeni Şifre Belirle</h1>
        <form className="login-form" onSubmit={handleNewPassword}>
          <p role="alert">{reset.message}</p>
          <input
            type="password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            placeholder="Yeni şifre (en az 8 karakter)"
            autoComplete="new-password"
            required
            minLength={8}
          />
          <input
            type="password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            placeholder="Yeni şifre (tekrar)"
            autoComplete="new-password"
            required
          />
          <button type="submit">KAYDET VE GİRİŞ YAP</button>
          <button
            type="button"
            onClick={() => { setReset(null); setPassword(''); setNewPassword(''); setConfirmPassword(''); }}
            style={{ background: '#7f8c8d', marginTop: '10px' }}
          >
            Vazgeç
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="app">
      <h1>{isRegister ? 'Poker\'e Kayıt Ol' : 'Poker\'e Giriş Yap'}</h1>
      <form className="login-form" onSubmit={handleSubmit}>
        {registered && !isRegister && (
          <p className="login-notice" role="status">
            ✅ Kaydınız alındı. Admin hesabınızı onayladıktan sonra giriş yapabilirsiniz.
          </p>
        )}
        <input 
          type="text" 
          value={username} 
          onChange={(e) => setUsername(e.target.value)} 
          placeholder={isRegister ? "Kullanıcı Adı (3-20 karakter)" : "Kullanıcı Adı"}
          required 
          minLength={isRegister ? 3 : undefined}
          maxLength={isRegister ? 20 : undefined}
        />
        <input 
          type="password" 
          value={password} 
          onChange={(e) => setPassword(e.target.value)} 
          placeholder={isRegister ? "Şifre (en az 8 karakter)" : "Şifre"}
          required
          minLength={isRegister ? 8 : undefined}
          autoComplete={isRegister ? "new-password" : "current-password"}
        />
        <button type="submit">{isRegister ? 'KAYIT OL' : 'GİRİŞ YAP'}</button>
        <button 
          type="button" 
          onClick={() => setIsRegister(!isRegister)}
          style={{ background: '#7f8c8d', marginTop: '10px' }}
        >
          {isRegister ? 'Giriş Yap' : 'Kayıt Ol'}
        </button>
      </form>
      <p className="login-credit">merovingian tarafından geliştirildi</p>
    </div>
  );
}

export default LoginPage;