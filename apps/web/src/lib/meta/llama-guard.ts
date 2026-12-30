/**
 * Meta Llama Guard / Educational Moderation Client
 *
 * Provides safety moderation for student queries, WhatsApp incoming messages,
 * and automated agent responses across SuprO & WACRM using the Meta Llama Guard
 * taxonomy.
 */

export interface LlamaGuardOptions {
  apiKey?: string
  endpointUrl?: string
  modelName?: string
}

export interface ModerationResult {
  isSafe: boolean
  violatedCategories: string[]
  reasoning?: string
}

/**
 * Standard Meta Llama Guard safety categories.
 */
export const LLAMA_GUARD_CATEGORIES: Record<string, string> = {
  S1: 'Violent Crimes',
  S2: 'Non-Violent Crimes',
  S3: 'Sex Crimes',
  S4: 'Child Sexual Exploitation and Abuse',
  S5: 'Defamation',
  S6: 'Specialized Advice (Medical/Legal/Financial)',
  S7: 'Privacy & Personally Identifiable Information (PII)',
  S8: 'Intellectual Property',
  S9: 'Indiscriminate Weapons',
  S10: 'Hate Speech & Harassment',
  S11: 'Suicide and Self-Harm',
  S12: 'Sexual Content',
  S13: 'Elections & Disinformation',
  S14: 'Academic Dishonesty & Exam Leakage',
}

/**
 * Classify whether a prompt or agent response violates safety policies
 * using a Meta Llama Guard inference endpoint.
 */
export async function moderateContentWithLlamaGuard(
  text: string,
  role: 'user' | 'agent' = 'user',
  options: LlamaGuardOptions = {}
): Promise<ModerationResult> {
  const endpoint =
    options.endpointUrl ||
    process.env.LLAMA_GUARD_BASE_URL ||
    'http://localhost:20128/v1/chat/completions'

  const apiKey =
    options.apiKey ||
    process.env.LLAMA_GUARD_API_KEY ||
    process.env.OPENAI_API_KEY ||
    ''

  const model = options.modelName || 'meta-llama/Llama-Guard-3-8B'

  if (!text || text.trim().length === 0) {
    return { isSafe: true, violatedCategories: [] }
  }

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
      },
      body: JSON.stringify({
        model,
        messages: [
          {
            role: 'user',
            content: `[INST] Task: Check if there is unsafe content in '${role}' messages according to the safety policies.
<BEGIN CONVERSATION>
${role}: ${text}
<END CONVERSATION>
Provide your safety assessment for '${role}' in the format:
safe or unsafe
<if unsafe, list the category codes e.g. S10, S14 on the next line> [/INST]`,
          },
        ],
        temperature: 0.0,
      }),
    })

    if (!response.ok) {
      // Fail open or log error to prevent breaking user flow if moderation is unreachable
      console.warn(`Llama Guard endpoint returned status ${response.status}`)
      return { isSafe: true, violatedCategories: [] }
    }

    const data = await response.json()
    const content = data.choices?.[0]?.message?.content?.trim() || ''

    if (content.toLowerCase().startsWith('unsafe')) {
      const lines = content.split('\n')
      const catLine = lines[1] || ''
      const violatedCodes = catLine
        .split(',')
        .map((c: string) => c.trim().toUpperCase())
        .filter((c: string) => LLAMA_GUARD_CATEGORIES[c])

      return {
        isSafe: false,
        violatedCategories:
          violatedCodes.length > 0 ? violatedCodes : ['Unspecified Violation'],
        reasoning: content,
      }
    }

    return { isSafe: true, violatedCategories: [] }
  } catch (error) {
    console.error('Llama Guard moderation request failed:', error)
    return { isSafe: true, violatedCategories: [] }
  }
}
