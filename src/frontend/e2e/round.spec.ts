import { expect, test, type Page } from '@playwright/test'

async function newPlayer(page: Page) {
  // Every test runs in a fresh browser context, so the app generates a new player id.
  await page.goto('/')
  await expect(page.getByTestId('balance')).toHaveText('1,000.00')
}

test('a round starts, crosses a bridge and ends with a cash-out or a collapse', async ({ page }) => {
  const pageErrors: Error[] = []
  page.on('pageerror', (error) => pageErrors.push(error))
  await newPlayer(page)
  await expect(page.getByTestId('particles')).toBeAttached()

  await page.getByTestId('play').click()
  await expect(page.getByTestId('balance')).toHaveText('990.00')
  await expect(page.getByTestId('cash-out')).toBeDisabled()

  await page.getByTestId('path-safe').click()

  const cashOut = page.getByTestId('cash-out')
  const result = page.getByTestId('result')
  await expect(cashOut.and(page.locator(':enabled')).or(result)).toBeVisible()

  if (await result.isVisible()) {
    await expect(result).toContainText('The bridge collapsed')
    await expect(page.getByTestId('balance')).toHaveText('990.00')
    expect(pageErrors).toEqual([])
    return
  }

  await expect(page.getByTestId('multiplier')).toHaveText('1.10x')
  await cashOut.click()
  await expect(result).toContainText('Cashed out')
  await expect(page.getByTestId('balance')).toHaveText('1,001.00')
  await expect(page.getByTestId('play')).toBeEnabled()
  expect(pageErrors).toEqual([])
})

test('an active round survives a page reload', async ({ page }) => {
  await newPlayer(page)
  await page.getByTestId('play').click()
  await expect(page.getByTestId('path-risky')).toBeEnabled()

  await page.reload()

  await expect(page.getByTestId('path-risky')).toBeEnabled()
  await expect(page.getByTestId('balance')).toHaveText('990.00')
  await expect(page.getByTestId('cash-out')).toBeDisabled()
})

test('the sound toggle mutes with a click or the M key and remembers the choice', async ({ page }) => {
  await newPlayer(page)
  const mute = page.getByTestId('mute')
  await expect(mute).toHaveAttribute('aria-pressed', 'false')

  await mute.click()
  await expect(mute).toHaveAttribute('aria-pressed', 'true')

  await page.reload()
  await expect(mute).toHaveAttribute('aria-pressed', 'true')

  await page.locator('body').press('m')
  await expect(mute).toHaveAttribute('aria-pressed', 'false')
})
