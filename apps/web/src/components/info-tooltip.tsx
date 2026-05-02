'use client';

import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { Info } from 'lucide-react';

/**
 * Inline info icon + Radix tooltip. Drop this next to a label whose meaning
 * isn't obvious to a teen who hasn't traded before. Uses the lowercase `i`
 * (curiosity) instead of `?` (which reads as "something is wrong").
 *
 * Reuses Radix under the hood so touch / hover / keyboard focus all work
 * without us reinventing them. Each instance owns its own Tooltip.Root so
 * a single TooltipProvider wraps both the trigger and content.
 *
 * Phase 2.5 Fix 6: see the prompt for the canonical 9 placement sites and
 * exact copy. Don't sprinkle this onto every label — concept jargon only.
 */
export function InfoTooltip({ content, className }: { content: string; className?: string }) {
  return (
    <TooltipProvider delayDuration={200}>
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            aria-label={content}
            className={`inline-flex h-4 w-4 items-center justify-center text-brand-textSecondary transition-colors hover:text-brand-textPrimary focus-visible:text-brand-textPrimary focus-visible:outline-none cursor-help ${className ?? ''}`}
          >
            <Info size={14} aria-hidden="true" />
          </button>
        </TooltipTrigger>
        <TooltipContent>{content}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
