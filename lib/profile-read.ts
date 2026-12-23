import type { Identity } from "./identity";
import { readDemoProfile } from "./demo-session";
import { getPrisma } from "./prisma";
import { normalizeSpaceProfile, type SpaceProfile } from "./space";

export async function loadProfile(identity: Identity): Promise<SpaceProfile | null> {
  if (identity.kind === "demo") {
    const stored = readDemoProfile(identity.sessionId);
    return stored ? normalizeSpaceProfile(stored) : null;
  }
  const row = await getPrisma().healthProfile.findUnique({
    where: { userId: identity.userId },
    select: { data: true },
  });
  return row?.data ? normalizeSpaceProfile(row.data) : null;
}
