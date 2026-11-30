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

// An API error with its HTTP status, so callers can react to 401 (signed out).
export class ApiError extends Error {
  readonly status: number
  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

// POST a command (sign in, toggle a light). Sends the X-Homelab-Request header:
// the API refuses commands without it, because a page on another site can't add
// it (that's the CSRF protection, see api/Auth/ControlsAuth.cs). The sign-in
// cookie goes along automatically: same origin, and JavaScript never sees it.
export async function postCommand(url: string, body?: unknown): Promise<void> {
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'X-Homelab-Request': '1',
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  if (!res.ok) {
    throw new ApiError(await errorMessage(res), res.status)
  }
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
