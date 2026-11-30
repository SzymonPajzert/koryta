-- The crops behind the home page's 2025 pay figures (shared/payEvidence.ts),
-- written by /api/ingest/pay-evidence and served by /api/pay-evidence/<id>:
-- one WebP per row, apart from the graph so that no listing reads image
-- bytes. Typed columns, not a document: the bytes are `bytea`, and the size
-- and the hash the ingest compares are derived from them.

CREATE TABLE pay_evidence_images (
  id         text COLLATE "C" PRIMARY KEY
             CHECK (id ~ '^[A-Za-z0-9][A-Za-z0-9_-]{2,119}$'),
  image      bytea NOT NULL,
  bytes      integer GENERATED ALWAYS AS (octet_length(image)) STORED,
  sha256     text GENERATED ALWAYS AS (encode(sha256(image), 'hex')) STORED,
  tag        text NOT NULL,
  updated_at timestamptz NOT NULL,
  updated_by text NOT NULL,
  -- RIFF....WEBP of at most 300 kB, as shared/payEvidence.ts checks.
  CHECK (octet_length(image) BETWEEN 13 AND 300000
         AND substring(image FROM 1 FOR 4) = '\x52494646'::bytea
         AND substring(image FROM 9 FOR 4) = '\x57454250'::bytea)
);
