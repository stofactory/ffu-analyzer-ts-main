import type { ReactNode } from 'react'

export function PackageFold({
  hasDocuments,
  children,
}: {
  hasDocuments: boolean
  children: ReactNode
}) {
  const label = hasDocuments ? 'Documents' : 'Upload documents'
  return (
    <details className="package-fold">
      <summary>
        <span>{label}</span>
        <span className="fold-chevron" aria-hidden="true" />
      </summary>
      <div className="package-fold-body">{children}</div>
    </details>
  )
}
