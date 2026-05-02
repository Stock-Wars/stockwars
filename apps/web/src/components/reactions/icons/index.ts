import type { ReactionType } from '@stockwars/api-client';
import type { FC } from 'react';
import { BagIcon } from './BagIcon';
import { DumpIcon } from './DumpIcon';
import { HoldIcon } from './HoldIcon';
import { PumpIcon } from './PumpIcon';
import { RektIcon } from './RektIcon';
import { SendIcon } from './SendIcon';

export type ReactionIconProps = { size?: number; className?: string };

export const REACTION_ICONS: Record<ReactionType, FC<ReactionIconProps>> = {
  SEND: SendIcon,
  REKT: RektIcon,
  HOLD: HoldIcon,
  PUMP: PumpIcon,
  DUMP: DumpIcon,
  BAG: BagIcon,
};

export const REACTION_LABELS: Record<ReactionType, string> = {
  SEND: 'Send',
  REKT: 'Rekt',
  HOLD: 'Hold',
  PUMP: 'Pump',
  DUMP: 'Dump',
  BAG: 'Bag',
};

/** Display order for the popover and any inline iteration. */
export const REACTION_ORDER: ReactionType[] = ['SEND', 'PUMP', 'HOLD', 'BAG', 'DUMP', 'REKT'];

export { BagIcon, DumpIcon, HoldIcon, PumpIcon, RektIcon, SendIcon };
