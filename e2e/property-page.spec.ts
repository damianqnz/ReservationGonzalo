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

test.describe('Property page content', () => {
  for (const slug of ['casa-mo', 'apartamento-moderno-lisboa-chiado']) {
    for (const [device, viewport] of [
      ['desktop', { width: 1280, height: 800 }],
      ['mobile', { width: 390, height: 844 }],
    ] as const) {
      test(`${slug} on ${device}: every image loads and nothing errors`, async ({ page }) => {
        const errors: string[] = []
        const broken: string[] = []
        page.on('console', (msg) => {
          if (msg.type() === 'error') errors.push(msg.text())
        })
        page.on('pageerror', (error) => errors.push(error.message))
        page.on('response', (response) => {
          if (response.status() >= 400 && response.request().resourceType() === 'image') {
            broken.push(response.url())
          }
        })
        await page.setViewportSize(viewport)
        const response = await page.goto(`/property/${slug}?checkIn=2027-03-08&checkOut=2027-03-12&adults=2`)
        if (response?.status() === 404) {
          test.skip() // Property not seeded
          return
        }

        // Lazy images only load once scrolled into view.
        for (const image of await page.locator('img:visible').all()) {
          await image.scrollIntoViewIfNeeded()
          await expect.poll(() => image.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true)
        }

        expect(broken).toEqual([])
        expect(errors).toEqual([])
      })
    }
  }
})
