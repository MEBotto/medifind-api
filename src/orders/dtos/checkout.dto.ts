import { z } from 'zod';

const CheckoutItemSchema = z.object({
  listingId: z.string().uuid().transform(id => id.toLowerCase()),
  quantity: z.number().int().min(1).max(999),
}).strict();

const CheckoutPharmacySchema = z.object({
  pharmacyId: z.string().uuid().transform(id => id.toLowerCase()),
  items: z.array(CheckoutItemSchema).min(1).max(100),
}).strict();

export const CheckoutSchema = z.array(CheckoutPharmacySchema)
  .min(1).max(100)
  .superRefine((groups, ctx) => {
    const pharmacies = new Set<string>();
    const listings = new Set<string>();
    let count = 0;
    groups.forEach((group, groupIndex) => {
      if (pharmacies.has(group.pharmacyId)) {
        ctx.addIssue({ code: 'custom', path: [groupIndex, 'pharmacyId'], message: 'Duplicate pharmacy' });
      }
      pharmacies.add(group.pharmacyId);
      group.items.forEach((item, itemIndex) => {
        count++;
        if (listings.has(item.listingId)) {
          ctx.addIssue({ code: 'custom', path: [groupIndex, 'items', itemIndex, 'listingId'], message: 'Duplicate listing' });
        }
        listings.add(item.listingId);
      });
    });
    if (count > 100) {
      ctx.addIssue({ code: 'custom', message: 'Checkout cannot contain more than 100 listings' });
    }
  });

export type CheckoutDTO = z.infer<typeof CheckoutSchema>;
