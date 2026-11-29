import type { ShoeEntitlementState } from '../../features/employees/serviceShoeEntitlement'

const STYLES: Record<ShoeEntitlementState, { bg: string; fg: string; label: string }> = {
  eligible: { bg: 'var(--color-badge-green-bg)', fg: 'var(--color-badge-green-fg)', label: 'Anspruch besteht' },
  locked: { bg: 'var(--color-badge-amber-bg)', fg: 'var(--color-badge-amber-fg)', label: 'Gesperrt' },
  none: { bg: 'var(--color-badge-neutral-bg)', fg: 'var(--color-badge-neutral-fg)', label: 'Noch nie bestellt' },
}

export function ShoeEntitlementBadge({ state }: { state: ShoeEntitlementState }) {
  const style = STYLES[state]
  return (
    <span
      className="inline-flex shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold"
      style={{ backgroundColor: style.bg, color: style.fg }}
    >
      {style.label}
    </span>
  )
}
