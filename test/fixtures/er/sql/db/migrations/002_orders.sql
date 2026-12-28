/* Orders, MySQL style. */
CREATE TABLE `orders` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `customer_id` bigint,
  `amount` numeric(14, 2) NOT NULL,
  `legacy` int,
  PRIMARY KEY (`id`),
  KEY `orders_customer_idx` (`customer_id`)
);

ALTER TABLE orders ADD CONSTRAINT orders_customer_fk FOREIGN KEY (customer_id) REFERENCES customer (id);
ALTER TABLE orders DROP COLUMN legacy, ADD COLUMN status text NOT NULL;
ALTER TABLE customer ALTER COLUMN note SET NOT NULL;

CREATE TABLE tmp (a int);
DROP TABLE IF EXISTS tmp;
