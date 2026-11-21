import { describe, expect, it } from 'vitest'
import { messagePath, postBesideChatPath } from './routes'

const ROOT = '00000000-0000-7000-8000-000000000000'

describe('messagePath', () => {
  it('opens Home chat at the message', () => {
    expect(messagePath(ROOT, 'm1', ROOT)).toBe('/?message=m1')
  })

  it('opens a room or a conversation at the message', () => {
    expect(messagePath('knit', 'm2', ROOT)).toBe('/r/knit?message=m2')
  })

  it('escapes the ids', () => {
    expect(messagePath('a/b', 'c&d', ROOT)).toBe('/r/a%2Fb?message=c%26d')
  })
})

describe('postBesideChatPath', () => {
  it("opens a post in a group's posts pane, beside the group's chat", () => {
    expect(postBesideChatPath(ROOT, 'p1', ROOT)).toBe('/?post=p1')
    expect(postBesideChatPath('knit', 'p/2', ROOT)).toBe('/r/knit?post=p%2F2')
  })
})
