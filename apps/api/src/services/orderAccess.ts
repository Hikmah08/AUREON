import { getChild, getParent, listChildren, listParents } from "../blockchain/aureon.js";
import type { ChildOrder, ParentOrder } from "../blockchain/types.js";
import { ForbiddenError } from "../utils/errors.js";

export function assertParentOwner(parent: ParentOrder, authenticatedAddress: string): void {
  if (parent.owner !== authenticatedAddress) {
    throw new ForbiddenError(
      "Authenticated wallet is not the owner of this parent order.",
    );
  }
}

export function isChildParticipant(
  child: ChildOrder,
  parent: ParentOrder,
  authenticatedAddress: string,
): boolean {
  return (
    parent.owner === authenticatedAddress ||
    parent.approver === authenticatedAddress ||
    child.provider === authenticatedAddress
  );
}

export function assertChildParticipant(
  child: ChildOrder,
  parent: ParentOrder,
  authenticatedAddress: string,
): void {
  if (!isChildParticipant(child, parent, authenticatedAddress)) {
    throw new ForbiddenError(
      "Authenticated wallet is not authorized to access this child order.",
    );
  }
}

export async function getAccessibleParent(
  parentId: number,
  authenticatedAddress: string,
): Promise<ParentOrder> {
  const parent = await getParent(parentId);
  assertParentOwner(parent, authenticatedAddress);
  return parent;
}

export async function getAccessibleChildWithParent(
  childId: number,
  authenticatedAddress: string,
): Promise<{ child: ChildOrder; parent: ParentOrder }> {
  const child = await getChild(childId);
  const parent = await getParent(child.parent_id);
  assertChildParticipant(child, parent, authenticatedAddress);
  return { child, parent };
}

export async function loadAccessibleOrderSet(authenticatedAddress: string): Promise<{
  allParents: ParentOrder[];
  ownedParents: ParentOrder[];
  accessibleChildren: ChildOrder[];
  accessibleChildIds: Set<number>;
  parentById: Map<number, ParentOrder>;
}> {
  const [allParents, allChildren] = await Promise.all([listParents(), listChildren()]);
  const ownedParents = allParents.filter(
    (parent) => parent.owner === authenticatedAddress,
  );
  const parentById = new Map(allParents.map((parent) => [parent.id, parent]));
  const accessibleChildren = allChildren.filter((child) => {
    const parent = parentById.get(child.parent_id);
    return parent ? isChildParticipant(child, parent, authenticatedAddress) : false;
  });
  return {
    allParents,
    ownedParents,
    accessibleChildren,
    accessibleChildIds: new Set(accessibleChildren.map((child) => child.id)),
    parentById,
  };
}
