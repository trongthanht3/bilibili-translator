import { describe, expect, it } from 'vitest'
import { getMixinKey, signWbi } from '../src/core/wbi'

describe('signWbi', () => {
  it('matches the bilibili-API-collect documented vector', () => {
    expect(
      signWbi({ foo: '114', bar: '514', zab: 1919810 }, '7cd084941338484aae1ad9425b84077c', '4932caff0ff746eab6f01bf08b70ac45', 1702204169),
    ).toBe('bar=514&foo=114&wts=1702204169&zab=1919810&w_rid=8f6f2b5b3d485fe1886cec6a0be8c5d4')
  })

  it("strips !'()* from values", () => {
    expect(signWbi({ a: "x!'()*y" }, 'k'.repeat(32), 'k'.repeat(32), 1)).toContain('a=xy&')
  })

  it('builds a 32-char mixin key', () => {
    expect(getMixinKey('7cd084941338484aae1ad9425b84077c', '4932caff0ff746eab6f01bf08b70ac45')).toHaveLength(32)
  })
})
