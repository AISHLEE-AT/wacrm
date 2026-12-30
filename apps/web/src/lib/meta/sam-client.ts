/**
 * Meta SAM 3.1 Client for SuprO / WACRM Web & API
 *
 * Provides promptable concept segmentation, diagram extraction,
 * and UI component detection using Meta's Segment Anything Model 3.1.
 */

export interface SamSegmentOptions {
  /** Public image URL or Base64 data URL */
  imageUrl: string
  /** Text prompt for zero-shot concept segmentation e.g. "diagram", "button", "chart" */
  textPrompt?: string
  /** Bounding box prompt [x1, y1, x2, y2] */
  box?: [number, number, number, number]
  /** Point coordinate [x, y] */
  point?: [number, number]
  /** Enable Object Multiplex multi-mask output */
  multimask?: boolean
}

export interface SamSegmentResult {
  masks: string[]
  boxes: Array<[number, number, number, number]>
  scores: number[]
  count: number
}

/**
 * Send an image segmentation request to SAM 3.1.
 */
export async function segmentWithSam3(
  options: SamSegmentOptions
): Promise<SamSegmentResult> {
  const apiKey = process.env.SAM3_API_KEY || process.env.META_SPARK_API_KEY || ''
  const baseUrl = process.env.SAM3_BASE_URL || 'http://localhost:8000/v1/segment'

  const response = await fetch(baseUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
    },
    body: JSON.stringify({
      model: process.env.SAM3_MODEL || 'sam-3.1',
      image: options.imageUrl,
      text_prompt: options.textPrompt,
      box: options.box || null,
      point: options.point || null,
      multimask_output: options.multimask ?? true,
    }),
  })

  if (!response.ok) {
    let errMsg = `SAM 3.1 inference failed: ${response.status}`
    try {
      const err = await response.json()
      if (err?.error?.message) errMsg = err.error.message
    } catch {
      // keep fallback
    }
    throw new Error(errMsg)
  }

  const data = await response.json()
  return {
    masks: data.masks || [],
    boxes: data.boxes || [],
    scores: data.scores || [],
    count: (data.masks || []).length,
  }
}

/**
 * Detect interactive UI elements on mobile screenshots for layout QA.
 */
export async function detectUiElementsInScreenshot(screenshotBase64: string) {
  return segmentWithSam3({
    imageUrl: screenshotBase64,
    textPrompt: 'button, input field, card container, modal, tab bar',
    multimask: true,
  })
}
