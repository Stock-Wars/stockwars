import { ApiClient } from '@stockwars/api-client';

const baseUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001';

// One client instance per process (server) and per page-load (browser).
export const api = new ApiClient({ baseUrl, credentials: 'include' });
