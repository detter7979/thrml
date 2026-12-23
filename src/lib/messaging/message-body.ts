export type MessageBlock =
  | { type: "text"; text: string }
  | { type: "heading"; text: string }
  | { type: "list"; items: string[] }

const BULLET = /^\s*[•\-*]\s+(.+)$/

/** Splits a plain-text message into paragraphs, bullet lists, and the "Heading:" line above a list. */
export function parseMessageBody(body: string): MessageBlock[] {
  const blocks: MessageBlock[] = []
  let paragraph: string[] = []
  const flush = () => {
    if (paragraph.length) blocks.push({ type: "text", text: paragraph.join("\n") })
    paragraph = []
  }

  for (const line of body.replace(/\r\n?/g, "\n").split("\n")) {
    const bullet = line.match(BULLET)
    if (bullet) {
      const last = paragraph[paragraph.length - 1]
      const heading = last && last.length <= 60 && last.endsWith(":") ? paragraph.pop() : null
      flush()
      if (heading) blocks.push({ type: "heading", text: heading.slice(0, -1) })
      const previous = blocks[blocks.length - 1]
      if (previous?.type === "list") previous.items.push(bullet[1].trim())
      else blocks.push({ type: "list", items: [bullet[1].trim()] })
    } else if (line.trim() === "") {
      flush()
    } else {
      paragraph.push(line.trim())
    }
  }
  flush()
  return blocks
}
