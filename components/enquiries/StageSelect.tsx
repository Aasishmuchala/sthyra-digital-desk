'use client'
// An open Enquiry's Stage on its panel, as a select among the three open Stages (New, Discovery, Proposal sent) with
// "Change stage": it moves either way, as setEnquiryStage allows. Won and Lost keep their own controls.
import { useState } from 'react'
import { ActError, useAct } from '@/components/ui/useAct'
import { ENQUIRY_STAGES_LABEL, type EnquiryStage } from '@/lib/domain'
import { moveEnquiry } from '@/app/enquiries/actions'

const OPEN: EnquiryStage[] = ['new', 'discovery', 'proposal_sent']

export function StageSelect({ id, stage }: { id: string; stage: EnquiryStage }) {
  const { pending, error, act } = useAct()
  const [to, setTo] = useState<EnquiryStage>(stage)
  return (
    <>
      <span className="row" style={{ gap: 8, alignItems: 'center' }}>
        <span className="field" style={{ display: 'block', flex: '1 1 150px', maxWidth: 200, margin: 0 }}>
          <select aria-label="Stage" value={to} disabled={pending} onChange={(e) => setTo(e.target.value as EnquiryStage)}>
            {OPEN.map((s) => <option key={s} value={s}>{ENQUIRY_STAGES_LABEL[s]}</option>)}
          </select>
        </span>
        <button type="button" className="textbtn" disabled={pending || to === stage} onClick={() => act(() => moveEnquiry(id, to))}>Change stage</button>
      </span>
      <ActError error={error} />
    </>
  )
}
