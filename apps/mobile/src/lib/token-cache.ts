import * as SecureStore from 'expo-secure-store';

type TokenCache = {
  getToken: (key: string) => Promise<string | null>;
  saveToken: (key: string, value: string) => Promise<void>;
  clearToken?: (key: string) => Promise<void>;
};

// Clerk session JWT cache backed by the device keychain. Without this
// the user gets signed out every cold launch — Clerk's in-memory
// store doesn't survive process death.
export const tokenCache: TokenCache = {
  async getToken(key) {
    try {
      return await SecureStore.getItemAsync(key);
    } catch (err) {
      console.warn('[stockwars] tokenCache.getToken failed', err);
      return null;
    }
  },
  async saveToken(key, value) {
    try {
      await SecureStore.setItemAsync(key, value);
    } catch (err) {
      console.warn('[stockwars] tokenCache.saveToken failed', err);
    }
  },
  async clearToken(key) {
    try {
      await SecureStore.deleteItemAsync(key);
    } catch (err) {
      console.warn('[stockwars] tokenCache.clearToken failed', err);
    }
  },
};
