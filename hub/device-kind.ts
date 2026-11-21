import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import type { DeviceKind } from '../src/shared/devices.ts'

function detect(): DeviceKind {
  try {
    if (process.platform === 'darwin') {
      const model = execFileSync('/usr/sbin/sysctl', ['-n', 'hw.model'], { encoding: 'utf8', timeout: 1000 }).trim()
      if (model.startsWith('MacBook')) return 'laptop'
      const battery = execFileSync('/usr/bin/pmset', ['-g', 'batt'], { encoding: 'utf8', timeout: 1000 })
      return battery.includes('InternalBattery') ? 'laptop' : model.startsWith('Xserve') ? 'server' : 'computer'
    }
    if (process.platform === 'linux') {
      const chassis = Number(readFileSync('/sys/class/dmi/id/chassis_type', 'utf8'))
      if ([8, 9, 10, 14, 30, 31, 32].includes(chassis)) return 'laptop'
      if ([17, 23, 28, 29].includes(chassis)) return 'server'
      const vendor = readFileSync('/sys/class/dmi/id/sys_vendor', 'utf8')
      if (/qemu|vmware|xen|amazon|google|openstack/i.test(vendor)) return 'server'
    }
  } catch { /* Unknown hardware uses the generic computer icon. */ }
  return 'computer'
}

export const deviceKind = detect()
