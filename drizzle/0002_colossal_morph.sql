CREATE TABLE "menu_requests" (
	"id" text PRIMARY KEY NOT NULL,
	"mess_id" text NOT NULL,
	"member_id" text NOT NULL,
	"date" text NOT NULL,
	"slot" text NOT NULL,
	"food_id" text,
	"new_name" text,
	"new_units" integer,
	"note" text,
	"status" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "menu_votes" (
	"request_id" text NOT NULL,
	"member_id" text NOT NULL,
	"agree" boolean NOT NULL,
	CONSTRAINT "menu_votes_request_id_member_id_pk" PRIMARY KEY("request_id","member_id")
);
--> statement-breakpoint
ALTER TABLE "menu_requests" ADD CONSTRAINT "menu_requests_mess_id_messes_id_fk" FOREIGN KEY ("mess_id") REFERENCES "public"."messes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "menu_requests" ADD CONSTRAINT "menu_requests_member_id_members_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."members"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "menu_requests" ADD CONSTRAINT "menu_requests_food_id_foods_id_fk" FOREIGN KEY ("food_id") REFERENCES "public"."foods"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "menu_votes" ADD CONSTRAINT "menu_votes_request_id_menu_requests_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."menu_requests"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "menu_votes" ADD CONSTRAINT "menu_votes_member_id_members_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."members"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "menu_requests_mess_idx" ON "menu_requests" USING btree ("mess_id","status");