import { describe, expect, it } from 'vitest'
import { cssAssetUrls } from '../../e2e/fixtures/css-asset-urls'
const base = 'http://127.0.0.1:4320/settings/team'
describe('CSS image URL extraction preserves real images and SVG-internal references', () => {
  it('keeps a complete double-quoted data SVG with XML single quotes and nested filter url()', () => {
    const svg =
      "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg'%3E%3Cg filter='url(%23filter1_f_0_583)'/%3E%3C/svg%3E"
    expect(cssAssetUrls([`url("${svg}")`], base)).toEqual([svg])
    expect(cssAssetUrls([`url("${svg}"),url('/assets/team.svg')`], base)).toEqual([
      svg,
      '/assets/team.svg',
    ])
  })
  it('retains ordinary assets, external SVG fragments, encoded filenames and missing resources', () => {
    expect(
      cssAssetUrls(
        [
          'url("/assets/team.svg")',
          "url('/assets/team.svg')",
          'url(/assets/plain.svg)',
          'url("/assets/sprite.svg#mark")',
          'url("%23missing-image.svg")',
          'url("/assets/actually-missing.svg")',
        ],
        base,
      ),
    ).toEqual([
      '/assets/team.svg',
      '/assets/plain.svg',
      '/assets/sprite.svg#mark',
      '%23missing-image.svg',
      '/assets/actually-missing.svg',
    ])
  })
  it('excludes only actual same-document fragment references, without catching decoder failures', () => {
    expect(
      cssAssetUrls(
        ['url(#filter)', 'url("#filter2")', `url("${base}#filter3")`, 'url("/assets/real.svg")'],
        base,
      ),
    ).toEqual(['/assets/real.svg'])
  })
})
