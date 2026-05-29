'use client';

import { type ReactNode, createContext, useContext, useEffect, useMemo, useState } from 'react';

type PageHeaderState = {
  title: string;
  actions: ReactNode;
  setTitle: (title: string) => void;
  setActions: (actions: ReactNode) => void;
};

const PageHeaderContext = createContext<PageHeaderState | null>(null);

export function PageHeaderProvider({ children }: { children: ReactNode }) {
  const [title, setTitle] = useState<string>('');
  const [actions, setActions] = useState<ReactNode>(null);

  const value = useMemo<PageHeaderState>(
    () => ({ title, actions, setTitle, setActions }),
    [title, actions],
  );

  return <PageHeaderContext.Provider value={value}>{children}</PageHeaderContext.Provider>;
}

export function usePageHeader(): PageHeaderState {
  const ctx = useContext(PageHeaderContext);
  if (!ctx) {
    throw new Error('usePageHeader must be used inside <PageHeaderProvider />');
  }
  return ctx;
}

/**
 * Convenience hook for pages: declare your title once, the shell's top
 * bars read it. Clears on unmount so a page that navigates away doesn't
 * leave its title stamped on the next page during the brief render gap.
 */
export function usePageTitle(title: string): void {
  const { setTitle } = usePageHeader();
  useEffect(() => {
    setTitle(title);
    return () => setTitle('');
  }, [title, setTitle]);
}

/**
 * Same shape as usePageTitle but for the right-side action slot. The
 * top bars render whatever ReactNode the active page declares (Share
 * buttons, Settings cogs, etc.). Defensively cleared on unmount.
 */
export function usePageActions(actions: ReactNode): void {
  const { setActions } = usePageHeader();
  useEffect(() => {
    setActions(actions);
    return () => setActions(null);
  }, [actions, setActions]);
}
