interface StatCardProps {
  title: string
  value: string | number
  change: string
  isPositive: boolean
  icon: string
  color: 'primary' | 'accent' | 'emerald'
}

export default function StatCard({ title, value, change, isPositive, icon, color }: StatCardProps) {
  const colorClasses = {
    primary: 'bg-wash text-text-main',
    accent: 'bg-red-500/10 text-primary',
    emerald: 'bg-emerald-500/10 text-emerald-400',
  }

  const barColor = color === 'accent' ? 'bg-primary/15' : 'bg-wash-strong'

  return (
    <div className="bg-surface rounded-lg border border-line p-4 sm:p-6 shadow-sm relative overflow-hidden group min-w-0">
      <div className="mb-3 flex items-start justify-between gap-2 sm:mb-4">
        <div className={`shrink-0 rounded-lg p-1.5 sm:p-2 ${colorClasses[color]}`}>
          <span className="material-symbols-outlined block text-[20px] leading-none sm:text-[24px]">
            {icon}
          </span>
        </div>
        <span
          className={`min-w-0 max-w-[65%] break-words rounded-md px-1.5 py-0.5 text-right text-[9px] font-medium leading-tight sm:text-xs ${
            isPositive ? 'text-emerald-400 bg-emerald-500/10' : 'text-primary bg-red-500/10'
          }`}
        >
          {change}
        </span>
      </div>
      <p className="break-words text-xs font-medium text-text-muted sm:text-sm">{title}</p>
      <h3 className="mt-1 break-words text-xl font-medium leading-tight tracking-tight text-text-main sm:text-2xl">
        {value}
      </h3>
      <div
        aria-hidden="true"
        className="mt-3 flex h-8 w-full items-end gap-0.5 sm:mt-4 sm:h-12 sm:gap-1"
      >
        {[40, 60, 50, 80, 70, 90].map((h, i) => (
          <div
            key={i}
            className={`flex-1 rounded-t-sm transition-all duration-300 ${barColor}`}
            style={{ height: `${h}%` }}
          ></div>
        ))}
      </div>
    </div>
  )
}
