import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useSearchParams } from 'react-router-dom'
import { useDebounce } from './useDebounce'

const STORAGE_PREFIX = 'listFilters:'

function readStored(path: string): string {
  try {
    return sessionStorage.getItem(STORAGE_PREFIX + path) ?? ''
  } catch {
    return ''
  }
}

function writeStored(path: string, search: string): void {
  try {
    if (search) sessionStorage.setItem(STORAGE_PREFIX + path, search)
    else sessionStorage.removeItem(STORAGE_PREFIX + path)
  } catch {
    // sessionStorage unavailable (private mode etc.) — filters just won't survive a form round-trip.
  }
}

/**
 * Path of a list page including the filters last used in this browser session — for forms that
 * navigate back to the list after save/cancel, so the filtered view is not lost.
 */
export function listPath(path: string): string {
  const stored = readStored(path)
  return stored ? `${path}?${stored}` : path
}

/**
 * List-page filter/search/sort state kept in the URL query string (shareable, survives reload and
 * the browser back button). Only values that differ from `defaults` are written to the URL.
 * `defaults` must be a module-level constant (stable identity). The current query string is also
 * remembered per path for `listPath()`.
 */
export function useUrlFilters<K extends string>(defaults: Record<K, string>) {
  const [searchParams, setSearchParams] = useSearchParams()
  const { pathname } = useLocation()

  const values = useMemo(() => {
    const result = { ...defaults }
    for (const key of Object.keys(defaults) as K[]) {
      const value = searchParams.get(key)
      if (value !== null) result[key] = value
    }
    return result
  }, [defaults, searchParams])

  // Several keys change in one update: React Router's functional setSearchParams is not queued,
  // so callers that need to change e.g. sort + direction must do it in a single call.
  const setFilters = useCallback(
    (patch: Partial<Record<K, string>>) => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev)
          for (const key of Object.keys(patch) as K[]) {
            const value = patch[key] ?? ''
            if (value === '' || value === defaults[key]) next.delete(key)
            else next.set(key, value)
          }
          return next
        },
        { replace: true },
      )
    },
    [defaults, setSearchParams],
  )

  const reset = useCallback(() => setSearchParams(new URLSearchParams(), { replace: true }), [setSearchParams])

  useEffect(() => {
    writeStored(pathname, searchParams.toString())
  }, [pathname, searchParams])

  // Sorting (keys `sort` + `dir`) is not a filter, but "zurücksetzen" must also be offered when only the sort differs.
  const sortActive = (['sort', 'dir'] as string[]).some(
    (key) => key in defaults && values[key as K] !== defaults[key as K],
  )
  const activeFilterCount = (Object.keys(defaults) as K[]).filter(
    (key) => key !== 'sort' && key !== 'dir' && values[key] !== defaults[key],
  ).length
  const resetCount = activeFilterCount + (sortActive ? 1 : 0)

  return { values, setFilters, reset, activeFilterCount, resetCount }
}

/**
 * Text for a search box backed by a URL value. The input keeps its own local state so typing is never
 * re-read from router state (which can drop characters/caret under React Router's transitions); the URL
 * is updated after a short pause. External changes (reset, back button) flow back into the input.
 */
export function useDebouncedUrlText(urlValue: string, setUrlValue: (value: string) => void, delayMs = 250) {
  const [text, setText] = useState(urlValue)
  const lastWritten = useRef(urlValue)
  const setterRef = useRef(setUrlValue)
  useEffect(() => {
    setterRef.current = setUrlValue
  })

  useEffect(() => {
    if (urlValue !== lastWritten.current) {
      lastWritten.current = urlValue
      setText(urlValue)
    }
  }, [urlValue])

  const debounced = useDebounce(text, delayMs)
  useEffect(() => {
    if (debounced !== lastWritten.current) {
      lastWritten.current = debounced
      setterRef.current(debounced)
    }
  }, [debounced])

  return [text, setText] as const
}
