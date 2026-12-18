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
    primary: 'bg-white/5 text-text-main',
    accent: 'bg-red-500/10 text-primary',
    emerald: 'bg-emerald-500/10 text-emerald-400',
  }

  const barColor = color === 'accent' ? 'bg-primary/10' : 'bg-surface/10'

  return (
    <div className="bg-surface p-6 rounded-lg shadow-sm border border-white/10 relative overflow-hidden group">
      <div className="flex justify-between items-start mb-4">
        <div className={`p-2 rounded-lg ${colorClasses[color]}`}>
          <span className="material-symbols-outlined">{icon}</span>
        </div>
        <span
          className={`text-xs font-bold flex items-center px-2 py-1 rounded-full ${
            isPositive ? 'text-emerald-400 bg-emerald-500/10' : 'text-primary bg-red-500/10'
          }`}
        >
          {change}
        </span>
      </div>
      <p className="text-text-muted text-sm font-medium">{title}</p>
      <h3 className="text-2xl font-bold text-text-main mt-1">{value}</h3>
      <div className="mt-4 h-12 w-full flex items-end gap-1">
        {[40, 60, 50, 80, 70, 90].map((h, i) => (
          <div
            key={i}
            className={`flex-1 ${barColor} rounded-t-sm transition-all duration-300`}
            style={{ height: `${h}%` }}
          ></div>
        ))}
      </div>
    </div>
  )
}
