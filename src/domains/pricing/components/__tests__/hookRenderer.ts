import type { ReactElement, ReactNode } from 'react'

/**
 * Renders function components with their state kept between renders. The project has no
 * DOM test environment, so tests mock React's hooks with these and read the element tree.
 */
type Props = Record<string, unknown> & { children?: ReactNode }
export type Node = ReactElement<Props>

const slots = new Map<string, unknown>()
let effects: (() => void)[] = []
let path = ''
let index = 0

const nextKey = () => `${path}:${index++}`
const changed = (a?: unknown[], b?: unknown[]) => !a || !b || a.some((v, i) => !Object.is(v, b[i]))

export const hooks = {
  useState(initial: unknown) {
    const key = nextKey()
    if (!slots.has(key)) slots.set(key, typeof initial === 'function' ? (initial as () => unknown)() : initial)
    const set = (next: unknown) =>
      slots.set(key, typeof next === 'function' ? (next as (v: unknown) => unknown)(slots.get(key)) : next)
    return [slots.get(key), set]
  },
  useRef(initial: unknown) {
    const key = nextKey()
    if (!slots.has(key)) slots.set(key, { current: initial })
    return slots.get(key)
  },
  useEffect(effect: () => unknown, deps?: unknown[]) {
    const key = nextKey()
    if (!changed(slots.get(key) as unknown[] | undefined, deps)) return
    slots.set(key, deps)
    effects.push(() => void effect())
  },
}

function expand(node: ReactNode, at: string): Node[] {
  if (Array.isArray(node)) return node.flatMap((child, i) => expand(child, `${at}.${i}`))
  if (!node || typeof node !== 'object' || !('props' in node)) return []
  const element = node as Node
  if (typeof element.type === 'function') {
    path = `${at}/${element.type.name}`
    index = 0
    return expand((element.type as (props: Props) => ReactNode)(element.props), path)
  }
  return [element, ...expand(element.props.children, `${at}.c`)]
}

export function reset() {
  slots.clear()
  effects = []
}

/** Renders, runs the pending effects, and repeats until their fetches have settled. */
export async function settle(root: Node): Promise<Node[]> {
  let tree: Node[] = []
  for (let pass = 0; pass < 6; pass++) {
    tree = expand(root, 'root')
    effects.splice(0).forEach((run) => run())
    await new Promise((done) => setImmediate(done))
  }
  return tree
}

export function textOf(node: ReactNode): string {
  if (Array.isArray(node)) return node.map(textOf).join('')
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (!node || typeof node !== 'object' || !('props' in node)) return ''
  return textOf((node as Node).props.children)
}
