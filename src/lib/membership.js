// Pure membership helpers. Every function returns new objects and arrays;
// callers persist the result (Phase 2 converts those writes to transactions).
//
// Canonical group shape:
//   members          [{ userId, role, moveIn, moveOut }] — full history
//   activeMemberIds  uids currently living there
//   formerMemberIds  uids who moved out (blocks re-joining by code)
//   adminIds         uids of active admins
//
// Older documents only have `members`, so every reader falls back to the
// member records when an array is absent.

export function activeIds(group) {
  return group.activeMemberIds ?? group.members.filter((m) => !m.moveOut).map((m) => m.userId);
}

export function formerIds(group) {
  return group.formerMemberIds ?? group.members.filter((m) => m.moveOut).map((m) => m.userId);
}

export function adminIds(group) {
  return group.adminIds ?? group.members.filter((m) => m.role === 'admin').map((m) => m.userId);
}

export function isFull(group) {
  return activeIds(group).length >= group.maxMembers;
}

function userIdOf(user) {
  return typeof user === 'string' ? user : user.id;
}

export function applyJoin(group, user, moveIn) {
  const userId = userIdOf(user);
  if (activeIds(group).includes(userId)) return { error: 'You are already in this group.' };
  if (formerIds(group).includes(userId)) {
    return { error: 'You lived here before — ask an admin to move you back in.' };
  }
  if (isFull(group)) return { error: `"${group.name}" is full (${group.maxMembers} members).` };

  return {
    group: {
      ...group,
      members: [...group.members, { userId, role: 'member', moveIn, moveOut: null }],
      activeMemberIds: [...activeIds(group), userId],
      formerMemberIds: [...formerIds(group)],
      adminIds: [...adminIds(group)],
    },
  };
}

export function applyLeave(group, userId, dateISO) {
  const record = group.members.find((m) => m.userId === userId);
  if (!record) return { error: 'Member not found.' };

  const active = activeIds(group);
  if (!active.includes(userId)) return { error: 'Already moved out.' };

  const admins = adminIds(group);
  if (admins.includes(userId) && admins.length === 1 && active.length > 1) {
    return { error: 'Promote another admin before you leave.' };
  }

  return {
    group: {
      ...group,
      members: group.members.map((m) =>
        m.userId === userId ? { ...m, role: 'member', moveOut: dateISO } : m
      ),
      activeMemberIds: active.filter((id) => id !== userId),
      formerMemberIds: [...formerIds(group).filter((id) => id !== userId), userId],
      adminIds: admins.filter((id) => id !== userId),
    },
  };
}

// Admin-only path: a former member comes back. Their old member record is kept
// (so past shares stay attributable) and only moveOut is cleared.
export function applyRejoin(group, userId, dateISO) {
  if (activeIds(group).includes(userId)) return { error: 'Already an active member.' };
  if (!formerIds(group).includes(userId)) return { error: 'Not a former member.' };
  if (isFull(group)) return { error: `"${group.name}" is full (${group.maxMembers} members).` };

  void dateISO; // reserved for a future "re-move-in date" field
  return {
    group: {
      ...group,
      members: group.members.map((m) => (m.userId === userId ? { ...m, moveOut: null } : m)),
      activeMemberIds: [...activeIds(group), userId],
      formerMemberIds: formerIds(group).filter((id) => id !== userId),
      adminIds: [...adminIds(group)],
    },
  };
}
