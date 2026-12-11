// Sprint Control mark: two forward chevrons on the accent tile. Same art as public/favicon.svg.
export default function Logo({ size = 28, className }) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" focusable="false">
      <rect width="64" height="64" rx="14" fill="#1B5E8C" />
      <g fill="none" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round">
        <path d="M16 18l14 14-14 14" stroke="#fff" />
        <path d="M32 18l14 14-14 14" stroke="#E0A44A" />
      </g>
    </svg>
  );
}
