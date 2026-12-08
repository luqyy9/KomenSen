'use client';

import React, { useState } from 'react';
import * as db from '../../lib/db.js';
import Logo from '../../components/Logo.jsx';

const MAX_PHOTO_BYTES = 150 * 1024;

export default function AuthScreen({ onAuthed }) {
  const [mode, setMode] = useState('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [photo, setPhoto] = useState('');
  const [error, setError] = useState('');
  const [resetSent, setResetSent] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    setResetSent(false);
    const res = mode === 'login' ? await db.login(email, password) : await db.signUp(name, email, password, photo);
    if (res.error) { setError(res.error); return; }
    onAuthed();
  };

  const sendReset = async () => {
    setError('');
    setResetSent(false);
    const res = await db.resetPassword(email);
    if (res.error) { setError(res.error); return; }
    setResetSent(true);
  };

  const pickPhoto = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > MAX_PHOTO_BYTES) {
      setError('Photo must be 150 KB or smaller.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setPhoto(String(reader.result));
      setError('');
    };
    reader.readAsDataURL(file);
  };

  return (
    <div className="main auth">
      <div className="brand">
        <Logo className="mark xl" />
        <h1>KomenSen</h1>
      </div>
      <form className="card" onSubmit={submit}>
        <div className="seg" style={{ marginBottom: 18 }}>
          <button type="button" className={mode === 'login' ? 'on' : ''} onClick={() => { setMode('login'); setError(''); setResetSent(false); }}>Log in</button>
          <button type="button" className={mode === 'signup' ? 'on' : ''} onClick={() => { setMode('signup'); setError(''); setResetSent(false); }}>New here? Sign up</button>
        </div>

        {mode === 'signup' && (
          <div>
            <label htmlFor="n">Name</label>
            <input id="n" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Aina" />
            <label htmlFor="ph">Photo (optional, 150 KB max)</label>
            {photo && (
              <div className="row" style={{ margin: '8px 0' }}>
                <img src={photo} alt="Profile photo preview" width="40" height="40" style={{ borderRadius: 20, objectFit: 'cover' }} />
                <button type="button" className="btn sm d" onClick={() => setPhoto('')}>Remove</button>
              </div>
            )}
            <input id="ph" type="file" accept="image/*" onChange={pickPhoto} />
          </div>
        )}

        <label htmlFor="email">Email</label>
        <input id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
        <label htmlFor="p">Password</label>
        <input id="p" type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="At least 6 characters" />

        {error && <div className="err">{error}</div>}
        {resetSent && <p className="pos sm" style={{ marginTop: 10 }}>Reset email sent — check your inbox (and spam folder).</p>}

        <div className="actions">
          <button type="submit" className="btn p full">{mode === 'login' ? 'Log in' : 'Create account'}</button>
          {mode === 'login' && (
            <button type="button" className="btn full sm" onClick={sendReset}>Forgot password? Send reset email</button>
          )}
        </div>
      </form>
      <p className="muted sm" style={{ textAlign: 'center' }}>Accounts are synced to Firebase so you can log in from any device.</p>
    </div>
  );
}
