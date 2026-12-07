'use client'
// What every Template table shares: fixed columns, a cell whose input carries a visually hidden label, the Stage
// picker, and the row's end ("Save", then the quiet `textbtn`s "Move up", "Move down", "Remove", against the right
// edge), with the row's refusal under them.
//   <Cell id={`${p}-name`} label={`Name, ${s.name}`}><input id={`${p}-name`} … /></Cell>
import type { ReactNode } from 'react'
import { ActError } from '@/components/ui/useAct'
import t from './templates.module.css'

/** The fixed-layout table class and column widths every Template table uses (templates.module.css). */
export const gridClass = `tbl ${t.grid}`
export const textClass = t.text
export const numClass = t.num
export const whenClass = t.when
/** The actions column: wide enough for "Save", "Move up", "Move down" and "Remove" on one line. */
export const END_WIDE = 300
/** The actions column of a table whose rows only "Save" and "Remove". */
export const END = 150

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

/** "Move up" or "Move down" on a Stage's row; a move the row cannot make keeps its room, unseen. */
export function MoveButton({ label, can, pending, onClick }: { label: string; can: boolean; pending: boolean; onClick: () => void }) {
  if (!can) return <span className={`textbtn ${t.hold}`} aria-hidden="true">{label}</span>
  return <button className="textbtn" type="button" disabled={pending} onClick={onClick}>{label}</button>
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
      <div className={t.end}>
        <button className="btn sm" type="button" disabled={pending} onClick={onSave}>Save</button>
        {children}
        <button className="textbtn" type="button" disabled={pending} onClick={onRemove}>Remove</button>
      </div>
      {saved && !error && <p className={`small ${t.said}`} role="status" style={{ marginTop: 6 }}>Saved</p>}
      <ActError error={error} />
    </>
  )
}
