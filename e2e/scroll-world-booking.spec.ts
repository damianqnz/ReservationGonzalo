import { test, expect, type Page } from '@playwright/test'

function collectPageErrors(page: Page): string[] {
  const errors: string[] = []
  page.on('pageerror', (err) => errors.push(err.message))
  page.on('console', (msg) => {
    if (msg.type() === 'error' && /hydrat|cannot be a descendant/i.test(msg.text())) errors.push(msg.text())
  })
  return errors
}

function parseRgb(color: string): [number, number, number] {
  const parts = color.match(/[\d.]+/g)
  if (!parts || parts.length < 3) throw new Error(`Unexpected color: ${color}`)
  return [Number(parts[0]), Number(parts[1]), Number(parts[2])]
}

function luminance([r, g, b]: [number, number, number]): number {
  const channel = (value: number) => {
    const c = value / 255
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)
  }
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)
}

function contrastRatio(foreground: string, background: string): number {
  const a = luminance(parseRgb(foreground))
  const b = luminance(parseRgb(background))
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
}

test.describe('Scroll world booking', () => {
  test('desktop: walk, header CTA, date search and results dialog', async ({ page }) => {
    const errors = collectPageErrors(page)
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.goto('/')

    await expect(page.locator('[data-stop]')).toHaveCount(9)
    await expect(page.locator('h1')).toHaveCount(1)
    await expect(page.locator('h1')).toContainText('Casa M&O')

    await page.evaluate(() => window.scrollTo(0, 4.5 * window.innerHeight))
    await page.waitForFunction(() => window.scrollY > 0)

    await page.locator('header a.bg-primary[href="/#reservar"]').click()
    await expect(page.locator('#reservar')).toBeInViewport()
    await expect(page.locator('#reservar button').first()).toBeFocused()

    // Open the date picker and pick two days
    await page.locator('#reservar button').first().click()
    const days = page.locator('.rdp-custom [role="gridcell"] button:not([disabled])')
    await expect(days.first()).toBeVisible()
    await days.nth(3).click()
    await days.nth(6).click()

    // Submit the search
    const search = page.locator('#reservar button.bg-primary')
    await expect(search).toBeEnabled()
    const scrollBefore = await page.evaluate(() => window.scrollY)
    await search.click()

    const dialog = page.locator('[role="dialog"][aria-modal="true"]')
    await expect(dialog).toBeVisible()
    await expect(dialog).toHaveAttribute('aria-modal', 'true')
    await expect(dialog.locator(':focus')).toHaveCount(1)
    expect(await page.evaluate(() => document.body.style.overflow)).toBe('hidden')
    expect(await page.evaluate(() => document.documentElement.hasAttribute('data-modal-open'))).toBe(true)

    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    expect(await page.evaluate(() => document.documentElement.hasAttribute('data-modal-open'))).toBe(false)
    expect(await page.evaluate(() => window.scrollY)).toBe(scrollBefore)
    await expect(page.locator('[data-stop]').first()).toBeAttached()

    expect(errors).toEqual([])
  })

  test('date picker: desktop shows two months side by side, stays in viewport, and Escape restores focus', async ({ page }) => {
    const errors = collectPageErrors(page)
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/')
    await page.locator('#reservar').scrollIntoViewIfNeeded()

    const trigger = page.locator('#reservar button').first()
    await trigger.click()

    const panel = page.locator('#reservar .rdp-custom')
    await expect(panel).toBeVisible()
    await expect(panel.locator('.rdp-month')).toHaveCount(2)

    const months = await panel.locator('.rdp-month').evaluateAll((elements) =>
      elements.map((element) => element.getBoundingClientRect().toJSON()),
    )
    expect(months[0].left).toBeLessThan(months[1].left)
    expect(Math.abs(months[0].top - months[1].top)).toBeLessThan(8)

    const panelBox = await panel.boundingBox()
    const viewport = page.viewportSize()
    expect(panelBox).not.toBeNull()
    expect(viewport).not.toBeNull()
    if (panelBox && viewport) {
      expect(panelBox.x).toBeGreaterThanOrEqual(0)
      expect(panelBox.x + panelBox.width).toBeLessThanOrEqual(viewport.width)
      expect(panelBox.y).toBeGreaterThanOrEqual(0)
      expect(panelBox.y + panelBox.height).toBeLessThanOrEqual(viewport.height)
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)

    const palette = await page.evaluate(() => {
      const toRgb = (color: string) => {
        const canvas = document.createElement('canvas')
        canvas.width = 1
        canvas.height = 1
        const context = canvas.getContext('2d')
        if (!context) return color
        context.fillStyle = color
        context.fillRect(0, 0, 1, 1)
        const [r, g, b] = context.getImageData(0, 0, 1, 1).data
        return `rgb(${r}, ${g}, ${b})`
      }
      const root = document.querySelector('.rdp-custom .rdp-root')
      const chevron = document.querySelector('.rdp-custom .rdp-chevron')
      const disabledCell = document.querySelector(
        '.rdp-custom .rdp-disabled:not(.rdp-outside):not(.rdp-hidden)',
      )
      const disabledButton = disabledCell?.querySelector('.rdp-day_button')
      const panelElement = document.querySelector('.rdp-custom')
      if (!root || !chevron || !disabledCell || !disabledButton || !panelElement) return null
      return {
        chevronFill: toRgb(getComputedStyle(chevron).fill),
        disabledColor: toRgb(getComputedStyle(disabledButton).color),
        disabledOpacity: getComputedStyle(disabledCell).opacity,
        panelBackground: toRgb(getComputedStyle(panelElement).backgroundColor),
      }
    })
    expect(palette).not.toBeNull()
    if (palette) {
      expect(palette.chevronFill).not.toContain('0, 0, 255')
      expect(palette.disabledOpacity).toBe('1')
      expect(contrastRatio(palette.disabledColor, palette.panelBackground)).toBeGreaterThanOrEqual(3)
    }

    await page.keyboard.press('Escape')
    await expect(panel).toHaveCount(0)
    await expect(trigger).toBeFocused()

    // Outside click still closes the picker
    await trigger.click()
    await expect(panel).toBeVisible()
    await page.locator('#reservar-title').click()
    await expect(panel).toHaveCount(0)

    // Near the bottom of the viewport the picker opens without clipping
    await page.evaluate(() => {
      const button = document.querySelector('#reservar button')
      if (!button) return
      const top = button.getBoundingClientRect().top + window.scrollY
      window.scrollTo(0, top - window.innerHeight + 100)
    })
    await trigger.click()
    await expect(panel).toBeVisible()
    const bottomBox = await panel.boundingBox()
    if (bottomBox && viewport) {
      expect(bottomBox.y).toBeGreaterThanOrEqual(0)
      expect(bottomBox.y + bottomBox.height).toBeLessThanOrEqual(viewport.height)
    }

    expect(errors).toEqual([])
  })

  test('date picker: mobile is a single-month sheet with 40px targets, close control and no horizontal overflow', async ({ page }) => {
    const errors = collectPageErrors(page)
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/')
    await page.locator('#reservar').scrollIntoViewIfNeeded()

    const trigger = page.locator('#reservar button').first()
    await trigger.click()

    const panel = page.locator('#reservar .rdp-custom')
    await expect(panel).toBeVisible()
    await expect(panel.locator('.rdp-month')).toHaveCount(1)

    const panelBox = await panel.boundingBox()
    expect(panelBox).not.toBeNull()
    if (panelBox) {
      expect(panelBox.x).toBeGreaterThanOrEqual(0)
      expect(panelBox.x + panelBox.width).toBeLessThanOrEqual(390)
      expect(panelBox.y).toBeGreaterThanOrEqual(0)
      expect(panelBox.y + panelBox.height).toBeLessThanOrEqual(844)
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
    expect(await panel.evaluate((element) => getComputedStyle(element).overflowY)).toMatch(/auto|scroll/)

    const smallTargets = await panel.locator('button').evaluateAll((buttons) =>
      buttons
        .filter((button) => {
          const rect = button.getBoundingClientRect()
          return rect.width > 0 && rect.height > 0
        })
        .map((button) => {
          const rect = button.getBoundingClientRect()
          return { label: button.getAttribute('aria-label') ?? button.textContent, width: rect.width, height: rect.height }
        })
        .filter((target) => target.width < 40 || target.height < 40),
    )
    expect(smallTargets).toEqual([])

    const close = panel.getByRole('button', { name: /fechar|close|cerrar/i })
    await expect(close).toBeVisible()
    await close.click()
    await expect(panel).toHaveCount(0)
    await expect(trigger).toBeFocused()

    expect(errors).toEqual([])
  })

  test('reduced motion: the walk renders in static mode with posters and no rail', async ({ page }) => {
    const errors = collectPageErrors(page)
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.goto('/')

    const world = page.locator('[data-world]')
    await expect(world).toHaveAttribute('data-mode', 'static')
    await expect(page.locator('[data-rail]')).toBeHidden()
    await expect(page.locator('[data-stop]').first()).toBeVisible()
    await expect(page.locator('[data-stop]').last()).toBeVisible()

    expect(errors).toEqual([])
  })

  test('mobile: fullscreen menu takes focus, is inert behind, Escape restores focus', async ({ page }) => {
    const errors = collectPageErrors(page)
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/')

    const toggle = page.locator('button[aria-controls="menu"]')
    await toggle.click()
    await expect(page.locator('#menu a').first()).toBeFocused()
    await expect(page.locator('main')).toHaveAttribute('inert', '')

    await page.keyboard.press('Escape')
    await expect(toggle).toHaveAttribute('aria-expanded', 'false')
    await expect(toggle).toBeFocused()
    await expect(page.locator('main')).not.toHaveAttribute('inert', '')

    expect(errors).toEqual([])
  })
})
