// The security lane's settings, read from the environment in this one place. No database here: proxy.ts imports it.
//   S3_PUBLIC_ORIGIN  the bucket's address as browsers see it (https://files.example.com). Wins when set.
//   DESK_STORAGE=s3 with S3_ENDPOINT / S3_BUCKET / S3_REGION  used to work the bucket's address out otherwise.
//   S3_FORCE_PATH_STYLE=1  the bucket is addressed as endpoint/bucket/key (Supabase Storage, MinIO): the endpoint's
//                          origin is the only one browsers use.
//   DESK_PUBLIC_URL   the address people use (https://desk.example.com); its host is accepted as a form's origin.

export const isProduction = process.env.NODE_ENV === 'production'
export const isDevelopment = process.env.NODE_ENV === 'development'

function originOf(url: string | undefined): string | null {
  if (!url) return null
  try {
    const u = new URL(url)
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.origin : null
  } catch {
    return null
  }
}

/** Every origin browsers upload to and play from directly. Empty when files go through the app. */
function storageOrigins(): string[] {
  const named = originOf(process.env.S3_PUBLIC_ORIGIN)
  if (named) return [named]
  if (process.env.DESK_STORAGE !== 's3') return []
  const bucket = (process.env.S3_BUCKET ?? '').trim()
  const endpoint = originOf(process.env.S3_ENDPOINT)
  if (endpoint) {
    // Path-style (endpoint/bucket/key): browsers only ever talk to the endpoint's origin.
    const pathStyle = (process.env.S3_FORCE_PATH_STYLE ?? '').trim().toLowerCase()
    if (pathStyle === '1' || pathStyle === 'true' || pathStyle === 'yes') return [endpoint]
    // Otherwise the bucket may be addressed either way (endpoint/bucket/key or bucket.endpoint/key): allow both.
    const out = [endpoint]
    if (bucket && /^[a-z0-9.-]{3,63}$/.test(bucket)) {
      const u = new URL(endpoint)
      out.push(`${u.protocol}//${bucket}.${u.host}`)
    }
    return out
  }
  const region = (process.env.S3_REGION ?? process.env.AWS_REGION ?? '').trim()
  if (!bucket || !/^[a-z0-9-]{2,30}$/.test(region)) return []
  return [`https://${bucket}.s3.${region}.amazonaws.com`, `https://s3.${region}.amazonaws.com`]
}

export const STORAGE_ORIGINS: readonly string[] = storageOrigins()

/** The host in DESK_PUBLIC_URL, or null. */
export const PUBLIC_HOST: string | null = (() => {
  const o = originOf(process.env.DESK_PUBLIC_URL)
  return o ? new URL(o).host.toLowerCase() : null
})()

/** The session cookie's names: the plain one (local, http) and the __Host- one (https). */
export const SESSION_COOKIES = ['ddesk_session', '__Host-ddesk_session'] as const
