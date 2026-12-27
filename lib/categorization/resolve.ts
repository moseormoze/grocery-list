import { AI_VERSION, classifyWithClaude } from './claude'
import type { CategoryMemory, SupermarketCategory } from './types'

export async function resolveCategory(memory: CategoryMemory, name: string, key: string): Promise<SupermarketCategory> {
  if (memory.manual_section_id) return memory.manual_section_id
  if (memory.ai_section_id && memory.ai_version === AI_VERSION) return memory.ai_section_id
  try { return await classifyWithClaude(name, { key }) ?? 'other' }
  catch { return 'other' }
}
