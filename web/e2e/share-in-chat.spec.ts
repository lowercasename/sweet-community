import type { Locator } from '@playwright/test'
import { article, confirm, expect, member, open, pick, png, test, uniq, view, type Person, ROOT } from './helpers'

/** An open room with posts and chat, with a 40-character name. */
async function room(p: Person): Promise<{ id: string; name: string }> {
  const name = uniq('Conference plans ').padEnd(40, 'x')
  const res = await p.context.request.post('/api/groups', { data: { name, visibility: 'open', mode: 'both' } })
  expect(res.ok(), await res.text()).toBeTruthy()
  return { id: ((await res.json()) as { id: string }).id, name }
}

/** A long post with an image after its first paragraph, so its excerpt is clipped. */
async function longPost(p: Person, groupId: string): Promise<{ id: string; text: string }> {
  const image = await picture(p)
  const text = uniq('People hold back on talking about their passions ')
  const body =
    `<p>${text} because they do not want to drown everyone else in their special interests.</p>` +
    `<img src="/img/${image}" data-image-id="${image}" alt="A plot" width="1200" height="800">` +
    '<p>Creating rooms is a bit fraught because every room is a new blank page.</p>'
  return { id: await createPost(p, groupId, body), text }
}

/** Uploads a picture and returns its id. */
async function picture(p: Person): Promise<string> {
  const upload = await p.context.request.post('/api/images', {
    multipart: { file: { name: 'plot.png', mimeType: 'image/png', buffer: png(1200, 800) } },
  })
  expect(upload.ok(), await upload.text()).toBeTruthy()
  return ((await upload.json()) as { id: string }).id
}

/** Posts a body in a group and returns the post's id. */
async function createPost(p: Person, groupId: string, body: string): Promise<string> {
  const res = await p.context.request.post(`/api/groups/${groupId}/posts`, { data: { body_html: body } })
  expect(res.ok(), await res.text()).toBeTruthy()
  return ((await res.json()) as { id: string }).id
}

/** Counts the elements inside a card that the browser lets take the focus. */
const focusable = (card: Locator) =>
  card.evaluate(
    (el) =>
      [...el.querySelectorAll<HTMLElement>('a, button, img, iframe, [tabindex]')].filter((inner) => {
        inner.focus()
        return document.activeElement === inner
      }).length,
  )

async function share(p: Person, postId: string, groupId: string): Promise<{ message: { id: string } }> {
  const res = await p.context.request.post(`/api/posts/${postId}/share`, { data: { group_id: groupId } })
  expect(res.ok(), await res.text()).toBeTruthy()
  return (await res.json()) as { message: { id: string } }
}

test.describe('share in chat', () => {
  test('@dev a share shows the post in the chat for everyone, adds a comment that leads to it, and deleting the message removes the comment', async ({
    browser,
  }, testInfo) => {
    const kit = await member(browser, testInfo, 'kit_with_long_username_')
    const mo = await member(browser, testInfo, 'mo_with_a_long_username')
    const r = await room(mo)
    const post = await longPost(mo, r.id)
    await open(kit.page)
    await open(mo.page)

    // Kit shares mo's open-room post from Home, in Home chat.
    const card = article(kit.page, post.text)
    await card.getByRole('button', { name: 'Share in chat' }).click()
    await kit.page.screenshot({ path: testInfo.outputPath('menu.png') })
    await kit.page.getByRole('menuitem', { name: 'Share in Home chat' }).click()
    // Kit is taken to Home chat at the new message.
    await expect(kit.page.getByRole('link', { name: `View post by ${mo.username}` })).toBeInViewport()
    await kit.page.screenshot({ path: testInfo.outputPath('shared.png') })
    // Sharing makes kit follow the post, so the post's menu offers to mute it.
    await card.getByRole('button', { name: 'Post options', exact: true }).click()
    await expect(kit.page.getByRole('menuitem', { name: 'Mute discussion', exact: true })).toBeVisible()
    await kit.page.keyboard.press('Escape')

    // Mo sees the shared post in Home's chat, named after its author, and the comment on the post, without a reload.
    // Mo's chat follows new messages, so the card stays in view after it loads.
    const shared = mo.page.getByRole('link', { name: `View post by ${mo.username}` })
    await expect(shared).toBeInViewport()
    await expect(shared).toContainText(post.text)
    const moPost = article(mo.page, post.text)
    await moPost.getByRole('button', { name: 'Show comments' }).click()
    await expect(moPost.getByText('Shared in Home chat.')).toBeVisible()
    await mo.page.screenshot({ path: testInfo.outputPath('received.png') })

    // Kit shares it again, then deletes the first shared message. Its comment goes and the second share's stays.
    const second = await share(kit, post.id, ROOT)
    await expect(moPost.getByText('Shared in Home chat.')).toHaveCount(2)
    const first = kit.page
      .locator('.block-item')
      .filter({ has: kit.page.getByRole('link', { name: `View post by ${mo.username}` }) })
      .first()
    await pick(kit.page, first, 'Message options', 'Delete')
    await confirm(kit.page, 'Delete')
    await expect(moPost.getByText('Shared in Home chat.')).toHaveCount(1)
    await expect(shared).toHaveCount(1)

    // Deleting the post leaves a note in the chat in place of the excerpt.
    await mo.context.request.delete(`/api/posts/${post.id}`)
    await expect(kit.page.locator(`#message-${second.message.id}`).getByText('Post unavailable')).toBeVisible()
    await expect(kit.page.getByRole('link', { name: `View post by ${mo.username}` })).toHaveCount(0)
    await kit.context.close()
    await mo.context.close()
  })

  test('the card opens the post beside the chat, and nothing inside its excerpt can be clicked or focused', async ({
    browser,
  }, testInfo) => {
    const kit = await member(browser, testInfo, 'kit')
    const r = await room(kit)
    const post = await longPost(kit, r.id)
    const short = uniq('A short post ')
    const shortPost = await createPost(kit, r.id, `<p>${short}</p>`)
    await share(kit, post.id, r.id)
    await share(kit, shortPost, r.id)
    await open(kit.page, `/r/${r.id}`)

    const cards = kit.page.getByRole('link', { name: `View post by ${kit.username}` })
    const long = cards.filter({ hasText: post.text })
    const brief = cards.filter({ hasText: short })
    await expect(long).toBeVisible()
    // The long post is cut off at the bottom of its box. The short one leaves no empty space.
    expect((await brief.boundingBox())!.height).toBeLessThan((await long.boundingBox())!.height - 80)
    await kit.page.screenshot({ path: testInfo.outputPath('cards.png') })

    // The browser lets nothing inside the excerpt take the focus. The card is the one tab stop.
    expect(await focusable(long)).toBe(0)

    // A click on the excerpt's image opens the post, not the image.
    await long.getByAltText('A plot').click({ force: true })
    await expect(kit.page).toHaveURL(new RegExp(`/r/${r.id}\\?post=${post.id}$`))
    await expect(kit.page.getByRole('dialog')).toHaveCount(0)
    await expect(kit.page.getByRole('button', { name: 'Back to posts' })).toBeVisible()
    await expect(kit.page.getByRole('button', { name: 'Hide comments' })).toBeVisible()
    // The chat stays open, with the card still in it, and the page keeps its title.
    await expect(long).toBeVisible()
    await expect(kit.page.getByRole('heading', { name: r.name })).toBeVisible()
    await kit.page.screenshot({ path: testInfo.outputPath('opened.png') })

    // With the posts pane collapsed, a click on the card of the post that is already open shows the pane again.
    await kit.page.getByRole('separator', { name: 'Resize panes' }).press('Home')
    await expect(kit.page.getByRole('button', { name: 'Back to posts' })).toBeHidden()
    await long.click()
    await expect(kit.page.getByRole('button', { name: 'Back to posts' })).toBeVisible()

    // Opening another shared post shows that post, with none of the first post's unsent text.
    const opened = article(kit.page, post.text)
    await opened.locator('.editor-line .ProseMirror').click()
    await kit.page.keyboard.type('Unsent comment')
    await brief.click()
    await expect(article(kit.page, short).locator('.editor-line .ProseMirror')).toHaveText('')
    await expect(kit.page.getByText('Unsent comment')).toHaveCount(0)

    // A reload keeps the post open. Back to posts returns the feed.
    await kit.page.reload()
    await expect(kit.page.getByRole('button', { name: 'Back to posts' })).toBeVisible()
    await kit.page.getByRole('button', { name: 'Back to posts' }).click()
    await expect(kit.page).toHaveURL(new RegExp(`/r/${r.id}$`))
    await expect(kit.page.getByRole('button', { name: 'Back to posts' })).toHaveCount(0)
    await kit.context.close()
  })

  test('@phone sharing opens the Chat view at the new message, the card opens the post in the Posts view, and the share comment opens the chat at the message', async ({
    browser,
  }, testInfo) => {
    const kit = await member(browser, testInfo, 'kit_with_long_username_')
    const r = await room(kit)
    const post = await longPost(kit, r.id)
    await open(kit.page, `/r/${r.id}`)
    await view(kit.page, 'Posts').click()
    await article(kit.page, post.text).getByRole('button', { name: 'Share in chat' }).click()
    await kit.page.screenshot({ path: testInfo.outputPath('phone-menu.png') })
    await kit.page.getByRole('menuitem', { name: `Share in ${r.name} chat` }).click()
    await expect(view(kit.page, 'Chat')).toHaveAttribute('aria-pressed', 'true')
    const card = kit.page.getByRole('link', { name: `View post by ${kit.username}` })
    await expect(card).toBeInViewport()
    await kit.page.screenshot({ path: testInfo.outputPath('phone-card.png') })
    await card.click()
    await expect(kit.page.getByRole('button', { name: 'Back to posts' })).toBeVisible()
    await expect(view(kit.page, 'Posts')).toHaveAttribute('aria-pressed', 'true')
    await kit.page.screenshot({ path: testInfo.outputPath('phone-opened.png') })
    // The user can switch to the chat and back while the post stays open.
    await view(kit.page, 'Chat').click()
    await expect(card).toBeVisible()
    await view(kit.page, 'Posts').click()
    await expect(kit.page.getByRole('button', { name: 'Back to posts' })).toBeVisible()
    // A second tap on the card of the post that is already open shows the Posts view again.
    await view(kit.page, 'Chat').click()
    await card.click()
    await expect(view(kit.page, 'Posts')).toHaveAttribute('aria-pressed', 'true')
    await expect(kit.page.getByRole('button', { name: 'Back to posts' })).toBeVisible()
    await kit.page.getByRole('link', { name: `${r.name} chat` }).click()
    await expect(card).toBeInViewport()
    await expect(view(kit.page, 'Chat')).toHaveAttribute('aria-pressed', 'true')
    await kit.context.close()
  })

  test('an excerpt stays inert and cut with a player link first, a broken image, or an image far below the cut', async ({
    browser,
  }, testInfo) => {
    const kit = await member(browser, testInfo, 'kit')
    const r = await room(kit)
    // The film link has a preview with a player. The player's site must be asked for nothing.
    const film = 'https://films.example/w/harvest'
    let asked = 0
    await kit.page.route('https://films.example/**', async (route) => {
      asked++
      await route.fulfill({ contentType: 'text/html', body: '<body>Player</body>' })
    })
    await kit.page.route('**/api/previews?*', (route) =>
      route.fulfill({
        json: {
          url: film,
          title: 'Harvest at Weald Stray',
          description: 'A short film about the last week of the season on the plots.',
          image: null,
          player: { url: 'https://films.example/embed/harvest', width: 1280, height: 720 },
        },
      }),
    )
    const filmText = uniq('Film night on Friday ')
    const filmPost = await createPost(kit, r.id, `<p data-embed=""><a href="${film}">${film}</a></p><p>${filmText}</p>`)
    // The broken image is answered with 404 in the page.
    const missing = await picture(kit)
    await kit.page.route(`**/img/${missing}**`, (route) => route.fulfill({ status: 404 }))
    const brokenText = uniq('The plot map ')
    const brokenPost = await createPost(
      kit,
      r.id,
      `<p>${brokenText}</p><img src="/img/${missing}" data-image-id="${missing}" alt="A missing map" width="1200" height="800">`,
    )
    const below = await picture(kit)
    const farText = uniq('A long story ')
    const farPost = await createPost(
      kit,
      r.id,
      `<p>${farText}</p>` +
        '<p>The paragraphs after the first one fill the box well before the picture.</p>'.repeat(8) +
        `<img src="/img/${below}" data-image-id="${below}" alt="A late plot" width="1200" height="800">`,
    )
    for (const id of [filmPost, brokenPost, farPost]) await share(kit, id, r.id)
    await open(kit.page, `/r/${r.id}`)

    const cards = kit.page.getByRole('link', { name: `View post by ${kit.username}` })
    const filmCard = cards.filter({ hasText: filmText })
    const brokenCard = cards.filter({ hasText: brokenText })
    const farCard = cards.filter({ hasText: farText })
    await expect(cards).toHaveCount(3)
    for (const card of [filmCard, brokenCard, farCard]) {
      await card.scrollIntoViewIfNeeded()
      await expect(card).toContainText('View post')
      expect(await focusable(card)).toBe(0)
    }
    // The picture far below the cut is not drawn in the box.
    await expect(farCard).toBeInViewport()
    await expect(farCard.getByAltText('A late plot')).not.toBeInViewport()
    await kit.page.screenshot({ path: testInfo.outputPath('hard-cards.png') })

    // A click on the preview's title opens the post. No player loads.
    await filmCard.scrollIntoViewIfNeeded()
    await filmCard.getByText('Harvest at Weald Stray').click({ force: true })
    await expect(kit.page).toHaveURL(new RegExp(`/r/${r.id}\\?post=${filmPost}$`))
    await expect(filmCard.locator('iframe')).toHaveCount(0)
    expect(asked).toBe(0)
    await kit.context.close()
  })
})
