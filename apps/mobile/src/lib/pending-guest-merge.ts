import * as SecureStore from 'expo-secure-store';

// Mirrors apps/web/src/lib/pending-guest-merge.ts: the guest's
// `markPendingGuestMerge` token is stashed before sign-out and
// consumed on the first authed boot of the new (claimed) account so
// the guest's balance/holdings transfer over. Keychain instead of
// localStorage because we want it to survive an app reinstall too —
// SecureStore on iOS persists across reinstalls until the device is
// wiped, on Android it's app-private.
const KEY = 'stockwars.pendingGuestMergeToken';

export async function setPendingGuestMergeToken(token: string): Promise<void> {
  await SecureStore.setItemAsync(KEY, token);
}

export async function takePendingGuestMergeToken(): Promise<string | null> {
  const value = await SecureStore.getItemAsync(KEY);
  if (value) await SecureStore.deleteItemAsync(KEY);
  return value;
}
