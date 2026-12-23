import type { AppState } from '../useApp.ts'
import { Card } from '../parts.tsx'

/** Shown in place of league content until a league is available. */
export function Loading({ app }: { app: AppState }) {
  const none = app.summaries.data?.length === 0 && !app.summaries.loading
  if (none) return <Card title="No leagues found"><p className="text-dim">Sleeper lists no NFL leagues for {app.prefs.user?.name} this season or last.</p></Card>
  if (app.league.error || app.summaries.error) return null
  return <Card><p className="text-dim">Loading your league.</p></Card>
}
