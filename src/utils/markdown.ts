function normalizeLF(text: string): string {
  return text.replace(/\r\n/g, '\n').replace(/\r/g, '\n')
}

function unescapeYamlValue(raw: string): string {
  const trimmed = raw.trim()
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1).replace(/\\"/g, '"').replace(/\\\\/g, '\\')
  }
  return trimmed
}

export function parseVerloomMarkdown(raw: string): {
  uid: string
  title: string
  body: string
  wordCount: number
} {
  const text = normalizeLF(raw)
  let uid = ''
  let title = ''
  let rest = text

  const fmMatch = text.match(/^---\n([\s\S]*?)\n---\n?/)
  if (fmMatch) {
    for (const line of fmMatch[1].split('\n')) {
      const idx = line.indexOf(':')
      if (idx === -1) continue
      const key = line.slice(0, idx).trim()
      const val = unescapeYamlValue(line.slice(idx + 1))
      if (key === 'uid') uid = val
      if (key === 'title') title = val
    }
    rest = text.slice(fmMatch[0].length)
  }

  const stripped = rest.replace(/^\n+/, '')
  const headingMatch = stripped.match(/^#\s+([^\n]+)(?:\n+|$)/)
  let body = stripped
  if (headingMatch) {
    if (!title) title = headingMatch[1].trim()
    body = stripped.slice(headingMatch[0].length)
  }

  const cleanBody = body.replace(/^\n+/, '').trimEnd()
  const pureChars = (cleanBody.match(/[\u4e00-\u9fff\u3400-\u4dbfa-zA-Z0-9]/g) || []).length

  return {
    uid,
    title: title || '未命名章节',
    body: cleanBody,
    wordCount: pureChars
  }
}

export interface RenderedParagraph {
  kind: 'text' | 'divider'
  text: string
}

export function bodyToReaderParagraphs(rawBody: string): RenderedParagraph[] {
  const clean = normalizeLF(rawBody || '').trim()
  if (!clean) return []
  const rawBlocks = clean.split(/\n{2,}/)
  const out: RenderedParagraph[] = []

  for (const rawBlock of rawBlocks) {
    // Handle single-newline separated paragraphs inside a block cleanly too
    const subLines = rawBlock
      .split('\n')
      .map((l) => l.replace(/^[\s\t\u3000\u00A0]+/, '').trimEnd())
      .filter(Boolean)

    for (const line of subLines) {
      if (/^(-{3,}|\*{3,}|_{3,})$/.test(line)) {
        out.push({ kind: 'divider', text: '' })
        continue
      }
      const plain = line
        .replace(/\*\*([^*\n]+?)\*\*/g, '$1')
        .replace(/~~([^~\n]+?)~~/g, '$1')
        .replace(/\*([^*\n]+?)\*/g, '$1')
        .replace(/`([^`\n]+?)`/g, '$1')
      if (plain.trim()) {
        out.push({ kind: 'text', text: plain })
      }
    }
  }
  return out
}

export function formatWordCount(count: number): string {
  if (count >= 10000) {
    return `${(count / 10000).toFixed(1)} 万字`
  }
  return `${count.toLocaleString()} 字`
}
