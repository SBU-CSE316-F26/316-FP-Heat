CREATE TABLE stock_fundamentals (
    stock_id integer NOT NULL REFERENCES stocks,
    fiscal_end date NOT NULL,
    revenue numeric,
    net_income numeric,
    eps numeric,
    assets numeric,
    liabilities numeric,
    equity numeric,
    shares_outstanding numeric,
    PRIMARY KEY (stock_id, fiscal_end)
);
