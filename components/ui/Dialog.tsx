'use client'
// A button that opens a modal dialog (the browser's own <dialog>, opened with showModal()): its first field takes the
// keyboard, Esc or Close shuts it and focus goes back to the button. The dialog is named by its heading, so a test finds it with
// getByRole('dialog', { name: 'Add a client' }). What is inside is made fresh each time it opens.
//   <Dialog title="Add a client" trigger="New client" triggerClass="btn solid" startOpen={sp.new === '1'}><ClientForm /></Dialog>
// A form inside shuts it after a save: const close = useDialogClose(); act(() => addClient(input), () => close()).
import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react'
import s from './ui.module.css'

const CloseContext = createContext<() => void>(() => {})

/** The fields a person can type in or choose from, in the order they are drawn. */
const FIRST_FIELD = 'input:not([type="hidden"]):not([disabled]), select:not([disabled]), textarea:not([disabled])'

/** Inside a Dialog: a function that shuts it (focus goes back to its button). Outside one it does nothing. */
export function useDialogClose(): () => void {
  return useContext(CloseContext)
}

export function Dialog({
  title,
  trigger,
  triggerClass = 'btn',
  startOpen = false,
  closeLabel = 'Close',
  onClosed,
  children,
}: {
  /** The heading, which is also the dialog's name. */
  title: string
  /** The words on the button that opens it. `null`: no button of its own; the caller draws the Dialog with `startOpen`
   *  when it is wanted and takes it away in `onClosed`. */
  trigger: string | null
  triggerClass?: string
  /** Open as soon as the page loads (for a '?new=1' link). */
  startOpen?: boolean
  /** The words on the button in its corner ('Close', 'Cancel'). */
  closeLabel?: string
  /** Called after it shuts (Esc, its corner button, or a form's close after a save). */
  onClosed?: () => void
  children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(startOpen)
  const id = useId()

  const show = useCallback(() => {
    setOpen(true)
    if (!ref.current?.open) ref.current?.showModal()
  }, [])
  const close = useCallback(() => {
    if (ref.current?.open) ref.current.close()
  }, [])

  useEffect(() => {
    if (startOpen && !ref.current?.open) ref.current?.showModal()
  }, [startOpen])

  // Once it is open and what is inside is drawn, the first field takes the keyboard, so typing can start at once.
  // A dialog with no field (a confirmation) keeps the browser's own choice, its corner button.
  useEffect(() => {
    if (open) ref.current?.querySelector<HTMLElement>(FIRST_FIELD)?.focus()
  }, [open])

  return (
    <>
      {trigger !== null ? (
        <button ref={button} type="button" className={triggerClass} aria-haspopup="dialog" onClick={show}>
          {trigger}
        </button>
      ) : null}
      <dialog
        ref={ref}
        className={s.dialog}
        aria-labelledby={id}
        onClose={() => {
          setOpen(false)
          button.current?.focus()
          onClosed?.()
        }}
      >
        <div className={s.dialogHead}>
          <h2 className="h2" id={id}>{title}</h2>
          <button type="button" className="btn quiet sm" onClick={close}>{closeLabel}</button>
        </div>
        <CloseContext.Provider value={close}>{open ? children : null}</CloseContext.Provider>
      </dialog>
    </>
  )
}
