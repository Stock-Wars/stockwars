'use client';

import { VipPromptProvider } from '@/components/billing/VipPromptProvider';
import { NotificationsProvider } from '@/components/notifications/NotificationsProvider';
import { OnboardingProvider } from '@/components/onboarding/OnboardingProvider';
import { OnboardingSpotlight } from '@/components/onboarding/OnboardingSpotlight';
import { OnboardingTooltip } from '@/components/onboarding/OnboardingTooltip';
import { AppSessionProvider } from '@/components/shell/AppSessionProvider';
import { BottomTabs } from '@/components/shell/BottomTabs';
import { PageHeaderProvider } from '@/components/shell/PageHeaderContext';
import { PageTransitionShell } from '@/components/shell/PageTransitionShell';
import { Sidebar } from '@/components/shell/Sidebar';
import { UniversalTopBar } from '@/components/shell/UniversalTopBar';
import type { ReactNode } from 'react';

/**
 * Root shell for the (app) route group. Layout chunks:
 *
 *   - Desktop: persistent sidebar (left) + universal top bar
 *     (avatar, balance, page title, back arrow, page actions).
 *   - Mobile: same universal top bar + a bottom tab bar with the
 *     primary destinations.
 *
 * The sidebar and bottom bar are CSS-toggled (md:flex / md:hidden)
 * so SSR + hydration agree. `pb-20` reserves room on mobile for
 * the fixed bottom tab bar.
 */
export function AppShell({ children }: { children: ReactNode }) {
  return (
    <AppSessionProvider>
      <NotificationsProvider>
        <VipPromptProvider>
          <PageHeaderProvider>
            <OnboardingProvider>
              <div className="flex min-h-screen md:flex-row">
                <Sidebar />
                <div className="flex min-w-0 flex-1 flex-col">
                  <UniversalTopBar />
                  <main className="min-h-0 flex-1 pb-20 md:pb-0">
                    <PageTransitionShell>{children}</PageTransitionShell>
                  </main>
                  <BottomTabs />
                </div>
              </div>
              <OnboardingSpotlight />
              <OnboardingTooltip />
            </OnboardingProvider>
          </PageHeaderProvider>
        </VipPromptProvider>
      </NotificationsProvider>
    </AppSessionProvider>
  );
}
