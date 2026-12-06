import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['convex/citations.test.ts', 'src/sourceView.test.tsx', 'src/packageFold.test.tsx'],
  },
})
