import { parseMessageBody } from "@/lib/messaging/message-body"

/** A message with its paragraphs, headings and lists laid out. Everything is rendered as plain text. */
export function MessageBody({ text }: { text: string }) {
  return (
    <div className="space-y-3 break-words">
      {parseMessageBody(text).map((block, index) => {
        if (block.type === "heading") {
          return (
            <p key={index} className="pt-1 text-sm font-medium text-[#1A1410]">
              {block.text}
            </p>
          )
        }
        if (block.type === "list") {
          return (
            <ul key={index} className="list-disc space-y-1.5 pl-5 marker:text-[#C75B3A]">
              {block.items.map((item, itemIndex) => (
                <li key={itemIndex}>{item}</li>
              ))}
            </ul>
          )
        }
        return (
          <p key={index} className="whitespace-pre-line">
            {block.text}
          </p>
        )
      })}
    </div>
  )
}
