import { z } from 'zod';

export const ALLOWED_PAYMENT_METHODS = ['bkash_gateway', 'bkash', 'cash'];
export const EventPaymentMethodEnum = z.enum(ALLOWED_PAYMENT_METHODS);

export const EventStatusEnum = z.enum(['pending', 'approved', 'declined', 'rejected', 'completed']);

export const EventItemsSchema = z.object({
  food: z.boolean().default(false),
  tshirt: z.boolean().default(false),
});

export const EventDateSchema = z
  .string()
  .trim()
  .min(1, 'Date is required (e.g. YYYY-MM-DD)')
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be formatted as YYYY-MM-DD')
  .refine((val) => {
    const year = parseInt(val.slice(0, 4), 10);
    return year >= 2020 && year <= 2035;
  }, 'Event year must be between 2020 and 2035');

export const EventSchema = z.object({
  title: z.string().trim().min(1, 'Title is required'),
  eventName: z.string().trim().optional(),
  category: z.string().trim().default('General'),
  description: z.string().trim().default(''),
  bannerUrl: z.string().trim().default(''),
  date: EventDateSchema,
  time: z.string().trim().default('10:00 AM'),
  startTime: z.string().trim().default('10:00 AM'),
  endTime: z.string().trim().default(''),
  venue: z.string().trim().min(1, 'Venue is required'),
  venueId: z.string().trim().nullable().optional().default(null),
  venueMaxCapacity: z.coerce.number().int().min(1).nullable().optional().default(null),
  capacity: z.number().int().min(1, 'Capacity must be at least 1').default(100),
  registeredCount: z.number().int().min(0).default(0),
  ticketPrice: z.number().min(0).default(0),
  fee: z.number().min(0).default(0),
  paymentMethods: z.array(EventPaymentMethodEnum).default(ALLOWED_PAYMENT_METHODS),
  bkashNumber: z.string().trim().max(30).nullable().optional().default(null),
  items: EventItemsSchema.default({ food: false, tshirt: false }),
  status: EventStatusEnum.default('pending'),
  createdBy: z.string().min(1, 'Creator UID is required'),
  organizerId: z.string().min(1, 'Organizer ID is required'),
  clubName: z.string().trim().nullable().optional().default(null),
  clubId: z.string().trim().nullable().optional().default(null),
  clubAffiliation: z.string().trim().nullable().optional().default(null),
  rejectionReason: z.string().trim().nullable().default(null),
  createdAt: z.union([z.date(), z.string(), z.any()]).optional(),
  updatedAt: z.union([z.date(), z.string(), z.any()]).optional(),
});

export const CreateEventInputSchema = z
  .object({
    title: z.string().trim().min(1, 'Title / Event name is required').optional(),
    eventName: z.string().trim().min(1).optional(),
    category: z.string().trim().optional(),
    type: z.string().trim().optional(),
    description: z.string().trim().default(''),
    bannerUrl: z.string().trim().default(''),
    imageUrl: z.string().trim().default(''),
    date: EventDateSchema,
    time: z.string().trim().optional(),
    startTime: z.string().trim().optional(),
    endTime: z.string().trim().optional().default(''),
    venue: z.string().trim().min(1, 'Venue is required'),
    venueId: z.string().trim().nullable().optional(),
    venueMaxCapacity: z.coerce.number().int().min(1).nullable().optional(),
    capacity: z.coerce.number().int().min(1, 'Capacity must be at least 1').optional(),
    ticketPrice: z.coerce.number().min(0, 'Ticket price cannot be negative').optional(),
    fee: z.coerce.number().min(0, 'Fee cannot be negative').optional(),
    paymentMethods: z.array(EventPaymentMethodEnum).optional(),
    bkashNumber: z
      .string()
      .trim()
      .max(30, 'bKash number must be under 30 characters')
      .nullable()
      .optional()
      .transform((val) => (val && val.trim() ? val.trim() : null)),
    items: EventItemsSchema.default({ food: false, tshirt: false }),
    clubName: z.string().trim().nullable().optional(),
    clubId: z.string().trim().nullable().optional(),
    clubAffiliation: z.string().trim().nullable().optional(),
    organizerId: z.string().trim().nullable().optional(),
  })
  .refine((data) => data.title || data.eventName, {
    message: 'Event Name / Title is required',
    path: ['title'],
  })
  .refine((data) => data.time || data.startTime, {
    message: 'Event Time is required',
    path: ['time'],
  })
  .refine(
    (data) => {
      const price =
        data.ticketPrice !== undefined ? data.ticketPrice : data.fee !== undefined ? data.fee : 0;
      if (price > 0 && Array.isArray(data.paymentMethods) && data.paymentMethods.length === 0) {
        return false;
      }
      return true;
    },
    {
      message: 'Please select at least one accepted payment method for paid events',
      path: ['paymentMethods'],
    }
  )
  .transform((data) => {
    const finalTitle = (data.title || data.eventName || '').trim();
    const finalTime = (data.time || data.startTime || '').trim();
    const finalBanner = (data.bannerUrl || data.imageUrl || '').trim();
    const finalCategory = (data.category || data.type || 'General').trim();
    const finalPrice =
      data.ticketPrice !== undefined ? data.ticketPrice : data.fee !== undefined ? data.fee : 0;
    const rawMethods =
      finalPrice <= 0
        ? []
        : Array.isArray(data.paymentMethods)
        ? Array.from(new Set(data.paymentMethods))
        : ALLOWED_PAYMENT_METHODS;
    const finalBkashNumber =
      finalPrice > 0 &&
      (rawMethods.includes('bkash') || rawMethods.includes('bkash_gateway')) &&
      data.bkashNumber
        ? data.bkashNumber.trim()
        : null;
    return {
      ...data,
      title: finalTitle,
      eventName: finalTitle,
      category: finalCategory,
      bannerUrl: finalBanner,
      time: finalTime,
      startTime: finalTime,
      endTime: data.endTime || '',
      ticketPrice: finalPrice,
      fee: finalPrice,
      paymentMethods: rawMethods,
      bkashNumber: finalBkashNumber,
    };
  });

export const CreateEventSchema = EventSchema.omit({
  registeredCount: true,
  status: true,
  rejectionReason: true,
  createdAt: true,
  updatedAt: true,
});

export const UpdateEventSchema = EventSchema.partial()
  .omit({
    registeredCount: true,
    createdBy: true,
    organizerId: true,
    createdAt: true,
  })
  .extend({
    capacity: z.coerce.number().int().min(1, 'Capacity must be at least 1').optional(),
    venueId: z.string().trim().nullable().optional(),
    venueMaxCapacity: z.coerce.number().int().min(1).nullable().optional(),
    ticketPrice: z.coerce.number().min(0, 'Ticket price cannot be negative').optional(),
    fee: z.coerce.number().min(0, 'Fee cannot be negative').optional(),
    paymentMethods: z.array(EventPaymentMethodEnum).optional(),
    bkashNumber: z
      .string()
      .trim()
      .max(30, 'bKash number must be under 30 characters')
      .nullable()
      .optional()
      .transform((val) => (val && val.trim() ? val.trim() : null)),
  });

export const UpdateEventStatusSchema = z
  .object({
    status: z.enum(['approved', 'declined', 'rejected', 'completed']),
    reason: z.string().trim().nullable().optional(),
    rejectionReason: z.string().trim().nullable().optional(),
  })
  .refine(
    (data) => {
      if (data.status === 'rejected' || data.status === 'declined') {
        const reasonText = data.rejectionReason || data.reason;
        return typeof reasonText === 'string' && reasonText.length > 0;
      }
      return true;
    },
    {
      message: 'A reason is required when declining or rejecting an event',
      path: ['rejectionReason'],
    }
  )
  .transform((data) => ({
    ...data,
    rejectionReason: data.rejectionReason || data.reason || null,
  }));
