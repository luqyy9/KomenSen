'use client';

import React, { useState } from 'react';
import * as db from '../../lib/db.js';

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
    <div className="app">
      <header className="topbar"><h1>KomenSen</h1></header>
      <main className="view">
        <h2>{mode === 'login' ? 'Log in' : 'Sign up'}</h2>
        <form onSubmit={submit} className="card">
          {mode === 'signup' && (
            <>
              <label>Name</label>
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Aina" />
              <label>Photo (optional)</label>
              {photo && <div className="row"><img src={photo} alt="" width="40" height="40" style={{ borderRadius: 20, objectFit: 'cover' }} /><button type="button" className="btn ghost small" onClick={() => setPhoto('')}>Remove</button></div>}
              <input type="file" accept="image/*" onChange={pickPhoto} />
            </>
          )}
          <label htmlFor="email">Email</label>
          <input id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
          <label>Password</label>
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="At least 6 characters" />
          {error && <div className="error">{error}</div>}
          {error && mode === 'login' && (
            <button type="button" className="btn ghost" onClick={sendReset}>Forgot password? Send reset email</button>
          )}
          {resetSent && <div className="pos">Reset email sent — check your inbox (and spam folder).</div>}
          <button type="submit" className="btn big">{mode === 'login' ? 'Log in' : 'Create account'}</button>
        </form>
        <button className="btn ghost" onClick={() => { setMode(mode === 'login' ? 'signup' : 'login'); setError(''); setResetSent(false); }}>
          {mode === 'login' ? 'New here? Sign up' : 'Already have an account? Log in'}
        </button>
        <p className="muted small">Accounts are synced to Firebase so you can log in from any device.</p>
      </main>
    </div>
  );
}
