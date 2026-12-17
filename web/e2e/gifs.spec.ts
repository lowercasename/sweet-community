import type { Locator, TestInfo } from '@playwright/test'
import { anyView, chatEditor, expect, member, open, png, test, uniq } from './helpers'

const meme = { name: 'meme.png', mimeType: 'image/png', buffer: png(60, 40) }

const file = {
  name: 'colour.gif',
  mimeType: 'image/gif',
  buffer: Buffer.from(
    'R0lGODlhPAAoAPAAAACAgAAAACH/C05FVFNDQVBFMi4wAwEAAAAh+QQAHgAAACwAAAAAPAAoAAACMoSPqcvtD6OctNqLs968+w+G4kiW5omm6sq27gvH8kzX9o3n+s73/g8MCofEovGI1BUAACH5BAAeAAAALAAAAAA8ACgAgP9/UAAAAAIyhI+py+0Po5y02ouz3rz7D4biSJbmiabqyrbuC8fyTNf2jef6zvf+DwwKh8Si8YjUFQAAOw==',
    'base64',
  ),
}

async function checkShared(card: Locator, info: TestInfo) {
  await expect(card.getByRole('button', { name: 'Add to community library' })).toHaveCount(0)
  await expect(card.getByRole('button', { name: 'Remove image' })).toBeVisible()
  const field = (await card.locator('textarea').boundingBox())!
  const remove = (await card.getByRole('button', { name: 'Remove image' }).boundingBox())!
  expect(remove.x - field.x - field.width).toBeLessThanOrEqual(10)
  await card.screenshot({ path: info.outputPath('shared.png'), scale: 'css' })
}

async function checkUpload(card: Locator, info: TestInfo) {
  const add = card.getByRole('button', { name: 'Add to community library' })
  await expect(add).toBeVisible()
  const description = card.locator('textarea')
  const bounds = (await card.boundingBox())!
  const action = (await add.boundingBox())!
  const remove = (await card.getByRole('button', { name: 'Remove image' }).boundingBox())!
  expect(action.width).toBe(remove.width)
  if (info.project.use.isMobile) expect(action.width).toBeGreaterThanOrEqual(44)
  expect(action.y).toBe(remove.y)
  expect(action.x + action.width).toBeLessThanOrEqual(remove.x)
  expect(bounds.height).toBeLessThanOrEqual(66)
  if (!info.project.use.isMobile) {
    await add.hover()
    await expect(card.page().getByRole('tooltip').filter({ hasText: 'Add to community library' })).toBeVisible()
    await card.locator('img').hover()
  }
  await card.screenshot({ path: info.outputPath('upload.png'), scale: 'css' })
  const height = (await description.boundingBox())!.height
  await description.fill('x'.repeat(1500))
  expect((await description.boundingBox())!.height).toBeGreaterThan(height)
  expect(await card.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  await card.screenshot({ path: info.outputPath('long.png'), scale: 'css' })
  await description.fill('')
}

for (const tag of ['@phone', '@dev']) {
  test('Members add, find and reuse images in the community library ' + tag, async ({ browser }, info) => {
    const { page, context } = await member(browser, info)
    const name = uniq('Colour').padEnd(60, 'x')
    const tagName = uniq('applause')
    await open(page)
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    const dialog = page.getByRole('dialog')
    if (info.project.use.isMobile) await anyView(page, 'Posts').click()
    await button('GIF').first().click()
    await expect(dialog).toHaveAccessibleName('Community library')
    await dialog.locator('input[type=file]').setInputFiles(file)
    await expect(dialog).toHaveAccessibleName('Add to community library')
    await dialog.getByLabel('Name', { exact: true }).fill(name)
    const terms = dialog.getByLabel('Search terms', { exact: true })
    await terms.fill('slow clapcheering')
    await terms.evaluate((el: HTMLInputElement) => el.setSelectionRange(9, 9))
    await terms.press(',')
    await expect(terms).toHaveValue('cheering')
    await terms.press('Enter')
    await expect(button('Remove slow clap')).toBeVisible()
    await button('Remove cheering').click()
    await expect(terms).toBeFocused()
    const longTerm = 'x'.repeat(190)
    await terms.fill(longTerm)
    await terms.press('Enter')
    await expect(button('Remove ' + longTerm)).toBeVisible()
    expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
    await page.screenshot({ path: info.outputPath('terms-long.png'), scale: 'css' })
    await button('Remove ' + longTerm).click()
    await terms.fill('applause, audience, ' + tagName)
    await page.screenshot({ path: info.outputPath('terms.png'), scale: 'css' })
    await button('Add to library').click()
    await dialog.getByLabel('Search community library').fill('slow audience ' + tagName)
    const insert = button('Insert ' + name)
    await expect(insert).toBeVisible()
    const star = button('Add to favourites').first()
    const remove = button('Remove ' + name)
    if (!info.project.use.isMobile) {
      await insert.hover()
      await star.hover()
      const tip = dialog.getByRole('tooltip').filter({ hasText: 'Add to favourites' })
      await expect(tip).toBeVisible({ timeout: 2500 })
      await expect(tip).toBeInViewport({ ratio: 1 })
      const box = (await tip.boundingBox())!
      expect(box.y + box.height).toBeLessThanOrEqual((await insert.boundingBox())!.y + 1)
      await page.screenshot({ path: info.outputPath('tooltip.png'), scale: 'css' })
      await remove.hover()
      const removal = dialog.getByRole('tooltip').filter({ hasText: name })
      await expect(removal).toBeInViewport({ ratio: 1 })
      await page.screenshot({ path: info.outputPath('removal.png'), scale: 'css' })
    }
    const tile = (await insert.boundingBox())!
    for (const control of [star, remove]) {
      const box = (await control.boundingBox())!
      expect(box.y).toBeGreaterThanOrEqual(tile.y)
      expect(box.y + box.height).toBeLessThanOrEqual(tile.y + tile.height + 1)
      expect(box.x + box.width).toBeLessThanOrEqual(tile.x + tile.width + 1)
    }
    await star.click()
    await button('Favourites').click()
    await expect(button('Insert ' + name)).toBeVisible()
    await expect
      .poll(() =>
        dialog
          .locator('img')
          .first()
          .evaluate((img: HTMLImageElement) => img.naturalWidth),
      )
      .toBe(60)
    await page.screenshot({ path: info.outputPath('picker.png'), scale: 'css' })
    await button('Insert ' + name).click()
    const created = page.waitForResponse((r) => r.url().endsWith('/posts') && r.request().method() === 'POST')
    await button('Post').click()
    const pid = (await (await created).json()).id
    await open(page, '/p/' + pid)
    await expect(button('Open image: ' + name)).toBeVisible()
    await button('GIF').first().click()
    await button('Insert ' + name).click()
    const replyCard = page.locator('.image-card').first()
    await expect(replyCard.locator('textarea')).toHaveValue(name)
    await expect(replyCard.getByRole('button', { name: 'Add to community library' })).toHaveCount(0)
    await replyCard.screenshot({ path: info.outputPath('reply.png'), scale: 'css' })
    await button('Reply').click()
    await expect(button('Open image: ' + name)).toHaveCount(2)
    await open(page)
    if (info.project.use.isMobile) await anyView(page, 'Chat').click()
    await button('Formatting and attachments').click()
    await page.getByRole('group', { name: 'Message tools' }).getByText('GIF', { exact: true }).click()
    await expect(dialog).toHaveAccessibleName('Community library')
    await expect(dialog.getByText('Choose an image to send it immediately.')).toBeVisible()
    await dialog.screenshot({ path: info.outputPath('chat-picker.png'), scale: 'css' })
    const sendGIF = button('Send ' + name)
    const sent = page.waitForResponse((r) => r.url().endsWith('/messages') && r.request().method() === 'POST')
    await sendGIF.click()
    expect((await sent).status()).toBe(201)
    await expect(
      page
        .locator('.block-item')
        .getByRole('button', { name: 'Open image: ' + name })
        .last(),
    ).toBeVisible()
    await button('Formatting and attachments').click()
    await page.getByRole('group', { name: 'Message tools' }).getByText('GIF', { exact: true }).click()
    if (!info.project.use.isMobile) await sendGIF.hover()
    await remove.click()
    await expect(dialog).toHaveAccessibleName('Remove from community library?')
    await dialog.screenshot({ path: info.outputPath('remove.png'), scale: 'css' })
    await button('Remove from library').click()
    await expect(sendGIF).toHaveCount(0)
    await context.close()
  })
}

for (const tag of ['@phone', '@dev']) {
  test('Sharing an upload is explicit and does not send the conversation draft ' + tag, async ({ browser }, info) => {
    const { page, context } = await member(browser, info)
    const other = await member(browser, info)
    const uid = (await (await other.context.request.get('/api/me')).json()).id
    const dm = await context.request.post('/api/groups', { data: { kind: 'dm', members: [uid] } })
    const gid = (await dm.json()).id
    await open(page, '/r/' + gid)
    const name = uniq('Wave')
    await page.getByRole('button', { name: 'Formatting and attachments' }).click()
    await page.getByRole('group', { name: 'Message tools' }).locator('input[type=file]').setInputFiles(file)
    await checkUpload(page.locator('.image-card'), info)
    await page.getByRole('button', { name: 'Add to community library' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByLabel('Name', { exact: true }).fill(name)
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
    const listed = async () =>
      (await (await other.context.request.get('/api/gifs')).json()).gifs.some((g: { name: string }) => g.name === name)
    expect(await listed()).toBe(false)
    await page.getByRole('button', { name: 'Add to community library' }).click()
    await dialog.getByLabel('Name', { exact: true }).fill(name)
    await dialog.getByText('Add to library').click()
    await checkShared(page.locator('.image-card'), info)
    expect(await listed()).toBe(true)
    expect((await (await context.request.get('/api/groups/' + gid + '/messages')).json()).messages).toHaveLength(0)
    const draft = chatEditor(page)
    await draft.fill('Unfinished message')
    await page.getByRole('button', { name: 'Formatting and attachments' }).click()
    await page.getByRole('group', { name: 'Message tools' }).getByText('GIF', { exact: true }).click()
    await dialog.getByRole('button', { name: 'Send ' + name }).click()
    await expect(page.getByRole('button', { name: 'Open image: ' + name })).toBeVisible()
    await expect(draft).toHaveText('Unfinished message')
    await expect(page.locator('form .image-card img')).toHaveCount(1)
    const messages = (await (await context.request.get('/api/groups/' + gid + '/messages')).json()).messages
    expect(messages).toHaveLength(1)
    expect(messages[0].body_html).not.toContain('Unfinished message')
    expect(messages[0].body_html.match(/<img/g)).toHaveLength(1)
    const room = await other.context.request.post('/api/groups', { data: { name: uniq('Gif room'), mode: 'chat' } })
    const rid = (await room.json()).id
    await open(other.page, '/r/' + rid)
    await other.page.getByRole('button', { name: 'Formatting and attachments' }).click()
    await other.page.getByRole('group', { name: 'Message tools' }).getByText('GIF', { exact: true }).click()
    await other.page.getByRole('button', { name: 'Send ' + name }).click()
    await expect(other.page.getByRole('button', { name: 'Open image: ' + name })).toBeVisible()
    await other.context.close()
    await context.close()
  })
}

for (const tag of ['@phone', '@dev']) {
  test('A post upload can be shared without posting the draft ' + tag, async ({ browser }, info) => {
    const { page, context } = await member(browser, info)
    await open(page)
    if (info.project.use.isMobile) await anyView(page, 'Posts').click()
    const post = page
      .locator('form')
      .filter({ has: page.locator('.editor-post') })
      .first()
    await post.locator('input[type=file]').first().setInputFiles(meme)
    await checkUpload(post.locator('.image-card'), info)
    await post.getByRole('button', { name: 'Add to community library' }).click()
    const name = uniq('Post upload ')
    const dialog = page.getByRole('dialog')
    await dialog.getByLabel('Name', { exact: true }).fill(name)
    await dialog.getByText('Add to library').click()
    await checkShared(post.locator('.image-card'), info)
    await post.getByText('GIF', { exact: true }).click()
    const item = dialog.getByRole('button', { name: 'Insert ' + name })
    await expect(item).toBeVisible()
    if (!info.project.use.isMobile) await item.hover()
    await dialog.getByRole('button', { name: 'Remove ' + name }).click()
    await dialog.getByRole('button', { name: 'Remove from library' }).click()
    await expect(item).toHaveCount(0)
    await expect(dialog.getByLabel('Search community library')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(post.getByRole('button', { name: 'Add to community library' })).toBeVisible()
    await expect(dialog).toHaveCount(0)
    await expect(post.locator('textarea')).toHaveCount(1)
    await context.close()
  })
}

test('A still meme can be sent as a chat reply after a failed attempt @dev', async ({ browser }, info) => {
  const { page, context, username } = await member(browser, info)
  const room = await context.request.post('/api/groups', { data: { name: uniq('Meme room'), mode: 'chat' } })
  const gid = (await room.json()).id
  const messages = '/api/groups/' + gid + '/messages'
  await context.request.post(messages, { data: { body_html: '<p>How was it?</p>' } })
  await open(page, '/r/' + gid)
  const original = page.locator('.block-item').filter({ hasText: 'How was it?' }).first()
  await original.hover()
  await original.getByRole('button', { name: 'Reply to this message' }).click()
  await chatEditor(page).fill('Later')
  await page.getByRole('button', { name: 'Formatting and attachments' }).click()
  const gifs = page.getByRole('group', { name: 'Message tools' }).getByText('GIF', { exact: true })
  await gifs.click()
  const dialog = page.getByRole('dialog')
  const name = uniq('Meme')
  await dialog.locator('input[type=file]').setInputFiles(meme)
  await dialog.getByLabel('Name', { exact: true }).fill(name)
  await dialog.getByText('Add to library').click()
  const send = dialog.getByRole('button', { name: 'Send ' + name })
  await page.route(
    '**' + messages,
    (route) => route.fulfill({ status: 500, json: { error: 'Could not send message' } }),
    { times: 1 },
  )
  await send.click()
  await expect(page.getByRole('alert')).toContainText('Could not send message')
  await expect(page.getByText('Replying to')).toBeVisible()
  await expect(chatEditor(page)).toHaveText('Later')
  await gifs.click()
  await send.click()
  await expect(page.getByRole('button', { name: username + ': How was it?' })).toBeVisible()
  await expect(page.getByText('Replying to')).toHaveCount(0)
  await expect(chatEditor(page)).toHaveText('Later')
  await context.close()
})
