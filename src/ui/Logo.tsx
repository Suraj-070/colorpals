const PAINTS = ['#ff5d73', '#ffb23f', '#3ecf8e', '#3da9fc', '#8b6cff']

/** The brand: a little palette beside the name. */
export function Logo({ className = '' }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2.5 ${className}`}>
      <svg viewBox="0 0 32 32" aria-hidden="true" className="h-9 w-9">
        <rect width="32" height="32" rx="10" fill="#18172c" />
        {PAINTS.map((paint, i) => (
          <circle key={paint} cx={16 + 8.5 * Math.cos((i * 2 * Math.PI) / 5 - Math.PI / 2)} cy={16 + 8.5 * Math.sin((i * 2 * Math.PI) / 5 - Math.PI / 2)} r="3.7" fill={paint} />
        ))}
      </svg>
      <span className="font-display text-xl font-extrabold tracking-tight">ColorPals</span>
    </span>
  )
}
