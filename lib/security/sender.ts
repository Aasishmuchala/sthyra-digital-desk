// Where a request came from, read one way everywhere (sign-in limits, "Forgotten your password?", the activity record).
// The address added by our own proxy is the LAST one in x-forwarded-for; earlier ones are whatever the visitor sent,
// so trusting them would let anyone dodge a per-sender count by inventing a new address each try.
//   senderAddress(head.get('x-forwarded-for'), head.get('x-real-ip'), 'local')

/** The last x-forwarded-for entry, else x-real-ip, else `fallback`. */
export function senderAddress<F extends string | null>(forwardedFor: string | null, realIp: string | null, fallback: F): string | F {
  const hops = (forwardedFor ?? '').split(',').map((s) => s.trim()).filter(Boolean)
  return hops.at(-1) || realIp?.trim() || fallback
}
