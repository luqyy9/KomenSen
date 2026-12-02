// The user document is split in two:
//   users/{uid}                  public: { id, name, email, photo, lastGroupId }
//   users/{uid}/private/profile  owner-only: { income, personalSpends }
//
// These helpers keep the split in one place so the data layer never writes a
// private field to the public document.

const PRIVATE_KEYS = ['income', 'personalSpends'];

export function splitUserPatch(patch = {}) {
  const publicPatch = {};
  const privatePatch = {};
  Object.entries(patch).forEach(([key, value]) => {
    if (PRIVATE_KEYS.includes(key)) privatePatch[key] = value;
    else publicPatch[key] = value;
  });
  return { publicPatch, privatePatch };
}

export function mergeUser(publicDoc = {}, privateDoc) {
  return {
    ...publicDoc,
    income: privateDoc?.income ?? 80000,
    personalSpends: privateDoc?.personalSpends ?? [],
  };
}

export function rootToPrivate(userDoc) {
  const { income, personalSpends, ...publicDoc } = userDoc;
  return {
    publicDoc,
    privateDoc: {
      income: income ?? 80000,
      personalSpends: personalSpends ?? [],
    },
  };
}
