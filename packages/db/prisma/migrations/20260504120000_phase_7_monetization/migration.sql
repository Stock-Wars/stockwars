-- Phase 7: monetization. Stripe-driven VIP subscription + currency packs.
--   * New enums: SubscriptionStatus / SubscriptionPlan / PurchaseStatus /
--     CurrencyPackTier.
--   * New tables: Subscription (one-per-user mirror of the Stripe sub),
--     Purchase (one-time + sub checkout sessions), SpendingLedger (powers
--     the rolling $100 / 30-day cap), ProcessedWebhookEvent (idempotency
--     for Stripe retries — without it a retried checkout webhook
--     double-grants currency).
--   * User extensions: stripeCustomerId, VIP cosmetic fields (curated
--     palette only — values validated server-side before write),
--     stockCreationsThisMonth + stockCreationsResetAt for the lazy-reset
--     creation cap.
--   * Stock extensions: customColorPrimary/Accent, customGlyphId,
--     customDescription (200-char), isVerified (lime check on VIP-created
--     stocks; persists across creator's VIP lapses).

-- CreateEnum
CREATE TYPE "SubscriptionStatus" AS ENUM (
  'ACTIVE',
  'PAST_DUE',
  'CANCELED',
  'INCOMPLETE',
  'INCOMPLETE_EXPIRED',
  'UNPAID'
);

CREATE TYPE "SubscriptionPlan" AS ENUM ('VIP_MONTHLY', 'VIP_YEARLY');

CREATE TYPE "PurchaseStatus" AS ENUM (
  'PENDING',
  'COMPLETED',
  'FAILED',
  'REFUNDED',
  'PARTIAL_REFUND'
);

CREATE TYPE "CurrencyPackTier" AS ENUM (
  'PACK_099',
  'PACK_199',
  'PACK_499',
  'PACK_999',
  'PACK_1999',
  'PACK_4999',
  'PACK_9999'
);

-- AlterTable User: Stripe link + VIP cosmetic state + creation counter.
ALTER TABLE "User"
  ADD COLUMN "stripeCustomerId"        TEXT,
  ADD COLUMN "vipUsernameColor"        TEXT,
  ADD COLUMN "vipUsernameGlow"         BOOLEAN     NOT NULL DEFAULT false,
  ADD COLUMN "vipProfileFlairId"       TEXT,
  ADD COLUMN "vipBadgeIds"             TEXT[]      NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "stockCreationsThisMonth" INTEGER     NOT NULL DEFAULT 0,
  ADD COLUMN "stockCreationsResetAt"   TIMESTAMP(3);

CREATE UNIQUE INDEX "User_stripeCustomerId_key" ON "User"("stripeCustomerId");

-- AlterTable Stock: VIP custom branding + verified flag.
ALTER TABLE "Stock"
  ADD COLUMN "customColorPrimary" TEXT,
  ADD COLUMN "customColorAccent"  TEXT,
  ADD COLUMN "customGlyphId"      TEXT,
  ADD COLUMN "customDescription"  VARCHAR(200),
  ADD COLUMN "isVerified"         BOOLEAN NOT NULL DEFAULT false;

-- CreateTable Subscription: one row per user max (enforced by @@unique on userId).
-- Stripe owns the lifecycle; webhooks UPSERT this so isVip() is one indexed read.
CREATE TABLE "Subscription" (
    "id"                   TEXT                 NOT NULL,
    "userId"               TEXT                 NOT NULL,
    "stripeSubscriptionId" TEXT                 NOT NULL,
    "stripeCustomerId"     TEXT                 NOT NULL,
    "status"               "SubscriptionStatus" NOT NULL,
    "plan"                 "SubscriptionPlan"   NOT NULL,
    "currentPeriodStart"   TIMESTAMP(3)         NOT NULL,
    "currentPeriodEnd"     TIMESTAMP(3)         NOT NULL,
    "cancelAtPeriodEnd"    BOOLEAN              NOT NULL DEFAULT false,
    "canceledAt"           TIMESTAMP(3),
    "trialEnd"             TIMESTAMP(3),
    "createdAt"            TIMESTAMP(3)         NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"            TIMESTAMP(3)         NOT NULL,

    CONSTRAINT "Subscription_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Subscription_userId_key"               ON "Subscription"("userId");
CREATE UNIQUE INDEX "Subscription_stripeSubscriptionId_key" ON "Subscription"("stripeSubscriptionId");
CREATE INDEX        "Subscription_stripeCustomerId_idx"     ON "Subscription"("stripeCustomerId");
CREATE INDEX        "Subscription_status_idx"               ON "Subscription"("status");

ALTER TABLE "Subscription"
  ADD CONSTRAINT "Subscription_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;

-- CreateTable Purchase: every Stripe Checkout Session lands here. Pack
-- purchases populate packTier / cashGrantedCents / cosmeticGranted;
-- subscription checkouts leave those null.
CREATE TABLE "Purchase" (
    "id"                    TEXT               NOT NULL,
    "userId"                TEXT               NOT NULL,
    "stripeCheckoutId"      TEXT               NOT NULL,
    "stripePaymentIntentId" TEXT,
    "amountCents"           INTEGER            NOT NULL,
    "currency"              TEXT               NOT NULL DEFAULT 'usd',
    "status"                "PurchaseStatus"   NOT NULL,
    "packTier"              "CurrencyPackTier",
    "cashGrantedCents"      BIGINT,
    "cosmeticGranted"       TEXT,
    "refundedAt"            TIMESTAMP(3),
    "refundedAmountCents"   INTEGER,
    "refundReason"          TEXT,
    "createdAt"             TIMESTAMP(3)       NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Purchase_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Purchase_stripeCheckoutId_key"      ON "Purchase"("stripeCheckoutId");
CREATE UNIQUE INDEX "Purchase_stripePaymentIntentId_key" ON "Purchase"("stripePaymentIntentId");
CREATE INDEX        "Purchase_userId_createdAt_idx"      ON "Purchase"("userId", "createdAt");
CREATE INDEX        "Purchase_status_idx"                ON "Purchase"("status");

ALTER TABLE "Purchase"
  ADD CONSTRAINT "Purchase_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;

-- CreateTable SpendingLedger: rolling 30-day cap source. Refunds DO NOT
-- remove rows here — the cap is "money sent to Stripe in last 30d," net
-- of refunds isn't the point.
CREATE TABLE "SpendingLedger" (
    "id"          TEXT         NOT NULL,
    "userId"      TEXT         NOT NULL,
    "amountCents" INTEGER      NOT NULL,
    "purchaseId"  TEXT         NOT NULL,
    "occurredAt"  TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SpendingLedger_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "SpendingLedger_userId_occurredAt_idx" ON "SpendingLedger"("userId", "occurredAt");

ALTER TABLE "SpendingLedger"
  ADD CONSTRAINT "SpendingLedger_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;

-- CreateTable ProcessedWebhookEvent: Stripe webhook idempotency. Every
-- successful dispatch INSERTs; a duplicate event_id collides on the
-- unique index and the second handler short-circuits.
CREATE TABLE "ProcessedWebhookEvent" (
    "id"            TEXT         NOT NULL,
    "stripeEventId" TEXT         NOT NULL,
    "eventType"     TEXT         NOT NULL,
    "processedAt"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProcessedWebhookEvent_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ProcessedWebhookEvent_stripeEventId_key" ON "ProcessedWebhookEvent"("stripeEventId");
CREATE INDEX        "ProcessedWebhookEvent_processedAt_idx"   ON "ProcessedWebhookEvent"("processedAt");
