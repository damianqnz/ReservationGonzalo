import { z } from 'zod'

export const settingsUpdateSchema = z
  .strictObject({
    autoIssue: z.boolean(),
    vatRate: z.number().min(0).max(100).multipleOf(0.01).nullable(),
    exemptionCode: z.string().regex(/^M\d{2}$/, 'The exemption code is M followed by two digits.').nullable(),
    seriesId: z.string().regex(/^\d{1,15}$/).nullable(),
    /** ADMIN only */
    ownerId: z.string().regex(/^[A-Za-z0-9_-]{1,50}$/),
  })
  .partial()
  .refine((input) => Object.keys(input).length > 0, { message: 'Nothing to change.' })

export type SettingsUpdate = z.infer<typeof settingsUpdateSchema>
