// Every call from the browser goes to our own API with a relative URL
// (see the proxy note in vite.config.ts), so this one helper covers them all.

// The shape ASP.NET Core uses for errors (RFC 9457), from Results.Problem().
type ProblemDetails = { title?: string; detail?: string }

// GET a URL and parse the JSON body as T.
// On a non-2xx response it throws an Error whose message is the most useful
// text available: the API's ProblemDetails `detail`, else its `title`, else the
// HTTP status. The `as T` is a promise to TypeScript, not a check: nothing
// validates at runtime that the JSON really matches T.
export async function getJson<T>(url: string, signal: AbortSignal): Promise<T> {
  const res = await fetch(url, { signal })
  if (!res.ok) {
    throw new Error(await errorMessage(res))
  }
  return (await res.json()) as T
}

async function errorMessage(res: Response): Promise<string> {
  const fallback = `HTTP ${res.status}`
  // Only our API sends problem+json. A 5xx without it came from something in
  // between, usually Vite's dev proxy when the API isn't running.
  if (!res.headers.get('content-type')?.includes('application/problem+json')) {
    return res.status >= 500
      ? `No response from the API (${fallback}). Is it running?`
      : fallback
  }
  try {
    const problem = (await res.json()) as ProblemDetails
    return problem.detail ?? problem.title ?? fallback
  } catch {
    return fallback
  }
}
