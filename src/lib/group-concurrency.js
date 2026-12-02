function mergeAppendOnly(current = [], submitted = []) {
  const records = [...current];
  for (const record of submitted) {
    if (!record.id || !records.some((item) => item.id === record.id)) records.push(record);
  }
  return records;
}

function mergeSettlements(current = [], submitted = []) {
  const records = [...current];
  for (const record of submitted) {
    const index = records.findIndex((item) => item.id && item.id === record.id);
    if (index === -1) {
      records.push(record);
      continue;
    }

    const existing = records[index];
    records[index] = {
      ...existing,
      ...record,
      paidByDebtor: Boolean(existing.paidByDebtor || record.paidByDebtor),
      confirmedByCreditor: Boolean(existing.confirmedByCreditor || record.confirmedByCreditor),
    };
  }
  return records;
}

function isEqual(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

function mergeChangedObject(current = {}, original = {}, submitted = {}) {
  const result = { ...current };
  for (const key of new Set([...Object.keys(original), ...Object.keys(submitted)])) {
    if (isEqual(original[key], submitted[key])) continue;
    if (Object.prototype.hasOwnProperty.call(submitted, key)) result[key] = submitted[key];
    else delete result[key];
  }
  return result;
}

function mergeIdArray(current = [], original = [], submitted = []) {
  const removed = new Set(original.filter((id) => !submitted.includes(id)));
  const added = submitted.filter((id) => !original.includes(id));
  return [...current.filter((id) => !removed.has(id)), ...added.filter((id) => !current.includes(id))];
}

function mergeMembers(current = [], original = [], submitted = []) {
  const members = [...current];
  const memberId = (member) => member.userId;
  for (const oldMember of original) {
    const updatedMember = submitted.find((member) => memberId(member) === memberId(oldMember));
    const index = members.findIndex((member) => memberId(member) === memberId(oldMember));
    if (!updatedMember) {
      if (index !== -1) members.splice(index, 1);
    } else if (!isEqual(oldMember, updatedMember)) {
      const merged = mergeChangedObject(index === -1 ? {} : members[index], oldMember, updatedMember);
      if (index === -1) members.push(merged);
      else members[index] = merged;
    }
  }
  for (const newMember of submitted.filter(
    (member) => !original.some((oldMember) => memberId(oldMember) === memberId(member))
  )) {
    if (!members.some((member) => memberId(member) === memberId(newMember))) members.push(newMember);
  }
  return members;
}

export function mergeConcurrentGroup(current = {}, original = {}, submitted = {}) {
  const result = { ...current };
  const changedKeys = new Set([...Object.keys(original), ...Object.keys(submitted)]);
  for (const key of changedKeys) {
    if (isEqual(original[key], submitted[key])) continue;
    if (key === 'bills' || key === 'receipts') {
      result[key] = mergeAppendOnly(current[key], submitted[key]);
    } else if (key === 'settlements') {
      result[key] = mergeSettlements(current[key], submitted[key]);
    } else if (key === 'daysHome') {
      result[key] = mergeChangedObject(current[key], original[key], submitted[key]);
    } else if (['activeMemberIds', 'formerMemberIds', 'adminIds'].includes(key)) {
      result[key] = mergeIdArray(current[key], original[key], submitted[key]);
    } else if (key === 'members') {
      result[key] = mergeMembers(current[key], original[key], submitted[key]);
    } else if (Object.prototype.hasOwnProperty.call(submitted, key)) {
      result[key] = submitted[key];
    } else {
      delete result[key];
    }
  }
  return result;
}
