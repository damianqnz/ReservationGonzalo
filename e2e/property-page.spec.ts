import { test, expect } from '@playwright/test'

test.describe('Home to property page', () => {
  test('"view details" on a room card opens the property with that room selected', async ({ page }) => {
    await page.goto('/')

    const cards = page.locator('#habitaciones [data-room-card]')
    if ((await cards.count()) === 0) {
      test.skip() // No featured property seeded
      return
    }

    const card = page.locator('#habitaciones [data-room-card="room"]').first()
    const roomName = await card.locator('h3').innerText()
    const link = card.locator('a[href*="/property/"]')
    await expect(link).toHaveAttribute('href', /^\/property\/[a-z0-9-]+\?roomId=.+$/)
    await link.click()

    await page.waitForURL(/\/property\/[^?]+\?roomId=/)
    const selected = page.locator('#room-selector button[aria-pressed="true"]')
    await expect(selected).toHaveCount(1)
    // The home translates seeded room names; the property page shows the stored name.
    const number = roomName.match(/\d+/)?.[0]
    if (number) await expect(selected.locator('h4')).toContainText(number)
    await expect(page.locator('h1').first()).toBeInViewport()
  })

  test('an unknown roomId is ignored', async ({ page }) => {
    await page.goto('/')
    const link = page.locator('#habitaciones a[href*="/property/"]')
    if ((await link.count()) === 0) {
      test.skip()
      return
    }
    const href = await link.first().getAttribute('href')
    const response = await page.goto(`${href?.split('?')[0]}?roomId=does-not-exist`)

    expect(response?.status()).toBe(200)
    await expect(page.locator('#room-selector button[aria-pressed="true"]')).toHaveCount(0)
  })
})
