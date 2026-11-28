import type { Bindings, User } from "../types";

const GB = 1024 ** 3;

export type Plan = {
  id: "free" | "pro" | "selfhost";
  label: string;
  storageBytes: number | null; // null = unlimited
  keepFullRenders: number | null; // full-quality renders kept per project; null = all
  privateProjects: boolean;
  priceMonthly: number | null;
  points: string[];
};

export const PLANS: Record<Plan["id"], Plan> = {
  free: {
    id: "free",
    label: "Free",
    storageBytes: 2 * GB,
    keepFullRenders: 3,
    privateProjects: true,
    priceMonthly: 0,
    points: [
      "Unlimited projects and versions, private until you share them",
      "2 GB of storage",
      "Full-quality renders for your 3 newest versions per project",
      "Older versions keep a 540p preview and their full source, so you can re-render them",
      "Frame comments, compare, fork and remix",
    ],
  },
  pro: {
    id: "pro",
    label: "Pro",
    storageBytes: 100 * GB,
    keepFullRenders: null,
    privateProjects: true,
    priceMonthly: 12,
    points: ["Everything in Free", "100 GB of storage", "Every render kept at full quality", "Priority processing for previews"],
  },
  selfhost: {
    id: "selfhost",
    label: "Self-hosted",
    storageBytes: null,
    keepFullRenders: null,
    privateProjects: true,
    priceMonthly: null,
    points: ["Your own Cloudflare account", "No limits beyond your Cloudflare bill", "Free for personal and noncommercial use"],
  },
};

export const isSelfHosted = (env: Bindings) => env.SELF_HOSTED === "1";

export function planFor(env: Bindings, user: Pick<User, "plan"> | null): Plan {
  if (isSelfHosted(env)) return PLANS.selfhost;
  return PLANS[(user?.plan as Plan["id"]) ?? "free"] ?? PLANS.free;
}
