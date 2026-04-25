// Mirror the gate used in middleware.ts and layout.tsx so server components
// can decide whether Clerk is wired up before importing client SDKs.
export function clerkConfigured(): boolean {
  return /^pk_(test|live)_[A-Za-z0-9]+$/.test(process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY ?? '');
}
