import { expect, member, open, test } from './helpers'

/**
 * Notifications that reach a user outside the app.
 * The weekly digest is on until the user turns it off on Settings. The device
 * toggle is offered when the browser can show notifications.
 */
test.describe('notification settings', () => {
  test('the digest is on by default, can be turned off, and stays off after a reload', async ({
    browser,
  }, testInfo) => {
    const kit = await member(browser, testInfo, 'kit')
    // Grant notification permission without opening a browser prompt.
    await kit.context.grantPermissions(['notifications'])
    await open(kit.page, '/settings')
    const on = kit.page.getByRole('button', { name: 'Weekly digest on' })
    await expect(on).toHaveAttribute('aria-pressed', 'true')
    await kit.page.getByText('Push notifications', { exact: true }).scrollIntoViewIfNeeded()
    await kit.page.screenshot({ path: `test-results/notify-${testInfo.project.name}-settings.png` })
    await on.hover()
    await expect(kit.page.getByRole('button', { name: 'Turn weekly digest off' })).toBeVisible()
    await kit.page.getByRole('button', { name: 'Turn weekly digest off' }).click()
    await expect(kit.page.getByRole('button', { name: 'Send me a weekly digest' })).toHaveAttribute(
      'aria-pressed',
      'false',
    )
    await kit.page.reload()
    await expect(kit.page.getByRole('button', { name: 'Send me a weekly digest' })).toBeVisible()
    await kit.page.getByRole('button', { name: 'Send me a weekly digest' }).click()
    // Move the pointer away so the button shows its state text instead of its hover text.
    await kit.page.mouse.move(0, 0)
    await expect(kit.page.getByRole('button', { name: 'Weekly digest on' })).toBeVisible()
    // Subscribing requires a push service. Check the available action or the browser's explanation.
    const device = kit.page
      .getByRole('button', { name: 'Notify this device', exact: true })
      .or(kit.page.getByText(/blocking notifications from Sweet|cannot show notifications/))
    await expect(device).toBeVisible()
    // The app is installable. It serves a manifest and the service worker that shows push notifications.
    const manifest = await kit.context.request.get('/manifest.json')
    expect(manifest.ok()).toBeTruthy()
    expect(((await manifest.json()) as { name: string }).name).toBe('Sweet')
    const worker = await kit.context.request.get('/sw.js')
    expect(worker.ok()).toBeTruthy()
    expect(worker.headers()['content-type']).toContain('javascript')
    await kit.context.close()
  })

  test('@phone the notification settings fit the screen', async ({ browser }, testInfo) => {
    const kit = await member(browser, testInfo, 'kit')
    await kit.context.grantPermissions(['notifications'])
    await open(kit.page, '/settings')
    await expect(kit.page.getByRole('button', { name: 'Weekly digest on' })).toBeVisible()
    await kit.page.getByText('Push notifications', { exact: true }).scrollIntoViewIfNeeded()
    const overflow = await kit.page.evaluate(
      () =>
        [...document.querySelectorAll('main *')].filter((el) => {
          const r = el.getBoundingClientRect()
          return r.width > 0 && (r.right > window.innerWidth + 1 || r.left < -1)
        }).length,
    )
    expect(overflow).toBe(0)
    await kit.page.screenshot({ path: `test-results/notify-phone-settings.png` })
    await kit.context.close()
  })
})

for (const mode of ['@dev', '@phone']) {
  test(`${mode} Sweet recovers an existing subscription on Home and checks again on return`, async ({
    browser,
  }, testInfo) => {
    const { page, context } = await member(browser, testInfo, 'push')
    await context.grantPermissions(['notifications'])
    const account = await (await context.request.get('/api/me')).json()
    const endpoint = 'https://web.push.apple.com/' + crypto.randomUUID()
    const verify = () =>
      context.request.post('/api/push/subscriptions', {
        data: {
          endpoint,
          keys: { p256dh: 'key', auth: 'secret' },
          account: account.id,
          mode: 'check',
        },
      })
    await page.addInitScript(
      ({ endpoint, id }) => {
        if (!localStorage.getItem('sweet.push.owner')) localStorage.setItem('sweet.push.owner', id)
        PushManager.prototype.getSubscription = async () =>
          ({
            endpoint,
            unsubscribe: async () => true,
            toJSON: () => ({ endpoint, keys: { p256dh: 'key', auth: 'secret' } }),
          }) as PushSubscription
      },
      { endpoint, id: account.id },
    )
    const check = () =>
      page.waitForResponse((r) => r.url().endsWith('/api/push/subscriptions') && r.request().method() === 'POST', {
        timeout: 15000,
      })
    const first = check()
    await open(page)
    expect((await first).status()).toBe(201)
    const again = check()
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange', { bubbles: true })))
    expect((await again).status()).toBe(200)
    for (const path of ['/settings', '/notifications']) {
      await open(page, path)
      await expect(page.getByRole('button', { name: 'Notifying this device' })).toBeVisible()
    }
    expect((await verify()).status()).toBe(200)
    const on = page.getByRole('button', { name: 'Notifying this device' })
    const pending = page.waitForRequest((r) => r.url().endsWith('/api/push/subscriptions') && r.method() === 'POST')
    let release!: () => void
    const held = new Promise<void>((resolve) => {
      release = resolve
    })
    await page.route('**/api/push/subscriptions', async (route) => {
      if (route.request().method() === 'POST') await held
      await route.continue()
    })
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange', { bubbles: true })))
    await pending
    await on.click()
    release()
    await expect(page.getByRole('button', { name: 'Notify this device', exact: true })).toBeVisible()
    await page.reload()
    await expect(page.getByRole('button', { name: 'Notify this device', exact: true })).toBeVisible()
    expect((await verify()).status()).toBe(409)
    await context.close()
  })
}

for (const mode of ['@dev', '@phone']) {
  test(`${mode} an unverified subscription needs an explicit opt-in with a fresh endpoint`, async ({
    browser,
  }, testInfo) => {
    const { page, context } = await member(browser, testInfo, 'renew')
    await context.grantPermissions(['notifications'])
    const endpoint = 'https://web.push.apple.com/' + crypto.randomUUID()
    await page.addInitScript((endpoint) => {
      let current: string | null = endpoint
      function subscription(url: string) {
        return {
          endpoint: url,
          toJSON: () => ({ endpoint: url, keys: { p256dh: 'key', auth: 'secret' } }),
          unsubscribe: async () => {
            current = null
            return true
          },
        } as PushSubscription
      }
      PushManager.prototype.getSubscription = async () => (current ? subscription(current) : null)
      PushManager.prototype.subscribe = async () => subscription(current ?? endpoint + '-fresh')
    }, endpoint)
    for (const path of ['/settings', '/notifications']) {
      await open(page, path)
      const notice = page.getByText(/Turn on notifications again/)
      await expect(notice).toBeVisible()
      await notice.scrollIntoViewIfNeeded()
      await page.screenshot({ path: `test-results/renew-${testInfo.project.name}-${path.slice(1)}.png` })
    }
    const enable = page.getByRole('button', { name: 'Notify this device', exact: true })
    await page.route(
      '**/api/push/key?*',
      (route) => route.fulfill({ status: 403, json: { error: 'The signed-in account changed. Reload this page.' } }),
      { times: 1 },
    )
    await enable.click()
    await expect(page.getByText('The signed-in account changed. Reload this page.')).toBeVisible()
    expect(
      await page.evaluate(
        async () => (await (await navigator.serviceWorker.ready).pushManager.getSubscription())?.endpoint,
      ),
    ).toBe(endpoint)
    const registration = page.waitForRequest(
      (r) => r.url().endsWith('/api/push/subscriptions') && r.postDataJSON().endpoint === endpoint + '-fresh',
    )
    await enable.click()
    await registration
    await page.mouse.move(0, 0)
    await expect(page.getByRole('button', { name: 'Notifying this device' })).toBeVisible()
    await context.close()
  })
}
