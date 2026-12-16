interface ResetFiltersButtonProps {
  /** Number of active (non-default) filters; the button is hidden at 0. */
  count: number
  onReset: () => void
}

export function ResetFiltersButton({ count, onReset }: ResetFiltersButtonProps) {
  if (count === 0) return null
  return (
    <button
      type="button"
      onClick={onReset}
      className="rounded-lg border border-black/[0.12] px-3.5 py-1.5 text-[13px] font-bold text-gray-900"
    >
      Filter zurücksetzen ({count})
    </button>
  )
}
