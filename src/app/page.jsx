'use client';

import React, { useState, useEffect } from 'react';
import * as db from '../lib/db.js';
import { balances, billsDueSoon } from '../lib/store.js';
import { RM } from '../lib/money.js';
import AuthScreen from './auth/AuthScreen.jsx';
import GroupsScreen from './groups/GroupsScreen.jsx';
import Home from './tabs/Home.jsx';
import ReceiptTab from './tabs/ReceiptTab.jsx';
import BillsTab from './tabs/BillsTab.jsx';
import SettleTab from './tabs/SettleTab.jsx';
import MoneyTab from './tabs/MoneyTab.jsx';
import Icon from '../components/Icon.jsx';
import Logo from '../components/Logo.jsx';

const TABS = [
  ['home', 'Home', 'home'],
  ['receipt', 'Receipt', 'rec'],
  ['bills', 'Bills', 'bill'],
  ['settle', 'Settle', 'set'],
  ['money', 'My Money', 'mon'],
];

export default function Page() {
  const [version, setVersion] = useState(0);
  const [tab, setTab] = useState('home');
  const [me, setMe] = useState(undefined); // undefined = loading, null = logged out
  const [groups, setGroups] = useState([]);

  const refresh = () => {
    setVersion((v) => v + 1);
    // watchUser only fires on auth changes, so re-fetch the profile after our
    // own writes (income, personal spends). The me?.id guard keeps the
    // auth-callback path — where me is not yet set — safe.
    if (me?.id) db.getProfile(me.id).then(setMe).catch(() => {});
  };

  useEffect(() => db.watchUser((u) => { setMe(u); refresh(); }), []);

  // Reload groups whenever auth state or version changes.
  useEffect(() => {
    if (!me) return;
    let alive = true;
    (async () => {
      try {
        const g = await db.groupsForUser(me.id);
        await db.loadUsersByIds(g.flatMap((gr) => gr.members.map((m) => m.userId)));
        if (alive) setGroups(g);
      } catch (err) {
        // A query still in flight when the session ends is expected to be
        // denied; only surface failures that happen while the page is live.
        if (alive) console.error('Could not load groups', err);
      }
    })();
    return () => { alive = false; };
  }, [me, version]);

  const logout = async () => { await db.logout(); refresh(); };

  if (me === undefined) {
    return <div className="main loading"><p className="muted">Loading…</p></div>;
  }
  if (!me) return <AuthScreen onAuthed={refresh} />;

  if (groups.length === 0) {
    return (
      <div className="shell">
        <main className="main">
          <div className="top">
            <div className="brand"><Logo />KomenSen</div>
            <button className="btn sm" onClick={logout}>Log out</button>
          </div>
          <GroupsScreen me={me} refresh={refresh} embedded />
        </main>
      </div>
    );
  }

  let group = groups.find((g) => g.id === me.lastGroupId);
  if (!group || !group.members.some((m) => m.userId === me.id)) {
    group = groups.find((g) => g.members.some((m) => m.userId === me.id && !m.moveOut)) || groups[0];
  }

  const switchGroup = async (gid) => {
    await db.updateUser(me.id, { lastGroupId: gid });
    setTab('home');
    refresh();
  };

  const bal = balances(group);
  const reminders = billsDueSoon(group);

  const go = (id) => { setTab(id); scrollTo({ top: 0 }); };
  const ctx = { me, group, groups, refresh, switchGroup, go };

  // remount the tab content on switch so tile-rise and count-up run again
  const key = (id) => id + '-' + version;

  return (
    <div className="shell">
      <aside className="side">
        <div className="brand"><Logo />KomenSen</div>
        {TABS.map(([id, label, icon]) => (
          <button key={id} className={'nav' + (tab === id ? ' on' : '')} onClick={() => go(id)}>
            <Icon name={icon} /><span>{label}</span>
          </button>
        ))}
        <div className="sp"></div>
        <button className={'nav' + (tab === 'groups' ? ' on' : '')} onClick={() => go('groups')}>
          <Icon name="grp" /><span>My Groups</span>
        </button>
        <button className="btn sm" onClick={logout}>Log out</button>
      </aside>

      <main className="main">
        <div className="top">
          <div className="brand"><Logo />KomenSen</div>
          <button className="btn sm" onClick={logout}>Log out</button>
        </div>

        <div className="groupbar">
          <div style={{ flex: 1, minWidth: 180 }}>
            <select value={group.id} onChange={(e) => switchGroup(e.target.value)} aria-label="Active group">
              {groups.map((g) => (
                <option key={g.id} value={g.id}>{g.name}</option>
              ))}
            </select>
          </div>
          <button className="btn sm" onClick={() => go('groups')}>My Groups</button>
        </div>

        {reminders.map((r) => (
          <div key={r.id} className="alert">
            <Icon name="alert" />
            <span>{r.type} bill of {RM(r.totalSen)} is due in {r.daysLeft} day{r.daysLeft === 1 ? '' : 's'}.</span>
          </div>
        ))}

        <section className={'screen' + (tab === 'groups' ? ' on' : '')} id="screen-groups">
          {tab === 'groups' && <GroupsScreen key={key('groups')} me={me} refresh={refresh} currentGroupId={group.id} onSwitch={switchGroup} />}
        </section>
        <section className={'screen' + (tab === 'home' ? ' on' : '')} id="screen-home">
          {tab === 'home' && <Home key={key('home')} {...ctx} bal={bal} />}
        </section>
        <section className={'screen' + (tab === 'receipt' ? ' on' : '')} id="screen-receipt">
          {tab === 'receipt' && <ReceiptTab key={key('receipt')} {...ctx} />}
        </section>
        <section className={'screen' + (tab === 'bills' ? ' on' : '')} id="screen-bills">
          {tab === 'bills' && <BillsTab key={key('bills')} {...ctx} />}
        </section>
        <section className={'screen' + (tab === 'settle' ? ' on' : '')} id="screen-settle">
          {tab === 'settle' && <SettleTab key={key('settle')} {...ctx} bal={bal} />}
        </section>
        <section className={'screen' + (tab === 'money' ? ' on' : '')} id="screen-money">
          {tab === 'money' && <MoneyTab key={key('money')} {...ctx} />}
        </section>
      </main>

      <nav className="tabbar" aria-label="Main">
        {TABS.map(([id, label, icon]) => (
          <button key={id} className={'nav' + (tab === id ? ' on' : '')} onClick={() => go(id)}>
            <Icon name={icon} /><span>{label}</span>
          </button>
        ))}
      </nav>
    </div>
  );
}
