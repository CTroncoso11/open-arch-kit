-- Country codes; don't break on apostrophes in comments.
CREATE TYPE sale_unit AS ENUM ('UN', 'KG');

CREATE TABLE country (
  code text PRIMARY KEY CHECK (code ~ '^[A-Z]{2}$'),
  name text NOT NULL
);

CREATE TABLE "public"."store" (
  country_code text NOT NULL REFERENCES country (code),
  store_id text NOT NULL,
  name text,
  PRIMARY KEY (country_code, store_id)
);

CREATE TABLE customer (
  id bigserial PRIMARY KEY,
  email varchar(200) NOT NULL UNIQUE,
  note text DEFAULT 'a;b'
);

CREATE FUNCTION make_partition() RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE 'CREATE TABLE IF NOT EXISTS ghost (a int)';
END;
$$;

CREATE TABLE store_cl PARTITION OF store FOR VALUES IN ('CL');
