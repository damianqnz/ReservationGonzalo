import { test, expect, type Page } from '@playwright/test'

function collectPageErrors(page: Page): string[] {
  const errors: string[] = []
  page.on('pageerror', (err) => errors.push(err.message))
  page.on('console', (msg) => {
    if (msg.type() === 'error' && /hydrat|cannot be a descendant/i.test(msg.text())) errors.push(msg.text())
  })
  return errors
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
