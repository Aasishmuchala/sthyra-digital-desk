'use client'
// What every Template table shares: a cell whose input carries a visually hidden label, the Stage picker, and the
// buttons at a row's end ("Save", then quiet "Move up", "Move down", "Remove"), with the row's refusal under them.
//   <Cell id={`${p}-name`} label={`Name, ${s.name}`}><input id={`${p}-name`} … /></Cell>
import type { ReactNode } from 'react'
import { ActError } from '@/components/ui/useAct'

export type StageOption = { id: string; name: string }

export function Cell({ id, label, children }: { id: string; label: string; children: ReactNode }) {
  return (
    <div className="field">
      <label className="sr" htmlFor={id}>{label}</label>
      {children}
    </div>
  )
}

/** A select of the Template's Stages, with "No Stage" first (value ''). */
export function StageSelect({ id, value, onChange, stages, none = 'No Stage' }: {
  id: string
  value: string
  onChange: (v: string) => void
  stages: StageOption[]
  none?: string
}) {
  return (
    <select id={id} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">{none}</option>
      {stages.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
    </select>
  )
}

/** The end of a row: "Save" and the quiet buttons, then "Saved" or the refusal as the library wrote it. */
export function RowEnd({ pending, error, saved, onSave, onRemove, children }: {
  pending: boolean
  error: string
  saved: boolean
  onSave: () => void
  onRemove: () => void
  /** "Move up" and "Move down", for Stages. */
  children?: ReactNode
}) {
  return (
    <>
      <div className="row" style={{ gap: 8 }}>
        <button className="btn sm" type="button" disabled={pending} onClick={onSave}>Save</button>
        {children}
        <button className="btn sm quiet" type="button" disabled={pending} onClick={onRemove}>Remove</button>
      </div>
      {saved && !error && <p className="small" role="status" style={{ marginTop: 6 }}>Saved</p>}
      <ActError error={error} />
    </>
  )
}
