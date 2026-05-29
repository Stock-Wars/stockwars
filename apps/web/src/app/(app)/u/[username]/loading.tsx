import { ProfilePageSkeleton } from '@/app/(app)/u/[username]/_skeletons/profile-skeleton';

/**
 * Route-segment loader for /u/[username]. Overrides the group-level
 * `(app)/loading.tsx` orbit. The skeleton owns its own `<main>` so
 * the wrapper matches `page.tsx`'s `<main className="container
 * max-w-3xl py-10">`.
 */
export default function UserProfileLoading() {
  return <ProfilePageSkeleton />;
}
