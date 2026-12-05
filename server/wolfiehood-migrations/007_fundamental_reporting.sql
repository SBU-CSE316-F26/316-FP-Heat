ALTER TABLE stock_fundamentals
    ADD COLUMN currency text NOT NULL DEFAULT 'USD' CHECK (currency ~ '^[A-Z]{3}$'),
    ADD COLUMN period_start date,
    ADD COLUMN filed_at date,
    ADD COLUMN reporting_standard text,
    ADD COLUMN source_accession text;
