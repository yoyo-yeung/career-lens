import { z } from "zod";
export const stages = ["Applied", "Interview", "Offer", "Rejected"] as const;
export const applicationSchema = z.object({
  id: z.string().min(1),
  company: z.string().min(1),
  role: z.string().min(1),
  location: z.string().optional(),
  applied: z.iso.date(),
  stage: z.enum(stages),
  source: z.enum(["demo", "manual"]),
});
export type Application = z.infer<typeof applicationSchema>;
export interface ApplicationRepository {
  list(): Promise<Application[]>;
}
