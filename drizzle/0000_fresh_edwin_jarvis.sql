CREATE TYPE "public"."client_status" AS ENUM('active', 'inactive', 'prospect');--> statement-breakpoint
CREATE TYPE "public"."cost_category" AS ENUM('tooling', 'hosting', 'hardware/homelab', 'education', 'other');--> statement-breakpoint
CREATE TYPE "public"."hours_kind" AS ENUM('billable', 'gift');--> statement-breakpoint
CREATE TYPE "public"."invoice_kind" AS ENUM('invoice', 'credit');--> statement-breakpoint
CREATE TYPE "public"."invoice_line_kind" AS ENUM('retainer', 'overflow', 'reimbursable_cost');--> statement-breakpoint
CREATE TYPE "public"."invoice_status" AS ENUM('draft', 'sent', 'paid');--> statement-breakpoint
CREATE TYPE "public"."rate_tier" AS ENUM('relationship', 'market');--> statement-breakpoint
CREATE TYPE "public"."vat_regime" AS ENUM('nl_21', 'eu_reverse_charge', 'non_eu_zero');--> statement-breakpoint
CREATE TABLE "clients" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"status" "client_status" NOT NULL,
	"rate_tier" "rate_tier" NOT NULL,
	"max_days_per_week" integer NOT NULL,
	"vat_id" text,
	"country" text NOT NULL,
	"address" text NOT NULL,
	"currency" text NOT NULL,
	"notes" text
);
--> statement-breakpoint
CREATE TABLE "costs" (
	"id" serial PRIMARY KEY NOT NULL,
	"date" date NOT NULL,
	"description" text NOT NULL,
	"category" "cost_category" NOT NULL,
	"amount_ex_vat" numeric(12, 2) NOT NULL,
	"vat" numeric(12, 2) NOT NULL,
	"client_id" integer,
	"reimbursable" boolean DEFAULT false NOT NULL,
	"receipt_ref" text
);
--> statement-breakpoint
CREATE TABLE "engagements" (
	"id" serial PRIMARY KEY NOT NULL,
	"client_id" integer NOT NULL,
	"retainer_amount" numeric(12, 2),
	"covered_hours_mo" integer,
	"overflow_rate" numeric(12, 2) NOT NULL,
	"currency" text NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"started_at" date NOT NULL,
	"ended_at" date
);
--> statement-breakpoint
CREATE TABLE "hours_entries" (
	"id" serial PRIMARY KEY NOT NULL,
	"engagement_id" integer NOT NULL,
	"date" date NOT NULL,
	"hours" numeric(6, 2) NOT NULL,
	"kind" "hours_kind" NOT NULL,
	"note" text,
	CONSTRAINT "hours_entries_positive" CHECK (("hours_entries"."hours" > 0))
);
--> statement-breakpoint
CREATE TABLE "invoice_lines" (
	"id" serial PRIMARY KEY NOT NULL,
	"invoice_id" integer NOT NULL,
	"kind" "invoice_line_kind" NOT NULL,
	"hours" numeric(6, 2),
	"rate" numeric(12, 2),
	"amount" numeric(12, 2) NOT NULL,
	CONSTRAINT "invoice_lines_overflow_carries_hours_and_rate" CHECK (((kind <> 'overflow') or ((hours is not null) and (rate is not null))))
);
--> statement-breakpoint
CREATE TABLE "invoices" (
	"id" serial PRIMARY KEY NOT NULL,
	"client_id" integer NOT NULL,
	"billing_period" date NOT NULL,
	"invoice_number" text,
	"status" "invoice_status" DEFAULT 'draft' NOT NULL,
	"issued_at" date,
	"paid_at" date,
	"kind" "invoice_kind" DEFAULT 'invoice' NOT NULL,
	"corrects_invoice_id" integer,
	"currency" text NOT NULL,
	"vat_rate" numeric(5, 2) DEFAULT '21.00' NOT NULL,
	"vat_regime" "vat_regime" NOT NULL,
	"total_ex_vat" numeric(12, 2),
	"vat" numeric(12, 2),
	"total" numeric(12, 2),
	CONSTRAINT "invoices_invoice_number_unique" UNIQUE("invoice_number"),
	CONSTRAINT "invoices_credit_matches_reference" CHECK (((kind = 'credit') = (corrects_invoice_id is not null))),
	CONSTRAINT "invoices_billing_period_first_of_month" CHECK ((billing_period = (date_trunc('month', billing_period))::date)),
	CONSTRAINT "invoices_total_consistent" CHECK ((total = total_ex_vat + vat))
);
--> statement-breakpoint
ALTER TABLE "costs" ADD CONSTRAINT "costs_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "engagements" ADD CONSTRAINT "engagements_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hours_entries" ADD CONSTRAINT "hours_entries_engagement_id_engagements_id_fk" FOREIGN KEY ("engagement_id") REFERENCES "public"."engagements"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoice_lines" ADD CONSTRAINT "invoice_lines_invoice_id_invoices_id_fk" FOREIGN KEY ("invoice_id") REFERENCES "public"."invoices"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_corrects_invoice_id_invoices_id_fk" FOREIGN KEY ("corrects_invoice_id") REFERENCES "public"."invoices"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "invoices_client_period_sent_unique" ON "invoices" USING btree ("client_id","billing_period") WHERE kind = 'invoice' and status in ('sent', 'paid');--> statement-breakpoint
-- POST-GENERATION ADDITION — drizzle-kit's schema DSL cannot express triggers; regenerating
-- this migration DELETES the block below and it must be re-appended (human-reviewed, always).
-- WHY: ADR-013 says sent/paid invoices are never deleted, and `invoice_lines` is ON DELETE
-- CASCADE — so a raw DELETE (debug session, future agent, the v1.5 Go service) would silently
-- wipe a sent invoice's lines. ADR-011 doctrine: enforcement lives in tooling, not prose.
-- Scope: DELETE only — updates (status, paid_at) stay domain-level. CASCADE stays: only
-- drafts remain deletable. Syntax per PG 17 docs: CREATE TRIGGER ... EXECUTE FUNCTION
-- (https://www.postgresql.org/docs/17/sql-createtrigger.html), RAISE EXCEPTION
-- (https://www.postgresql.org/docs/17/plpgsql-control-structures.html).
-- Re-appended verbatim from 0000_dark_calypso.sql at the billing-engine schema regen
-- (ADR-016/017 columns; single overflow_rate) — 2026-12-26.
CREATE FUNCTION prevent_sent_invoice_delete() RETURNS trigger AS $$
BEGIN
  IF OLD.status IN ('sent', 'paid') THEN
    RAISE EXCEPTION 'sent/paid invoices are immutable (ADR-013): % cannot be deleted', OLD.id;
  END IF;
  RETURN OLD;
END;
$$ LANGUAGE plpgsql;--> statement-breakpoint
CREATE TRIGGER invoices_no_delete_sent
BEFORE DELETE ON invoices
FOR EACH ROW EXECUTE FUNCTION prevent_sent_invoice_delete();