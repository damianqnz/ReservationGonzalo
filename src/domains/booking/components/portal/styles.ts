/** Touch feedback and focus ring shared by the guest's buttons and button-like links. */
export const pressable =
  'touch-manipulation select-none [-webkit-touch-callout:none] [-webkit-tap-highlight-color:transparent] transition-transform duration-150 ease-out active:scale-[0.97] motion-reduce:transition-none motion-reduce:active:scale-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary'

export const card = 'rounded-2xl border border-line bg-surface p-5'

/** Full-height guest screen that clears the notch and the home indicator. */
export const screen =
  'min-h-dvh bg-background text-text-main pt-[env(safe-area-inset-top)] pb-[calc(2rem+env(safe-area-inset-bottom))] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]'
