import {
  BadgeCheck,
  Coins,
  ImagePlus,
  Layers,
  type LucideIcon,
  Palette,
  PencilLine,
  RefreshCcw,
  ShieldCheck,
  Sparkles,
  Trophy,
  UserCircle2,
} from 'lucide-react';

/**
 * Canonical VIP perk list. Shared between the "Everything VIP unlocks"
 * upsell modal and the "Cancel VIP" confirmation modal so the perks
 * you see when buying are the SAME perks the cancel screen warns
 * you'll lose — no inconsistency between the two surfaces. Order
 * matters: the top three are the headline value props (clans,
 * custom stock images, 1% fees); everything below is polish-tier.
 */
export type VipFeature = {
  icon: LucideIcon;
  title: string;
  description: string;
};

export const VIP_FEATURES: VipFeature[] = [
  {
    icon: ShieldCheck,
    title: 'Clans — private VIP groups with their own stocks',
    description:
      'Create or join a clan: invite-only or public, with your own roster, chat, scoped stocks, and leaderboards. Members get system-message updates when people join, leave, or get kicked.',
  },
  {
    icon: ImagePlus,
    title: 'Custom images on your stocks',
    description:
      'Upload your own PNG / JPG / WebP straight onto the stock tile. When an image is set, your picked color tints the display name; otherwise the tile renders as two shades of your color.',
  },
  {
    icon: Coins,
    title: '1% trading fees',
    description: 'Down from 3%. Every buy and sell is cheaper for as long as you stay subscribed.',
  },
  {
    icon: Layers,
    title: '30 stock creations / month',
    description: 'Free users get 10. Run more memes, kill more dead ones — three times the swing.',
  },
  {
    icon: Palette,
    title: 'Stock color picker',
    description:
      'Curated brand palette for every stock you launch. Drives the tile background + abbreviation when no image is set, or tints the display name when one is.',
  },
  {
    icon: Layers,
    title: 'Display-name font picker',
    description:
      "Pick the typography for your stock's display name (display, body, or mono). The rest of the UI keeps its standard fonts so your name stands out.",
  },
  {
    icon: BadgeCheck,
    title: 'Verified checkmark — toggleable',
    description:
      'Stocks you create get a lime checkmark next to the ticker. Toggle it on or off per stock from the branding page.',
  },
  {
    icon: PencilLine,
    title: 'Edit your stocks after publishing',
    description:
      "Change the color, font, image, description, and verified checkmark on stocks you've already launched. Free creators are locked in at create time.",
  },
  {
    icon: UserCircle2,
    title: 'Profile picture upload',
    description:
      'Upload a real image for your avatar — PNG / JPG / WebP, auto-cropped to a 512×512 square. Shows next to your @handle everywhere: cards, leaderboards, comments, holders.',
  },
  {
    icon: Sparkles,
    title: 'Username color',
    description:
      'Pick from 20 curated colors for your @handle. Renders everywhere your handle shows up — comments, leaderboards, your stock cards, even when others tag you. Defaults stay neutral until you turn it on.',
  },
  {
    icon: RefreshCcw,
    title: 'Infinite username changes',
    description: "Rebrand whenever. Free users are capped — VIPs aren't.",
  },
  {
    icon: Trophy,
    title: 'A direct shot at Silver, Gold, Platinum prestige badges',
    description:
      'VIP unlocks the paid path on Silver (active sub), Gold (90 days of VIP), and Platinum (365 days). Yearly grants the full 365 at checkout — Platinum on day one.',
  },
];
