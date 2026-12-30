import { describe, expect, it, vi } from 'vitest'
import {
  moderateContentWithLlamaGuard,
  LLAMA_GUARD_CATEGORIES,
} from './llama-guard'

describe('Meta Llama Guard moderation', () => {
  it('returns safe immediately for empty or blank text', async () => {
    const result = await moderateContentWithLlamaGuard('')
    expect(result.isSafe).toBe(true)
    expect(result.violatedCategories).toHaveLength(0)
  })

  it('detects safe academic content', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        return new Response(
          JSON.stringify({
            choices: [{ message: { content: 'safe' } }],
          }),
          { status: 200 }
        )
      })
    )

    const result = await moderateContentWithLlamaGuard(
      'Explain Newton’s third law of motion in Tamil.'
    )
    expect(result.isSafe).toBe(true)
    expect(result.violatedCategories).toHaveLength(0)
  })

  it('flags unsafe content with appropriate category codes', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        return new Response(
          JSON.stringify({
            choices: [{ message: { content: 'unsafe\nS10, S14' } }],
          }),
          { status: 200 }
        )
      })
    )

    const result = await moderateContentWithLlamaGuard('Unsafe query content')
    expect(result.isSafe).toBe(false)
    expect(result.violatedCategories).toContain('S10')
    expect(result.violatedCategories).toContain('S14')
    expect(LLAMA_GUARD_CATEGORIES['S14']).toBe(
      'Academic Dishonesty & Exam Leakage'
    )
  })
})
