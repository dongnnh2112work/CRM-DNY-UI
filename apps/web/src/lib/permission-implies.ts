import { PERMISSION } from "@/lib/rbac";

/**
 * Selecting a key also selects each listed code.
 * The link is one-way: clearing the key leaves the implied codes selected.
 * Chains are followed. Add another entry to extend the rule.
 */
export const PERMISSION_IMPLIES: Readonly<Record<string, readonly string[]>> = {
  [PERMISSION.serviceView]: [PERMISSION.serviceArchive],
};

function impliesOf(code: string): readonly string[] {
  return PERMISSION_IMPLIES[code] ?? [];
}

function pushUnique(target: string[], seen: Set<string>, code: string) {
  if (seen.has(code)) return;
  seen.add(code);
  target.push(code);
}

/**
 * Append codes required by the selection.
 * Original codes stay in input order; missing implied codes are appended. Duplicates are dropped.
 */
export function applyPermissionImplies(codes: readonly string[]): string[] {
  const result: string[] = [];
  const seen = new Set<string>();

  for (const code of codes) pushUnique(result, seen, code);

  for (let index = 0; index < result.length; index += 1) {
    for (const implied of impliesOf(result[index])) pushUnique(result, seen, implied);
  }

  return result;
}

/** Codes forced by some other selected code, so the editor can lock their checkbox. */
export function impliedLockedCodes(codes: readonly string[]): Set<string> {
  const locked = new Set<string>();

  const visit = (origin: string, code: string, seen: Set<string>) => {
    if (seen.has(code)) return;
    seen.add(code);
    for (const implied of impliesOf(code)) {
      if (implied !== origin) locked.add(implied);
      visit(origin, implied, seen);
    }
  };

  for (const code of codes) visit(code, code, new Set());
  return locked;
}

/**
 * Checkbox.Group reports only the values currently on screen.
 * Hidden selections stay. A code locked by the previous selection stays too,
 * because its checkbox is disabled and this change did not turn it off.
 * Implied codes are applied after the merge.
 */
export function applyVisiblePermissionChange(
  previous: readonly string[],
  reported: readonly string[],
  visibleCodes: readonly string[],
): string[] {
  const visible = new Set(visibleCodes);
  const reportedSet = new Set(reported);
  const locked = impliedLockedCodes(previous);
  const merged: string[] = [];
  const seen = new Set<string>();

  for (const code of previous) {
    if (!visible.has(code) || reportedSet.has(code) || locked.has(code)) {
      pushUnique(merged, seen, code);
    }
  }
  for (const code of reported) pushUnique(merged, seen, code);

  return applyPermissionImplies(merged);
}
