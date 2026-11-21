import { chatEditor, expect, member, open, test, uniq, ROOT, type Person } from './helpers'

/**
 * Replies in chat. Reply on a message attaches it
 * above the chat editor. The sent reply shows a quote of the original, which
 * scrolls to it. The original's author is notified with the reply kind.
 */
test.describe('replies', () => {
  test('a reply quotes the original for everyone, notifies its author, and the quote leads back to the original', async ({
    browser,
  }, testInfo) => {
    const kit = await member(browser, testInfo, 'kit')
    const mo = await member(browser, testInfo, 'mo')
    await open(kit.page)
    await open(mo.page)
    const original = uniq('Who has the projector ')
    await kit.context.request.post(`/api/groups/${ROOT}/messages`, { data: { body_html: `<p>${original}</p>` } })

    // Mo hovers the message and replies. The message is attached above the editor until the reply is sent.
    const block = mo.page.getByText(original).locator('xpath=ancestor::div[contains(@class,"block-item")][1]')
    await block.hover()
    await block.getByRole('button', { name: 'Reply to this message' }).click()
    await expect(mo.page.getByText('Replying to')).toBeVisible()
    // The editor takes focus on Reply, so mo can type at once.
    await expect(chatEditor(mo.page)).toBeFocused()
    const answer = uniq('I do ')
    await mo.page.keyboard.type(answer)
    kit.username = uniq('renamed')
    expect((await kit.context.request.put('/api/me/username', { data: { username: kit.username } })).ok()).toBeTruthy()
    await expect(mo.page.getByText('Replying to')).toContainText(kit.username)
    await expect(chatEditor(mo.page)).toHaveText(answer)
    await expect(chatEditor(mo.page)).toBeFocused()
    await mo.page.keyboard.press('Enter')
    await expect(mo.page.getByText('Replying to')).toHaveCount(0)

    // Both users see the reply with its quote of the original.
    const quote = `${kit.username}: ${original}`
    await expect(mo.page.getByRole('button', { name: quote })).toBeVisible()
    await expect(kit.page.getByRole('button', { name: quote })).toBeVisible()
    await expect(kit.page.getByText(answer)).toBeVisible()

    // Kit is notified with the reply kind.
    const nav = kit.page.getByRole('navigation', { name: 'Main' })
    await expect(nav.getByRole('button', { name: 'Notifications, unread' })).toBeVisible()
    await open(kit.page, '/notifications')
    // Opening the notification opens the chat at the reply, and the address loses its message parameter.
    await kit.page.getByRole('button', { name: `${mo.username} replied to your message in the chat, new` }).click()
    await expect(kit.page.locator('.block-item .content').getByText(answer, { exact: true })).toBeInViewport()
    await expect(kit.page).toHaveURL(/\/$/)

    // One click on the quote scrolls to the original, even from the bottom of the chat.
    await open(kit.page)
    await kit.page.getByRole('button', { name: quote }).click()
    // The original's own body, not the quote, which repeats its text.
    await expect(kit.page.locator('.block-item .content').getByText(original, { exact: true })).toBeInViewport()
    await kit.context.close()
    await mo.context.close()
  })

  test('a quote of a message on an earlier page shows the original', async ({ browser }, testInfo) => {
    const kit = await member(browser, testInfo, 'kit')
    const room = (await (
      await kit.context.request.post('/api/groups', { data: { kind: 'group', name: uniq('Long chat '), mode: 'both' } })
    ).json()) as { id: string }
    const messages = `/api/groups/${room.id}/messages`
    const original = uniq('Far back ')
    const first = (await (
      await kit.context.request.post(messages, { data: { body_html: `<p>${original}</p>` } })
    ).json()) as {
      id: string
    }
    // More than one page of messages, which is 50, lies between the original and the reply.
    for (let i = 0; i < 60; i++) await kit.context.request.post(messages, { data: { body_html: `<p>filler ${i}</p>` } })
    await kit.context.request.post(messages, { data: { body_html: '<p>Answer</p>', reply_to: first.id } })
    await open(kit.page, `/r/${room.id}`)
    await kit.page.getByRole('button', { name: `${kit.username}: ${original}` }).click()
    await expect(kit.page.locator('.block-item .content').getByText(original, { exact: true })).toBeInViewport()
    await kit.context.close()
  })

  test("@phone Reply is in a message's action bar, which a tap on the message shows", async ({ browser }, testInfo) => {
    const kit = await member(browser, testInfo, 'kit')
    await open(kit.page)
    const text = uniq('On a phone ')
    const sent = await kit.context.request.post(`/api/groups/${ROOT}/messages`, {
      data: { body_html: `<p>${text}</p>` },
    })
    const original = (await sent.json()) as { id: string }
    const block = kit.page.getByText(text).locator('xpath=ancestor::div[contains(@class,"block-item")][1]')
    const reply = block.getByRole('button', { name: 'Reply to this message' })
    await expect(reply).toBeHidden()
    await block.getByText(text).tap()
    await reply.tap()
    await expect(kit.page.getByText('Replying to')).toBeVisible()
    kit.username = uniq('renamed')
    expect((await kit.context.request.put('/api/me/username', { data: { username: kit.username } })).ok()).toBeTruthy()
    await expect(kit.page.getByText('Replying to')).toContainText(kit.username)
    expect((await kit.context.request.delete(`/api/messages/${original.id}`)).ok()).toBeTruthy()
    await expect(kit.page.getByText('Replying to an unavailable message')).toBeVisible()
    await kit.page.screenshot({ path: testInfo.outputPath('unavailable-reply.png') })
    await kit.context.close()
  })

  /**
   * Seeds a reply to the recipient's message that lies several pages back in a room's chat. The recipient writes the
   * later messages, so the chat's single notification keeps pointing at the reply. The recipient's pages start with
   * the chat pane hidden: collapsed on a desktop, and the Posts view on a phone.
   */
  async function oldReply(kit: Person, mo: Person) {
    await kit.page.addInitScript(() => localStorage.setItem('sweet.layout', 'posts'))
    const name = uniq('Old reply ')
    const room = (await (
      await kit.context.request.post('/api/groups', { data: { kind: 'group', name, mode: 'both', visibility: 'open' } })
    ).json()) as { id: string }
    const messages = `/api/groups/${room.id}/messages`
    const original = (await (
      await kit.context.request.post(messages, { data: { body_html: `<p>${uniq('Question ')}</p>` } })
    ).json()) as { id: string }
    const answer = uniq('Old answer ')
    const sent = await mo.context.request.post(messages, {
      data: { body_html: `<p>${answer}</p>`, reply_to: original.id },
    })
    expect(sent.ok(), await sent.text()).toBeTruthy()
    const reply = (await sent.json()) as { id: string }
    // Three default pages of 50 lie between the reply and the newest message.
    for (let i = 0; i < 130; i++) {
      const filler = await kit.context.request.post(messages, { data: { body_html: `<p>later ${i}</p>` } })
      expect(filler.ok()).toBeTruthy()
    }
    const list = (await (await kit.context.request.get('/api/notifications')).json()) as {
      notifications: { kind: string; group_id: string; message_id: string | null }[]
    }
    const notification = list.notifications.find((n) => n.group_id === room.id)
    expect(notification?.kind).toBe('reply')
    expect(notification?.message_id).toBe(reply.id)
    return { room, name, answer, reply }
  }

  for (const tag of ['@dev', '@phone']) {
    test(`${tag} a notification for a reply several pages back opens the chat at that reply`, async ({
      browser,
    }, testInfo) => {
      const kit = await member(browser, testInfo, 'kit')
      const mo = await member(browser, testInfo, 'mo')
      const { room, name, answer, reply } = await oldReply(kit, mo)

      // The page loads after seeding, so the cache holds none of the room's messages.
      await open(kit.page, '/notifications')
      await kit.page.getByRole('button', { name: `${mo.username} replied to your message in ${name}, new` }).click()
      await expect(kit.page).toHaveURL(new RegExp(`/r/${room.id}$`))
      await expect(kit.page.getByRole('heading', { name })).toBeVisible()
      await expect(chatEditor(kit.page)).toBeVisible()
      const target = kit.page.locator(`#message-${reply.id} .content`).getByText(answer, { exact: true })
      await expect(target).toBeInViewport()

      // A newer message does not move the view away from the reply. The message mentions kit, so the
      // Notifications dot shows that its event has arrived.
      const me = (await (await kit.context.request.get('/api/me')).json()) as { id: string }
      await mo.context.request.post(`/api/groups/${room.id}/messages`, {
        data: {
          body_html: `<p><span data-type="mention" data-mention-id="${me.id}">@${kit.username}</span> newer</p>`,
        },
      })
      await expect(kit.page.getByRole('button', { name: 'Notifications, unread' })).toBeVisible()
      await expect(target).toBeInViewport()
      await kit.context.close()
      await mo.context.close()
    })

    test(`${tag} opening the address of a message several pages back shows that message`, async ({
      browser,
    }, testInfo) => {
      const kit = await member(browser, testInfo, 'kit')
      const mo = await member(browser, testInfo, 'mo')
      const { room, name, answer, reply } = await oldReply(kit, mo)
      const target = kit.page.locator(`#message-${reply.id} .content`).getByText(answer, { exact: true })
      let requests = 0
      kit.page.on('request', (r) => {
        if (r.method() === 'GET' && r.url().includes(`/api/groups/${room.id}/messages?`)) requests++
      })

      // The first load of the address, and a second full load of it, each start with an empty cache. Each needs the
      // newest page and the page around the message, however far back the message is.
      for (let load = 0; load < 2; load++) {
        requests = 0
        await open(kit.page, `/r/${room.id}?message=${reply.id}`)
        await expect(kit.page.getByRole('heading', { name })).toBeVisible()
        await expect(chatEditor(kit.page)).toBeVisible()
        await expect(target).toBeInViewport()
        expect(requests).toBe(2)
      }
      await kit.context.close()
      await mo.context.close()
    })
  }

  for (const tag of ['@dev', '@phone']) {
    test(`${tag} a link to a message far back shows that part of the chat, and the chat returns to the newest messages`, async ({
      browser,
    }, testInfo) => {
      const kit = await member(browser, testInfo, 'kit')
      const mo = await member(browser, testInfo, 'mo')
      const room = (await (
        await kit.context.request.post('/api/groups', {
          data: { kind: 'group', name: uniq('Deep '), mode: 'chat', visibility: 'open' },
        })
      ).json()) as { id: string }
      const messages = `/api/groups/${room.id}/messages`
      const text = uniq('Far back ')
      const old = (await (
        await kit.context.request.post(messages, { data: { body_html: `<p>${text}</p>` } })
      ).json()) as { id: string }
      for (let i = 0; i < 100; i += 20)
        await Promise.all(
          Array.from({ length: 20 }, (_, j) =>
            kit.context.request.post(messages, { data: { body_html: `<p>later ${i + j}</p>` } }),
          ),
        )
      const target = kit.page.locator(`#message-${old.id} .content`).getByText(text, { exact: true })
      await open(kit.page, `/r/${room.id}?message=${old.id}`)
      await expect(target).toBeInViewport()

      // A newer message belongs after the part shown, so it is not drawn. It mentions kit, so the Notifications dot
      // shows that its event has arrived. Go to latest shows it.
      const me = (await (await kit.context.request.get('/api/me')).json()) as { id: string }
      const live = (await (
        await mo.context.request.post(messages, {
          data: { body_html: `<p><span data-type="mention" data-mention-id="${me.id}">@${kit.username}</span> hi</p>` },
        })
      ).json()) as { id: string }
      await expect(kit.page.getByRole('button', { name: 'Notifications, unread' })).toBeVisible()
      await expect(kit.page.locator(`#message-${live.id}`)).toHaveCount(0)
      await kit.page.getByRole('button', { name: 'Go to latest' }).click()
      await expect(kit.page.locator(`#message-${live.id}`)).toBeInViewport()
      await expect(kit.page.getByRole('button', { name: 'Load newer' })).toHaveCount(0)

      // Load newer adds the next page below. The first page holds 24 messages after the target. The messages were
      // sent 20 at a time, so their order is fixed only between batches. Messages 40 to 59 always lie after the first
      // page and inside the next one.
      await open(kit.page, `/r/${room.id}?message=${old.id}`)
      await expect(target).toBeInViewport()
      const later = kit.page.locator('.block-item .content').getByText('later 50', { exact: true })
      await expect(later).toHaveCount(0)
      await kit.page.getByRole('button', { name: 'Load newer' }).click()
      await expect(later).toBeAttached()
      await expect(kit.page.getByRole('button', { name: 'Load newer' })).toBeVisible()

      // Sending from older history returns the chat to the newest messages, with the sent message in view.
      const reply = uniq('Sent from older history ')
      await chatEditor(kit.page).click()
      await kit.page.keyboard.type(reply)
      await kit.page.keyboard.press('Enter')
      await expect(kit.page.locator('.block-item .content').getByText(reply, { exact: true })).toBeInViewport()
      await expect(kit.page.locator(`#message-${live.id}`)).toBeAttached()
      await expect(kit.page.getByRole('button', { name: 'Load newer' })).toHaveCount(0)
      await kit.context.close()
      await mo.context.close()
    })

    test(`${tag} a link to a deleted message says so, and the chat shows the newest messages`, async ({
      browser,
    }, testInfo) => {
      const kit = await member(browser, testInfo, 'kit')
      const room = (await (
        await kit.context.request.post('/api/groups', {
          data: { kind: 'group', name: uniq('Deleted '), mode: 'chat', visibility: 'open' },
        })
      ).json()) as { id: string }
      const messages = `/api/groups/${room.id}/messages`
      const gone = (await (
        await kit.context.request.post(messages, { data: { body_html: '<p>Gone</p>' } })
      ).json()) as {
        id: string
      }
      const kept = uniq('Still here ')
      for (let i = 0; i < 60; i++)
        await kit.context.request.post(messages, { data: { body_html: `<p>${i === 59 ? kept : `later ${i}`}</p>` } })
      expect((await kit.context.request.delete(`/api/messages/${gone.id}`)).ok()).toBeTruthy()

      await open(kit.page, `/r/${room.id}?message=${gone.id}`)
      await expect(
        kit.page.getByRole('alert').filter({ hasText: 'This message was deleted or is not in this chat' }),
      ).toBeInViewport()
      await expect(kit.page.locator('.block-item .content').getByText(kept, { exact: true })).toBeInViewport()
      await expect(kit.page).toHaveURL(new RegExp(`/r/${room.id}$`))
      await kit.page.screenshot({ path: testInfo.outputPath('deleted.png') })
      await kit.context.close()
    })
  }
})
