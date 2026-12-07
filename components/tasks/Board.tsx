'use client'
// The board: four lanes (To do, In progress, In review, Done). A card moves two ways, both through setTaskState:
// dragged onto another lane (the browser's own drag events, for a mouse), or by its "State of <title>" control (a
// select, which works on a phone and by keyboard). A card is movable only when the row's `can.state` is true; the
// page works out each card's words on the server, so nothing here formats a date.
import Link from 'next/link'
import { useRef, useState } from 'react'
import { TASK_STATES, TASK_STATES_LABEL, type TaskState } from '@/lib/domain'
import { Avatar } from '@/components/ui/Avatar'
import { PriorityChip } from '@/components/ui/Chips'
import { Empty } from '@/components/ui/Empty'
import { ActError, useAct } from '@/components/ui/useAct'
import { setTaskState } from '@/app/tasks/actions'
import type { Card } from './types'
import s from './tasks.module.css'

export function Board({ cards, openId }: { cards: Card[]; openId: string | null }) {
  const { pending, error, act } = useAct()
  const [over, setOver] = useState<TaskState | null>(null)
  const [tries, setTries] = useState(0)
  const dragId = useRef<string | null>(null)

  const move = (card: Card, to: TaskState) => {
    if (!card.canState || card.state === to) return
    // On a refusal the control goes back to where the card stands.
    act(async () => {
      const r = await setTaskState(card.id, to)
      if (!r.ok) setTries((n) => n + 1)
      return r
    })
  }

  return (
    <>
      <ActError error={error} />
      <div className={`board ${s.board}`} style={{ marginTop: 12 }}>
        {TASK_STATES.map((state) => {
          const lane = cards.filter((c) => c.state === state)
          return (
            <section
              key={state}
              className="lane"
              aria-labelledby={`lane-${state}`}
              style={over === state ? { borderColor: 'var(--accent)' } : undefined}
              onDragOver={(e) => {
                if (!dragId.current) return
                e.preventDefault()
                e.dataTransfer.dropEffect = 'move'
                if (over !== state) setOver(state)
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(null)
              }}
              onDrop={(e) => {
                e.preventDefault()
                const id = dragId.current
                dragId.current = null
                setOver(null)
                const card = cards.find((c) => c.id === id)
                if (card) move(card, state)
              }}
            >
              <div className="lane-head">
                <h3 className="h3" id={`lane-${state}`}>{TASK_STATES_LABEL[state]}</h3>
                <span className="code">{lane.length}</span>
              </div>
              {lane.map((c) => (
                <article
                  key={c.id}
                  className={c.state === 'done' ? 'card done' : 'card'}
                  aria-current={c.id === openId ? 'true' : undefined}
                  draggable={c.canState && !pending}
                  style={{ padding: '12px 14px', marginTop: 8, cursor: c.canState ? undefined : 'default' }}
                  onDragStart={(e) => {
                    dragId.current = c.id
                    e.dataTransfer.effectAllowed = 'move'
                    e.dataTransfer.setData('text/plain', c.id)
                  }}
                  onDragEnd={() => {
                    dragId.current = null
                    setOver(null)
                  }}
                >
                  <Link className={c.state === 'done' ? 'card-open card-title' : 'card-open'} href={c.href} style={{ fontSize: 14 }} draggable={false}>
                    {c.title}
                  </Link>
                  <p className="card-meta" style={{ marginTop: 4 }}>
                    <span className="code">{c.projectCode}</span> · {c.category}
                  </p>
                  {c.parentTitle ? <p className="card-meta" style={{ marginTop: 2 }}>Subtask of {c.parentTitle}</p> : null}
                  <div className="row" style={{ marginTop: 8 }}>
                    {c.assignee ? (
                      <>
                        <Avatar name={c.assignee} beside small />
                        <span style={{ fontSize: 13 }}>{c.assignee}</span>
                      </>
                    ) : (
                      <span className="small">No assignee</span>
                    )}
                    {c.state === 'done' ? (
                      <span className="small" style={{ marginLeft: 'auto' }}>{c.doneText}</span>
                    ) : (
                      <PriorityChip priority={c.priority} style={{ marginLeft: 'auto' }} />
                    )}
                  </div>
                  {c.state === 'in_review' && c.reviewer ? <p className="card-meta" style={{ marginTop: 6 }}>Reviewer: {c.reviewer}</p> : null}
                  {c.state !== 'done' ? (
                    <div className="row" style={{ marginTop: 8, fontSize: 13, color: c.late ? undefined : 'var(--ink2)' }}>
                      <span className={c.late ? 'late' : undefined}>{c.dueText}</span>
                      {c.blockedBy > 0 ? <span className="chip" style={{ marginLeft: 'auto' }}>Blocked by {c.blockedBy}</span> : null}
                      {c.subtasksTotal > 0 ? (
                        <span className="chip mute" style={{ marginLeft: c.blockedBy > 0 ? undefined : 'auto' }}>
                          {c.subtasksDone} of {c.subtasksTotal}<span className="sr"> subtasks done</span>
                        </span>
                      ) : null}
                    </div>
                  ) : null}
                  {c.canState ? (
                    <div className={s.stateRow}>
                      <select
                        key={`${c.state} ${tries}`}
                        aria-label={`State of ${c.title}`}
                        defaultValue={c.state}
                        disabled={pending}
                        onChange={(e) => move(c, e.target.value as TaskState)}
                      >
                        {TASK_STATES.map((x) => <option key={x} value={x}>{TASK_STATES_LABEL[x]}</option>)}
                      </select>
                    </div>
                  ) : null}
                </article>
              ))}
              {lane.length === 0 ? <Empty>Nothing here.</Empty> : null}
              {state === 'done' ? <p className="small" style={{ margin: '12px 4px 0' }}>Done in the last 7 days.</p> : null}
            </section>
          )
        })}
      </div>
    </>
  )
}
