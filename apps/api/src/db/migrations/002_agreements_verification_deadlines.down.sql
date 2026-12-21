-- Rollback migration for 002_agreements_verification_deadlines.sql
DROP TABLE IF EXISTS audit_events CASCADE;
DROP TABLE IF EXISTS reputation_facts CASCADE;
DROP TABLE IF EXISTS dispute_evidence_links CASCADE;
DROP TABLE IF EXISTS revision_history CASCADE;
DROP TABLE IF EXISTS review_timeouts CASCADE;
DROP TABLE IF EXISTS deadline_events CASCADE;
DROP TABLE IF EXISTS verification_decisions CASCADE;
DROP TABLE IF EXISTS ai_verdicts CASCADE;
DROP TABLE IF EXISTS founder_reviews CASCADE;
DROP TABLE IF EXISTS verification_reports CASCADE;
DROP TABLE IF EXISTS verification_jobs CASCADE;
DROP TABLE IF EXISTS acceptance_criteria CASCADE;
DROP TABLE IF EXISTS agreement_confirmations CASCADE;
DROP TABLE IF EXISTS agreement_versions CASCADE;
DROP TABLE IF EXISTS agreements CASCADE;
