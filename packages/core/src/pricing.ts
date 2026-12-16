import { z } from "zod";

export const pricingFileSchema = z.strictObject({
  asOf: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  currency: z.literal("USD"),
  models: z.record(
    z.string().min(1).max(120),
    z.strictObject({
      inputPerMillion: z.number().nonnegative(),
      outputPerMillion: z.number().nonnegative(),
    }),
  ),
});

export type PricingTable = z.infer<typeof pricingFileSchema>;

function round6(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}

export function costForUsage(
  model: string | null,
  inputTokens: number,
  outputTokens: number,
  table: PricingTable | null,
): { costUsd: number | null; pricingKnown: boolean } {
  if (!table || model === null) return { costUsd: null, pricingKnown: false };
  const row = table.models[model];
  if (!row) return { costUsd: null, pricingKnown: false };
  const cost =
    (inputTokens * row.inputPerMillion + outputTokens * row.outputPerMillion) / 1_000_000;
  return { costUsd: round6(cost), pricingKnown: true };
}
