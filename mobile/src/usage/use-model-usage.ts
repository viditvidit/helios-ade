import { limitsForModel, modelAccount, percentLeft, tightestLimit } from "@helios/shared/usageData"
import { useUsage, type Model } from "@/hub"

/** Percent left on the limit that stops this model first, or undefined without a reading. */
export function useModelUsage(model?: Model) {
  const account = modelAccount(useUsage().accounts, model?.id)
  const limit = account && tightestLimit(limitsForModel(account, model?.name))
  return limit && percentLeft(limit.remaining)
}
