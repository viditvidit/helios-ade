/** Desktop management only. These routes never run on the phone listener. */
export type PhoneSettings = {
  addresses: { address: string; tailscale: boolean }[]
  address?: string
  port: number
  listening: boolean
  error?: string
  pairing?: { link: string; expiresAt: number }
  phones: { id: string; name: string; pairedAt: number }[]
}
export type PhoneAction = { action: "configure"; address: string | null } | { action: "pair" } | { action: "remove"; id: string }
