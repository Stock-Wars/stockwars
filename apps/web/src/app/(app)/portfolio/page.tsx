'use client';

import { PortfolioBoard } from '@/components/portfolio-board';
import { usePageTitle } from '@/components/shell/PageHeaderContext';

/**
 * /portfolio page. The (app)-group shell handles auth, session-init,
 * the claim-prompt modal, and the surrounding chrome — this page just
 * declares its title and renders the dashboard, which reads `me` +
 * `portfolio` from the session context.
 */
export default function PortfolioPage() {
  usePageTitle('Your Portfolio');
  return <PortfolioBoard />;
}
