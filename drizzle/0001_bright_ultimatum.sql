ALTER TABLE "messes" ADD COLUMN "close_day" integer;--> statement-breakpoint
ALTER TABLE "messes" ADD COLUMN "period_end" text;--> statement-breakpoint
ALTER TABLE "messes" ADD COLUMN "period_ends" jsonb DEFAULT '[]'::jsonb NOT NULL;
--> statement-breakpoint
-- Accounts used to be closed by month ("YYYY-MM"); they are now closed up to a date.
UPDATE "messes" SET "closed_through" = to_char(to_date("closed_through", 'YYYY-MM') + interval '1 month - 1 day', 'YYYY-MM-DD') WHERE length("closed_through") = 7;
