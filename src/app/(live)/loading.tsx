import { Skeleton } from '@/components/ui/skeleton';

export default function Loading() {
  return <main className="content" aria-busy="true">
    <p role="status" className="sr-only">Loading your workspace</p>
    <div className="page-heading"><div className="grid gap-2"><Skeleton className="h-5 w-40" /><Skeleton className="h-10 w-64" /></div><Skeleton className="h-12 w-72 rounded-full" /></div>
    <div className="summary"><Skeleton className="h-36 rounded-2xl" /><Skeleton className="h-36 rounded-2xl" /><Skeleton className="h-36 rounded-2xl" /></div>
    <div className="overview-grid"><section className="panel area-recent grid gap-3">{[0, 1, 2, 3, 4].map(i => <div key={i} className="flex items-center gap-3"><Skeleton className="size-10 rounded-xl" /><div className="grid flex-1 gap-2"><Skeleton className="h-4 w-1/2" /><Skeleton className="h-3 w-1/3" /></div><Skeleton className="h-4 w-20" /></div>)}</section>
      <section className="panel area-accounts grid gap-3"><Skeleton className="h-5 w-32" /><Skeleton className="h-12" /><Skeleton className="h-12" /></section></div>
  </main>;
}
