// The mark is the name in spaced capitals, as every approved mock-up draws it (design/project/*.dc.html): text, not an
// image, so it takes the theme's ink and never needs a filter.
//   <a className="mark" href="/sign-in" style={markStyle(14)}>{MARK}</a>
import type { CSSProperties } from 'react'

export const MARK = 'STHYRA DIGITAL'

/** 12 px in the bar, as the mock-ups have it; the pages with no bar pass a larger size. */
export const markStyle = (size = 12): CSSProperties => ({ fontWeight: 700, fontSize: size, letterSpacing: '0.3em', whiteSpace: 'nowrap' })
