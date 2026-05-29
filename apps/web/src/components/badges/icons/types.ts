/**
 * Shared prop type for all five tier icon components. Lives in its
 * own file so the icons + the index barrel can both import it
 * without a circular dep.
 */
export type BadgeIconProps = {
  size?: number;
  className?: string;
  /** Override the default tier name used as the SVG `<title>` for a11y. */
  title?: string;
};
