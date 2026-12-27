import { sql } from "drizzle-orm";
import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import type { Pattern, SlotKey, SlotsConfig } from "../lib/meals";

const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const slotCol = () => text("slot").$type<SlotKey>().notNull();

export const users = pgTable("users", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  /** Normalized email or phone number. */
  login: text("login").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  createdAt: createdAt(),
});

export const sessions = pgTable("sessions", {
  tokenHash: text("token_hash").primaryKey(),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
});

export const authAttempts = pgTable("auth_attempts", {
  key: text("key").primaryKey(),
  count: integer("count").notNull(),
  windowStart: timestamp("window_start", { withTimezone: true }).notNull(),
});

export const resetTokens = pgTable("reset_tokens", {
  tokenHash: text("token_hash").primaryKey(),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
});

export const appConfig = pgTable("app_config", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
});

export const messes = pgTable("messes", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  currency: text("currency").notNull(),
  timezone: text("timezone").notNull(),
  inviteCode: text("invite_code").notNull().unique(),
  slots: jsonb("slots").$type<SlotsConfig>().notNull(),
  startDate: text("start_date").notNull(),
  /** Every meal slot up to and including this date has been locked in. */
  finalizedDate: text("finalized_date").notNull(),
  /** Accounts up to and including this date are closed for edits. */
  closedThrough: text("closed_through"),
  /** Day of the month the final calculation falls on. Null = the last day of each month. */
  closeDay: integer("close_day"),
  /** Final calculation date of the running period (null until first worked out). */
  periodEnd: text("period_end"),
  /** Final dates of finished periods, oldest first. Changing closeDay never moves these. */
  periodEnds: jsonb("period_ends").$type<string[]>().notNull().default([]),
  /** Last day the market person was sent the morning plate count. */
  remindedDate: text("reminded_date"),
  createdAt: createdAt(),
});

const messId = () => text("mess_id").notNull().references(() => messes.id, { onDelete: "cascade" });

export const members = pgTable(
  "members",
  {
    id: text("id").primaryKey(),
    messId: messId(),
    /** Null until a person claims this member with the invite code. */
    userId: text("user_id").references(() => users.id, { onDelete: "set null" }),
    name: text("name").notNull(),
    role: text("role").$type<"admin" | "member">().notNull(),
    pattern: jsonb("pattern").$type<Pattern>().notNull(),
    joinedDate: text("joined_date").notNull(),
    leftDate: text("left_date"),
    createdAt: createdAt(),
  },
  (t) => [
    index("members_mess_idx").on(t.messId),
    uniqueIndex("members_mess_user_idx").on(t.messId, t.userId).where(sql`${t.userId} is not null`),
  ],
);

const memberId = (name = "member_id") =>
  text(name).notNull().references(() => members.id, { onDelete: "cascade" });

export const foods = pgTable(
  "foods",
  {
    id: text("id").primaryKey(),
    messId: messId(),
    name: text("name").notNull(),
    /** Meal units in hundredths (rice + egg = 50 means half a meal). */
    units: integer("units").notNull(),
    archived: boolean("archived").notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [index("foods_mess_idx").on(t.messId)],
);

export const routine = pgTable(
  "routine",
  {
    messId: messId(),
    weekday: integer("weekday").notNull(),
    slot: slotCol(),
    foodId: text("food_id").notNull().references(() => foods.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.messId, t.weekday, t.slot] })],
);

/** Date specific information about one meal slot: menu change, cancellation, locked-in menu. */
export const daySlots = pgTable(
  "day_slots",
  {
    messId: messId(),
    date: text("date").notNull(),
    slot: slotCol(),
    overrideFoodId: text("override_food_id").references(() => foods.id, { onDelete: "set null" }),
    cancelled: boolean("cancelled").notNull().default(false),
    note: text("note"),
    finalized: boolean("finalized").notNull().default(false),
    foodName: text("food_name"),
    units: integer("units"),
  },
  (t) => [primaryKey({ columns: [t.messId, t.date, t.slot] })],
);

/** A member's own choice for a meal that is not locked yet. */
export const marks = pgTable(
  "marks",
  {
    messId: messId(),
    memberId: memberId(),
    date: text("date").notNull(),
    slot: slotCol(),
    eat: boolean("eat").notNull(),
  },
  (t) => [primaryKey({ columns: [t.memberId, t.date, t.slot] }), index("marks_mess_date_idx").on(t.messId, t.date)],
);

/** Locked-in meal record, written once the cutoff passes. */
export const meals = pgTable(
  "meals",
  {
    messId: messId(),
    memberId: memberId(),
    date: text("date").notNull(),
    slot: slotCol(),
    eat: boolean("eat").notNull(),
    /** Set when a "did not get my meal" complaint is accepted. */
    waived: boolean("waived").notNull().default(false),
  },
  (t) => [primaryKey({ columns: [t.memberId, t.date, t.slot] }), index("meals_mess_date_idx").on(t.messId, t.date)],
);

export const guests = pgTable(
  "guests",
  {
    id: text("id").primaryKey(),
    messId: messId(),
    memberId: memberId(),
    date: text("date").notNull(),
    slot: slotCol(),
    count: integer("count").notNull(),
    status: text("status").$type<"approved" | "pending" | "rejected" | "cancelled">().notNull(),
    note: text("note"),
    decidedBy: text("decided_by"),
    decisionNote: text("decision_note"),
    createdAt: createdAt(),
  },
  (t) => [index("guests_mess_date_idx").on(t.messId, t.date)],
);

/** Request to change a meal after its cutoff. */
export const requests = pgTable(
  "requests",
  {
    id: text("id").primaryKey(),
    messId: messId(),
    memberId: memberId(),
    date: text("date").notNull(),
    slot: slotCol(),
    wantEat: boolean("want_eat").notNull(),
    reason: text("reason"),
    status: text("status").$type<"pending" | "approved" | "rejected" | "cancelled">().notNull(),
    decidedBy: text("decided_by"),
    decisionNote: text("decision_note"),
    createdAt: createdAt(),
  },
  (t) => [index("requests_mess_idx").on(t.messId, t.status)],
);

export const complaints = pgTable(
  "complaints",
  {
    id: text("id").primaryKey(),
    messId: messId(),
    memberId: memberId(),
    date: text("date").notNull(),
    slot: slotCol(),
    message: text("message").notNull(),
    status: text("status").$type<"open" | "accepted" | "rejected">().notNull(),
    response: text("response"),
    decidedBy: text("decided_by"),
    createdAt: createdAt(),
  },
  (t) => [index("complaints_mess_idx").on(t.messId, t.status)],
);

export const dutyWeekly = pgTable(
  "duty_weekly",
  {
    messId: messId(),
    weekday: integer("weekday").notNull(),
    memberId: memberId(),
  },
  (t) => [primaryKey({ columns: [t.messId, t.weekday] })],
);

export const dutyDates = pgTable(
  "duty_dates",
  {
    messId: messId(),
    date: text("date").notNull(),
    memberId: memberId(),
  },
  (t) => [primaryKey({ columns: [t.messId, t.date] })],
);

/** A member without market duty asks for a different menu; it changes when the mess agrees. */
export const menuRequests = pgTable(
  "menu_requests",
  {
    id: text("id").primaryKey(),
    messId: messId(),
    memberId: memberId(),
    date: text("date").notNull(),
    slot: slotCol(),
    /** A food from the list. Null with no `newName` means back to the usual weekly menu. */
    foodId: text("food_id").references(() => foods.id, { onDelete: "cascade" }),
    /** A dish that is not on the list yet. It is added only if the request passes. */
    newName: text("new_name"),
    newUnits: integer("new_units"),
    note: text("note"),
    status: text("status").$type<"open" | "passed" | "rejected" | "withdrawn" | "closed">().notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("menu_requests_mess_idx").on(t.messId, t.status)],
);

export const menuVotes = pgTable(
  "menu_votes",
  {
    requestId: text("request_id").notNull().references(() => menuRequests.id, { onDelete: "cascade" }),
    memberId: memberId(),
    agree: boolean("agree").notNull(),
  },
  (t) => [primaryKey({ columns: [t.requestId, t.memberId] })],
);

export const expenses = pgTable(
  "expenses",
  {
    id: text("id").primaryKey(),
    messId: messId(),
    payerId: memberId("payer_id"),
    date: text("date").notNull(),
    amount: integer("amount").notNull(),
    category: text("category").$type<"meal" | "common">().notNull(),
    description: text("description").notNull(),
    /** Members sharing a common expense (null for meal expenses). */
    splitIds: jsonb("split_ids").$type<string[] | null>(),
    createdBy: text("created_by").notNull(),
    createdAt: createdAt(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => [index("expenses_mess_date_idx").on(t.messId, t.date)],
);

export const payments = pgTable(
  "payments",
  {
    id: text("id").primaryKey(),
    messId: messId(),
    fromId: memberId("from_id"),
    toId: memberId("to_id"),
    amount: integer("amount").notNull(),
    date: text("date").notNull(),
    note: text("note"),
    createdBy: text("created_by").notNull(),
    createdAt: createdAt(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => [index("payments_mess_date_idx").on(t.messId, t.date)],
);

export const announcements = pgTable(
  "announcements",
  {
    id: text("id").primaryKey(),
    messId: messId(),
    authorId: memberId("author_id"),
    type: text("type").$type<"maid" | "menu" | "general">().notNull(),
    date: text("date").notNull(),
    title: text("title").notNull(),
    body: text("body"),
    createdAt: createdAt(),
  },
  (t) => [index("announcements_mess_date_idx").on(t.messId, t.date)],
);

export const notifications = pgTable(
  "notifications",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    messId: messId(),
    title: text("title").notNull(),
    body: text("body"),
    url: text("url").notNull(),
    createdAt: createdAt(),
    readAt: timestamp("read_at", { withTimezone: true }),
  },
  (t) => [index("notifications_user_idx").on(t.userId, t.createdAt)],
);

export const pushSubscriptions = pgTable(
  "push_subscriptions",
  {
    endpoint: text("endpoint").primaryKey(),
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    p256dh: text("p256dh").notNull(),
    auth: text("auth").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("push_user_idx").on(t.userId)],
);

export const activity = pgTable(
  "activity",
  {
    id: text("id").primaryKey(),
    messId: messId(),
    actorId: text("actor_id"),
    summary: text("summary").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("activity_mess_idx").on(t.messId, t.createdAt)],
);

export type User = typeof users.$inferSelect;
export type Mess = typeof messes.$inferSelect;
export type Member = typeof members.$inferSelect;
export type Food = typeof foods.$inferSelect;
export type DaySlot = typeof daySlots.$inferSelect;
export type Expense = typeof expenses.$inferSelect;
export type Payment = typeof payments.$inferSelect;
