import { ComputerIcon, LaptopIcon, ServerStack01Icon } from '@hugeicons/core-free-icons'
import { Icon } from '@/components/ui/icon'
import type { DeviceKind } from '@/shared/devices'

export function DeviceIcon({ kind = 'computer', className }: { kind?: DeviceKind; className?: string }) {
  return <Icon icon={kind === 'laptop' ? LaptopIcon : kind === 'server' ? ServerStack01Icon : ComputerIcon} className={className} />
}
