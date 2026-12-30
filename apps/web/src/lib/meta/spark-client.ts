import OpenAI from 'openai'

/**
 * Meta Spark Client for SuprO / WACRM Web & API
 *
 * Direct integration with Meta Spark (Muse Spark / Llama 3.x)
 * utilizing process.env.META_SPARK_API_KEY.
 */

let cachedClient: OpenAI | null = null

export function getMetaSparkClient(): OpenAI {
  if (cachedClient) return cachedClient

  const apiKey = process.env.META_SPARK_API_KEY || process.env.OPENAI_API_KEY || ''
  const baseURL = process.env.META_SPARK_BASE_URL || 'http://localhost:20128/v1'

  cachedClient = new OpenAI({
    apiKey,
    baseURL,
  })

  return cachedClient
}

export interface SparkCompletionArgs {
  prompt: string
  systemPrompt?: string
  model?: string
  temperature?: number
  jsonMode?: boolean
}

/**
 * Generates an agent response or educational content using Meta Spark.
 */
export async function generateWithMetaSpark(args: SparkCompletionArgs) {
  const {
    prompt,
    systemPrompt = 'You are the Master Educational AI Assistant for SuprO.',
    model = process.env.META_SPARK_MODEL || 'muse-spark-1.3',
    temperature = 0.2,
    jsonMode = false,
  } = args

  const client = getMetaSparkClient()

  const response = await client.chat.completions.create({
    model,
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: prompt },
    ],
    temperature,
    ...(jsonMode ? { response_format: { type: 'json_object' } } : {}),
  })

  const content = response.choices[0]?.message?.content || ''
  if (jsonMode) {
    try {
      return JSON.parse(content)
    } catch {
      return content
    }
  }
  return content
}
