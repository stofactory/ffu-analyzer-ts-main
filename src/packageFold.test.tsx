import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { PackageFold } from './packageFold'

describe('package fold', () => {
  it('stays collapsed and names the upload when nothing is loaded', () => {
    const html = renderToStaticMarkup(
      <PackageFold hasDocuments={false}>
        <p>Choose PDF and Excel files</p>
      </PackageFold>,
    )
    expect(html).toContain('<summary><span>Upload documents</span>')
    expect(html).toContain('Choose PDF and Excel files')
    expect(html).not.toMatch(/<details[^>]*\sopen[\s>]/)
  })

  it('stays collapsed and names the documents once a package is loaded', () => {
    const html = renderToStaticMarkup(
      <PackageFold hasDocuments>
        <ul className="corpus"><li>09.1 AF.pdf</li></ul>
      </PackageFold>,
    )
    expect(html).toContain('<summary><span>Documents</span>')
    expect(html).not.toContain('Upload documents')
    expect(html).toContain('09.1 AF.pdf')
    expect(html).not.toMatch(/<details[^>]*\sopen[\s>]/)
  })
})
