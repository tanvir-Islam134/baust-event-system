import { z } from 'zod';

export const CreateVenueSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'Room or venue name must be at least 2 characters')
    .max(120, 'Room or venue name cannot exceed 120 characters'),
  building: z
    .string()
    .trim()
    .max(120, 'Building name cannot exceed 120 characters')
    .optional()
    .default(''),
  roomNumber: z
    .string()
    .trim()
    .max(60, 'Room number cannot exceed 60 characters')
    .optional()
    .default(''),
  maxCapacity: z.coerce
    .number({
      invalid_type_error: 'Maximum seating capacity must be a valid number',
    })
    .int('Maximum seating capacity must be a whole number')
    .min(1, 'Maximum seating capacity must be at least 1 seat')
    .max(50000, 'Maximum seating capacity cannot exceed 50,000 seats'),
  notes: z
    .string()
    .trim()
    .max(300, 'Notes cannot exceed 300 characters')
    .optional()
    .default(''),
  isActive: z.boolean().optional().default(true),
});

export const UpdateVenueSchema = CreateVenueSchema.partial().refine(
  (data) => Object.keys(data).length > 0,
  {
    message: 'At least one room or capacity field must be provided for update',
  }
);
