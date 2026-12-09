// Billing (Razorpay subscriptions): types shared by the server contract, main process, preload and Studio.

export type PlanId = "free" | "pro" | "enterprise";
export type BillingInterval = "monthly" | "yearly";

export interface PlanPrice {
  interval: BillingInterval;
  /** Minor units (paise / cents), as Razorpay reports them. */
  amount: number;
  currency: string;
}

export interface PlanInfo {
  id: PlanId;
  name: string;
  tagline: string;
  features: string[];
  /** Live prices from the Razorpay plans configured on the server. Empty when not purchasable in-app. */
  prices: PlanPrice[];
  /** Enterprise: where to get in touch (mailto: or https: link). */
  contact?: string;
}

export type SubscriptionStatus = "none" | "created" | "authenticated" | "active" | "pending" | "halted" | "cancelled" | "completed" | "expired";

export interface BillingStatus {
  /** False until Razorpay keys are configured on the server. */
  configured: boolean;
  /** "prepaid": Pro is bought for a month or a year at a time and does not renew. "subscription": Razorpay renews it. */
  mode?: "prepaid" | "subscription";
  plan: PlanId;
  status: SubscriptionStatus;
  interval?: BillingInterval;
  /** Epoch ms of the next renewal / end of the paid period. */
  renewsAt?: number;
  cancelAtPeriodEnd?: boolean;
  plans: PlanInfo[];
  /** Per-plan daily limits shown on the cards, e.g. { chat: 400, task: 1500, voice: 600 }. */
  limits?: Partial<Record<PlanId, Record<string, number>>>;
  error?: string;
}
