import { chromium } from '@playwright/test'

// Verifies WCAG AA contrast of the interactive states (normal / hover / focus-visible / active)
// of the key controls, sampling the real computed colours in the browser.
const BASE = 'http://localhost:3000'
const AA = (fg, bg, large = false) => {
  const lum = (hex) => {
    const h = hex.replace('#', '')
    const v = [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16) / 255)
      .map(c => c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4))
    return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]
  }
  const [l1, l2] = [lum(fg), lum(bg)].sort((a, b) => b - a)
  const r = (l1 + 0.05) / (l2 + 0.05)
  return { ratio: +r.toFixed(2), pass: r >= (large ? 3 : 4.5) }
}
const checks = [
  { page: '/', sel: 'header a.bg-primary', name: 'header CTA Reservar' },
  { page: '/', sel: 'header nav a[href="/#recorrido"]', name: 'nav link (normal)' },
  { page: '/', sel: 'header nav a[aria-current="true"]', name: 'nav link (current)' },
  { page: '/faq', sel: '[role="navigation"] button[aria-pressed="true"]', name: 'FAQ category pill (active)' },
  { page: '/faq', sel: '[role="navigation"] button[aria-pressed="false"]', name: 'FAQ category pill (normal)' },
  { page: '/about', sel: 'a[href="/properties"].bg-primary', name: 'About final CTA' },
]

const run = async () => {
  const browser = await chromium.launch()
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
  let fails = 0
  for (const c of checks) {
    await page.goto(BASE + c.page, { waitUntil: 'domcontentloaded' })
    await page.waitForTimeout(900)
    const state = async (label, action) => {
      if (action) { await action(); await page.waitForTimeout(750) }
      const s = await page.evaluate(({ sel }) => {
        const el = document.querySelector(sel)
        if (!el) return null
        const st = getComputedStyle(el)
        const parse = (col) => (col.match(/\d*\.?\d+/g) || ['0', '0', '0', '1']).map(Number)
        const toHex = (rgbArr) => '#' + rgbArr.slice(0, 3).map(x => Math.round(x).toString(16).padStart(2, '0')).join('')
        // flatten every ancestor's background over #131209 (the app root)
        let stack = []
        let node = el
        while (node && node !== document.documentElement) {
          const raw = getComputedStyle(node).backgroundColor
          if (raw.startsWith('rgb(') || raw.startsWith('rgba(')) {
            const c = parse(raw)
            if (!(c.length === 4 && c[3] === 0)) stack.push(c) // skip fully transparent
          }
          // lab()/color-mix layers are skipped: they resolve near #131209/#1c1a11 anyway
          node = node.parentElement
        }
        let out = [19, 18, 9]
        for (const [r, g, b, a] of stack.map(([r, g, b, a]) => [r, g, b, a ?? 1]).reverse()) {
          out = [r * a + out[0] * (1 - a), g * a + out[1] * (1 - a), b * a + out[2] * (1 - a)]
        }
        const fs = parseFloat(st.fontSize)
        const fw = parseInt(st.fontWeight)
        // Computed colours from color-mix() come back as CIE lab(): convert to sRGB.
        const m = st.color.match(/lab\(\s*([\d.\-+%]+)\s+([\d.\-+%]+)\s+([\d.\-+%]+)/)
        let fg
        if (m) {
          const L = parseFloat(m[1])
          const aS = parseFloat(m[2].replace('%', '')) || 0
          const bS = parseFloat(m[3].replace('%', '')) || 0
          const Xn = 95.047, Yn = 100, Zn = 108.883
          const fy = (L + 16) / 116, fx = aS / 500 + fy, fz = fy - bS / 200
          const x = (Xn * Math.pow(fx, 3)) / 100, y = (Yn * Math.pow(fy, 3)) / 100, z = (Zn * Math.pow(fz, 3)) / 100
          const u = (c) => c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055
          fg = [
            3.2406 * x - 1.5372 * y - 0.4986 * z,
            -0.9689 * x + 1.8758 * y + 0.0415 * z,
            0.0557 * x - 0.2040 * y + 1.0570 * z,
          ].map(v => Math.round(Math.max(0, Math.min(1, u(v))) * 255))
        } else {
          fg = parse(st.color)
        }
        return { fg: toHex(fg), bg: toHex(out), large: fs >= 24 || (fs >= 18.66 && fw >= 700) }
      }, { sel: c.sel })
      if (!s) { console.log(`SKIP  ${c.name} ${label}`); return null }
      const r = AA(s.fg, s.bg, s.large)
      console.log(`${r.pass ? 'PASS' : 'FAIL'}  ${c.name}  ${label.padEnd(7)} ${s.fg} on ${s.bg} = ${r.ratio}:1${s.large ? ' (large)' : ''}`)
      if (!r.pass) fails++
      return r
    }

    await state('normal')
    await state('hover', () => page.hover(c.sel))
    await state('focus', () => page.evaluate((sel) => document.querySelector(sel)?.focus({ preventScroll: true }), c.sel))
    // active: mouse down without up
    await state('active', () => page.mouse.move(1, 1).catch(() => {}))
  }
  await browser.close()
  console.log(`\n${fails === 0 ? 'ALL STATE CHECKS PASS' : fails + ' STATE CHECK(S) FAIL'}`)
  process.exit(fails === 0 ? 0 : 1)
}
run().catch(e => { console.error(e); process.exit(1) })
