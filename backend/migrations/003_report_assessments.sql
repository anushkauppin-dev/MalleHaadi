-- AI-assisted report assessments (v6). Additive only: no existing row is changed or removed.
-- The full assessment (visual, weather and community evidence with provenance and timestamps) is stored as jsonb next to the
-- report; the status is a column so reports can be queried by how well they are supported.
ALTER TABLE community_reports ADD COLUMN IF NOT EXISTS assessment_status text;
ALTER TABLE community_reports ADD COLUMN IF NOT EXISTS assessment jsonb;
ALTER TABLE community_reports ADD COLUMN IF NOT EXISTS assessed_at timestamptz;
CREATE INDEX IF NOT EXISTS idx_reports_assessment_status ON community_reports (assessment_status);
