// An amount typed into a form, in whole rupees: '9,00,000' and '₹900000' both read 900000; an empty box reads null.
// Anything else reads NaN, which the library refuses with its own words ('Write the amount in whole rupees.').
export function amountOf(typed: string): number | null {
  const plain = typed.replace(/[\s,₹]/g, '')
  return plain === '' ? null : Number(plain)
}
