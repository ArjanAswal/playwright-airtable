import { OAuthStateModel } from '../db/models/oauth-state.model.js';

type StateEntry = {
  userId: string;
  codeVerifier: string;
};

const STATE_TTL_MS = 10 * 60 * 1000;

export async function saveState(
  state: string,
  userId: string,
  codeVerifier: string,
): Promise<void> {
  const expiresAt = new Date(Date.now() + STATE_TTL_MS);
  await OAuthStateModel.updateOne(
    { state },
    { $set: { userId, codeVerifier, expiresAt } },
    { upsert: true },
  );
}

export async function consumeState(state: string): Promise<StateEntry | null> {
  const doc = await OAuthStateModel.findOneAndDelete({ state }).lean<{
    userId: string;
    codeVerifier: string;
    expiresAt: Date;
  }>();

  if (!doc) {
    return null;
  }

  if (new Date(doc.expiresAt).getTime() < Date.now()) {
    return null;
  }

  return { userId: doc.userId, codeVerifier: doc.codeVerifier };
}
