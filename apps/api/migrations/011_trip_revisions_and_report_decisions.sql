ALTER TABLE trips
 ADD COLUMN proposal_version integer NOT NULL DEFAULT 1 CHECK (proposal_version > 0);

-- Existing proposal edits were recorded as messages in the same transaction.
UPDATE trips t
 SET proposal_version = 2
 WHERE EXISTS (
  SELECT 1 FROM messages m
  WHERE m.conversation_id=t.conversation_id AND m.type='trip'
    AND m.data->>'tripId'=t.id AND m.data->'amendment'='true'::jsonb
 );

-- Legacy resolutions are kept and can be reviewed again when the recorded
-- action did not actually hide or suspend the target.
ALTER TABLE reports
 ADD COLUMN decision text CHECK (decision IN ('resolve','dismiss','hide','suspend'));

ALTER TABLE creation_requests DROP CONSTRAINT creation_requests_operation_check,
 ADD CONSTRAINT creation_requests_operation_check CHECK (operation IN ('group','post','comment','trip'));
