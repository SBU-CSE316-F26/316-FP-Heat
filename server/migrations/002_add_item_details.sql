ALTER TABLE items
    ADD COLUMN priority text NOT NULL DEFAULT 'Low'
        CHECK (priority IN ('High', 'Medium', 'Low')),
    ADD COLUMN target_date date,
    ADD COLUMN completed boolean NOT NULL DEFAULT false;
