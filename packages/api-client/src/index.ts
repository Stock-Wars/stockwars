// Placeholder shared API client. Real fetchers land in Phase 1+.

export type ApiClientOptions = {
  baseUrl: string;
  getAuthToken?: () => Promise<string | null>;
};

export class ApiClient {
  constructor(private readonly opts: ApiClientOptions) {}

  async health(): Promise<{ status: string; timestamp: string }> {
    const res = await fetch(`${this.opts.baseUrl}/health`);
    if (!res.ok) {
      throw new Error(`API health check failed: ${res.status}`);
    }
    return (await res.json()) as { status: string; timestamp: string };
  }
}
