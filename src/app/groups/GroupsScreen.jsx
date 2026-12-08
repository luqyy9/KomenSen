'use client';

import React, { useState, useEffect } from 'react';
import * as db from '../../lib/db.js';
import { balances, myGroupBalance, GROUP_TYPES } from '../../lib/store.js';
import { activeIds, isFull } from '../../lib/membership.js';
import { RM } from '../../lib/money.js';
import EmptyState from '../../components/EmptyState.jsx';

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
        <button className="btn sm" onClick={() => { setView('list'); setError(''); }}>My Groups</button>
        <h2 style={{ marginTop: 14 }}>{group.name}</h2>
        <div className="grid">
          <div className="card s5">
            <div className="row"><span className="muted">Type</span><span>{group.type}</span></div>
            <div className="row"><span className="muted">Members</span><span>{activeIds(group).length} / {group.maxMembers}</span></div>
            <div className="row"><span className="muted">Invite code</span><strong>{group.inviteCode}</strong></div>
            <div className="btns" style={{ marginTop: 12 }}>
              <button className="btn sm" onClick={() => copyLink(group)}>Copy invite link</button>
              {isAdmin && <button className="btn sm" onClick={regen}>Regenerate code</button>}
            </div>
            {isAdmin && <p className="muted sm" style={{ marginTop: 10 }}>Regenerating invalidates the old code immediately.</p>}
          </div>

          {isAdmin && (
            <div className="card s7">
              <label style={{ marginTop: 0 }}>Add by email (must already have an account)</label>
              <input placeholder="housemate@email.com" value={inviteEmail} onChange={(e) => setInviteEmail(e.target.value)} />
              <label>Move-in date</label>
              <input type="date" value={inviteMoveIn} onChange={(e) => setInviteMoveIn(e.target.value)} />
              <button className="btn p full" style={{ marginTop: 14 }} onClick={addEmail} disabled={full || !inviteEmail.trim()}>Add member by email</button>
              {full && <div className="err">Group is full — raise the max members to add more.</div>}
            </div>
          )}

          <div className="card full">
            <strong>Members</strong>
            {group.members.map((m) => {
              const u = db.getDB().users[m.userId] || { name: 'Unknown', email: '' };
              return (
                <div key={m.userId} className="item">
                  <div className="row free">
                    <span>{u.userNoLabel ? u.userNoLabel + ' · ' : ''}{u.name}{m.userId === me.id ? ' (me)' : ''}</span>
                    <span className={'tag' + (m.role === 'admin' ? ' a' : '')}>{m.role === 'admin' ? 'Admin' : 'Member'}</span>
                  </div>
                  <div className="row free muted sm">
                    <span>{u.email}</span>
                    <span className={'tag' + (m.moveOut ? ' o' : ' a')}>{m.moveOut ? 'Moved out' : 'Active'}</span>
                  </div>
                  <div className="row free muted sm"><span>Move-in {m.moveIn}</span><span>{m.moveOut ? 'Move-out ' + m.moveOut : ''}</span></div>
                  {isAdmin && m.userId !== me.id && !m.moveOut && (
                    <div className="btns" style={{ marginTop: 8 }}>
                      {m.role === 'member'
                        ? <button className="btn sm" onClick={() => promote(m.userId)}>Make admin</button>
                        : <button className="btn sm" onClick={() => demote(m.userId)}>Make member</button>}
                      <button className="btn sm d" onClick={() => remove(m.userId)}>Remove</button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {isAdmin && <GroupSettings group={group} me={me} fail={fail} refresh={refresh} onDeleted={() => { setDetailId(null); setView('list'); refresh(); }} />}
        </div>
      </div>
    );
  }

  // ---------- list ----------
  return (
    <div>
      {!embedded && <h2>My Groups</h2>}
      {embedded && <h2>Welcome, {me.name}! Create or join a house to start.</h2>}
      <div className="grid">
        {myGroups.length === 0 && (
          <div className="card full">
            <EmptyState art="groups" title="No groups yet">
              Create one or join with an invite code.
            </EmptyState>
          </div>
        )}
        {myGroups.map((g) => {
          const bal = myGroupBalance(g, me.id);
          return (
            <div key={g.id} className={'card s5' + (g.id === currentGroupId ? ' hl' : '')}>
              <div className="row free">
                <strong>{g.name}</strong>
                {g.id === currentGroupId && <span className="tag a">Current</span>}
                {g.id !== currentGroupId && <span className="tag">{g.type}</span>}
              </div>
              <div className="row free muted sm">
                <span>{activeIds(g).length} member(s)</span>
                <span className={bal > 0 ? 'pos' : bal < 0 ? 'neg' : ''}>My balance {RM(bal)}</span>
              </div>
              <div className="btns" style={{ marginTop: 12 }}>
                <button className="btn sm" onClick={() => { setDetailId(g.id); setView('detail'); }}>Manage</button>
                {onSwitch && g.id !== currentGroupId && <button className="btn sm p" onClick={() => onSwitch(g.id)}>Switch to</button>}
              </div>
            </div>
          );
        })}

        <div className="card s4">
          <strong>Create a group</strong>
          <label>Group name</label>
          <input placeholder='e.g. "Diploma House"' value={name} onChange={(e) => setName(e.target.value)} />
          <label>Group type (optional)</label>
          <div className="btns">
            {GROUP_TYPES.map((t) => (
              <button key={t} className={'chip' + (type === t ? ' on' : '')} onClick={() => setType(t)}>{t}</button>
            ))}
          </div>
          <label>Maximum members (2 to 12)</label>
          <input type="number" min="2" max="12" value={maxMembers}
            onChange={(e) => setMaxMembers(Math.min(12, Math.max(2, parseInt(e.target.value) || 6)))} />
          {error && <div className="err">{error}</div>}
          <button className="btn p full" style={{ marginTop: 14 }} onClick={doCreate}>Create group</button>
        </div>

        <div className="card s4">
          <strong>Join with invite code</strong>
          <label>Invite code</label>
          <input placeholder="e.g. K7M2XA" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} />
          <label>Move-in date</label>
          <input type="date" value={moveIn} onChange={(e) => setMoveIn(e.target.value)} />
          {error && <div className="err">{error}</div>}
          <button className="btn p full" style={{ marginTop: 14 }} onClick={doJoin}>Join group</button>
        </div>
      </div>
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
    <div className="card full">
      <h3 style={{ marginTop: 0 }}>Group settings (admin)</h3>
      <label>Group name</label>
      <input value={name} onChange={(e) => setName(e.target.value)} />
      <label>Group type</label>
      <div className="btns">
        {GROUP_TYPES.map((t) => (
          <button key={t} className={'chip' + (type === t ? ' on' : '')} onClick={() => setType(t)}>{t}</button>
        ))}
      </div>
      <label>Maximum members (2 to 12)</label>
      <input type="number" min="2" max="12" value={max}
        onChange={(e) => setMax(Math.min(12, Math.max(2, parseInt(e.target.value) || 6)))} />
      <div className="actions">
        <button className="btn p" onClick={save}>Save settings</button>
        <button className="btn d" onClick={del}>Delete group</button>
      </div>
    </div>
  );
}
