// Crewly logo: rounded app-icon square in the accent colour, with a bold white "C"
// whose opening holds a checkmark. Original artwork; scales to any size.
export default function CrewlyLogo({ size = 56, className = "", title = "Crewly" }) {
  return (
    <svg
      className={`crewly-logo ${className}`}
      width={size}
      height={size}
      viewBox="0 0 64 64"
      role="img"
      aria-label={title}
    >
      <defs>
        <linearGradient id="crewly-shine" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity=".28" />
          <stop offset=".55" stopColor="#fff" stopOpacity="0" />
          <stop offset="1" stopColor="#000" stopOpacity=".18" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="16" style={{ fill: "var(--blue, #3b82f6)" }} />
      <rect width="64" height="64" rx="16" fill="url(#crewly-shine)" />
      {/* the C: a thick arc open on the right */}
      <path
        d="M40 19.7 A16.5 16.5 0 1 0 40 44.3"
        fill="none"
        stroke="#fff"
        strokeWidth="8"
        strokeLinecap="round"
      />
      {/* the checkmark tucked into the C's opening */}
      <path
        d="M37.5 28 L43 33.5 L54 21"
        fill="none"
        stroke="#fff"
        strokeWidth="6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
