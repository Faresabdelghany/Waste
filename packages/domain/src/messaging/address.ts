// A message's address as a log line may tell it.
import type { MessageChannel } from "./vocabulary"

/** An address as a log line tells it: an e-mail's first letter and domain, a phone's last two digits. */
export function maskedAddress(channel: MessageChannel, address: string): string {
  if (channel === "email") {
    const at = address.indexOf("@")
    return at < 1 ? "***" : `${address[0]}***${address.slice(at)}`
  }
  const digits = address.replace(/\D/g, "")
  return digits.length < 2 ? "***" : `***${digits.slice(-2)}`
}
