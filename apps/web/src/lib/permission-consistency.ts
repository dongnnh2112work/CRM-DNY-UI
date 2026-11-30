/**
 * Saving is a full replace. Block it until GET /roles/:id has declared the groups,
 * including an explicit empty list. An empty draft is then either "already empty"
 * or the user cleared the known checkboxes — both are intentional.
 */
export function canReplaceRoleGroups(args: {
  groupsKnown: boolean;
  draftCodes: string[];
  loadedCodes: string[];
}): boolean {
  if (!args.groupsKnown) return false;
  if (args.draftCodes.length === 0 && args.loadedCodes.length > 0) return true;
  return true;
}
