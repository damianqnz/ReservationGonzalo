import { z } from 'zod'
import { PricingRuleType } from '@/generated/prisma/client'

/** Upper bound for any euro amount or percentage an owner types. */
const MAX_AMOUNT = 100_000

/** Longest stay that is priced or booked: pricing and room blocking loop over every night. */
export const MAX_STAY_NIGHTS = 730
const amount = z.number().max(MAX_AMOUNT)

// ─── Price calculation ────────────────────────────────────────────────────────

export const calculatePriceQuerySchema = z.object({
  propertyId: z.string().min(1),
  roomId: z.string().optional(),
  checkIn: z.iso.date('Invalid check-in date'),
  checkOut: z.iso.date('Invalid check-out date'),
})

// ─── Pricing entries (seasonal prices + pricing rules) ────────────────────────

export const createSeasonalPriceSchema = z.object({
  kind: z.literal('seasonal'),
  name: z.string().min(1).max(100),
  startDate: z.iso.date('Invalid start date'),
  endDate: z.iso.date('Invalid end date'),
  pricePerNight: amount.positive(),
  minNights: z.number().int().min(1).max(365).optional(),
  roomId: z.string().optional(),
})

export const createPricingRuleSchema = z.object({
  kind: z.literal('rule'),
  type: z.nativeEnum(PricingRuleType),
  value: amount.min(0),
  isPercentage: z.boolean(),
  roomId: z.string().optional(),
})

export const createPricingEntrySchema = z
  .discriminatedUnion('kind', [createSeasonalPriceSchema, createPricingRuleSchema])
  .refine(
    (d) =>
      !(d.kind === 'rule' && d.type === PricingRuleType.LONG_STAY_DISCOUNT && d.isPercentage && d.value > 100),
    { path: ['value'], message: 'A percentage discount cannot exceed 100.' },
  )

// ─── Pricing entry update ─────────────────────────────────────────────────────

export const updateSeasonalPriceSchema = z.object({
  kind: z.literal('seasonal'),
  name: z.string().min(1).max(100).optional(),
  startDate: z.iso.date().optional(),
  endDate: z.iso.date().optional(),
  pricePerNight: amount.positive().optional(),
  minNights: z.number().int().min(1).max(365).nullable().optional(),
  roomId: z.string().min(1).nullable().optional(),
})

export const updatePricingRuleSchema = z.object({
  kind: z.literal('rule'),
  value: amount.min(0).optional(),
  isPercentage: z.boolean().optional(),
})

export const updatePricingEntrySchema = z
  .discriminatedUnion('kind', [updateSeasonalPriceSchema, updatePricingRuleSchema])
  .refine(
    // Both are YYYY-MM-DD, so string order is date order. The end date is the last night of the season.
    (d) => !(d.kind === 'seasonal' && d.startDate && d.endDate && d.endDate < d.startDate),
    { path: ['endDate'], message: 'End date cannot be before start date.' },
  )
