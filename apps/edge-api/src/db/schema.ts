/**
 * The lab's database on D1 (SQLite), carried over from the PostgreSQL schema of
 * apps/api (D-146). The same tables, columns and rules, with SQLite's types:
 * - ids are UUIDv7 text made by the Worker (src/db/ids.ts);
 * - times are integers of milliseconds, read as Date;
 * - enums are text with a CHECK, JSON is text;
 * - the audit log's id is an integer that counts up.
 *
 * Design rules (docs/architecture/database.md): learners are pseudonymous; the
 * application archives rather than deletes, and the retention job purges.
 *
 * New in D-146: `users.paid_until`, `usage_events`, `payment_requests` and
 * `settings`.
 */
import { sql } from 'drizzle-orm';
import {
  check,
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  unique,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';
import { uuidv7 } from './ids';

const id = () =>
  text('id')
    .primaryKey()
    .$defaultFn(() => uuidv7());
const at = (name: string) => integer(name, { mode: 'timestamp_ms' });
const createdAt = () =>
  at('created_at')
    .notNull()
    .$defaultFn(() => new Date());
const ref = (name: string) => text(name);
/** A CHECK that a text column holds one of the listed values. */
const oneOf = (name: string, column: unknown, values: readonly string[]) =>
  check(name, sql`${column} IN (${sql.raw(values.map((v) => `'${v}'`).join(', '))})`);

export const ACCOUNT_KINDS = ['adult', 'learner'] as const;
export const PLATFORM_ROLES = ['platform_admin', 'content_author', 'content_reviewer'] as const;
export const SCHOOL_ROLES = ['school_admin', 'teacher', 'student', 'guardian'] as const;
export const CONSENT_SCOPES = ['platform_use', 'ai_tutor', 'gallery'] as const;
export const CONSENT_GRANTORS = ['guardian', 'school'] as const;
export const SCHOOL_STATUSES = ['pending', 'active', 'suspended'] as const;
export const PROGRESS_OUTCOMES = ['step-done', 'lesson-done'] as const;
export const EMAIL_TOKEN_PURPOSES = [
  'verify-email',
  'approve-learner',
  'reset-password',
  'close-account',
] as const;
/** What the lab records of a signed-in user's use (D-146). */
export const USAGE_KINDS = [
  'sign-in',
  'page-open',
  'lesson-open',
  'circuit-made',
  'program-run',
  'time-spent',
] as const;
export const PAYMENT_STATUSES = ['pending', 'approved', 'refused'] as const;

export const schools = sqliteTable(
  'schools',
  {
    id: id(),
    name: text('name').notNull(),
    /** Educational Institute Identification Number, when the school has one. */
    eiin: text('eiin').unique(),
    district: text('district'),
    status: text('status', { enum: SCHOOL_STATUSES }).notNull().default('active'),
    createdAt: createdAt(),
    archivedAt: at('archived_at'),
  },
  (t) => [oneOf('schools_status_valid', t.status, SCHOOL_STATUSES)],
);

export const users = sqliteTable(
  'users',
  {
    id: id(),
    kind: text('kind', { enum: ACCOUNT_KINDS }).notNull(),
    displayName: text('display_name').notNull(),
    email: text('email'),
    passwordHash: text('password_hash'),
    /** A class learner's key, kept as its SHA-256 so that it can be found. */
    signInKeyHash: text('sign_in_key_hash').unique(),
    /** A learner with an account of their own signs in with a name they chose. */
    username: text('username'),
    emailVerifiedAt: at('email_verified_at'),
    /**
     * An adult's mobile number (D-150), as "+8801…". Only for the owner to
     * reach them; it is not verified and signs no one in. Never a learner's:
     * the migration that adds the column carries that CHECK, as SQLite would
     * have to rebuild the whole table to change the table's own.
     */
    phone: text('phone'),
    platformRole: text('platform_role', { enum: PLATFORM_ROLES }),
    locale: text('locale').notNull().default('bn'),
    /**
     * Until when the account's history is kept in full (D-146): set by the
     * owner when a bKash payment is approved. Null, or past, is the free use:
     * 7 days of history, and the five newest circuits.
     */
    paidUntil: at('paid_until'),
    createdAt: createdAt(),
    deactivatedAt: at('deactivated_at'),
    suspendedAt: at('suspended_at'),
    erasedAt: at('erased_at'),
  },
  (t) => [
    uniqueIndex('users_email_unique').on(sql`lower(${t.email})`),
    uniqueIndex('users_username_unique').on(sql`lower(${t.username})`),
    oneOf('users_kind_valid', t.kind, ACCOUNT_KINDS),
    check('users_username_is_for_learners', sql`${t.kind} = 'learner' OR ${t.username} IS NULL`),
    check('users_learner_has_no_contact_details', sql`${t.kind} = 'adult' OR ${t.email} IS NULL`),
    check(
      'users_learner_has_no_platform_role',
      sql`${t.kind} = 'adult' OR ${t.platformRole} IS NULL`,
    ),
  ],
);

export const schoolMemberships = sqliteTable(
  'school_memberships',
  {
    id: id(),
    schoolId: ref('school_id')
      .notNull()
      .references(() => schools.id, { onDelete: 'restrict' }),
    userId: ref('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    role: text('role', { enum: SCHOOL_ROLES }).notNull(),
    createdAt: createdAt(),
    endedAt: at('ended_at'),
  },
  (t) => [
    unique('school_memberships_unique').on(t.schoolId, t.userId, t.role),
    index('school_memberships_user_idx').on(t.userId),
    oneOf('school_memberships_role_valid', t.role, SCHOOL_ROLES),
  ],
);

export const classes = sqliteTable(
  'classes',
  {
    id: id(),
    schoolId: ref('school_id')
      .notNull()
      .references(() => schools.id, { onDelete: 'restrict' }),
    teacherId: ref('teacher_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    name: text('name').notNull(),
    grade: integer('grade').notNull(),
    /** The code itself, so that its teacher can show it again while it works (D-172). */
    joinCode: text('join_code'),
    joinCodeHash: text('join_code_hash').unique(),
    joinCodeExpiresAt: at('join_code_expires_at'),
    createdAt: createdAt(),
    archivedAt: at('archived_at'),
  },
  (t) => [
    index('classes_school_idx').on(t.schoolId),
    index('classes_teacher_idx').on(t.teacherId),
    check('classes_grade_range', sql`${t.grade} BETWEEN 6 AND 12`),
  ],
);

export const classEnrollments = sqliteTable(
  'class_enrollments',
  {
    id: id(),
    classId: ref('class_id')
      .notNull()
      .references(() => classes.id, { onDelete: 'restrict' }),
    learnerId: ref('learner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    pseudonym: text('pseudonym').notNull(),
    createdAt: createdAt(),
    revokedAt: at('revoked_at'),
  },
  (t) => [
    unique('class_enrollments_learner_unique').on(t.classId, t.learnerId),
    unique('class_enrollments_pseudonym_unique').on(t.classId, t.pseudonym),
    index('class_enrollments_learner_idx').on(t.learnerId),
  ],
);

export const consentRecords = sqliteTable(
  'consent_records',
  {
    id: id(),
    learnerId: ref('learner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    schoolId: ref('school_id').references(() => schools.id, { onDelete: 'restrict' }),
    scope: text('scope', { enum: CONSENT_SCOPES }).notNull(),
    grantedBy: text('granted_by', { enum: CONSENT_GRANTORS }).notNull(),
    policyVersion: text('policy_version').notNull(),
    recordedBy: ref('recorded_by')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    grantedAt: at('granted_at')
      .notNull()
      .$defaultFn(() => new Date()),
    revokedAt: at('revoked_at'),
  },
  (t) => [
    index('consent_records_learner_idx').on(t.learnerId, t.scope),
    oneOf('consent_records_scope_valid', t.scope, CONSENT_SCOPES),
    oneOf('consent_records_grantor_valid', t.grantedBy, CONSENT_GRANTORS),
    check(
      'consent_records_school_or_guardian',
      sql`${t.grantedBy} = 'guardian' OR ${t.schoolId} IS NOT NULL`,
    ),
  ],
);

export const projects = sqliteTable(
  'projects',
  {
    id: id(),
    ownerId: ref('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    title: text('title').notNull(),
    createdAt: createdAt(),
    updatedAt: at('updated_at')
      .notNull()
      .$defaultFn(() => new Date()),
    deletedAt: at('deleted_at'),
  },
  (t) => [index('projects_owner_idx').on(t.ownerId, t.updatedAt)],
);

export const projectVersions = sqliteTable(
  'project_versions',
  {
    id: id(),
    projectId: ref('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    version: integer('version').notNull(),
    schemaVersion: integer('schema_version').notNull(),
    document: text('document', { mode: 'json' }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    unique('project_versions_unique').on(t.projectId, t.version),
    check('project_versions_positive', sql`${t.version} > 0`),
    index('project_versions_created_idx').on(t.createdAt),
  ],
);

/**
 * A circuit open to anyone who has its link (D-171): a copy made when it was
 * shared, so that work going on in the circuit is not shown. One open link to
 * a circuit; a closed one is kept, so that its address can say it was closed.
 */
export const shares = sqliteTable(
  'shares',
  {
    id: id(),
    /** In the link's address, as /s/7KQ2MXPA. */
    code: text('code').notNull().unique(),
    projectId: ref('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    document: text('document', { mode: 'json' }).notNull(),
    /** Whether others may make a copy of their own. */
    allowCopy: integer('allow_copy', { mode: 'boolean' }).notNull(),
    /** Whether the page says who made it. Never for a learner. */
    showName: integer('show_name', { mode: 'boolean' }).notNull(),
    createdAt: createdAt(),
    updatedAt: at('updated_at')
      .notNull()
      .$defaultFn(() => new Date()),
    closedAt: at('closed_at'),
  },
  (t) => [
    uniqueIndex('shares_one_open')
      .on(t.projectId)
      .where(sql`${t.closedAt} IS NULL`),
    index('shares_project_idx').on(t.projectId),
  ],
);

/** Append-only record of security-relevant actions. Holds identifiers, never content. */
export const auditLogs = sqliteTable(
  'audit_logs',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    occurredAt: at('occurred_at')
      .notNull()
      .$defaultFn(() => new Date()),
    actorId: ref('actor_id').references(() => users.id, { onDelete: 'set null' }),
    schoolId: ref('school_id').references(() => schools.id, { onDelete: 'set null' }),
    action: text('action').notNull(),
    targetType: text('target_type'),
    targetId: text('target_id'),
    metadata: text('metadata', { mode: 'json' }),
  },
  (t) => [
    index('audit_logs_time_idx').on(t.occurredAt),
    index('audit_logs_actor_idx').on(t.actorId, t.occurredAt),
  ],
);

export const sessions = sqliteTable(
  'sessions',
  {
    id: id(),
    userId: ref('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    tokenHash: text('token_hash').notNull().unique(),
    createdAt: createdAt(),
    expiresAt: at('expires_at').notNull(),
    revokedAt: at('revoked_at'),
    persistent: integer('persistent', { mode: 'boolean' }).notNull().default(true),
  },
  (t) => [index('sessions_user_idx').on(t.userId)],
);

export const lessonAssignments = sqliteTable(
  'lesson_assignments',
  {
    id: id(),
    classId: ref('class_id')
      .notNull()
      .references(() => classes.id, { onDelete: 'restrict' }),
    lessonId: text('lesson_id').notNull(),
    dueAt: at('due_at'),
    createdAt: createdAt(),
    removedAt: at('removed_at'),
  },
  (t) => [index('lesson_assignments_class_idx').on(t.classId)],
);

export const progressEvents = sqliteTable(
  'progress_events',
  {
    id: id(),
    learnerId: ref('learner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    lessonId: text('lesson_id').notNull(),
    step: integer('step').notNull(),
    outcome: text('outcome', { enum: PROGRESS_OUTCOMES }).notNull(),
    clientEventId: text('client_event_id').notNull().unique(),
    occurredAt: at('occurred_at').notNull(),
    receivedAt: at('received_at')
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (t) => [
    index('progress_events_learner_idx').on(t.learnerId, t.lessonId),
    index('progress_events_occurred_idx').on(t.occurredAt),
    oneOf('progress_events_outcome_valid', t.outcome, PROGRESS_OUTCOMES),
    check('progress_events_step_positive', sql`${t.step} >= 0`),
  ],
);

export const teacherInvites = sqliteTable(
  'teacher_invites',
  {
    id: id(),
    schoolId: ref('school_id')
      .notNull()
      .references(() => schools.id, { onDelete: 'restrict' }),
    createdBy: ref('created_by')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    codeHash: text('code_hash').notNull().unique(),
    expiresAt: at('expires_at').notNull(),
    acceptedBy: ref('accepted_by').references(() => users.id, { onDelete: 'restrict' }),
    acceptedAt: at('accepted_at'),
    revokedAt: at('revoked_at'),
    createdAt: createdAt(),
  },
  (t) => [index('teacher_invites_school_idx').on(t.schoolId)],
);

export const guardianLinks = sqliteTable(
  'guardian_links',
  {
    id: id(),
    learnerId: ref('learner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    email: text('email').notNull(),
    approvedAt: at('approved_at'),
    createdAt: createdAt(),
    revokedAt: at('revoked_at'),
  },
  (t) => [index('guardian_links_learner_idx').on(t.learnerId)],
);

export const emailTokens = sqliteTable(
  'email_tokens',
  {
    id: id(),
    userId: ref('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    purpose: text('purpose', { enum: EMAIL_TOKEN_PURPOSES }).notNull(),
    email: text('email').notNull(),
    tokenHash: text('token_hash').notNull().unique(),
    expiresAt: at('expires_at').notNull(),
    usedAt: at('used_at'),
    createdAt: createdAt(),
  },
  (t) => [
    index('email_tokens_user_idx').on(t.userId, t.purpose),
    oneOf('email_tokens_purpose_valid', t.purpose, EMAIL_TOKEN_PURPOSES),
  ],
);

/**
 * What a signed-in user did in the lab (D-146): kept in the lab's own
 * database only, never sent elsewhere. `detail` is a page's path or a lesson's
 * id, never typed content; `seconds` is for time spent. Made on the device, so
 * an event sent twice after being offline is kept once.
 */
export const usageEvents = sqliteTable(
  'usage_events',
  {
    id: id(),
    userId: ref('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    kind: text('kind', { enum: USAGE_KINDS }).notNull(),
    detail: text('detail'),
    seconds: integer('seconds'),
    clientEventId: text('client_event_id').unique(),
    occurredAt: at('occurred_at').notNull(),
    receivedAt: at('received_at')
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (t) => [
    index('usage_events_user_idx').on(t.userId, t.occurredAt),
    index('usage_events_occurred_idx').on(t.occurredAt),
    oneOf('usage_events_kind_valid', t.kind, USAGE_KINDS),
    check('usage_events_seconds_valid', sql`${t.seconds} IS NULL OR ${t.seconds} >= 0`),
  ],
);

/**
 * A payment made by bKash Send Money, waiting for the owner to check it
 * against the bKash statement (D-146). Only the transaction ID and amount are
 * kept, never the sender's number.
 */
export const paymentRequests = sqliteTable(
  'payment_requests',
  {
    id: id(),
    userId: ref('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    /** bKash's transaction ID (TrxID), as the user typed it, in capitals. */
    trxId: text('trx_id').notNull(),
    /** In taka, as the user says they sent. */
    amount: integer('amount').notNull(),
    /** How many months the user paid for, from the price list at the time. */
    months: integer('months').notNull(),
    status: text('status', { enum: PAYMENT_STATUSES }).notNull().default('pending'),
    decidedBy: ref('decided_by').references(() => users.id, { onDelete: 'restrict' }),
    decidedAt: at('decided_at'),
    /** The owner's note on a refusal, shown to the user. */
    note: text('note'),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('payment_requests_trx_unique').on(sql`upper(${t.trxId})`),
    index('payment_requests_status_idx').on(t.status, t.createdAt),
    index('payment_requests_user_idx').on(t.userId),
    oneOf('payment_requests_status_valid', t.status, PAYMENT_STATUSES),
    check('payment_requests_amount_positive', sql`${t.amount} > 0`),
    check('payment_requests_months_positive', sql`${t.months} > 0`),
  ],
);

/**
 * Settings the owner changes in the lab office, such as the bKash number and
 * the price list (D-146): kept here, never in the repository.
 */
export const settings = sqliteTable('settings', {
  key: text('key').primaryKey(),
  value: text('value', { mode: 'json' }).notNull(),
  updatedBy: ref('updated_by').references(() => users.id, { onDelete: 'set null' }),
  updatedAt: at('updated_at')
    .notNull()
    .$defaultFn(() => new Date()),
});

/** How often each account compiled on a day, for its limits (D-154). Kept a week. */
export const compileUse = sqliteTable(
  'compile_use',
  {
    userId: ref('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** The day in Bangladesh, as 2026-12-25. */
    day: text('day').notNull(),
    jobs: integer('jobs').notNull(),
    /** The last minute it compiled in, counted from 1970, and how often in that minute. */
    minute: integer('minute').notNull(),
    minuteJobs: integer('minute_jobs').notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.day] })],
);

/** Counts of wrong passwords and emails asked for (D-174), by the SHA-256 of what was typed. */
export const tries = sqliteTable('tries', {
  key: text('key').primaryKey(),
  count: integer('count').notNull(),
  /** When the count begins again. */
  until: at('until').notNull(),
});

/**
 * The lab's own mailbox for development and tests (MAIL_TRANSPORT "local"):
 * emails kept here instead of sent. Never used in production.
 */
export const devMail = sqliteTable('dev_mail', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  to: text('to').notNull(),
  subject: text('subject').notNull(),
  text: text('text').notNull(),
  sentAt: at('sent_at')
    .notNull()
    .$defaultFn(() => new Date()),
});
