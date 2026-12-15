type BastionLogoProps = {
  size?: "sm" | "md" | "lg";
  showWordmark?: boolean;
  className?: string;
};

const sizes = {
  sm: { box: 26, icon: 16 },
  md: { box: 32, icon: 20 },
  lg: { box: 44, icon: 28 },
};

/**
 * The Bastion mark: an angular hexagonal bastion — the fortified salient of a star fort —
 * carrying a verification check. Straight edges only, so it stays legible as a 16px favicon
 * and reads as "checked and held" rather than the padlock cliché.
 */
function BastionMark({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M12 2.75 20.25 6.25V12.1L12 21.25 3.75 12.1V6.25z"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <path
        d="M8.35 11.7 10.9 14.3 15.9 9.1"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function BastionLogo({ size = "md", showWordmark = false, className = "" }: BastionLogoProps) {
  const dim = sizes[size];

  const tile = (
    <span className="brand-tile" style={{ width: dim.box, height: dim.box }}>
      <BastionMark size={dim.icon} />
    </span>
  );

  if (!showWordmark) {
    return <span className={`inline-flex shrink-0 ${className}`}>{tile}</span>;
  }

  return (
    <span className={`brand ${className}`}>
      {tile}
      <span className="brand-text">
        <span className="brand-name">Bastion</span>
        <span className="brand-tag">Local security review</span>
      </span>
    </span>
  );
}
