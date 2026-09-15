import { z } from 'zod';

const direction = z.enum(['UP', 'DOWN', 'LEFT', 'RIGHT']);

export const clientMessageSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('authenticate'), gameToken: z.string().max(4_096).optional(), devUser: z.string().max(64).optional() }).strict(),
  z.object({ type: z.literal('join_room'), roomId: z.string().min(1).max(128) }).strict(),
  z.object({ type: z.literal('input'), seq: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER), direction }).strict(),
  z.object({ type: z.literal('ping'), clientTimestamp: z.number().finite() }).strict(),
  z.object({ type: z.literal('leave_room') }).strict(),
  z.object({ type: z.literal('start_match') }).strict(),
  z.object({ type: z.literal('add_bot') }).strict(),
  z.object({ type: z.literal('rematch') }).strict()
]);
