\set ON_ERROR_STOP on
-- Isolated real-definition fixture. PostgreSQL 17 CI only.
-- Structure and function definitions were taken from read-only pg_catalog
-- inspection (2026-12-29 ICT); no rows, customer records, company settings,
-- credentials, URLs, or production identifiers are captured. Supporting
-- identity/settings tables are synthetic projections, not real auth.
-- Never apply this fixture to any Supabase project or migration history.
DO $$ BEGIN
  IF current_database() <> 'custom_payment_realistic_fixture' THEN
    RAISE EXCEPTION 'disposable fixture database required';
  END IF;
END $$;
CREATE SCHEMA app;
CREATE SCHEMA auth;
CREATE SCHEMA extensions;
CREATE EXTENSION btree_gist;
CREATE TABLE auth.users(id uuid PRIMARY KEY);
CREATE TABLE public.users_profiles(id uuid PRIMARY KEY,email text,full_name text);
CREATE TABLE public.branches(id uuid PRIMARY KEY);
CREATE TABLE public.pos_sessions(id uuid PRIMARY KEY);
CREATE TABLE public.package_feature_catalog(code text PRIMARY KEY);
CREATE TABLE public.it_communication_settings(id text PRIMARY KEY,
  billing_legal_name_th text,billing_legal_name_en text,billing_registered_address text,
  billing_registration_no text,billing_email text,billing_vat_registered boolean);
CREATE SEQUENCE public.subscription_receipt_number_seq;
CREATE TABLE public."subscription_packages" (
  "id" uuid NOT NULL DEFAULT gen_random_uuid(),
  "code" text NOT NULL,
  "name" text NOT NULL,
  "monthly_price" numeric(12,2) NOT NULL,
  "max_branches" integer NOT NULL,
  "is_active" boolean NOT NULL DEFAULT true,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "status" text NOT NULL DEFAULT 'active'::text,
  "max_devices" integer,
  "max_users" integer,
  "metadata" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  "yearly_price" numeric(12,2),
  "max_products" integer,
  "monthly_bill_limit" integer,
  "storage_limit_gb" numeric(12,2),
  "retention_months" integer,
  "max_staff_users" integer,
  "max_owner_users" integer,
  "max_manager_users" integer,
  "csv_export_enabled" boolean NOT NULL DEFAULT false,
  "tablet_pos_enabled" boolean NOT NULL DEFAULT false,
  "windows_pos_enabled" boolean NOT NULL DEFAULT false,
  "mobile_app_enabled" boolean NOT NULL DEFAULT false,
  "quota_mode" text NOT NULL DEFAULT 'standard'::text,
  "display_order" integer,
  "monthly_discount_percent" numeric(5,2) NOT NULL DEFAULT 0,
  "yearly_discount_percent" numeric(5,2) NOT NULL DEFAULT 0
);
CREATE TABLE public."tenant_billing_cycles" (
  "id" uuid NOT NULL DEFAULT gen_random_uuid(),
  "tenant_id" uuid NOT NULL,
  "branch_id" uuid,
  "package_id" uuid NOT NULL,
  "period_start" date NOT NULL,
  "period_end" date NOT NULL,
  "amount_due" numeric(12,2) NOT NULL,
  "amount_paid" numeric(12,2) NOT NULL DEFAULT 0,
  "status" text NOT NULL DEFAULT 'unpaid'::text,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "metadata" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "updated_at" timestamp with time zone NOT NULL DEFAULT now()
);
CREATE TABLE public."tenant_custom_package_terms" (
  "tenant_id" uuid NOT NULL,
  "package_id" uuid NOT NULL,
  "status" text NOT NULL DEFAULT 'draft'::text,
  "monthly_price" numeric(12,2) NOT NULL DEFAULT 0,
  "yearly_price" numeric(12,2) NOT NULL DEFAULT 0,
  "monthly_discount_percent" numeric(5,2) NOT NULL DEFAULT 0,
  "yearly_discount_percent" numeric(5,2) NOT NULL DEFAULT 0,
  "max_branches" integer NOT NULL DEFAULT 1,
  "max_devices" integer NOT NULL DEFAULT 1,
  "max_users" integer NOT NULL DEFAULT 1,
  "retention_months" integer NOT NULL DEFAULT 6,
  "max_products" integer,
  "monthly_bill_limit" integer,
  "storage_limit_gb" numeric(12,2),
  "feature_overrides" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "notes" text,
  "version" bigint NOT NULL DEFAULT 1,
  "approved_by" uuid,
  "approved_at" timestamp with time zone,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  "proposed_billing_interval" text
);
CREATE TABLE public."tenant_data_lifecycle" (
  "tenant_id" uuid NOT NULL,
  "lifecycle_status" text NOT NULL DEFAULT 'trial'::text,
  "data_home" text NOT NULL DEFAULT 'primary'::text,
  "desired_data_home" text NOT NULL DEFAULT 'primary'::text,
  "migration_status" text NOT NULL DEFAULT 'idle'::text,
  "source_home" text,
  "target_home" text,
  "trial_started_at" timestamp with time zone,
  "trial_expires_at" timestamp with time zone,
  "grace_until" timestamp with time zone,
  "archive_after" timestamp with time zone,
  "migration_started_at" timestamp with time zone,
  "migration_completed_at" timestamp with time zone,
  "last_snapshot_at" timestamp with time zone,
  "last_verified_at" timestamp with time zone,
  "routing_version" bigint NOT NULL DEFAULT 1,
  "metadata" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  "first_package_started_at" timestamp with time zone,
  "current_package_started_at" timestamp with time zone,
  "subscription_expires_at" timestamp with time zone,
  "retention_until" timestamp with time zone,
  "access_locked" boolean NOT NULL DEFAULT false,
  "lock_reason" text,
  "payment_review_status" text NOT NULL DEFAULT 'none'::text,
  "payment_reviewed_at" timestamp with time zone,
  "payment_reviewed_by" uuid
);
CREATE TABLE public."tenant_feature_subscriptions" (
  "id" uuid NOT NULL DEFAULT gen_random_uuid(),
  "tenant_id" uuid NOT NULL,
  "branch_id" uuid,
  "feature_code" text NOT NULL,
  "is_enabled" boolean NOT NULL DEFAULT true,
  "source" text NOT NULL DEFAULT 'addon'::text,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now()
);
CREATE TABLE public."tenant_subscription_approval_events" (
  "id" uuid NOT NULL DEFAULT gen_random_uuid(),
  "tenant_id" uuid NOT NULL,
  "payment_request_id" uuid,
  "action" text NOT NULL,
  "actor_id" uuid,
  "from_status" text,
  "to_status" text,
  "metadata" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "created_at" timestamp with time zone NOT NULL DEFAULT now()
);
CREATE TABLE public."tenant_subscription_contracts" (
  "id" uuid NOT NULL DEFAULT gen_random_uuid(),
  "tenant_id" uuid NOT NULL,
  "package_id" uuid NOT NULL,
  "contract_type" text NOT NULL DEFAULT 'saas'::text,
  "billing_interval" text NOT NULL DEFAULT 'monthly'::text,
  "deployment_mode" text NOT NULL DEFAULT 'cloud'::text,
  "status" text NOT NULL DEFAULT 'active'::text,
  "branch_limit" integer NOT NULL DEFAULT 1,
  "terminal_limit_per_branch" integer NOT NULL DEFAULT 1,
  "amount_per_cycle" numeric(12,2) NOT NULL DEFAULT 0,
  "currency" text NOT NULL DEFAULT 'THB'::text,
  "auto_renew" boolean NOT NULL DEFAULT true,
  "started_at" timestamp with time zone NOT NULL DEFAULT now(),
  "ended_at" timestamp with time zone,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  "max_branches" integer,
  "max_devices" integer,
  "max_users" integer,
  "metadata" jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE TABLE public."tenant_subscription_payment_requests" (
  "id" uuid NOT NULL DEFAULT gen_random_uuid(),
  "tenant_id" uuid NOT NULL,
  "requested_package_id" uuid,
  "request_type" text NOT NULL,
  "amount_reported" numeric(12,2),
  "currency" text NOT NULL DEFAULT 'THB'::text,
  "evidence_url" text,
  "status" text NOT NULL DEFAULT 'pending'::text,
  "submitted_at" timestamp with time zone NOT NULL DEFAULT now(),
  "reviewed_at" timestamp with time zone,
  "reviewed_by" uuid,
  "review_note" text,
  "metadata" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  "auto_check_status" text NOT NULL DEFAULT 'not_run'::text,
  "auto_check_reason" text,
  "provisional_access_granted_at" timestamp with time zone,
  "provisional_access_expires_at" timestamp with time zone,
  "provisional_access_revoked_at" timestamp with time zone
);
CREATE TABLE public."tenant_subscription_receipts" (
  "id" uuid NOT NULL DEFAULT gen_random_uuid(),
  "tenant_id" uuid NOT NULL,
  "settlement_id" uuid NOT NULL,
  "payment_request_id" uuid NOT NULL,
  "billing_cycle_id" uuid NOT NULL,
  "receipt_number" text NOT NULL,
  "issued_at" timestamp with time zone NOT NULL DEFAULT now(),
  "amount" numeric(12,2) NOT NULL,
  "currency" text NOT NULL DEFAULT 'THB'::text,
  "issuer_snapshot" jsonb NOT NULL,
  "customer_snapshot" jsonb NOT NULL,
  "package_snapshot" jsonb NOT NULL,
  "payment_snapshot" jsonb NOT NULL,
  "document_version" integer NOT NULL DEFAULT 1,
  "created_at" timestamp with time zone NOT NULL DEFAULT now()
);
CREATE TABLE public."tenant_subscription_settlements" (
  "id" uuid NOT NULL DEFAULT gen_random_uuid(),
  "tenant_id" uuid NOT NULL,
  "payment_request_id" uuid NOT NULL,
  "billing_cycle_id" uuid NOT NULL,
  "package_id" uuid NOT NULL,
  "billing_interval" text NOT NULL,
  "amount_received" numeric(12,2) NOT NULL,
  "currency" text NOT NULL DEFAULT 'THB'::text,
  "bank_transaction_reference" text NOT NULL,
  "bank_received_at" timestamp with time zone NOT NULL,
  "verified_by" uuid,
  "verified_at" timestamp with time zone NOT NULL DEFAULT now(),
  "period_start" date NOT NULL,
  "period_end" date NOT NULL,
  "previous_expiry" timestamp with time zone,
  "new_expiry" timestamp with time zone NOT NULL,
  "metadata" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "created_at" timestamp with time zone NOT NULL DEFAULT now()
);
CREATE TABLE public."tenants" (
  "id" uuid NOT NULL DEFAULT gen_random_uuid(),
  "code" text NOT NULL,
  "name" text NOT NULL,
  "owner_name" text,
  "owner_phone" text,
  "package_id" uuid,
  "is_active" boolean NOT NULL DEFAULT true,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  "display_name" text,
  "logo_url" text,
  "company_address" text,
  "contact_phone" text,
  "primary_owner_user_id" uuid,
  "metadata" jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE TABLE public."audit_logs" (
  "id" uuid NOT NULL DEFAULT gen_random_uuid(),
  "tenant_id" uuid,
  "branch_id" uuid,
  "actor_user_id" uuid,
  "actor_role" text NOT NULL,
  "action" text NOT NULL,
  "target_table" text NOT NULL,
  "target_id" uuid,
  "metadata" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "user_id" uuid,
  "role" text,
  "module" text,
  "entity_type" text,
  "entity_id" text,
  "before_data" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "after_data" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "override_by_user_id" uuid,
  "ip_address" inet,
  "user_agent" text,
  "target_user_id" uuid,
  "device_code" text,
  "pos_session_id" uuid,
  "target_type" text,
  "old_value" jsonb,
  "new_value" jsonb
);
CREATE TABLE public."mdm_devices" (
  "id" uuid NOT NULL DEFAULT gen_random_uuid(),
  "tenant_id" uuid NOT NULL,
  "device_id" text NOT NULL,
  "serial_number" text,
  "display_name" text,
  "platform" text NOT NULL DEFAULT 'unknown'::text,
  "app_version" text NOT NULL,
  "app_flavor" text NOT NULL DEFAULT 'unknown'::text,
  "native_generation" text,
  "ownership_type" text NOT NULL DEFAULT 'unknown'::text,
  "enrollment_mode" text NOT NULL DEFAULT 'unknown'::text,
  "is_device_owner" boolean NOT NULL DEFAULT false,
  "is_full_mdm_eligible" boolean NOT NULL DEFAULT false,
  "capabilities" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "last_heartbeat_at" timestamp with time zone,
  "created_at" timestamp with time zone NOT NULL DEFAULT timezone('utc'::text, now()),
  "updated_at" timestamp with time zone NOT NULL DEFAULT timezone('utc'::text, now())
);
CREATE TABLE public."tenant_lifecycle_deletion_reviews" (
  "tenant_id" uuid NOT NULL,
  "lifecycle_kind" text NOT NULL,
  "service_ended_at" timestamp with time zone NOT NULL,
  "access_grace_until" timestamp with time zone NOT NULL,
  "deletion_review_at" timestamp with time zone NOT NULL,
  "review_status" text NOT NULL DEFAULT 'watching'::text,
  "mdm_release_required" boolean NOT NULL DEFAULT false,
  "mdm_release_completed_at" timestamp with time zone,
  "it_notified_at" timestamp with time zone,
  "confirmed_by" uuid,
  "confirmed_at" timestamp with time zone,
  "confirmation_note" text,
  "metadata" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now()
);
CREATE TABLE public."tenant_package_discounts" (
  "id" uuid NOT NULL DEFAULT gen_random_uuid(),
  "tenant_id" uuid NOT NULL,
  "package_id" uuid NOT NULL,
  "title" text NOT NULL,
  "percent" numeric(5,2) NOT NULL,
  "valid_from" date NOT NULL,
  "valid_until" date NOT NULL,
  "duration_unit" text NOT NULL,
  "duration_value" integer NOT NULL,
  "status" text NOT NULL DEFAULT 'active'::text,
  "reason" text NOT NULL,
  "created_by" uuid,
  "cancelled_by" uuid,
  "cancelled_at" timestamp with time zone,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now()
);
CREATE TABLE public."tenant_subscription_receipt_annotations" (
  "receipt_id" uuid NOT NULL,
  "tenant_id" uuid NOT NULL,
  "correction_note" text,
  "voided_at" timestamp with time zone,
  "voided_by" uuid,
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_by" uuid,
  "metadata" jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE TABLE public."tenant_subscription_runtime" (
  "tenant_id" uuid NOT NULL,
  "lifecycle_status" text NOT NULL,
  "access_locked" boolean NOT NULL DEFAULT false,
  "lock_reason" text,
  "expires_at" timestamp with time zone,
  "payment_review_status" text NOT NULL DEFAULT 'none'::text,
  "updated_at" timestamp with time zone NOT NULL DEFAULT now()
);
CREATE TABLE public."tenant_subscription_support_requests" (
  "id" uuid NOT NULL DEFAULT gen_random_uuid(),
  "tenant_id" uuid NOT NULL,
  "billing_cycle_id" uuid,
  "payment_request_id" uuid,
  "reason_code" text NOT NULL,
  "source" text NOT NULL DEFAULT 'pos'::text,
  "requested_by" uuid,
  "message" text,
  "status" text NOT NULL DEFAULT 'queued'::text,
  "email_status" text,
  "email_detail" text,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now()
);
ALTER TABLE public."subscription_packages" ADD CONSTRAINT "subscription_packages_monthly_discount_chk" CHECK (monthly_discount_percent >= 0::numeric AND monthly_discount_percent <= 100::numeric);
ALTER TABLE public."subscription_packages" ADD CONSTRAINT "subscription_packages_quota_mode_chk" CHECK (quota_mode = ANY (ARRAY['standard'::text, 'custom'::text, 'exempt'::text]));
ALTER TABLE public."subscription_packages" ADD CONSTRAINT "subscription_packages_yearly_discount_chk" CHECK (yearly_discount_percent >= 0::numeric AND yearly_discount_percent <= 100::numeric);
ALTER TABLE public."subscription_packages" ADD CONSTRAINT "subscription_packages_pkey" PRIMARY KEY (id);
ALTER TABLE public."subscription_packages" ADD CONSTRAINT "subscription_packages_code_key" UNIQUE (code);
ALTER TABLE public."tenant_billing_cycles" ADD CONSTRAINT "tenant_billing_cycles_pkey" PRIMARY KEY (id);
ALTER TABLE public."tenant_custom_package_terms" ADD CONSTRAINT "tenant_custom_package_terms_max_branches_check" CHECK (max_branches >= 1 AND max_branches <= 10000);
ALTER TABLE public."tenant_custom_package_terms" ADD CONSTRAINT "tenant_custom_package_terms_max_devices_check" CHECK (max_devices >= 1 AND max_devices <= 10000);
ALTER TABLE public."tenant_custom_package_terms" ADD CONSTRAINT "tenant_custom_package_terms_max_products_check" CHECK (max_products IS NULL OR max_products >= 1 AND max_products <= 10000000);
ALTER TABLE public."tenant_custom_package_terms" ADD CONSTRAINT "tenant_custom_package_terms_max_users_check" CHECK (max_users >= 1 AND max_users <= 100000);
ALTER TABLE public."tenant_custom_package_terms" ADD CONSTRAINT "tenant_custom_package_terms_monthly_bill_limit_check" CHECK (monthly_bill_limit IS NULL OR monthly_bill_limit >= 1 AND monthly_bill_limit <= 100000000);
ALTER TABLE public."tenant_custom_package_terms" ADD CONSTRAINT "tenant_custom_package_terms_monthly_discount_percent_check" CHECK (monthly_discount_percent >= 0::numeric AND monthly_discount_percent <= 100::numeric);
ALTER TABLE public."tenant_custom_package_terms" ADD CONSTRAINT "tenant_custom_package_terms_monthly_price_check" CHECK (monthly_price >= 0::numeric);
ALTER TABLE public."tenant_custom_package_terms" ADD CONSTRAINT "tenant_custom_package_terms_retention_months_check" CHECK (retention_months >= 1 AND retention_months <= 120);
ALTER TABLE public."tenant_custom_package_terms" ADD CONSTRAINT "tenant_custom_package_terms_status_check" CHECK (status = ANY (ARRAY['draft'::text, 'approved'::text, 'active'::text, 'retired'::text]));
ALTER TABLE public."tenant_custom_package_terms" ADD CONSTRAINT "tenant_custom_package_terms_storage_limit_gb_check" CHECK (storage_limit_gb IS NULL OR storage_limit_gb > 0::numeric);
ALTER TABLE public."tenant_custom_package_terms" ADD CONSTRAINT "tenant_custom_package_terms_version_check" CHECK (version >= 1);
ALTER TABLE public."tenant_custom_package_terms" ADD CONSTRAINT "tenant_custom_package_terms_yearly_discount_percent_check" CHECK (yearly_discount_percent >= 0::numeric AND yearly_discount_percent <= 100::numeric);
ALTER TABLE public."tenant_custom_package_terms" ADD CONSTRAINT "tenant_custom_package_terms_yearly_price_check" CHECK (yearly_price >= 0::numeric);
ALTER TABLE public."tenant_custom_package_terms" ADD CONSTRAINT "tenant_custom_terms_proposed_billing_chk" CHECK (proposed_billing_interval IS NULL OR (proposed_billing_interval = ANY (ARRAY['monthly'::text, 'yearly'::text])));
ALTER TABLE public."tenant_custom_package_terms" ADD CONSTRAINT "tenant_custom_package_terms_pkey" PRIMARY KEY (tenant_id);
ALTER TABLE public."tenant_data_lifecycle" ADD CONSTRAINT "tenant_data_lifecycle_desired_home_chk" CHECK (desired_data_home = ANY (ARRAY['primary'::text, 'trial'::text, 'archive'::text]));
ALTER TABLE public."tenant_data_lifecycle" ADD CONSTRAINT "tenant_data_lifecycle_grace_window_chk" CHECK (grace_until IS NULL OR trial_expires_at IS NULL OR grace_until >= trial_expires_at);
ALTER TABLE public."tenant_data_lifecycle" ADD CONSTRAINT "tenant_data_lifecycle_home_chk" CHECK (data_home = ANY (ARRAY['primary'::text, 'trial'::text, 'archive'::text]));
ALTER TABLE public."tenant_data_lifecycle" ADD CONSTRAINT "tenant_data_lifecycle_migration_status_chk" CHECK (migration_status = ANY (ARRAY['idle'::text, 'planned'::text, 'copying'::text, 'verifying'::text, 'cutover'::text, 'complete'::text, 'failed'::text]));
ALTER TABLE public."tenant_data_lifecycle" ADD CONSTRAINT "tenant_data_lifecycle_payment_review_status_chk" CHECK (payment_review_status = ANY (ARRAY['none'::text, 'pending'::text, 'under_review'::text, 'approved'::text, 'rejected'::text]));
ALTER TABLE public."tenant_data_lifecycle" ADD CONSTRAINT "tenant_data_lifecycle_source_home_chk" CHECK (source_home IS NULL OR (source_home = ANY (ARRAY['primary'::text, 'trial'::text, 'archive'::text])));
ALTER TABLE public."tenant_data_lifecycle" ADD CONSTRAINT "tenant_data_lifecycle_status_chk" CHECK (lifecycle_status = ANY (ARRAY['sales_demo'::text, 'trial'::text, 'active'::text, 'grace'::text, 'suspended'::text, 'expired'::text, 'migrating'::text, 'archived'::text]));
ALTER TABLE public."tenant_data_lifecycle" ADD CONSTRAINT "tenant_data_lifecycle_target_home_chk" CHECK (target_home IS NULL OR (target_home = ANY (ARRAY['primary'::text, 'trial'::text, 'archive'::text])));
ALTER TABLE public."tenant_data_lifecycle" ADD CONSTRAINT "tenant_data_lifecycle_trial_window_chk" CHECK (trial_expires_at IS NULL OR trial_started_at IS NULL OR trial_expires_at > trial_started_at);
ALTER TABLE public."tenant_data_lifecycle" ADD CONSTRAINT "tenant_data_lifecycle_pkey" PRIMARY KEY (tenant_id);
ALTER TABLE public."tenant_feature_subscriptions" ADD CONSTRAINT "tenant_feature_subscriptions_pkey" PRIMARY KEY (id);
ALTER TABLE public."tenant_feature_subscriptions" ADD CONSTRAINT "tenant_feature_subscriptions_tenant_id_branch_id_feature_co_key" UNIQUE (tenant_id, branch_id, feature_code);
ALTER TABLE public."tenant_subscription_approval_events" ADD CONSTRAINT "tenant_subscription_approval_events_action_check" CHECK (action = ANY (ARRAY['approve'::text, 'reject'::text, 'lock'::text, 'unlock'::text, 'trial_start'::text, 'renewal'::text]));
ALTER TABLE public."tenant_subscription_approval_events" ADD CONSTRAINT "tenant_subscription_approval_events_pkey" PRIMARY KEY (id);
ALTER TABLE public."tenant_subscription_contracts" ADD CONSTRAINT "tenant_subscription_contracts_status_check" CHECK (status = ANY (ARRAY['trial'::text, 'active'::text, 'suspended'::text, 'expired'::text, 'cancelled'::text]));
ALTER TABLE public."tenant_subscription_contracts" ADD CONSTRAINT "tenant_subscription_contracts_pkey" PRIMARY KEY (id);
ALTER TABLE public."tenant_subscription_payment_requests" ADD CONSTRAINT "tenant_subscription_payment_requests_auto_check_status_chk" CHECK (auto_check_status = ANY (ARRAY['not_run'::text, 'passed'::text, 'needs_review'::text, 'failed'::text]));
ALTER TABLE public."tenant_subscription_payment_requests" ADD CONSTRAINT "tenant_subscription_payment_requests_request_type_check" CHECK (request_type = ANY (ARRAY['trial_conversion'::text, 'renewal'::text, 'new_subscription'::text, 'package_change'::text]));
ALTER TABLE public."tenant_subscription_payment_requests" ADD CONSTRAINT "tenant_subscription_payment_requests_status_check" CHECK (status = ANY (ARRAY['pending'::text, 'under_review'::text, 'approved'::text, 'rejected'::text, 'cancelled'::text]));
ALTER TABLE public."tenant_subscription_payment_requests" ADD CONSTRAINT "tenant_subscription_payment_requests_pkey" PRIMARY KEY (id);
ALTER TABLE public."tenant_subscription_receipts" ADD CONSTRAINT "tenant_subscription_receipts_amount_check" CHECK (amount > 0::numeric);
ALTER TABLE public."tenant_subscription_receipts" ADD CONSTRAINT "tenant_subscription_receipts_document_version_check" CHECK (document_version = 1);
ALTER TABLE public."tenant_subscription_receipts" ADD CONSTRAINT "tenant_subscription_receipts_pkey" PRIMARY KEY (id);
ALTER TABLE public."tenant_subscription_receipts" ADD CONSTRAINT "tenant_subscription_receipts_billing_cycle_id_key" UNIQUE (billing_cycle_id);
ALTER TABLE public."tenant_subscription_receipts" ADD CONSTRAINT "tenant_subscription_receipts_payment_request_id_key" UNIQUE (payment_request_id);
ALTER TABLE public."tenant_subscription_receipts" ADD CONSTRAINT "tenant_subscription_receipts_receipt_number_key" UNIQUE (receipt_number);
ALTER TABLE public."tenant_subscription_receipts" ADD CONSTRAINT "tenant_subscription_receipts_settlement_id_key" UNIQUE (settlement_id);
ALTER TABLE public."tenant_subscription_settlements" ADD CONSTRAINT "tenant_subscription_settlements_amount_received_check" CHECK (amount_received > 0::numeric);
ALTER TABLE public."tenant_subscription_settlements" ADD CONSTRAINT "tenant_subscription_settlements_billing_interval_check" CHECK (billing_interval = ANY (ARRAY['monthly'::text, 'yearly'::text]));
ALTER TABLE public."tenant_subscription_settlements" ADD CONSTRAINT "tenant_subscription_settlements_check" CHECK (period_end > period_start);
ALTER TABLE public."tenant_subscription_settlements" ADD CONSTRAINT "tenant_subscription_settlements_check1" CHECK (new_expiry > COALESCE(previous_expiry, '-infinity'::timestamp with time zone));
ALTER TABLE public."tenant_subscription_settlements" ADD CONSTRAINT "tenant_subscription_settlements_pkey" PRIMARY KEY (id);
ALTER TABLE public."tenant_subscription_settlements" ADD CONSTRAINT "tenant_subscription_settlements_billing_cycle_id_key" UNIQUE (billing_cycle_id);
ALTER TABLE public."tenant_subscription_settlements" ADD CONSTRAINT "tenant_subscription_settlements_payment_request_id_key" UNIQUE (payment_request_id);
ALTER TABLE public."tenants" ADD CONSTRAINT "tenants_pkey" PRIMARY KEY (id);
ALTER TABLE public."tenants" ADD CONSTRAINT "tenants_code_key" UNIQUE (code);
ALTER TABLE public."audit_logs" ADD CONSTRAINT "audit_logs_actor_required_unless_system" CHECK (actor_user_id IS NOT NULL OR actor_role = 'system'::text);
ALTER TABLE public."audit_logs" ADD CONSTRAINT "audit_logs_pkey" PRIMARY KEY (id);
ALTER TABLE public."mdm_devices" ADD CONSTRAINT "mdm_devices_capabilities_array_check" CHECK (jsonb_typeof(capabilities) = 'array'::text);
ALTER TABLE public."mdm_devices" ADD CONSTRAINT "mdm_devices_enrollment_mode_check" CHECK (enrollment_mode = ANY (ARRAY['android_enterprise_device_owner'::text, 'fully_managed'::text, 'dedicated_device'::text, 'work_profile'::text, 'none'::text, 'unknown'::text]));
ALTER TABLE public."mdm_devices" ADD CONSTRAINT "mdm_devices_ownership_type_check" CHECK (ownership_type = ANY (ARRAY['company_owned'::text, 'company_financed'::text, 'customer_owned'::text, 'byod'::text, 'unknown'::text]));
ALTER TABLE public."mdm_devices" ADD CONSTRAINT "mdm_devices_platform_check" CHECK (platform = ANY (ARRAY['android'::text, 'web'::text, 'ios'::text, 'windows'::text, 'unknown'::text]));
ALTER TABLE public."mdm_devices" ADD CONSTRAINT "mdm_devices_pkey" PRIMARY KEY (id);
ALTER TABLE public."mdm_devices" ADD CONSTRAINT "mdm_devices_unique_device" UNIQUE (tenant_id, device_id);
ALTER TABLE public."tenant_lifecycle_deletion_reviews" ADD CONSTRAINT "tenant_lifecycle_deletion_reviews_check" CHECK (deletion_review_at >= service_ended_at);
ALTER TABLE public."tenant_lifecycle_deletion_reviews" ADD CONSTRAINT "tenant_lifecycle_deletion_reviews_check1" CHECK (access_grace_until >= service_ended_at);
ALTER TABLE public."tenant_lifecycle_deletion_reviews" ADD CONSTRAINT "tenant_lifecycle_deletion_reviews_lifecycle_kind_check" CHECK (lifecycle_kind = ANY (ARRAY['trial'::text, 'subscription'::text]));
ALTER TABLE public."tenant_lifecycle_deletion_reviews" ADD CONSTRAINT "tenant_lifecycle_deletion_reviews_review_status_check" CHECK (review_status = ANY (ARRAY['watching'::text, 'retention_window'::text, 'ready_for_it_review'::text, 'keep'::text, 'delete_approved'::text, 'mdm_release_pending'::text, 'ready_to_delete'::text, 'cancelled'::text]));
ALTER TABLE public."tenant_lifecycle_deletion_reviews" ADD CONSTRAINT "tenant_lifecycle_deletion_reviews_pkey" PRIMARY KEY (tenant_id);
ALTER TABLE public."tenant_package_discounts" ADD CONSTRAINT "tenant_package_discount_date_order" CHECK (valid_until >= valid_from);
ALTER TABLE public."tenant_package_discounts" ADD CONSTRAINT "tenant_package_discounts_duration_unit_check" CHECK (duration_unit = ANY (ARRAY['day'::text, 'month'::text, 'year'::text]));
ALTER TABLE public."tenant_package_discounts" ADD CONSTRAINT "tenant_package_discounts_duration_value_check" CHECK (duration_value >= 1 AND duration_value <= 3650);
ALTER TABLE public."tenant_package_discounts" ADD CONSTRAINT "tenant_package_discounts_percent_check" CHECK (percent > 0::numeric AND percent < 100::numeric);
ALTER TABLE public."tenant_package_discounts" ADD CONSTRAINT "tenant_package_discounts_reason_check" CHECK (length(btrim(reason)) >= 4 AND length(btrim(reason)) <= 600);
ALTER TABLE public."tenant_package_discounts" ADD CONSTRAINT "tenant_package_discounts_status_check" CHECK (status = ANY (ARRAY['active'::text, 'cancelled'::text]));
ALTER TABLE public."tenant_package_discounts" ADD CONSTRAINT "tenant_package_discounts_title_check" CHECK (length(btrim(title)) >= 2 AND length(btrim(title)) <= 160);
ALTER TABLE public."tenant_package_discounts" ADD CONSTRAINT "tenant_package_discounts_pkey" PRIMARY KEY (id);
ALTER TABLE public."tenant_package_discounts" ADD CONSTRAINT "tenant_package_discount_no_overlap" EXCLUDE USING gist (tenant_id WITH =, daterange(valid_from, valid_until + 1, '[)'::text) WITH &&) WHERE (status = 'active'::text);
ALTER TABLE public."tenant_subscription_receipt_annotations" ADD CONSTRAINT "tenant_subscription_receipt_annotations_note_len" CHECK (correction_note IS NULL OR char_length(correction_note) <= 1000);
ALTER TABLE public."tenant_subscription_receipt_annotations" ADD CONSTRAINT "tenant_subscription_receipt_annotations_pkey" PRIMARY KEY (receipt_id);
ALTER TABLE public."tenant_subscription_runtime" ADD CONSTRAINT "tenant_subscription_runtime_pkey" PRIMARY KEY (tenant_id);
ALTER TABLE public."tenant_subscription_support_requests" ADD CONSTRAINT "tenant_subscription_support_requests_status_chk" CHECK (status = ANY (ARRAY['queued'::text, 'sent'::text, 'failed'::text, 'resolved'::text]));
ALTER TABLE public."tenant_subscription_support_requests" ADD CONSTRAINT "tenant_subscription_support_requests_pkey" PRIMARY KEY (id);
ALTER TABLE public."tenant_billing_cycles" ADD CONSTRAINT "tenant_billing_cycles_branch_id_fkey" FOREIGN KEY (branch_id) REFERENCES branches(id) ON DELETE SET NULL;
ALTER TABLE public."tenant_billing_cycles" ADD CONSTRAINT "tenant_billing_cycles_package_id_fkey" FOREIGN KEY (package_id) REFERENCES subscription_packages(id);
ALTER TABLE public."tenant_billing_cycles" ADD CONSTRAINT "tenant_billing_cycles_tenant_id_fkey" FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE;
ALTER TABLE public."tenant_custom_package_terms" ADD CONSTRAINT "tenant_custom_package_terms_approved_by_fkey" FOREIGN KEY (approved_by) REFERENCES users_profiles(id) ON DELETE SET NULL;
ALTER TABLE public."tenant_custom_package_terms" ADD CONSTRAINT "tenant_custom_package_terms_package_id_fkey" FOREIGN KEY (package_id) REFERENCES subscription_packages(id) ON DELETE RESTRICT;
ALTER TABLE public."tenant_custom_package_terms" ADD CONSTRAINT "tenant_custom_package_terms_tenant_id_fkey" FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE;
ALTER TABLE public."tenant_data_lifecycle" ADD CONSTRAINT "tenant_data_lifecycle_tenant_id_fkey" FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE;
ALTER TABLE public."tenant_feature_subscriptions" ADD CONSTRAINT "tenant_feature_subscriptions_branch_id_fkey" FOREIGN KEY (branch_id) REFERENCES branches(id) ON DELETE CASCADE;
ALTER TABLE public."tenant_feature_subscriptions" ADD CONSTRAINT "tenant_feature_subscriptions_feature_code_fkey" FOREIGN KEY (feature_code) REFERENCES package_feature_catalog(code) ON DELETE CASCADE;
ALTER TABLE public."tenant_feature_subscriptions" ADD CONSTRAINT "tenant_feature_subscriptions_tenant_id_fkey" FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE;
ALTER TABLE public."tenant_subscription_approval_events" ADD CONSTRAINT "tenant_subscription_approval_events_payment_request_id_fkey" FOREIGN KEY (payment_request_id) REFERENCES tenant_subscription_payment_requests(id) ON DELETE SET NULL;
ALTER TABLE public."tenant_subscription_approval_events" ADD CONSTRAINT "tenant_subscription_approval_events_tenant_id_fkey" FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE;
ALTER TABLE public."tenant_subscription_contracts" ADD CONSTRAINT "tenant_subscription_contracts_package_id_fkey" FOREIGN KEY (package_id) REFERENCES subscription_packages(id);
ALTER TABLE public."tenant_subscription_contracts" ADD CONSTRAINT "tenant_subscription_contracts_tenant_id_fkey" FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE;
ALTER TABLE public."tenant_subscription_payment_requests" ADD CONSTRAINT "tenant_subscription_payment_requests_requested_package_id_fkey" FOREIGN KEY (requested_package_id) REFERENCES subscription_packages(id);
ALTER TABLE public."tenant_subscription_payment_requests" ADD CONSTRAINT "tenant_subscription_payment_requests_tenant_id_fkey" FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE;
ALTER TABLE public."tenant_subscription_receipts" ADD CONSTRAINT "tenant_subscription_receipts_billing_cycle_id_fkey" FOREIGN KEY (billing_cycle_id) REFERENCES tenant_billing_cycles(id) ON DELETE RESTRICT;
ALTER TABLE public."tenant_subscription_receipts" ADD CONSTRAINT "tenant_subscription_receipts_payment_request_id_fkey" FOREIGN KEY (payment_request_id) REFERENCES tenant_subscription_payment_requests(id) ON DELETE RESTRICT;
ALTER TABLE public."tenant_subscription_receipts" ADD CONSTRAINT "tenant_subscription_receipts_settlement_id_fkey" FOREIGN KEY (settlement_id) REFERENCES tenant_subscription_settlements(id) ON DELETE RESTRICT;
ALTER TABLE public."tenant_subscription_receipts" ADD CONSTRAINT "tenant_subscription_receipts_tenant_id_fkey" FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT;
ALTER TABLE public."tenant_subscription_settlements" ADD CONSTRAINT "tenant_subscription_settlements_billing_cycle_id_fkey" FOREIGN KEY (billing_cycle_id) REFERENCES tenant_billing_cycles(id) ON DELETE RESTRICT;
ALTER TABLE public."tenant_subscription_settlements" ADD CONSTRAINT "tenant_subscription_settlements_package_id_fkey" FOREIGN KEY (package_id) REFERENCES subscription_packages(id) ON DELETE RESTRICT;
ALTER TABLE public."tenant_subscription_settlements" ADD CONSTRAINT "tenant_subscription_settlements_payment_request_id_fkey" FOREIGN KEY (payment_request_id) REFERENCES tenant_subscription_payment_requests(id) ON DELETE RESTRICT;
ALTER TABLE public."tenant_subscription_settlements" ADD CONSTRAINT "tenant_subscription_settlements_tenant_id_fkey" FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT;
ALTER TABLE public."tenants" ADD CONSTRAINT "tenants_package_id_fkey" FOREIGN KEY (package_id) REFERENCES subscription_packages(id);
ALTER TABLE public."tenants" ADD CONSTRAINT "tenants_primary_owner_user_id_fkey" FOREIGN KEY (primary_owner_user_id) REFERENCES users_profiles(id) ON DELETE SET NULL;
ALTER TABLE public."audit_logs" ADD CONSTRAINT "audit_logs_actor_user_id_fkey" FOREIGN KEY (actor_user_id) REFERENCES users_profiles(id);
ALTER TABLE public."audit_logs" ADD CONSTRAINT "audit_logs_branch_id_fkey" FOREIGN KEY (branch_id) REFERENCES branches(id) ON DELETE CASCADE;
ALTER TABLE public."audit_logs" ADD CONSTRAINT "audit_logs_override_by_user_id_fkey" FOREIGN KEY (override_by_user_id) REFERENCES users_profiles(id);
ALTER TABLE public."audit_logs" ADD CONSTRAINT "audit_logs_pos_session_id_fkey" FOREIGN KEY (pos_session_id) REFERENCES pos_sessions(id) ON DELETE SET NULL;
ALTER TABLE public."audit_logs" ADD CONSTRAINT "audit_logs_target_user_id_fkey" FOREIGN KEY (target_user_id) REFERENCES users_profiles(id);
ALTER TABLE public."audit_logs" ADD CONSTRAINT "audit_logs_tenant_id_fkey" FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE;
ALTER TABLE public."audit_logs" ADD CONSTRAINT "audit_logs_user_id_fkey" FOREIGN KEY (user_id) REFERENCES users_profiles(id);
ALTER TABLE public."tenant_lifecycle_deletion_reviews" ADD CONSTRAINT "tenant_lifecycle_deletion_reviews_confirmed_by_fkey" FOREIGN KEY (confirmed_by) REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE public."tenant_lifecycle_deletion_reviews" ADD CONSTRAINT "tenant_lifecycle_deletion_reviews_tenant_id_fkey" FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE;
ALTER TABLE public."tenant_package_discounts" ADD CONSTRAINT "tenant_package_discounts_cancelled_by_fkey" FOREIGN KEY (cancelled_by) REFERENCES users_profiles(id) ON DELETE SET NULL;
ALTER TABLE public."tenant_package_discounts" ADD CONSTRAINT "tenant_package_discounts_created_by_fkey" FOREIGN KEY (created_by) REFERENCES users_profiles(id) ON DELETE SET NULL;
ALTER TABLE public."tenant_package_discounts" ADD CONSTRAINT "tenant_package_discounts_package_id_fkey" FOREIGN KEY (package_id) REFERENCES subscription_packages(id);
ALTER TABLE public."tenant_package_discounts" ADD CONSTRAINT "tenant_package_discounts_tenant_id_fkey" FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE;
ALTER TABLE public."tenant_subscription_receipt_annotations" ADD CONSTRAINT "tenant_subscription_receipt_annotations_receipt_id_fkey" FOREIGN KEY (receipt_id) REFERENCES tenant_subscription_receipts(id) ON DELETE RESTRICT;
ALTER TABLE public."tenant_subscription_receipt_annotations" ADD CONSTRAINT "tenant_subscription_receipt_annotations_tenant_id_fkey" FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE;
ALTER TABLE public."tenant_subscription_runtime" ADD CONSTRAINT "tenant_subscription_runtime_tenant_id_fkey" FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE;
ALTER TABLE public."tenant_subscription_support_requests" ADD CONSTRAINT "tenant_subscription_support_requests_billing_cycle_id_fkey" FOREIGN KEY (billing_cycle_id) REFERENCES tenant_billing_cycles(id) ON DELETE SET NULL;
ALTER TABLE public."tenant_subscription_support_requests" ADD CONSTRAINT "tenant_subscription_support_requests_payment_request_id_fkey" FOREIGN KEY (payment_request_id) REFERENCES tenant_subscription_payment_requests(id) ON DELETE SET NULL;
ALTER TABLE public."tenant_subscription_support_requests" ADD CONSTRAINT "tenant_subscription_support_requests_tenant_id_fkey" FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE;
CREATE UNIQUE INDEX tenant_billing_cycles_unique_period_idx ON public.tenant_billing_cycles USING btree (tenant_id, package_id, period_start, period_end) WHERE (status <> 'cancelled'::text);
CREATE UNIQUE INDEX tenant_subscription_one_open_request_idx ON public.tenant_subscription_payment_requests USING btree (tenant_id) WHERE (status = ANY (ARRAY['pending'::text, 'under_review'::text]));
CREATE UNIQUE INDEX tenant_subscription_settlements_bank_ref_uidx ON public.tenant_subscription_settlements USING btree (lower(bank_transaction_reference));

SET search_path=public,pg_catalog;
-- Grant existing fixture cluster roles only in this disposable database.
GRANT USAGE ON SCHEMA app,public TO service_role;
GRANT SELECT,INSERT,UPDATE,DELETE ON ALL TABLES IN SCHEMA public TO service_role;
GRANT USAGE,SELECT ON ALL SEQUENCES IN SCHEMA public TO service_role;

CREATE OR REPLACE FUNCTION app.apply_custom_contract_limits()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'app'
AS $function$
declare
  v_quota_mode text;
  v_request_id uuid;
  v_snapshot jsonb;
  v_terms public.tenant_custom_package_terms%rowtype;
  v_approval jsonb;
  v_stored_previous jsonb;
  v_still_same boolean:=false;
  v_explicit_limits jsonb;
begin
  select quota_mode into v_quota_mode
  from public.subscription_packages
  where id = new.package_id;

  if coalesce(v_quota_mode,'standard') <> 'custom' then
    return new;
  end if;

  begin
    v_request_id := nullif(
      coalesce(new.metadata->>'payment_request_id', new.metadata->>'last_payment_request_id'),
      ''
    )::uuid;
  exception when others then
    v_request_id := null;
  end;

  if v_request_id is not null then
    select metadata->'custom_terms_snapshot' into v_snapshot
    from public.tenant_subscription_payment_requests
    where id = v_request_id
      and tenant_id = new.tenant_id;
  end if;

  if v_snapshot is not null and jsonb_typeof(v_snapshot) = 'object' then
    if coalesce(v_snapshot->>'max_branches','') !~ '^[1-9][0-9]*$'
       or coalesce(v_snapshot->>'max_devices','') !~ '^[1-9][0-9]*$'
       or coalesce(v_snapshot->>'max_users','') !~ '^[1-9][0-9]*$' then
      raise exception 'custom_terms_snapshot_invalid';
    end if;

    new.max_branches := (v_snapshot->>'max_branches')::integer;
    new.branch_limit := new.max_branches;
    new.max_devices := (v_snapshot->>'max_devices')::integer;
    new.terminal_limit_per_branch := new.max_devices;
    new.max_users := (v_snapshot->>'max_users')::integer;
    new.metadata := coalesce(new.metadata,'{}'::jsonb)
      || jsonb_build_object('custom_terms_snapshot',v_snapshot);
    return new;
  end if;

  -- Explicitly authorized provisioning limits remain separate from draft pricing.
  v_explicit_limits := coalesce(new.metadata,'{}'::jsonb)->'it_approved_custom_limits';
  if v_explicit_limits is not null and jsonb_typeof(v_explicit_limits)='object' then
    if coalesce(v_explicit_limits->>'max_branches','') !~ '^[1-9][0-9]*$'
       or coalesce(v_explicit_limits->>'max_devices','') !~ '^[1-9][0-9]*$'
       or coalesce(v_explicit_limits->>'max_users','') !~ '^[1-9][0-9]*$'
       or coalesce(v_explicit_limits->>'approved_at','')=''
       or coalesce(v_explicit_limits->>'approved_by','')=''
       or (v_explicit_limits->>'max_branches')::numeric > 2000000000
       or (v_explicit_limits->>'max_devices')::numeric > 2000000000
       or (v_explicit_limits->>'max_users')::numeric > 2000000000 then
      raise exception 'it_custom_capacity_authorization_invalid';
    end if;
    new.max_branches := (v_explicit_limits->>'max_branches')::integer;
    new.branch_limit := new.max_branches;
    new.max_devices := (v_explicit_limits->>'max_devices')::integer;
    new.terminal_limit_per_branch := new.max_devices;
    new.max_users := (v_explicit_limits->>'max_users')::integer;
    return new;
  end if;

  -- IT-saved operational capacity is distinct from pricing/payment approval.
  v_approval:=new.metadata->'it_approved_custom_limits';
  if jsonb_typeof(v_approval)='object' then
    if coalesce(v_approval->>'max_branches','') !~ '^[1-9][0-9]*$'
       or coalesce(v_approval->>'max_devices','') !~ '^[1-9][0-9]*$'
       or coalesce(v_approval->>'max_users','') !~ '^[1-9][0-9]*$'
       or coalesce(v_approval->>'terms_version','') !~ '^[1-9][0-9]*$'
       or nullif(v_approval->>'approved_at','') is null
       or nullif(v_approval->>'approved_by','') is null then
      raise exception 'custom_provisioning_approval_invalid';
    end if;
    if (v_approval->>'max_branches')::numeric>2147483647
       or (v_approval->>'max_devices')::numeric>2147483647
       or (v_approval->>'max_users')::numeric>2147483647 then
       raise exception 'custom_provisioning_approval_overflow';
    end if;
    if tg_op='UPDATE' then
      v_stored_previous:=old.metadata->'it_approved_custom_limits';
      v_still_same:=v_stored_previous=v_approval
        and v_stored_previous is not null
        and old.package_id=new.package_id;
    end if;
    if not v_still_same then
      select * into v_terms from public.tenant_custom_package_terms
      where tenant_id=new.tenant_id and package_id=new.package_id;
      if not found
         or (v_approval->>'terms_version')::bigint<>v_terms.version
         or (v_approval->>'max_branches')::integer<>v_terms.max_branches
         or (v_approval->>'max_devices')::integer<>v_terms.max_devices
         or (v_approval->>'max_users')::integer<>v_terms.max_users then
        raise exception 'custom_provisioning_approval_does_not_match_it_terms';
      end if;
    end if;
    new.max_branches:=(v_approval->>'max_branches')::integer;
    new.branch_limit:=new.max_branches;
    new.max_devices:=(v_approval->>'max_devices')::integer;
    new.terminal_limit_per_branch:=new.max_devices;
    new.max_users:=(v_approval->>'max_users')::integer;
    return new;
  end if;

  -- Trial registrations do not yet have a payment request. They may use an
  -- IT-reviewed tenant terms row; otherwise remain at the minimum safe quota.
  select * into v_terms
  from public.tenant_custom_package_terms
  where tenant_id = new.tenant_id
    and package_id = new.package_id
    and status in ('approved','active');

  if found then
    new.max_branches := v_terms.max_branches;
    new.branch_limit := v_terms.max_branches;
    new.max_devices := v_terms.max_devices;
    new.terminal_limit_per_branch := v_terms.max_devices;
    new.max_users := v_terms.max_users;
  else
    new.max_branches := 1;
    new.branch_limit := 1;
    new.max_devices := 1;
    new.terminal_limit_per_branch := 1;
    new.max_users := 1;
  end if;

  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION app.billing_period_end_date(p_start date, p_interval text)
 RETURNS date
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  select case when p_interval='yearly'
    then (p_start + interval '1 year')::date
    else (p_start + interval '1 month')::date
  end;
$function$;

CREATE OR REPLACE FUNCTION app.bump_tenant_data_lifecycle_version()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'app', 'extensions'
AS $function$
begin
  if new.lifecycle_status is distinct from old.lifecycle_status
     or new.data_home is distinct from old.data_home
     or new.desired_data_home is distinct from old.desired_data_home
     or new.migration_status is distinct from old.migration_status
     or new.source_home is distinct from old.source_home
     or new.target_home is distinct from old.target_home then
    new.routing_version := old.routing_version + 1;
  else
    new.routing_version := old.routing_version;
  end if;
  new.updated_at := now();
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION app.enforce_package_commercial_rules()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'app'
AS $function$
begin
  new.monthly_discount_percent := greatest(0, least(100, coalesce(new.monthly_discount_percent, 0)));
  new.yearly_discount_percent := greatest(0, least(100, coalesce(new.yearly_discount_percent, 0)));

  if coalesce(new.quota_mode, 'standard') = 'standard' then
    new.retention_months := greatest(1, least(120, coalesce(new.retention_months, 6)));
  end if;

  if lower(coalesce(new.code, '')) = 'custom' then
    new.quota_mode := 'custom';
    new.monthly_price := 0;
    new.yearly_price := 0;
    new.retention_months := null;
    new.metadata := coalesce(new.metadata, '{}'::jsonb)
      || jsonb_build_object(
        'contact_sales', true,
        'it_admin_managed', true,
        'custom_contract_required', true,
        'device_quota_source', 'tenant_contract'
      );
  end if;

  new.updated_at := now();
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION app.preserve_contract_base_price_for_promotion()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'app'
AS $function$
declare
  v_settlement public.tenant_subscription_settlements%rowtype;
  v_base numeric(12,2);
  v_quote jsonb;
  v_settlement_id uuid;
begin
  if tg_op='UPDATE' then
    if old.package_id<>new.package_id or old.billing_interval<>new.billing_interval
       or coalesce(old.amount_per_cycle,0)<=0
       or new.amount_per_cycle=old.amount_per_cycle then return new; end if;
    v_base:=old.amount_per_cycle;
    if coalesce(new.metadata->>'last_settlement_id','') !~ '^[0-9a-f-]{36}$' then return new; end if;
    v_settlement_id:=(new.metadata->>'last_settlement_id')::uuid;
  else
    if coalesce(new.metadata->>'settlement_id','') !~ '^[0-9a-f-]{36}$' then return new; end if;
    v_settlement_id:=(new.metadata->>'settlement_id')::uuid;
    select c.amount_per_cycle into v_base
    from public.tenant_subscription_contracts c
    where c.tenant_id=new.tenant_id and c.package_id=new.package_id
      and c.billing_interval=new.billing_interval and c.amount_per_cycle>0
    order by c.created_at desc,c.id desc limit 1;
    if coalesce(v_base,0)<=0 then return new; end if;
  end if;

  select * into v_settlement from public.tenant_subscription_settlements
    where id=v_settlement_id and tenant_id=new.tenant_id and package_id=new.package_id;
  if not found then return new; end if;
  v_quote:=app.tenant_discount_quote(new.tenant_id,new.package_id,v_settlement.period_start,v_base);
  if (v_quote->>'discount_id') is not null
     and new.amount_per_cycle=(v_quote->>'amount_due')::numeric
     and v_settlement.amount_received=new.amount_per_cycle then
    new.amount_per_cycle:=v_base;
    new.metadata:=coalesce(new.metadata,'{}'::jsonb)||jsonb_build_object(
      'last_tenant_discount_settlement',jsonb_build_object(
        'discount_id',v_quote->>'discount_id','settlement_id',v_settlement.id,
        'base_amount',v_base,'discounted_payment',v_settlement.amount_received
      )
    );
  end if;
  return new;
end $function$;

CREATE OR REPLACE FUNCTION app.prevent_subscription_financial_mutation()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'app'
AS $function$
begin
  raise exception 'immutable_subscription_financial_record';
end;
$function$;

CREATE OR REPLACE FUNCTION app.subscription_payment_rejection_lock()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'app'
AS $function$
begin
  if new.status='rejected'
     and old.status is distinct from new.status
     and new.provisional_access_granted_at is not null
     and new.provisional_access_revoked_at is null then
    perform app.revoke_provisional_subscription_access(
      new.id,'it_rejected',new.reviewed_by
    );
  end if;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION app.sync_admin_contract_billing_period()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'app'
AS $function$
declare
  v_correction jsonb;
  v_old_correction jsonb;
  v_actor uuid;
  v_reason text;
begin
  v_correction:=coalesce(new.metadata->'last_admin_contract_correction','{}'::jsonb);
  v_old_correction:=coalesce(old.metadata->'last_admin_contract_correction','{}'::jsonb);

  if (new.started_at,new.ended_at) is not distinct from (old.started_at,old.ended_at)
     or v_correction=v_old_correction then
    return new;
  end if;

  if coalesce(v_correction->>'corrected_by','') ~ '^[0-9a-fA-F-]{36}$' then
    v_actor:=(v_correction->>'corrected_by')::uuid;
  end if;
  v_reason:=nullif(v_correction->>'reason','');

  perform app.reconcile_subscription_billing_period_to_contract(new.id,v_actor,v_reason);
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION app.sync_tenant_subscription_runtime()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'app'
AS $function$
declare
  v_expiry timestamptz;
begin
  if tg_op='DELETE' then
    delete from public.tenant_subscription_runtime where tenant_id=old.tenant_id;
    return old;
  end if;

  v_expiry := case
    when new.lifecycle_status='trial' then new.trial_expires_at
    when new.lifecycle_status='grace' then new.grace_until
    else new.subscription_expires_at
  end;

  insert into public.tenant_subscription_runtime(
    tenant_id,lifecycle_status,access_locked,lock_reason,expires_at,payment_review_status,updated_at
  ) values (
    new.tenant_id,new.lifecycle_status,new.access_locked,new.lock_reason,v_expiry,new.payment_review_status,now()
  )
  on conflict(tenant_id) do update set
    lifecycle_status=excluded.lifecycle_status,
    access_locked=excluded.access_locked,
    lock_reason=excluded.lock_reason,
    expires_at=excluded.expires_at,
    payment_review_status=excluded.payment_review_status,
    updated_at=excluded.updated_at;

  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION app.tenant_discount_before_billing_cycle()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'app'
AS $function$
declare
  v_base numeric(12,2);
  v_quote jsonb;
begin
  if new.status in ('paid','cancelled') or coalesce(new.amount_paid,0)>0 then return new; end if;
  if tg_op='UPDATE' then
    if old.status in ('paid','cancelled') or coalesce(old.amount_paid,0)>0
       or exists(select 1 from public.tenant_subscription_settlements where billing_cycle_id=old.id)
    then return new; end if;
  end if;
  if coalesce(new.metadata->>'source','') not in ('automatic_contract_cycle','tenant_contract_admin_correction') then
    return new;
  end if;
  select amount_per_cycle into v_base from public.tenant_subscription_contracts
  where tenant_id=new.tenant_id and package_id=new.package_id
    and status not in ('cancelled','suspended')
  order by created_at desc,id desc limit 1;
  if coalesce(v_base,0)<=0 then return new; end if;
  v_quote:=app.tenant_discount_quote(new.tenant_id,new.package_id,new.period_start,v_base);
  if (v_quote->>'discount_id') is not null then
    new.amount_due:=(v_quote->>'amount_due')::numeric;
    new.metadata:=coalesce(new.metadata,'{}'::jsonb)||jsonb_build_object('tenant_discount',v_quote);
  elsif coalesce(new.metadata,'{}'::jsonb) ? 'tenant_discount' then
    -- The worker regenerated this still-unpaid cycle outside the promotion window.
    new.amount_due:=v_base;
    new.metadata:=new.metadata - 'tenant_discount';
  end if;
  return new;
end $function$;

CREATE OR REPLACE FUNCTION app.touch_custom_package_terms()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'app'
AS $function$
declare
  v_quota_mode text;
begin
  select quota_mode into v_quota_mode
  from public.subscription_packages
  where id = new.package_id;

  if coalesce(v_quota_mode,'') <> 'custom' then
    raise exception 'custom_terms_require_custom_package';
  end if;

  if tg_op = 'UPDATE' then
    new.version := old.version + 1;
  end if;
  new.updated_at := now();
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION app.touch_updated_at()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'app', 'extensions'
AS $function$
begin
  new.updated_at = now();
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION app.reconcile_subscription_billing_period_to_contract(p_contract_id uuid, p_actor_id uuid, p_reason text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'app'
AS $function$
declare
  v_contract public.tenant_subscription_contracts%rowtype;
  v_settlement public.tenant_subscription_settlements%rowtype;
  v_cycle public.tenant_billing_cycles%rowtype;
  v_receipt public.tenant_subscription_receipts%rowtype;
  v_open_cycle public.tenant_billing_cycles%rowtype;
  v_start date;
  v_end date;
  v_next_start date;
  v_next_end date;
  v_actor uuid;
  v_reason text:=nullif(left(trim(coalesce(p_reason,'')),600),'');
begin
  select * into v_contract
  from public.tenant_subscription_contracts
  where id=p_contract_id
  for update;
  if not found then raise exception 'contract_not_found'; end if;
  if v_contract.started_at is null
     or v_contract.ended_at is null
     or v_contract.ended_at<=v_contract.started_at then
    return jsonb_build_object('reconciled',false,'reason','contract_window_invalid');
  end if;

  v_start:=(v_contract.started_at at time zone 'Asia/Bangkok')::date;
  v_end:=(v_contract.ended_at at time zone 'Asia/Bangkok')::date;
  v_next_start:=v_end;
  v_next_end:=app.billing_period_end_date(
    v_next_start,
    case when v_contract.billing_interval='yearly' then 'yearly' else 'monthly' end
  );

  select s.* into v_settlement
  from public.tenant_subscription_settlements s
  where s.tenant_id=v_contract.tenant_id
    and s.package_id=v_contract.package_id
  order by s.created_at desc,s.id desc
  limit 1;

  if v_settlement.id is not null then
    select * into v_cycle
    from public.tenant_billing_cycles
    where id=v_settlement.billing_cycle_id
    for update;

    if v_cycle.id is not null
       and (v_cycle.period_start<>v_start or v_cycle.period_end<>v_end) then
      update public.tenant_billing_cycles
      set period_start=v_start,
          period_end=v_end,
          updated_at=now(),
          metadata=coalesce(metadata,'{}'::jsonb)||jsonb_build_object(
            'period_source','tenant_contract_admin_correction',
            'contract_id',v_contract.id,
            'corrected_at',now()
          )
      where id=v_cycle.id;

      select * into v_receipt
      from public.tenant_subscription_receipts
      where billing_cycle_id=v_cycle.id
      order by issued_at desc
      limit 1;

      if v_receipt.id is not null then
        insert into public.tenant_subscription_receipt_annotations(
          receipt_id,tenant_id,correction_note,updated_at,updated_by,metadata
        ) values (
          v_receipt.id,v_contract.tenant_id,
          coalesce(v_reason,'แก้ไขช่วงบริการให้ตรงตามสัญญา Tenants / Stores')
            ||' · ช่วงบริการที่ถูกต้อง '||v_start::text||' ถึง '||v_end::text
            ||' · ยอดรับเงินจริง เลขอ้างอิงธนาคาร เลขที่ใบเสร็จ และ Settlement เดิมไม่เปลี่ยนแปลง',
          now(),p_actor_id,
          jsonb_build_object(
            'source','tenant_contract_period_reconciliation',
            'contract_id',v_contract.id,
            'original_period_start',v_receipt.package_snapshot->>'period_start',
            'original_period_end',v_receipt.package_snapshot->>'period_end',
            'corrected_period_start',v_start,
            'corrected_period_end',v_end,
            'settlement_immutable',true,
            'receipt_snapshot_immutable',true
          )
        )
        on conflict(receipt_id) do update set
          correction_note=excluded.correction_note,
          updated_at=excluded.updated_at,
          updated_by=excluded.updated_by,
          metadata=coalesce(public.tenant_subscription_receipt_annotations.metadata,'{}'::jsonb)
            ||excluded.metadata;
      end if;
    end if;
  end if;

  select bc.* into v_open_cycle
  from public.tenant_billing_cycles bc
  where bc.tenant_id=v_contract.tenant_id
    and bc.package_id=v_contract.package_id
    and bc.status not in ('paid','cancelled')
    and coalesce(bc.amount_paid,0)<coalesce(bc.amount_due,0)
    and not exists(
      select 1 from public.tenant_subscription_settlements s
      where s.billing_cycle_id=bc.id
    )
  order by bc.created_at desc
  limit 1
  for update;

  if v_open_cycle.id is not null then
    update public.tenant_billing_cycles
    set period_start=v_next_start,
        period_end=v_next_end,
        amount_due=coalesce(nullif(v_contract.amount_per_cycle,0),amount_due),
        updated_at=now(),
        metadata=coalesce(metadata,'{}'::jsonb)||jsonb_build_object(
          'source','tenant_contract_admin_correction',
          'contract_id',v_contract.id,
          'last_synced_at',now()
        )
    where id=v_open_cycle.id;
  end if;

  update public.tenant_data_lifecycle
  set first_package_started_at=coalesce(first_package_started_at,v_contract.started_at),
      current_package_started_at=v_contract.started_at,
      subscription_expires_at=case
        when lifecycle_status='trial' then subscription_expires_at
        else v_contract.ended_at
      end,
      updated_at=now()
  where tenant_id=v_contract.tenant_id;

  select id into v_actor from public.users_profiles where id=p_actor_id;
  if v_actor is not null then
    insert into public.audit_logs(
      tenant_id,actor_user_id,actor_role,action,target_table,target_id,metadata,
      user_id,role,module,entity_type,entity_id,before_data,after_data
    ) values (
      v_contract.tenant_id,v_actor,'it_admin',
      'subscription_billing_period_contract_reconciled',
      'tenant_subscription_contracts',v_contract.id,
      jsonb_build_object(
        'reason',v_reason,'contract_id',v_contract.id,
        'financial_records_immutable',true
      ),
      v_actor,'it_admin','it_admin',
      'tenant_subscription_contracts',v_contract.id::text,
      '{}'::jsonb,
      jsonb_build_object(
        'current_period_start',v_start,
        'current_period_end',v_end,
        'next_period_start',v_next_start,
        'next_period_end',v_next_end
      )
    );
  end if;

  return jsonb_build_object(
    'reconciled',true,
    'tenant_id',v_contract.tenant_id,
    'contract_id',v_contract.id,
    'current_period_start',v_start,
    'current_period_end',v_end,
    'next_period_start',v_next_start,
    'next_period_end',v_next_end,
    'financial_records_immutable',true
  );
end;
$function$;

CREATE OR REPLACE FUNCTION app.refresh_tenant_deletion_reviews(p_as_of timestamp with time zone DEFAULT now())
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'app'
AS $function$
declare
  v_upserted integer := 0;
  v_ready integer := 0;
  v_it_queued integer := 0;
begin
  with candidates as (
    select
      t.id as tenant_id,
      case when l.first_package_started_at is null then 'trial' else 'subscription' end as lifecycle_kind,
      case
        when l.first_package_started_at is null then l.trial_expires_at
        else l.subscription_expires_at
      end as service_ended_at,
      case
        when l.first_package_started_at is null then l.trial_expires_at
        else l.subscription_expires_at + interval '2 months'
      end as access_grace_until,
      case
        -- Standard trial is 7 days; review at day 15 = 8 days after the actual configured trial end.
        when l.first_package_started_at is null then l.trial_expires_at + interval '8 days'
        else l.subscription_expires_at + interval '2 months' + interval '30 days'
      end as deletion_review_at,
      exists (
        select 1 from public.mdm_devices md
        where md.tenant_id=t.id
          and (md.is_device_owner=true or lower(coalesce(md.enrollment_mode,'')) in
            ('android_enterprise_device_owner','fully_managed','dedicated_device'))
      ) as mdm_release_required
    from public.tenants t
    join public.tenant_data_lifecycle l on l.tenant_id=t.id
    where l.lifecycle_status not in ('sales_demo','archived')
      and (
        (l.first_package_started_at is null and l.trial_expires_at is not null)
        or
        (l.first_package_started_at is not null and l.subscription_expires_at is not null)
      )
  ), upserted as (
    insert into public.tenant_lifecycle_deletion_reviews(
      tenant_id,lifecycle_kind,service_ended_at,access_grace_until,deletion_review_at,
      review_status,mdm_release_required,metadata,updated_at
    )
    select
      c.tenant_id,c.lifecycle_kind,c.service_ended_at,c.access_grace_until,c.deletion_review_at,
      case
        when p_as_of < c.service_ended_at then 'watching'
        when p_as_of < c.deletion_review_at then 'retention_window'
        else 'ready_for_it_review'
      end,
      c.mdm_release_required,
      jsonb_build_object(
        'policy_version','2026-10-07',
        'trial_access_days',7,
        'trial_review_day',15,
        'paid_access_grace_months',2,
        'paid_retention_days',30,
        'requires_it_confirmation',true
      ),
      p_as_of
    from candidates c
    on conflict (tenant_id) do update
    set
      lifecycle_kind=excluded.lifecycle_kind,
      access_grace_until=excluded.access_grace_until,
      deletion_review_at=excluded.deletion_review_at,
      mdm_release_required=excluded.mdm_release_required,
      metadata=public.tenant_lifecycle_deletion_reviews.metadata || excluded.metadata,
      updated_at=p_as_of,
      service_ended_at=excluded.service_ended_at,
      review_status=case
        -- A renewal/conversion creates a new lifecycle window and cancels stale manual decisions.
        when public.tenant_lifecycle_deletion_reviews.service_ended_at <> excluded.service_ended_at
          or public.tenant_lifecycle_deletion_reviews.lifecycle_kind <> excluded.lifecycle_kind
          then excluded.review_status
        when public.tenant_lifecycle_deletion_reviews.review_status in
          ('keep','delete_approved','mdm_release_pending','ready_to_delete','cancelled')
          then public.tenant_lifecycle_deletion_reviews.review_status
        else excluded.review_status
      end,
      mdm_release_completed_at=case
        when public.tenant_lifecycle_deletion_reviews.service_ended_at <> excluded.service_ended_at
          or public.tenant_lifecycle_deletion_reviews.lifecycle_kind <> excluded.lifecycle_kind
          then null
        else public.tenant_lifecycle_deletion_reviews.mdm_release_completed_at
      end,
      confirmed_by=case
        when public.tenant_lifecycle_deletion_reviews.service_ended_at <> excluded.service_ended_at
          or public.tenant_lifecycle_deletion_reviews.lifecycle_kind <> excluded.lifecycle_kind
          then null
        else public.tenant_lifecycle_deletion_reviews.confirmed_by
      end,
      confirmed_at=case
        when public.tenant_lifecycle_deletion_reviews.service_ended_at <> excluded.service_ended_at
          or public.tenant_lifecycle_deletion_reviews.lifecycle_kind <> excluded.lifecycle_kind
          then null
        else public.tenant_lifecycle_deletion_reviews.confirmed_at
      end
    returning 1
  )
  select count(*) into v_upserted from upserted;

  select count(*) into v_ready
  from public.tenant_lifecycle_deletion_reviews
  where review_status='ready_for_it_review';

  -- Put a single actionable item into the existing IT/Support queue when review is due.
  insert into public.tenant_subscription_support_requests(
    tenant_id,billing_cycle_id,payment_request_id,reason_code,source,
    requested_by,message,status,created_at,updated_at
  )
  select
    r.tenant_id,null,null,
    case when r.lifecycle_kind='trial'
      then 'trial_deletion_review_due'
      else 'subscription_deletion_review_due'
    end,
    'system',null,
    case when r.lifecycle_kind='trial'
      then 'ทดลองใช้ครบช่วงรักษาข้อมูลแล้ว: IT ต้องยืนยันว่าจะเก็บร้านไว้หรือดำเนินการลบถาวร'
      else 'แพ็กเกจหมดอายุครบ 2 เดือนผ่อนผันและเก็บข้อมูลต่ออีก 30 วันแล้ว: IT ต้องตรวจสอบภาระทางบัญชี/กฎหมายก่อนอนุมัติลบถาวร'
    end,
    'queued',p_as_of,p_as_of
  from public.tenant_lifecycle_deletion_reviews r
  where r.review_status='ready_for_it_review'
    and r.it_notified_at is null
    and not exists (
      select 1 from public.tenant_subscription_support_requests sr
      where sr.tenant_id=r.tenant_id
        and sr.reason_code=case when r.lifecycle_kind='trial'
          then 'trial_deletion_review_due'
          else 'subscription_deletion_review_due'
        end
        and sr.status in ('queued','open','in_progress')
    );
  get diagnostics v_it_queued = row_count;

  update public.tenant_lifecycle_deletion_reviews r
  set it_notified_at=p_as_of,updated_at=p_as_of
  where r.review_status='ready_for_it_review'
    and r.it_notified_at is null
    and exists (
      select 1 from public.tenant_subscription_support_requests sr
      where sr.tenant_id=r.tenant_id
        and sr.reason_code=case when r.lifecycle_kind='trial'
          then 'trial_deletion_review_due'
          else 'subscription_deletion_review_due'
        end
        and sr.status in ('queued','open','in_progress')
    );

  return jsonb_build_object(
    'upserted',v_upserted,
    'ready_for_it_review',v_ready,
    'it_notifications_queued',v_it_queued,
    'ran_at',p_as_of
  );
end;
$function$;

CREATE OR REPLACE FUNCTION app.revoke_provisional_subscription_access(p_request_id uuid, p_reason text, p_actor_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'app'
AS $function$
declare
  v_req public.tenant_subscription_payment_requests%rowtype;
  v_reason text:=coalesce(nullif(trim(p_reason),''),'subscription_payment_rejected');
begin
  select * into v_req
  from public.tenant_subscription_payment_requests
  where id=p_request_id
  for update;
  if not found then raise exception 'payment_request_not_found'; end if;
  if v_req.provisional_access_granted_at is null then
    return jsonb_build_object('revoked',false,'reason','provisional_not_granted');
  end if;
  if exists(
    select 1 from public.tenant_subscription_settlements s
    where s.payment_request_id=p_request_id
  ) then
    return jsonb_build_object('revoked',false,'reason','already_settled');
  end if;

  update public.tenant_subscription_payment_requests
  set provisional_access_revoked_at=coalesce(provisional_access_revoked_at,now()),
      auto_check_reason=v_reason,
      updated_at=now()
  where id=p_request_id;

  update public.tenant_data_lifecycle
  set lifecycle_status='expired',
      access_locked=true,
      grace_until=null,
      lock_reason=case
        when v_reason='it_review_timeout' then 'subscription_payment_review_timeout'
        else 'subscription_payment_rejected'
      end,
      payment_review_status=case
        when v_reason='it_review_timeout' then 'under_review'
        else 'rejected'
      end,
      payment_reviewed_at=case
        when v_reason='it_review_timeout' then payment_reviewed_at
        else now()
      end,
      payment_reviewed_by=case
        when v_reason='it_review_timeout' then payment_reviewed_by
        else p_actor_id
      end,
      updated_at=now(),
      metadata=(coalesce(metadata,'{}'::jsonb)-'provisional_access_expires_at')
        ||jsonb_build_object(
          'last_provisional_revoke_reason',v_reason,
          'last_provisional_revoked_at',now(),
          'support_required',true
        )
  where tenant_id=v_req.tenant_id;

  return jsonb_build_object(
    'revoked',true,'tenant_id',v_req.tenant_id,'reason',v_reason
  );
end;
$function$;

CREATE OR REPLACE FUNCTION app.tenant_discount_quote(p_tenant_id uuid, p_package_id uuid, p_start_date date, p_base_amount numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'app'
AS $function$
declare
  v_discount public.tenant_package_discounts%rowtype;
  v_base numeric(12,2);
  v_saved numeric(12,2);
begin
  v_base:=round(coalesce(p_base_amount,0),2);
  if v_base <= 0 or p_start_date is null then
    return jsonb_build_object('discount_id',null,'base_amount',v_base,'discount_amount',0,'amount_due',v_base,'percent',0);
  end if;
  select * into v_discount from public.tenant_package_discounts
  where tenant_id=p_tenant_id and package_id=p_package_id and status='active'
    and p_start_date between valid_from and valid_until
  order by valid_from desc,id desc limit 1;
  if not found then
    return jsonb_build_object('discount_id',null,'base_amount',v_base,'discount_amount',0,'amount_due',v_base,'percent',0);
  end if;
  v_saved:=round(v_base*v_discount.percent/100,2);
  return jsonb_build_object(
    'discount_id',v_discount.id,'title',v_discount.title,'percent',v_discount.percent,
    'valid_from',v_discount.valid_from,'valid_until',v_discount.valid_until,
    'base_amount',v_base,'discount_amount',v_saved,'amount_due',v_base-v_saved
  );
end $function$;

CREATE OR REPLACE FUNCTION app.ensure_tenant_subscription_billing_cycle(p_tenant_id uuid, p_as_of timestamp with time zone DEFAULT now())
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'app'
AS $function$
declare
  v_tenant public.tenants%rowtype;
  v_contract public.tenant_subscription_contracts%rowtype;
  v_lifecycle public.tenant_data_lifecycle%rowtype;
  v_package public.subscription_packages%rowtype;
  v_cycle public.tenant_billing_cycles%rowtype;
  v_due timestamptz;
  v_start date;
  v_end date;
  v_interval text;
  v_amount numeric(12,2);
  v_days integer;
  v_status text;
  v_now timestamptz:=coalesce(p_as_of,now());
begin
  select * into v_tenant from public.tenants where id=p_tenant_id;
  if not found or not coalesce(v_tenant.is_active,false) then
    return jsonb_build_object('created',false,'reason','tenant_inactive');
  end if;

  select * into v_contract
  from public.tenant_subscription_contracts
  where tenant_id=p_tenant_id
  order by created_at desc,id desc
  limit 1;
  if v_contract.id is null or v_contract.status in ('cancelled','suspended') then
    return jsonb_build_object('created',false,'reason','contract_not_billable');
  end if;

  select * into v_lifecycle from public.tenant_data_lifecycle where tenant_id=p_tenant_id;
  if v_lifecycle.tenant_id is null
     or v_lifecycle.lifecycle_status in ('sales_demo','suspended','archived')
     or v_lifecycle.lock_reason='tenant_deletion_confirmed'
     or coalesce(v_lifecycle.metadata->>'quota_exempt','false')='true' then
    return jsonb_build_object('created',false,'reason','lifecycle_not_billable');
  end if;

  select * into v_package from public.subscription_packages where id=v_contract.package_id;
  if v_package.id is null then
    return jsonb_build_object('created',false,'reason','package_missing');
  end if;

  v_interval:=case when v_contract.billing_interval='yearly' then 'yearly' else 'monthly' end;
  v_amount:=coalesce(
    nullif(v_contract.amount_per_cycle,0),
    case when v_interval='yearly' then v_package.yearly_price else v_package.monthly_price end
  );
  if coalesce(v_amount,0)<=0 then
    return jsonb_build_object('created',false,'reason','amount_missing');
  end if;

  if v_contract.status='trial'
     or (v_lifecycle.lifecycle_status='trial' and v_lifecycle.first_package_started_at is null) then
    v_due:=coalesce(v_lifecycle.trial_expires_at,v_contract.ended_at);
  else
    v_due:=coalesce(v_lifecycle.subscription_expires_at,v_contract.ended_at);
  end if;
  if v_due is null then
    return jsonb_build_object('created',false,'reason','due_date_missing');
  end if;

  v_start:=(v_due at time zone 'Asia/Bangkok')::date;
  v_end:=app.billing_period_end_date(v_start,v_interval);
  v_days:=v_start-(v_now at time zone 'Asia/Bangkok')::date;

  if v_days>7 then
    return jsonb_build_object(
      'created',false,'reason','not_open_yet','days_until_due',v_days,
      'period_start',v_start,'period_end',v_end
    );
  end if;

  v_status:=case
    when v_now >= (v_due + interval '2 months') then 'support_required'
    when v_days < 0 then 'overdue'
    when v_days = 0 then 'due'
    else 'open'
  end;

  select bc.* into v_cycle
  from public.tenant_billing_cycles bc
  where bc.tenant_id=p_tenant_id
    and bc.package_id=v_package.id
    and bc.status not in ('paid','cancelled')
    and coalesce(bc.amount_paid,0)<coalesce(bc.amount_due,0)
    and not exists(
      select 1 from public.tenant_subscription_settlements s
      where s.billing_cycle_id=bc.id
    )
  order by
    case when bc.period_start=v_start then 0 else 1 end,
    bc.created_at desc,bc.id desc
  limit 1
  for update;

  if v_cycle.id is null then
    insert into public.tenant_billing_cycles(
      tenant_id,package_id,period_start,period_end,
      amount_due,amount_paid,status,metadata,updated_at
    ) values (
      p_tenant_id,v_package.id,v_start,v_end,
      round(v_amount,2),0,v_status,
      jsonb_build_object(
        'source','automatic_contract_cycle',
        'contract_id',v_contract.id,
        'billing_interval',v_interval,
        'opened_at',v_now
      ),
      v_now
    )
    returning * into v_cycle;
  else
    update public.tenant_billing_cycles
    set period_start=v_start,
        period_end=v_end,
        amount_due=round(v_amount,2),
        status=v_status,
        updated_at=v_now,
        metadata=coalesce(metadata,'{}'::jsonb)||jsonb_build_object(
          'source','automatic_contract_cycle',
          'contract_id',v_contract.id,
          'billing_interval',v_interval,
          'last_synced_at',v_now
        )
    where id=v_cycle.id
    returning * into v_cycle;
  end if;

  -- Open the SECOND unpaid month as its own immutable cycle only when the
  -- customer is genuinely using that second month of paid grace. The existing
  -- BEFORE INSERT trigger applies any approved tenant discount for that date.
  -- Never shift or replace the first unpaid invoice; IT must settle oldest first.
  if v_interval='monthly'
     and v_lifecycle.first_package_started_at is not null
     and v_now >= v_due + interval '1 month'
     and v_now < v_due + interval '2 months'
     and exists(
       select 1 from public.tenant_billing_cycles bc
       where bc.tenant_id=p_tenant_id
         and bc.package_id=v_package.id
         and bc.period_start=v_start
         and bc.status not in ('paid','cancelled')
         and coalesce(bc.amount_paid,0)<coalesce(bc.amount_due,0)
     ) then
    insert into public.tenant_billing_cycles(
      tenant_id,package_id,period_start,period_end,
      amount_due,amount_paid,status,metadata,updated_at
    ) values (
      p_tenant_id,v_package.id,
      app.billing_period_end_date(v_start,'monthly'),
      app.billing_period_end_date(app.billing_period_end_date(v_start,'monthly'),'monthly'),
      round(v_amount,2),0,
      case when (v_now at time zone 'Asia/Bangkok')::date=app.billing_period_end_date(v_start,'monthly')
        then 'due' else 'overdue' end,
      jsonb_build_object('source','automatic_contract_cycle','contract_id',v_contract.id,
        'billing_interval','monthly','grace_second_unpaid_cycle',true,'opened_at',v_now),
      v_now
    )
    on conflict (tenant_id,package_id,period_start,period_end)
      where status <> 'cancelled'
    do nothing;
  end if;

  return jsonb_build_object(
    'created',true,
    'billing_cycle_id',v_cycle.id,
    'status',v_cycle.status,
    'period_start',v_cycle.period_start,
    'period_end',v_cycle.period_end,
    'amount_due',v_cycle.amount_due,
    'amount_paid',v_cycle.amount_paid,
    'days_until_due',v_days,
    'contract_id',v_contract.id
  );
end;
$function$;

CREATE OR REPLACE FUNCTION app.refresh_subscription_billing_lifecycle(p_as_of timestamp with time zone DEFAULT now())
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'app'
AS $function$
declare
  v_row record;
  v_opened integer:=0;
  v_locked integer:=0;
  v_grace integer:=0;
  v_timeout integer:=0;
  v_result jsonb;
  v_rows integer;
  v_retention jsonb;
begin
  for v_row in
    select t.id
    from public.tenants t
    join public.tenant_data_lifecycle l on l.tenant_id=t.id
    where t.is_active=true
      and l.lifecycle_status not in ('sales_demo','suspended','archived')
  loop
    v_result:=app.ensure_tenant_subscription_billing_cycle(v_row.id,p_as_of);
    if coalesce((v_result->>'created')::boolean,false) then
      v_opened:=v_opened+1;
    end if;
  end loop;

  update public.tenant_billing_cycles bc
  set status=case
        when p_as_of >= ((bc.period_start::timestamp at time zone 'Asia/Bangkok') + interval '2 months')
          then 'support_required'
        when bc.period_start<(p_as_of at time zone 'Asia/Bangkok')::date
          then 'overdue'
        when bc.period_start=(p_as_of at time zone 'Asia/Bangkok')::date
          then 'due'
        else 'open'
      end,
      updated_at=p_as_of
  where bc.status not in ('paid','cancelled')
    and coalesce(bc.amount_paid,0)<coalesce(bc.amount_due,0)
    and not exists(
      select 1 from public.tenant_subscription_settlements s
      where s.billing_cycle_id=bc.id
    );

  -- IT alone decides approval/rejection; no elapsed-time review lock.

  -- Paid packages keep access until two calendar months after expiry.
  update public.tenant_data_lifecycle l
  set lifecycle_status='grace',
      grace_until=l.subscription_expires_at+interval '2 months',
      access_locked=false,
      lock_reason='subscription_payment_grace',
      retention_until=l.subscription_expires_at+interval '2 months'+interval '30 days',
      updated_at=p_as_of,
      metadata=coalesce(metadata,'{}'::jsonb)
        ||jsonb_build_object(
          'paid_access_grace_months',2,
          'paid_retention_days',30,
          'deletion_requires_it_confirmation',true
        )
  where l.lifecycle_status in ('active','grace','expired')
    and l.first_package_started_at is not null
    and l.subscription_expires_at is not null
    and l.subscription_expires_at<=p_as_of
    and p_as_of<l.subscription_expires_at+interval '2 months'
    and coalesce(l.lock_reason,'') not in (
      'subscription_payment_rejected',
      'subscription_payment_review_timeout','tenant_deletion_confirmed'
    );
  get diagnostics v_rows=row_count;
  v_grace:=v_grace+v_rows;

  -- A valid provisional IT payment review overrides the ordinary lock.
  update public.tenant_data_lifecycle l
  set lifecycle_status='grace',
      grace_until=null,
      access_locked=false,
      lock_reason='subscription_payment_provisional_review',
      payment_review_status='under_review',
      updated_at=p_as_of
  from public.tenant_subscription_payment_requests r
  where r.tenant_id=l.tenant_id
    and coalesce(l.lock_reason,'') <> 'tenant_deletion_confirmed'
    and r.status='under_review'
    and r.provisional_access_granted_at is not null
    and r.provisional_access_revoked_at is null
    and r.auto_check_status='passed';
  get diagnostics v_rows=row_count;
  v_grace:=v_grace+v_rows;

  -- Trial access ends at the configured trial expiry (normally day 7).
  -- Data and integrations are retained until 8 days later (day 15 total)
  -- and then go to IT review; nothing is auto-deleted.
  update public.tenant_data_lifecycle l
  set lifecycle_status='expired',
      access_locked=true,
      grace_until=null,
      retention_until=l.trial_expires_at+interval '8 days',
      lock_reason='trial_expired',
      updated_at=p_as_of,
      metadata=coalesce(metadata,'{}'::jsonb)
        ||jsonb_build_object(
          'trial_access_days',7,
          'trial_deletion_review_days_from_start',15,
          'deletion_requires_it_confirmation',true
        )
  where l.lifecycle_status in ('trial','expired')
    and l.first_package_started_at is null
    and coalesce(l.lock_reason,'') not in ('subscription_payment_rejected','subscription_payment_review_timeout','tenant_deletion_confirmed')
    and l.trial_expires_at is not null
    and l.trial_expires_at<=p_as_of
    and not exists(
      select 1 from public.tenant_subscription_payment_requests r
      where r.tenant_id=l.tenant_id
        and r.status='under_review'
        and r.provisional_access_revoked_at is null
        and r.auto_check_status='passed'
    );
  get diagnostics v_rows=row_count;
  v_locked:=v_locked+v_rows;

  -- Paid package after two calendar months of access grace: lock access;
  -- retain business data/integrations a further 30 days, then require IT review.
  update public.tenant_data_lifecycle l
  set lifecycle_status='expired',
      access_locked=true,
      grace_until=null,
      retention_until=l.subscription_expires_at+interval '2 months'+interval '30 days',
      lock_reason='subscription_payment_support_required',
      updated_at=p_as_of,
      metadata=coalesce(metadata,'{}'::jsonb)
        ||jsonb_build_object(
          'support_required',true,
          'support_required_at',p_as_of,
          'paid_access_grace_months',2,
          'paid_retention_days',30,
          'deletion_requires_it_confirmation',true
        )
  where l.first_package_started_at is not null
    and l.subscription_expires_at is not null
    and p_as_of>=l.subscription_expires_at+interval '2 months'
    and l.lifecycle_status in ('active','grace','expired')
    and not exists(
      select 1 from public.tenant_subscription_payment_requests r
      where r.tenant_id=l.tenant_id
        and r.status='under_review'
        and r.provisional_access_revoked_at is null
        and r.auto_check_status='passed'
    )
    and coalesce(l.lock_reason,'') not in (
      'subscription_payment_rejected',
      'subscription_payment_review_timeout','tenant_deletion_confirmed'
    );
  get diagnostics v_rows=row_count;
  v_locked:=v_locked+v_rows;

  v_retention:=app.refresh_tenant_deletion_reviews(p_as_of);

  return jsonb_build_object(
    'cycles_opened_or_synced',v_opened,
    'grace_rows',v_grace,
    'locked_rows',v_locked,
    'review_timeouts',v_timeout,
    'retention_reviews',v_retention,
    'ran_at',p_as_of
  );
end;
$function$;

CREATE OR REPLACE FUNCTION app.subscription_billing_due_state(p_tenant_id uuid, p_as_of timestamp with time zone DEFAULT now())
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'app'
AS $function$
declare
  v_tenant public.tenants%rowtype;
  v_lifecycle public.tenant_data_lifecycle%rowtype;
  v_contract public.tenant_subscription_contracts%rowtype;
  v_package public.subscription_packages%rowtype;
  v_cycle public.tenant_billing_cycles%rowtype;
  v_request public.tenant_subscription_payment_requests%rowtype;
  v_expiry timestamptz;
  v_interval text;
  v_amount numeric(12,2);
  v_days integer;
  v_status text;
  v_kind text;
  v_self_service boolean:=false;
  v_support boolean:=false;
  v_prepaid boolean:=false;
  v_period_start date;
  v_period_end date;
  v_amount_paid numeric(12,2):=0;
  v_now timestamptz:=coalesce(p_as_of,now());
  v_provisional_active boolean:=false;
begin
  select * into v_tenant from public.tenants where id=p_tenant_id;
  if not found then
    return jsonb_build_object(
      'status','not_found','payable_now',false,
      'self_service_payment_allowed',false,'tenant_id',p_tenant_id
    );
  end if;

  select * into v_lifecycle from public.tenant_data_lifecycle where tenant_id=p_tenant_id;
  select * into v_contract
  from public.tenant_subscription_contracts
  where tenant_id=p_tenant_id
  order by created_at desc,id desc
  limit 1;

  if v_contract.package_id is not null then
    select * into v_package from public.subscription_packages where id=v_contract.package_id;
  elsif v_tenant.package_id is not null then
    select * into v_package from public.subscription_packages where id=v_tenant.package_id;
  end if;

  v_interval:=case when v_contract.billing_interval='yearly' then 'yearly' else 'monthly' end;
  v_amount:=coalesce(
    nullif(v_contract.amount_per_cycle,0),
    case when v_interval='yearly' then v_package.yearly_price else v_package.monthly_price end
  );

  if not coalesce(v_tenant.is_active,false)
     or v_lifecycle.lifecycle_status in ('sales_demo','suspended','archived')
     or v_contract.status in ('suspended','cancelled')
     or coalesce(v_lifecycle.metadata->>'quota_exempt','false')='true' then
    return jsonb_build_object(
      'tenant_id',p_tenant_id,'kind','internal_demo','status','not_payable',
      'payable_now',false,'self_service_payment_allowed',false,'support_required',false,
      'amount_due',0,'amount_paid',0,'outstanding',0,
      'currency',coalesce(v_contract.currency,'THB'),
      'billing_interval',v_interval,
      'package_id',v_package.id,'package_code',v_package.code,'package_name',v_package.name,
      'access_locked',coalesce(v_lifecycle.access_locked,false),
      'lock_reason',v_lifecycle.lock_reason,'source','derived_entitlement'
    );
  end if;

  if v_contract.status='trial'
     or (v_lifecycle.lifecycle_status='trial' and v_lifecycle.first_package_started_at is null) then
    v_kind:='trial';
    v_expiry:=coalesce(v_lifecycle.trial_expires_at,v_contract.ended_at);
    v_prepaid:=coalesce(v_lifecycle.metadata->>'prepaid_activation_state','')='pending_trial_completion';
  else
    v_kind:='subscription';
    v_expiry:=coalesce(v_lifecycle.subscription_expires_at,v_contract.ended_at);
  end if;

  if v_expiry is null or v_package.id is null or coalesce(v_amount,0)<=0 then
    return jsonb_build_object(
      'tenant_id',p_tenant_id,'kind',coalesce(v_kind,'none'),'status','not_payable',
      'payable_now',false,'self_service_payment_allowed',false,'support_required',false,
      'amount_due',coalesce(v_amount,0),'amount_paid',0,'outstanding',coalesce(v_amount,0),
      'currency',coalesce(v_contract.currency,'THB'),'billing_interval',v_interval,
      'package_id',v_package.id,'package_code',v_package.code,'package_name',v_package.name,
      'current_service_end',v_expiry,
      'access_locked',coalesce(v_lifecycle.access_locked,false),
      'lock_reason',v_lifecycle.lock_reason,'source','derived_entitlement'
    );
  end if;

  v_period_start:=(v_expiry at time zone 'Asia/Bangkok')::date;
  v_period_end:=app.billing_period_end_date(v_period_start,v_interval);

  select bc.* into v_cycle
  from public.tenant_billing_cycles bc
  where bc.tenant_id=p_tenant_id
    and bc.package_id=v_package.id
    and bc.status not in ('paid','cancelled')
    and coalesce(bc.amount_paid,0)<coalesce(bc.amount_due,0)
    and not exists(
      select 1 from public.tenant_subscription_settlements s
      where s.billing_cycle_id=bc.id
    )
  order by
    case when bc.period_start=v_period_start then 0 else 1 end,
    bc.created_at desc,bc.id desc
  limit 1;

  if v_cycle.id is not null then
    v_period_start:=v_cycle.period_start;
    v_period_end:=v_cycle.period_end;
    v_amount:=v_cycle.amount_due;
    v_amount_paid:=coalesce(v_cycle.amount_paid,0);
  end if;

  v_days:=v_period_start-(v_now at time zone 'Asia/Bangkok')::date;

  select pr.* into v_request
  from public.tenant_subscription_payment_requests pr
  where pr.tenant_id=p_tenant_id
    and pr.status in ('pending','under_review')
    and coalesce(pr.metadata->>'kind','') not in ('ai_addon_payment','custom_quote_request')
  order by pr.created_at desc,pr.id desc
  limit 1;

  -- Verified evidence opens POS while awaiting an explicit IT decision.
  -- No three-day review timeout; IT rejection/revocation still locks immediately.
  v_provisional_active:=v_request.id is not null
    and v_request.status='under_review'
    and v_request.auto_check_status='passed'
    and v_request.provisional_access_granted_at is not null
    and v_request.provisional_access_revoked_at is null
    and not coalesce(v_lifecycle.access_locked,false);

  v_support:=v_now >= (v_expiry + interval '2 months')
    or coalesce(v_lifecycle.lock_reason,'') in (
      'subscription_payment_support_required',
      'subscription_payment_review_timeout',
      'subscription_payment_rejected'
    )
    ;

  if v_support then
    v_status:='support_required';
  elsif v_prepaid then
    v_status:='prepaid';
  elsif v_provisional_active then
    v_status:='provisional_review';
  elsif v_request.id is not null then
    v_status:=case when v_request.status='under_review' then 'under_review' else 'pending' end;
  elsif v_kind='trial' then
    v_status:=case
      when v_days < 0 then 'overdue'
      when v_days <= 7 then 'trial_due'
      else 'trial'
    end;
  else
    v_status:=case
      when v_days < 0 then 'overdue'
      when v_days = 0 then 'due'
      when v_days <= 7 then 'open'
      else 'upcoming'
    end;
  end if;

  v_self_service:=not v_support
    and not v_prepaid
    and v_request.id is null
    and (v_days between 0 and 7 or (v_days < 0 and v_now < v_expiry + interval '2 months'));

  return jsonb_build_object(
    'tenant_id',p_tenant_id,
    'kind',v_kind,
    'status',v_status,
    'payable_now',v_self_service,
    'self_service_payment_allowed',v_self_service,
    'support_required',v_support,
    'days_until_due',v_days,
    'due_at',(v_period_start::timestamp at time zone 'Asia/Bangkok'),
    'current_service_end',v_expiry,
    'next_period_start',v_period_start,
    'next_period_end',v_period_end,
    'billing_cycle_id',v_cycle.id,
    'amount_due',round(coalesce(v_amount,0),2),
    'amount_paid',round(coalesce(v_amount_paid,0),2),
    'outstanding',round(greatest(0,coalesce(v_amount,0)-coalesce(v_amount_paid,0)),2),
    'currency',coalesce(v_contract.currency,'THB'),
    'billing_interval',v_interval,
    'package_id',v_package.id,
    'package_code',v_package.code,
    'package_name',v_package.name,
    'contract_id',v_contract.id,
    'contract_status',v_contract.status,
    'lifecycle_status',v_lifecycle.lifecycle_status,
    'access_locked',coalesce(v_lifecycle.access_locked,false),
    'lock_reason',v_lifecycle.lock_reason,
    'grace_until',v_lifecycle.grace_until,
    'open_request_id',v_request.id,
    'open_request_status',v_request.status,
    'auto_check_status',v_request.auto_check_status,
    'provisional_access_granted_at',v_request.provisional_access_granted_at,
    'provisional_access_expires_at',v_request.provisional_access_expires_at,
    'provisional_access_active',v_provisional_active,
    'prepaid_activation',v_prepaid,
    'source',case when v_cycle.id is not null then 'automatic_billing_cycle' else 'derived_entitlement' end
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.settle_subscription_payment(p_request_id uuid, p_actor_id uuid, p_bank_transaction_reference text, p_bank_received_at timestamp with time zone, p_amount_received numeric, p_note text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'app'
AS $function$
declare
  v_req public.tenant_subscription_payment_requests%rowtype;
  v_package public.subscription_packages%rowtype;
  v_approved_terms public.tenant_custom_package_terms%rowtype;
  v_terms_snapshot jsonb;
  v_effective_max_branches integer;
  v_effective_max_devices integer;
  v_effective_max_users integer;
  v_effective_retention_months integer;
  v_lifecycle public.tenant_data_lifecycle%rowtype;
  v_tenant public.tenants%rowtype;
  v_contract public.tenant_subscription_contracts%rowtype;
  v_existing_settlement public.tenant_subscription_settlements%rowtype;
  v_existing_receipt public.tenant_subscription_receipts%rowtype;
  v_requested_cycle public.tenant_billing_cycles%rowtype;
  v_canonical_due jsonb;
  v_issuer record;
  v_owner_email text;
  v_interval text;
  v_expected numeric(12,2);
  v_now timestamptz := now();
  v_previous_expiry timestamptz;
  v_base timestamptz;
  v_new_expiry timestamptz;
  v_first_paid boolean;
  v_cycle_id uuid;
  v_settlement_id uuid;
  v_receipt_id uuid;
  v_receipt_number text;
  v_reference text := trim(coalesce(p_bank_transaction_reference,''));
  v_note text := nullif(left(trim(coalesce(p_note,'')),500),'');
  v_event_action text;
  v_retention_until timestamptz;
begin
  if p_request_id is null then raise exception 'request_required'; end if;
  if p_actor_id is null then raise exception 'actor_required'; end if;
  if char_length(v_reference) < 4 or char_length(v_reference) > 160 then
    raise exception 'bank_reference_invalid';
  end if;
  if p_bank_received_at is null
     or p_bank_received_at > v_now + interval '1 hour'
     or p_bank_received_at < v_now - interval '2 years' then
    raise exception 'bank_received_at_invalid';
  end if;
  if p_amount_received is null or p_amount_received <= 0 or p_amount_received > 10000000 then
    raise exception 'amount_received_invalid';
  end if;

  select * into v_req
  from public.tenant_subscription_payment_requests
  where id = p_request_id
  for update;

  if not found then raise exception 'request_not_found'; end if;

  select * into v_existing_settlement
  from public.tenant_subscription_settlements
  where payment_request_id = p_request_id;

  if found then
    select * into v_existing_receipt
    from public.tenant_subscription_receipts
    where settlement_id = v_existing_settlement.id;
    return jsonb_build_object(
      'already_settled', true,
      'settlement_id', v_existing_settlement.id,
      'billing_cycle_id', v_existing_settlement.billing_cycle_id,
      'receipt_id', v_existing_receipt.id,
      'receipt_number', v_existing_receipt.receipt_number,
      'new_expiry', v_existing_settlement.new_expiry
    );
  end if;

  if v_req.status <> 'under_review' then raise exception 'request_not_under_review'; end if;
  if coalesce(v_req.metadata->>'kind','') <> 'payment_notice' then
    raise exception 'payment_notice_required';
  end if;
  if v_req.requested_package_id is null then raise exception 'requested_package_missing'; end if;

  select * into v_package
  from public.subscription_packages
  where id = v_req.requested_package_id and is_active = true;
  if not found then raise exception 'package_not_found'; end if;

  v_interval := case when v_req.metadata->>'billing_interval' = 'yearly' then 'yearly'
                     when v_req.metadata->>'billing_interval' = 'monthly' then 'monthly'
                     else null end;
  if v_interval is null then raise exception 'billing_interval_invalid'; end if;

  if coalesce(v_req.metadata->>'expected_amount','') ~ '^[0-9]+([.][0-9]{1,2})?$' then
    v_expected := (v_req.metadata->>'expected_amount')::numeric(12,2);
  else
    v_expected := case when v_interval = 'yearly' then v_package.yearly_price else v_package.monthly_price end;
  end if;
  if v_expected is null or v_expected <= 0 then raise exception 'expected_amount_missing'; end if;
  v_effective_max_branches:=v_package.max_branches;
  v_effective_max_devices:=v_package.max_devices;
  v_effective_max_users:=v_package.max_users;
  v_effective_retention_months:=v_package.retention_months;
  if lower(v_package.code)='custom' and v_req.metadata->>'source'='it_custom_agreement' then
    v_terms_snapshot:=v_req.metadata->'custom_terms_snapshot';
    if v_terms_snapshot is null or jsonb_typeof(v_terms_snapshot)<>'object' then
      raise exception 'custom_terms_snapshot_missing';
    end if;
    select * into v_approved_terms from public.tenant_custom_package_terms
      where tenant_id=v_req.tenant_id and package_id=v_package.id and status='approved';
    if not found or v_approved_terms.approved_at is null
       -- IT's quote approval may increment terms.version once. The exact
       -- snapshotted quotas and price are separately matched below.
       or coalesce(v_terms_snapshot->>'terms_version','') !~ '^[0-9]+$'
       or v_approved_terms.version not in (
         (v_terms_snapshot->>'terms_version')::bigint,
         (v_terms_snapshot->>'terms_version')::bigint+1
       )
       or coalesce(v_terms_snapshot->>'proposed_billing_interval','')<>v_interval then
      raise exception 'custom_terms_approval_mismatch';
    end if;
    if coalesce(v_terms_snapshot->>'max_branches','') !~ '^[0-9]+$'
       or coalesce(v_terms_snapshot->>'max_devices','') !~ '^[0-9]+$'
       or coalesce(v_terms_snapshot->>'max_users','') !~ '^[0-9]+$' then
      raise exception 'custom_terms_limits_invalid';
    end if;
    v_effective_max_branches:=(v_terms_snapshot->>'max_branches')::integer;
    v_effective_max_devices:=(v_terms_snapshot->>'max_devices')::integer;
    v_effective_max_users:=(v_terms_snapshot->>'max_users')::integer;
    if v_effective_max_branches<1 or v_effective_max_devices<1 or v_effective_max_users<1
       or v_effective_max_branches>999999 or v_effective_max_devices>999999
       or v_effective_max_users>999999
       or v_effective_max_branches is distinct from v_approved_terms.max_branches
       or v_effective_max_devices is distinct from v_approved_terms.max_devices
       or v_effective_max_users is distinct from v_approved_terms.max_users then
      raise exception 'custom_terms_limits_mismatch';
    end if;
    if (v_interval='yearly' and v_expected is distinct from v_approved_terms.yearly_price)
       or (v_interval='monthly' and v_expected is distinct from v_approved_terms.monthly_price) then
      raise exception 'custom_terms_price_mismatch';
    end if;
    if v_terms_snapshot->>'retention_months' is not null
       and (coalesce(v_terms_snapshot->>'retention_months','') !~ '^[0-9]+$'
            or (v_terms_snapshot->>'retention_months')::integer
               is distinct from v_approved_terms.retention_months) then
      raise exception 'custom_terms_retention_mismatch';
    end if;
    if coalesce(v_terms_snapshot->>'retention_months','') ~ '^[0-9]+$' then
      v_effective_retention_months:=(v_terms_snapshot->>'retention_months')::integer;
    end if;
  end if;
  if round(p_amount_received::numeric,2) <> round(v_expected::numeric,2) then
    raise exception 'verified_amount_mismatch';
  end if;

  select * into v_tenant from public.tenants where id = v_req.tenant_id for update;
  if not found then raise exception 'tenant_not_found'; end if;

  select * into v_lifecycle
  from public.tenant_data_lifecycle
  where tenant_id = v_req.tenant_id
  for update;
  if not found then raise exception 'tenant_lifecycle_not_found'; end if;

  if v_lifecycle.lifecycle_status = 'sales_demo'
     or coalesce(v_lifecycle.metadata->>'quota_exempt','false') = 'true' then
    raise exception 'internal_demo_not_billable';
  end if;
  if v_lifecycle.data_home <> 'primary' or v_lifecycle.migration_status not in ('idle','complete') then
    raise exception 'primary_data_migration_not_ready';
  end if;

  select * into v_contract
  from public.tenant_subscription_contracts
  where tenant_id = v_req.tenant_id
  order by created_at desc, id desc
  limit 1
  for update;

  v_first_paid := v_lifecycle.first_package_started_at is null
    or not exists (
      select 1 from public.tenant_subscription_settlements s where s.tenant_id = v_req.tenant_id
    );

  if coalesce(v_req.metadata->>'billing_cycle_id','') <> '' then
    begin
      select * into v_requested_cycle
      from public.tenant_billing_cycles
      where id=(v_req.metadata->>'billing_cycle_id')::uuid
        and tenant_id=v_req.tenant_id
      for update;
    exception when invalid_text_representation then
      raise exception 'billing_cycle_invalid';
    end;
    if v_requested_cycle.id is null then raise exception 'billing_cycle_not_found'; end if;
    if v_requested_cycle.package_id is distinct from v_package.id then raise exception 'billing_cycle_package_mismatch'; end if;
    if v_requested_cycle.status in ('paid','cancelled')
       or coalesce(v_requested_cycle.amount_paid,0)>=coalesce(v_requested_cycle.amount_due,0) then
      raise exception 'billing_cycle_not_payable';
    end if;
  else
    -- Older POS renewal intents (and IT-forwarded chat slips) may have no
    -- billing_cycle_id even when the scheduler already opened the next cycle.
    -- Resolve only the authoritative cycle for THIS open payment request.
    -- Never look for an arbitrary unpaid cycle or create a duplicate period.
    select public.subscription_billing_due_state(v_req.tenant_id) into v_canonical_due;
    if v_canonical_due->>'open_request_id' = v_req.id::text
       and coalesce(v_canonical_due->>'billing_cycle_id','') <> '' then
      select * into v_requested_cycle
      from public.tenant_billing_cycles
      where id=(v_canonical_due->>'billing_cycle_id')::uuid
        and tenant_id=v_req.tenant_id
        and package_id=v_package.id
        and status in ('open','due','overdue','support_required')
        and period_start=(v_canonical_due->>'next_period_start')::date
        and period_end=(v_canonical_due->>'next_period_end')::date
      for update;
      if not found then raise exception 'billing_cycle_not_payable'; end if;
      if coalesce(v_canonical_due->>'billing_interval','') <> v_interval then
        raise exception 'billing_interval_invalid';
      end if;
    end if;
  end if;

  -- If the request references an automatically opened billing cycle, that
  -- cycle is the authoritative service period. Approval must not shift it by now().
  if v_requested_cycle.id is not null then
    v_previous_expiry := case when v_first_paid then null else v_contract.ended_at end;
    v_base := (v_requested_cycle.period_start::timestamp at time zone 'Asia/Bangkok');
    v_new_expiry := (v_requested_cycle.period_end::timestamp at time zone 'Asia/Bangkok');
    v_expected := round(greatest(
      0,
      coalesce(v_requested_cycle.amount_due,0)-coalesce(v_requested_cycle.amount_paid,0)
    )::numeric,2);
    if v_expected <= 0 then raise exception 'billing_cycle_already_paid'; end if;
    if round(p_amount_received::numeric,2) <> round(v_expected::numeric,2) then
      raise exception 'verified_amount_mismatch';
    end if;
  elsif v_first_paid then
    v_previous_expiry := null;
    if v_contract.id is not null
       and v_contract.status = 'active'
       and v_contract.package_id = v_package.id
       and v_contract.billing_interval = v_interval
       and v_contract.started_at is not null
       and v_contract.ended_at is not null
       and v_contract.ended_at > v_contract.started_at then
      v_base := v_contract.started_at;
      v_new_expiry := v_contract.ended_at;
    elsif coalesce(v_req.metadata->>'requested_start_date','') ~ '^\\d{4}-\\d{2}-\\d{2}$' then
      v_base := ((v_req.metadata->>'requested_start_date')::date::timestamp at time zone 'Asia/Bangkok');
      v_new_expiry := case when v_interval = 'yearly'
        then v_base + interval '1 year'
        else v_base + interval '1 month'
      end;
    elsif v_req.request_type = 'trial_conversion'
       and v_lifecycle.trial_expires_at is not null
       and p_bank_received_at <= v_lifecycle.trial_expires_at then
      v_base := v_lifecycle.trial_expires_at;
      v_new_expiry := case when v_interval = 'yearly'
        then v_base + interval '1 year'
        else v_base + interval '1 month'
      end;
    else
      v_base := p_bank_received_at;
      v_new_expiry := case when v_interval = 'yearly'
        then v_base + interval '1 year'
        else v_base + interval '1 month'
      end;
    end if;
  else
    v_previous_expiry := case
      when v_lifecycle.lifecycle_status in ('active','grace') then v_lifecycle.subscription_expires_at
      else v_contract.ended_at
    end;
    v_base := greatest(v_now, coalesce(v_previous_expiry, v_now));
    v_new_expiry := case when v_interval = 'yearly'
      then v_base + interval '1 year'
      else v_base + interval '1 month'
    end;
  end if;

  if v_requested_cycle.id is not null then
    update public.tenant_billing_cycles
    set amount_due=v_expected,
        amount_paid=p_amount_received,
        status='paid',
        updated_at=v_now,
        metadata=coalesce(metadata,'{}'::jsonb)||jsonb_build_object(
          'paid_at',v_now,
          'payment_request_id',v_req.id,
          'period_source','automatic_billing_cycle'
        )
    where id=v_requested_cycle.id
    returning id into v_cycle_id;
  else
    insert into public.tenant_billing_cycles(
      tenant_id,package_id,period_start,period_end,
      amount_due,amount_paid,status,metadata,updated_at
    ) values (
      v_req.tenant_id,v_package.id,v_base::date,v_new_expiry::date,
      v_expected,p_amount_received,'paid',
      jsonb_build_object(
        'paid_at',v_now,
        'payment_request_id',v_req.id,
        'period_source','settlement'
      ),
      v_now
    )
    returning id into v_cycle_id;
  end if;

  begin
    insert into public.tenant_subscription_settlements(
      tenant_id, payment_request_id, billing_cycle_id, package_id,
      billing_interval, amount_received, currency,
      bank_transaction_reference, bank_received_at, verified_by,
      period_start, period_end, previous_expiry, new_expiry, metadata
    ) values (
      v_req.tenant_id, v_req.id, v_cycle_id, v_package.id,
      v_interval, p_amount_received, coalesce(nullif(v_req.currency,''),'THB'),
      v_reference, p_bank_received_at, p_actor_id,
      v_base::date, v_new_expiry::date, v_previous_expiry, v_new_expiry,
      jsonb_build_object(
        'request_type', v_req.request_type,
        'reported_amount', v_req.amount_reported,
        'first_paid_activation', v_first_paid
      )
    ) returning id into v_settlement_id;
  exception when unique_violation then
    raise exception 'bank_reference_already_used';
  end;

  if v_contract.id is not null
     and v_contract.status = 'active'
     and v_contract.package_id = v_package.id
     and v_contract.billing_interval = v_interval
     and v_lifecycle.lifecycle_status in ('active','grace') then
    update public.tenant_subscription_contracts
      set started_at = v_base,
          ended_at = v_new_expiry,
          amount_per_cycle = v_expected,
          currency = coalesce(nullif(v_req.currency,''),'THB'),
          max_branches = v_effective_max_branches,
          branch_limit = greatest(1,coalesce(v_effective_max_branches,1)),
          max_devices = v_effective_max_devices,
          terminal_limit_per_branch = greatest(1,coalesce(v_effective_max_devices,1)),
          max_users = v_effective_max_users,
          updated_at = v_now,
          metadata = coalesce(metadata,'{}'::jsonb) || jsonb_build_object(
            'last_settlement_id', v_settlement_id,
            'last_payment_request_id', v_req.id,
            'last_verified_at', v_now
          )
    where id = v_contract.id;
  else
    update public.tenant_subscription_contracts
      set status = 'cancelled',
          ended_at = least(coalesce(ended_at,v_now),v_now),
          updated_at = v_now
    where tenant_id = v_req.tenant_id and status in ('active','trial');

    insert into public.tenant_subscription_contracts(
      tenant_id, package_id, contract_type, billing_interval, deployment_mode,
      status, branch_limit, terminal_limit_per_branch, amount_per_cycle, currency,
      auto_renew, started_at, ended_at, max_branches, max_devices, max_users, metadata
    ) values (
      v_req.tenant_id, v_package.id, 'saas', v_interval, 'hybrid',
      'active', greatest(1,coalesce(v_effective_max_branches,1)),
      greatest(1,coalesce(v_effective_max_devices,1)), v_expected,
      coalesce(nullif(v_req.currency,''),'THB'), false, v_base, v_new_expiry,
      v_effective_max_branches, v_effective_max_devices, v_effective_max_users,
      (case
        when lower(v_package.code)='custom' and v_contract.package_id=v_package.id
          then coalesce(v_contract.metadata,'{}'::jsonb)
        when v_contract.package_id=v_package.id
          and jsonb_typeof(v_contract.metadata->'sales_modes')='object'
          then jsonb_build_object('sales_modes',v_contract.metadata->'sales_modes')
        else '{}'::jsonb
      end)
      || jsonb_build_object(
        'custom_terms_snapshot',v_terms_snapshot,
        'settlement_id', v_settlement_id,
        'payment_request_id', v_req.id,
        'verified_activation', true
      )
    );
  end if;

  v_retention_until := case
    when v_effective_retention_months is null then null
    else coalesce(v_lifecycle.first_package_started_at,v_base)
      + make_interval(months => v_effective_retention_months)
  end;

  update public.tenants
    set package_id = v_package.id, updated_at = v_now
  where id = v_req.tenant_id;

  update public.tenant_data_lifecycle
    set lifecycle_status = 'active',
        desired_data_home = 'primary',
        first_package_started_at = coalesce(first_package_started_at,v_base),
        current_package_started_at = v_base,
        subscription_expires_at = v_new_expiry,
        grace_until = null,
        retention_until = v_retention_until,
        access_locked = false,
        lock_reason = null,
        payment_review_status = 'approved',
        payment_reviewed_at = v_now,
        payment_reviewed_by = p_actor_id,
        updated_at = v_now,
        metadata = (
          coalesce(metadata,'{}'::jsonb)
          - 'provisional_payment_request_id'
          - 'provisional_access_started_at'
          - 'provisional_access_expires_at'
          - 'support_required'
          - 'support_required_at'
        ) || jsonb_build_object(
          'last_verified_settlement_id', v_settlement_id,
          'last_verified_payment_request_id', v_req.id,
          'last_verified_at', v_now,
          'package_code', v_package.code
        )
  where tenant_id = v_req.tenant_id;

  select
    billing_legal_name_th, billing_legal_name_en, billing_registered_address,
    billing_registration_no, billing_email, billing_vat_registered
  into v_issuer
  from public.it_communication_settings
  where id = 'default';

  if v_tenant.primary_owner_user_id is not null then
    select email into v_owner_email
    from public.users_profiles
    where id = v_tenant.primary_owner_user_id;
  end if;

  v_receipt_number := 'CPR-' || to_char(v_now,'YYYY') || '-' ||
    lpad(nextval('public.subscription_receipt_number_seq')::text,6,'0');

  insert into public.tenant_subscription_receipts(
    tenant_id, settlement_id, payment_request_id, billing_cycle_id,
    receipt_number, issued_at, amount, currency,
    issuer_snapshot, customer_snapshot, package_snapshot, payment_snapshot
  ) values (
    v_req.tenant_id, v_settlement_id, v_req.id, v_cycle_id,
    v_receipt_number, v_now, p_amount_received,
    coalesce(nullif(v_req.currency,''),'THB'),
    jsonb_build_object(
      'legal_name_th', coalesce(v_issuer.billing_legal_name_th,''),
      'legal_name_en', coalesce(v_issuer.billing_legal_name_en,''),
      'registered_address', coalesce(v_issuer.billing_registered_address,''),
      'registration_no', coalesce(v_issuer.billing_registration_no,''),
      'billing_email', coalesce(v_issuer.billing_email,''),
      'vat_registered', coalesce(v_issuer.billing_vat_registered,false)
    ),
    jsonb_build_object(
      'tenant_id', v_tenant.id,
      'store_code', v_tenant.code,
      'store_name', coalesce(v_tenant.display_name,v_tenant.name),
      'owner_name', v_tenant.owner_name,
      'address', v_tenant.company_address,
      'phone', coalesce(v_tenant.contact_phone,v_tenant.owner_phone),
      'email', v_owner_email
    ),
    jsonb_build_object(
      'package_id', v_package.id,
      'package_code', v_package.code,
      'package_name', v_package.name,
      'billing_interval', v_interval,
      'period_start', v_base::date,
      'period_end', v_new_expiry::date,
      'expected_amount', v_expected,
      'first_paid_activation', v_first_paid
    ),
    jsonb_build_object(
      'settlement_id', v_settlement_id,
      'payment_request_id', v_req.id,
      'bank_transaction_reference', v_reference,
      'bank_received_at', p_bank_received_at,
      'amount_received', p_amount_received,
      'currency', coalesce(nullif(v_req.currency,''),'THB'),
      'payer_name', v_req.metadata->>'payer_name',
      'customer_transfer_reference', v_req.metadata->>'transfer_reference'
    )
  ) returning id into v_receipt_id;

  update public.tenant_subscription_payment_requests
    set status = 'approved',
        reviewed_at = v_now,
        reviewed_by = p_actor_id,
        review_note = coalesce(v_note,review_note),
        updated_at = v_now,
        metadata = coalesce(metadata,'{}'::jsonb) || jsonb_build_object(
          'provisional_finalized_at', v_now,
          'settlement_id', v_settlement_id,
          'billing_cycle_id', v_cycle_id,
          'receipt_id', v_receipt_id,
          'receipt_number', v_receipt_number,
          'settled_at', v_now
        )
  where id = v_req.id;

  v_event_action := case when v_first_paid then 'approve' else 'renewal' end;
  insert into public.tenant_subscription_approval_events(
    tenant_id, payment_request_id, action, actor_id,
    from_status, to_status, metadata
  ) values (
    v_req.tenant_id, v_req.id, v_event_action, p_actor_id,
    v_req.status, 'approved',
    jsonb_build_object(
      'settlement_id', v_settlement_id,
      'billing_cycle_id', v_cycle_id,
      'receipt_id', v_receipt_id,
      'receipt_number', v_receipt_number,
      'package_code', v_package.code,
      'billing_interval', v_interval,
      'new_expiry', v_new_expiry
    )
  );

  return jsonb_build_object(
    'already_settled', false,
    'settlement_id', v_settlement_id,
    'billing_cycle_id', v_cycle_id,
    'receipt_id', v_receipt_id,
    'receipt_number', v_receipt_number,
    'first_paid_activation', v_first_paid,
    'period_start', v_base::date,
    'period_end', v_new_expiry::date,
    'new_expiry', v_new_expiry
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.subscription_billing_due_state(p_tenant_id uuid, p_as_of timestamp with time zone DEFAULT now())
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'app'
AS $function$
  select app.subscription_billing_due_state(p_tenant_id,p_as_of);
$function$;

-- Preserve grants relevant to tested IT API calls; internal functions not public.
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA app FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION app.ensure_tenant_subscription_billing_cycle(uuid,timestamptz),app.refresh_subscription_billing_lifecycle(timestamptz),app.subscription_billing_due_state(uuid,timestamptz),public.subscription_billing_due_state(uuid,timestamptz),public.settle_subscription_payment(uuid,uuid,text,timestamptz,numeric,text) TO service_role;
-- Restore trigger execution rights needed by genuine invoker triggers.
GRANT EXECUTE ON FUNCTION app.touch_updated_at(),app.touch_custom_package_terms(),app.bump_tenant_data_lifecycle_version(),app.enforce_package_commercial_rules() TO service_role;
CREATE TRIGGER trg_subscription_packages_commercial_rules BEFORE INSERT OR UPDATE ON subscription_packages FOR EACH ROW EXECUTE FUNCTION app.enforce_package_commercial_rules();
CREATE TRIGGER trg_subscription_packages_touch BEFORE UPDATE ON subscription_packages FOR EACH ROW EXECUTE FUNCTION app.touch_updated_at();
CREATE TRIGGER tenant_discount_billing_cycle_guard BEFORE INSERT OR UPDATE OF amount_due, period_start, period_end, package_id, tenant_id ON tenant_billing_cycles FOR EACH ROW EXECUTE FUNCTION app.tenant_discount_before_billing_cycle();
CREATE TRIGGER trg_touch_custom_package_terms BEFORE INSERT OR UPDATE ON tenant_custom_package_terms FOR EACH ROW EXECUTE FUNCTION app.touch_custom_package_terms();
CREATE TRIGGER trg_sync_tenant_subscription_runtime AFTER INSERT OR DELETE OR UPDATE ON tenant_data_lifecycle FOR EACH ROW EXECUTE FUNCTION app.sync_tenant_subscription_runtime();
CREATE TRIGGER trg_tenant_data_lifecycle_version BEFORE UPDATE ON tenant_data_lifecycle FOR EACH ROW EXECUTE FUNCTION app.bump_tenant_data_lifecycle_version();
CREATE TRIGGER trg_tenant_feature_subscriptions_touch BEFORE UPDATE ON tenant_feature_subscriptions FOR EACH ROW EXECUTE FUNCTION app.touch_updated_at();
CREATE TRIGGER preserve_promo_contract_base_price BEFORE INSERT OR UPDATE OF amount_per_cycle ON tenant_subscription_contracts FOR EACH ROW EXECUTE FUNCTION app.preserve_contract_base_price_for_promotion();
CREATE TRIGGER trg_apply_custom_contract_limits BEFORE INSERT OR UPDATE OF package_id, max_branches, max_devices, max_users, metadata ON tenant_subscription_contracts FOR EACH ROW EXECUTE FUNCTION app.apply_custom_contract_limits();
CREATE TRIGGER trg_sync_admin_contract_billing_period AFTER UPDATE OF started_at, ended_at, metadata ON tenant_subscription_contracts FOR EACH ROW EXECUTE FUNCTION app.sync_admin_contract_billing_period();
CREATE TRIGGER trg_tenant_subscription_contracts_touch BEFORE UPDATE ON tenant_subscription_contracts FOR EACH ROW EXECUTE FUNCTION app.touch_updated_at();
CREATE TRIGGER trg_subscription_payment_rejection_lock AFTER UPDATE OF status ON tenant_subscription_payment_requests FOR EACH ROW EXECUTE FUNCTION app.subscription_payment_rejection_lock();
CREATE TRIGGER trg_subscription_receipts_immutable BEFORE DELETE OR UPDATE ON tenant_subscription_receipts FOR EACH ROW EXECUTE FUNCTION app.prevent_subscription_financial_mutation();
CREATE TRIGGER trg_subscription_settlements_immutable BEFORE DELETE OR UPDATE ON tenant_subscription_settlements FOR EACH ROW EXECUTE FUNCTION app.prevent_subscription_financial_mutation();
CREATE TRIGGER trg_tenants_touch BEFORE UPDATE ON tenants FOR EACH ROW EXECUTE FUNCTION app.touch_updated_at();

-- Apply exact three verification candidates to the isolated real definitions.
\ir scoped-custom-payment-candidate.sql
\ir scoped-custom-payment-auto-candidate.sql
\ir scoped-custom-payment-recurring-candidate.sql
