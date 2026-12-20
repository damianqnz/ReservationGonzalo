import { chromium } from '@playwright/test'
import { createRequire } from 'module'
import { readFileSync, writeFileSync } from 'fs'

const require = createRequire(import.meta.url)
const axeSource = readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8')

const BASE = 'http://localhost:3000'
const pages = [
  { path: '/', name: 'home' },
  { path: '/faq', name: 'faq' },
  { path: '/about', name: 'about' },
  { path: '/properties', name: 'properties' },
  { path: '/login', name: 'login' },
]

const run = async () => {
  const browser = await chromium.launch()
  const results = []
  for (const vp of [
    { name: 'desktop', width: 1280, height: 800 },
    { name: 'mobile', width: 390, height: 844 },
  ]) {
    const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height } })
    const page = await ctx.newPage()
    for (const p of pages) {
      try {
        await page.goto(BASE + p.path, { waitUntil: 'networkidle', timeout: 45000 })
      } catch (e) {
        try { await page.goto(BASE + p.path, { waitUntil: 'domcontentloaded', timeout: 45000 }) } catch { continue }
      }
      await page.waitForTimeout(1200)
      await page.addScriptTag({ content: axeSource })
      const res = await page.evaluate(async () => {
        const r = await window.axe.run(document, {
          runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa'] },
          resultTypes: ['violations'],
        })
        return r.violations.map(v => ({
          id: v.id,
          impact: v.impact,
          help: v.help,
          nodes: v.nodes.slice(0, 8).map(n => ({
            target: n.target.join(' '),
            html: (n.html || '').slice(0, 220),
            summary: n.failureSummary ? n.failureSummary.split('\n').slice(0, 6).join(' | ') : '',
          })),
        }))
      })
      results.push({ page: p.path, viewport: vp.name, url: BASE + p.path, violations: res })
      // Collect computed colours of visible text nodes for the contrast deep-dive
      const colors = await page.evaluate(() => {
        const out = new Map()
        for (const el of document.querySelectorAll('body *')) {
          const st = getComputedStyle(el)
          const text = (el.childNodes && [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()))
          if (!text) continue
          const key = `${st.color} on ${st.backgroundColor}|${el.tagName.toLowerCase()}.${[...el.classList].slice(0,3).join('.')}`
          out.set(key, (out.get(key) || 0) + 1)
        }
        return [...out.entries()].map(([k, v]) => ({ combo: k, count: v }))
      })
      results.push({ page: p.path + ':colors', viewport: vp.name, colors: colors.sort((a, b) => b.count - a.count).slice(0, 30) })
    }
    await ctx.close()
  }
  await browser.close()
  writeFileSync('axe-report.json', JSON.stringify(results, null, 2))
  // Console summary
  for (const r of results.filter(r => r.violations)) {
    const contrast = r.violations.filter(v => v.id === 'color-contrast')
    const others = r.violations.filter(v => v.id !== 'color-contrast')
    console.log(`\n### ${r.page} [${r.viewport}] — ${r.violations.length} rule(s), ${r.violations.reduce((a, v) => a + v.nodes.length, 0)} nodes`)
    for (const c of contrast) {
      console.log(`  CONTRAST ${c.impact}: ${c.nodes.length} nodes`)
      for (const n of c.nodes) console.log(`    - ${n.target}\n      ${n.html}\n      ${n.summary.slice(0, 200)}`)
    }
    for (const o of others) console.log(`  ${o.id} (${o.impact}): ${o.nodes.length} → ${o.nodes[0]?.target}`)
  }
  console.log('\nfull report → axe-report.json')
}
run().catch(e => { console.error(e); process.exit(1) })
