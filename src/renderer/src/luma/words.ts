// 上游的提示里会说到自己的名字；在这里一律换成 Lumako。
import { i18n } from '@/i18n/i18n'

i18n.use({
  type: 'postProcessor',
  name: 'luma',
  process: (value: string) => (typeof value === 'string' ? value.replaceAll('Orca', 'Kopu') : value)
})
i18n.options.postProcess = 'luma'
