'use client';

import React, { useState, useEffect } from 'react';
import * as db from '../../lib/db.js';
import { balances, myGroupBalance, GROUP_TYPES } from '../../lib/store.js';
import { activeIds, isFull } from '../../lib/membership.js';
import { RM } from '../../lib/money.js';

export default function GroupsScreen({ me, refresh, embedded, currentGroupId, onSwitch }) {
  const [view, setView] = useState('list'); // list | create | join | detail
  const [detailId, setDetailId] = useState(null);
  const [error, setError] = useState('');

  // create form
  const [name, setName] = useState('');
  const [type, setType] = useState('Other');
  const [maxMembers, setMaxMembers] = useState(6);

  // join form
  const [code, setCode] = useState('');
  const [moveIn, setMoveIn] = useState('');

  // invite / members
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteMoveIn, setInviteMoveIn] = useState('');

  const fail = (res) => { if (res && res.error) { setError(res.error); return true; } return false; };

  const [myGroups, setMyGroups] = useState([]);
  const reload = () => {
    db.groupsForUser(me.id).then((g) => setMyGroups(g));
  };
  useEffect(reload, [me]);

  const doCreate = async () => {
    const res = await db.createGroup(me, { name, type, maxMembers });
    if (fail(res)) return;
    setName(''); setType('Other'); setMaxMembers(6); setError('');
    setView('list');
    refresh();
  };

  const doJoin = async () => {
    const res = await db.joinByCode(me, code, moveIn || undefined);
    if (fail(res)) return;
    setCode(''); setMoveIn(''); setError('');
    setView('list');
    refresh();
  };

  const copyLink = (g) => {
    const url = location.origin + location.pathname + '?join=' + g.inviteCode;
    navigator.clipboard?.writeText(url).catch(() => {});
    alert('Invite link copied:\n' + url + '\n\nCode: ' + g.inviteCode);
  };

  // ---------- group detail (members, roles, invite, settings) ----------
  const [detailGroup, setDetailGroup] = useState(null);
  useEffect(() => {
    if (!detailId) { setDetailGroup(null); return; }
    let alive = true;
    db.getGroup(detailId).then((g) => { if (alive) setDetailGroup(g); });
    return () => { alive = false; };
  }, [detailId, myGroups]);

  const group = detailGroup;
  if (view === 'detail' && group) {
    const isAdmin = db.isAdmin(group, me.id);
    const full = isFull(group);

    const act = async (fn) => {
      const res = await fn();
      if (!fail(res)) reload();
      refresh();
    };
    const promote = (uid) => act(() => db.setRole(me.id, group.id, uid, 'admin'));
    const demote = (uid) => act(() => db.setRole(me.id, group.id, uid, 'member'));
    // Warn before removing someone whose balance is not settled; their record
    // (and every past share) stays in the group history either way.
    const remove = (uid) => {
      const u = db.getDB().users[uid] || { name: 'this member' };
      const bal = balances(group)[uid] || 0;
      let msg = `Remove ${u.name}? Their history stays in the records.`;
      if (bal > 0) msg = `${u.name} is still owed ${RM(bal)} by the house. Remove them anyway? Their history stays in the records.`;
      if (bal < 0) msg = `${u.name} still owes ${RM(-bal)} to the house. Remove them anyway? Their history stays in the records.`;
      if (!confirm(msg)) return;
      act(() => db.removeMember(me.id, group.id, uid));
    };
    const addEmail = async () => {
      const res = await db.addByEmail(me.id, group.id, inviteEmail, inviteMoveIn || undefined);
      if (fail(res)) return;
      setInviteEmail(''); setInviteMoveIn(''); setError('');
      act(async () => res);
    };
    const regen = () => act(() => db.regenerateCode(me.id, group.id));

    return (
      <div>
        <button className="btn ghost small" onClick={() => { setView('list'); setError(''); }}>← My Groups</button>
        <h2>{group.name}</h2>
        <div className="card">
          <div className="row"><span>Type</span><span>{group.type}</span></div>
          <div className="row"><span>Members</span><span>{activeIds(group).length} / {group.maxMembers}</span></div>
          <div className="row"><span>Invite code</span><strong>{group.inviteCode}</strong></div>
          <div className="row btnrow">
            <button className="btn ghost small" onClick={() => copyLink(group)}>Copy invite link</button>
            {isAdmin && <button className="btn ghost small" onClick={regen}>Regenerate code</button>}
          </div>
          {isAdmin && <p className="muted small">Regenerating invalidates the old code immediately.</p>}
        </div>

        {isAdmin && (
          <div className="card">
            <label>Add by email (must already have an account)</label>
            <input placeholder="housemate@email.com" value={inviteEmail} onChange={(e) => setInviteEmail(e.target.value)} />
            <label className="inline">Move-in date</label>
            <input type="date" value={inviteMoveIn} onChange={(e) => setInviteMoveIn(e.target.value)} />
            <button className="btn big" onClick={addEmail} disabled={full || !inviteEmail.trim()}>+ Add member by email</button>
            {full && <div className="error">Group is full — raise the max members to add more.</div>}
          </div>
        )}

        <h3>Members</h3>
        {group.members.map((m) => {
          const u = db.getDB().users[m.userId] || { name: 'Unknown', email: '' };
          return (
            <div key={m.userId} className="card">
              <div className="row">
                <span>{u.userNoLabel ? u.userNoLabel + ' · ' : ''}{u.name}{m.userId === me.id ? ' (me)' : ''}</span>
                <span className={'tag ' + (m.role === 'admin' ? 'tag-accent' : '')}>{m.role === 'admin' ? 'Admin' : 'Member'}</span>
              </div>
              <div className="row small muted"><span>{u.email}</span><span className={'tag ' + (m.moveOut ? 'tag-out' : '')}>{m.moveOut ? 'Moved out' : 'Active'}</span></div>
              <div className="row small muted"><span>Move-in {m.moveIn}</span><span>{m.moveOut ? 'Move-out ' + m.moveOut : ''}</span></div>
              {isAdmin && m.userId !== me.id && !m.moveOut && (
                <div className="row btnrow">
                  {m.role === 'member'
                    ? <button className="btn ghost small" onClick={() => promote(m.userId)}>Make admin</button>
                    : <button className="btn ghost small" onClick={() => demote(m.userId)}>Make member</button>}
                  <button className="btn ghost small" onClick={() => remove(m.userId)}>Remove</button>
                </div>
              )}
            </div>
          );
        })}

        {isAdmin && <GroupSettings group={group} me={me} fail={fail} refresh={refresh} onDeleted={() => { setDetailId(null); setView('list'); refresh(); }} />}      </div>
    );
  }

  // ---------- create ----------
  if (view === 'create') {
    return (
      <div>
        <button className="btn ghost small" onClick={() => { setView('list'); setError(''); }}>← My Groups</button>
        <h2>Create a group</h2>
        <div className="card">
          <label>Group name</label>
          <input placeholder='e.g. "Diploma House"' value={name} onChange={(e) => setName(e.target.value)} />
          <label>Group type (optional)</label>
          <div className="row btnrow">
            {GROUP_TYPES.map((t) => (
              <button key={t} className={'btn pick' + (type === t ? ' selected' : '')} onClick={() => setType(t)}>{t}</button>
            ))}
          </div>
          <label>Maximum members (2–12)</label>
          <input type="number" min="2" max="12" value={maxMembers}
            onChange={(e) => setMaxMembers(Math.min(12, Math.max(2, parseInt(e.target.value) || 6)))} />
          {error && <div className="error">{error}</div>}
          <button className="btn big" onClick={doCreate}>Create group</button>
        </div>
      </div>
    );
  }

  // ---------- join ----------
  if (view === 'join') {
    return (
      <div>
        <button className="btn ghost small" onClick={() => { setView('list'); setError(''); }}>← My Groups</button>
        <h2>Join a group</h2>
        <div className="card">
          <label>Invite code</label>
          <input placeholder="e.g. K7M2XA" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} />
          <label>Move-in date</label>
          <input type="date" value={moveIn} onChange={(e) => setMoveIn(e.target.value)} />
          {error && <div className="error">{error}</div>}
          <button className="btn big" onClick={doJoin}>Join group</button>
        </div>
      </div>
    );
  }

  // ---------- list ----------
  return (
    <div>
      {!embedded && <h2>My Groups</h2>}
      {embedded && <h2>Welcome, {me.name}! Create or join a house to start.</h2>}
      {myGroups.length === 0 && <p className="muted">No groups yet. Create one or join with an invite code.</p>}
      {myGroups.map((g) => {
        const bal = myGroupBalance(g, me.id);
        return (
          <div key={g.id} className={'card' + (g.id === currentGroupId ? ' highlight' : '')}>
            <div className="row">
              <strong onClick={() => { setDetailId(g.id); setView('detail'); }} style={{ cursor: 'pointer' }}>{g.name}</strong>
              <span>{g.type}</span>
            </div>
            <div className="row small muted">
              <span>{activeIds(g).length} member(s)</span>
              <span className={bal > 0 ? 'pos' : bal < 0 ? 'neg' : ''}>My balance {bal === 0 ? 'RM0.00' : RM(bal)}</span>
            </div>
            <div className="row btnrow">
              <button className="btn ghost small" onClick={() => { setDetailId(g.id); setView('detail'); }}>Manage</button>
              {onSwitch && g.id !== currentGroupId && <button className="btn ghost small" onClick={() => onSwitch(g.id)}>Switch to</button>}
            </div>
          </div>
        );
      })}
      <button className="btn big" onClick={() => { setView('create'); setError(''); }}>+ Create a group</button>
      <button className="btn ghost big" onClick={() => { setView('join'); setError(''); }}>Join with invite code</button>
    </div>
  );
}

function GroupSettings({ group, me, fail, refresh, onDeleted }) {
  const [name, setName] = useState(group.name);
  const [type, setType] = useState(group.type);
  const [max, setMax] = useState(group.maxMembers);

  const save = async () => {
    const res = await db.updateGroup(me.id, group.id, { name, type, maxMembers: max });
    if (fail(res)) return;
    refresh();
  };
  const del = async () => {
    if (!confirm(`Delete "${group.name}" and all its data? This cannot be undone.`)) return;
    fail(await db.deleteGroup(me.id, group.id));
    onDeleted();
  };

  return (
    <>
      <h3>Group settings (admin)</h3>
      <div className="card">
        <label>Group name</label>
        <input value={name} onChange={(e) => setName(e.target.value)} />
        <label>Group type</label>
        <div className="row btnrow">
          {GROUP_TYPES.map((t) => (
            <button key={t} className={'btn pick' + (type === t ? ' selected' : '')} onClick={() => setType(t)}>{t}</button>
          ))}
        </div>
        <label>Maximum members (2–12)</label>
        <input type="number" min="2" max="12" value={max}
          onChange={(e) => setMax(Math.min(12, Math.max(2, parseInt(e.target.value) || 6)))} />
        <button className="btn big" onClick={save}>Save settings</button>
        <button className="btn ghost big" onClick={del}>Delete group</button>
      </div>
    </>
  );
}
