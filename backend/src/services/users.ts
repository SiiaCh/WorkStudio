import type { ProfileUpdateInput } from "../validation/auth.js";
import { prisma } from "../db/prisma.js";
export const publicUserSelect = {
  id: true,
  name: true,
  email: true,
  role: true,
  emailVerifiedAt: true,
  phone: true,
  createdAt: true,
} as const;
export function getProfile(userId: string) {
  return prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: publicUserSelect,
  });
}

export function updateProfile(userId: string, input: ProfileUpdateInput) {
  return prisma.user.update({
    where: { id: userId },
    data: { name: input.name, phone: input.phone },
    select: publicUserSelect,
  });
}
