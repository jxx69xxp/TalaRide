import { Card } from '@/components/ui/Card'

export function IosInstallGuide({ tooOld = false }: { tooOld?: boolean }) {
  if (tooOld) return <p className="text-muted">Requires iOS 16.4 or newer. Update your iPhone to turn on notifications.</p>
  return (
    <Card className="flex flex-col gap-2">
      <p className="font-medium">To get notifications on iPhone, add TalaRide to your Home Screen first:</p>
      <ol className="list-decimal pl-5 text-muted">
        <li>Tap the Share button in Safari.</li>
        <li>Tap Add to Home Screen.</li>
        <li>Open TalaRide from the new Home Screen icon.</li>
        <li>Come back to Settings and tap Enable notifications.</li>
      </ol>
    </Card>
  )
}
