import { fetchSettingsOptions, saveSettings } from '@/domains/invoicing/lib/dashboard/settingsApi'
import {
  buildPatch,
  isExemptionCode,
  needsExemption,
  rebase,
  toDraft,
  type SettingsDraft,
} from '@/domains/invoicing/lib/dashboard/settingsForm'
import type { InvoicingSettingsData } from '@/domains/invoicing/types/dashboard'

export interface SettingsState {
  saved: InvoicingSettingsData | null
  draft: SettingsDraft
  busy: 'saving' | 'reloading' | null
  result: { ok: boolean; messageKey: string; code?: string } | null
  /** A save that touched automatic issuing got no answer: the server may hold either value */
  autoIssueUnknown: boolean
}

export function pendingPatch({ saved, draft, autoIssueUnknown }: SettingsState) {
  const patch = buildPatch(saved, draft)
  return autoIssueUnknown ? { ...patch, autoIssue: draft.autoIssue } : patch
}

/** Answers that do not tell whether the write happened. */
const NO_ANSWER: ReadonlySet<string> = new Set(['settings.refusals.network', 'feedback.server'])

export function createSettingsStore(initial: InvoicingSettingsData | null) {
  let state: SettingsState = {
    saved: initial,
    draft: toDraft(initial),
    busy: null,
    result: null,
    autoIssueUnknown: false,
  }
  /** The host used the switch since the values were last taken from the server */
  let choseAutoIssue = false
  const listeners = new Set<() => void>()
  const set = (changes: Partial<SettingsState>) => {
    state = { ...state, ...changes }
    listeners.forEach((listener) => listener())
  }

  // Nothing is taken while a request is in flight: its answer replaces the draft
  return {
    getState: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    edit(changes: Partial<SettingsDraft>) {
      if (state.busy) return
      if (changes.autoIssue !== undefined) choseAutoIssue = true
      set({ draft: { ...state.draft, ...changes }, result: null })
    },
    discard() {
      if (state.busy) return
      choseAutoIssue = false
      set({ draft: toDraft(state.saved), result: null })
    },
    dismiss() {
      set({ result: null })
    },
    /** True once the settings were stored. */
    async save({ confirm, send = saveSettings }: { confirm: () => boolean; send?: typeof saveSettings }) {
      const { draft, busy } = state
      if (busy) return false
      if (needsExemption(draft) && !isExemptionCode(draft.exemptionCode)) {
        set({ result: { ok: false, messageKey: 'settings.refusals.EXEMPTION_REQUIRED' } })
        return false
      }
      const patch = pendingPatch(state)
      if (patch.autoIssue && !confirm()) return false
      set({ busy: 'saving', result: null })
      const answer = await send(patch)
      if (!answer.ok) {
        const unknown = patch.autoIssue !== undefined && NO_ANSWER.has(answer.messageKey)
        set({ busy: null, result: answer, autoIssueUnknown: state.autoIssueUnknown || unknown })
        return false
      }
      const saved = answer.data.settings
      choseAutoIssue = false
      const result = { ok: true, messageKey: 'settings.saved' }
      set({ saved, draft: toDraft(saved), busy: null, result, autoIssueUnknown: false })
      return true
    },
    /** The answer, for the options that come with it; null when nothing was asked. */
    async reload(load: typeof fetchSettingsOptions = fetchSettingsOptions) {
      if (state.busy) return null
      set({ busy: 'reloading', result: null })
      const answer = await load()
      if (!answer.ok) {
        set({ busy: null, result: answer })
        return answer
      }
      const fresh = answer.data.settings
      const rebased = rebase(toDraft(state.saved), state.draft, toDraft(fresh))
      // Back on its old value the switch is no edit, but it is still what the host last chose
      const draft = choseAutoIssue ? { ...rebased, autoIssue: state.draft.autoIssue } : rebased
      set({ saved: fresh, draft, busy: null, result: null, autoIssueUnknown: false })
      return answer
    },
  }
}
