export function RouteCardSkeleton() {
  return (
    <div className="space-y-3" aria-busy="true" aria-label="Evaluating routes">
      {[0, 1].map((i) => (
        <div key={i} className="card space-y-3 p-4">
          <div className="flex justify-between"><div className="skeleton h-5 w-24" /><div className="skeleton h-5 w-20" /></div>
          <div className="skeleton h-4 w-3/4" /><div className="skeleton h-2 w-full" /><div className="skeleton h-4 w-1/2" />
        </div>
      ))}
    </div>
  )
}
