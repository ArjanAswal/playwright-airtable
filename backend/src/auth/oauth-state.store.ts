type StateEntry = {
  userId: string;
  createdAt: number;
};

const oauthState = new Map<string, StateEntry>();
const STATE_TTL_MS = 10 * 60 * 1000;

export function saveState(state: string, userId: string): void {
  oauthState.set(state, { userId, createdAt: Date.now() });
}

export function consumeState(state: string): StateEntry | null {
  const entry = oauthState.get(state);
  oauthState.delete(state);

  if (!entry) {
    return null;
  }

  if (Date.now() - entry.createdAt > STATE_TTL_MS) {
    return null;
  }

  return entry;
}
