/** CSS image resources only: quoted data SVG payload is one URL, never recursively scanned. */
export function cssAssetUrls(values: string[], baseURI: string): string[] {
  const documentURL = new URL(baseURI)
  documentURL.hash = ''
  const urls = values.flatMap((value) =>
    [
      ...value.matchAll(
        /url\(\s*(?:"((?:\\.|[^"\\])*)"|'((?:\\.|[^'\\])*)'|((?:\\.|[^)\\])*?))\s*\)/g,
      ),
    ]
      .map((match) => (match[1] ?? match[2] ?? match[3]!).replace(/\\(["'\\()])/g, '$1'))
      .filter((url) => {
        if (url.startsWith('#')) return false
        const resource = new URL(url, baseURI)
        if (!resource.hash) return true
        resource.hash = ''
        return resource.href !== documentURL.href
      }),
  )
  return [...new Set(urls)]
}
